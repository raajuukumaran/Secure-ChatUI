export type AssistantChat = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
};

export type AssistantMessage = {
  id: string;
  chatId: string;
  role: "user" | "assistant";
  text: string;
  time: string;
};

export type AIProChat = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
};

export type AIProMessage = {
  id: string;
  chatId: string;
  role: "user" | "assistant";
  text: string;
  time: string;
};

export type GameCompletion = {
  eventId: string;
  gameKey:
    | "snake"
    | "tictactoe"
    | "2048"
    | "memory"
    | "chess"
    | "carrom"
    | "car-race"
    | "rummy";
  score?: number;
  result: "won" | "lost" | "draw" | "over" | "completed";
  details?: Record<string, string | number>;
};

export type GameCompletionDraft = Omit<GameCompletion, "eventId">;

export type PendingActivity =
  | { id: string; kind: "screen"; screen: string }
  | { id: string; kind: "game"; completion: GameCompletion };

export type AssistantCache = {
  chats: AssistantChat[];
  messagesByChat: Record<string, AssistantMessage[]>;
};
