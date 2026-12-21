import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  TouchableOpacity,
  View,
  useColorScheme,
  type ScrollViewInstance,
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
  getAssistantChats,
  getAssistantMessages,
  sendAssistantQuestion,
} from "../services/service";
import { loadAssistantCache, saveAssistantCache } from "../services/storage";
import type { User } from "../types/chat";
import type { AssistantChat, AssistantMessage } from "../types/history";
import Markdown from "react-native-markdown-display";

type Props = {
  socket: Socket;
  currentUser: User;
  connected: boolean;
  onBack: () => void;
  onReconnect: () => void;
};

const colors = {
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
    input: "#FFFFFF",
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
    input: "#151F19",
    error: "#FF8989",
  },
};

type ThemeColors = (typeof colors)["light"];

function displayDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function HistoryAssistantScreen({
  socket,
  currentUser,
  connected,
  onBack,
  onReconnect,
}: Props) {
  const systemColorScheme = useColorScheme();
  const { appTheme } = useTheme();
  const isDark =
    appTheme === "system"
      ? systemColorScheme === "dark"
      : appTheme === "dark";
  const theme: ThemeColors = isDark ? colors.dark : colors.light;
  const styles = useMemo(() => createStyles(theme), [theme]);

  const [chats, setChats] = useState<AssistantChat[]>([]);
  const [messagesByChat, setMessagesByChat] = useState<
    Record<string, AssistantMessage[]>
  >({});
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [error, setError] = useState("");
  const scrollRef = useRef<ScrollViewInstance>(null);
  const activeChatIdRef = useRef<string | null>(null);

  const activeChat = chats.find((chat) => chat.id === activeChatId) ?? null;
  const messages = activeChatId ? messagesByChat[activeChatId] ?? [] : [];

  useEffect(() => {
    activeChatIdRef.current = activeChatId;
  }, [activeChatId]);

  const persistCache = useCallback(
    async (
      nextChats: AssistantChat[],
      nextMessages: Record<string, AssistantMessage[]>,
    ) => {
      try {
        await saveAssistantCache(currentUser.id, {
          chats: nextChats,
          messagesByChat: nextMessages,
        });
      } catch (cacheError) {
        console.error("[assistant] Local history cache failed:", cacheError);
        setError("Your latest assistant history could not be cached on this device.");
      }
    },
    [currentUser.id],
  );

  useEffect(() => {
    let active = true;

    void (async () => {
      const cached = await loadAssistantCache(currentUser.id);
      if (!active) return;
      setChats(cached.chats);
      setMessagesByChat(cached.messagesByChat);
      setActiveChatId(cached.chats[0]?.id ?? null);

      if (!connected) {
        setHistoryLoaded(true);
        return;
      }
      const result = await getAssistantChats(socket);
      if (!active) return;
      if (!result.ok) {
        setError(result.error);
        setHistoryLoaded(true);
        return;
      }
      setError("");
      const nextChats = result.chats ?? [];
      setChats(nextChats);
      const selectedId =
        nextChats.find((chat) => chat.id === activeChatIdRef.current)?.id ??
        nextChats[0]?.id ??
        null;
      setActiveChatId(selectedId);
      const nextCache = {
        chats: nextChats,
        messagesByChat: cached.messagesByChat,
      };
      if (selectedId) {
        const history = await getAssistantMessages(socket, selectedId);
        if (active && history.ok) {
          nextCache.messagesByChat[selectedId] = history.messages ?? [];
          setMessagesByChat(nextCache.messagesByChat);
        }
      }
      if (active) {
        await persistCache(nextCache.chats, nextCache.messagesByChat);
        setHistoryLoaded(true);
      }
    })()
      .catch((loadError: unknown) => {
        console.error("[assistant] History load failed:", loadError);
        if (active) {
          setError("Could not load your saved assistant history.");
          setHistoryLoaded(true);
        }
      });

    return () => {
      active = false;
    };
  }, [connected, currentUser.id, persistCache, socket]);

  useEffect(() => {
    if (messages.length > 0) {
      scrollRef.current?.scrollToEnd({ animated: true });
    }
  }, [messages.length, activeChatId]);

  const openChat = useCallback(
    async (chat: AssistantChat) => {
      setActiveChatId(chat.id);
      setHistoryOpen(false);
      setError("");
      if (!connected) return;
      setBusy(true);
      const result = await getAssistantMessages(socket, chat.id);
      setBusy(false);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      const nextMessages = {
        ...messagesByChat,
        [chat.id]: result.messages ?? [],
      };
      setMessagesByChat(nextMessages);
      await persistCache(chats, nextMessages);
    },
    [chats, connected, messagesByChat, persistCache, socket],
  );

  const startNewChat = useCallback(async () => {
    if (!connected) {
      setError("Connect to the internet to create and save a new assistant chat.");
      return;
    }
    setBusy(true);
    setError("");
    const result = await createAssistantChat(socket);
    setBusy(false);
    if (!result.ok || !result.chat) {
      setError(result.ok ? "The server did not create a chat." : result.error);
      return;
    }
    const newChat = result.chat;
    const nextChats = [newChat, ...chats.filter((chat) => chat.id !== newChat.id)];
    const nextMessages = { ...messagesByChat, [newChat.id]: [] };
    setChats(nextChats);
    setMessagesByChat(nextMessages);
    setActiveChatId(newChat.id);
    setHistoryOpen(false);
    await persistCache(nextChats, nextMessages);
  }, [chats, connected, messagesByChat, persistCache, socket]);

  const removeChat = useCallback(
    async (chat: AssistantChat) => {
      if (!connected) {
        setError("Connect to the internet to delete a saved assistant chat.");
        return;
      }
      const result = await deleteAssistantChat(socket, chat.id);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      const nextChats = chats.filter((item) => item.id !== chat.id);
      const nextMessages = { ...messagesByChat };
      delete nextMessages[chat.id];
      setChats(nextChats);
      setMessagesByChat(nextMessages);
      if (activeChatId === chat.id) setActiveChatId(nextChats[0]?.id ?? null);
      await persistCache(nextChats, nextMessages);
    },
    [activeChatId, chats, connected, messagesByChat, persistCache, socket],
  );

  const send = useCallback(
    async (text = draft) => {
      const question = text.trim();
      if (!question || busy || !historyLoaded) return;
      if (!connected) {
        setError("Connect to the internet to search your latest saved history.");
        return;
      }
      setError("");
      setBusy(true);

      let chat = activeChat;
      let temporaryChatId: string | null = null;
      if (!chat) {
        const now = new Date().toISOString();
        temporaryChatId = `pending-chat-${Date.now()}`;
        const newChat: AssistantChat = {
          id: temporaryChatId,
          title: "New chat",
          createdAt: now,
          updatedAt: now,
        };
        chat = newChat;
        setActiveChatId(temporaryChatId);
        setChats((previous) => [newChat, ...previous]);
      }
      const targetChat = chat;

      const tempMessage: AssistantMessage = {
        id: `pending-${Date.now()}`,
        chatId: targetChat.id,
        role: "user",
        text: question,
        time: new Date().toISOString(),
      };
      const optimistic = [...(messagesByChat[targetChat.id] ?? []), tempMessage];
      setMessagesByChat((previous) => ({ ...previous, [targetChat.id]: optimistic }));
      setDraft("");

      const result = await sendAssistantQuestion(
        socket,
        temporaryChatId ? undefined : targetChat.id,
        question,
      );
      setBusy(false);
      if (!result.ok || !result.userMessage || !result.assistantMessage) {
        setMessagesByChat((previous) => {
          const next = { ...previous };
          next[targetChat.id] = (next[targetChat.id] ?? []).filter(
            (message) => message.id !== tempMessage.id,
          );
          if (temporaryChatId) delete next[targetChat.id];
          return next;
        });
        if (temporaryChatId) {
          setChats((previous) =>
            previous.filter((item) => item.id !== temporaryChatId),
          );
          setActiveChatId(null);
        }
        setDraft(question);
        setError(
          result.ok
            ? "Secure AI Mini could not complete that answer."
            : result.error,
        );
        return;
      }
      const actualChatId = result.chat?.id ?? targetChat.id;
      const nextChats = result.chat
        ? [
          result.chat,
          ...chats.filter(
            (item) =>
              item.id !== result.chat!.id && item.id !== targetChat.id,
          ),
        ]
        : chats;
      const nextMessages = { ...messagesByChat };
      if (temporaryChatId) delete nextMessages[targetChat.id];
      nextMessages[actualChatId] = [
        ...(messagesByChat[targetChat.id] ?? []).filter(
          (message) => message.id !== tempMessage.id,
        ),
        result.userMessage,
        result.assistantMessage,
      ];
      setChats(nextChats);
      setMessagesByChat(nextMessages);
      setActiveChatId(actualChatId);
      await persistCache(nextChats, nextMessages);
    },
    [
      activeChat,
      busy,
      chats,
      connected,
      draft,
      historyLoaded,
      messagesByChat,
      persistCache,
      socket,
    ],
  );

  const suggestions = [
    "Summarize my conversations",
    "Show my call history",
    "What games have I played?",
    "How have I used the app?",
  ];

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <StatusBar barStyle={isDark ? "light-content" : "dark-content"} />

      <KeyboardAvoidingView
        style={styles.screen}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={0}
        enabled
      >
        <View style={styles.header}>
          <TouchableOpacity
            onPress={onBack}
            style={styles.headerButton}
            accessibilityLabel="Back"
          >
            <Ionicons name="arrow-back" size={22} color={theme.text} />
          </TouchableOpacity>
          <View style={styles.headerTitleWrap}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              Secure AI Mini
            </Text>
            <Text style={styles.headerSubtitle} numberOfLines={1}>
              {activeChat?.title ?? "Your private SecureChat assistant"}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => setHistoryOpen(true)}
            style={styles.headerButton}
            accessibilityLabel="Secure AI Mini chat history"
          >
            <Ionicons name="time-outline" size={22} color={theme.text} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => void startNewChat()}
            style={[styles.headerButton, styles.newChatButton]}
            accessibilityLabel="Create new assistant chat"
          >
            <Ionicons name="create-outline" size={21} color={theme.accent} />
          </TouchableOpacity>
        </View>

        <ScrollView
          ref={scrollRef}
          style={styles.conversation}
          contentContainerStyle={styles.messageContent}
          keyboardShouldPersistTaps="handled"
          onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
        >
          {!historyLoaded ? (
            <View style={styles.loadingState}>
              <ActivityIndicator color={theme.accent} />
              <Text style={styles.muted}>Loading saved assistant history…</Text>
            </View>
          ) : messages.length === 0 ? (
            <View style={styles.emptyState}>
              <View style={styles.assistantIcon}>
                <Ionicons name="sparkles" size={24} color={theme.accent} />
              </View>
              <Text style={styles.emptyTitle}>
                Hi {currentUser.name}, I&apos;m Secure AI Mini
              </Text>
              <Text style={styles.emptyText}>
                Ask about messages, calls, games, or app activity saved to your
                account. Choose a quick question below or type your own.
              </Text>
              <View style={styles.suggestions}>
                {suggestions.map((suggestion) => (
                  <TouchableOpacity
                    key={suggestion}
                    onPress={() => void send(suggestion)}
                    style={styles.suggestion}
                    activeOpacity={0.75}
                  >
                    <Text style={styles.suggestionText}>{suggestion}</Text>
                    <Ionicons name="arrow-up-outline" size={15} color={theme.accent} />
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
                    <Text
                      style={[styles.messageText, styles.userMessageText]}
                    >
                      {message.text}
                    </Text>
                  ) : (
                    <Markdown
                      style={{
                        body: {
                          color: theme.text,
                          fontSize: 14,
                          lineHeight: 21,
                        },
                        heading1: { color: theme.text, fontSize: 22, fontWeight: "700" },
                        heading2: { color: theme.text, fontSize: 19, fontWeight: "700" },
                        heading3: { color: theme.text, fontSize: 17, fontWeight: "700" },
                        strong: { color: theme.text, fontWeight: "700" },
                        paragraph: { marginTop: 0, marginBottom: 10 },
                        bullet_list: { marginVertical: 6 },
                        ordered_list: { marginVertical: 6 },
                        list_item: { marginBottom: 5 },
                        code_inline: { backgroundColor: theme.surfaceAlt, color: theme.accent },
                        fence: { backgroundColor: theme.surfaceAlt, color: theme.text, padding: 12, borderRadius: 8 },
                        blockquote: { borderLeftColor: theme.accent, backgroundColor: theme.surfaceAlt },
                        link: { color: theme.accent },
                      }}
                    >
                      {message.text}
                    </Markdown>
                  )}
                  <Text
                    style={[
                      styles.messageTime,
                      message.role === "user" && styles.userMessageTime,
                    ]}
                  >
                    {displayDate(message.time)}
                  </Text>
                </View>
              </View>
            ))
          )}
          {busy && (
            <View style={styles.thinking}>
              <ActivityIndicator size="small" color={theme.accent} />
              <Text style={styles.muted}>Checking your saved history…</Text>
            </View>
          )}
          {!!error && <Text style={styles.error}>{error}</Text>}
        </ScrollView>

        {!connected && (
          <View style={styles.offlineNotice}>
            <Ionicons name="cloud-offline-outline" size={16} color={theme.secondaryText} />
            <Text style={styles.offlineText}>
              The SecureChat API is disconnected. Your cached chats are still
              available.
            </Text>
            <TouchableOpacity
              onPress={onReconnect}
              style={styles.reconnectButton}
              accessibilityRole="button"
              accessibilityLabel="Reconnect to SecureChat"
            >
              <Text style={styles.reconnectText}>Reconnect</Text>
            </TouchableOpacity>
          </View>
        )}

        <View style={styles.composer}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder="Ask about your SecureChat history"
            placeholderTextColor={theme.secondaryText}
            style={styles.input}
            multiline
            maxLength={4000}
            editable={!busy}
            onSubmitEditing={() => void send()}
            accessibilityLabel="Question about your history"
          />
          <TouchableOpacity
            onPress={() => void send()}
            disabled={busy || !draft.trim()}
            style={[
              styles.sendButton,
              (!draft.trim() || busy) && styles.sendDisabled,
            ]}
            accessibilityLabel="Send question"
          >
            {busy ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Ionicons name="arrow-up" size={21} color="#FFFFFF" />
            )}
          </TouchableOpacity>
        </View>

        <Modal
          visible={historyOpen}
          animationType="slide"
          onRequestClose={() => setHistoryOpen(false)}
        >
          <SafeAreaView style={styles.historySafe} edges={["top", "bottom"]}>
            <View style={styles.historyHeader}>
              <TouchableOpacity
                onPress={() => setHistoryOpen(false)}
                style={styles.headerButton}
                accessibilityLabel="Close chat history"
              >
                <Ionicons name="arrow-back" size={22} color={theme.text} />
              </TouchableOpacity>
              <Text style={styles.historyTitle}>Your chats</Text>
              <TouchableOpacity
                onPress={() => void startNewChat()}
                style={styles.headerButton}
                accessibilityLabel="Create new assistant chat"
              >
                <Ionicons name="create-outline" size={21} color={theme.accent} />
              </TouchableOpacity>
            </View>
            {chats.length === 0 ? (
              <View style={styles.loading}>
                <Text style={styles.muted}>No saved chats yet.</Text>
              </View>
            ) : (
              <FlatList
                data={chats}
                keyExtractor={(item) => item.id}
                contentContainerStyle={styles.historyList}
                renderItem={({ item }) => (
                  <View style={styles.historyItem}>
                    <TouchableOpacity
                      onPress={() => void openChat(item)}
                      style={styles.historyItemMain}
                      activeOpacity={0.7}
                    >
                      <Ionicons
                        name="chatbubble-ellipses-outline"
                        size={19}
                        color={theme.accent}
                      />
                      <View style={styles.historyItemText}>
                        <Text style={styles.historyItemTitle} numberOfLines={1}>
                          {item.title}
                        </Text>
                        <Text style={styles.historyItemDate}>
                          {displayDate(item.updatedAt)}
                        </Text>
                      </View>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => void removeChat(item)}
                      style={styles.deleteButton}
                      accessibilityLabel={`Delete ${item.title}`}
                    >
                      <Ionicons name="trash-outline" size={18} color={theme.secondaryText} />
                    </TouchableOpacity>
                  </View>
                )}
              />
            )}
          </SafeAreaView>
        </Modal>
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
    newChatButton: { backgroundColor: theme.surfaceAlt },
    headerTitleWrap: { flex: 1, paddingHorizontal: 4 },
    headerTitle: { color: theme.text, fontSize: 16, fontWeight: "700" },
    headerSubtitle: { color: theme.secondaryText, fontSize: 11, marginTop: 2 },
    conversation: { flex: 1 },
    messageContent: { flexGrow: 1, padding: 16, paddingBottom: 24 },
    loadingState: {
      flex: 1,
      minHeight: 220,
      alignItems: "center",
      justifyContent: "center",
      gap: 10,
    },
    loading: {
      flex: 1,
      minHeight: 180,
      alignItems: "center",
      justifyContent: "center",
      gap: 10,
    },
    muted: { color: theme.secondaryText, fontSize: 13 },
    emptyState: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 8,
      paddingVertical: 28,
    },
    assistantIcon: {
      width: 52,
      height: 52,
      borderRadius: 26,
      backgroundColor: theme.surfaceAlt,
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 16,
    },
    emptyTitle: {
      color: theme.text,
      fontSize: 20,
      fontWeight: "800",
      textAlign: "center",
    },
    emptyText: {
      color: theme.secondaryText,
      fontSize: 13,
      lineHeight: 19,
      textAlign: "center",
      marginTop: 9,
      marginBottom: 20,
      maxWidth: 420,
    },
    suggestions: { width: "100%", gap: 8, maxWidth: 480 },
    suggestion: {
      minHeight: 46,
      paddingHorizontal: 14,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    suggestionText: { color: theme.text, fontSize: 13, fontWeight: "600" },
    messageRow: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 8,
      marginBottom: 16,
    },
    userMessageRow: { justifyContent: "flex-end" },
    messageIcon: {
      width: 26,
      height: 26,
      borderRadius: 13,
      backgroundColor: theme.surfaceAlt,
      alignItems: "center",
      justifyContent: "center",
      marginTop: 2,
    },
    messageBubble: {
      maxWidth: "86%",
      borderRadius: 18,
      paddingHorizontal: 14,
      paddingTop: 11,
      paddingBottom: 8,
    },
    userBubble: {
      backgroundColor: theme.userBubble,
      borderBottomRightRadius: 5,
    },
    assistantBubble: {
      flex: 1,
      backgroundColor: theme.assistantBubble,
      borderWidth: 1,
      borderColor: theme.border,
      borderBottomLeftRadius: 5,
    },
    messageText: { color: theme.text, fontSize: 14, lineHeight: 21 },
    userMessageText: { color: theme.userText },
    messageTime: {
      color: theme.secondaryText,
      fontSize: 10,
      textAlign: "right",
      marginTop: 6,
    },
    userMessageTime: { color: "rgba(255,255,255,0.78)" },
    thinking: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      marginLeft: 34,
      marginBottom: 12,
    },
    error: {
      color: theme.error,
      fontSize: 12,
      lineHeight: 17,
      marginTop: 6,
      marginLeft: 4,
    },
    offlineNotice: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 7,
      paddingVertical: 8,
    },
    offlineText: { flex: 1, color: theme.secondaryText, fontSize: 11 },
    reconnectButton: { paddingHorizontal: 8, paddingVertical: 6 },
    reconnectText: { color: theme.accent, fontSize: 12, fontWeight: "700" },
    composer: {
      flexDirection: "row",
      alignItems: "flex-end",
      gap: 8,
      paddingHorizontal: 12,
      paddingTop: 10,
      paddingBottom: 10,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.border,
      backgroundColor: theme.background,
    },
    input: {
      flex: 1,
      maxHeight: 130,
      minHeight: 46,
      paddingHorizontal: 15,
      paddingTop: 12,
      paddingBottom: 10,
      borderRadius: 23,
      backgroundColor: theme.input,
      borderWidth: 1,
      borderColor: theme.border,
      color: theme.text,
      fontSize: 14,
    },
    sendButton: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.accent,
    },
    sendDisabled: { opacity: 0.45 },
    historySafe: { flex: 1, backgroundColor: theme.background },
    historyHeader: {
      minHeight: 58,
      paddingHorizontal: 12,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.border,
      backgroundColor: theme.surface,
    },
    historyTitle: { flex: 1, color: theme.text, fontSize: 17, fontWeight: "700" },
    historyList: { padding: 12, gap: 7 },
    historyItem: {
      minHeight: 62,
      paddingHorizontal: 12,
      borderRadius: 14,
      backgroundColor: theme.surface,
      flexDirection: "row",
      alignItems: "center",
      borderWidth: 1,
      borderColor: theme.border,
    },
    historyItemMain: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingVertical: 10,
    },
    historyItemText: { flex: 1 },
    historyItemTitle: { color: theme.text, fontSize: 14, fontWeight: "600" },
    historyItemDate: { color: theme.secondaryText, fontSize: 11, marginTop: 4 },
    deleteButton: {
      width: 40,
      height: 42,
      alignItems: "center",
      justifyContent: "center",
    },
  });
}
