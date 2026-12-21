import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import type { Message, SendPayload, User } from "../types/chat";
import type {
  AssistantCache,
  AssistantMessage,
  GameCompletion,
  PendingActivity,
} from "../types/history";
import type { UserPreferences } from "../types/preferences";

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
  PENDING_ACTIVITY: "securechat:pendingActivity",
};
const SECURE_STORE_AUTH_TOKEN = "securechat_authToken";
const ASSISTANT_CACHE_PREFIX = "securechat:assistantCache:";
const USER_DIRECTORY_PREFIX = "securechat:userDirectory:";
const PENDING_PREFERENCES_PREFIX = "securechat:pendingPreferences:";
const MAX_CACHED_MESSAGE_COUNT = 500;
const MAX_CACHED_MESSAGES_LENGTH = 500_000;
const MAX_PENDING_OUTBOUND_LENGTH = 500_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCursorWindowOverflow(error: unknown): boolean {
  return String(error).includes("Row too big to fit into CursorWindow");
}

async function removeOversizedCache(key: string, label: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(key);
  } catch (error) {
    console.error(`[storage] Could not clear the oversized ${label} cache:`, error);
    throw error;
  }
  console.warn(`[storage] Cleared oversized ${label} cache; it can be restored online.`);
}

function serializeCachedMessages(messages: Message[]): string {
  const recent = messages.slice(-MAX_CACHED_MESSAGE_COUNT);
  const cached: Message[] = [];
  let length = 2;

  for (let index = recent.length - 1; index >= 0; index -= 1) {
    const message = recent[index];
    const { mediaUri, ...withoutMedia } = message;
    const cachedMessage =
      mediaUri?.startsWith("data:") || (mediaUri && mediaUri.length > 2048)
        ? withoutMedia
        : message;
    const serialized = JSON.stringify(cachedMessage);
    const additionalLength = serialized.length + (cached.length > 0 ? 1 : 0);
    if (length + additionalLength > MAX_CACHED_MESSAGES_LENGTH) break;
    cached.push(cachedMessage);
    length += additionalLength;
  }

  return JSON.stringify(cached.reverse());
}

async function saveCachedMessages(messages: Message[]): Promise<void> {
  await AsyncStorage.setItem(KEYS.MESSAGES, serializeCachedMessages(messages));
}

function isAssistantCache(value: unknown): value is AssistantCache {
  if (!isRecord(value) || !Array.isArray(value.chats) || !isRecord(value.messagesByChat)) {
    return false;
  }
  return (
    value.chats.every(
      (chat) =>
        isRecord(chat) &&
        typeof chat.id === "string" &&
        typeof chat.title === "string" &&
        typeof chat.createdAt === "string" &&
        typeof chat.updatedAt === "string",
    ) &&
    Object.values(value.messagesByChat).every(
      (messages) =>
        Array.isArray(messages) && messages.every(isAssistantMessage),
    )
  );
}

function isAssistantMessage(value: unknown): value is AssistantMessage {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.chatId === "string" &&
    (value.role === "user" || value.role === "assistant") &&
    typeof value.text === "string" &&
    typeof value.time === "string"
  );
}

function isGameCompletion(value: unknown): value is GameCompletion {
  const gameKeys = ["snake", "tictactoe", "2048", "memory", "chess"];
  const results = ["won", "lost", "draw", "over", "completed"];
  return (
    isRecord(value) &&
    typeof value.eventId === "string" &&
    typeof value.gameKey === "string" &&
    gameKeys.includes(value.gameKey) &&
    typeof value.result === "string" &&
    results.includes(value.result) &&
    (value.score === undefined ||
      (typeof value.score === "number" && Number.isSafeInteger(value.score))) &&
    (value.details === undefined || isRecord(value.details))
  );
}

export async function loadAssistantCache(userId: string): Promise<AssistantCache> {
  const raw = await AsyncStorage.getItem(`${ASSISTANT_CACHE_PREFIX}${userId}`);
  if (!raw) return { chats: [], messagesByChat: {} };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isAssistantCache(parsed)) return { chats: [], messagesByChat: {} };
    const messagesByChat: AssistantCache["messagesByChat"] = {};
    for (const [chatId, messages] of Object.entries(parsed.messagesByChat)) {
      if (!Array.isArray(messages)) continue;
      messagesByChat[chatId] = messages.filter(isAssistantMessage);
    }
    return { chats: parsed.chats, messagesByChat };
  } catch {
    return { chats: [], messagesByChat: {} };
  }
}

export async function saveAssistantCache(
  userId: string,
  cache: AssistantCache,
): Promise<void> {
  await AsyncStorage.setItem(
    `${ASSISTANT_CACHE_PREFIX}${userId}`,
    JSON.stringify(cache),
  );
}

