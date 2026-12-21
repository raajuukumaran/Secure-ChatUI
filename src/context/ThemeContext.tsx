import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { Appearance, Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as FileSystem from "expo-file-system/legacy";

import {
  DEFAULT_USER_PREFERENCES,
  type AppTheme,
  type ChatFontSize,
  type ChatTheme,
  type UserPreferences,
  type Wallpaper,
} from "../types/preferences";

type ThemeContextType = {
  appTheme: AppTheme;
  setAppTheme: (theme: AppTheme) => Promise<void>;
  chatTheme: ChatTheme;
  setChatTheme: (theme: ChatTheme) => Promise<void>;
  wallpaper: Wallpaper;
  setWallpaper: (wallpaper: Wallpaper) => Promise<void>;
  customWallpaperUri: string | null;
  setCustomWallpaper: (uri: string | null) => Promise<void>;
  fontSize: ChatFontSize;
  setFontSize: (fontSize: ChatFontSize) => Promise<void>;
  preferences: UserPreferences;
  applyUserPreferences: (preferences: UserPreferences) => Promise<void>;
  setPreferenceOwner: (userId: string | null) => Promise<UserPreferences>;
  profilePic: string | null;
  setProfilePic: (uri: string | null) => Promise<void>;
};

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);
const LEGACY_APP_THEME_KEY = "app_theme";
const LEGACY_CHAT_THEME_KEY = "chat_theme";
const MAX_STORED_PROFILE_PIC_LENGTH = 500_000;
const CUSTOM_WALLPAPER_PREFIX = "securechat:customWallpaper:";

function isAppTheme(value: string | null): value is AppTheme {
  return value === "light" || value === "dark" || value === "system";
}

function isChatTheme(value: string | null): value is ChatTheme {
  return (
    value === "default" ||
    value === "ocean" ||
    value === "sunset" ||
    value === "midnight"
  );
}

function isWallpaper(value: string | null): value is Wallpaper {
  return (
    value === "default" ||
    value === "ocean" ||
    value === "sunset" ||
    value === "forest"
  );
}

