import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
  useColorScheme,
} from "react-native";
import {
  ScaledText as Text,
  ScaledTextInput as TextInput,
} from "../ScaledText";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import FastTranslator from "fast-mlkit-translate-text";
import * as Speech from "expo-speech";
import {
  ExpoSpeechRecognitionModule,
  useSpeechRecognitionEvent,
} from "expo-speech-recognition";
import { useTheme } from "../../context/ThemeContext";

type Props = {
  onBack: () => void;
};

type Language = {
  name: string;
  code: string;
  region: "india" | "global";
};

const LANGUAGES: Language[] = [
  { name: "Tamil", code: "Tamil", region: "india" },
  { name: "Hindi", code: "Hindi", region: "india" },
  { name: "Bengali", code: "Bengali", region: "india" },
  { name: "Gujarati", code: "Gujarati", region: "india" },
  { name: "Kannada", code: "Kannada", region: "india" },
  { name: "Marathi", code: "Marathi", region: "india" },
  { name: "Telugu", code: "Telugu", region: "india" },
  { name: "Urdu", code: "Urdu", region: "india" },
  { name: "English", code: "English", region: "global" },
  { name: "Spanish", code: "Spanish", region: "global" },
  { name: "French", code: "French", region: "global" },
  { name: "German", code: "German", region: "global" },
  { name: "Arabic", code: "Arabic", region: "global" },
  { name: "Chinese", code: "Chinese", region: "global" },
  { name: "Japanese", code: "Japanese", region: "global" },
  { name: "Korean", code: "Korean", region: "global" },
  { name: "Portuguese", code: "Portuguese", region: "global" },
  { name: "Russian", code: "Russian", region: "global" },
  { name: "Italian", code: "Italian", region: "global" },
  { name: "Afrikaans", code: "Afrikaans", region: "global" },
  { name: "Albanian", code: "Albanian", region: "global" },
  { name: "Belarusian", code: "Belarusian", region: "global" },
  { name: "Bulgarian", code: "Bulgarian", region: "global" },
  { name: "Catalan", code: "Catalan", region: "global" },
  { name: "Croatian", code: "Croatian", region: "global" },
  { name: "Czech", code: "Czech", region: "global" },
  { name: "Danish", code: "Danish", region: "global" },
  { name: "Dutch", code: "Dutch", region: "global" },
  { name: "Esperanto", code: "Esperanto", region: "global" },
  { name: "Estonian", code: "Estonian", region: "global" },
  { name: "Finnish", code: "Finnish", region: "global" },
  { name: "Galician", code: "Galician", region: "global" },
  { name: "Georgian", code: "Georgian", region: "global" },
  { name: "Greek", code: "Greek", region: "global" },
  { name: "Haitian", code: "Haitian", region: "global" },
  { name: "Hebrew", code: "Hebrew", region: "global" },
  { name: "Hungarian", code: "Hungarian", region: "global" },
  { name: "Icelandic", code: "Icelandic", region: "global" },
  { name: "Indonesian", code: "Indonesian", region: "global" },
  { name: "Irish", code: "Irish", region: "global" },
  { name: "Latvian", code: "Latvian", region: "global" },
  { name: "Lithuanian", code: "Lithuanian", region: "global" },
  { name: "Macedonian", code: "Macedonian", region: "global" },
  { name: "Malay", code: "Malay", region: "global" },
  { name: "Maltese", code: "Maltese", region: "global" },
  { name: "Norwegian", code: "Norwegian", region: "global" },
  { name: "Persian", code: "Persian", region: "global" },
  { name: "Polish", code: "Polish", region: "global" },
  { name: "Romanian", code: "Romanian", region: "global" },
  { name: "Slovak", code: "Slovak", region: "global" },
  { name: "Slovenian", code: "Slovenian", region: "global" },
  { name: "Swahili", code: "Swahili", region: "global" },
  { name: "Swedish", code: "Swedish", region: "global" },
  { name: "Tagalog", code: "Tagalog", region: "global" },
  { name: "Thai", code: "Thai", region: "global" },
  { name: "Turkish", code: "Turkish", region: "global" },
  { name: "Ukrainian", code: "Ukrainian", region: "global" },
  { name: "Vietnamese", code: "Vietnamese", region: "global" },
  { name: "Welsh", code: "Welsh", region: "global" },
];

