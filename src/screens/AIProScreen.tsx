import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  TouchableOpacity,
  View,
  useColorScheme,
  type ScrollViewInstance,
} from "react-native";
import type { Socket } from "socket.io-client";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  ScaledText as Text,
  ScaledTextInput as TextInput,
} from "../components/ScaledText";
import { useTheme } from "../context/ThemeContext";
import {
  createAIProChat,
  getAIProChats,
  getAIProMessages,
  saveAIProMessage,
} from "../services/service";
import type { AIProChat, AIProMessage } from "../types/history";
import { generateAIProReply } from "../services/firebaseAI";
import Markdown from "react-native-markdown-display";

type Props = {
  socket: Socket | null;
  connected: boolean;
  onBack: () => void;
};

const examples = [
  "Explain a difficult topic simply",
  "Help me draft a friendly message",
  "Suggest a quick healthy meal",
];

const palette = {
  light: {
    background: "#F7FAF8",
    surface: "#FFFFFF",
    surfaceAlt: "#EEF4F0",
    text: "#153C2B",
    secondaryText: "#748079",
    accent: "#168553",
    border: "#E2EAE5",
    userBubble: "#168553",
    userText: "#FFFFFF",
    assistantBubble: "#FFFFFF",
    error: "#B42318",
  },
  dark: {
    background: "#101713",
    surface: "#151F19",
    surfaceAlt: "#1C2720",
    text: "#E8F2EB",
    secondaryText: "#A4B3A8",
    accent: "#63D995",
    border: "#29372E",
    userBubble: "#24764D",
    userText: "#FFFFFF",
    assistantBubble: "#151F19",
    error: "#FF8989",
  },
};

type ThemeColors = (typeof palette)["light"];

