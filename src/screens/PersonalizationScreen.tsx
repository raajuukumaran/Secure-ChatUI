import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
  useColorScheme,
} from "react-native";
import { ScaledText as Text } from "../components/ScaledText";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";

import { useTheme } from "../context/ThemeContext";
import type {
  AppTheme,
  ChatFontSize,
  ChatTheme,
  UserPreferences,
  Wallpaper,
} from "../types/preferences";

export type PersonalizationSection =
  | "chat-themes"
  | "wallpapers"
  | "font-size";

type Props = {
  initialSection: PersonalizationSection;
  preferences: UserPreferences;
  connected: boolean;
  onBack: () => void;
  onChange: (preferences: UserPreferences) => Promise<boolean>;
};

const TABS: { key: PersonalizationSection; title: string }[] = [
  { key: "chat-themes", title: "Themes" },
  { key: "wallpapers", title: "Wallpapers" },
  { key: "font-size", title: "Text size" },
];

const APP_THEMES: { key: AppTheme; title: string }[] = [
  { key: "system", title: "Use device setting" },
  { key: "light", title: "Light" },
  { key: "dark", title: "Dark" },
];

const CHAT_THEMES: {
  key: ChatTheme;
  title: string;
  color: string;
}[] = [
  { key: "default", title: "Classic", color: "#168553" },
  { key: "ocean", title: "Ocean", color: "#2563EB" },
  { key: "sunset", title: "Sunset", color: "#EA580C" },
  { key: "midnight", title: "Midnight", color: "#475569" },
];

const WALLPAPERS: {
  key: Wallpaper;
  title: string;
  light: string;
  dark: string;
}[] = [
  { key: "default", title: "Soft neutral", light: "#F5F8F6", dark: "#141E18" },
  { key: "ocean", title: "Ocean mist", light: "#EAF4FD", dark: "#101E2B" },
  { key: "sunset", title: "Warm sunset", light: "#FFF5EB", dark: "#2B1D18" },
  { key: "forest", title: "Forest", light: "#EAF4EC", dark: "#13241A" },
];

const FONT_SIZES: { key: ChatFontSize; title: string; preview: string }[] =
  [
    { key: "small", title: "Small", preview: "A quick message" },
    { key: "medium", title: "Medium", preview: "A quick message" },
    { key: "large", title: "Large", preview: "A quick message" },
  ];

const themes = {
  light: {
    background: "#FFFFFF",
    surface: "#F8FAF8",
    text: "#153C2B",
    secondaryText: "#748079",
    accent: "#168553",
    border: "#E5EBE7",
    selected: "#E7F5EC",
    error: "#C43D3D",
  },
  dark: {
    background: "#101713",
    surface: "#151F19",
    text: "#E8F2EB",
    secondaryText: "#A4B3A8",
    accent: "#63D995",
    border: "#29372E",
    selected: "#203729",
    error: "#FF8989",
  },
};

type ThemeColors = typeof themes.light;