const LOCALE_MAP: Record<string, string> = {
  Tamil: "ta-IN",
  Hindi: "hi-IN",
  Bengali: "bn-IN",
  Gujarati: "gu-IN",
  Kannada: "kn-IN",
  Marathi: "mr-IN",
  Telugu: "te-IN",
  Urdu: "ur-PK",
  English: "en-US",
  Spanish: "es-ES",
  French: "fr-FR",
  German: "de-DE",
  Arabic: "ar-SA",
  Chinese: "zh-CN",
  Japanese: "ja-JP",
  Korean: "ko-KR",
  Portuguese: "pt-PT",
  Russian: "ru-RU",
  Italian: "it-IT",
  Dutch: "nl-NL",
  Turkish: "tr-TR",
  Thai: "th-TH",
  Vietnamese: "vi-VN",
  Indonesian: "id-ID",
  Malay: "ms-MY",
  Polish: "pl-PL",
  Swedish: "sv-SE",
  Danish: "da-DK",
  Norwegian: "nb-NO",
  Finnish: "fi-FI",
  Greek: "el-GR",
  Hebrew: "he-IL",
  Czech: "cs-CZ",
  Romanian: "ro-RO",
  Hungarian: "hu-HU",
  Ukrainian: "uk-UA",
  Persian: "fa-IR",
};

const themes = {
  light: {
    background: "#F7FAF8",
    surface: "#FFFFFF",
    surfaceAlt: "#F1F5F2",
    text: "#0E2E1F",
    secondaryText: "#6B7C74",
    mutedText: "#9AA7A0",
    accent: "#12A659",
    accentSoft: "#E6F7EE",
    accentSoftBorder: "#B8E6CD",
    border: "#E4EBE7",
    error: "#C43D3D",
    sheetHandle: "#D3DFD8",
  },
  dark: {
    background: "#0B1410",
    surface: "#121D17",
    surfaceAlt: "#182620",
    text: "#EAF6EE",
    secondaryText: "#9DB1A5",
    mutedText: "#7A8F83",
    accent: "#3EE08A",
    accentSoft: "rgba(62, 224, 138, 0.15)",
    accentSoftBorder: "rgba(62, 224, 138, 0.35)",
    border: "#213029",
    error: "#FF8A8A",
    sheetHandle: "#2C3D34",
  },
};

type ThemeColors = typeof themes.light;

