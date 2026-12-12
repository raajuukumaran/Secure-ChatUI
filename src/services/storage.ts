import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import type { Message, User } from "../types/chat";
import type { SendPayload } from "../types/chat";

const KEYS = {
  AUTH_TOKEN: "securechat:authToken",
  CURRENT_USER: "securechat:currentUser",
  MY_USER_ID: "securechat:myUserId",
  MESSAGES: "securechat:messages",
  UNREAD: "securechat:unread",
  LAST_MESSAGES: "securechat:lastMessages",
  LAST_MESSAGE_TIMES: "securechat:lastMessageTimes",
  KNOWN_NAMES: "securechat:knownNames",
  PUSH_TOKEN: "securechat:pushToken",
  LAST_SEEN: "securechat:lastSeen",
  LAST_SEEN_MAP: "securechat:lastSeenMap",
  SEEN_USER_IDS: "securechat:seenUserIds",
  LAST_ONLINE_SNAPSHOT: "securechat:lastOnlineSnapshot",
  LAST_CLOSE_AT: "securechat:lastCloseAt",
  PENDING_OUTBOUND: "securechat:pendingOutbound",
};

export type PendingOutbound = {
  id: string;
  to: string;
  payload: SendPayload;
  createdAt: string;
};

export async function saveAuthToken(token: string | null): Promise<void> {
  if (Platform.OS === "web") {
    if (token) await AsyncStorage.setItem(KEYS.AUTH_TOKEN, token);
    else await AsyncStorage.removeItem(KEYS.AUTH_TOKEN);
    return;
  }

  const SecureStore = await import("expo-secure-store");
  if (token) await SecureStore.setItemAsync(KEYS.AUTH_TOKEN, token);
  else await SecureStore.deleteItemAsync(KEYS.AUTH_TOKEN);
}

export async function loadAuthToken(): Promise<string | null> {
  if (Platform.OS === "web") return AsyncStorage.getItem(KEYS.AUTH_TOKEN);
  const SecureStore = await import("expo-secure-store");
  return SecureStore.getItemAsync(KEYS.AUTH_TOKEN);
}

/* ---------------- session ---------------- */
export async function saveCurrentUser(user: User | null) {
  if (!user) return AsyncStorage.removeItem(KEYS.CURRENT_USER);
  await AsyncStorage.setItem(KEYS.CURRENT_USER, JSON.stringify(user));
}

export async function loadCurrentUser(): Promise<User | null> {
  const raw = await AsyncStorage.getItem(KEYS.CURRENT_USER);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as User;
  } catch {
    return null;
  }
}

/* ---------------- stable user id ---------------- */
export async function loadOrCreateMyUserId(): Promise<string> {
  const existing = await AsyncStorage.getItem(KEYS.MY_USER_ID);
  if (existing) return existing;

  const id =
    "u-" +
    Date.now().toString(36) +
    "-" +
    Math.random().toString(36).slice(2, 10) +
    Math.random().toString(36).slice(2, 10);

  await AsyncStorage.setItem(KEYS.MY_USER_ID, id);
  return id;
}

export async function clearMyUserId() {
  await AsyncStorage.removeItem(KEYS.MY_USER_ID);
}

/* ---------------- messages ---------------- */
let writeChain: Promise<void> = Promise.resolve();

export async function loadMessages(): Promise<Message[]> {
  const raw = await AsyncStorage.getItem(KEYS.MESSAGES);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as Message[];
  } catch {
    return [];
  }
}

export function appendMessage(message: Message): Promise<void> {
  writeChain = writeChain.then(async () => {
    const all = await loadMessages();
    if (all.some((m) => m.id === message.id)) return;

    const optimisticIndex = all.findIndex((item) => {
      if (!item.id.startsWith("m-")) return false;
      if (item.senderId !== message.senderId || item.recipientId !== message.recipientId) return false;
      if ((item.kind ?? "text") !== (message.kind ?? "text")) return false;
      if ((item.text ?? "") !== (message.text ?? "")) return false;
      if (item.mediaUri && message.mediaUri && item.mediaUri !== message.mediaUri) return false;
      const itemTime = new Date(item.time).getTime();
      const messageTime = new Date(message.time).getTime();
      return Number.isFinite(itemTime) && Number.isFinite(messageTime) &&
        Math.abs(itemTime - messageTime) < 120_000;
    });

    if (optimisticIndex >= 0) {
      all[optimisticIndex] = message;
    } else {
      all.push(message);
    }
    await AsyncStorage.setItem(KEYS.MESSAGES, JSON.stringify(all));
  });
  return writeChain;
}