export default function PersonalizationScreen({
  initialSection,
  preferences,
  connected,
  onBack,
  onChange,
}: Props) {
  const [section, setSection] = useState(initialSection);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [draftState, setDraftState] = useState({
    source: preferences,
    value: preferences,
  });
  const draftPreferences =
    draftState.source === preferences ? draftState.value : preferences;
  const systemColorScheme = useColorScheme();
  const { appTheme } = useTheme();
  const isDark =
    appTheme === "system" ? systemColorScheme === "dark" : appTheme === "dark";
  const theme: ThemeColors = isDark ? themes.dark : themes.light;
  const styles = useMemo(() => createStyles(theme), [theme]);

  const title =
    section === "chat-themes"
      ? "Chat themes"
      : section === "wallpapers"
        ? "Wallpapers"
        : "Font size";

  const hasChanges =
    draftPreferences.appTheme !== preferences.appTheme ||
    draftPreferences.chatTheme !== preferences.chatTheme ||
    draftPreferences.wallpaper !== preferences.wallpaper ||
    draftPreferences.fontSize !== preferences.fontSize;

  const update = (patch: Partial<UserPreferences>) => {
    if (saving) return;
    setDraftState({
      source: preferences,
      value: { ...draftPreferences, ...patch },
    });
    setError("");
  };

  const applyChanges = async () => {
    if (!connected || saving || !hasChanges) return;
    setSaving(true);
    setError("");
    try {
      if (!(await onChange(draftPreferences))) {
        setError("SecureChat is offline. Reconnect and try again.");
      }
    } catch (caught) {
      console.error("Could not save appearance settings:", caught);
      setError(
        caught instanceof Error
          ? caught.message
          : "Your settings could not be saved. Please try again.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top", "left", "right", "bottom"]}>
      <View style={styles.header}>
        <TouchableOpacity
          onPress={onBack}
          style={styles.backButton}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="arrow-back" size={23} color={theme.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{title}</Text>
        {saving ? (
          <ActivityIndicator size="small" color={theme.accent} />
        ) : (
          <View style={styles.headerSpacer} />
        )}
      </View>

      <View style={styles.tabRow}>
        {TABS.map((tab) => {
          const active = section === tab.key;
          return (
            <TouchableOpacity
              key={tab.key}
              onPress={() => {
                setSection(tab.key);
                setError("");
              }}
              style={[styles.tab, active && styles.activeTab]}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
            >
              <Text style={[styles.tabText, active && styles.activeTabText]}>
                {tab.title}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.accountNote}>
          <Ionicons name="person-circle-outline" size={19} color={theme.accent} />
          <Text style={styles.accountNoteText}>
            These settings are saved to your account and do not change anyone
            else&apos;s experience.
          </Text>
        </View>

        {section === "chat-themes" ? (
          <>
            <Text style={styles.sectionTitle}>App appearance</Text>
            <View style={styles.optionList}>
              {APP_THEMES.map((option) => (
                <OptionRow
                  key={option.key}
                  title={option.title}
                  selected={draftPreferences.appTheme === option.key}
                  disabled={saving}
                  theme={theme}
                  onPress={() => update({ appTheme: option.key })}
                />
              ))}
            </View>

            <Text style={styles.sectionTitle}>Message color</Text>
            <View style={styles.choiceGrid}>
              {CHAT_THEMES.map((option) => (
                <TouchableOpacity
                  key={option.key}
                  onPress={() => update({ chatTheme: option.key })}
                  disabled={saving}
                  style={[
                    styles.choiceCard,
                    draftPreferences.chatTheme === option.key && styles.selectedCard,
                  ]}
                  accessibilityRole="radio"
                  accessibilityState={{
                    selected: draftPreferences.chatTheme === option.key,
                    disabled: saving,
                  }}
                >
                  <View
                    style={[
                      styles.colorSample,
                      { backgroundColor: option.color },
                    ]}
                  >
                    <Ionicons name="chatbubble" size={20} color="#FFFFFF" />
                  </View>
                  <Text style={styles.choiceTitle}>{option.title}</Text>
                  {draftPreferences.chatTheme === option.key && (
                    <Ionicons name="checkmark-circle" size={18} color={theme.accent} />
                  )}
                </TouchableOpacity>
              ))}
            </View>
          </>
        ) : section === "wallpapers" ? (
          <>
            <Text style={styles.sectionTitle}>Chat background</Text>
            <Text style={styles.helperText}>
              Choose a background color for your conversations.
            </Text>
            <View style={styles.choiceGrid}>
              {WALLPAPERS.map((option) => (
                <TouchableOpacity
                  key={option.key}
                  onPress={() => update({ wallpaper: option.key })}
                  disabled={saving}
                  style={[
                    styles.wallpaperCard,
                    draftPreferences.wallpaper === option.key && styles.selectedCard,
                  ]}
                  accessibilityRole="radio"
                  accessibilityState={{
                    selected: draftPreferences.wallpaper === option.key,
                    disabled: saving,
                  }}
                >
                  <View
                    style={[
                      styles.wallpaperSample,
                      { backgroundColor: isDark ? option.dark : option.light },
                    ]}
                  >
                    <View style={[styles.sampleBubble, { backgroundColor: theme.accent }]} />
                    <View style={[styles.sampleBubble, styles.sampleBubbleOther]} />
                    <View style={[styles.sampleBubble, { backgroundColor: theme.accent }]} />
                  </View>
                  <View style={styles.choiceFooter}>
                    <Text style={styles.choiceTitle}>{option.title}</Text>
                    {draftPreferences.wallpaper === option.key && (
                      <Ionicons name="checkmark-circle" size={18} color={theme.accent} />
                    )}
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          </>
        ) : (
          <>
            <Text style={styles.sectionTitle}>Message text</Text>
            <Text style={styles.helperText}>
              This changes text size throughout SecureChat, including chats,
              games, and settings.
            </Text>
            <View style={styles.optionList}>
              {FONT_SIZES.map((option) => (
                <TouchableOpacity
                  key={option.key}
                  onPress={() => update({ fontSize: option.key })}
                  disabled={saving}
                  style={[
                    styles.fontOption,
                    draftPreferences.fontSize === option.key && styles.selectedCard,
                  ]}
                  accessibilityRole="radio"
                  accessibilityState={{
                    selected: draftPreferences.fontSize === option.key,
                    disabled: saving,
                  }}
                >
                  <View style={styles.fontPreview}>
                    <Text
                      style={[
                        styles.previewText,
                        option.key === "small" && styles.previewSmall,
                        option.key === "large" && styles.previewLarge,
                      ]}
                    >
                      {option.preview}
                    </Text>
                  </View>
                  <Text style={styles.choiceTitle}>{option.title}</Text>
                  {draftPreferences.fontSize === option.key && (
                    <Ionicons name="checkmark-circle" size={18} color={theme.accent} />
                  )}
                </TouchableOpacity>
              ))}
            </View>
          </>
        )}

        {!!error && <Text style={styles.errorText}>{error}</Text>}
      </ScrollView>
      <View style={styles.applyBar}>
        <Text style={styles.applyHint}>
          {!connected
            ? "Sign in and reconnect to save your changes."
            : hasChanges
              ? "Your changes are not saved yet."
              : "Your settings are up to date."}
        </Text>
        <TouchableOpacity
          onPress={() => void applyChanges()}
          disabled={!connected || saving || !hasChanges}
          style={[
            styles.applyButton,
            (!connected || saving || !hasChanges) && styles.applyButtonDisabled,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Apply appearance changes"
          accessibilityState={{
            disabled: !connected || saving || !hasChanges,
          }}
        >
          {saving ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.applyButtonText}>Apply changes</Text>
          )}
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

function OptionRow({
  title,
  selected,
  disabled,
  theme,
  onPress,
}: {
  title: string;
  selected: boolean;
  disabled: boolean;
  theme: ThemeColors;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      style={[
        rowStyles.row,
        { borderColor: theme.border },
        selected && { backgroundColor: theme.selected },
      ]}
      accessibilityRole="radio"
      accessibilityState={{ selected, disabled }}
    >
      <Text style={[rowStyles.label, { color: theme.text }]}>{title}</Text>
      <Ionicons
        name={selected ? "radio-button-on" : "radio-button-off"}
        size={21}
        color={selected ? theme.accent : theme.secondaryText}
      />
    </TouchableOpacity>
  );
}

const rowStyles = StyleSheet.create({
  row: {
    minHeight: 54,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
    borderRadius: 13,
  },
  label: { fontSize: 15, fontWeight: "600" },
});

function createStyles(theme: ThemeColors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: theme.background },
    header: {
      minHeight: 58,
      paddingHorizontal: 12,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.border,
    },
    backButton: {
      width: 40,
      height: 44,
      alignItems: "center",
      justifyContent: "center",
    },
    headerTitle: { flex: 1, color: theme.text, fontSize: 18, fontWeight: "700" },
    headerSpacer: { width: 18 },
    tabRow: {
      flexDirection: "row",
      paddingHorizontal: 12,
      paddingTop: 12,
      gap: 8,
    },
    tab: {
      flex: 1,
      minHeight: 40,
      paddingHorizontal: 5,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 12,
      backgroundColor: theme.surface,
    },
    activeTab: { backgroundColor: theme.selected },
    tabText: { color: theme.secondaryText, fontSize: 12, fontWeight: "600" },
    activeTabText: { color: theme.accent },
    content: { padding: 16, paddingBottom: 32, gap: 12 },
    applyBar: {
      paddingHorizontal: 16,
      paddingTop: 10,
      paddingBottom: 12,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.border,
      backgroundColor: theme.background,
      gap: 8,
    },
    applyHint: {
      color: theme.secondaryText,
      fontSize: 12,
      textAlign: "center",
    },
    applyButton: {
      minHeight: 48,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 13,
      backgroundColor: theme.accent,
    },
    applyButtonDisabled: { opacity: 0.45 },
    applyButtonText: { color: "#FFFFFF", fontSize: 15, fontWeight: "700" },
    accountNote: {
      flexDirection: "row",
      gap: 9,
      alignItems: "center",
      padding: 12,
      borderRadius: 14,
      backgroundColor: theme.surface,
    },
    accountNoteText: {
      flex: 1,
      color: theme.secondaryText,
      fontSize: 12,
      lineHeight: 17,
    },
    sectionTitle: {
      marginTop: 8,
      color: theme.text,
      fontSize: 15,
      fontWeight: "700",
    },
    helperText: { marginTop: -7, color: theme.secondaryText, fontSize: 13 },
    optionList: { gap: 8 },
    choiceGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
    choiceCard: {
      flexGrow: 1,
      flexBasis: "45%",
      minHeight: 105,
      padding: 12,
      flexDirection: "row",
      alignItems: "center",
      gap: 9,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 14,
      backgroundColor: theme.surface,
    },
    selectedCard: {
      borderColor: theme.accent,
      backgroundColor: theme.selected,
    },
    colorSample: {
      width: 42,
      height: 42,
      borderRadius: 12,
      alignItems: "center",
      justifyContent: "center",
    },
    choiceTitle: {
      flex: 1,
      color: theme.text,
      fontSize: 13,
      fontWeight: "600",
    },
    wallpaperCard: {
      flexBasis: "47%",
      flexGrow: 1,
      padding: 9,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 14,
      backgroundColor: theme.surface,
    },
    wallpaperSample: {
      height: 90,
      borderRadius: 9,
      padding: 8,
      justifyContent: "space-around",
      alignItems: "flex-start",
    },
    sampleBubble: { width: "58%", height: 13, borderRadius: 7 },
    sampleBubbleOther: {
      width: "50%",
      height: 13,
      alignSelf: "flex-end",
      backgroundColor: "#FFFFFF",
    },
    choiceFooter: {
      minHeight: 32,
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
    },
    fontOption: {
      minHeight: 66,
      paddingHorizontal: 14,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 13,
      backgroundColor: theme.surface,
    },
    fontPreview: { flex: 1 },
    previewText: { color: theme.text, fontSize: 15 },
    previewSmall: { fontSize: 12 },
    previewLarge: { fontSize: 19 },
    errorText: {
      color: theme.error,
      fontSize: 13,
      textAlign: "center",
    },
  });
}
