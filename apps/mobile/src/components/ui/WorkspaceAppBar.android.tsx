import { useGT } from "gt-react-native";
import { Box, Icon, IconButton, RNHostView } from "@expo/ui/jetpack-compose";
import { semantics, size } from "@expo/ui/jetpack-compose/modifiers";
import type { MenuAction } from "@react-native-menu/menu";
import {
  createContext,
  use,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { Pressable, View } from "react-native";

import { NativeWorkspaceTabActivityContext } from "../../native/v5-workspace-context";
import { AndroidAnchoredMenu } from "./AndroidAnchoredMenu.android";
import { AndroidHeaderIconButton } from "./AndroidScreenHeader.android";
import type { AppBarAction } from "./AppBar.types";
import { SymbolView } from "./AppSymbol";
import { AppText } from "./AppText";
import { NativeAppBar } from "./NativeAppBar.android";
import { CompactToolbarHeight, useAndroidControlSizing } from "./useAndroidControlSizing";
import { useControlTheme } from "./useControlTheme";
import { useToolbarLayout } from "./useToolbarLayout";

const SEARCH_ICON = require("../../../assets/icons/search.xml");
const FILTER_ICON = require("../../../assets/icons/filter.xml");
const FILTER_FILLED_ICON = require("../../../assets/icons/filter-filled.xml");
// Material TopAppBar: 48dp icon buttons, the last one 4dp from the end.
const ACTION_SIZE = 48;
const ACTION_END_INSET = 4;

export interface WorkspaceAppBarProps {
  readonly title: string;
  readonly titleContent?: ReactNode;
  readonly actions?: ReadonlyArray<AppBarAction>;
  readonly search?: {
    readonly accessibilityLabel: string;
    readonly active: boolean;
    readonly field: ReactNode;
    readonly onOpen: () => void;
    readonly onClose: () => void;
  };
  /** Stays trailing while searching, so it never moves and still narrows the results. */
  readonly filter?: {
    readonly accessibilityLabel: string;
    readonly customized: boolean;
    readonly actions: MenuAction[];
    readonly onSelect: (id: string) => void;
  };
}

function createWorkspaceAppBarStore() {
  let owner: object | null = null;
  let content: WorkspaceAppBarProps | null = null;
  const listeners = new Set<() => void>();
  const emit = () => {
    for (const listener of listeners) listener();
  };
  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    get: () => content,
    set: (nextOwner: object, next: WorkspaceAppBarProps) => {
      owner = nextOwner;
      content = next;
      emit();
    },
    clear: (previousOwner: object) => {
      if (owner !== previousOwner) return;
      owner = null;
      content = null;
      emit();
    },
  };
}

const WorkspaceAppBarStoreContext = createContext<ReturnType<
  typeof createWorkspaceAppBarStore
> | null>(null);

/**
 * Hosts one app bar above a set of workspace tab panes, so a tab switch swaps the bar's contents
 * instead of mounting a Compose bar per pane. The shown tab projects its contents into it.
 */
export function WorkspaceAppBarScope(props: {
  readonly children: ReactNode;
  /** Off, panes draw their own bars; the children keep their place so toggling keeps their state. */
  readonly enabled?: boolean;
}) {
  const [store] = useState(createWorkspaceAppBarStore);
  const enabled = props.enabled ?? true;
  return (
    <WorkspaceAppBarStoreContext value={enabled ? store : null}>
      {enabled ? <WorkspaceAppBarHost /> : null}
      {props.children}
    </WorkspaceAppBarStoreContext>
  );
}

function WorkspaceAppBarHost() {
  const store = use(WorkspaceAppBarStoreContext)!;
  const content = useSyncExternalStore(store.subscribe, store.get, store.get);
  return <WorkspaceAppBarView {...(content ?? { title: "" })} />;
}

export function useHasWorkspaceAppBar() {
  return use(WorkspaceAppBarStoreContext) !== null;
}

