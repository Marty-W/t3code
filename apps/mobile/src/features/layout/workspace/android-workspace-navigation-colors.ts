import {
  flattenThemeColor,
  isDarkThemeColor,
  themeColorWithAlpha,
  themeColorWithContrast,
  type MobileThemeVariables,
} from "../../../lib/mobileTheme";

export function floatingWorkspaceNavigationColors(colors: MobileThemeVariables) {
  const screen = colors["--color-screen"];
  const dark = isDarkThemeColor(screen);
  const containerColor = flattenThemeColor(
    colors["--color-composer-surface"] ?? colors["--color-secondary"],
    screen,
  );
  const border = flattenThemeColor(colors["--color-border"], screen);
  const indicatorColor = flattenThemeColor(
    themeColorWithAlpha(colors["--color-foreground"], dark ? 0.1 : 0.07),
    containerColor,
  );
  const actionColor = flattenThemeColor(
    themeColorWithAlpha(colors["--color-primary"], dark ? 0.2 : 0.12),
    containerColor,
  );
  return {
    containerColor,
    borderColor: dark
      ? themeColorWithContrast(
          border,
          [screen, flattenThemeColor(colors["--color-grouped-card"], screen)],
          1.25,
        )
      : border,
    indicatorColor,
    selectedColor: themeColorWithContrast(
      flattenThemeColor(colors["--color-foreground"], indicatorColor),
      [indicatorColor, containerColor],
    ),
    unselectedColor: themeColorWithContrast(
      flattenThemeColor(colors["--color-foreground-muted"], containerColor),
      containerColor,
      3.5,
    ),
    actionColor,
    actionContentColor: themeColorWithContrast(
      flattenThemeColor(colors["--color-primary-text"], actionColor),
      actionColor,
    ),
  };
}

export function androidWorkspaceNavigationColors(
  colors: MobileThemeVariables,
  rail: boolean,
  floating = false,
) {
  if (floating && !rail) return floatingWorkspaceNavigationColors(colors);
  const screen = colors["--color-screen"];
  const header = flattenThemeColor(colors["--color-header"], screen);
  const containerColor = rail
    ? header
    : flattenThemeColor(themeColorWithAlpha(colors["--color-header-foreground"], 0.05), header);
  const indicatorColor = themeColorWithContrast(
    flattenThemeColor(colors["--color-secondary"], containerColor),
    containerColor,
    1.5,
  );
  return {
    containerColor,
    borderColor: "transparent",
    indicatorColor,
    selectedColor: themeColorWithContrast(
      flattenThemeColor(colors["--color-secondary-foreground"], indicatorColor),
      [indicatorColor, containerColor],
    ),
    unselectedColor: flattenThemeColor(colors["--color-header-foreground"], containerColor),
    actionColor: colors["--color-primary"],
    actionContentColor: colors["--color-primary-foreground"],
  };
}
