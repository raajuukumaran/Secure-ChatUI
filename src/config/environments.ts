
const defaultSocketUrl = "https://secure-chat-backend-2-vidj.onrender.com";

export const ENV = {
  SOCKET_URL: process.env.EXPO_PUBLIC_SOCKET_URL?.trim() || defaultSocketUrl,

  APP_NAME: "SecureChat",
  MAX_NAME_LENGTH: 30,
  MAX_MESSAGE_LENGTH: 4000,
};
