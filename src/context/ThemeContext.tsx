import React, { createContext, useContext, useEffect, useState } from "react";
import { Appearance, Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

type AppTheme = "light" | "dark" | "system";
type ChatTheme = "default" | "ocean" | "sunset" | "midnight";

type ThemeContextType = {
  appTheme: AppTheme;
  setAppTheme: (theme: AppTheme) => void;
  chatTheme: ChatTheme;
  setChatTheme: (theme: ChatTheme) => void;
  profilePic: string | null;
  setProfilePic: (uri: string | null) => void;
};

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [appTheme, setAppThemeState] = useState<AppTheme>("system");
  const [chatTheme, setChatThemeState] = useState<ChatTheme>("default");
  const [profilePic, setProfilePicState] = useState<string | null>(null);

  // Load from storage on mount
  useEffect(() => {
    (async () => {
      const savedAppTheme = (await AsyncStorage.getItem("app_theme")) as AppTheme;
      const savedChatTheme = (await AsyncStorage.getItem("chat_theme")) as ChatTheme;
      const savedPic = await AsyncStorage.getItem("profile_pic");

      if (savedAppTheme) setAppThemeState(savedAppTheme);
      if (savedChatTheme) setChatThemeState(savedChatTheme);
      if (savedPic) setProfilePicState(savedPic);
    })();
  }, []);

  // Handle OS Appearance (Native only)
  useEffect(() => {
    if (Platform.OS !== "web") {
      if (appTheme === "system") {
        Appearance.setColorScheme("unspecified");
      } else {
        Appearance.setColorScheme(appTheme);
      }
    }
  }, [appTheme]);

  const setAppTheme = async (theme: AppTheme) => {
    setAppThemeState(theme);
    await AsyncStorage.setItem("app_theme", theme);
  };

  const setChatTheme = async (theme: ChatTheme) => {
    setChatThemeState(theme);
    await AsyncStorage.setItem("chat_theme", theme);
  };

  const setProfilePic = async (uri: string | null) => {
    setProfilePicState(uri);
    if (uri) {
      await AsyncStorage.setItem("profile_pic", uri);
    } else {
      await AsyncStorage.removeItem("profile_pic");
    }
  };

  return (
    <ThemeContext.Provider
      value={{
        appTheme,
        setAppTheme,
        chatTheme,
        setChatTheme,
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

// Helper to get Chat Bubble Colors
export function getChatColors(chatTheme: ChatTheme, isDark: boolean) {
  const palettes = {
    default: { light: "#DDF5E5", dark: "#234B33" },
    ocean: { light: "#DBEAFE", dark: "#1E3A8A" },
    sunset: { light: "#FFEDD5", dark: "#7C2D12" },
    midnight: { light: "#E2E8F0", dark: "#334155" },
  };
  return isDark ? palettes[chatTheme].dark : palettes[chatTheme].light;
}