export async function replaceMessages(list: Message[]) {
  writeChain = writeChain.then(() =>
    AsyncStorage.setItem(KEYS.MESSAGES, JSON.stringify(list))
  );
  return writeChain;
}

/* ---------------- unread + previews + times + names ---------------- */
let unreadTimer: ReturnType<typeof setTimeout> | null = null;
let previewTimer: ReturnType<typeof setTimeout> | null = null;
let timesTimer: ReturnType<typeof setTimeout> | null = null;
let namesTimer: ReturnType<typeof setTimeout> | null = null;

let unreadCache: Record<string, number> = {};
let previewCache: Record<string, string> = {};
let timesCache: Record<string, string> = {};
let namesCache: Record<string, string> = {};

export async function loadUnread(): Promise<Record<string, number>> {
  const raw = await AsyncStorage.getItem(KEYS.UNREAD);
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

export async function loadLastMessages(): Promise<Record<string, string>> {
  const raw = await AsyncStorage.getItem(KEYS.LAST_MESSAGES);
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

export async function loadLastMessageTimes(): Promise<Record<string, string>> {
  const raw = await AsyncStorage.getItem(KEYS.LAST_MESSAGE_TIMES);
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

export async function loadKnownNames(): Promise<Record<string, string>> {
  const raw = await AsyncStorage.getItem(KEYS.KNOWN_NAMES);
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

export function queueSaveUnread(counts: Record<string, number>) {
  unreadCache = counts;
  if (unreadTimer) clearTimeout(unreadTimer);
  unreadTimer = setTimeout(() => {
    void AsyncStorage.setItem(KEYS.UNREAD, JSON.stringify(unreadCache));
    unreadTimer = null;
  }, 300);
}

export function queueSaveLastMessages(map: Record<string, string>) {
  previewCache = map;
  if (previewTimer) clearTimeout(previewTimer);
  previewTimer = setTimeout(() => {
    void AsyncStorage.setItem(KEYS.LAST_MESSAGES, JSON.stringify(previewCache));
    previewTimer = null;
  }, 300);
}

export function queueSaveLastMessageTimes(map: Record<string, string>) {
  timesCache = map;
  if (timesTimer) clearTimeout(timesTimer);
  timesTimer = setTimeout(() => {
    void AsyncStorage.setItem(
      KEYS.LAST_MESSAGE_TIMES,
      JSON.stringify(timesCache)
    );
    timesTimer = null;
  }, 300);
}

export function queueSaveKnownNames(map: Record<string, string>) {
  namesCache = map;
  if (namesTimer) clearTimeout(namesTimer);
  namesTimer = setTimeout(() => {
    void AsyncStorage.setItem(KEYS.KNOWN_NAMES, JSON.stringify(namesCache));
    namesTimer = null;
  }, 300);
}

export async function flushPending() {
  if (unreadTimer) {
    clearTimeout(unreadTimer);
    unreadTimer = null;
  }
  if (previewTimer) {
    clearTimeout(previewTimer);
    previewTimer = null;
  }
  if (timesTimer) {
    clearTimeout(timesTimer);
    timesTimer = null;
  }
  if (namesTimer) {
    clearTimeout(namesTimer);
    namesTimer = null;
  }
  await AsyncStorage.multiSet([
    [KEYS.UNREAD, JSON.stringify(unreadCache)],
    [KEYS.LAST_MESSAGES, JSON.stringify(previewCache)],
    [KEYS.LAST_MESSAGE_TIMES, JSON.stringify(timesCache)],
    [KEYS.KNOWN_NAMES, JSON.stringify(namesCache)],
  ]);
}

/* ---------------- push token ---------------- */
export async function savePushToken(token: string | null) {
  if (!token) return AsyncStorage.removeItem(KEYS.PUSH_TOKEN);
  await AsyncStorage.setItem(KEYS.PUSH_TOKEN, token);
}

export async function loadPushToken(): Promise<string | null> {
  return AsyncStorage.getItem(KEYS.PUSH_TOKEN);
}

export async function loadPendingOutbound(): Promise<PendingOutbound[]> {
  const raw = await AsyncStorage.getItem(KEYS.PENDING_OUTBOUND);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as PendingOutbound[];
  } catch {
    return [];
  }
}

export async function savePendingOutbound(items: PendingOutbound[]): Promise<void> {
  await AsyncStorage.setItem(KEYS.PENDING_OUTBOUND, JSON.stringify(items));
}

export async function enqueueOutbound(
  id: string,
  to: string,
  payload: SendPayload,
): Promise<void> {
  const items = await loadPendingOutbound();
  if (items.some((item) => item.id === id)) return;
  items.push({ id, to, payload, createdAt: new Date().toISOString() });
  await savePendingOutbound(items);
}

export async function removePendingOutbound(id: string): Promise<void> {
  const items = await loadPendingOutbound();
  await savePendingOutbound(items.filter((item) => item.id !== id));
}

/* ---------------- own last-seen ---------------- */
export async function saveLastSeenAt(iso: string) {
  await AsyncStorage.setItem(KEYS.LAST_SEEN, iso);
}

export async function loadLastSeenAt(): Promise<string | null> {
  return AsyncStorage.getItem(KEYS.LAST_SEEN);
}

/* ---------------- contacts' last-seen map ---------------- */
export type LastSeenMap = Record<string, string>;

export async function loadLastSeenMap(): Promise<LastSeenMap> {
  const raw = await AsyncStorage.getItem(KEYS.LAST_SEEN_MAP);
  if (!raw) return {};
  try {
    return JSON.parse(raw) as LastSeenMap;
  } catch {
    return {};
  }
}

export async function saveLastSeenMap(map: LastSeenMap) {
  await AsyncStorage.setItem(KEYS.LAST_SEEN_MAP, JSON.stringify(map));
}

/* ---------------- seen user ids ---------------- */
export async function loadSeenUserIds(): Promise<string[]> {
  const raw = await AsyncStorage.getItem(KEYS.SEEN_USER_IDS);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as string[];
  } catch {
    return [];
  }
}

export async function saveSeenUserIds(ids: string[]) {
  await AsyncStorage.setItem(KEYS.SEEN_USER_IDS, JSON.stringify(ids));
}

/* ---------------- last online snapshot ---------------- */
export type OnlineSnapshot = {
  ids: string[];
  closedAt: string;
};

export async function saveLastOnlineSnapshot(snapshot: OnlineSnapshot) {
  await AsyncStorage.setItem(
    KEYS.LAST_ONLINE_SNAPSHOT,
    JSON.stringify(snapshot)
  );
}

export async function loadLastOnlineSnapshot(): Promise<OnlineSnapshot | null> {
  const raw = await AsyncStorage.getItem(KEYS.LAST_ONLINE_SNAPSHOT);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as OnlineSnapshot;
  } catch {
    return null;
  }
}

export async function saveLastCloseAt(iso: string) {
  await AsyncStorage.setItem(KEYS.LAST_CLOSE_AT, iso);
}

export async function loadLastCloseAt(): Promise<string | null> {
  return AsyncStorage.getItem(KEYS.LAST_CLOSE_AT);
}

/* ---------------- clear ---------------- */
export async function clearAll() {
  if (unreadTimer) {
    clearTimeout(unreadTimer);
    unreadTimer = null;
  }
  if (previewTimer) {
    clearTimeout(previewTimer);
    previewTimer = null;
  }
  if (timesTimer) {
    clearTimeout(timesTimer);
    timesTimer = null;
  }
  if (namesTimer) {
    clearTimeout(namesTimer);
    namesTimer = null;
  }
  unreadCache = {};
  previewCache = {};
  timesCache = {};
  namesCache = {};
  await AsyncStorage.multiRemove([
    KEYS.CURRENT_USER,
    KEYS.MY_USER_ID,
    KEYS.MESSAGES,
    KEYS.UNREAD,
    KEYS.LAST_MESSAGES,
    KEYS.LAST_MESSAGE_TIMES,
    KEYS.KNOWN_NAMES,
    KEYS.PUSH_TOKEN,
    KEYS.LAST_SEEN,
    KEYS.LAST_SEEN_MAP,
    KEYS.SEEN_USER_IDS,
    KEYS.LAST_ONLINE_SNAPSHOT,
    KEYS.LAST_CLOSE_AT,
  ]);
}