export default function AIProScreen({ socket, connected, onBack }: Props) {
  const systemColorScheme = useColorScheme();
  const { appTheme } = useTheme();
  const isDark =
    appTheme === "system"
      ? systemColorScheme === "dark"
      : appTheme === "dark";
  const theme: ThemeColors = isDark ? palette.dark : palette.light;
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [chats, setChats] = useState<AIProChat[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AIProMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const loadingHistory = connected && Boolean(socket) && !historyLoaded;

  useEffect(() => {
    let active = true;
    if (!socket || !connected) {
      return () => {
        active = false;
      };
    }

    void (async () => {
      const result = await getAIProChats(socket);
      if (!result.ok) throw new Error(result.error);
      const savedChats = result.chats ?? [];
      if (!active) return;
      setChats(savedChats);

      const latestChat = savedChats[0];
      setActiveChatId(latestChat?.id ?? null);
      if (latestChat) {
        const history = await getAIProMessages(socket, latestChat.id);
        if (!history.ok) throw new Error(history.error);
        if (active) setMessages(history.messages ?? []);
      } else {
        setMessages([]);
      }
      if (active) setHistoryLoaded(true);
    })().catch((loadError: unknown) => {
      console.error("[ai-pro] Saved chat history could not be loaded:", loadError);
      if (active) {
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Could not load saved AI Pro chats.",
        );
        setHistoryLoaded(true);
      }
    });

    return () => {
      active = false;
    };
  }, [connected, socket]);

  const send = useCallback(
    async (value = draft) => {
      const prompt = value.trim();
      if (!prompt || busy || loadingHistory) return;
      if (!socket || !connected) {
        setError("Connect to the internet to save and send an AI Pro message.");
        return;
      }

      const previousMessages = messages.map(({ role, text }) => ({
        role,
        text,
      }));
      setError("");
      setBusy(true);

      try {
        let targetChatId = activeChatId;
        if (!targetChatId) {
          const created = await createAIProChat(socket);
          if (!created.ok) throw new Error(created.error);
          if (!created.chat) throw new Error("The server did not create a chat.");
          const newChat = created.chat;
          targetChatId = newChat.id;
          setActiveChatId(targetChatId);
          setChats((previous) => [newChat, ...previous]);
        }

        const savedUserTurn = await saveAIProMessage(
          socket,
          targetChatId,
          "user",
          prompt,
        );
        if (!savedUserTurn.ok) throw new Error(savedUserTurn.error);
        if (!savedUserTurn.message || !savedUserTurn.chat) {
          throw new Error("The server did not save your AI Pro message.");
        }
        const userMessage = savedUserTurn.message;
        const updatedUserChat = savedUserTurn.chat;
        setMessages((previous) => [...previous, userMessage]);
        setDraft("");
        setChats((previous) => [
          updatedUserChat,
          ...previous.filter((chat) => chat.id !== updatedUserChat.id),
        ]);

        const response = await generateAIProReply(prompt, previousMessages);
        const savedAssistantTurn = await saveAIProMessage(
          socket,
          targetChatId,
          "assistant",
          response,
        );
        if (!savedAssistantTurn.ok) throw new Error(savedAssistantTurn.error);
        if (!savedAssistantTurn.message || !savedAssistantTurn.chat) {
          throw new Error("The server did not save the AI Pro reply.");
        }
        const assistantMessage = savedAssistantTurn.message;
        const updatedAssistantChat = savedAssistantTurn.chat;
        setMessages((previous) => [...previous, assistantMessage]);
        setChats((previous) => [
          updatedAssistantChat,
          ...previous.filter(
            (chat) => chat.id !== updatedAssistantChat.id,
          ),
        ]);
      } catch (generationError) {
        console.error("[ai-pro] Request or persistence failed:", generationError);
        setError(
          generationError instanceof Error
            ? generationError.message
            : "AI Pro could not complete or save the reply. Check your connection.",
        );
      } finally {
        setBusy(false);
      }
    },
    [activeChatId, busy, connected, draft, loadingHistory, messages, socket],
  );

  const startNewChat = useCallback(() => {
    if (busy || loadingHistory) return;
    setActiveChatId(null);
    setMessages([]);
    setDraft("");
    setError("");
    setHistoryOpen(false);
  }, [busy, loadingHistory]);

  const openChat = useCallback(
    async (chat: AIProChat) => {
      if (!socket || !connected || busy) return;
      setBusy(true);
      setError("");
      try {
        const result = await getAIProMessages(socket, chat.id);
        if (!result.ok) throw new Error(result.error);
        setActiveChatId(chat.id);
        setMessages(result.messages ?? []);
        setHistoryOpen(false);
      } catch (loadError) {
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Could not open this saved AI Pro chat.",
        );
      } finally {
        setBusy(false);
      }
    },
    [busy, connected, socket],
  );

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <StatusBar barStyle={isDark ? "light-content" : "dark-content"} />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={0}
        enabled
      >
        <View style={styles.header}>
          <TouchableOpacity
            onPress={onBack}
            style={styles.headerButton}
            accessibilityRole="button"
            accessibilityLabel="Back to More"
          >
            <Ionicons name="arrow-back" size={22} color={theme.text} />
          </TouchableOpacity>
          <View style={styles.headerTitleWrap}>
            <Text style={styles.headerTitle}>AI Pro</Text>
            <Text style={styles.headerSubtitle}>
              Secure AI assistant
               {/* · saved history */}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => setHistoryOpen((open) => !open)}
            disabled={busy || loadingHistory}
            style={styles.headerButton}
            accessibilityRole="button"
            accessibilityLabel="Show saved AI Pro chats"
          >
            <Ionicons
              name={historyOpen ? "chatbubble-outline" : "time-outline"}
              size={21}
              color={historyOpen ? theme.accent : theme.secondaryText}
            />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={startNewChat}
            disabled={
              busy ||
              loadingHistory ||
              (!activeChatId && messages.length === 0)
            }
            style={styles.headerButton}
            accessibilityRole="button"
            accessibilityLabel="Start a new AI chat"
          >
            <Ionicons
              name="create-outline"
              size={21}
              color={
                !activeChatId && messages.length === 0
                  ? theme.secondaryText
                  : theme.accent
              }
            />
          </TouchableOpacity>
        </View>

        <ScrollView
          ref={scrollRef}
          style={styles.conversation}
          contentContainerStyle={styles.messageContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
          onContentSizeChange={() => {
            if (!historyOpen) {
              scrollRef.current?.scrollToEnd({ animated: true });
            }
          }}
        >
          {historyOpen ? (
            <View style={styles.historyList}>
              <Text style={styles.historyHeading}>Saved AI Pro chats</Text>
              {!connected || !socket ? (
                <Text style={styles.secondaryText}>
                  Connect to the internet to open saved chats.
                </Text>
              ) : loadingHistory ? (
                <ActivityIndicator color={theme.accent} size="small" />
              ) : chats.length === 0 ? (
                <Text style={styles.secondaryText}>
                  Your saved AI Pro chats will appear here.
                </Text>
              ) : (
                chats.map((chat) => (
                  <TouchableOpacity
                    key={chat.id}
                    onPress={() => void openChat(chat)}
                    disabled={busy}
                    style={[
                      styles.historyItem,
                      chat.id === activeChatId && styles.historyItemActive,
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={`Open saved chat ${chat.title}`}
                  >
                    <View style={styles.historyItemInfo}>
                      <Text style={styles.historyItemTitle} numberOfLines={1}>
                        {chat.title}
                      </Text>
                      <Text style={styles.historyItemDate}>
                        {new Date(chat.updatedAt).toLocaleString()}
                      </Text>
                    </View>
                    {chat.id === activeChatId && (
                      <Ionicons
                        name="checkmark-circle"
                        size={19}
                        color={theme.accent}
                      />
                    )}
                  </TouchableOpacity>
                ))
              )}
            </View>
          ) : loadingHistory ? (
            <View style={styles.loadingState}>
              <ActivityIndicator color={theme.accent} />
              <Text style={styles.secondaryText}>
                Loading saved AI Pro chats…
              </Text>
            </View>
          ) : messages.length === 0 ? (
            <View style={styles.emptyState}>
              <View style={styles.assistantIcon}>
                <Ionicons name="sparkles" size={25} color={theme.accent} />
              </View>
              <Text style={styles.emptyTitle}>How can I help?</Text>
              <Text style={styles.emptyText}>
                Ask AI Pro a question, get help writing, or explore an idea.
              </Text>
              <View style={styles.examples}>
                {examples.map((example) => (
                  <TouchableOpacity
                    key={example}
                    onPress={() => void send(example)}
                    disabled={busy || !connected || loadingHistory}
                    style={styles.example}
                    activeOpacity={0.75}
                  >
                    <Text style={styles.exampleText}>{example}</Text>
                    <Ionicons
                      name="arrow-up-outline"
                      size={15}
                      color={theme.accent}
                    />
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          ) : (
            messages.map((message) => (
              <View
                key={message.id}
                style={[
                  styles.messageRow,
                  message.role === "user" && styles.userMessageRow,
                ]}
              >
                {message.role === "assistant" && (
                  <View style={styles.messageIcon}>
                    <Ionicons name="sparkles" size={14} color={theme.accent} />
                  </View>
                )}
                <View
                  style={[
                    styles.messageBubble,
                    message.role === "user"
                      ? styles.userBubble
                      : styles.assistantBubble,
                  ]}
                >
                  {message.role === "user" ? (
                    <Text style={[styles.messageText, styles.userMessageText]}>
                      {message.text}
                    </Text>
                  ) : (
                    <Markdown
                      style={{
                        body: {
                          color: theme.text,
                          fontSize: 15,
                          lineHeight: 23,
                        },
                        heading1: {
                          color: theme.text,
                          fontSize: 22,
                          fontWeight: "700",
                        },
                        heading2: {
                          color: theme.text,
                          fontSize: 19,
                          fontWeight: "700",
                        },
                        heading3: {
                          color: theme.text,
                          fontSize: 17,
                          fontWeight: "700",
                        },
                        strong: {
                          fontWeight: "700",
                          color: theme.text,
                        },
                        paragraph: {
                          marginTop: 0,
                          marginBottom: 10,
                        },
                        bullet_list: {
                          marginVertical: 6,
                        },
                        ordered_list: {
                          marginVertical: 6,
                        },
                        list_item: {
                          marginBottom: 5,
                        },
                        code_inline: {
                          backgroundColor: theme.surfaceAlt,
                          color: theme.accent,
                        },
                        fence: {
                          backgroundColor: theme.surfaceAlt,
                          color: theme.text,
                          padding: 12,
                          borderRadius: 8,
                        },
                        blockquote: {
                          borderLeftColor: theme.accent,
                          backgroundColor: theme.surfaceAlt,
                        },
                        link: {
                          color: theme.accent,
                        },
                      }}
                    >
                      {message.text}
                    </Markdown>
                  )}
                </View>
              </View>
            ))
          )}

          {busy && !historyOpen && (
            <View style={styles.thinking}>
              <ActivityIndicator size="small" color={theme.accent} />
              <Text style={styles.secondaryText}>AI Pro is thinking…</Text>
            </View>
          )}
          {!!error && <Text style={styles.error}>{error}</Text>}
        </ScrollView>

        {!historyOpen && (
          <>
            {/* <Text style={styles.privacyNote}>
              AI Pro messages are saved to your SecureChat account and sent to
              Gemini through Firebase. Regular chats are not shared.
            </Text> */}

            <View style={styles.composer}>
              <TextInput
                value={draft}
                onChangeText={setDraft}
                placeholder="Ask AI Pro"
                placeholderTextColor={theme.secondaryText}
                style={styles.input}
                multiline
                maxLength={4000}
                editable={!busy && !loadingHistory && connected}
                onSubmitEditing={() => void send()}
                accessibilityLabel="Message AI Pro"
              />
              <TouchableOpacity
                onPress={() => void send()}
                disabled={
                  busy || loadingHistory || !connected || !draft.trim()
                }
                style={[
                  styles.sendButton,
                  (busy || loadingHistory || !connected || !draft.trim()) &&
                  styles.sendDisabled,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Send message to AI Pro"
              >
                {busy ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Ionicons name="arrow-up" size={21} color="#FFFFFF" />
                )}
              </TouchableOpacity>
            </View>
          </>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function createStyles(theme: ThemeColors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: theme.background },
    screen: { flex: 1, backgroundColor: theme.background },
    header: {
      minHeight: 62,
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 10,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.border,
      backgroundColor: theme.surface,
    },
    headerButton: {
      width: 42,
      height: 42,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 21,
    },
    headerTitleWrap: { flex: 1, paddingHorizontal: 4 },
    headerTitle: { color: theme.text, fontSize: 16, fontWeight: "700" },
    headerSubtitle: { color: theme.secondaryText, fontSize: 11, marginTop: 2 },
    conversation: { flex: 1 },
    messageContent: { flexGrow: 1, padding: 16, paddingBottom: 24 },
    emptyState: { flex: 1, justifyContent: "center", paddingVertical: 28 },
    assistantIcon: {
      width: 52,
      height: 52,
      alignItems: "center",
      justifyContent: "center",
      alignSelf: "center",
      borderRadius: 26,
      backgroundColor: theme.surfaceAlt,
      marginBottom: 16,
    },
    emptyTitle: {
      color: theme.text,
      fontSize: 22,
      fontWeight: "700",
      textAlign: "center",
    },
    emptyText: {
      color: theme.secondaryText,
      fontSize: 14,
      lineHeight: 21,
      textAlign: "center",
      marginTop: 8,
      marginBottom: 20,
    },
    loadingState: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      gap: 10,
      paddingVertical: 28,
    },
    historyList: { gap: 10, paddingVertical: 4 },
    historyHeading: {
      color: theme.text,
      fontSize: 16,
      fontWeight: "700",
      marginBottom: 4,
    },
    historyItem: {
      minHeight: 58,
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 9,
      backgroundColor: theme.surface,
    },
    historyItemActive: {
      borderColor: theme.accent,
      backgroundColor: theme.surfaceAlt,
    },
    historyItemInfo: { flex: 1 },
    historyItemTitle: { color: theme.text, fontSize: 13, fontWeight: "600" },
    historyItemDate: { color: theme.secondaryText, fontSize: 11, marginTop: 4 },
    examples: { gap: 8 },
    example: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingVertical: 12,
      backgroundColor: theme.surface,
    },
    exampleText: { color: theme.text, fontSize: 13, flex: 1, marginRight: 8 },
    messageRow: {
      flexDirection: "row",
      alignItems: "flex-end",
      marginBottom: 12,
    },
    userMessageRow: { justifyContent: "flex-end" },
    messageIcon: {
      width: 24,
      height: 24,
      borderRadius: 12,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.surfaceAlt,
      marginRight: 7,
    },
    messageBubble: {
      maxWidth: "86%",
      borderRadius: 18,
      paddingHorizontal: 14,
      paddingVertical: 10,
    },
    userBubble: {
      backgroundColor: theme.userBubble,
      borderBottomRightRadius: 5,
    },
    assistantBubble: {
      backgroundColor: theme.assistantBubble,
      borderWidth: 1,
      borderColor: theme.border,
      borderBottomLeftRadius: 5,
    },
    messageText: { color: theme.text, fontSize: 15, lineHeight: 21 },
    userMessageText: { color: theme.userText },
    thinking: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingVertical: 10,
    },
    secondaryText: { color: theme.secondaryText, fontSize: 12 },
    error: {
      color: theme.error,
      fontSize: 13,
      lineHeight: 19,
      marginTop: 8,
    },
    privacyNote: {
      color: theme.secondaryText,
      fontSize: 10,
      lineHeight: 14,
      textAlign: "center",
      paddingHorizontal: 18,
      paddingBottom: 8,
    },
    composer: {
      flexDirection: "row",
      alignItems: "flex-end",
      gap: 8,
      paddingHorizontal: 12,
      paddingTop: 8,
      paddingBottom: 10,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.border,
      backgroundColor: theme.surface,
    },
    input: {
      flex: 1,
      maxHeight: 120,
      minHeight: 44,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 18,
      paddingHorizontal: 14,
      paddingTop: 11,
      paddingBottom: 10,
      color: theme.text,
      backgroundColor: theme.background,
      fontSize: 15,
    },
    sendButton: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.accent,
    },
    sendDisabled: { opacity: 0.5 },
  });
}
