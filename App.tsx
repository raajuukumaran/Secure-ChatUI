import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  AppState,
  BackHandler,
  Easing,
  Platform, // ✅ NEW
  StyleSheet,
  View,
  TouchableOpacity,
  useColorScheme,
} from "react-native";
import { ScaledText as Text } from "./src/components/ScaledText";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import NetInfo from "@react-native-community/netinfo";
import * as LocalAuthentication from "expo-local-authentication";
import { Ionicons } from "@expo/vector-icons";
import type { Socket } from "socket.io-client";
import AsyncStorage from "@react-native-async-storage/async-storage";

import Home from "./src/components/Home";
import ChatScreen from "./src/components/ChatScreen";
import ProfileScreen from "./src/components/ProfileScreen";
import OnboardingScreen from "./src/components/OnboardingScreen";
import SnakeGame from "./src/components/Games/SnakeGame";
import MemoryGame from "./src/components/Games/MemoryGame";
import TicTacToeGame from "./src/components/Games/TicTacToeGame";
import TwentyFortyEightGame from "./src/components/Games/TwentyFortyEightGame";
import ChessGame from "./src/components/Games/ChessGame";
import CarromGame from "./src/components/Games/CarromGame";
import CarRacingGame from "./src/components/Games/CarRacingGame";
import MoreScreen, { type AppKey } from "./src/screens/MoreScreen";
import ComingSoon from "./src/screens/ComingSoon";
import HistoryAssistantScreen from "./src/screens/HistoryAssistantScreen";
import PersonalizationScreen from "./src/screens/PersonalizationScreen";
import SummaryScreen from "./src/screens/SummaryScreen";
import AdminManagementScreen from "./src/screens/AdminManagementScreen";
import { ThemeProvider, useTheme } from "./src/context/ThemeContext";

import {
  createChatSocket,
  getUserPreferences,
  getHistory,
  joinUser,
  recordGameCompletion,
  recordScreenActivity,
  registerPushTokenOnServer,
  requestLastSeen,
  sendDelivered,
  sendLastSeen,
  sendPrivateMessage,
  sendSeen,
  saveUserPreferences,
  subscribeToLastSeen,
  subscribeToMessages,
  subscribeToMessageStatus,
  subscribeToUsers,
  unregisterPushTokenOnServer,
} from "./src/services/service";
import {
  deleteAccount,
  getSignedInUser,
  signIn,
  signOut,
  signUp,
} from "./src/services/auth";
import {
  appendMessage,
  clearAll,
  flushPending,
  loadAuthToken,
  loadCachedUsers,
  loadCurrentUser,
  loadPendingUserPreferences,
  loadKnownNames,
  loadLastMessages,
  loadLastMessageTimes,
  loadLastOnlineSnapshot,
  loadLastSeenMap,
  loadMessages,
  loadPendingActivity,
  loadPendingOutbound,
  loadPushToken,
  loadSeenUserIds,
  loadUnread,
  mergeMessages,
  queueSaveKnownNames,
  queueSaveLastMessages,
  queueSaveLastMessageTimes,
  queueSaveUnread,
  removePendingOutbound,
  removePendingActivity,
  queuePendingActivity,
  saveCurrentUser,
  saveAuthToken,
  saveCachedUsers,
  savePendingUserPreferences,
  clearPendingUserPreferences,
  saveLastCloseAt,
  saveLastOnlineSnapshot,
  saveLastSeenAt,
  saveLastSeenMap,
  savePushToken,
  saveSeenUserIds,
  updateStoredMessageStatus,
} from "./src/services/storage";
import {
  addMessageNotificationResponseListener,
  getMessageNotificationSenderId,
  initializeNotifications,
  registerPushToken,
  showMessageNotification,
} from "./src/services/notifications";
import type { Message, User } from "./src/types/chat";
import type { GameCompletion, GameCompletionDraft, PendingActivity } from "./src/types/history";
import type { UserPreferences } from "./src/types/preferences";
import TranslationScreen from "./src/components/Ai-tools/TranslationScreen";
import VoiceNotesScreen from "./src/components/Ai-tools/VoiceNotesScreen";

const USER_PHONE_KEY = "user_phone";
const USE_NATIVE_ANIMATIONS = Platform.OS !== "web";
const AnimatedScaledText = Animated.createAnimatedComponent(Text);

function createActivityId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

async function syncPendingActivity(socket: Socket): Promise<void> {
  const pending = await loadPendingActivity();
  for (const activity of pending) {
    const result =
      activity.kind === "screen"
        ? await recordScreenActivity(socket, activity.screen, activity.id)
        : await recordGameCompletion(socket, activity.completion);
    if (!result.ok) {
      console.warn("[activity] Queued activity sync failed:", result.error);
      break;
    }
    await removePendingActivity(activity.id);
  }
}

async function syncUserPreferences(
  socket: Socket,
  userId: string,
  localPreferences: UserPreferences,
  applyPreferences: (preferences: UserPreferences) => Promise<void>,
): Promise<void> {
  const pendingPreferences = await loadPendingUserPreferences(userId);
  if (pendingPreferences) {
    const saved = await saveUserPreferences(socket, pendingPreferences);
    if (!saved.ok) throw new Error(saved.error);
    await clearPendingUserPreferences(userId);
    await applyPreferences(pendingPreferences);
    return;
  }

  const result = await getUserPreferences(socket);
  if (!result.ok) throw new Error(result.error);
  if (result.preferences) {
    await applyPreferences(result.preferences);
    return;
  }
  const saved = await saveUserPreferences(socket, localPreferences);
  if (!saved.ok) throw new Error(saved.error);
}

type CallMode = "audio" | "video";

const APP_META: Record<
  AppKey,
  {
    title: string;
    subtitle?: string;
    icon?: keyof typeof Ionicons.glyphMap;
    pro?: boolean;
  }
> = {
  snake: { title: "Snake", icon: "game-controller-outline" },
  tictactoe: {
    title: "Tic-Tac-Toe",
    subtitle: "Play vs AI, or two players on the same phone.",
    icon: "grid-outline",
  },
  "2048": {
    title: "2048",
    subtitle: "Merge matching tiles to reach 2048.",
    icon: "layers-outline",
  },
  memory: {
    title: "Memory",
    subtitle: "Flip and match every pair.",
    icon: "albums-outline",
  },
  chess: {
    title: "Chess",
    subtitle: "Play vs AI, 2 friends locally, or online with a friend (Pro).",
    icon: "extension-puzzle-outline",
  },
  carrom: {
    title: "Carrom",
    subtitle: "Pocket coins in a local two-player match.",
    icon: "ellipse-outline",
  },
  "car-race": {
    title: "Car Racing",
    subtitle: "Dodge traffic and beat your best distance.",
    icon: "game-controller-outline",
  },
  assistant: {
    title: "Secure AI Mini",
    subtitle: "Your private SecureChat assistant.",
    icon: "chatbubble-ellipses-outline",
  },
  translate: {
    title: "Translate",
    subtitle: "Translate messages in real time.",
    icon: "language-outline",
    pro: true,
  },
  summarize: {
    title: "Summarize",
    subtitle: "Get a private overview of recent SecureChat activity.",
    icon: "document-text-outline",
    pro: true,
  },
  "voice-notes": {
    title: "Voice Notes",
    subtitle: "Dictate notes and send them as messages.",
    icon: "mic-outline",
    pro: true,
  },
  "chat-themes": {
    title: "Chat Themes",
    subtitle: "Choose your app and chat colors.",
    icon: "color-palette-outline",
  },
  wallpapers: {
    title: "Wallpapers",
    subtitle: "Choose a background for your conversations.",
    icon: "image-outline",
  },
  "font-size": {
    title: "Font Size",
    subtitle: "Make conversation text easier to read.",
    icon: "text-outline",
  },
  "cloud-backup": {
    title: "Cloud Backup",
    subtitle: "Back up chats and restore on any device.",
    icon: "cloud-upload-outline",
    pro: true,
  },
  "ai-pro": {
    title: "AI Pro",
    subtitle: "Unlimited AI assistant usage.",
    icon: "sparkles-outline",
    pro: true,
  },
};

