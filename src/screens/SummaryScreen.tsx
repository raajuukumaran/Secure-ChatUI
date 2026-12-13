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
import type { Socket } from "socket.io-client";

import { useTheme } from "../context/ThemeContext";
import {
  createAssistantChat,
  deleteAssistantChat,
  sendAssistantQuestion,
} from "../services/service";
import type { User } from "../types/chat";

type Props = {
  socket: Socket;
  currentUser: User;
  connected: boolean;
  onBack: () => void;
};

const SUMMARY_PROMPT = "Summarize my recent SecureChat activity.";

const themes = {
  light: {
    background: "#FFFFFF",
    surface: "#F8FAF8",
    text: "#153C2B",
    secondaryText: "#748079",
    accent: "#168553",
    border: "#E5EBE7",
    error: "#C43D3D",
  },
  dark: {
    background: "#101713",
    surface: "#151F19",
    text: "#E8F2EB",
    secondaryText: "#A4B3A8",
    accent: "#63D995",
    border: "#29372E",
    error: "#FF8989",
  },
};

type ThemeColors = typeof themes.light;

export default function SummaryScreen({
  socket,
  currentUser,
  connected,
  onBack,
}: Props) {
  const [summary, setSummary] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const systemColorScheme = useColorScheme();
  const { appTheme } = useTheme();
  const isDark =
    appTheme === "system" ? systemColorScheme === "dark" : appTheme === "dark";
  const theme: ThemeColors = isDark ? themes.dark : themes.light;
  const styles = useMemo(() => createStyles(theme), [theme]);

  const generateSummary = async () => {
    if (!connected || loading) return;
    setLoading(true);
    setError("");
    setSummary("");
    let chatId: string | null = null;
    try {
      const created = await createAssistantChat(socket);
      if (!created.ok || !created.chat) {
        throw new Error(
          created.ok ? "The server did not create a summary chat." : created.error,
        );
      }
      chatId = created.chat.id;

      const result = await sendAssistantQuestion(socket, chatId, SUMMARY_PROMPT);
      if (!result.ok || !result.assistantMessage) {
        throw new Error(
          result.ok ? "The assistant returned no summary." : result.error,
        );
      }
      setSummary(result.assistantMessage.text);
    } catch (caught) {
      console.error("Could not generate account summary:", caught);
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not generate your summary. Please try again.",
      );
      if (chatId) {
        const deleted = await deleteAssistantChat(socket, chatId);
        if (!deleted.ok) {
          console.error("Could not remove incomplete summary chat:", deleted.error);
        }
      }
    } finally {
      setLoading(false);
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
        <Text style={styles.headerTitle}>Secure AI Mini</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.hero}>
          <View style={styles.heroIcon}>
            <Ionicons name="document-text-outline" size={28} color={theme.accent} />
          </View>
          <Text style={styles.title}>Your SecureChat summary</Text>
          <Text style={styles.description}>
            Get a clear overview of your recent conversations, calls, games, and
            app activity for this account.
          </Text>
        </View>

        <View style={styles.privacyNote}>
          <Ionicons name="person-circle-outline" size={20} color={theme.accent} />
          <Text style={styles.privacyText}>
            This summary only uses records saved to {currentUser.name}&apos;s account.
          </Text>
        </View>

        <TouchableOpacity
          onPress={() => void generateSummary()}
          disabled={!connected || loading}
          style={[styles.generateButton, (!connected || loading) && styles.disabled]}
          accessibilityRole="button"
          accessibilityState={{ disabled: !connected || loading }}
        >
          {loading ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <>
              <Ionicons name="sparkles" size={19} color="#FFFFFF" />
              <Text style={styles.generateText}>
                {summary ? "Refresh summary" : "Generate summary"}
              </Text>
            </>
          )}
        </TouchableOpacity>

        {!connected && (
          <Text style={styles.helperText}>
            Connect to SecureChat to generate a current summary.
          </Text>
        )}
        {!!error && <Text style={styles.errorText}>{error}</Text>}

        {!!summary && (
          <View style={styles.summaryCard}>
            <View style={styles.summaryHeading}>
              <Ionicons name="sparkles" size={18} color={theme.accent} />
              <Text style={styles.summaryTitle}>Recent summary</Text>
            </View>
            <Text style={styles.summaryText}>{summary}</Text>
            <Text style={styles.savedNote}>
              This summary is also saved in your Secure AI Mini chats.
            </Text>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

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
    content: { padding: 18, paddingBottom: 32, gap: 16 },
    hero: { alignItems: "center", paddingVertical: 16 },
    heroIcon: {
      width: 60,
      height: 60,
      marginBottom: 14,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 20,
      backgroundColor: theme.surface,
    },
    title: {
      color: theme.text,
      fontSize: 21,
      fontWeight: "800",
      textAlign: "center",
    },
    description: {
      maxWidth: 360,
      marginTop: 8,
      color: theme.secondaryText,
      fontSize: 14,
      lineHeight: 21,
      textAlign: "center",
    },
    privacyNote: {
      flexDirection: "row",
      gap: 9,
      alignItems: "center",
      padding: 13,
      borderRadius: 14,
      backgroundColor: theme.surface,
    },
    privacyText: {
      flex: 1,
      color: theme.secondaryText,
      fontSize: 13,
      lineHeight: 18,
    },
    generateButton: {
      minHeight: 52,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 9,
      borderRadius: 14,
      backgroundColor: theme.accent,
    },
    disabled: { opacity: 0.55 },
    generateText: { color: "#FFFFFF", fontSize: 15, fontWeight: "700" },
    helperText: {
      color: theme.secondaryText,
      fontSize: 13,
      textAlign: "center",
    },
    errorText: {
      color: theme.error,
      fontSize: 13,
      textAlign: "center",
    },
    summaryCard: {
      padding: 16,
      borderRadius: 16,
      backgroundColor: theme.surface,
    },
    summaryHeading: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      marginBottom: 12,
    },
    summaryTitle: { color: theme.text, fontSize: 15, fontWeight: "700" },
    summaryText: {
      color: theme.text,
      fontSize: 14,
      lineHeight: 22,
    },
    savedNote: {
      marginTop: 12,
      color: theme.secondaryText,
      fontSize: 12,
    },
  });
}
