import { io, Socket } from "socket.io-client";
import { ENV } from "../config/environments";
import type {
  ActionResult,
  JoinResult,
  Message,
  SendPayload,
  StoredMessage,
  User,
} from "../types/chat";
import type {
  AIProChat,
  AIProMessage,
  AssistantChat,
  AssistantMessage,
  GameCompletion,
} from "../types/history";
import type { UserPreferences } from "../types/preferences";

export type AdminManagedUser = {
  id: string;
  name: string;
  phone?: string;
  avatar?: string;
  online: boolean;
  disabled: boolean;
  isAdmin: boolean;
  isPro: boolean;
  featureAccess: Record<string, boolean>;
};

export type AppCatalogTile = {
  key: string;
  icon: string;
  title: string;
  subtitle: string;
  pro: boolean;
  color?: string;
};

export type AppCatalogGroup = {
  key: string;
  title: string;
  icon: string;
  color: string;
  tiles: AppCatalogTile[];
};

export type CallHistoryEntry = {
  id: string;
  peerId: string;
  peerName: string;
  direction: "incoming" | "outgoing";
  mode: "audio" | "video";
  status: "missed" | "completed" | "cancelled" | "rejected";
  durationSeconds: number;
  occurredAt: string;
};

export type CallIceServer = {
  urls: string | string[];
  username?: string;
  credential?: string;
};

export type UserStatus = {
  id: string;
  userId: string;
  kind: "text" | "image" | "video";
  text: string;
  mediaUri?: string;
  createdAt: string;
  expiresAt: string;
  viewerCount: number;
  viewed: boolean;
};

export type StatusViewer = {
  userId: string;
  name: string;
  avatar?: string;
  viewedAt: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCatalogTile(value: unknown): value is AppCatalogTile {
  if (!isRecord(value)) return false;
  return (
    typeof value.key === "string" &&
    typeof value.icon === "string" &&
    typeof value.title === "string" &&
    typeof value.subtitle === "string" &&
    typeof value.pro === "boolean" &&
    (value.color === undefined || typeof value.color === "string")
  );
}

function isCatalogGroup(value: unknown): value is AppCatalogGroup {
  return (
    isRecord(value) &&
    typeof value.key === "string" &&
    typeof value.title === "string" &&
    typeof value.icon === "string" &&
    typeof value.color === "string" &&
    Array.isArray(value.tiles) &&
    value.tiles.every(isCatalogTile)
  );
}

export async function getAppCatalog(): Promise<AppCatalogGroup[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60_000);
  try {
    const response = await fetch(`${ENV.SOCKET_URL}/app-catalog`, {
      signal: controller.signal,
    });
    const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
    if (!contentType.includes("application/json")) {
      throw new Error(
        `App catalog service returned a non-JSON response (HTTP ${response.status}).`,
      );
    }
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new Error(
        `App catalog service returned invalid JSON (HTTP ${response.status}).`,
      );
    }
    if (!response.ok) {
      const message =
        isRecord(body) && typeof body.error === "string"
          ? body.error
          : `App catalog request failed (${response.status}).`;
      throw new Error(message);
    }
    if (!isRecord(body) || !Array.isArray(body.groups)) {
      throw new Error("The server returned an invalid app catalog.");
    }
    const groups: AppCatalogGroup[] = [];
    for (const group of body.groups) {
      if (!isCatalogGroup(group)) {
        throw new Error("The server returned an invalid app catalog group.");
      }
      groups.push(group);
    }
    return groups;
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error("Loading the app catalog timed out.");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export function createChatSocket(token?: string): Socket {
  return io(ENV.SOCKET_URL, {
    autoConnect: false,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    timeout: 60_000,
    transports: ["websocket", "polling"],
    ...(token ? { auth: { token } } : {}),
  });
}

export function joinUser(socket: Socket): Promise<JoinResult> {
  return new Promise((resolve) => {
    if (!socket.connected) {
      resolve({ ok: false, error: "Server is not connected." });
      return;
    }
    socket.emit("join", {}, (result: JoinResult) => resolve(result));
  });
}

// UPDATED: accepts text OR media payloads.
export function sendPrivateMessage(
  socket: Socket,
  to: string,
  payload: SendPayload,
  clientId?: string,
): Promise<ActionResult> {
  return new Promise((resolve) => {
    if (!socket.connected) {
      resolve({ ok: false, error: "You are disconnected from the server." });
      return;
    }
    let settled = false;
    let timeout: ReturnType<typeof setTimeout>;
    const finish = (result: ActionResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      resolve(result);
    };
    timeout = setTimeout(
      () =>
        finish({
          ok: false,
          error: "The server did not confirm the message. Check your connection and try again.",
        }),
      payload.kind === "text" ? 30_000 : 60_000,
    );
    socket.emit(
      "private-message",
      { to, ...(clientId ? { id: clientId } : {}), ...payload },
      (result: ActionResult) => finish(result),
    );
  });
}

export function sendDelivered(socket: Socket, id: string, senderId: string) {
  socket.emit("message:delivered", { id, senderId });
}

export function sendSeen(socket: Socket, id: string, senderId: string) {
  socket.emit("message:seen", { id, senderId });
}

export function getHistory(
  socket: Socket,
  withUserId: string,
): Promise<{ ok: boolean; messages?: StoredMessage[]; error?: string }> {
  return new Promise((resolve) => {
    if (!socket.connected) {
      resolve({ ok: false, error: "Not connected." });
      return;
    }
    socket.emit("history:get", { withUserId }, (res: any) => resolve(res));
  });
}

type ServerResult<T extends object> =
  | ({ ok: true } & T)
  | { ok: false; error: string };

function emitRequest<T extends object>(
  socket: Socket,
  event: string,
  payload: object,
): Promise<ServerResult<T>> {
  return new Promise((resolve) => {
    if (!socket.connected) {
      resolve({ ok: false, error: "Not connected." });
      return;
    }
    let settled = false;
    const finish = (result: ServerResult<T>) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      resolve(result);
    };
    const timeout = setTimeout(
      () =>
        finish({
          ok: false,
          error: "The server is taking too long to respond. Please try again.",
        }),
      30_000,
    );
    socket.emit(event, payload, (result: ServerResult<T>) => finish(result));
  });
}