export default function TranslationScreen({ onBack }: Props) {
  const insets = useSafeAreaInsets();
  const systemColorScheme = useColorScheme();
  const { appTheme } = useTheme();

  const isDark =
    appTheme === "system" ? systemColorScheme === "dark" : appTheme === "dark";
  const theme: ThemeColors = isDark ? themes.dark : themes.light;
  const styles = useMemo(() => createStyles(theme), [theme]);

  // Default Tamil -> English
  const [sourceLanguage, setSourceLanguage] = useState<Language>(
    LANGUAGES.find((l) => l.name === "Tamil")!,
  );
  const [targetLanguage, setTargetLanguage] = useState<Language>(
    LANGUAGES.find((l) => l.name === "English")!,
  );

  const [sourceText, setSourceText] = useState("");
  const [translated, setTranslated] = useState<string | null>(null);
  const [translating, setTranslating] = useState(false);
  const [errorText, setErrorText] = useState("");
  const [isSpeaking, setIsSpeaking] = useState(false);

  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerMode, setPickerMode] = useState<"source" | "target">("target");
  const [search, setSearch] = useState("");

  const [isListening, setIsListening] = useState(false);

  useSpeechRecognitionEvent("start", () => setIsListening(true));
  useSpeechRecognitionEvent("end", () => setIsListening(false));
  useSpeechRecognitionEvent("result", (event: any) => {
    const text = event?.results?.[0]?.transcript ?? "";
    if (text) {
      setSourceText((prev) => (prev ? prev.trim() + " " + text : text));
    }
  });
  useSpeechRecognitionEvent("error", (event: any) => {
    console.warn("Speech error:", event);
    setIsListening(false);
  });

  const startListening = useCallback(async () => {
    try {
      const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(
          "Permission needed",
          "Microphone access is required for voice input.",
        );
        return;
      }
      const locale = LOCALE_MAP[sourceLanguage.name] || "en-US";
      ExpoSpeechRecognitionModule.start({
        lang: locale,
        interimResults: false,
        continuous: false,
      });
    } catch (e) {
      console.warn("startListening failed:", e);
    }
  }, [sourceLanguage.name]);

  const stopListening = useCallback(() => {
    try {
      ExpoSpeechRecognitionModule.stop();
    } catch {}
  }, []);

  const speakTranslation = useCallback(async () => {
    if (!translated) return;
    try {
      if (isSpeaking) {
        await Speech.stop();
        setIsSpeaking(false);
        return;
      }
      const locale = LOCALE_MAP[targetLanguage.name] || "en-US";
      setIsSpeaking(true);
      Speech.speak(translated, {
        language: locale,
        onDone: () => setIsSpeaking(false),
        onStopped: () => setIsSpeaking(false),
        onError: () => setIsSpeaking(false),
      });
    } catch (e) {
      setIsSpeaking(false);
      console.warn("TTS failed:", e);
    }
  }, [translated, isSpeaking, targetLanguage.name]);

  const filteredLanguages = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return LANGUAGES;
    return LANGUAGES.filter(
      (l) =>
        l.name.toLowerCase().includes(q) || l.code.toLowerCase().includes(q),
    );
  }, [search]);

  const indianLanguages = useMemo(
    () => filteredLanguages.filter((l) => l.region === "india"),
    [filteredLanguages],
  );

  const globalLanguages = useMemo(
    () => filteredLanguages.filter((l) => l.region === "global"),
    [filteredLanguages],
  );

  const openPicker = (mode: "source" | "target") => {
    setPickerMode(mode);
    setSearch("");
    setPickerOpen(true);
  };

  const selectLanguage = (lang: Language) => {
    if (pickerMode === "source") setSourceLanguage(lang);
    else setTargetLanguage(lang);
    setPickerOpen(false);
    setTranslated(null);
    setErrorText("");
  };

  const swapLanguages = () => {
    const temp = sourceLanguage;
    setSourceLanguage(targetLanguage);
    setTargetLanguage(temp);
    setTranslated(null);
    setErrorText("");
  };

  const canTranslate =
    sourceText.trim().length > 0 && !translating && !!targetLanguage;

  const runTranslation = useCallback(async () => {
    const trimmed = sourceText.trim();
    if (!trimmed || !targetLanguage) return;

    setTranslating(true);
    setErrorText("");
    setTranslated(null);

    try {
      await FastTranslator.prepare({
        source: sourceLanguage.code as any,
        target: targetLanguage.code as any,
        downloadIfNeeded: true,
      });

      const result = await FastTranslator.translate(trimmed);
      setTranslated(result);
    } catch (err) {
      console.warn("Translation failed:", err);
      setErrorText("Translation failed. Check the language pair is supported.");
    } finally {
      setTranslating(false);
    }
  }, [sourceText, sourceLanguage, targetLanguage]);

  return (
    <SafeAreaView style={styles.safe} edges={["top", "left", "right", "bottom"]}>
      <View style={styles.header}>
        <TouchableOpacity
          onPress={onBack}
          style={styles.iconButton}
          accessibilityLabel="Go back"
        >
          <Ionicons name="chevron-back" size={22} color={theme.text} />
        </TouchableOpacity>

        <View style={styles.headerTitleWrap}>
          <Text style={styles.headerTitle}>Translate</Text>
          <View
            style={[
              styles.pill,
              {
                backgroundColor: theme.accentSoft,
                borderColor: theme.accentSoftBorder,
              },
            ]}
          >
            <Ionicons name="language-outline" size={11} color={theme.accent} />
            <Text style={styles.pillText}>On-device</Text>
          </View>
        </View>

        <View style={{ width: 40 }} />
      </View>

      <ScrollView
        contentContainerStyle={{
          padding: 16,
          paddingBottom: Math.max(24, insets.bottom + 24),
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.sectionTitle}>LANGUAGES</Text>
        <View style={styles.languageRow}>
          <TouchableOpacity
            style={styles.langBox}
            onPress={() => openPicker("source")}
            activeOpacity={0.7}
          >
            <Text style={styles.langLabel}>From</Text>
            <Text style={styles.langValue} numberOfLines={1}>
              {sourceLanguage.name}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.swapButton}
            onPress={swapLanguages}
            accessibilityLabel="Swap languages"
          >
            <Ionicons name="swap-horizontal" size={20} color={theme.accent} />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.langBox}
            onPress={() => openPicker("target")}
            activeOpacity={0.7}
          >
            <Text style={styles.langLabel}>To</Text>
            <Text style={styles.langValue} numberOfLines={1}>
              {targetLanguage.name}
            </Text>
          </TouchableOpacity>
        </View>

        <Text style={[styles.sectionTitle, { marginTop: 16 }]}>
          ENTER {sourceLanguage.name.toUpperCase()} TEXT
        </Text>
        <View style={styles.inputCard}>
          <TextInput
            style={styles.input}
            placeholder={`Type or paste ${sourceLanguage.name} text here…`}
            placeholderTextColor={theme.mutedText}
            value={sourceText}
            onChangeText={(t) => {
              setSourceText(t);
              if (errorText) setErrorText("");
            }}
            multiline
            textAlignVertical="top"
            autoCapitalize="sentences"
            autoCorrect
          />

          <View style={styles.inputFooter}>
            <TouchableOpacity
              style={[
                styles.voiceButton,
                isListening && { backgroundColor: theme.error },
              ]}
              onPress={isListening ? stopListening : startListening}
              activeOpacity={0.85}
            >
              <Ionicons
                name={isListening ? "stop" : "mic"}
                size={16}
                color="#fff"
              />
              <Text style={styles.voiceButtonText}>
                {isListening ? "Listening…" : "Speak"}
              </Text>
            </TouchableOpacity>

            <View style={styles.inputRight}>
              <Text style={styles.charCount}>{sourceText.length} chars</Text>
              {sourceText.length > 0 && (
                <TouchableOpacity
                  onPress={() => {
                    setSourceText("");
                    setTranslated(null);
                    setErrorText("");
                  }}
                  hitSlop={8}
                >
                  <Ionicons
                    name="close-circle"
                    size={18}
                    color={theme.mutedText}
                  />
                </TouchableOpacity>
              )}
            </View>
          </View>
        </View>

        <TouchableOpacity
          style={[
            styles.primaryButton,
            { backgroundColor: theme.accent, opacity: canTranslate ? 1 : 0.5 },
          ]}
          onPress={() => void runTranslation()}
          disabled={!canTranslate}
          activeOpacity={0.85}
        >
          <Ionicons name="language" size={18} color="#fff" />
          <Text style={styles.primaryButtonText}>
            {translating
              ? "Translating…"
              : `Translate to ${targetLanguage.name}`}
          </Text>
        </TouchableOpacity>

        {translated ? (
          <>
            <Text style={[styles.sectionTitle, { marginTop: 20 }]}>
              TRANSLATION · {targetLanguage.name.toUpperCase()}
            </Text>
            <View style={styles.resultCard}>
              <View style={styles.resultHeader}>
                <View
                  style={[styles.resultDot, { backgroundColor: theme.accent }]}
                />
                <Text style={styles.resultLabel}>{targetLanguage.name}</Text>

                <TouchableOpacity
                  onPress={speakTranslation}
                  style={styles.speakerButton}
                  accessibilityLabel="Speak translation"
                >
                  <Ionicons
                    name={isSpeaking ? "volume-mute" : "volume-high"}
                    size={20}
                    color={theme.accent}
                  />
                </TouchableOpacity>
              </View>
              <Text style={styles.resultText} selectable>
                {translated}
              </Text>
            </View>
          </>
        ) : null}

        {errorText ? (
          <View style={[styles.resultCard, { borderColor: theme.error }]}>
            <Text style={[styles.resultText, { color: theme.error }]}>
              {errorText}
            </Text>
          </View>
        ) : null}
      </ScrollView>

      {translating && (
        <View style={styles.loadingOverlay}>
          <View style={styles.loadingCard}>
            <ActivityIndicator size="large" color={theme.accent} />
            <Text style={styles.loadingText}>
              Translating {sourceLanguage.name} → {targetLanguage.name}…
            </Text>
            <Text style={styles.loadingHint}>
              First use downloads a small language model.
            </Text>
          </View>
        </View>
      )}

      <Modal
        visible={pickerOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setPickerOpen(false)}
      >
        <Pressable style={styles.overlay} onPress={() => setPickerOpen(false)}>
          <Pressable
            style={[
              styles.sheet,
              { paddingBottom: Math.max(16, insets.bottom + 16) },
            ]}
            onPress={() => {}}
          >
            <View
              style={[styles.sheetHandle, { backgroundColor: theme.sheetHandle }]}
            />
            <Text style={styles.sheetTitle}>
              {pickerMode === "source" ? "Translate from…" : "Translate to…"}
            </Text>

            <View style={styles.searchBox}>
              <Ionicons
                name="search-outline"
                size={18}
                color={theme.secondaryText}
              />
              <TextInput
                style={styles.searchInput}
                placeholder="Search language"
                placeholderTextColor={theme.mutedText}
                value={search}
                onChangeText={setSearch}
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>

            <ScrollView
              style={{ maxHeight: 380 }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {indianLanguages.length > 0 && (
                <>
                  <Text style={styles.groupLabel}>INDIAN LANGUAGES</Text>
                  {indianLanguages.map((lang) => (
                    <LanguageRow
                      key={lang.code}
                      language={lang}
                      theme={theme}
                      selected={
                        (pickerMode === "source"
                          ? sourceLanguage
                          : targetLanguage
                        ).code === lang.code
                      }
                      onPress={() => selectLanguage(lang)}
                    />
                  ))}
                </>
              )}

              {globalLanguages.length > 0 && (
                <>
                  <Text style={styles.groupLabel}>ALL LANGUAGES</Text>
                  {globalLanguages.map((lang) => (
                    <LanguageRow
                      key={lang.code}
                      language={lang}
                      theme={theme}
                      selected={
                        (pickerMode === "source"
                          ? sourceLanguage
                          : targetLanguage
                        ).code === lang.code
                      }
                      onPress={() => selectLanguage(lang)}
                    />
                  ))}
                </>
              )}

              {filteredLanguages.length === 0 && (
                <Text style={styles.emptyText}>
                  No language matches “{search}”.
                </Text>
              )}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

function LanguageRow({
  language,
  theme,
  selected,
  onPress,
}: {
  language: Language;
  theme: ThemeColors;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingVertical: 14,
        paddingHorizontal: 4,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: theme.border,
      }}
    >
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 15, fontWeight: "600", color: theme.text }}>
          {language.name}
        </Text>
        <Text
          style={{
            fontSize: 11,
            color: theme.secondaryText,
            marginTop: 2,
            textTransform: "uppercase",
            letterSpacing: 0.6,
          }}
        >
          {language.code}
        </Text>
      </View>
      {selected ? (
        <Ionicons name="checkmark-circle" size={20} color={theme.accent} />
      ) : (
        <Ionicons name="chevron-forward" size={18} color={theme.mutedText} />
      )}
    </TouchableOpacity>
  );
}

