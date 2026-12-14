import { createContext, use } from "react";
import { Platform } from "react-native";

import { useAppearancePreferences } from "../../features/settings/appearance/AppearancePreferencesProvider";
import { DEFAULT_BASE_FONT_SIZE } from "../../lib/appearancePreferences";
import { resolveAndroidControlSizing } from "../../lib/androidControlSizing";

export const CompactToolbarHeight = createContext<number | undefined>(undefined);

export function useAndroidControlSizing() {
  const { appearance } = useAppearancePreferences();
  const compactHeight = use(CompactToolbarHeight);
  const sizing = resolveAndroidControlSizing(
    Platform.OS === "android" ? appearance.baseFontSize : DEFAULT_BASE_FONT_SIZE,
  );
  return { ...sizing, compactHeight, buttonSize: compactHeight ?? sizing.buttonSize };
}