export default function App() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider>
        <SafeAreaProvider>
          <AppContent />
        </SafeAreaProvider>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}

function AppContent() {
  const {
    applyUserPreferences,
    preferences,
    setPreferenceOwner,
    setProfilePic,
    profilePic,
  } = useTheme();

  const [socket, setSocket] = useState<Socket | null>(null);
  const authTokenRef = useRef<string | null>(null);
  const [myUser, setMyUser] = useState<User | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [unreadCounts, setUnreadCounts] = useState<Record<string, number>>({});
  const [lastMessages, setLastMessages] = useState<Record<string, string>>({});
  const [lastMessageTimes, setLastMessageTimes] = useState<
    Record<string, string>
  >({});
  const [knownNames, setKnownNames] = useState<Record<string, string>>({});
  const [lastSeenMap, setLastSeenMap] = useState<Record<string, string>>({});
  const [connected, setConnected] = useState(false);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState("");
  const [initialized, setInitialized] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [reconnecting, setReconnecting] = useState(false);

  const [showProfile, setShowProfile] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [showAdmin, setShowAdmin] = useState(false);
  const [activeApp, setActiveApp] = useState<AppKey | null>(null);
  const [isLocked, setIsLocked] = useState(false);
  const [biometricEnabled, setBiometricEnabled] = useState(false);

  const [autoCall, setAutoCall] = useState<CallMode | null>(null);

  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [onboardingSaving, setOnboardingSaving] = useState(false);
  const [onboardingError, setOnboardingError] = useState("");

  const joinedNameRef = useRef("");
  const myUserIdRef = useRef("");
  const currentUserRef = useRef<User | null>(null);
  const usersRef = useRef(users);
  const userDirectoryVersionRef = useRef(0);
  const knownNamesRef = useRef(knownNames);
  const selectedUserIdRef = useRef<string | null>(null);
  const receivedIdsRef = useRef<Set<string>>(new Set());
  const socketRef = useRef<Socket | null>(null);
  const previousUserIdsRef = useRef<Set<string>>(new Set());
  const seenUserIdsRef = useRef<Set<string>>(new Set());
  const joinedOnceRef = useRef(false);
  const snapshotReconciledRef = useRef(false);
  const liveUserIdsRef = useRef<Set<string>>(new Set());
  const firstUsersListSeenRef = useRef(false);

  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingDeepLinkUserIdRef = useRef<string | null>(null);

  const profilePicRef = useRef<string | null>(profilePic);
  useEffect(() => {
    profilePicRef.current = profilePic;
  }, [profilePic]);

  useEffect(() => {
    void setPreferenceOwner(myUser?.id ?? null).catch((error) =>
      console.error("Could not load account appearance settings:", error),
    );
  }, [myUser?.id, setPreferenceOwner]);

  const phoneRef = useRef<string | null>(null);

  useEffect(() => {
    usersRef.current = users;
    knownNamesRef.current = knownNames;
  }, [users, knownNames]);

  const updateCurrentUser = useCallback((user: User | null) => {
    currentUserRef.current = user;
    setMyUser(user);
    if (user) {
      myUserIdRef.current = user.id;
    }
  }, []);

  const refreshSignedInUser = useCallback(
    async (token: string) => {
      const verifiedUser = await getSignedInUser(token);
      const current = currentUserRef.current;
      if (
        !verifiedUser ||
        !current ||
        authTokenRef.current !== token ||
        current.id !== verifiedUser.id
      ) {
        return;
      }

      const refreshedUser: User = {
        ...current,
        ...verifiedUser,
        phone: verifiedUser.phone ?? current.phone,
      };
      updateCurrentUser(refreshedUser);
      await saveCurrentUser(refreshedUser);
    },
    [updateCurrentUser],
  );

  const trackScreen = useCallback(
    async (screen: string) => {
      const eventId = createActivityId();
      const pending: PendingActivity = { id: eventId, kind: "screen", screen };
      if (!socket || !connected) {
        await queuePendingActivity(pending);
        return;
      }
      const result = await recordScreenActivity(socket, screen, eventId);
      if (!result.ok) {
        console.warn("[activity] Screen visit queued:", result.error);
        await queuePendingActivity(pending);
      }
    },
    [connected, socket],
  );

  const trackGameCompletion = useCallback(
    async (game: GameCompletionDraft) => {
      const eventId = createActivityId();
      const completion: GameCompletion = { ...game, eventId };
      const pending: PendingActivity = {
        id: eventId,
        kind: "game",
        completion,
      };
      try {
        if (!socket || !connected) {
          await queuePendingActivity(pending);
          return;
        }
        const result = await recordGameCompletion(socket, completion);
        if (!result.ok) {
          console.warn("[activity] Game result queued:", result.error);
          await queuePendingActivity(pending);
        }
      } catch (activityError) {
        console.error("[activity] Game result could not be saved:", activityError);
        await queuePendingActivity(pending);
      }
    },
    [connected, socket],
  );

  const screenKey =
    activeApp ??
    (showMore
      ? "more"
      : showProfile
        ? "profile"
        : selectedUser
          ? "chat"
          : "home");
  const trackedScreenRef = useRef("");
  useEffect(() => {
    if (!myUser) return;
    const visitKey = `${myUser.id}:${screenKey}`;
    if (trackedScreenRef.current === visitKey) return;
    trackedScreenRef.current = visitKey;
    void trackScreen(screenKey).catch((activityError: unknown) =>
      console.error("[activity] Screen visit could not be queued:", activityError),
    );
  }, [myUser, screenKey, trackScreen]);

  useEffect(() => {
    return () => {
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener("change", async (state) => {
      if (state === "background" || state === "inactive") {
        const bioEnabled = await AsyncStorage.getItem("biometric_enabled");
        if (bioEnabled === "true") {
          setIsLocked(true);
        }
      } else if (state === "active") {
        if (isLocked) {
          promptBiometric();
        }
      }
    });
    return () => sub.remove();
  }, [isLocked]);

  const promptBiometric = async () => {
    const hasHardware = await LocalAuthentication.hasHardwareAsync();
    const isEnrolled = await LocalAuthentication.isEnrolledAsync();

    if (!hasHardware || !isEnrolled) {
      setIsLocked(false);
      return;
    }

    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: "Unlock SecureChat",
      fallbackLabel: "Use Passcode",
    });

    if (result.success) {
      setIsLocked(false);
    }
  };

  const openConversation = useCallback(
    async (user: User, options?: { autoCall?: CallMode }) => {
      selectedUserIdRef.current = user.id;
      setSelectedUser(user);
      if (options?.autoCall) setAutoCall(options.autoCall);

      const s = socketRef.current;
      if (s && s.connected) {
        try {
          const res = await getHistory(s, user.id);
          if (res.ok && res.messages) {
            for (const message of res.messages) {
              receivedIdsRef.current.add(message.id);
            }
            setMessages((prev) => {
              const byId = new Map(prev.map((m) => [m.id, m]));
              for (const m of res.messages!) byId.set(m.id, m);
              return Array.from(byId.values()).sort(
                (a, b) =>
                  new Date(a.time).getTime() - new Date(b.time).getTime(),
              );
            });
            try {
              await mergeMessages(res.messages);
            } catch (error) {
              console.warn("Could not cache conversation history:", error);
            }

            const me = currentUserRef.current;
            if (me) {
              for (const m of res.messages) {
                if (m.senderId === user.id && m.recipientId === me.id) {
                  sendSeen(s, m.id, m.senderId);
                }
              }
            }
          }
          requestLastSeen(s, user.id);
        } catch (e) {
          console.warn("history:get failed", e);
        }
      }

      setUnreadCounts((previous) => {
        if (!previous[user.id]) return previous;
        const next = { ...previous, [user.id]: 0 };
        queueSaveUnread(next);
        return next;
      });
    },
    [],
  );

  const closeConversation = useCallback(() => {
    selectedUserIdRef.current = null;
    setSelectedUser(null);
    setAutoCall(null);
    setError("");
  }, []);

  const handleRemoveInvalidUser = useCallback(
    (userId: string) => {
      setLastMessages((prev) => {
        const next = { ...prev };
        delete next[userId];
        queueSaveLastMessages(next);
        return next;
      });

      setLastMessageTimes((prev) => {
        const next = { ...prev };
        delete next[userId];
        queueSaveLastMessageTimes(next);
        return next;
      });

      setKnownNames((prev) => {
        const next = { ...prev };
        delete next[userId];
        queueSaveKnownNames(next);
        return next;
      });

      setLastSeenMap((prev) => {
        const next = { ...prev };
        delete next[userId];
        void saveLastSeenMap(next);
        return next;
      });

      setUnreadCounts((prev) => {
        const next = { ...prev };
        delete next[userId];
        queueSaveUnread(next);
        return next;
      });

      if (selectedUserIdRef.current === userId) {
        closeConversation();
      }
    },
    [closeConversation],
  );

  useEffect(() => {
    const backSubscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        if (activeApp) {
          setActiveApp(null);
          return true;
        }
        if (showMore) {
          setShowMore(false);
          return true;
        }
        if (showProfile) {
          setShowProfile(false);
          return true;
        }
        if (selectedUserIdRef.current !== null) {
          closeConversation();
          return true;
        }
        if (currentUserRef.current !== null) {
          Alert.alert(
            "Exit SecureChat?",
            "Do you want to close SecureChat?",
            [
              { text: "Cancel", style: "cancel" },
              {
                text: "Exit",
                style: "destructive",
                onPress: () => BackHandler.exitApp(),
              },
            ],
            { cancelable: true },
          );
          return true;
        }
        return false;
      },
    );
    return () => backSubscription.remove();
  }, [closeConversation, showProfile, showMore, activeApp]);

  useEffect(() => {
    let mounted = true;

    (async () => {
      if (Platform.OS !== "web") {
        void initializeNotifications().catch((error) =>
          console.warn("Notification initialization failed:", error),
        );
        void getMessageNotificationSenderId()
          .then((senderId) => {
            if (!mounted || !senderId) return;
            if (currentUserRef.current && socketRef.current?.connected) {
              const target = usersRef.current.find(
                (user) => user.id === senderId,
              ) ?? {
                id: senderId,
                name: knownNamesRef.current[senderId] ?? "User",
                online: false,
              };
              void openConversation(target);
              return;
            }
            pendingDeepLinkUserIdRef.current = senderId;
          })
          .catch((error: unknown) =>
            console.warn("Could not read the launch notification:", error),
          );
      }

      const [
        storedMessages,
        storedUnread,
        storedPreviews,
        storedTimes,
        storedNames,
        storedSeen,
        storedSeenUserIds,
        storedAuthToken,
        storedCurrentUser,
        bioEnabled,
      ] = await Promise.all([
        loadMessages(),
        loadUnread(),
        loadLastMessages(),
        loadLastMessageTimes(),
        loadKnownNames(),
        loadLastSeenMap(),
        loadSeenUserIds(),
        loadAuthToken(),
        loadCurrentUser(),
        AsyncStorage.getItem("biometric_enabled"),
      ]);

      if (!mounted) return;
      if (bioEnabled === "true") {
        setBiometricEnabled(true);
        setIsLocked(true);
      }

      const localUser = storedCurrentUser;
      const hasProfile = !!storedAuthToken && !!localUser;
      const cachedUsers = localUser
        ? await loadCachedUsers(localUser.id)
        : [];
      if (!mounted) return;
      setUsers(cachedUsers);

      if (hasProfile && localUser.phone) {
        phoneRef.current = localUser.phone;
      }

      const cleanedNames = { ...storedNames };
      const cleanedPreviews = { ...storedPreviews };
      const cleanedTimes = { ...storedTimes };
      const cleanedSeen = { ...storedSeen };
      const cleanedUnread = { ...storedUnread };

      for (const message of storedMessages) {
        const peerId =
          message.senderId === localUser?.id
            ? message.recipientId
            : message.senderId;
        if (
          message.senderId === peerId &&
          message.senderName &&
          (!cleanedNames[peerId] || cleanedNames[peerId] === "Unknown")
        ) {
          cleanedNames[peerId] = message.senderName;
        }

        const messageTime = new Date(message.time).getTime();
        const lastMessageTime = new Date(cleanedTimes[peerId] ?? 0).getTime();
        if (
          Number.isFinite(messageTime) &&
          (!Number.isFinite(lastMessageTime) || messageTime > lastMessageTime)
        ) {
          cleanedTimes[peerId] = message.time;
          cleanedPreviews[peerId] =
            message.kind === "image" ? "Photo" :
            message.kind === "video" ? "Video" :
            message.kind === "audio" ? "Voice message" :
            message.text;
        }
      }

      Object.keys(cleanedPreviews).forEach((id) => {
        if (!cleanedNames[id]) {
          delete cleanedPreviews[id];
          delete cleanedTimes[id];
          delete cleanedSeen[id];
          delete cleanedUnread[id];
        }
      });

      setLastMessages(cleanedPreviews);
      setLastMessageTimes(cleanedTimes);
      setLastSeenMap(cleanedSeen);
      setUnreadCounts(cleanedUnread);
      queueSaveKnownNames(cleanedNames);
      queueSaveLastMessages(cleanedPreviews);
      queueSaveLastMessageTimes(cleanedTimes);

      receivedIdsRef.current = new Set(storedMessages.map((m) => m.id));
      seenUserIdsRef.current = new Set(storedSeenUserIds);
      setMessages(storedMessages);
      setKnownNames(cleanedNames);

      if (hasProfile && localUser && storedAuthToken) {
        const normalized: User = {
          ...localUser,
        };
        myUserIdRef.current = normalized.id;
        authTokenRef.current = storedAuthToken;
        updateCurrentUser(normalized);
        joinedNameRef.current = normalized.name;
        joinedOnceRef.current = true;
        setNeedsOnboarding(false);
        void refreshSignedInUser(storedAuthToken).catch((refreshError) =>
          console.warn("[auth] Could not refresh the saved session:", refreshError),
        );
      } else {
        updateCurrentUser(null);
        authTokenRef.current = null;
        if (storedAuthToken) void saveAuthToken(null);
        setNeedsOnboarding(true);
      }

      const client = createChatSocket(hasProfile ? storedAuthToken ?? undefined : undefined);
      socketRef.current = client;
      setSocket(client);
      setInitialized(true);

      const onConnect = async () => {
        setConnected(false);
        setInitialized(true);

        const savedName = joinedNameRef.current;
        const signedInUserId = myUserIdRef.current;
        if (!savedName || !signedInUserId) {
          setError("Sign in to connect to SecureChat.");
          return;
        }

        if (retryTimerRef.current) {
          clearTimeout(retryTimerRef.current);
          retryTimerRef.current = null;
        }

        try {
          const result = await joinUser(client);

          if (!result.ok) {
            setReconnecting(true);
            setError(result.error ?? "Unable to reconnect to SecureChat. Retrying…");
            if (client.connected) {
              retryTimerRef.current = setTimeout(() => {
                retryTimerRef.current = null;
                void onConnect();
              }, 3000);
            }
            return;
          }

          if (result.users) {
            userDirectoryVersionRef.current += 1;
            setUsers(result.users);
            void saveCachedUsers(result.user.id, result.users).catch(
              (cacheError) =>
                console.warn("Could not cache the user directory:", cacheError),
            );
          }
          setConnected(true);
          myUserIdRef.current = result.user.id;
          const currentUser = currentUserRef.current;
          const stableUser: User = {
            ...result.user,
            avatar:
              result.user.avatar ??
              (currentUser?.id === result.user.id ? currentUser.avatar : undefined),
          };
          updateCurrentUser(stableUser);
          setReconnecting(false);
          setError(result.directoryError ?? "");
          await saveCurrentUser(stableUser);
          try {
            const localPreferences = await setPreferenceOwner(stableUser.id);
            await syncUserPreferences(
              client,
              stableUser.id,
              localPreferences,
              applyUserPreferences,
            );
          } catch (preferenceError) {
            console.error(
              "Could not synchronize account appearance settings:",
              preferenceError,
            );
          }

          // ✅ WEB GUARD: push token registration only on native
          if (Platform.OS !== "web") {
            const existingToken =
              (await loadPushToken()) ?? (await registerPushToken());
            if (existingToken) {
              await savePushToken(existingToken);
              registerPushTokenOnServer(client, stableUser.id, existingToken);
            }
          }

          sendLastSeen(client, stableUser.id, new Date().toISOString());
          await saveLastSeenAt(new Date().toISOString());

          const pendingOutbound = await loadPendingOutbound();
          for (const item of pendingOutbound) {
            try {
              const result = await sendPrivateMessage(client, item.to, item.payload);
              if (result.ok) await removePendingOutbound(item.id);
            } catch (error) {
              console.warn("[offline] Could not flush queued message:", error);
              break;
            }
          }

          try {
            await syncPendingActivity(client);
          } catch (activityError) {
            console.error("[activity] Queued activity sync failed:", activityError);
          }

          const pendingId = pendingDeepLinkUserIdRef.current;
          if (pendingId) {
            pendingDeepLinkUserIdRef.current = null;
            setTimeout(() => {
              const match = usersRef.current.find((u) => u.id === pendingId);
              if (match) {
                void openConversation(match);
              } else {
                void openConversation({
                  id: pendingId,
                  name: knownNamesRef.current[pendingId] ?? "User",
                  online: false,
                } as User);
              }
            }, 400);
          }
        } catch {
          setReconnecting(true);
          setError("Connection error. Retrying…");
          if (client.connected) {
            retryTimerRef.current = setTimeout(() => {
              retryTimerRef.current = null;
              void onConnect();
            }, 3000);
          }
        }
      };

      const onDisconnect = () => {
        userDirectoryVersionRef.current += 1;
        setConnected(false);
        liveUserIdsRef.current = new Set();
        setUsers((previous) =>
          previous.map((user) => ({ ...user, online: false })),
        );
      };
      const onConnectError = (connectError: Error) => {
        userDirectoryVersionRef.current += 1;
        setConnected(false);
        liveUserIdsRef.current = new Set();
        setUsers((previous) =>
          previous.map((user) => ({ ...user, online: false })),
        );
        setInitialized(true);
        const sessionExpired =
          connectError.message.includes("Session expired") ||
          connectError.message.includes("Authentication required");
        if (sessionExpired) {
          authTokenRef.current = null;
          client.auth = {};
          client.disconnect();
          void saveAuthToken(null);
          updateCurrentUser(null);
          setOnboardingError("Your session expired. Please sign in again.");
          setNeedsOnboarding(true);
          return;
        }
        setReconnecting(true);
        setError(
          "Could not connect to the SecureChat API. Check the server address and make sure the backend is running.",
        );
      };

      client.on("connect", onConnect);
      client.on("disconnect", onDisconnect);
      client.on("connect_error", onConnectError);
      const onFeatureAccessUpdate = (payload: {
        featureKey?: unknown;
        enabled?: unknown;
      }) => {
        if (
          typeof payload?.featureKey !== "string" ||
          typeof payload.enabled !== "boolean"
        ) {
          return;
        }
        const current = currentUserRef.current;
        if (!current) return;
        const updated: User = {
          ...current,
          featureAccess: {
            ...current.featureAccess,
            [payload.featureKey]: payload.enabled,
          },
        };
        updateCurrentUser(updated);
        void saveCurrentUser(updated).catch((saveError) =>
          console.warn("[feature-access] Could not save updated access:", saveError),
        );
      };
      client.on("user:feature-access:update", onFeatureAccessUpdate);

      const unsubscribeUsers = subscribeToUsers(client, (list) => {
        userDirectoryVersionRef.current += 1;
        setUsers(list);
        const ownerId = myUserIdRef.current;
        if (ownerId) {
          void saveCachedUsers(ownerId, list).catch((cacheError) =>
            console.warn("Could not cache the user directory:", cacheError),
          );
        }

        const liveIds = new Set(
          list.filter((user) => user.online === true).map((user) => user.id),
        );
        liveUserIdsRef.current = liveIds;

        const current = currentUserRef.current;
        if (current) {
          const mine = list.find((u) => u.id === current.id);
          if (mine) {
            const nextAvatar = mine.avatar ?? current.avatar ?? null;
            const nextName = mine.name ?? current.name;
            const nextPhone = mine.phone ?? current.phone ?? null;
            if (
              nextAvatar !== (current.avatar ?? null) ||
              nextName !== current.name ||
              nextPhone !== (current.phone ?? null)
            ) {
              const merged: User = {
                ...current,
                name: nextName,
                avatar: nextAvatar,
                phone: nextPhone,
              };
              updateCurrentUser(merged);
              void saveCurrentUser(merged);
              if (nextPhone && nextPhone !== phoneRef.current) {
                phoneRef.current = nextPhone;
                void AsyncStorage.setItem(USER_PHONE_KEY, nextPhone);
              }
            }
          }
        }

        if (!firstUsersListSeenRef.current) {
          firstUsersListSeenRef.current = true;

          void (async () => {
            const snapshot = await loadLastOnlineSnapshot();
            if (!snapshot) {
              snapshotReconciledRef.current = true;
              return;
            }

            const nowIds = liveIds;
            const me = currentUserRef.current;

            setLastSeenMap((previous) => {
              const next: Record<string, string> = { ...previous };

              for (const id of snapshot.ids) {
                if (id === me?.id) continue;
                if (!nowIds.has(id)) {
                  const existing = next[id];
                  if (
                    !existing ||
                    new Date(existing) < new Date(snapshot.closedAt)
                  ) {
                    next[id] = snapshot.closedAt;
                  }
                } else {
                  delete next[id];
                }
              }

              void saveLastSeenMap(next);
              return next;
            });

            snapshotReconciledRef.current = true;
          })();
        }

        setKnownNames((prev) => {
          let changed = false;
          const next = { ...prev };
          for (const u of list) {
            if (next[u.id] !== u.name) {
              next[u.id] = u.name;
              changed = true;
            }
          }
          if (changed) queueSaveKnownNames(next);
          return changed ? next : prev;
        });

        const me = currentUserRef.current;
        if (me) {
          const ownUser = list.find((u) => u.id === me.id);
          if (ownUser && ownUser.avatar !== me.avatar) {
            updateCurrentUser(ownUser);
            void saveCurrentUser(ownUser);
          }
          let seenChanged = false;
          for (const u of list) {
            if (u.id === me.id) continue;
            if (!seenUserIdsRef.current.has(u.id)) {
              seenUserIdsRef.current.add(u.id);
              seenChanged = true;
              if (joinedOnceRef.current && snapshotReconciledRef.current) {
                void showMessageNotification(
                  "New user online",
                  `${u.name} joined SecureChat`,
                  u.id,
                );
              }
            }
          }
          if (seenChanged) {
            void saveSeenUserIds(Array.from(seenUserIdsRef.current));
          }
        }

        setSelectedUser((currentSelected) => {
          if (!currentSelected) return null;
          const updated = list.find((u) => u.id === currentSelected.id) ?? null;
          selectedUserIdRef.current = updated?.id ?? null;
          return updated;
        });
      });

      const unsubscribeMessages = subscribeToMessages(client, (message) => {
        if (receivedIdsRef.current.has(message.id)) return;
        receivedIdsRef.current.add(message.id);

        setMessages((previous) => {
          const messageKind = message.kind ?? (message.mediaUri ? "image" : "text");
          const optimisticIndex = previous.findIndex((item) => {
            if (!item.id.startsWith("m-")) return false;
            if (item.senderId !== message.senderId || item.recipientId !== message.recipientId) return false;
            if ((item.kind ?? "text") !== messageKind) return false;
            if (messageKind === "text") return item.text === message.text;
            return !!item.mediaUri && item.mediaUri === message.mediaUri;
          });

          if (optimisticIndex >= 0) {
            const next = [...previous];
            next[optimisticIndex] = message;
            return next;
          }
          if (previous.some((item) => item.id === message.id)) return previous;
          return [...previous, message];
        });
        void appendMessage(message);

        const me = currentUserRef.current;
        if (!me) return;

        const otherUserId =
          message.senderId === me.id ? message.recipientId : message.senderId;

        setLastMessages((previous) => {
          const preview =
            message.kind === "image" ? "Photo" :
            message.kind === "video" ? "Video" :
            message.kind === "audio" ? "Voice message" :
            message.text;
          const next = { ...previous, [otherUserId]: preview };
          queueSaveLastMessages(next);
          return next;
        });

        setLastMessageTimes((previous) => {
          const next = { ...previous, [otherUserId]: message.time };
          queueSaveLastMessageTimes(next);
          return next;
        });

        if (message.senderId !== me.id && message.senderName) {
          setKnownNames((prev) => {
            if (prev[message.senderId] === message.senderName) return prev;
            const next = { ...prev, [message.senderId]: message.senderName! };
            queueSaveKnownNames(next);
            return next;
          });
        }

        if (message.recipientId === me.id) {
          sendDelivered(client, message.id, message.senderId);

          const isActive = selectedUserIdRef.current === message.senderId;
          if (isActive) {
            sendSeen(client, message.id, message.senderId);
          } else {
            setUnreadCounts((previous) => {
              const next = {
                ...previous,
                [message.senderId]: (previous[message.senderId] ?? 0) + 1,
              };
              queueSaveUnread(next);
              return next;
            });

            if (Platform.OS !== "web") {
              void showMessageNotification(
                message.senderName ?? "New message",
                message.text,
                message.senderId,
              );
            }
          }
        }
      });

      const unsubscribeStatus = subscribeToMessageStatus(
        client,
        ({ id, status }) => {
          void updateStoredMessageStatus(id, status).catch((error) => {
            console.warn("Could not cache message status:", error);
          });
          setMessages((prev) =>
            prev.map((m) => (m.id === id ? { ...m, status } : m)),
          );
        },
      );

      const unsubscribeLastSeen = subscribeToLastSeen(
        client,
        ({ userId, at }) => {
          if (!at) return;
          setLastSeenMap((prev) => {
            const next = { ...prev, [userId]: at };
            void saveLastSeenMap(next);
            return next;
          });
        },
      );

      (client as any).__cleanup = () => {
        unsubscribeUsers();
        unsubscribeMessages();
        unsubscribeStatus();
        unsubscribeLastSeen();
        client.off("connect", onConnect);
        client.off("disconnect", onDisconnect);
        client.off("connect_error", onConnectError);
        client.off("user:feature-access:update", onFeatureAccessUpdate);
        client.disconnect();
      };
      if (hasProfile) client.connect();
    })();

    return () => {
      mounted = false;
      const client = socketRef.current;
      const cleanup = (client as any)?.__cleanup;
      if (typeof cleanup === "function") cleanup();
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
  }, [
    updateCurrentUser,
    openConversation,
    setPreferenceOwner,
    applyUserPreferences,
    refreshSignedInUser,
  ]);

  useEffect(() => {
    const unsub = NetInfo.addEventListener((state) => {
      const reachable =
        state.isConnected === true && state.isInternetReachable !== false;
      setIsOnline(reachable);

      const s = socketRef.current;
      if (reachable && s && !s.connected) {
        if (!authTokenRef.current) return;
        s.connect();
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!myUser) {
      previousUserIdsRef.current = new Set();
      return;
    }

    const currentIds = new Set(
      users
        .filter((user) => user.id !== myUser.id && user.online === true)
        .map((user) => user.id),
    );
    const previousIds = previousUserIdsRef.current;

    const wentOffline: string[] = [];
    const cameOnline: string[] = [];

    for (const id of previousIds) if (!currentIds.has(id)) wentOffline.push(id);
    for (const id of currentIds) if (!previousIds.has(id)) cameOnline.push(id);

    if (wentOffline.length === 0 && cameOnline.length === 0) {
      previousUserIdsRef.current = currentIds;
      return;
    }

    const nowIso = new Date().toISOString();

    setLastSeenMap((previous) => {
      const next: Record<string, string> = { ...previous };
      for (const id of wentOffline) next[id] = nowIso;
      for (const id of cameOnline) delete next[id];
      void saveLastSeenMap(next);
      return next;
    });

    previousUserIdsRef.current = currentIds;
  }, [users, myUser]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      const user = currentUserRef.current;
      const s = socketRef.current;

      if (state === "background" || state === "inactive") {
        const nowIso = new Date().toISOString();
        const snapshotIds = Array.from(liveUserIdsRef.current);
        void saveLastOnlineSnapshot({ ids: snapshotIds, closedAt: nowIso });
        void saveLastCloseAt(nowIso);
        void flushPending();
        if (user && s?.connected) {
          sendLastSeen(s, user.id, nowIso);
          void saveLastSeenAt(nowIso);
        }
      } else if (state === "active") {
        if (user && s?.connected) {
          const now = new Date().toISOString();
          sendLastSeen(s, user.id, now);
          void saveLastSeenAt(now);
        }
      }
    });
    return () => sub.remove();
  }, []);

  // ✅ WEB GUARD: notification response listener only on native
  useEffect(() => {
    if (Platform.OS === "web") return;

    const sub = addMessageNotificationResponseListener((senderId) => {
      if (!currentUserRef.current) {
        pendingDeepLinkUserIdRef.current = senderId;
        return;
      }

      const target =
        users.find((u) => u.id === senderId) ??
        ({
          id: senderId,
          name: knownNames[senderId] ?? "User",
          online: false,
        } as User);
      void openConversation(target);
    });
    return () => sub.remove();
  }, [users, knownNames, openConversation]);

  async function handleOnboardingSubmit(data: {
    mode: "signup" | "login";
    name?: string;
    phone: string;
    password: string;
    avatarUri?: string | null;
  }): Promise<"registered" | "signedIn" | "failed"> {
    setOnboardingSaving(true);
    setOnboardingError("");
    try {
      if (data.mode === "signup") {
        await signUp(
          data.name ?? "",
          data.phone,
          data.password,
          data.avatarUri ?? undefined,
        );
        return "registered";
      }

      const session = await signIn(data.phone, data.password);
      const phone = session.user.phone ?? data.phone;
      const user: User = {
        ...session.user,
        phone,
      };

      await Promise.all([
        saveAuthToken(session.token),
        AsyncStorage.setItem(USER_PHONE_KEY, phone),
        saveCurrentUser(user),
      ]);
      authTokenRef.current = session.token;
      myUserIdRef.current = user.id;
      phoneRef.current = phone;
      joinedNameRef.current = user.name;
      joinedOnceRef.current = true;
      updateCurrentUser(user);
      setProfilePic(user.avatar ?? null);
      void refreshSignedInUser(session.token).catch((refreshError) =>
        console.warn("[auth] Could not refresh the signed-in user:", refreshError),
      );

      const s = socketRef.current;
      if (!s) throw new Error("Chat connection is not ready. Please retry.");
      s.auth = { token: session.token };
      s.connect();
      setNeedsOnboarding(false);
      return "signedIn";
    } catch (err) {
      console.warn("Authentication failed:", err);
      setOnboardingError(
        err instanceof Error ? err.message : "Could not authenticate.",
      );
      return "failed";
    } finally {
      setOnboardingSaving(false);
    }
  }

  async function handleJoin(nameValue: string) {
    const name = nameValue.trim();

    if (!name) {
      setError("Please enter your name.");
      return;
    }
    if (name.length > 30) {
      setError("Name must be 30 characters or fewer.");
      return;
    }
    if (!socket?.connected || !myUserIdRef.current) {
      setError("Sign in to connect to SecureChat.");
      return;
    }

    setJoining(true);
    setError("");

    try {
      const result = await joinUser(socket);
      if (!result.ok) {
        setConnected(false);
        setError(result.error);
        return;
      }

      if (result.users) {
        userDirectoryVersionRef.current += 1;
        setUsers(result.users);
        void saveCachedUsers(result.user.id, result.users).catch(
          (cacheError) =>
            console.warn("Could not cache the user directory:", cacheError),
        );
      }
      setConnected(true);
      myUserIdRef.current = result.user.id;
      const stableUser: User = result.user;

      joinedNameRef.current = name;
      joinedOnceRef.current = true;
      updateCurrentUser(stableUser);
      setError(result.directoryError ?? "");
      await saveCurrentUser(stableUser);
      try {
        const localPreferences = await setPreferenceOwner(stableUser.id);
        await syncUserPreferences(
          socket,
          stableUser.id,
          localPreferences,
          applyUserPreferences,
        );
      } catch (preferenceError) {
        console.error(
          "Could not synchronize account appearance settings:",
          preferenceError,
        );
      }
      await saveLastSeenAt(new Date().toISOString());

      if (messages.length === 0) {
        receivedIdsRef.current = new Set();
        setUnreadCounts({});
        setLastMessages({});
        setLastMessageTimes({});
      }

      // ✅ WEB GUARD: push token only on native
      if (Platform.OS !== "web") {
        const token = await registerPushToken();
        if (token) {
          await savePushToken(token);
          registerPushTokenOnServer(socket, stableUser.id, token);
        }
      }
      sendLastSeen(socket, stableUser.id, new Date().toISOString());

      selectedUserIdRef.current = null;
      setSelectedUser(null);
    } catch {
      setError("Unable to join SecureChat.");
    } finally {
      setJoining(false);
    }
  }

  async function handleDeleteAccount() {
    const token = authTokenRef.current;
    if (!token) {
      Alert.alert("Error", "Your account session is unavailable.");
      return;
    }

    try {
      await deleteAccount(token);
      await handleLeave();
    } catch (err) {
      Alert.alert(
        "Could not delete account",
        err instanceof Error ? err.message : "Please try again.",
      );
    }
  }

  async function handleLeave() {
    const s = socketRef.current;
    const user = currentUserRef.current;
    const token = authTokenRef.current;

    if (s && user) {
      unregisterPushTokenOnServer(s, user.id);
      s.emit("leave", { userId: user.id });
    }
    if (token) {
      void signOut(token).catch((err) => {
        console.warn("Server sign-out failed:", err);
        if (authTokenRef.current === null) {
          setOnboardingError(
            "You are signed out on this device, but server sign-out could not be confirmed.",
          );
        }
      });
    }

    authTokenRef.current = null;
    joinedNameRef.current = "";
    selectedUserIdRef.current = null;
    receivedIdsRef.current = new Set();
    previousUserIdsRef.current = new Set();
    seenUserIdsRef.current = new Set();
    joinedOnceRef.current = false;
    snapshotReconciledRef.current = false;
    firstUsersListSeenRef.current = false;
    liveUserIdsRef.current = new Set();
    myUserIdRef.current = "";
    phoneRef.current = null;
    pendingDeepLinkUserIdRef.current = null;
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }

    setShowAdmin(false);
    updateCurrentUser(null);
    setSelectedUser(null);
    setAutoCall(null);
    setMessages([]);
    setUnreadCounts({});
    setLastMessages({});
    setLastMessageTimes({});
    setKnownNames({});
    setLastSeenMap({});
    setError("");
    setReconnecting(false);
    setIsLocked(false);
    setNeedsOnboarding(true);
    setOnboardingError("");

    s?.disconnect();
    if (s) s.auth = {};

    setOnboardingError("");
    setOnboardingSaving(false);
    try {
      await Promise.all([
        saveAuthToken(null),
        clearAll(),
        AsyncStorage.multiRemove(["biometric_enabled", USER_PHONE_KEY]),
        setProfilePic(null),
      ]);
    } catch (cleanupError) {
      console.error("Could not clear local sign-out data:", cleanupError);
      setOnboardingError(
        "You are signed out, but some local data could not be cleared.",
      );
    }
  }

  const allContacts = useMemo<User[]>(() => {
    if (!myUser) return [];

    const myId = myUser.id;
    const myLocalId = myUserIdRef.current;
    const byId = new Map<string, User>();

    const selfIds = new Set<string>([myId]);
    if (myLocalId) selfIds.add(myLocalId);

    for (const u of users) {
      if (selfIds.has(u.id)) continue;

      byId.set(u.id, { ...u, online: u.online === true });
    }

    const knownIds = new Set<string>([
      ...Object.keys(lastMessages),
      ...Object.keys(lastMessageTimes),
      ...Object.keys(knownNames),
      ...Object.keys(lastSeenMap),
    ]);

    for (const id of knownIds) {
      if (selfIds.has(id)) continue;

      const name = knownNames[id];
      if (!name || name === "Unknown") continue;
      if (byId.has(id)) continue;

      byId.set(id, {
        id,
        name: name.trim(),
        online: false,
      });
    }

    const arr = Array.from(byId.values());
    arr.sort((a, b) => {
      const ta = lastMessageTimes[a.id];
      const tb = lastMessageTimes[b.id];
      const va = ta ? new Date(ta).getTime() : 0;
      const vb = tb ? new Date(tb).getTime() : 0;
      if (va !== vb) return vb - va;
      const oa = a.online ? 1 : 0;
      const ob = b.online ? 1 : 0;
      if (oa !== ob) return ob - oa;
      return a.name.localeCompare(b.name);
    });
    return arr;
  }, [
    users,
    myUser,
    lastMessages,
    lastMessageTimes,
    knownNames,
    lastSeenMap,
  ]);

  const onlineCount = useMemo(
    () => allContacts.filter((u) => u.online).length,
    [allContacts],
  );

  if (!initialized || !socket) {
    return <AppLoadingScreen />;
  }

  if (isLocked) {
    return (
      <SafeAreaView style={styles.lockScreen} edges={["top", "bottom"]}>
        <Ionicons name="lock-closed" size={60} color="#168553" />
        <Text style={styles.lockTitle}>App Locked</Text>
        <Text style={styles.lockSubtitle}>
          Verify your identity to open SecureChat
        </Text>

        <TouchableOpacity style={styles.unlockButton} onPress={promptBiometric}>
          <Ionicons name="finger-print" size={28} color="#FFF" />
          <Text style={styles.unlockButtonText}>Unlock</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  if (needsOnboarding) {
    return (
      <OnboardingScreen
        saving={onboardingSaving}
        errorText={onboardingError}
        onSubmit={handleOnboardingSubmit}
      />
    );
  }

  return (
    <>
      {!isOnline && (
        <View style={styles.offlineBanner}>
          <Text style={styles.offlineText}>No internet connection</Text>
        </View>
      )}

      {activeApp ? (
        activeApp === "assistant" ? (
          myUser ? (
            <HistoryAssistantScreen
              socket={socket}
              currentUser={myUser}
              connected={connected}
              onBack={() => setActiveApp(null)}
              onReconnect={() => {
                if (socket.connected) socket.disconnect();
                socket.connect();
              }}
            />
          ) : (
            <ComingSoon
              title="Secure AI Mini"
              onBack={() => setActiveApp(null)}
            />
          )
        ) : activeApp === "snake" ? (
          <SnakeGame
            onBack={() => setActiveApp(null)}
            socket={socket}
            currentUser={myUser ?? undefined}
            onGameComplete={trackGameCompletion}
          />
        ) : activeApp === "tictactoe" ? (
          <TicTacToeGame
            onBack={() => setActiveApp(null)}
            onGameComplete={trackGameCompletion}
            onUpgrade={(feature) =>
              Alert.alert(
                "Upgrade to Pro",
                `${feature ?? "This feature"} requires SecureChat Pro.`,
              )
            }
          />
        ) : activeApp === "2048" ? (
          <TwentyFortyEightGame
            onBack={() => setActiveApp(null)}
            onGameComplete={trackGameCompletion}
          />
        ) : activeApp === "memory" ? (
          <MemoryGame
            onBack={() => setActiveApp(null)}
            onGameComplete={trackGameCompletion}
          />
        ) : activeApp === "chess" ? (
          <ChessGame
            onBack={() => setActiveApp(null)}
            onGameComplete={trackGameCompletion}
            onUpgrade={(feature) =>
              Alert.alert(
                "Upgrade to Pro",
                `${feature ?? "This feature"} requires SecureChat Pro.`,
              )
            }
          />
        ) : activeApp === "carrom" ? (
          <CarromGame
            onBack={() => setActiveApp(null)}
            onGameComplete={trackGameCompletion}
          />
        ) : activeApp === "car-race" ? (
          <CarRacingGame
            onBack={() => setActiveApp(null)}
            onGameComplete={trackGameCompletion}
          />
        ) : activeApp === "summarize" && myUser ? (
          <SummaryScreen
            socket={socket}
            currentUser={myUser}
            connected={connected}
            onBack={() => setActiveApp(null)}
          />
        ) : (
          activeApp === "chat-themes" ||
          activeApp === "wallpapers" ||
          activeApp === "font-size"
        ) ? (
          <PersonalizationScreen
            key={activeApp}
            initialSection={activeApp}
            preferences={preferences}
            connected={connected}
            onBack={() => setActiveApp(null)}
            onChange={async (next) => {
              const ownerId = myUser?.id;
              if (!ownerId) throw new Error("Sign in to save your settings.");
              await savePendingUserPreferences(ownerId, next);
              await applyUserPreferences(next);
              if (!socket.connected) return true;
              const result = await saveUserPreferences(socket, next);
              if (!result.ok) throw new Error(result.error);
              await clearPendingUserPreferences(ownerId);
              return true;
            }}
          />
        ) : activeApp === "translate" ? (
          <TranslationScreen onBack={() => setActiveApp(null)} />
        ) : activeApp === "voice-notes" ? (
          <VoiceNotesScreen onBack={() => setActiveApp(null)} />
        ) : (
          <ComingSoon
            title={APP_META[activeApp].title}
            subtitle={APP_META[activeApp].subtitle}
            icon={APP_META[activeApp].icon}
            onBack={() => setActiveApp(null)}
            onUpgrade={
              APP_META[activeApp].pro
                ? () =>
                    Alert.alert(
                      "Upgrade to Pro",
                      "In-app purchases will be added here.",
                    )
                : undefined
            }
          />
        )
      ) : showAdmin ? (
        <AdminManagementScreen
          socket={socket}
          onBack={() => setShowAdmin(false)}
        />
      ) : showMore ? (
        <MoreScreen
          onBack={() => setShowMore(false)}
          onOpenApp={(key) => setActiveApp(key)}
          featureAccess={myUser?.featureAccess}
          isAdmin={myUser?.isAdmin === true && !!authTokenRef.current}
          onOpenAdmin={() => {
            setShowMore(false);
            setShowAdmin(true);
          }}
          onSignOut={() => void handleLeave()}
          onDeleteAccount={() => void handleDeleteAccount()}
        />
      ) : showProfile && myUser ? (
        <ProfileScreen
          socket={socket}
          currentUser={myUser}
          onBack={() => setShowProfile(false)}
          onLeave={handleLeave}
          onDeleteAccount={() => void handleDeleteAccount()}
          onOpenMore={() => setShowMore(true)}
        />
      ) : myUser && selectedUser ? (
        <ChatScreen
          socket={socket}
          currentUser={myUser}
          selectedUser={selectedUser}
          messages={messages}
          connected={connected}
          otherUserOnline={users.some(
            (user) => user.id === selectedUser.id && user.online === true,
          )}
          otherUserLastSeenAt={lastSeenMap[selectedUser.id] ?? null}
          autoCall={autoCall ?? undefined}
          onAutoCallConsumed={() => setAutoCall(null)}
          onBack={closeConversation}
          onRemoveInvalidUser={handleRemoveInvalidUser}
          onLocalMessage={(message) => {
            receivedIdsRef.current.add(message.id);
            void appendMessage(message);
            const peerId =
              message.senderId === myUser?.id
                ? message.recipientId
                : message.senderId;
            const peerName =
              users.find((user) => user.id === peerId)?.name ??
              knownNames[peerId];
            if (peerName) {
              setKnownNames((previous) => {
                if (previous[peerId] === peerName) return previous;
                const next = { ...previous, [peerId]: peerName };
                queueSaveKnownNames(next);
                return next;
              });
            }
            const preview =
              message.kind === "image" ? "Photo" :
              message.kind === "video" ? "Video" :
              message.kind === "audio" ? "Voice message" :
              message.text;
            setLastMessages((previous) => {
              const next = { ...previous, [peerId]: preview };
              queueSaveLastMessages(next);
              return next;
            });
            setLastMessageTimes((previous) => {
              const next = { ...previous, [peerId]: message.time };
              queueSaveLastMessageTimes(next);
              return next;
            });
            setMessages((current) =>
              current.some((item) => item.id === message.id)
                ? current
                : [...current, message],
            );
          }}
        />
      ) : myUser ? (
        <Home
          currentUser={myUser}
          socket={socket}
          users={allContacts}
          onlineCount={onlineCount}
          connected={connected}
          joining={joining}
          error={error}
          onJoin={handleJoin}
          onSelectUser={openConversation}
          onLeave={handleLeave}
          onOpenProfile={() => setShowProfile(true)}
          onOpenSummary={() => setActiveApp("summarize")}
          onCallUser={(user, mode) => {
            void openConversation(user, { autoCall: mode });
          }}
          onRequestLastSeen={(userId) => {
            if (socket.connected) requestLastSeen(socket, userId);
          }}
          unreadCounts={unreadCounts}
          lastMessages={lastMessages}
          lastSeenMap={lastSeenMap}
        />
      ) : (
        <SafeAreaView style={styles.loading} edges={["top", "bottom"]}>
          <ActivityIndicator size="large" color="#168553" />
          <Text style={styles.loadingText}>
            {reconnecting ? "Reconnecting…" : "Loading saved chats…"}
          </Text>
        </SafeAreaView>
      )}
    </>
  );
}

function AppLoadingScreen() {
  const systemColorScheme = useColorScheme();
  const { appTheme } = useTheme();

  const isDark =
    appTheme === "system" ? systemColorScheme === "dark" : appTheme === "dark";

  const theme = isDark ? loadingThemes.dark : loadingThemes.light;
  const styles = useMemo(() => createLoadingStyles(theme), [theme]);

  const rotation = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;
  const dot1 = useRef(new Animated.Value(0.3)).current;
  const dot2 = useRef(new Animated.Value(0.3)).current;
  const dot3 = useRef(new Animated.Value(0.3)).current;
  const textFade = useRef(new Animated.Value(0.6)).current;

  useEffect(() => {
    const rotateLoop = Animated.loop(
      Animated.timing(rotation, {
        toValue: 1,
        duration: 1400,
        easing: Easing.linear,
        useNativeDriver: USE_NATIVE_ANIMATIONS,
      }),
    );
    rotateLoop.start();

    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 900,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: USE_NATIVE_ANIMATIONS,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 900,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: USE_NATIVE_ANIMATIONS,
        }),
      ]),
    );
    pulseLoop.start();

    const dotLoop = (dot: Animated.Value, delay: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(dot, {
            toValue: 1,
            duration: 300,
            useNativeDriver: USE_NATIVE_ANIMATIONS,
          }),
          Animated.timing(dot, {
            toValue: 0.3,
            duration: 300,
            useNativeDriver: USE_NATIVE_ANIMATIONS,
          }),
          Animated.delay(300),
        ]),
      );

    const d1 = dotLoop(dot1, 0);
    const d2 = dotLoop(dot2, 150);
    const d3 = dotLoop(dot3, 300);
    d1.start();
    d2.start();
    d3.start();

    const textLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(textFade, {
          toValue: 1,
          duration: 900,
          useNativeDriver: USE_NATIVE_ANIMATIONS,
        }),
        Animated.timing(textFade, {
          toValue: 0.5,
          duration: 900,
          useNativeDriver: USE_NATIVE_ANIMATIONS,
        }),
      ]),
    );
    textLoop.start();

    return () => {
      rotateLoop.stop();
      pulseLoop.stop();
      d1.stop();
      d2.stop();
      d3.stop();
      textLoop.stop();
    };
  }, [rotation, pulse, dot1, dot2, dot3, textFade]);

  const rotate = rotation.interpolate({
    inputRange: [0, 1],
    outputRange: ["0deg", "360deg"],
  });

  const pulseScale = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [0.92, 1.08],
  });

  const pulseOpacity = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [0.5, 1],
  });

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <View style={styles.center}>
        <View style={styles.ringWrap}>
          <Animated.View style={[styles.ring, { transform: [{ rotate }] }]} />
          <Animated.Image
            source={require("./assets/images/appllogo.png")}
            style={[
              styles.logo,
              {
                opacity: pulseOpacity,
                transform: [{ scale: pulseScale }],
              },
            ]}
            resizeMode="contain"
          />
        </View>

        <Text style={styles.brand}>SecureChat</Text>

        <AnimatedScaledText style={[styles.caption, { opacity: textFade }]}>
          Loading saved chats
        </AnimatedScaledText>

        <View style={styles.dotsRow}>
          <Animated.View style={[styles.dot, { opacity: dot1 }]} />
          <Animated.View style={[styles.dot, { opacity: dot2 }]} />
          <Animated.View style={[styles.dot, { opacity: dot3 }]} />
        </View>
      </View>

      <Text style={styles.hint}>Restoring your local conversations…</Text>
    </SafeAreaView>
  );
}

