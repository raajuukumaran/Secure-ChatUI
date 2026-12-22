import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  StatusBar,
  StyleSheet,
  TouchableOpacity,
  View,
  useColorScheme,
} from "react-native";
import {
  ScaledText as Text,
  ScaledTextInput as TextInput,
} from "./ScaledText";

import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import type { Socket } from "socket.io-client";

import {
  useAudioRecorder,
  useAudioRecorderState,
  useAudioPlayer,
  useAudioPlayerStatus,
  RecordingPresets,
  AudioModule,
  setAudioModeAsync,
} from "expo-audio";
import * as ImagePicker from "expo-image-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as MediaLibrary from "expo-media-library";

import type { CallManagerHandle } from "./CallManager";
import type { Message, User } from "../types/chat";
import { sendPrivateMessage } from "../services/service";
import {
  MAX_MEDIA_DATA_URI_LENGTH,
  readUriAsBase64,
} from "../services/media";
import { appendMessage, enqueueOutbound } from "../services/storage";
import {
  getChatColors,
  getChatWallpaperColor,
  useTheme,
} from "../context/ThemeContext";
import Markdown from "react-native-markdown-display";

type Props = {
  socket: Socket;
  callManagerRef: React.RefObject<CallManagerHandle | null>;
  currentUser: User;
  selectedUser: User;
  messages: Message[];
  connected: boolean;
  otherUserOnline: boolean;
  otherUserLastSeenAt: string | null;
  onBack: () => void;
  onRemoveInvalidUser: (userId: string) => void;
  onLocalMessage: (message: Message) => void;
  /** Auto-start a call when the screen mounts (from the profile sheet). */
  autoCall?: "audio" | "video" | null;
  /** Called after the auto-call has been triggered, so App can clear it. */
  onAutoCallConsumed?: () => void;
};

type TypingPayload = {
  from: string;
  to: string;
  typing: boolean;
};

function createLocalMessageId(): string {
  return `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

const themes = {
  light: {
    background: "#FFFFFF",
    chatBackground: "#F5F8F6",
    text: "#25392D",
    headerText: "#20392C",
    secondaryText: "#758279",
    mutedText: "#87928A",
    accent: "#168553",
    avatarBackground: "#DDF5E5",
    avatarText: "#284B38",
    online: "#1B9960",
    offline: "#D89B30",
    border: "#E5EBE7",
    inputBackground: "#F1F5F2",
    myBubble: "#DDF5E5",
    theirBubble: "#FFFFFF",
    error: "#C43D3D",
    sendIcon: "#FFFFFF",
    tickGrey: "#8696A0",
    tickBlue: "#53BDEB",
    audioTrack: "#168553",
    audioTrackBg: "#C8D6CD",
    mediaBg: "#DFE7E2",
  },
  dark: {
    background: "#101713",
    chatBackground: "#141E18",
    text: "#E8F2EB",
    headerText: "#E8F2EB",
    secondaryText: "#A4B3A8",
    mutedText: "#87968B",
    accent: "#63D995",
    avatarBackground: "#284936",
    avatarText: "#C9F5D7",
    online: "#4DDA88",
    offline: "#F0BB57",
    border: "#29372E",
    inputBackground: "#1C2720",
    myBubble: "#234B33",
    theirBubble: "#202B24",
    error: "#FF8989",
    sendIcon: "#101713",
    tickGrey: "#8696A0",
    tickBlue: "#53BDEB",
    audioTrack: "#63D995",
    audioTrackBg: "#2A3B30",
    mediaBg: "#1E2A22",
  },
};

type ThemeColors = (typeof themes)["light"];

function formatRelative(iso: string, now = Date.now()): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const diff = Math.max(0, now - t);
  const s = Math.floor(diff / 1000);
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  return `${d} d ago`;
}

function isValidAvatarUri(uri: string | null | undefined): uri is string {
  if (!uri) return false;
  if (uri === "null" || uri === "undefined") return false;
  if (uri.trim().length === 0) return false;
  if (uri.startsWith("data:image")) return true;
  if (uri.startsWith("file://")) return true;
  if (uri.startsWith("http://")) return true;
  if (uri.startsWith("https://")) return true;
  if (uri.startsWith("content://")) return true;
  if (uri.startsWith("ph://")) return true;
  return false;
}

function formatDurationSeconds(total: number): string {
  const s = Math.max(0, Math.round(total));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, "0")}`;
}

function getAudioFileExtension(uri?: string): string {
  const mimeType = uri?.match(/^data:([^;,]+)/i)?.[1]?.toLowerCase();
  if (mimeType === "audio/webm") return "webm";
  if (mimeType === "audio/ogg" || mimeType === "audio/opus") return "ogg";
  if (mimeType === "audio/wav" || mimeType === "audio/x-wav") return "wav";
  if (mimeType === "audio/mpeg" || mimeType === "audio/mp3") return "mp3";
  return "m4a";
}