export function getAssistantChats(
  socket: Socket,
): Promise<ServerResult<{ chats?: AssistantChat[] }>> {
  return emitRequest(socket, "assistant:chats:list", {});
}

export function createAssistantChat(
  socket: Socket,
): Promise<ServerResult<{ chat?: AssistantChat }>> {
  return emitRequest(socket, "assistant:chat:create", {});
}

export function deleteAssistantChat(
  socket: Socket,
  chatId: string,
): Promise<ActionResult> {
  return emitRequest(socket, "assistant:chat:delete", { chatId });
}

export function getAssistantMessages(
  socket: Socket,
  chatId: string,
): Promise<ServerResult<{ messages?: AssistantMessage[] }>> {
  return emitRequest(socket, "assistant:messages:get", { chatId });
}

export function sendAssistantQuestion(
  socket: Socket,
  chatId: string | undefined,
  text: string,
): Promise<
  ServerResult<{
    userMessage?: AssistantMessage;
    assistantMessage?: AssistantMessage;
    chat?: AssistantChat;
  }>
> {
  return emitRequest(
    socket,
    "assistant:message:send",
    {
      ...(chatId ? { chatId } : {}),
      text,
      timezoneOffsetMinutes: new Date().getTimezoneOffset(),
    },
  );
}

export function getAIProChats(
  socket: Socket,
): Promise<ServerResult<{ chats?: AIProChat[] }>> {
  return emitRequest(socket, "ai-pro:chats:list", {});
}

export function createAIProChat(
  socket: Socket,
): Promise<ServerResult<{ chat?: AIProChat }>> {
  return emitRequest(socket, "ai-pro:chat:create", {});
}

export function getAIProMessages(
  socket: Socket,
  chatId: string,
): Promise<ServerResult<{ messages?: AIProMessage[] }>> {
  return emitRequest(socket, "ai-pro:messages:get", { chatId });
}

