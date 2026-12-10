
import { Platform } from "react-native";

const defaultSocketUrl = Platform.select({
  // Android emulator
  android: "https://secure-chat-backend-2-vidj.onrender.com",

  // iOS simulator
  ios: "https://secure-chat-backend-2-vidj.onrender.com",

  default: "https://secure-chat-backend-2-vidj.onrender.com",
});

export const ENV = {
  SOCKET_URL:
    defaultSocketUrl ||
    "https://secure-chat-backend-2-vidj.onrender.com",

  APP_NAME: "SecureChat",
  MAX_NAME_LENGTH: 30,
  MAX_MESSAGE_LENGTH: 4000,
};
