export type MessageKind = "text" | "image" | "video" | "audio";

export type User = {
  id: string;
  name: string;
  phone?: string | null;        // <-- NEW
  online?: boolean;
  lastSeenAt?: string;
  avatar?: string | null;
  isAdmin?: boolean;
  isPro?: boolean;
  featureAccess?: Record<string, boolean>;
};

export type Message = {
  id: string;
  senderId: string;
  senderName?: string;
  recipientId: string;
  text: string;
  time: string;
  status?: "sent" | "delivered" | "read" | "seen";
  kind?: MessageKind;
  mediaUri?: string;
  duration?: number;
};

export type StoredMessage = {
  id: string;
  senderId: string;
  senderName: string;
  recipientId: string;
  text: string;
  time: string;
  status: "sent" | "delivered" | "seen";
  kind?: MessageKind;
  mediaUri?: string;
  duration?: number;
};

export type JoinResult =
  | { ok: true; user: User; users?: User[]; directoryError?: string }
  | { ok: false; error: string };

export type ActionResult =
  | { ok: true }
  | { ok: false; error: string };

export type SendPayload =
  | { kind: "text"; text: string }
  | { kind: "image"; mediaUri: string; text?: string }
  | { kind: "video"; mediaUri: string; duration?: number; text?: string }
  | { kind: "audio"; mediaUri: string; duration: number };