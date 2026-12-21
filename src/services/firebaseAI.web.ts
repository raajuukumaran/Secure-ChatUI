import {
  getAI,
  getGenerativeModel,
  GoogleAIBackend,
} from "firebase/ai";
import {
  getApp,
  getApps,
  initializeApp,
  type FirebaseApp,
} from "firebase/app";
import {
  getToken,
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
} from "firebase/app-check";
import {
  AI_MODEL_NAME,
  AI_SYSTEM_INSTRUCTION,
  getAIProHistory,
  type AIProTurn,
} from "./firebaseAI.shared";

export type { AIProTurn } from "./firebaseAI.shared";

let appCheckInstance: ReturnType<typeof initializeAppCheck> | null = null;

function getFirebaseConfig() {
  const apiKey = process.env.EXPO_PUBLIC_FIREBASE_WEB_API_KEY;
  const authDomain = process.env.EXPO_PUBLIC_FIREBASE_WEB_AUTH_DOMAIN;
  const projectId = process.env.EXPO_PUBLIC_FIREBASE_WEB_PROJECT_ID;
  const storageBucket = process.env.EXPO_PUBLIC_FIREBASE_WEB_STORAGE_BUCKET;
  const messagingSenderId =
    process.env.EXPO_PUBLIC_FIREBASE_WEB_MESSAGING_SENDER_ID;
  const appId = process.env.EXPO_PUBLIC_FIREBASE_WEB_APP_ID;

  if (
    !apiKey ||
    !authDomain ||
    !projectId ||
    !storageBucket ||
    !messagingSenderId ||
    !appId
  ) {
    throw new Error(
      "AI Pro web setup is incomplete. Add your Firebase Web app configuration to the EXPO_PUBLIC_FIREBASE_WEB_* environment variables.",
    );
  }

  return {
    apiKey,
    authDomain,
    projectId,
    storageBucket,
    messagingSenderId,
    appId,
  };
}

function getFirebaseApp(): FirebaseApp {
  return getApps().length > 0 ? getApp() : initializeApp(getFirebaseConfig());
}

async function ensureAppCheck(app: FirebaseApp): Promise<void> {
  if (!appCheckInstance) {
    const siteKey = process.env.EXPO_PUBLIC_FIREBASE_WEB_RECAPTCHA_SITE_KEY;
    if (!siteKey) {
      throw new Error(
        "AI Pro web setup is incomplete. Set EXPO_PUBLIC_FIREBASE_WEB_RECAPTCHA_SITE_KEY to your reCAPTCHA Enterprise site key.",
      );
    }

    if (__DEV__) {
      const debugGlobal = globalThis as typeof globalThis & {
        FIREBASE_APPCHECK_DEBUG_TOKEN?: boolean;
      };
      debugGlobal.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
    }

    appCheckInstance = initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(siteKey),
      isTokenAutoRefreshEnabled: true,
    });
  }
  await getToken(appCheckInstance);
}

export async function generateAIProReply(
  prompt: string,
  previousMessages: AIProTurn[],
): Promise<string> {
  const app = getFirebaseApp();
  await ensureAppCheck(app);
  const model = getGenerativeModel(
    getAI(app, { backend: new GoogleAIBackend() }),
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
