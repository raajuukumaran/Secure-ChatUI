import { Platform } from "react-native";
import {
  getAI,
  getGenerativeModel,
  GoogleAIBackend,
} from "@react-native-firebase/ai";
import { getApp } from "@react-native-firebase/app";
import {
  getToken,
  initializeAppCheck,
  ReactNativeFirebaseAppCheckProvider,
} from "@react-native-firebase/app-check";
import {
  AI_MODEL_NAME,
  AI_SYSTEM_INSTRUCTION,
  getAIProHistory,
  type AIProTurn,
} from "./firebaseAI.shared";

export type { AIProTurn } from "./firebaseAI.shared";

let appCheckInstance: ReturnType<typeof initializeAppCheck> | null = null;

async function ensureAppCheck(): Promise<
  ReturnType<typeof initializeAppCheck>
> {
  if (!appCheckInstance) {
    const provider = new ReactNativeFirebaseAppCheckProvider();
    provider.configure({
      android: {
        provider: __DEV__ ? "debug" : "playIntegrity",
      },
    });
    appCheckInstance = initializeAppCheck(getApp(), {
      provider,
      isTokenAutoRefreshEnabled: true,
    });
  }
  await getToken(appCheckInstance);
  return appCheckInstance;
}

export async function generateAIProReply(
  prompt: string,
  previousMessages: AIProTurn[],
): Promise<string> {
  if (Platform.OS !== "android") {
    throw new Error("AI Pro is currently available on Android and web.");
  }

  const appCheck = await ensureAppCheck();
  const model = getGenerativeModel(
    getAI(getApp(), {
      backend: new GoogleAIBackend(),
      appCheck,
    }),
    {
      model: AI_MODEL_NAME,
      systemInstruction: AI_SYSTEM_INSTRUCTION,
      generationConfig: { maxOutputTokens: 512 },
    },
  );
  const chat = model.startChat({
    history: getAIProHistory(previousMessages).map((message) => ({
      role: message.role === "assistant" ? "model" : "user",
      parts: [{ type: "text", text: message.text }],
    })),
  });
  const result = await chat.sendMessage(prompt);
  const response = result.response.text().trim();
  if (!response) throw new Error("Gemini returned an empty response.");
  return response;
}