let pendingActivityWrite: Promise<void> = Promise.resolve();

export async function loadPendingActivity(): Promise<PendingActivity[]> {
  const raw = await AsyncStorage.getItem(KEYS.PENDING_ACTIVITY);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is PendingActivity => {
      if (!isRecord(item) || typeof item.id !== "string") return false;
      if (item.kind === "screen") return typeof item.screen === "string";
      return item.kind === "game" && isGameCompletion(item.completion);
    });
  } catch {
    return [];
  }
}

export function queuePendingActivity(activity: PendingActivity): Promise<void> {
  const operation = pendingActivityWrite.then(async () => {
    const pending = await loadPendingActivity();
    if (!pending.some((item) => item.id === activity.id)) {
      pending.push(activity);
      await AsyncStorage.setItem(KEYS.PENDING_ACTIVITY, JSON.stringify(pending));
    }
  });
  pendingActivityWrite = operation.catch((error) => {
    console.warn("Could not save pending app activity:", error);
  });
  return operation;
}

export function removePendingActivity(id: string): Promise<void> {
  const operation = pendingActivityWrite.then(async () => {
    const pending = await loadPendingActivity();
    const next = pending.filter((item) => item.id !== id);
    await AsyncStorage.setItem(KEYS.PENDING_ACTIVITY, JSON.stringify(next));
  });
  pendingActivityWrite = operation.catch((error) => {
    console.warn("Could not remove pending app activity:", error);
  });
  return operation;
}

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
  if (token) await SecureStore.setItemAsync(SECURE_STORE_AUTH_TOKEN, token);
  else await SecureStore.deleteItemAsync(SECURE_STORE_AUTH_TOKEN);
}

export async function loadAuthToken(): Promise<string | null> {
  if (Platform.OS === "web") return AsyncStorage.getItem(KEYS.AUTH_TOKEN);
  const SecureStore = await import("expo-secure-store");
  return SecureStore.getItemAsync(SECURE_STORE_AUTH_TOKEN);
}

/* ---------------- session ---------------- */
export async function saveCurrentUser(user: User | null) {
  if (!user) return AsyncStorage.removeItem(KEYS.CURRENT_USER);
  const { avatar, ...userWithoutDataAvatar } = user;
  const cachedUser =
    avatar?.startsWith("data:") ? userWithoutDataAvatar : user;
  await AsyncStorage.setItem(KEYS.CURRENT_USER, JSON.stringify(cachedUser));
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

export async function loadCachedUsers(userId: string): Promise<User[]> {
  const key = `${USER_DIRECTORY_PREFIX}${userId}`;
  let raw: string | null;
  try {
    raw = await AsyncStorage.getItem(key);
  } catch (error) {
    if (!isCursorWindowOverflow(error)) throw error;
    await removeOversizedCache(key, "user directory");
    return [];
  }
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (value): value is {
          id: string;
          name: string;
          avatar?: string | null;
          lastSeenAt?: string;
        } =>
          isRecord(value) &&
          typeof value.id === "string" &&
          typeof value.name === "string" &&
          (value.avatar === undefined ||
            value.avatar === null ||
            typeof value.avatar === "string") &&
          (value.lastSeenAt === undefined ||
            typeof value.lastSeenAt === "string"),
      )
      .map(({ id, name, avatar, lastSeenAt }) => ({
        id,
        name,
        ...(avatar ? { avatar } : {}),
        ...(lastSeenAt ? { lastSeenAt } : {}),
        online: false,
      }));
  } catch {
    return [];
  }
}

export async function saveCachedUsers(
  userId: string,
  users: User[],
): Promise<void> {
  const directory = users.map(({ id, name, avatar, lastSeenAt }) => ({
    id,
    name,
    ...(avatar && !avatar.startsWith("data:") ? { avatar } : {}),
    ...(lastSeenAt ? { lastSeenAt } : {}),
  }));
  await AsyncStorage.setItem(
    `${USER_DIRECTORY_PREFIX}${userId}`,
    JSON.stringify(directory),
  );
}

export async function savePendingUserPreferences(
  userId: string,
  preferences: UserPreferences,
): Promise<void> {
  await AsyncStorage.setItem(
    `${PENDING_PREFERENCES_PREFIX}${userId}`,
    JSON.stringify(preferences),
  );
}

