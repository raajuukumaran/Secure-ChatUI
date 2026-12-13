export type AppTheme = "light" | "dark" | "system";
export type ChatTheme = "default" | "ocean" | "sunset" | "midnight";
export type Wallpaper = "default" | "ocean" | "sunset" | "forest";
export type ChatFontSize = "small" | "medium" | "large";

export type UserPreferences = {
  appTheme: AppTheme;
  chatTheme: ChatTheme;
  wallpaper: Wallpaper;
  fontSize: ChatFontSize;
};

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  appTheme: "system",
  chatTheme: "default",
  wallpaper: "default",
  fontSize: "medium",
};
