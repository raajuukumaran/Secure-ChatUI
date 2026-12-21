export type AIProTurn = {
  role: "user" | "assistant";
  text: string;
};

export const AI_MODEL_NAME = "gemini-3.1-flash-lite";
export const AI_SYSTEM_INSTRUCTION =
  "You are AI Pro, a helpful assistant inside SecureChat. Answer clearly and " +
  "concisely. You only know what the user shares in this AI conversation; " +
  "you cannot access their SecureChat messages, contacts, calls, or account.";

export function getAIProHistory(messages: AIProTurn[]): AIProTurn[] {
  const history = messages.slice(-12);
  if (history[0]?.role === "assistant") history.shift();
  if (history[history.length - 1]?.role === "user") history.pop();
  return history;
}
