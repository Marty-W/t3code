import { RNHostView, TopAppBar } from "@expo/ui/jetpack-compose";
import { fillMaxWidth, height } from "@expo/ui/jetpack-compose/modifiers";
import type { ReactElement } from "react";
import { View } from "react-native";
import { CompactToolbarHeight } from "./useAndroidControlSizing";
import { NativeThemeHost } from "./NativeThemeHost.android";
import { useControlTheme } from "./useControlTheme";
import { useToolbarLayout } from "./useToolbarLayout";

/** Internal renderer. The surrounding screen owns status-bar and sheet insets. */
export function NativeAppBar(props: {
  readonly compactHeight?: number;
  readonly title: ReactElement;
  readonly navigationIcon?: ReactElement;
  readonly actions?: ReactElement;
  /** Compose nodes laid out by the bar itself, so they never wait on a React Native measure. */
  readonly nativeActions?: ReactElement;
}) {
  const { colors } = useControlTheme();
  const layout = useToolbarLayout(true);
  if (props.compactHeight !== undefined) {
    return (
      <CompactToolbarHeight value={props.compactHeight}>
        <View
          className="flex-row items-center gap-2"
          style={{
            height: props.compactHeight,
            paddingStart: props.navigationIcon ? 4 : 16,
            paddingEnd: props.actions ? 4 : 16,
          }}
        >
          {props.navigationIcon}
          <View className="min-w-0 flex-1 justify-center">{props.title}</View>
          {props.actions}
        </View>
      </CompactToolbarHeight>
    );
  }
  return (
    // The bar's height is fixed, so React Native lays out the screen below it from the first frame
    // instead of at zero height until Compose has measured and reported the bar.
    <NativeThemeHost style={{ width: "100%", height: layout.height }}>
      <TopAppBar
        windowInsets={{}}
        // Every header shares the list toolbar's height, so titles line up across panes.
        modifiers={[fillMaxWidth(), height(layout.height)]}
        colors={{
          containerColor: colors["--color-header"],
          titleContentColor: colors["--color-header-foreground"],
          navigationIconContentColor: colors["--color-header-foreground"],
          actionIconContentColor: colors["--color-header-foreground"],
        }}
      >
        <TopAppBar.Title>{props.title}</TopAppBar.Title>
        {props.navigationIcon ? (
          <TopAppBar.NavigationIcon>
            <RNHostView matchContents>{props.navigationIcon}</RNHostView>
          </TopAppBar.NavigationIcon>
        ) : null}
        {props.actions || props.nativeActions ? (
          <TopAppBar.Actions>
            {props.nativeActions}
            {props.actions ? <RNHostView matchContents>{props.actions}</RNHostView> : null}
          </TopAppBar.Actions>
        ) : null}
      </TopAppBar>
    </NativeThemeHost>
  );
}
