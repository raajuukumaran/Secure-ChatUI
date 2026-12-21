import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  StyleSheet,
  TouchableOpacity,
  View,
  useColorScheme,
} from "react-native";
import { ScaledText as Text } from "../ScaledText";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  ExpoSpeechRecognitionModule,
  useSpeechRecognitionEvent,
} from "expo-speech-recognition";
import { useTheme } from "../../context/ThemeContext";

type Props = {
  onBack: () => void;
};

type VoiceNote = {
  id: string;
  text: string;
  audioUri: string | null;
  createdAt: string;
};

const STORAGE_KEY = "voice_notes";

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
  },
};

type ThemeColors = typeof themes.light;

export default function VoiceNotesScreen({ onBack }: Props) {
  const insets = useSafeAreaInsets();
  const systemColorScheme = useColorScheme();
  const { appTheme } = useTheme();

  const isDark =
    appTheme === "system" ? systemColorScheme === "dark" : appTheme === "dark";
  const theme: ThemeColors = isDark ? themes.dark : themes.light;
  const styles = useMemo(() => createStyles(theme), [theme]);

  const [notes, setNotes] = useState<VoiceNote[]>([]);
  const [isListening, setIsListening] = useState(false);
  const [currentText, setCurrentText] = useState("");
  const [currentAudioUri, setCurrentAudioUri] = useState<string | null>(null);
  const [errorText, setErrorText] = useState("");
  const [loaded, setLoaded] = useState(false);

  React.useEffect(() => {
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (raw) setNotes(JSON.parse(raw));
      } catch (e) {
        console.warn("load notes failed:", e);
      } finally {
        setLoaded(true);
      }
    })();
  }, []);

  const persistNotes = useCallback(async (next: VoiceNote[]) => {
    setNotes(next);
    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch (e) {
      console.warn("save notes failed:", e);
    }
  }, []);

  useSpeechRecognitionEvent("start", () => {
    setIsListening(true);
    setCurrentText("");
    setCurrentAudioUri(null);
    setErrorText("");
  });

  useSpeechRecognitionEvent("end", () => {
    setIsListening(false);
  });

  useSpeechRecognitionEvent("result", (event: any) => {
    const text = event?.results?.[0]?.transcript ?? "";
    if (text) setCurrentText(text);
  });

  useSpeechRecognitionEvent("audioend", (event: any) => {
    if (event?.uri) setCurrentAudioUri(event.uri);
  });

  useSpeechRecognitionEvent("error", (event: any) => {
    console.warn("speech error:", event);
    setIsListening(false);
    setErrorText("Voice recognition failed. Please try again.");
  });

  const startRecording = useCallback(async () => {
    try {
      // Guard: check availability before calling start()
      if (!ExpoSpeechRecognitionModule.isRecognitionAvailable()) {
        const services =
          ExpoSpeechRecognitionModule.getSpeechRecognitionServices();
        const defaultService =
          ExpoSpeechRecognitionModule.getDefaultRecognitionService();
        console.log("Available speech services:", services);
        console.log("Default speech service:", defaultService);

        Alert.alert(
          "Speech recognition unavailable",
          "Please install and enable 'Speech Recognition & Synthesis' (Google) in your device settings, then try again.",
        );
        setErrorText("Speech recognition is not available on this device.");
        return;
      }

      const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(
          "Permission needed",
          "Microphone access is required for voice notes.",
        );
        return;
      }

      const canRecord = ExpoSpeechRecognitionModule.supportsRecording();
      if (!canRecord) {
        Alert.alert(
          "Recording not supported",
          "Audio recording requires Android 13+ or iOS. You can still transcribe text.",
        );
      }

      ExpoSpeechRecognitionModule.start({
        lang: "en-US",
        interimResults: false,
        continuous: false,
        recordingOptions: {
          persist: canRecord,
          outputFileName: `voice_note_${Date.now()}.wav`,
        },
      });
    } catch (e) {
      console.warn("start failed:", e);
      setErrorText("Could not start recording.");
    }
  }, []);

  const stopRecording = useCallback(() => {
    try {
      ExpoSpeechRecognitionModule.stop();
    } catch {}
  }, []);

  const saveNote = useCallback(() => {
    if (!currentText.trim() && !currentAudioUri) {
      setErrorText("Nothing to save.");
      return;
    }

    const note: VoiceNote = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      text: currentText.trim() || "(No transcription)",
      audioUri: currentAudioUri,
      createdAt: new Date().toISOString(),
    };

    void persistNotes([note, ...notes]);
    setCurrentText("");
    setCurrentAudioUri(null);
    setErrorText("");
  }, [currentText, currentAudioUri, notes, persistNotes]);

  const deleteNote = useCallback(
    (id: string) => {
      void persistNotes(notes.filter((n) => n.id !== id));
    },
    [notes, persistNotes],
  );

  const formatDate = (iso: string) => {
    try {
      const d = new Date(iso);
      return d.toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return iso;
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top", "left", "right", "bottom"]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={onBack} style={styles.iconButton}>
          <Ionicons name="chevron-back" size={22} color={theme.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Voice Notes</Text>
        <View style={{ width: 40 }} />
      </View>

      <View style={styles.recordCard}>
        <TouchableOpacity
          style={[
            styles.recordButton,
            isListening && { backgroundColor: theme.error },
          ]}
          onPress={isListening ? stopRecording : startRecording}
          activeOpacity={0.85}
        >
          <Ionicons
            name={isListening ? "stop" : "mic"}
            size={32}
            color="#fff"
          />
        </TouchableOpacity>
        <Text style={styles.recordHint}>
          {isListening
            ? "Listening… tap to stop"
            : currentText || currentAudioUri
              ? "Tap Save below to keep this note"
              : "Tap to start recording"}
        </Text>

        {currentText ? (
          <View style={styles.previewCard}>
            <Text style={styles.previewLabel}>TRANSCRIPTION</Text>
            <Text style={styles.previewText}>{currentText}</Text>
            {currentAudioUri && (
              <View style={styles.audioBadge}>
                <Ionicons name="musical-notes" size={12} color={theme.accent} />
                <Text style={styles.audioBadgeText}>Audio saved</Text>
              </View>
            )}
          </View>
        ) : null}

        {errorText ? (
          <Text style={styles.errorText}>{errorText}</Text>
        ) : null}

        {(currentText || currentAudioUri) && !isListening && (
          <TouchableOpacity style={styles.saveButton} onPress={saveNote}>
            <Ionicons name="checkmark" size={18} color="#fff" />
            <Text style={styles.saveButtonText}>Save Note</Text>
          </TouchableOpacity>
        )}
      </View>

      <Text style={styles.sectionTitle}>
        SAVED NOTES ({notes.length})
      </Text>

      {!loaded ? (
        <ActivityIndicator style={{ marginTop: 24 }} color={theme.accent} />
      ) : (
        <FlatList
          data={notes}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{
            paddingHorizontal: 16,
            paddingBottom: Math.max(24, insets.bottom + 24),
          }}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            <View style={styles.emptyWrap}>
              <Ionicons name="mic-off-outline" size={42} color={theme.mutedText} />
              <Text style={styles.emptyText}>No voice notes yet.</Text>
            </View>
          }
          renderItem={({ item }) => (
            <View style={styles.noteCard}>
              <View style={styles.noteHeader}>
                <Text style={styles.noteDate}>{formatDate(item.createdAt)}</Text>
                <TouchableOpacity onPress={() => deleteNote(item.id)} hitSlop={8}>
                  <Ionicons name="trash-outline" size={18} color={theme.mutedText} />
                </TouchableOpacity>
              </View>
              <Text style={styles.noteText}>{item.text}</Text>
              {item.audioUri ? (
                <View style={styles.audioBadge}>
                  <Ionicons name="musical-notes" size={12} color={theme.accent} />
                  <Text style={styles.audioBadgeText}>Audio file saved</Text>
                </View>
              ) : null}
            </View>
          )}
        />
      )}
    </SafeAreaView>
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
    headerTitle: {
      flex: 1,
      fontSize: 20,
      fontWeight: "800",
      color: theme.text,
      textAlign: "center",
    },
    recordCard: {
      marginHorizontal: 16,
      marginTop: 8,
      backgroundColor: theme.surface,
      borderRadius: 20,
      padding: 20,
      alignItems: "center",
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
    },
    recordButton: {
      width: 76,
      height: 76,
      borderRadius: 38,
      backgroundColor: theme.accent,
      alignItems: "center",
      justifyContent: "center",
    },
    recordHint: {
      marginTop: 12,
      fontSize: 13,
      color: theme.secondaryText,
      textAlign: "center",
    },
    previewCard: {
      width: "100%",
      backgroundColor: theme.surfaceAlt,
      borderRadius: 14,
      padding: 14,
      marginTop: 16,
    },
    previewLabel: {
      fontSize: 9,
      fontWeight: "800",
      letterSpacing: 1.2,
      color: theme.mutedText,
      marginBottom: 6,
    },
    previewText: {
      fontSize: 14,
      lineHeight: 20,
      color: theme.text,
    },
    audioBadge: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      marginTop: 8,
      backgroundColor: theme.accentSoft,
      alignSelf: "flex-start",
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 6,
    },
    audioBadgeText: {
      fontSize: 10,
      fontWeight: "700",
      color: theme.accent,
    },
    errorText: {
      color: theme.error,
      fontSize: 12,
      marginTop: 10,
      textAlign: "center",
    },
    saveButton: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      backgroundColor: theme.accent,
      paddingHorizontal: 20,
      paddingVertical: 10,
      borderRadius: 12,
      marginTop: 14,
    },
    saveButtonText: {
      color: "#fff",
      fontSize: 14,
      fontWeight: "700",
    },
    sectionTitle: {
      fontSize: 10,
      fontWeight: "800",
      letterSpacing: 1.4,
      color: theme.secondaryText,
      marginTop: 20,
      marginBottom: 8,
      marginLeft: 20,
    },
    noteCard: {
      backgroundColor: theme.surface,
      borderRadius: 16,
      padding: 14,
      marginBottom: 10,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
    },
    noteHeader: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      marginBottom: 6,
    },
    noteDate: {
      fontSize: 11,
      color: theme.mutedText,
      fontWeight: "600",
    },
    noteText: {
      fontSize: 14,
      lineHeight: 20,
      color: theme.text,
    },
    emptyWrap: {
      alignItems: "center",
      paddingVertical: 48,
    },
    emptyText: {
      marginTop: 10,
      fontSize: 13,
      color: theme.mutedText,
    },
  });
}