export function saveAIProMessage(
  socket: Socket,
  chatId: string,
  role: AIProMessage["role"],
  text: string,
): Promise<
  ServerResult<{ message?: AIProMessage; chat?: AIProChat }>
> {
  return emitRequest(socket, "ai-pro:message:save", { chatId, role, text });
}

export function recordScreenActivity(
  socket: Socket,
  screen: string,
  eventId: string,
): Promise<ActionResult> {
  return emitRequest(socket, "activity:screen", { screen, eventId });
}

export function recordGameCompletion(
  socket: Socket,
  completion: GameCompletion,
): Promise<ActionResult> {
  return emitRequest(socket, "game:record", completion);
}

export type GameLeaderboardEntry = {
  userId: string;
  name: string;
  avatar?: string;
  score: number;
  wins: number;
};

export function getGameLeaderboard(
  socket: Socket,
  gameKey: string,
): Promise<
  | { ok: true; entries: GameLeaderboardEntry[] }
  | { ok: false; error: string }
> {
  return new Promise((resolve) => {
    if (!socket.connected) {
      resolve({ ok: false, error: "You are disconnected from the server." });
      return;
    }
    socket.emit(
      "game:leaderboard",
      { gameKey },
      (result:
        | { ok: true; entries: GameLeaderboardEntry[] }
        | { ok: false; error: string }) => resolve(result),
    );
  });
}

export function getCallHistory(
  socket: Socket,
): Promise<ServerResult<{ calls: CallHistoryEntry[] }>> {
  return emitRequest(socket, "calls:history", {});
}

export function getCallIceServers(
  socket: Socket,
): Promise<ServerResult<{
  iceServers: CallIceServer[];
  turnConfigured: boolean;
}>> {
  return emitRequest(socket, "call:get-ice-servers", {});
}

export function getUserStatuses(
  socket: Socket,
): Promise<ServerResult<{ statuses: UserStatus[] }>> {
  return emitRequest(socket, "statuses:list", {});
}

export function getStatusMedia(
  socket: Socket,
  statusId: string,
): Promise<
  | { ok: true; kind: "image" | "video"; mediaUri: string }
  | { ok: false; error: string }
> {
  return emitRequest(socket, "status:media", { statusId });
}

export function createUserStatus(
  socket: Socket,
  payload: { kind: UserStatus["kind"]; text: string; mediaUri?: string },
): Promise<ActionResult> {
  return emitRequest(socket, "status:create", payload);
}

export function recordStatusView(
  socket: Socket,
  statusId: string,
): Promise<ActionResult> {
  return emitRequest(socket, "status:view", { statusId });
}

export function getStatusViewers(
  socket: Socket,
  statusId: string,
): Promise<ServerResult<{ viewers: StatusViewer[] }>> {
  return emitRequest(socket, "status:viewers", { statusId });
}

export function deleteUserStatus(
  socket: Socket,
  statusId: string,
): Promise<ActionResult> {
  return emitRequest(socket, "status:delete", { statusId });
}

export function subscribeToStatusChanges(
  socket: Socket,
  handler: () => void,
): () => void {
  socket.on("statuses:updated", handler);
  return () => socket.off("statuses:updated", handler);
}

export function getUserPreferences(
  socket: Socket,
): Promise<ServerResult<{ preferences?: UserPreferences | null }>> {
  return emitRequest(socket, "preferences:get", {});
}

export function saveUserPreferences(
  socket: Socket,
  preferences: UserPreferences,
): Promise<ActionResult> {
  return emitRequest(socket, "preferences:update", { preferences });
}

export function requestLastSeen(socket: Socket, userId: string) {
  socket.emit("last-seen:get", { userId });
}

export function sendLastSeen(socket: Socket, userId: string, at: string) {
  socket.emit("last-seen", { userId, at });
}

export function registerPushTokenOnServer(
  socket: Socket,
  userId: string,
  token: string,
): Promise<ActionResult> {
  return emitRequest<{ registered: true }>(socket, "register-push-token", {
    userId,
    token,
  });
}