const loadingThemes = {
  light: {
    background: "#FFFFFF",
    brand: "#153C2B",
    caption: "#68756E",
    hint: "#9AA7A0",
    ringTrack: "#D3EDE0",
    ringActive: "#168553",
    dot: "#168553",
  },
  dark: {
    background: "#101713",
    brand: "#E8F2EB",
    caption: "#A4B3A8",
    hint: "#7A8F83",
    ringTrack: "#29372E",
    ringActive: "#63D995",
    dot: "#63D995",
  },
};

type LoadingTheme = typeof loadingThemes.light;

function createLoadingStyles(theme: LoadingTheme) {
  return StyleSheet.create({
    safe: {
      flex: 1,
      backgroundColor: theme.background,
      justifyContent: "space-between",
      alignItems: "center",
    },
    center: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 24,
    },
    ringWrap: {
      width: 120,
      height: 120,
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 28,
    },
    ring: {
      position: "absolute",
      width: 120,
      height: 120,
      borderRadius: 60,
      borderWidth: 3,
      borderColor: theme.ringTrack,
      borderTopColor: theme.ringActive,
      borderRightColor: theme.ringActive,
    },
    logo: { width: 70, height: 70 },
    brand: {
      fontSize: 24,
      fontWeight: "800",
      color: theme.brand,
      letterSpacing: 0.5,
      marginBottom: 10,
    },
    caption: {
      fontSize: 13,
      color: theme.caption,
      fontWeight: "600",
      letterSpacing: 0.3,
    },
    dotsRow: { flexDirection: "row", gap: 6, marginTop: 12 },
    dot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: theme.dot },
    hint: {
      fontSize: 11,
      color: theme.hint,
      paddingBottom: 28,
      letterSpacing: 0.2,
    },
  });
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  loadingText: { marginTop: 14, color: "#68756E", fontSize: 13 },
  offlineBanner: {
    backgroundColor: "#C43D3D",
    paddingVertical: 6,
    alignItems: "center",
  },
  offlineText: { color: "#FFFFFF", fontSize: 12, fontWeight: "600" },
  lockScreen: {
    flex: 1,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  lockTitle: {
    fontSize: 24,
    fontWeight: "700",
    color: "#153C2B",
    marginTop: 20,
  },
  lockSubtitle: {
    fontSize: 14,
    color: "#748079",
    marginTop: 8,
    textAlign: "center",
  },
  unlockButton: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#168553",
    paddingHorizontal: 24,
    paddingVertical: 14,
    borderRadius: 12,
    marginTop: 32,
    gap: 8,
  },
  unlockButtonText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "700",
  },
});