// ───────────────────────── Voice bubble (expo-audio) ─────────────────────────
function AudioBubble({
  uri,
  duration,
  theme,
}: {
  uri: string;
  duration?: number;
  theme: ThemeColors;
}) {
  const player = useAudioPlayer(uri, { updateInterval: 250 });
  const status = useAudioPlayerStatus(player);

  const totalSeconds =
    status.duration > 0 ? status.duration : Math.max(0, duration ?? 0);
  const positionSeconds = Math.max(0, status.currentTime);
  const progress =
    totalSeconds > 0 ? Math.min(1, positionSeconds / totalSeconds) : 0;

  const toggle = useCallback(() => {
    if (status.playing) {
      player.pause();
    } else {
      if (
        status.didJustFinish ||
        (status.duration > 0 && status.currentTime >= status.duration)
      ) {
        player.seekTo(0);
      }
      player.play();
    }
  }, [
    status.playing,
    status.didJustFinish,
    status.duration,
    status.currentTime,
    player,
  ]);

  const shownSeconds = Math.floor(positionSeconds);

  return (
    <View style={{ width: 200, paddingVertical: 4 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <TouchableOpacity
          onPress={toggle}
          accessibilityRole="button"
          accessibilityLabel={status.playing ? "Pause voice message" : "Play voice message"}
          style={{
            width: 36,
            height: 36,
            borderRadius: 18,
            backgroundColor: theme.audioTrackBg,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Ionicons
            name={status.playing ? "pause" : "play"}
            size={18}
            color={theme.audioTrack}
          />
        </TouchableOpacity>

        <View style={{ flex: 1 }}>
          <View
            style={{
              height: 4,
              borderRadius: 2,
              backgroundColor: theme.audioTrackBg,
              overflow: "hidden",
            }}
          >
            <View
              style={{
                height: 4,
                width: `${progress * 100}%`,
                backgroundColor: theme.audioTrack,
              }}
            />
          </View>
          <View
            style={{
              flexDirection: "row",
              justifyContent: "space-between",
              marginTop: 4,
            }}
          >
            <Text style={{ color: theme.mutedText, fontSize: 10 }}>
              {formatDurationSeconds(
                status.playing || positionSeconds > 0
                  ? shownSeconds
                  : Math.floor(totalSeconds),
              )}
            </Text>
            <Text style={{ color: theme.mutedText, fontSize: 10 }}>
              {formatDurationSeconds(Math.floor(totalSeconds))}
            </Text>
          </View>
        </View>
      </View>
      {status.error ? (
        <Text style={{ color: theme.error, fontSize: 10, marginTop: 4 }}>
          Voice message could not be played.
        </Text>
      ) : null}
    </View>
  );
}

// ───────────────────────── ChatScreen ─────────────────────────
export default function ChatScreen({
  socket,
  callManagerRef,
  currentUser,
  selectedUser,
  messages,
  connected,
  otherUserOnline,
  otherUserLastSeenAt,
  onBack,
  onRemoveInvalidUser,
  onLocalMessage,
  autoCall,
  onAutoCallConsumed,
}: Props) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [isTyping, setIsTyping] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [, setTick] = useState(0);

  // Voice recording — expo-audio hooks
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder, 200);

  const [isRecording, setIsRecording] = useState(false);
  const [recordingStartedAt, setRecordingStartedAt] = useState<number | null>(
    null,
  );
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [preparingRecording, setPreparingRecording] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);

  const systemColorScheme = useColorScheme();
  const { appTheme, chatTheme, wallpaper, customWallpaperUri } = useTheme();

  const isDark =
    appTheme === "system"
      ? systemColorScheme === "dark"
      : appTheme === "dark";

  const theme: ThemeColors = isDark ? themes.dark : themes.light;

  const dynamicMyBubbleColor = getChatColors(chatTheme, isDark);
  const dynamicChatBackgroundColor = getChatWallpaperColor(wallpaper, isDark);

  const styles = useMemo(() => {
    const base = createStyles(theme);
    return {
      ...base,
      messageArea: {
        ...base.messageArea,
        backgroundColor: customWallpaperUri
          ? "transparent"
          : dynamicChatBackgroundColor,
      },
      messageList: {
        ...base.messageList,
        backgroundColor: customWallpaperUri
          ? "transparent"
          : dynamicChatBackgroundColor,
      },
      myBubble: {
        ...base.myBubble,
        backgroundColor: dynamicMyBubbleColor,
      },
    };
  }, [
    theme,
    customWallpaperUri,
    dynamicChatBackgroundColor,
    dynamicMyBubbleColor,
  ]);

  // ── autoCall: fire the call once on mount ──
  useEffect(() => {
    if (!autoCall) return;
    const t = setTimeout(() => {
      try {
        if (autoCall === "video") {
          callManagerRef.current?.startVideoCall();
        } else {
          callManagerRef.current?.startAudioCall();
        }
      } catch (e) {
        console.warn("autoCall failed:", e);
      } finally {
        onAutoCallConsumed?.();
      }
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setAvatarFailed(false);
  }, [selectedUser.id, selectedUser.avatar]);

  const headerAvatarUri = useMemo<string | null>(() => {
    if (isValidAvatarUri(selectedUser.avatar)) return selectedUser.avatar;
    return null;
  }, [selectedUser.avatar]);

  const showHeaderAvatar = headerAvatarUri !== null && !avatarFailed;

  const listRef = useRef<FlatList<Message>>(null);

  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isTypingSentRef = useRef(false);
  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordingActionRef = useRef(false);

  const emitTyping = useCallback(
    (typing: boolean) => {
      if (!socket.connected) return;
      socket.emit("typing", { to: selectedUser.id, typing } as TypingPayload);
    },
    [socket, selectedUser.id],
  );

  const handleDraftChange = useCallback(
    (value: string) => {
      setDraft(value);
      if (error) setError("");

      if (value.trim().length > 0 && !isTypingSentRef.current) {
        emitTyping(true);
        isTypingSentRef.current = true;
      }
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = setTimeout(() => {
        if (isTypingSentRef.current) {
          emitTyping(false);
          isTypingSentRef.current = false;
        }
      }, 1500);
    },
    [emitTyping, error],
  );

  useEffect(() => {
    const onTyping = (payload: TypingPayload) => {
      if (!payload) return;
      if (payload.from !== selectedUser.id) return;
      if (payload.to !== currentUser.id) return;
      setIsTyping(payload.typing);
    };
    socket.on("typing", onTyping);
    return () => {
      socket.off("typing", onTyping);
    };
  }, [socket, selectedUser.id, currentUser.id]);

  useEffect(() => {
    setIsTyping(false);
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = null;
    }
    if (isTypingSentRef.current) {
      socket.emit("typing", { to: selectedUser.id, typing: false });
      isTypingSentRef.current = false;
    }
  }, [selectedUser.id, socket]);

  useEffect(() => {
    const timer = setInterval(() => setTick((n) => n + 1), 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    return () => {
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
      try {
        if (recorder.isRecording) {
          void recorder
            .stop()
            .then(() =>
              setAudioModeAsync({
                allowsRecording: false,
                playsInSilentMode: true,
              }),
            )
            .catch((recordingError: unknown) =>
              console.warn("Could not stop the voice recording on close:", recordingError),
            );
        }
      } catch (recordingError) {
        console.warn("Could not stop the voice recording on close:", recordingError);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const scrollToLatest = useCallback((animated = true) => {
    requestAnimationFrame(() => {
      listRef.current?.scrollToEnd({ animated });
    });
  }, []);

  const conversation = useMemo(
    () =>
      messages.filter(
        (message) =>
          (message.senderId === currentUser.id &&
            message.recipientId === selectedUser.id) ||
          (message.senderId === selectedUser.id &&
            message.recipientId === currentUser.id),
      ),
    [messages, currentUser.id, selectedUser.id],
  );

  useEffect(() => {
    scrollToLatest(false);
  }, [conversation.length, scrollToLatest]);

  useEffect(() => {
    const showEvent =
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent =
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";

    const showSub = Keyboard.addListener(showEvent, () => {
      setKeyboardVisible(true);
      setTimeout(() => scrollToLatest(true), 80);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardVisible(false);
      scrollToLatest(false);
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [scrollToLatest]);

  // ── Text send ──
  const sendMessage = useCallback(async () => {
    const text = draft.trim();
    if (!text || sending) return;

    setSending(true);
    setError("");

    if (isTypingSentRef.current) {
      emitTyping(false);
      isTypingSentRef.current = false;
    }

    try {
      const localMessage: Message = {
        id: createLocalMessageId(),
        senderId: currentUser.id,
        senderName: currentUser.name,
        recipientId: selectedUser.id,
        text,
        time: new Date().toISOString(),
        status: "sent",
        kind: "text",
      };

      await appendMessage(localMessage);
      onLocalMessage(localMessage);

      if (!socket.connected) {
        await enqueueOutbound(localMessage.id, selectedUser.id, {
          kind: "text",
          text,
        });
        setDraft("");
        scrollToLatest(true);
        return;
      }

      const result = await sendPrivateMessage(socket, selectedUser.id, {
        kind: "text",
        text,
      }, localMessage.id);
      if (!result.ok) {
        if (result.error === "User not found.") {
          setError("This user is no longer registered.");
          onRemoveInvalidUser(selectedUser.id);
        } else {
          setError(result.error || "Message could not be sent.");
        }
        return;
      }
      setDraft("");
      scrollToLatest(true);
    } catch {
      setError("Unable to send message. Please try again.");
    } finally {
      setSending(false);
    }
  }, [
    draft,
    sending,
    connected,
    socket,
    selectedUser.id,
    scrollToLatest,
    emitTyping,
    onRemoveInvalidUser,
  ]);

  // ── Photo / Video picker ──
  const pickMedia = useCallback(
    async (type: "image" | "video") => {
      if (sending || uploading) return;
      setAttachOpen(false);
      try {
        if (Platform.OS !== "web") {
          const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
          if (!perm.granted) {
            Alert.alert(
              "Permission needed",
              "Allow photo access to send media.",
            );
            return;
          }
        }

        const result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes:
            type === "image"
              ? ImagePicker.MediaTypeOptions.Images
              : ImagePicker.MediaTypeOptions.Videos,
          allowsEditing: false,
          quality: type === "image" ? 0.4 : 0.3,
          videoMaxDuration: 15,
          videoQuality: ImagePicker.UIImagePickerControllerQualityType.Low,
          base64: type === "image",
        });
        if (result.canceled || !result.assets[0]) return;

        const uri = result.assets[0].uri;
        const duration = result.assets[0].duration
          ? Math.round(result.assets[0].duration / 1000)
          : undefined;

        setUploading(true);
        setError("");

        const base64 =
          type === "image"
            ? result.assets[0].base64 ?? (await readUriAsBase64(uri))
            : await readUriAsBase64(uri);
        const mime =
          type === "image"
            ? "data:image/jpeg;base64,"
            : `data:${result.assets[0].mimeType?.startsWith("video/") ? result.assets[0].mimeType : "video/mp4"};base64,`;
        const mediaUri = `${mime}${base64}`;

        if (mediaUri.length > MAX_MEDIA_DATA_URI_LENGTH) {
          setError(
            type === "image"
              ? "Image is too large. Pick a smaller one."
              : "Video is too large. Try a shorter clip (≤15 s).",
          );
          return;
        }

        const localMessage: Message = {
          id: createLocalMessageId(),
          senderId: currentUser.id,
          senderName: currentUser.name,
          recipientId: selectedUser.id,
          text: "",
          time: new Date().toISOString(),
          status: "sent",
          kind: type,
          mediaUri,
          duration,
        };
        await appendMessage(localMessage);
        onLocalMessage(localMessage);

        if (!socket.connected) {
          await enqueueOutbound(localMessage.id, selectedUser.id, {
            kind: type,
            mediaUri,
            duration,
            text: "",
          });
          scrollToLatest(true);
          return;
        }

        const res = await sendPrivateMessage(socket, selectedUser.id, {
          kind: type,
          mediaUri,
          duration,
          text: "",
        }, localMessage.id);

        if (!res.ok) {
          setError(res.error || "Media could not be sent.");
          return;
        }
        scrollToLatest(true);
      } catch (err) {
        console.warn("Media send failed:", err);
        setError(
          err instanceof Error
            ? err.message
            : "Could not send media. Please try again.",
        );
      } finally {
        setUploading(false);
      }
    },
    [sending, uploading, socket, selectedUser.id, scrollToLatest],
  );

  // ── Voice recording (expo-audio) ──
  const startRecording = useCallback(async () => {
    if (isRecording || uploading || recordingActionRef.current) return;
    recordingActionRef.current = true;
    setPreparingRecording(true);
    setError("");
    try {
      const perm = await AudioModule.requestRecordingPermissionsAsync();
      if (!perm.granted) {
        setError("Microphone permission is required to record a voice message.");
        Alert.alert(
          "Microphone permission needed",
          "Allow microphone access to send voice messages.",
        );
        return;
      }

      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });

      await recorder.prepareToRecordAsync();
      recorder.record();

      const startedAt = Date.now();
      setIsRecording(true);
      setRecordingStartedAt(startedAt);
      setRecordingSeconds(0);
      recordingTimerRef.current = setInterval(() => {
        setRecordingSeconds(Math.floor((Date.now() - startedAt) / 1000));
      }, 1000);
    } catch (err) {
      console.warn("Recording start failed:", err);
      setError(
        err instanceof Error
          ? `Could not start recording: ${err.message}`
          : "Could not start recording. Check microphone permissions.",
      );
      try {
        await setAudioModeAsync({
          allowsRecording: false,
          playsInSilentMode: true,
        });
      } catch (modeError) {
        console.warn("Could not restore audio playback mode:", modeError);
      }
    } finally {
      recordingActionRef.current = false;
      setPreparingRecording(false);
    }
  }, [isRecording, recorder, uploading]);

  const stopRecordingAndSend = useCallback(async () => {
    if (!isRecording || recordingActionRef.current) return;
    recordingActionRef.current = true;
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    const elapsedMillis = Math.max(
      recorderState.durationMillis,
      recordingStartedAt
        ? Date.now() - recordingStartedAt
        : recordingSeconds * 1000,
    );
    try {
      await recorder.stop();
      const uri = recorder.uri;

      setIsRecording(false);
      setRecordingStartedAt(null);
      setRecordingSeconds(0);

      if (!uri) {
        setError("The voice recording could not be finalized. Please try again.");
        return;
      }
      const duration = Math.max(0, Math.round(elapsedMillis / 1000));
      if (duration < 1) {
        setError("Record for at least one second before sending.");
        return;
      }

      setUploading(true);
      const base64 = await readUriAsBase64(uri);
      const mimeType = Platform.OS === "web" ? "audio/webm" : "audio/mp4";
      const mediaUri = `data:${mimeType};base64,${base64}`;

      if (mediaUri.length > MAX_MEDIA_DATA_URI_LENGTH) {
        setError("Voice message is too long. Try a shorter one.");
        return;
      }

      const localMessage: Message = {
        id: createLocalMessageId(),
        senderId: currentUser.id,
        senderName: currentUser.name,
        recipientId: selectedUser.id,
        text: "",
        time: new Date().toISOString(),
        status: "sent",
        kind: "audio",
        mediaUri,
        duration,
      };
      await appendMessage(localMessage);
      onLocalMessage(localMessage);

      if (!socket.connected) {
        await enqueueOutbound(localMessage.id, selectedUser.id, {
          kind: "audio",
          mediaUri,
          duration,
        });
        scrollToLatest(true);
        return;
      }

      const res = await sendPrivateMessage(socket, selectedUser.id, {
        kind: "audio",
        mediaUri,
        duration,
      }, localMessage.id);
      if (!res.ok) {
        setError(res.error || "Voice message could not be sent.");
        return;
      }
      scrollToLatest(true);
    } catch (err) {
      console.warn("Recording stop/send failed:", err);
      setError(
        err instanceof Error
          ? `Could not send voice message: ${err.message}`
          : "Could not send voice message. Please try again.",
      );
    } finally {
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
        recordingTimerRef.current = null;
      }
      setIsRecording(false);
      setRecordingStartedAt(null);
      setRecordingSeconds(0);
      setUploading(false);
      try {
        await setAudioModeAsync({
          allowsRecording: false,
          playsInSilentMode: true,
        });
      } catch (modeError) {
        console.warn("Could not restore audio playback mode:", modeError);
      }
      recordingActionRef.current = false;
    }
  }, [
    isRecording,
    recorder,
    recorderState.durationMillis,
    recordingStartedAt,
    recordingSeconds,
    socket,
    currentUser.id,
    currentUser.name,
    selectedUser.id,
    onLocalMessage,
    scrollToLatest,
  ]);

  const cancelRecording = useCallback(async () => {
    if (recordingActionRef.current) return;
    recordingActionRef.current = true;
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    try {
      if (recorder.isRecording) await recorder.stop();
    } catch (cancelError) {
      console.warn("Could not cancel voice recording:", cancelError);
      setError("Could not cancel the voice recording cleanly.");
    } finally {
      setIsRecording(false);
      setRecordingStartedAt(null);
      setRecordingSeconds(0);
      try {
        await setAudioModeAsync({
          allowsRecording: false,
          playsInSilentMode: true,
        });
      } catch (modeError) {
        console.warn("Could not restore audio playback mode:", modeError);
      }
      recordingActionRef.current = false;
    }
  }, [recorder]);

  // ── Download media ──
  const downloadMedia = useCallback(async (msg: Message) => {
    if (!msg.mediaUri) return;
    try {
      const ext =
        msg.kind === "image"
          ? "jpg"
          : msg.kind === "video"
            ? "mp4"
            : getAudioFileExtension(msg.mediaUri);
      const filename = `securechat-${msg.id.replace(/[^a-zA-Z0-9_-]/g, "")}.${ext}`;

      if (Platform.OS === "web") {
        const response = await fetch(msg.mediaUri);
        if (!response.ok) throw new Error("Media download failed.");
        const objectUrl = URL.createObjectURL(await response.blob());
        const link = document.createElement("a");
        link.href = objectUrl;
        link.download = filename;
        link.style.display = "none";
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
        return;
      }

      const permission = await MediaLibrary.requestPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(
          "Permission needed",
          "Allow media access to save this file.",
        );
        return;
      }

      const separator = msg.mediaUri.indexOf(",");
      const base64 = separator >= 0 ? msg.mediaUri.slice(separator + 1) : "";
      if (!base64 || !FileSystem.cacheDirectory) {
        setError("Media is not downloadable.");
        return;
      }

      const path = `${FileSystem.cacheDirectory}${filename}`;
      await FileSystem.writeAsStringAsync(path, base64, {
        encoding: FileSystem.EncodingType.Base64,
      });
      await MediaLibrary.Asset.create(path);
      Alert.alert("Saved", "The file was saved to your gallery.");
    } catch (err) {
      console.warn("Download failed:", err);
      setError("Could not save the file.");
    }
  }, []);

  const formatTime = useCallback((value: string) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
  }, []);

  const avatarLetter = (
    selectedUser.name?.trim().charAt(0) || "?"
  ).toUpperCase();

  const statusText = (() => {
    if (!connected) return "Reconnecting…";
    if (isTyping) return "typing…";
    if (otherUserOnline) return "Online";
    if (otherUserLastSeenAt)
      return `Last seen ${formatRelative(otherUserLastSeenAt)}`;
    return "Offline";
  })();

  const statusDotColor = isTyping
    ? theme.accent
    : otherUserOnline
      ? theme.online
      : theme.offline;

  // ── Bubble body renderer ──
  const renderBubbleContent = (item: Message) => {
    const kind = item.kind ?? "text";

    if (kind === "image" && item.mediaUri) {
      return (
        <View style={{ position: "relative" }}>
          <Image
            source={{ uri: item.mediaUri }}
            style={styles.mediaImage}
            resizeMode="cover"
          />
          <TouchableOpacity
            onPress={() => downloadMedia(item)}
            style={styles.downloadOverlay}
            hitSlop={8}
            accessibilityLabel="Download photo"
          >
            <Ionicons name="download" size={16} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      );
    }

    if (kind === "video" && item.mediaUri) {
      return (
        <View style={styles.videoBox}>
          <Ionicons name="videocam" size={36} color={theme.secondaryText} />
          <Text style={[styles.mediaHint, { color: theme.secondaryText }]}>
            Video
            {item.duration
              ? ` · ${formatDurationSeconds(item.duration)}`
              : ""}
          </Text>
          <TouchableOpacity
            onPress={() => downloadMedia(item)}
            style={styles.downloadPill}
            accessibilityLabel="Download video"
          >
            <Ionicons name="download-outline" size={14} color="#FFFFFF" />
            <Text style={styles.downloadPillText}>Download</Text>
          </TouchableOpacity>
        </View>
      );
    }

    if (kind === "audio" && item.mediaUri) {
      return (
        <AudioBubble
          uri={item.mediaUri}
          duration={item.duration}
          theme={theme}
        />
      );
    }

    if (kind !== "text") {
      return (
        <Text style={[styles.mediaHint, { color: theme.secondaryText }]}>
          Media is available after reconnecting.
        </Text>
      );
    }

if (item.senderId === currentUser.id) {
  return <Text style={styles.messageText}>{item.text}</Text>;
}

return (
  <Markdown
    style={{
      body: {
        color: theme.text,
        fontSize: 14,
        lineHeight: 22,
      },
      heading1: {
        color: theme.headerText,
        fontSize: 21,
        fontWeight: "700",
        marginTop: 8,
        marginBottom: 6,
      },
      heading2: {
        color: theme.headerText,
        fontSize: 18,
        fontWeight: "700",
        marginTop: 8,
        marginBottom: 5,
      },
      heading3: {
        color: theme.headerText,
        fontSize: 16,
        fontWeight: "700",
        marginTop: 6,
        marginBottom: 4,
      },
      paragraph: {
        marginTop: 3,
        marginBottom: 7,
      },
      strong: {
        fontWeight: "700",
        color: theme.headerText,
      },
      em: {
        fontStyle: "italic",
      },
      bullet_list: {
        marginVertical: 5,
      },
      ordered_list: {
        marginVertical: 5,
      },
      list_item: {
        marginVertical: 3,
      },
      code_inline: {
        backgroundColor: theme.inputBackground,
        color: theme.accent,
        paddingHorizontal: 5,
        borderRadius: 4,
        fontSize: 12,
      },
      fence: {
        backgroundColor: theme.inputBackground,
        color: theme.text,
        padding: 10,
        borderRadius: 8,
        marginVertical: 6,
        fontSize: 12,
      },
      blockquote: {
        backgroundColor: theme.inputBackground,
        borderLeftColor: theme.accent,
        borderLeftWidth: 3,
        paddingHorizontal: 10,
        marginVertical: 6,
      },
      link: {
        color: theme.accent,
        textDecorationLine: "underline",
      },
    }}
  >
    {item.text}
  </Markdown>
);  };

  return (
    <SafeAreaView
      style={styles.safe}
      edges={["top", "left", "right", "bottom"]}
    >
      <StatusBar barStyle={isDark ? "light-content" : "dark-content"} />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={0}
        enabled
      >
        <View style={styles.header}>
          <TouchableOpacity
            onPress={onBack}
            style={styles.backButton}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Ionicons name="arrow-back" size={24} color={theme.headerText} />
          </TouchableOpacity>

          <View style={styles.avatar}>
            {showHeaderAvatar ? (
              <Image
                source={{ uri: headerAvatarUri as string }}
                style={styles.avatarImage}
                onError={() => setAvatarFailed(true)}
              />
            ) : (
              <Text style={styles.avatarText}>{avatarLetter}</Text>
            )}
          </View>

          <View style={styles.headerInfo}>
            <Text style={styles.headerName} numberOfLines={1}>
              {selectedUser.name}
            </Text>
            <View style={styles.statusRow}>
              <View
                style={[styles.statusDot, { backgroundColor: statusDotColor }]}
              />
              <Text
                style={[styles.headerStatus, isTyping && styles.typingStatus]}
                numberOfLines={1}
              >
                {statusText}
              </Text>
            </View>
          </View>

          <View style={styles.callActions}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Start audio call"
              onPress={() => callManagerRef.current?.startAudioCall()}
              style={[styles.callActionButton, styles.audioCallAction]}
            >
              <Ionicons name="call-outline" size={20} color="#FFFFFF" />
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Start video call"
              onPress={() => callManagerRef.current?.startVideoCall()}
              style={[styles.callActionButton, styles.videoCallAction]}
            >
              <Ionicons name="videocam-outline" size={21} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.messageArea}>
          {!!customWallpaperUri && (
            <>
              <Image
                source={{ uri: customWallpaperUri }}
                style={StyleSheet.absoluteFill}
                resizeMode="cover"
              />
              <View
                pointerEvents="none"
                style={[
                  StyleSheet.absoluteFill,
                  {
                    backgroundColor: isDark
                      ? "rgba(16, 23, 19, 0.3)"
                      : "rgba(255, 255, 255, 0.35)",
                  },
                ]}
              />
            </>
          )}
          <FlatList
          ref={listRef}
          style={styles.messageList}
          contentContainerStyle={styles.messageContent}
          data={conversation}
          keyExtractor={(item) => item.id}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={
            Platform.OS === "ios" ? "interactive" : "on-drag"
          }
          onContentSizeChange={() => scrollToLatest(false)}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <View style={styles.emptyAvatar}>
                {showHeaderAvatar ? (
                  <Image
                    source={{ uri: headerAvatarUri as string }}
                    style={styles.emptyAvatarImage}
                    onError={() => setAvatarFailed(true)}
                  />
                ) : (
                  <Text style={styles.emptyAvatarText}>{avatarLetter}</Text>
                )}
              </View>
              <Text style={styles.emptyTitle}>Start a conversation</Text>
              <Text style={styles.emptySubtitle}>
                Say hello to {selectedUser.name}
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const mine = item.senderId === currentUser.id;
            const status = item.status ?? "sent";
            const tickName =
              status === "sent" ? "checkmark" : "checkmark-done";
            const tickColor =
              status === "seen" ? theme.tickBlue : theme.tickGrey;

            const isMedia = (item.kind ?? "text") !== "text";

            return (
              <View
                style={[
                  styles.messageRow,
                  mine ? styles.myMessageRow : styles.theirMessageRow,
                ]}
              >
                <View
                  style={[
                    styles.bubble,
                    mine ? styles.myBubble : styles.theirBubble,
                    isMedia && styles.mediaBubble,
                  ]}
                >
                  {renderBubbleContent(item)}
                  <View style={styles.messageMeta}>
                    <Text style={styles.messageTime}>
                      {formatTime(item.time)}
                    </Text>
                    {mine && (
                      <Ionicons
                        name={tickName}
                        size={17}
                        color={tickColor}
                      />
                    )}
                  </View>
                </View>
              </View>
            );
          }}
          />
        </View>

        {isTyping && (
          <View style={styles.typingBubbleRow}>
            <View style={styles.typingBubble}>
              <View style={styles.typingDot} />
              <View style={styles.typingDot} />
              <View style={styles.typingDot} />
            </View>
          </View>
        )}

        {error ? (
          <Text style={styles.error} accessibilityRole="alert">
            {error}
          </Text>
        ) : null}

        {uploading && (
          <View style={styles.uploadingRow}>
            <ActivityIndicator size="small" color={theme.accent} />
            <Text style={styles.uploadingText}>Uploading…</Text>
          </View>
        )}

        {attachOpen && !isRecording && (
          <View style={styles.attachRow}>
            <TouchableOpacity
              style={styles.attachOption}
              onPress={() => void pickMedia("image")}
              activeOpacity={0.7}
            >
              <Ionicons name="image" size={22} color={theme.accent} />
              <Text style={styles.attachLabel}>Photo</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.attachOption}
              onPress={() => void pickMedia("video")}
              activeOpacity={0.7}
            >
              <Ionicons name="videocam" size={22} color={theme.accent} />
              <Text style={styles.attachLabel}>Video</Text>
            </TouchableOpacity>
          </View>
        )}

        {isRecording ? (
          <View style={styles.recordingBar}>
            <TouchableOpacity
              onPress={() => void cancelRecording()}
              style={styles.recordCancelBtn}
              accessibilityLabel="Cancel recording"
            >
              <Ionicons name="trash-outline" size={18} color={theme.error} />
            </TouchableOpacity>
            <View style={styles.recordingInfo}>
              <View style={styles.recordingDot} />
              <Text style={styles.recordingText}>
                Recording… {formatDurationSeconds(recordingSeconds)}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => void stopRecordingAndSend()}
              style={[styles.sendButton, { backgroundColor: theme.accent }]}
              accessibilityLabel="Send voice message"
            >
              <Ionicons name="send" size={19} color={theme.sendIcon} />
            </TouchableOpacity>
          </View>
        ) : (
          <View
            style={[
              styles.composer,
              keyboardVisible && styles.composerKeyboardOpen,
            ]}
          >
            <TouchableOpacity
              onPress={() => setAttachOpen((v) => !v)}
              style={styles.iconButton}
              accessibilityLabel="Attach media"
              disabled={sending || uploading}
            >
              <Ionicons
                name={attachOpen ? "close" : "add"}
                size={24}
                color={theme.secondaryText}
              />
            </TouchableOpacity>

            <TextInput
              style={styles.messageInput}
              placeholder="Message"
              placeholderTextColor={theme.mutedText}
              value={draft}
              onChangeText={handleDraftChange}
              multiline
              maxLength={4000}
              blurOnSubmit={false}
              returnKeyType="default"
              textAlignVertical="center"
              accessibilityLabel="Type a message"
            />

            {draft.trim() ? (
              <TouchableOpacity
                style={[
                  styles.sendButton,
                  sending && styles.disabledButton,
                ]}
                onPress={() => void sendMessage()}
                disabled={sending}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="Send message"
              >
                <Ionicons name="send" size={19} color={theme.sendIcon} />
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                onPress={() => void startRecording()}
                style={styles.iconButton}
                disabled={uploading || preparingRecording}
                accessibilityLabel="Record voice message"
              >
                {preparingRecording ? (
                  <ActivityIndicator size="small" color={theme.accent} />
                ) : (
                  <Ionicons
                    name="mic-outline"
                    size={22}
                    color={theme.secondaryText}
                  />
                )}
              </TouchableOpacity>
            )}
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function createStyles(theme: ThemeColors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: theme.background },
    flex: { flex: 1, minHeight: 0 },
    messageArea: {
      flex: 1,
      minHeight: 0,
      position: "relative",
      backgroundColor: theme.chatBackground,
    },
    header: {
      minHeight: 60,
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 6,
      paddingVertical: 6,
      backgroundColor: theme.background,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.border,
    },
    backButton: {
      width: 34,
      height: 44,
      flexShrink: 0,
      alignItems: "center",
      justifyContent: "center",
    },
    avatar: {
      width: 40,
      height: 40,
      flexShrink: 0,
      borderRadius: 20,
      backgroundColor: theme.avatarBackground,
      alignItems: "center",
      justifyContent: "center",
      overflow: "hidden",
    },
    avatarImage: { width: 40, height: 40, borderRadius: 20 },
    avatarText: { color: theme.avatarText, fontSize: 17, fontWeight: "700" },
    headerInfo: { flex: 1, minWidth: 0, marginLeft: 8, marginRight: 2 },
    headerName: { color: theme.headerText, fontSize: 15, fontWeight: "700" },
    statusRow: {
      flexDirection: "row",
      alignItems: "center",
      marginTop: 4,
      gap: 5,
    },
    statusDot: { width: 6, height: 6, flexShrink: 0, borderRadius: 3 },
    headerStatus: { color: theme.secondaryText, fontSize: 11 },
    typingStatus: { color: theme.accent, fontWeight: "600" },
    callActions: {
      flexShrink: 0,
      flexDirection: "row",
      alignItems: "center",
      gap: 7,
      marginLeft: 4,
    },
    callActionButton: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: "center",
      justifyContent: "center",
    },
    audioCallAction: { backgroundColor: theme.accent },
    videoCallAction: { backgroundColor: "#2563EB" },
    messageList: {
      flex: 1,
      minHeight: 0,
      backgroundColor: theme.chatBackground,
    },
    messageContent: {
      flexGrow: 1,
      paddingHorizontal: 12,
      paddingVertical: 14,
    },
    emptyContainer: {
      flexGrow: 1,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 18,
      paddingBottom: 24,
    },
    emptyAvatar: {
      width: 64,
      height: 64,
      borderRadius: 32,
      backgroundColor: theme.avatarBackground,
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 14,
      overflow: "hidden",
    },
    emptyAvatarImage: { width: 64, height: 64, borderRadius: 32 },
    emptyAvatarText: {
      color: theme.avatarText,
      fontSize: 25,
      fontWeight: "700",
    },
    emptyTitle: {
      color: theme.headerText,
      fontSize: 16,
      fontWeight: "700",
      textAlign: "center",
    },
    emptySubtitle: {
      color: theme.mutedText,
      fontSize: 12,
      marginTop: 6,
      textAlign: "center",
    },
    messageRow: { width: "100%", flexDirection: "row", marginBottom: 8 },
    myMessageRow: { justifyContent: "flex-end" },
    theirMessageRow: { justifyContent: "flex-start" },
    bubble: {
      maxWidth: "84%",
      minWidth: 70,
      paddingHorizontal: 12,
      paddingTop: 9,
      paddingBottom: 6,
      borderRadius: 16,
    },
    mediaBubble: { paddingHorizontal: 4, paddingTop: 4 },
    myBubble: { borderBottomRightRadius: 4 },
    theirBubble: {
      backgroundColor: theme.theirBubble,
      borderBottomLeftRadius: 4,
    },
    messageText: { color: theme.text, fontSize: 14, lineHeight: 20 },
    mediaImage: {
      width: 220,
      height: 220,
      borderRadius: 12,
      backgroundColor: theme.mediaBg,
    },
    videoBox: {
      width: 220,
      height: 140,
      borderRadius: 12,
      backgroundColor: theme.mediaBg,
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
    },
    mediaHint: { fontSize: 12, fontWeight: "600" },
    downloadOverlay: {
      position: "absolute",
      top: 8,
      right: 8,
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: "rgba(0,0,0,0.55)",
      alignItems: "center",
      justifyContent: "center",
    },
    downloadPill: {
      marginTop: 6,
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      backgroundColor: "rgba(0,0,0,0.55)",
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 14,
    },
    downloadPillText: { color: "#FFFFFF", fontSize: 11, fontWeight: "700" },
    messageMeta: {
      flexDirection: "row",
      justifyContent: "flex-end",
      alignItems: "center",
      marginTop: 4,
      gap: 4,
      paddingHorizontal: 4,
    },
    messageTime: { color: theme.mutedText, fontSize: 9 },
    typingBubbleRow: {
      paddingHorizontal: 12,
      paddingBottom: 4,
      flexDirection: "row",
      justifyContent: "flex-start",
    },
    typingBubble: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: 12,
      paddingVertical: 9,
      borderRadius: 16,
      borderBottomLeftRadius: 4,
      backgroundColor: theme.theirBubble,
    },
    typingDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
      backgroundColor: theme.secondaryText,
      opacity: 0.7,
    },
    error: {
      color: theme.error,
      fontSize: 12,
      paddingHorizontal: 12,
      paddingVertical: 5,
      backgroundColor: theme.background,
    },
    uploadingRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 12,
      paddingVertical: 6,
      backgroundColor: theme.background,
    },
    uploadingText: { color: theme.secondaryText, fontSize: 12 },
    attachRow: {
      flexDirection: "row",
      gap: 10,
      paddingHorizontal: 12,
      paddingVertical: 8,
      backgroundColor: theme.background,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.border,
    },
    attachOption: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 12,
      backgroundColor: theme.inputBackground,
    },
    attachLabel: { color: theme.text, fontSize: 13, fontWeight: "600" },
    composer: {
      flexDirection: "row",
      alignItems: "flex-end",
      paddingHorizontal: 6,
      paddingTop: 7,
      paddingBottom: 6,
      backgroundColor: theme.background,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.border,
      gap: 6,
    },
    composerKeyboardOpen: { paddingBottom: 6 },
    iconButton: {
      width: 44,
      height: 44,
      flexShrink: 0,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 22,
    },
    messageInput: {
      flex: 1,
      minWidth: 0,
      minHeight: 44,
      maxHeight: 112,
      paddingHorizontal: 15,
      paddingTop: 10,
      paddingBottom: 10,
      borderRadius: 22,
      backgroundColor: theme.inputBackground,
      color: theme.text,
      fontSize: 14,
      lineHeight: 20,
    },
    sendButton: {
      width: 44,
      height: 44,
      flexShrink: 0,
      borderRadius: 22,
      backgroundColor: theme.accent,
      alignItems: "center",
      justifyContent: "center",
    },
    disabledButton: { opacity: 0.4 },
    recordingBar: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 8,
      paddingVertical: 8,
      gap: 8,
      backgroundColor: theme.background,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.border,
    },
    recordCancelBtn: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.inputBackground,
    },
    recordingInfo: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    recordingDot: {
      width: 10,
      height: 10,
      borderRadius: 5,
      backgroundColor: "#DC2626",
    },
    recordingText: { color: theme.text, fontSize: 13, fontWeight: "600" },
  });
}