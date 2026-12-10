import * as Notifications from "expo-notifications";
import * as Device from "expo-device";
import Constants from "expo-constants";
import { AppState, Platform } from "react-native";

if (Platform.OS !== "web") {
  Notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      const isForegroundMessage =
        AppState.currentState === "active" &&
        notification.request.content.data?.type === "message";
      return {
        shouldShowAlert: !isForegroundMessage,
        shouldPlaySound: !isForegroundMessage,
        shouldSetBadge: !isForegroundMessage,
        shouldShowBanner: !isForegroundMessage,
        shouldShowList: !isForegroundMessage,
      };
    },
  });
}

export async function initializeNotifications(): Promise<void> {
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("messages", {
      name: "Messages",
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      sound: "default",
    });
    await Notifications.setNotificationChannelAsync("calls", {
      name: "Incoming calls",
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 400, 200, 400],
      sound: "default",
    });
  }

  const permissions = await Notifications.getPermissionsAsync();
  if (!permissions.granted) {
    await Notifications.requestPermissionsAsync();
  }
}

export async function showMessageNotification(
  senderName: string,
  message: string,
  senderId: string
): Promise<void> {
  await Notifications.scheduleNotificationAsync({
    content: {
      title: senderName,
      body: message,
      sound: "default",
      data: { type: "message", senderId },
    },
    trigger: null,
  });
}

export async function showIncomingCallNotification(
  callerName: string,
  callId: string,
  mode: "audio" | "video"
): Promise<void> {
  await Notifications.scheduleNotificationAsync({
    content: {
      title: mode === "video" ? "Incoming video call" : "Incoming audio call",
      body: `${callerName} is calling you`,
      sound: "default",
      sticky: true,
      data: { type: "call", callId, mode },
    },
    trigger: null,
  });
}

export async function registerPushToken(): Promise<string | null> {
  if (!Device.isDevice) {
    console.warn("Push token registration requires a physical device.");
    return null;
  }

  const permission = await Notifications.getPermissionsAsync();
  if (!permission.granted) {
    const requested = await Notifications.requestPermissionsAsync();
    if (!requested.granted) return null;
  }

  const projectId =
    Constants.easConfig?.projectId ??
    Constants.expoConfig?.extra?.eas?.projectId;

  if (!projectId) {
    console.warn(
      "Expo project ID is missing. Configure EAS before registering push tokens."
    );
    return null;
  }

  const token = await Notifications.getExpoPushTokenAsync({ projectId });
  return token.data;
}

export async function getMessageNotificationSenderId(): Promise<string | null> {
  const response = await Notifications.getLastNotificationResponseAsync();
  const data = response?.notification.request.content.data;
  return data?.type === "message" && typeof data.senderId === "string"
    ? data.senderId
    : null;
}

export function addMessageNotificationResponseListener(
  listener: (senderId: string) => void,
): { remove: () => void } {
  return Notifications.addNotificationResponseReceivedListener((response) => {
    const data = response.notification.request.content.data;
    if (data?.type === "message" && typeof data.senderId === "string") {
      listener(data.senderId);
    }
  });
}