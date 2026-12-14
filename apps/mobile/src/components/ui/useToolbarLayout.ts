import { Platform, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAdaptiveWorkspaceLayout } from "../../features/layout/adaptive-workspace-context";
import { useScaledTextRole } from "../../features/settings/appearance/useScaledTextRole";
import { useAndroidControlSizing } from "./useAndroidControlSizing";

export type ToolbarDensity = "standard" | "split-compact";

/** Shared Android header geometry; class-based spacing uses the app's 14dp rem. */
export function useToolbarLayout(embedded = false) {
  const insets = useSafeAreaInsets();
  const title = useScaledTextRole("title");
  const subtitle = useScaledTextRole("label");
  const { scale } = useAndroidControlSizing();
  const { fontScale } = useWindowDimensions();
  const { layout } = useAdaptiveWorkspaceLayout();
  const density: ToolbarDensity =
    Platform.OS === "android" && layout.usesSplitView && !embedded ? "split-compact" : "standard";
  if (density === "split-compact") {
    return {
      density,
      height: Math.ceil(Math.max(38, 40 * scale, title.lineHeight * fontScale + 8)),
      paddingTop: Math.max(insets.top, 4 * scale),
      paddingBottom: 2 * scale,
    };
  }
  return {
    density,
    height: Math.ceil(
      Math.max(48, 56 * scale, (title.lineHeight + subtitle.lineHeight) * fontScale + 1),
    ),
    paddingTop: embedded ? 8 * scale : Math.max(insets.top, 12 * scale),
    paddingBottom: 7 * scale,
  };
}