function createStyles(theme: ThemeColors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: theme.background },

    header: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 10,
      paddingVertical: 10,
      gap: 6,
    },
    iconButton: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.surface,
    },
    headerTitleWrap: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 10,
    },
    headerTitle: {
      fontSize: 20,
      fontWeight: "800",
      color: theme.text,
      letterSpacing: 0.3,
    },
    pill: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderRadius: 999,
      borderWidth: 1,
    },
    pillText: {
      fontSize: 10.5,
      fontWeight: "800",
      color: theme.accent,
      letterSpacing: 0.3,
    },

    sectionTitle: {
      fontSize: 10,
      fontWeight: "800",
      letterSpacing: 1.4,
      color: theme.secondaryText,
      marginBottom: 8,
      marginLeft: 4,
    },

    languageRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    langBox: {
      flex: 1,
      backgroundColor: theme.surface,
      borderRadius: 16,
      paddingVertical: 14,
      paddingHorizontal: 14,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
    },
    langLabel: {
      fontSize: 10,
      fontWeight: "800",
      letterSpacing: 1.2,
      color: theme.secondaryText,
      marginBottom: 4,
      textTransform: "uppercase",
    },
    langValue: {
      fontSize: 16,
      fontWeight: "700",
      color: theme.text,
    },
    swapButton: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: theme.accentSoft,
      borderWidth: 1,
      borderColor: theme.accentSoftBorder,
      alignItems: "center",
      justifyContent: "center",
    },

    inputCard: {
      backgroundColor: theme.surface,
      borderRadius: 16,
      padding: 14,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
    },
    input: {
      minHeight: 120,
      maxHeight: 240,
      fontSize: 15,
      lineHeight: 21,
      color: theme.text,
      padding: 0,
    },
    inputFooter: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginTop: 10,
      paddingTop: 10,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.border,
    },
    inputRight: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
    },
    charCount: {
      fontSize: 11,
      color: theme.mutedText,
      fontWeight: "600",
    },
    voiceButton: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      backgroundColor: theme.accent,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 20,
    },
    voiceButtonText: {
      color: "#fff",
      fontSize: 12,
      fontWeight: "800",
      letterSpacing: 0.3,
    },

    primaryButton: {
      marginTop: 14,
      height: 52,
      borderRadius: 16,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
    },
    primaryButtonText: {
      color: "#fff",
      fontSize: 15,
      fontWeight: "800",
      letterSpacing: 0.3,
    },

    resultCard: {
      backgroundColor: theme.accentSoft,
      borderRadius: 16,
      padding: 16,
      borderWidth: 1,
      borderColor: theme.accentSoftBorder,
    },
    resultHeader: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      marginBottom: 8,
    },
    resultDot: { width: 8, height: 8, borderRadius: 4 },
    resultLabel: {
      flex: 1,
      fontSize: 11,
      fontWeight: "800",
      color: theme.accent,
      letterSpacing: 0.8,
      textTransform: "uppercase",
    },
    resultText: {
      fontSize: 15,
      lineHeight: 22,
      color: theme.text,
    },
    speakerButton: {
      width: 34,
      height: 34,
      borderRadius: 17,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.accentSoftBorder,
    },

    loadingOverlay: {
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: "rgba(0,0,0,0.35)",
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 24,
    },
    loadingCard: {
      backgroundColor: theme.surface,
      borderRadius: 20,
      padding: 24,
      alignItems: "center",
      minWidth: 240,
      maxWidth: 320,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
    },
    loadingText: {
      marginTop: 14,
      fontSize: 14,
      fontWeight: "700",
      color: theme.text,
      textAlign: "center",
    },
    loadingHint: {
      marginTop: 6,
      fontSize: 11.5,
      color: theme.secondaryText,
      textAlign: "center",
    },

    overlay: {
      flex: 1,
      backgroundColor: "rgba(0,0,0,0.35)",
      justifyContent: "flex-end",
    },
    sheet: {
      backgroundColor: theme.surface,
      borderTopLeftRadius: 26,
      borderTopRightRadius: 26,
      paddingHorizontal: 20,
      paddingTop: 10,
    },
    sheetHandle: {
      alignSelf: "center",
      width: 42,
      height: 4,
      borderRadius: 2,
      marginBottom: 12,
    },
    sheetTitle: {
      fontSize: 18,
      fontWeight: "800",
      color: theme.text,
      marginBottom: 10,
    },

    searchBox: {
      minHeight: 44,
      borderRadius: 12,
      backgroundColor: theme.surfaceAlt,
      paddingHorizontal: 12,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      marginBottom: 12,
    },
    searchInput: {
      flex: 1,
      minHeight: 44,
      paddingVertical: 6,
      color: theme.text,
      fontSize: 14,
    },

    groupLabel: {
      fontSize: 10,
      fontWeight: "800",
      letterSpacing: 1.4,
      color: theme.secondaryText,
      paddingVertical: 8,
      paddingHorizontal: 4,
    },

    emptyText: {
      fontSize: 13,
      color: theme.secondaryText,
      textAlign: "center",
      paddingVertical: 24,
    },
  });
}