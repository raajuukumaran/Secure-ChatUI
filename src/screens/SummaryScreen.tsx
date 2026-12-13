import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
  useColorScheme,
} from "react-native";
import {
  ScaledText as Text,
  ScaledTextInput as TextInput,
} from "../components/ScaledText";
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

const MAX_SUMMARY_INPUT_LENGTH = 3800;
const SUMMARY_PROMPT = "Summarize my recent SecureChat activity.";
const TEXT_SUMMARY_INSTRUCTIONS =
  "Summarize faithfully in 2–5 concise bullets. Then list important details: names, dates, numbers, decisions, and actions. Bold key details with **...**. Don't invent facts.\n\nText:\n";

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
  const [summaryTitle, setSummaryTitle] = useState("");
  const [inputText, setInputText] = useState("");
  const [editorText, setEditorText] = useState("");
  const [editorSelection, setEditorSelection] = useState({ start: 0, end: 0 });
  const [previewMode, setPreviewMode] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const systemColorScheme = useColorScheme();
  const { appTheme } = useTheme();
  const isDark =
    appTheme === "system" ? systemColorScheme === "dark" : appTheme === "dark";
  const theme: ThemeColors = isDark ? themes.dark : themes.light;
  const styles = useMemo(() => createStyles(theme), [theme]);

  const generateSummary = async (prompt: string, title: string) => {
    if (!connected || loading) return;
    setLoading(true);
    setError("");
    let chatId: string | null = null;
    try {
      const created = await createAssistantChat(socket);
      if (!created.ok || !created.chat) {
        throw new Error(
          created.ok ? "The server did not create a summary chat." : created.error,
        );
      }
      chatId = created.chat.id;

      const result = await sendAssistantQuestion(socket, chatId, prompt);
      if (!result.ok || !result.assistantMessage) {
        throw new Error(
          result.ok ? "The assistant returned no summary." : result.error,
        );
      }
      setEditorText(result.assistantMessage.text);
      setEditorSelection({
        start: result.assistantMessage.text.length,
        end: result.assistantMessage.text.length,
      });
      setSummaryTitle(title);
      setPreviewMode(false);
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

  const summarizeText = () => {
    const text = inputText.trim();
    if (!text) {
      setError("Paste some text to summarize.");
      return;
    }

    const prompt = `${TEXT_SUMMARY_INSTRUCTIONS}${text}`;
    if (prompt.length > 4000) {
      setError("Text is too long. Shorten it and try again.");
      return;
    }

    void generateSummary(prompt, "Text summary");
  };

  const summarizeActivity = () => {
    void generateSummary(SUMMARY_PROMPT, "Recent activity");
  };

  const applyInlineFormat = (marker: string) => {
    const start = Math.min(editorSelection.start, editorText.length);
    const end = Math.min(editorSelection.end, editorText.length);
    const selectedText = editorText.slice(start, end);
    const insertedText = selectedText || "text";
    const nextText =
      editorText.slice(0, start) +
      marker +
      insertedText +
      marker +
      editorText.slice(end);
    const selectionStart = start + marker.length;

    setEditorText(nextText);
    setEditorSelection({
      start: selectionStart,
      end: selectionStart + insertedText.length,
    });
    setPreviewMode(false);
  };

  const applyLinePrefix = (prefix: string) => {
    const start = Math.min(editorSelection.start, editorText.length);
    const end = Math.min(editorSelection.end, editorText.length);
    const lineStart = editorText.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
    const hasPrefix = editorText.startsWith(prefix, lineStart);
    const nextText = hasPrefix
      ? editorText.slice(0, lineStart) +
        editorText.slice(lineStart + prefix.length)
      : editorText.slice(0, lineStart) + prefix + editorText.slice(lineStart);
    const offset = hasPrefix ? -prefix.length : prefix.length;

    setEditorText(nextText);
    setEditorSelection({
      start: Math.max(lineStart, start + offset),
      end: Math.max(lineStart, end + offset),
    });
    setPreviewMode(false);
  };

  const renderInlineMarkdown = (text: string) =>
    text.split(/(\*\*[\s\S]+?\*\*|\*[^*\n]+\*)/g).map((part, index) => {
      if (part.startsWith("**") && part.endsWith("**")) {
        return (
          <Text key={index} style={styles.importantText}>
            {part.slice(2, -2)}
          </Text>
        );
      }
      if (part.startsWith("*") && part.endsWith("*")) {
        return (
          <Text key={index} style={styles.italicText}>
            {part.slice(1, -1)}
          </Text>
        );
      }
      return part;
    });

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
          <Text style={styles.title}>Summarize text or activity</Text>
          <Text style={styles.description}>
            Paste any paragraph to get a concise summary with important facts
            highlighted, or summarize your recent SecureChat activity.
          </Text>
        </View>

        <View style={styles.privacyNote}>
          <Ionicons name="person-circle-outline" size={20} color={theme.accent} />
          <Text style={styles.privacyText}>
            Summaries are saved to Secure AI Mini chats for{" "}
            {currentUser.name}&apos;s account.
          </Text>
        </View>

        <View style={styles.inputCard}>
          <Text style={styles.inputLabel}>Text to summarize</Text>
          <TextInput
            value={inputText}
            onChangeText={setInputText}
            editable={!loading}
            multiline
            maxLength={MAX_SUMMARY_INPUT_LENGTH}
            placeholder="Paste a paragraph here…"
            placeholderTextColor={theme.secondaryText}
            textAlignVertical="top"
            style={styles.input}
            accessibilityLabel="Text to summarize"
          />
          <Text style={styles.characterCount}>
            {inputText.length}/{MAX_SUMMARY_INPUT_LENGTH}
          </Text>
        </View>

        <TouchableOpacity
          onPress={summarizeText}
          disabled={!connected || loading || !inputText.trim()}
          style={[
            styles.generateButton,
            (!connected || loading || !inputText.trim()) && styles.disabled,
          ]}
          accessibilityRole="button"
          accessibilityState={{
            disabled: !connected || loading || !inputText.trim(),
          }}
        >
          {loading ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <>
              <Ionicons name="sparkles" size={19} color="#FFFFFF" />
              <Text style={styles.generateText}>Summarize text</Text>
            </>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          onPress={summarizeActivity}
          disabled={!connected || loading}
          style={[
            styles.activityButton,
            (!connected || loading) && styles.disabled,
          ]}
          accessibilityRole="button"
          accessibilityState={{ disabled: !connected || loading }}
        >
          <Text style={styles.activityButtonText}>Summarize my SecureChat activity</Text>
        </TouchableOpacity>

        {!connected && (
          <Text style={styles.helperText}>
            Connect to SecureChat to generate a current summary.
          </Text>
        )}
        {!!error && <Text style={styles.errorText}>{error}</Text>}

        <View style={styles.summaryCard}>
          <View style={styles.summaryHeading}>
            <Ionicons
              name={summaryTitle ? "sparkles" : "create-outline"}
              size={18}
              color={theme.accent}
            />
            <Text style={styles.summaryTitle}>
              {summaryTitle || "Create your own summary"}
            </Text>
          </View>
          <View style={styles.editorToolbar}>
            <TouchableOpacity
              onPress={() => applyInlineFormat("**")}
              style={styles.toolbarButton}
              accessibilityRole="button"
              accessibilityLabel="Bold selected text"
            >
              <Text style={styles.toolbarBold}>B</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => applyInlineFormat("*")}
              style={styles.toolbarButton}
              accessibilityRole="button"
              accessibilityLabel="Italicize selected text"
            >
              <Text style={styles.toolbarItalic}>I</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => applyLinePrefix("## ")}
              style={styles.toolbarButton}
              accessibilityRole="button"
              accessibilityLabel="Format current line as a heading"
            >
              <Text style={styles.toolbarLabel}>H</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => applyLinePrefix("- ")}
              style={styles.toolbarButton}
              accessibilityRole="button"
              accessibilityLabel="Format current line as a bullet"
            >
              <Ionicons name="list-outline" size={18} color={theme.text} />
            </TouchableOpacity>
            <View style={styles.toolbarSpacer} />
            <TouchableOpacity
              onPress={() => setPreviewMode(!previewMode)}
              style={styles.previewButton}
              accessibilityRole="button"
              accessibilityLabel={previewMode ? "Edit summary" : "Preview summary"}
            >
              <Ionicons
                name={previewMode ? "create-outline" : "eye-outline"}
                size={17}
                color={theme.accent}
              />
              <Text style={styles.previewButtonText}>
                {previewMode ? "Edit" : "Preview"}
              </Text>
            </TouchableOpacity>
          </View>

          {previewMode ? (
            <View style={styles.previewContent}>
              {editorText.split("\n").map((line, index) => {
                const heading = line.match(/^#{1,3}\s+(.*)$/);
                const bullet = line.match(/^[-*]\s+(.*)$/);
                if (heading) {
                  return (
                    <Text key={index} style={styles.editorHeading}>
                      {renderInlineMarkdown(heading[1])}
                    </Text>
                  );
                }
                if (bullet) {
                  return (
                    <View key={index} style={styles.previewBulletRow}>
                      <Text style={styles.listMarker}>•</Text>
                      <Text style={styles.previewLine}>
                        {renderInlineMarkdown(bullet[1])}
                      </Text>
                    </View>
                  );
                }
                return (
                  <Text key={index} style={styles.previewLine}>
                    {line ? renderInlineMarkdown(line) : " "}
                  </Text>
                );
              })}
            </View>
          ) : (
            <TextInput
              value={editorText}
              onChangeText={setEditorText}
              onSelectionChange={(event) =>
                setEditorSelection(event.nativeEvent.selection)
              }
              selection={editorSelection}
              multiline
              placeholder="Write your summary here, or generate one above…"
              placeholderTextColor={theme.secondaryText}
              textAlignVertical="top"
              style={styles.editorInput}
              accessibilityLabel="Create or edit your summary"
            />
          )}
          {summaryTitle ? (
            <Text style={styles.savedNote}>
              The generated response is saved in Secure AI Mini chats. Your
              edits stay on this screen.
            </Text>
          ) : (
            <Text style={styles.savedNote}>
              Write a summary from scratch or edit a generated draft. Use the
              toolbar to format text.
            </Text>
          )}
        </View>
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
    inputCard: {
      padding: 14,
      borderRadius: 14,
      backgroundColor: theme.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
    },
    inputLabel: {
      color: theme.text,
      fontSize: 14,
      fontWeight: "700",
      marginBottom: 8,
    },
    input: {
      minHeight: 140,
      color: theme.text,
      fontSize: 14,
      lineHeight: 21,
      padding: 0,
    },
    characterCount: {
      alignSelf: "flex-end",
      marginTop: 6,
      color: theme.secondaryText,
      fontSize: 11,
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
    activityButton: {
      minHeight: 44,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 12,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
      backgroundColor: theme.surface,
    },
    activityButtonText: {
      color: theme.accent,
      fontSize: 13,
      fontWeight: "700",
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
    editorToolbar: {
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      marginBottom: 10,
      paddingHorizontal: 6,
      borderRadius: 10,
      backgroundColor: theme.background,
    },
    toolbarButton: {
      minWidth: 34,
      height: 34,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 7,
    },
    toolbarBold: { color: theme.text, fontSize: 16, fontWeight: "800" },
    toolbarItalic: {
      color: theme.text,
      fontSize: 16,
      fontStyle: "italic",
      fontWeight: "700",
    },
    toolbarLabel: { color: theme.text, fontSize: 15, fontWeight: "700" },
    toolbarSpacer: { flex: 1 },
    previewButton: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      paddingHorizontal: 8,
      paddingVertical: 6,
    },
    previewButtonText: { color: theme.accent, fontSize: 12, fontWeight: "700" },
    editorInput: {
      minHeight: 180,
      color: theme.text,
      fontSize: 14,
      lineHeight: 22,
      padding: 2,
    },
    previewContent: { minHeight: 180, gap: 4, paddingVertical: 2 },
    previewLine: { flex: 1, color: theme.text, fontSize: 14, lineHeight: 22 },
    editorHeading: {
      marginTop: 6,
      color: theme.text,
      fontSize: 16,
      fontWeight: "800",
      lineHeight: 24,
    },
    previewBulletRow: { flexDirection: "row", gap: 8 },
    listMarker: { color: theme.accent, fontSize: 15, lineHeight: 22 },
    italicText: { fontStyle: "italic" },
    importantText: { color: theme.accent, fontWeight: "800" },
    savedNote: {
      marginTop: 12,
      color: theme.secondaryText,
      fontSize: 12,
    },
  });
}