/** Shows a tab's header in the enclosing scope's bar, or inline outside one. */
export function WorkspaceAppBar(props: WorkspaceAppBarProps) {
  const store = use(WorkspaceAppBarStoreContext);
  const [owner] = useState(() => ({}));
  // A retained tab stays mounted while hidden and still re-renders, so only the shown tab writes.
  const tabActive = use(NativeWorkspaceTabActivityContext)?.active ?? true;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- projects this tab's header into the out-of-tree workspace bar after every commit
  useLayoutEffect(() => {
    if (tabActive) store?.set(owner, props);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- releases the workspace bar when this tab hides or unmounts
  useLayoutEffect(
    () => (store && tabActive ? () => store.clear(owner) : undefined),
    [store, owner, tabActive],
  );
  return store ? null : <WorkspaceAppBarView {...props} />;
}

/**
 * Every tab draws the same bar, so a switch only changes its contents. The actions are Compose nodes
 * and the title host keeps one height: React Native content hosted in Compose lags Compose's layout
 * by a frame whenever its size changes, which showed as the filter jumping between tabs.
 */
function WorkspaceAppBarView(props: WorkspaceAppBarProps) {
  const gt = useGT();
  const { search, filter } = props;
  const searching = search?.active === true;
  const { colors } = useControlTheme();
  const tint = colors["--color-header-foreground"];
  const { buttonSize, mediumIconSize } = useAndroidControlSizing();
  const { density, height, paddingTop, paddingBottom } = useToolbarLayout();
  const compact = density === "split-compact";
  const filterMenu = filter ? (
    <AndroidAnchoredMenu
      actions={filter.actions}
      onPressAction={({ nativeEvent }) => filter.onSelect(nativeEvent.event)}
    >
      {(open) =>
        searching || compact ? (
          <AndroidHeaderIconButton
            accessibilityLabel={filter.accessibilityLabel}
            icon={
              filter.customized
                ? "line.3.horizontal.decrease.circle.fill"
                : "line.3.horizontal.decrease.circle"
            }
            onPress={open}
          />
        ) : (
          // The bar draws the icon; this takes the touch so the menu can anchor to the slot.
          <Pressable
            accessibilityLabel={filter.accessibilityLabel}
            accessibilityRole="button"
            android_ripple={{ borderless: true, radius: 20 }}
            onPress={open}
            style={{ width: ACTION_SIZE, height: ACTION_SIZE }}
          />
        )
      }
    </AndroidAnchoredMenu>
  ) : null;
  return (
    <View className="bg-header" style={{ paddingTop, paddingBottom }}>
      <CompactToolbarHeight value={compact ? height : undefined}>
        {searching ? (
          <View
            className="flex-row items-center gap-1"
            style={{
              height,
              paddingStart: ACTION_END_INSET,
              paddingEnd: filterMenu ? ACTION_END_INSET : 16,
            }}
          >
            <AndroidHeaderIconButton
              accessibilityLabel={gt`Close search`}
              icon="arrow.left"
              onPress={search.onClose}
            />
            {search.field}
            {filterMenu}
          </View>
        ) : compact ? (
          <View
            className="flex-row items-center gap-2"
            style={{ height, paddingStart: 12, paddingEnd: filterMenu ? ACTION_END_INSET : 12 }}
          >
            <View
              className={
                search
                  ? "min-w-0 shrink flex-row items-center"
                  : "min-w-0 flex-1 flex-row items-center"
              }
            >
              {props.titleContent ?? (
                <AppText
                  textRole="headline"
                  numberOfLines={1}
                  className="shrink text-header-foreground"
                >
                  {props.title}
                </AppText>
              )}
            </View>
            {props.actions?.map((action) => (
              <AndroidHeaderIconButton key={action.accessibilityLabel} {...action} />
            ))}
            {search ? (
              <Pressable
                accessibilityLabel={search.accessibilityLabel}
                accessibilityRole="button"
                onPress={search.onOpen}
                className="min-w-0 flex-1 flex-row items-center gap-2 rounded-full border border-input-border bg-input px-3"
                style={{ height: height - 6 }}
              >
                <SymbolView
                  name="magnifyingglass"
                  size={mediumIconSize}
                  tintColorClassName="accent-foreground-muted"
                />
                <AppText
                  textRole="label"
                  numberOfLines={1}
                  className="shrink text-foreground-muted"
                >
                  {search.accessibilityLabel}
                </AppText>
              </Pressable>
            ) : null}
            {filterMenu}
          </View>
        ) : (
          <View>
            <NativeAppBar
              title={
                <RNHostView matchContents={{ vertical: true }}>
                  <View
                    collapsable={false}
                    className={props.actions?.length ? "flex-row items-center" : "justify-center"}
                    style={{
                      height: props.actions?.length
                        ? Math.max(ACTION_SIZE, buttonSize)
                        : ACTION_SIZE,
                    }}
                  >
                    {props.titleContent ?? (
                      <AppText
                        textRole="title"
                        numberOfLines={1}
                        className="text-header-foreground"
                      >
                        {props.title}
                      </AppText>
                    )}
                    {props.actions?.map((action) => (
                      <AndroidHeaderIconButton key={action.accessibilityLabel} {...action} />
                    ))}
                  </View>
                </RNHostView>
              }
              // Both slots always exist: Expo UI applies a child insert or removal a frame before the
              // other children's new props, so changing the slot count drew the wrong glyph mid-switch.
              nativeActions={
                <>
                  <IconButton
                    enabled={search !== undefined}
                    onClick={search?.onOpen}
                    modifiers={[
                      size(ACTION_SIZE, ACTION_SIZE),
                      ...(search
                        ? [semantics({ contentDescription: search.accessibilityLabel })]
                        : []),
                    ]}
                  >
                    <Icon source={SEARCH_ICON} size={24} tint={search ? tint : "transparent"} />
                  </IconButton>
                  <Box contentAlignment="center" modifiers={[size(ACTION_SIZE, ACTION_SIZE)]}>
                    <Icon
                      source={filter?.customized ? FILTER_FILLED_ICON : FILTER_ICON}
                      size={24}
                      tint={filter ? tint : "transparent"}
                    />
                  </Box>
                </>
              }
            />
            {filter ? (
              <View
                className="absolute"
                style={{ right: ACTION_END_INSET, top: (height - ACTION_SIZE) / 2 }}
              >
                {filterMenu}
              </View>
            ) : null}
          </View>
        )}
      </CompactToolbarHeight>
    </View>
  );
}