function isChatFontSize(value: string | null): value is ChatFontSize {
  return value === "small" || value === "medium" || value === "large";
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [preferences, setPreferencesState] = useState<UserPreferences>(
    DEFAULT_USER_PREFERENCES,
  );
  const preferencesRef = useRef(preferences);
  const ownerIdRef = useRef<string | null>(null);
  const ownerLoadIdRef = useRef(0);
  const [profilePic, setProfilePicState] = useState<string | null>(null);
  const [customWallpaperUri, setCustomWallpaperUri] = useState<string | null>(
    null,
  );
  const customWallpaperUriRef = useRef<string | null>(null);

  useEffect(() => {
    void AsyncStorage.getItem("profile_pic")
      .then((savedPic) => {
        if (savedPic) setProfilePicState(savedPic);
      })
      .catch(async (error) => {
        console.warn("Could not load profile image:", error);
        if (String(error).includes("Row too big to fit into CursorWindow")) {
          try {
            await AsyncStorage.removeItem("profile_pic");
          } catch (cleanupError) {
            console.error("Could not clear the oversized profile image:", cleanupError);
          }
        }
      });
  }, []);

  const commitPreferences = useCallback(async (next: UserPreferences) => {
    preferencesRef.current = next;
    setPreferencesState(next);
    const userId = ownerIdRef.current;
    if (!userId) return;
    const prefix = `securechat:userPreferences:${userId}:`;
    try {
      await AsyncStorage.multiSet([
        [`${prefix}appTheme`, next.appTheme],
        [`${prefix}chatTheme`, next.chatTheme],
        [`${prefix}wallpaper`, next.wallpaper],
        [`${prefix}fontSize`, next.fontSize],
      ]);
    } catch (error) {
      console.error("Could not save this account's appearance preferences:", error);
      throw error;
    }
  }, []);

  const setPreferenceOwner = useCallback(
    async (userId: string | null) => {
      const requestId = ++ownerLoadIdRef.current;
      ownerIdRef.current = userId;
      if (!userId) {
        customWallpaperUriRef.current = null;
        setCustomWallpaperUri(null);
        await commitPreferences(DEFAULT_USER_PREFERENCES);
        return DEFAULT_USER_PREFERENCES;
      }

      const prefix = `securechat:userPreferences:${userId}:`;
      const keys = [
        `${prefix}appTheme`,
        `${prefix}chatTheme`,
        `${prefix}wallpaper`,
        `${prefix}fontSize`,
        `${CUSTOM_WALLPAPER_PREFIX}${userId}`,
      ];
      const [
        savedAppTheme,
        savedChatTheme,
        savedWallpaper,
        savedFontSize,
        savedCustomWallpaper,
      ] = await AsyncStorage.multiGet(keys).then((values) =>
        values.map((entry) => entry[1]),
      );

      if (requestId !== ownerLoadIdRef.current) return preferencesRef.current;

      const hasAccountPreferences = [
        savedAppTheme,
        savedChatTheme,
        savedWallpaper,
        savedFontSize,
      ].some((value) => value !== null);
      let legacyAppTheme: string | null = null;
      let legacyChatTheme: string | null = null;
      if (!hasAccountPreferences) {
        [legacyAppTheme, legacyChatTheme] = await AsyncStorage.multiGet([
          LEGACY_APP_THEME_KEY,
          LEGACY_CHAT_THEME_KEY,
        ]).then((values) => values.map((entry) => entry[1]));
      }

      if (requestId !== ownerLoadIdRef.current) return preferencesRef.current;
      const next: UserPreferences = {
        appTheme: isAppTheme(savedAppTheme)
          ? savedAppTheme
          : isAppTheme(legacyAppTheme)
            ? legacyAppTheme
            : DEFAULT_USER_PREFERENCES.appTheme,
        chatTheme: isChatTheme(savedChatTheme)
          ? savedChatTheme
          : isChatTheme(legacyChatTheme)
            ? legacyChatTheme
            : DEFAULT_USER_PREFERENCES.chatTheme,
        wallpaper: isWallpaper(savedWallpaper)
          ? savedWallpaper
          : DEFAULT_USER_PREFERENCES.wallpaper,
        fontSize: isChatFontSize(savedFontSize)
          ? savedFontSize
          : DEFAULT_USER_PREFERENCES.fontSize,
      };
      customWallpaperUriRef.current = savedCustomWallpaper;
      setCustomWallpaperUri(savedCustomWallpaper);
      await commitPreferences(next);
      if (!hasAccountPreferences) {
        await AsyncStorage.multiRemove([
          LEGACY_APP_THEME_KEY,
          LEGACY_CHAT_THEME_KEY,
        ]);
      }
      return next;
    },
    [commitPreferences],
  );

  const applyUserPreferences = useCallback(
    (next: UserPreferences) => commitPreferences(next),
    [commitPreferences],
  );

  const setAppTheme = useCallback(
    (appTheme: AppTheme) =>
      commitPreferences({ ...preferencesRef.current, appTheme }),
    [commitPreferences],
  );
  const setChatTheme = useCallback(
    (chatTheme: ChatTheme) =>
      commitPreferences({ ...preferencesRef.current, chatTheme }),
    [commitPreferences],
  );
  const setWallpaper = useCallback(
    (wallpaper: Wallpaper) =>
      commitPreferences({ ...preferencesRef.current, wallpaper }),
    [commitPreferences],
  );
  const setCustomWallpaper = useCallback(async (uri: string | null) => {
    const userId = ownerIdRef.current;
    if (!userId) throw new Error("Sign in to save a custom wallpaper.");

    const key = `${CUSTOM_WALLPAPER_PREFIX}${userId}`;
    const previousUri = customWallpaperUriRef.current;
    customWallpaperUriRef.current = uri;
    setCustomWallpaperUri(uri);
    try {
      if (uri) await AsyncStorage.setItem(key, uri);
      else await AsyncStorage.removeItem(key);
    } catch (error) {
      customWallpaperUriRef.current = previousUri;
      setCustomWallpaperUri(previousUri);
      throw error;
    }

    const documentDirectory = FileSystem.documentDirectory;
    if (
      previousUri &&
      previousUri !== uri &&
      documentDirectory &&
      previousUri.startsWith(`${documentDirectory}securechat-wallpaper-`)
    ) {
      try {
        await FileSystem.deleteAsync(previousUri, { idempotent: true });
      } catch (error) {
        console.warn("Could not remove the previous custom wallpaper:", error);
      }
    }
  }, []);
  const setFontSize = useCallback(
    (fontSize: ChatFontSize) =>
      commitPreferences({ ...preferencesRef.current, fontSize }),
    [commitPreferences],
  );

  useEffect(() => {
    if (Platform.OS === "web") return;
    Appearance.setColorScheme(
      preferences.appTheme === "system" ? "unspecified" : preferences.appTheme,
    );
  }, [preferences.appTheme]);

  const setProfilePic = useCallback(async (uri: string | null) => {
    setProfilePicState(uri);
    try {
      if (uri?.startsWith("data:") && uri.length > MAX_STORED_PROFILE_PIC_LENGTH) {
        await AsyncStorage.removeItem("profile_pic");
      } else if (uri) {
        await AsyncStorage.setItem("profile_pic", uri);
      } else {
        await AsyncStorage.removeItem("profile_pic");
      }
    } catch (error) {
      console.warn("Could not cache profile image:", error);
    }
  }, []);

  return (
    <ThemeContext.Provider
      value={{
        appTheme: preferences.appTheme,
        setAppTheme,
        chatTheme: preferences.chatTheme,
        setChatTheme,
        wallpaper: preferences.wallpaper,
        setWallpaper,
        customWallpaperUri,
        setCustomWallpaper,
        fontSize: preferences.fontSize,
        setFontSize,
        preferences,
        applyUserPreferences,
        setPreferenceOwner,
        profilePic,
        setProfilePic,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("useTheme must be used within ThemeProvider");
  return context;
}

export function useAppFontScale() {
  const context = useContext(ThemeContext);
  const fontSize = context?.fontSize ?? DEFAULT_USER_PREFERENCES.fontSize;
  return fontSize === "small" ? 0.9 : fontSize === "large" ? 1.2 : 1;
}

export function getChatColors(chatTheme: ChatTheme, isDark: boolean) {
  const palettes = {
    default: { light: "#DDF5E5", dark: "#234B33" },
    ocean: { light: "#DBEAFE", dark: "#1E3A8A" },
    sunset: { light: "#FFEDD5", dark: "#7C2D12" },
    midnight: { light: "#E2E8F0", dark: "#334155" },
  };
  return isDark ? palettes[chatTheme].dark : palettes[chatTheme].light;
}

export function getChatWallpaperColor(wallpaper: Wallpaper, isDark: boolean) {
  const palettes = {
    default: { light: "#F5F8F6", dark: "#141E18" },
    ocean: { light: "#EAF4FD", dark: "#101E2B" },
    sunset: { light: "#FFF5EB", dark: "#2B1D18" },
    forest: { light: "#EAF4EC", dark: "#13241A" },
  };
  return isDark ? palettes[wallpaper].dark : palettes[wallpaper].light;
}