export async function loadPendingUserPreferences(
  userId: string,
): Promise<UserPreferences | null> {
  const raw = await AsyncStorage.getItem(`${PENDING_PREFERENCES_PREFIX}${userId}`);
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (
      isRecord(value) &&
      (value.appTheme === "light" || value.appTheme === "dark" || value.appTheme === "system") &&
      (value.chatTheme === "default" || value.chatTheme === "ocean" || value.chatTheme === "sunset" || value.chatTheme === "midnight") &&
      (value.wallpaper === "default" || value.wallpaper === "ocean" || value.wallpaper === "sunset" || value.wallpaper === "forest") &&
      (value.fontSize === "small" || value.fontSize === "medium" || value.fontSize === "large")
    ) {
      return value as UserPreferences;
    }
    return null;
  } catch {
    return null;
  }
}

export async function clearPendingUserPreferences(userId: string): Promise<void> {
  await AsyncStorage.removeItem(`${PENDING_PREFERENCES_PREFIX}${userId}`);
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

function queueMessageWrite(write: () => Promise<void>): Promise<void> {
  const operation = writeChain.then(write);
  writeChain = operation.catch((error) => {
    console.warn("Could not persist local chat history:", error);
  });
  return operation;
}

function findOptimisticIndex(all: Message[], message: Message): number {
  return all.findIndex((item) => {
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
}

export async function loadMessages(): Promise<Message[]> {
  let raw: string | null;
  try {
    raw = await AsyncStorage.getItem(KEYS.MESSAGES);
  } catch (error) {
    if (!isCursorWindowOverflow(error)) throw error;
    await removeOversizedCache(KEYS.MESSAGES, "message");
    return [];
  }
  if (!raw) return [];
  try {
    return JSON.parse(raw) as Message[];
  } catch {
    return [];
  }
}

export function appendMessage(message: Message): Promise<void> {
  return queueMessageWrite(async () => {
    const all = await loadMessages();
    if (all.some((m) => m.id === message.id)) return;

    const optimisticIndex = findOptimisticIndex(all, message);

    if (optimisticIndex >= 0) {
      all[optimisticIndex] = message;
    } else {
      all.push(message);
    }
    await saveCachedMessages(all);
  });
}

export function mergeMessages(messages: Message[]): Promise<void> {
  return queueMessageWrite(async () => {
    const all = await loadMessages();
    const ids = new Set(all.map((message) => message.id));
    let changed = false;

    for (const message of messages) {
      if (ids.has(message.id)) {
        const index = all.findIndex((item) => item.id === message.id);
        if (index >= 0 && all[index].status !== message.status) {
          all[index] = { ...all[index], status: message.status };
          changed = true;
        }
        continue;
      }
      const optimisticIndex = findOptimisticIndex(all, message);
      if (optimisticIndex >= 0) all[optimisticIndex] = message;
      else all.push(message);
      ids.add(message.id);
      changed = true;
    }

    if (changed) {
      all.sort((a, b) => new Date(a.time).getTime() - new Date(b.time).getTime());
      await saveCachedMessages(all);
    }
  });
}

export function updateStoredMessageStatus(
  messageId: string,
  status: NonNullable<Message["status"]>,
): Promise<void> {
  return queueMessageWrite(async () => {
    const all = await loadMessages();
    const index = all.findIndex((message) => message.id === messageId);
    if (index < 0 || all[index].status === status) return;
    all[index] = { ...all[index], status };
    await saveCachedMessages(all);
  });
}

export function replaceMessages(list: Message[]): Promise<void> {
  return queueMessageWrite(() => saveCachedMessages(list));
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
  let raw: string | null;
  try {
    raw = await AsyncStorage.getItem(KEYS.PENDING_OUTBOUND);
  } catch (error) {
    if (!isCursorWindowOverflow(error)) throw error;
    await removeOversizedCache(KEYS.PENDING_OUTBOUND, "pending-message");
    return [];
  }
  if (!raw) return [];
  try {
    return JSON.parse(raw) as PendingOutbound[];
  } catch {
    return [];
  }
}

export async function savePendingOutbound(items: PendingOutbound[]): Promise<void> {
  const serialized = JSON.stringify(items);
  if (serialized.length > MAX_PENDING_OUTBOUND_LENGTH) {
    throw new Error("The offline message queue is too large. Connect to send messages.");
  }
  await AsyncStorage.setItem(KEYS.PENDING_OUTBOUND, serialized);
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
  const assistantKeys = (await AsyncStorage.getAllKeys()).filter((key) =>
    key.startsWith(ASSISTANT_CACHE_PREFIX),
  );
  const userDirectoryKeys = (await AsyncStorage.getAllKeys()).filter((key) =>
    key.startsWith(USER_DIRECTORY_PREFIX),
  );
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
    KEYS.PENDING_ACTIVITY,
    ...assistantKeys,
    ...userDirectoryKeys,
  ]);
}