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
  AssistantChat,
  AssistantMessage,
  GameCompletion,
} from "../types/history";
import type { UserPreferences } from "../types/preferences";

export function createChatSocket(token?: string): Socket {
  return io(ENV.SOCKET_URL, {
    autoConnect: false,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    timeout: 10000,
    transports: ["websocket", "polling"],
    ...(token ? { auth: { token } } : {}),
  });
}

// Send avatar + phone on join so the server keeps them across reconnects.
export function joinUser(
  socket: Socket,
  name: string,
  userId?: string,
  avatar?: string | null,
  phone?: string | null,
): Promise<JoinResult> {
  return new Promise((resolve) => {
    if (!socket.connected) {
      resolve({ ok: false, error: "Server is not connected." });
      return;
    }
    const payload: {
      name: string;
      userId?: string;
      avatar?: string;
      phone?: string;
    } = { name };
    if (userId) payload.userId = userId;
    if (avatar) payload.avatar = avatar;
    if (phone) payload.phone = phone;
    socket.emit("join", payload, (result: JoinResult) => resolve(result));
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
    socket.emit(
      "private-message",
      { to, ...(clientId ? { id: clientId } : {}), ...payload },
      (result: ActionResult) => resolve(result),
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
      15_000,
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
    chatId ? { chatId, text } : { text },
  );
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
) {
  socket.emit("register-push-token", { userId, token });
}

export function unregisterPushTokenOnServer(socket: Socket, userId: string) {
  socket.emit("unregister-push-token", { userId });
}

export function updateAvatarOnServer(
  socket: Socket,
  userId: string,
  avatar: string,
) {
  socket.emit("update-avatar", { userId, avatar });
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