export function unregisterPushTokenOnServer(
  socket: Socket,
  userId: string,
  token: string,
): Promise<ActionResult> {
  return emitRequest<{ unregistered: true }>(socket, "unregister-push-token", {
    userId,
    token,
  });
}

export function updateAvatarOnServer(
  socket: Socket,
  userId: string,
  avatar: string,
): Promise<ActionResult> {
  return emitRequest(socket, "update-avatar", { userId, avatar });
}

export function subscribeToUsers(
  socket: Socket,
  handler: (users: User[]) => void,
): () => void {
  const listener = (users: User[]) => {
    if (Array.isArray(users)) handler(users);
  };
  socket.on("users-list", listener);
  return () => socket.off("users-list", listener);
}

export function listAdminUsers(
  socket: Socket,
): Promise<ServerResult<{ users: AdminManagedUser[] }>> {
  return emitRequest(socket, "admin:users:subscribe", {});
}

export function subscribeToAdminUsers(
  socket: Socket,
  handler: (users: AdminManagedUser[]) => void,
  onError: (message: string) => void,
): () => void {
  const listener = (users: AdminManagedUser[]) => {
    if (Array.isArray(users)) handler(users);
  };
  const requestUsers = () => {
    socket.emit(
      "admin:users:subscribe",
      {},
      (result: ServerResult<{ users: AdminManagedUser[] }>) => {
        if (result.ok) handler(result.users);
        else onError(result.error);
      },
    );
  };
  const onDisconnect = () => onError("Chat connection is unavailable.");
  socket.on("admin:users:update", listener);
  socket.on("connect", requestUsers);
  socket.on("disconnect", onDisconnect);
  if (socket.connected) requestUsers();
  return () => {
    socket.off("admin:users:update", listener);
    socket.off("connect", requestUsers);
    socket.off("disconnect", onDisconnect);
    if (socket.connected) socket.emit("admin:users:unsubscribe");
  };
}

export function logoutAdminUser(
  socket: Socket,
  userId: string,
): Promise<ActionResult> {
  return emitRequest(socket, "admin:user:logout", { userId });
}

export function setAdminUserDisabled(
  socket: Socket,
  userId: string,
  disabled: boolean,
): Promise<ActionResult> {
  return emitRequest(socket, "admin:user:set-disabled", { userId, disabled });
}

export function setAdminUserPro(
  socket: Socket,
  userId: string,
  isPro: boolean,
): Promise<ActionResult> {
  return emitRequest(socket, "admin:user:set-pro", { userId, isPro });
}

export function setAdminUserFeatureAccess(
  socket: Socket,
  userId: string,
  featureKey: string,
  enabled: boolean,
): Promise<ActionResult> {
  return emitRequest(socket, "admin:user:set-feature-access", {
    userId,
    featureKey,
    enabled,
  });
}

export function subscribeToMessages(
  socket: Socket,
  handler: (message: Message) => void,
): () => void {
  const listener = (message: Message) => {
    if (
      message &&
      typeof message.id === "string" &&
      typeof message.senderId === "string" &&
      typeof message.recipientId === "string" &&
      (typeof message.text === "string" || typeof message.mediaUri === "string")
    ) {
      handler(message);
    }
  };
  socket.on("private-message", listener);
  return () => socket.off("private-message", listener);
}

export function subscribeToMessageStatus(
  socket: Socket,
  handler: (payload: { id: string; status: "delivered" | "seen" }) => void,
): () => void {
  const listener = (payload: any) => {
    if (
      payload &&
      typeof payload.id === "string" &&
      (payload.status === "delivered" || payload.status === "seen")
    ) {
      handler(payload);
    }
  };
  socket.on("message-status", listener);
  return () => socket.off("message-status", listener);
}

export function subscribeToLastSeen(
  socket: Socket,
  handler: (payload: { userId: string; at: string | null }) => void,
): () => void {
  const listener = (payload: any) => {
    if (payload && typeof payload.userId === "string") {
      handler(payload);
    }
  };
  socket.on("user-last-seen", listener);
  return () => socket.off("user-last-seen", listener);
}