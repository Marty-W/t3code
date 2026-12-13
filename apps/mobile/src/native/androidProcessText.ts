import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

export interface AndroidProcessTextAction {
  readonly id: "web-search" | "web-split";
  readonly packageName: string;
  readonly className: string;
  readonly icon: string;
}

export interface AndroidProcessTextControls {
  isProcessTextComponentAvailable?(packageName: string, className: string): boolean;
  launchProcessText?(packageName: string, className: string, text: string): Promise<void> | void;
}

export const FOLDSPLIT_PROCESS_TEXT_ACTIONS: ReadonlyArray<AndroidProcessTextAction> = [
  {
    id: "web-search",
    packageName: "com.martin.foldsplit",
    className: "com.martin.foldsplit.ui.VivaldiSearchFullscreenAlias",
    icon: "magnifyingglass",
  },
  {
    id: "web-split",
    packageName: "com.martin.foldsplit",
    className: "com.martin.foldsplit.ui.VivaldiSearchSplitAlias",
    icon: "rectangle.split.2x1",
  },
];

const native =
  Platform.OS === "android"
    ? requireOptionalNativeModule<AndroidProcessTextControls>("T3NativeControls")
    : null;

export function resolveAvailableProcessTextActions(
  controls: AndroidProcessTextControls | null,
  actions: ReadonlyArray<AndroidProcessTextAction> = FOLDSPLIT_PROCESS_TEXT_ACTIONS,
): ReadonlyArray<AndroidProcessTextAction> {
  if (
    typeof controls?.isProcessTextComponentAvailable !== "function" ||
    typeof controls?.launchProcessText !== "function"
  ) {
    return [];
  }
  return actions.filter((action) => {
    try {
      return (
        controls.isProcessTextComponentAvailable?.(action.packageName, action.className) === true
      );
    } catch {
      return false;
    }
  });
}

let cachedFoldSplitActions: ReadonlyArray<AndroidProcessTextAction> | null = null;

export function getAvailableFoldSplitActions(): ReadonlyArray<AndroidProcessTextAction> {
  if (Platform.OS !== "android") return [];
  cachedFoldSplitActions ??= resolveAvailableProcessTextActions(native);
  return cachedFoldSplitActions;
}

export function launchAndroidProcessText(
  action: Pick<AndroidProcessTextAction, "packageName" | "className">,
  text: string,
  controls: AndroidProcessTextControls | null = native,
): void {
  const trimmed = text.trim();
  if (!trimmed || typeof controls?.launchProcessText !== "function") return;
  void Promise.resolve(
    controls.launchProcessText(action.packageName, action.className, trimmed),
  ).catch(() => undefined);
}
