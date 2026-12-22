import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";

import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Pressable,
  StatusBar,
  StyleSheet,
  View,
  useWindowDimensions,
  NativeEventEmitter,
  NativeModules,
} from "react-native";
import { ScaledText as Text } from "./ScaledText";

import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { getCallIceServers, type CallIceServer } from "../services/service";

import {
  mediaDevices,
  RTCPeerConnection,
  RTCIceCandidate,
  RTCSessionDescription,
  RTCView,
} from "react-native-webrtc";

import type { MediaStream } from "react-native-webrtc";
import InCallManager from "react-native-incall-manager";
import type { Socket } from "socket.io-client";

/* -------------------------------------------------------------------------- */
/* TYPES                                                                      */
/* -------------------------------------------------------------------------- */

type CallMode = "audio" | "video";

type CallInfo = {
  callId: string;
  mode: CallMode;
  incoming: boolean;
  remoteUserId: string;
  remoteName: string;
  remoteAvatar: string | null;
};

type ChatUser = {
  userId?: string | number;
  id?: string | number;
  username?: string;
  name?: string;
  fullName?: string;
  avatar?: string | null;
  [key: string]: unknown;
};

type CallSessionDescription = {
  type: "offer" | "answer" | "pranswer" | "rollback";
  sdp: string;
};

type CallInviteAck = {
  ok?: boolean;
  error?: string;
};

type IncomingCallPayload = {
  callId: string;
  from: string | number;
  fromName?: string;
  fromAvatar?: string | null;
  mode: CallMode;
  offer: CallSessionDescription;
};

type AnsweredPayload = {
  callId: string;
  from: string | number;
  answer: CallSessionDescription;
};

type IcePayload = {
  callId: string;
  candidate: {
    candidate: string;
    sdpMid?: string | null;
    sdpMLineIndex?: number | null;
    usernameFragment?: string | null;
  };
};

type CallEndPayload = {
  callId: string;
};

type CallManagerProps = {
  socket: Socket;
  currentUserId: string | number;
  selectedUser: ChatUser | null;
  showCallActions?: boolean;
  pendingNotificationAction?: {
    callId: string;
    action: "accept" | "decline";
  } | null;
  onNotificationActionHandled?: () => void;
};

/** Exposed via ref so ChatScreen can trigger calls on mount (autoCall). */
export type CallManagerHandle = {
  startAudioCall: () => void;
  startVideoCall: () => void;
};

type ControlButtonProps = {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  active?: boolean;
};

/* -------------------------------------------------------------------------- */
/* CONFIGURATION                                                              */
/* -------------------------------------------------------------------------- */

const CALL_TIMEOUT_MS = 45_000;

function getActiveCallId(
  ref: React.MutableRefObject<CallInfo | null>,
): string | null {
  return ref.current?.callId ?? null;
}

function getUserId(user: ChatUser | null): string | null {
  if (!user) return null;
  const id = user.userId ?? user.id;
  return id === undefined || id === null ? null : String(id);
}

function getUserName(user: ChatUser | null): string {
  if (!user) return "Contact";
  return user.fullName ?? user.name ?? user.username ?? "Contact";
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

function getUserAvatar(user: ChatUser | null): string | null {
  const uri = user?.avatar;
  return isValidAvatarUri(uri) ? uri : null;
}

/**
 * Renders the remote user's avatar if available, otherwise a generic
 * person icon. Falls back to the icon if the image fails to load.
 */
function AvatarDisplay({
  uri,
  size,
  remoteName,
  backgroundColor = "#35415B",
}: {
  uri: string | null;
  size: number;
  remoteName?: string;
  backgroundColor?: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [uri]);

  const show = uri !== null && !failed;

  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: show ? "#252525" : backgroundColor,
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
      }}
    >
      {show ? (
        <Image
          source={{ uri: uri as string }}
          style={{ width: size, height: size }}
          onError={() => setFailed(true)}
          accessibilityLabel={
            remoteName ? `${remoteName}'s avatar` : "Contact avatar"
          }
        />
      ) : (
        <Ionicons
          name="person"
          size={Math.max(20, Math.round(size * 0.5))}
          color="#FFFFFF"
          accessibilityLabel={
            remoteName ? `${remoteName}'s avatar` : "Contact avatar"
          }
        />
      )}
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* COMPONENT                                                                  */
/* -------------------------------------------------------------------------- */

const CallManager = forwardRef<CallManagerHandle, CallManagerProps>(
  function CallManager(
    {
      socket,
      currentUserId,
      selectedUser,
      showCallActions = true,
      pendingNotificationAction = null,
      onNotificationActionHandled,
    },
    ref,
  ) {
    const { height: screenHeight, width: screenWidth } = useWindowDimensions();

    const compact = screenHeight < 700;
    const wideScreen = screenWidth >= 600;

    const [call, setCall] = useState<CallInfo | null>(null);
    const [localStream, setLocalStream] = useState<MediaStream | null>(null);
    const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);

    const [isCallScreenVisible, setIsCallScreenVisible] = useState(false);
    const [isConnecting, setIsConnecting] = useState(false);
    const [isConnected, setIsConnected] = useState(false);
    const [isMuted, setIsMuted] = useState(false);
    const [isSpeakerOn, setIsSpeakerOn] = useState(true);
    const [isCameraEnabled, setIsCameraEnabled] = useState(true);
    const [isFrontCamera, setIsFrontCamera] = useState(true);

    const [audioRoute, setAudioRoute] = useState<string>("EARPIECE");

    const callRef = useRef<CallInfo | null>(null);
    const peerConnectionRef = useRef<RTCPeerConnection | null>(null);
    const localStreamRef = useRef<MediaStream | null>(null);
    const remoteStreamRef = useRef<MediaStream | null>(null);

    const incomingOfferRef = useRef<CallSessionDescription | null>(null);
    const pendingCandidatesRef = useRef<IcePayload["candidate"][]>([]);
    const finishedCallIdsRef = useRef<Set<string>>(new Set());
    const turnConfiguredRef = useRef(false);

    const callTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const mountedRef = useRef(true);
    const insets = useSafeAreaInsets();

    /* ------------------------------------------------------------------------ */
    /* AUDIO ROUTE LISTENER (Bluetooth awareness)                                */
    /* ------------------------------------------------------------------------ */

    useEffect(() => {
      const eventEmitter = new NativeEventEmitter(NativeModules.InCallManager);
      const listener = eventEmitter.addListener(
        "onAudioDeviceChanged",
        (event: any) => {
          if (event?.selectedAudioDevice) {
            setAudioRoute(event.selectedAudioDevice);
            if (event.selectedAudioDevice === "BLUETOOTH") {
              setIsSpeakerOn(false);
            }
          }
        },
      );
      return () => listener.remove();
    }, []);

    /* ------------------------------------------------------------------------ */
    /* STATE HELPERS                                                            */
    /* ------------------------------------------------------------------------ */

    const updateCall = useCallback((nextCall: CallInfo | null) => {
      callRef.current = nextCall;
      if (mountedRef.current) setCall(nextCall);
    }, []);

    const clearCallTimeout = useCallback(() => {
      if (callTimeoutRef.current !== null) {
        clearTimeout(callTimeoutRef.current);
        callTimeoutRef.current = null;
      }
    }, []);

    /* ------------------------------------------------------------------------ */
    /* MEDIA HELPERS                                                            */
    /* ------------------------------------------------------------------------ */

    const stopStream = useCallback((stream: MediaStream | null) => {
      if (!stream) return;
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {}
      });
    }, []);

    const releaseMedia = useCallback(() => {
      stopStream(localStreamRef.current);
      stopStream(remoteStreamRef.current);
      localStreamRef.current = null;
      remoteStreamRef.current = null;
      if (mountedRef.current) {
        setLocalStream(null);
        setRemoteStream(null);
      }
    }, [stopStream]);

    const acquireMedia = useCallback(
      async (mode: CallMode): Promise<MediaStream> => {
        const stream = await mediaDevices.getUserMedia({
          audio: true,
          video:
            mode === "video"
              ? {
                  facingMode: isFrontCamera ? "user" : "environment",
                  width: 640,
                  height: 480,
                  frameRate: 24,
                }
              : false,
        });
        localStreamRef.current = stream;
        if (mountedRef.current) setLocalStream(stream);
        return stream;
      },
      [isFrontCamera],
    );

    /* ------------------------------------------------------------------------ */
    /* FINISH CALL                                                              */
    /* ------------------------------------------------------------------------ */

    const finishCall = useCallback(
      async (notifyRemote: boolean, rejected = false) => {
        const activeCall = callRef.current;
        if (!activeCall) return;

        const { callId, incoming } = activeCall;
        if (finishedCallIdsRef.current.has(callId)) return;
        finishedCallIdsRef.current.add(callId);
        clearCallTimeout();

        try {
          InCallManager.stopRingtone();
          InCallManager.stopRingback();
        } catch {}

        if (notifyRemote) {
          if (rejected && incoming) {
            socket.emit("call:reject", { callId });
          } else {
            socket.emit("call:end", { callId });
          }
        }

        updateCall(null);
        setIsCallScreenVisible(false);

        const pc = peerConnectionRef.current;
        peerConnectionRef.current = null;
        if (pc) {
          try {
            pc.onicecandidate = null;
            pc.ontrack = null;
            pc.onconnectionstatechange = null;
            pc.close();
          } catch (error) {
            console.warn("Error closing pc:", error);
          }
        }

        releaseMedia();
        pendingCandidatesRef.current = [];
        incomingOfferRef.current = null;

        if (mountedRef.current) {
          setIsConnecting(false);
          setIsConnected(false);
          setIsMuted(false);
          setIsSpeakerOn(true);
          setIsCameraEnabled(true);
          setIsFrontCamera(true);
        }

        try {
          InCallManager.stop();
        } catch (error) {
          console.warn("InCallManager stop error:", error);
        }
      },
      [socket, clearCallTimeout, updateCall, releaseMedia],
    );

    /* ------------------------------------------------------------------------ */
    /* MINIMIZE / REOPEN                                                        */
    /* ------------------------------------------------------------------------ */

    const minimizeCall = useCallback(() => setIsCallScreenVisible(false), []);
    const reopenCall = useCallback(() => {
      if (callRef.current) setIsCallScreenVisible(true);
    }, []);

    /* ------------------------------------------------------------------------ */
    /* ICE CANDIDATES                                                           */
    /* ------------------------------------------------------------------------ */

    const flushPendingCandidates = useCallback(
      async (pc: RTCPeerConnection) => {
        const candidates = [...pendingCandidatesRef.current];
        pendingCandidatesRef.current = [];
        for (const candidate of candidates) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(candidate));
          } catch (error) {
            console.warn("Unable to add queued ICE:", error);
          }
        }
      },
      [],
    );

    /* ------------------------------------------------------------------------ */
    /* PEER CONNECTION                                                          */
    /* ------------------------------------------------------------------------ */

    const createPeerConnection = useCallback(
      (
        activeCallId: string,
        iceServers: CallIceServer[],
      ): RTCPeerConnection => {
        const pc = new RTCPeerConnection({ iceServers });
        peerConnectionRef.current = pc;

        pc.onicecandidate = (event: any) => {
          const candidate = event?.candidate;
          if (!candidate) return;
          if (getActiveCallId(callRef) !== activeCallId) return;
          socket.emit("call:ice", {
            callId: activeCallId,
            candidate:
              typeof candidate.toJSON === "function"
                ? candidate.toJSON()
                : candidate,
          });
        };

        pc.ontrack = (event: any) => {
          if (getActiveCallId(callRef) !== activeCallId) return;
          const stream: MediaStream | null =
            event?.streams?.[0] ?? remoteStreamRef.current;
          if (!stream) return;
          remoteStreamRef.current = stream;
          if (mountedRef.current) setRemoteStream(stream);
        };

        pc.onconnectionstatechange = () => {
          if (getActiveCallId(callRef) !== activeCallId) return;
          if (pc.connectionState === "connected") {
            clearCallTimeout();
            if (mountedRef.current) {
              setIsConnecting(false);
              setIsConnected(true);
            }
          }
          if (pc.connectionState === "failed") {
            Alert.alert(
              "Connection failed",
              turnConfiguredRef.current
                ? "Unable to establish the call. Check the other device's connection and try again."
                : "Unable to establish the call. The server has no TURN relay configured, so calls may fail on mobile or restricted networks.",
            );
            void finishCall(true);
          }
          if (pc.connectionState === "closed") {
            if (getActiveCallId(callRef) === activeCallId)
              void finishCall(false);
          }
          if (pc.connectionState === "disconnected") {
            if (mountedRef.current) setIsConnecting(true);
          }
        };

        return pc;
      },
      [socket, clearCallTimeout, finishCall],
    );

    const addLocalTracks = useCallback(
      (pc: RTCPeerConnection, stream: MediaStream) => {
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      },
      [],
    );

    /* ------------------------------------------------------------------------ */
    /* START CALL (with Ringback)                                               */
    /* ------------------------------------------------------------------------ */

    const startCall = useCallback(
      async (mode: CallMode) => {
        if (callRef.current) {
          Alert.alert(
            "Call in progress",
            "Finish your current call first.",
          );
          return;
        }

        const targetUserId = getUserId(selectedUser);
        if (!targetUserId) {
          Alert.alert("Unable to call", "Select a contact.");
          return;
        }
        if (targetUserId === String(currentUserId)) {
          Alert.alert("Unable to call", "You cannot call yourself.");
          return;
        }

        const nextCall: CallInfo = {
          callId: `${Date.now()}-${String(currentUserId)}`,
          mode,
          incoming: false,
          remoteUserId: targetUserId,
          remoteName: getUserName(selectedUser),
          remoteAvatar: getUserAvatar(selectedUser),
        };

        finishedCallIdsRef.current.delete(nextCall.callId);
        updateCall(nextCall);
        setIsCallScreenVisible(true);
        setIsConnecting(true);
        setIsConnected(false);

        try {
          InCallManager.start({ media: mode, ringback: "_DEFAULT_" });
          InCallManager.setSpeakerphoneOn(mode === "video");

          const iceResult = await getCallIceServers(socket);
          if (!iceResult.ok) throw new Error(iceResult.error);
          turnConfiguredRef.current = iceResult.turnConfigured;
          if (!iceResult.turnConfigured) {
            console.warn(
              "[call] No TURN relay is configured; calls may fail on mobile or restricted networks.",
            );
          }

          const stream = await acquireMedia(mode);
          if (getActiveCallId(callRef) !== nextCall.callId) {
            stopStream(stream);
            return;
          }

          const pc = createPeerConnection(nextCall.callId, iceResult.iceServers);
          addLocalTracks(pc, stream);

          const offer = await pc.createOffer({
            offerToReceiveAudio: true,
            offerToReceiveVideo: mode === "video",
          });
          if (!offer.sdp) throw new Error("Unable to create SDP offer.");

          await pc.setLocalDescription(
            new RTCSessionDescription({ type: offer.type, sdp: offer.sdp }),
          );
          if (getActiveCallId(callRef) !== nextCall.callId) return;

          socket.emit(
            "call:invite",
            {
              callId: nextCall.callId,
              to: targetUserId,
              mode,
              offer: { type: offer.type, sdp: offer.sdp },
            },
            (ack?: CallInviteAck) => {
              if (getActiveCallId(callRef) !== nextCall.callId) return;
              if (!ack?.ok) {
                Alert.alert(
                  "Call failed",
                  ack?.error ?? "The call could not be started.",
                );
                void finishCall(false);
              }
            },
          );

          clearCallTimeout();
          callTimeoutRef.current = setTimeout(() => {
            if (getActiveCallId(callRef) === nextCall.callId) {
              Alert.alert("No answer", "The contact did not answer.");
              void finishCall(true);
            }
          }, CALL_TIMEOUT_MS);
        } catch (error) {
          console.error("Unable to start call:", error);
          Alert.alert(
            "Call error",
            "Unable to start the call. Check permissions.",
          );
          await finishCall(false);
        }
      },
      [
        selectedUser,
        currentUserId,
        updateCall,
        acquireMedia,
        stopStream,
        createPeerConnection,
        addLocalTracks,
        socket,
        clearCallTimeout,
        finishCall,
      ],
    );

    /* ------------------------------------------------------------------------ */
    /* IMPERATIVE HANDLE (used by ChatScreen autoCall)                          */
    /* ------------------------------------------------------------------------ */

    useImperativeHandle(
      ref,
      () => ({
        startAudioCall: () => {
          void startCall("audio");
        },
        startVideoCall: () => {
          void startCall("video");
        },
      }),
      [startCall],
    );

    /* ------------------------------------------------------------------------ */
    /* ANSWER CALL (with stopRingtone)                                          */
    /* ------------------------------------------------------------------------ */

    const acceptCall = useCallback(async () => {
      const activeCall = callRef.current;
      if (!activeCall || !activeCall.incoming) return;

      const activeCallId = activeCall.callId;
      const offer = incomingOfferRef.current;
      if (!offer?.sdp) {
        Alert.alert(
          "Unable to answer",
          "The incoming call offer is missing.",
        );
        await finishCall(true, true);
        return;
      }

      setIsCallScreenVisible(true);
      setIsConnecting(true);

      try {
        InCallManager.stopRingtone();
        InCallManager.start({ media: activeCall.mode });
        InCallManager.setSpeakerphoneOn(activeCall.mode === "video");

        const iceResult = await getCallIceServers(socket);
        if (!iceResult.ok) throw new Error(iceResult.error);
        turnConfiguredRef.current = iceResult.turnConfigured;
        if (!iceResult.turnConfigured) {
          console.warn(
            "[call] No TURN relay is configured; calls may fail on mobile or restricted networks.",
          );
        }

        const stream = await acquireMedia(activeCall.mode);
        if (getActiveCallId(callRef) !== activeCallId) {
          stopStream(stream);
          return;
        }

        const pc = createPeerConnection(activeCallId, iceResult.iceServers);
        addLocalTracks(pc, stream);

        await pc.setRemoteDescription(
          new RTCSessionDescription({ type: offer.type, sdp: offer.sdp }),
        );
        await flushPendingCandidates(pc);

        const answer = await pc.createAnswer();
        if (!answer.sdp) throw new Error("Unable to create SDP answer.");

        await pc.setLocalDescription(
          new RTCSessionDescription({ type: answer.type, sdp: answer.sdp }),
        );
        if (getActiveCallId(callRef) !== activeCallId) return;

        socket.emit("call:answer", {
          callId: activeCallId,
          answer: { type: answer.type, sdp: answer.sdp },
        });

        updateCall({ ...activeCall, incoming: false });

        clearCallTimeout();
        callTimeoutRef.current = setTimeout(() => {
          if (getActiveCallId(callRef) === activeCallId) {
            Alert.alert("Connection timed out", "Please try again.");
            void finishCall(true);
          }
        }, CALL_TIMEOUT_MS);
      } catch (error) {
        console.error("Unable to answer call:", error);
        Alert.alert(
          "Unable to answer",
          "The call could not be connected.",
        );
        await finishCall(true);
      }
    }, [
      acquireMedia,
      stopStream,
      createPeerConnection,
      addLocalTracks,
      flushPendingCandidates,
      socket,
      updateCall,
      clearCallTimeout,
      finishCall,
    ]);

    useEffect(() => {
      if (
        !pendingNotificationAction ||
        call?.callId !== pendingNotificationAction.callId ||
        !call.incoming
      ) {
        return;
      }

      onNotificationActionHandled?.();
      if (pendingNotificationAction.action === "accept") {
        void acceptCall();
      } else {
        void finishCall(true, true);
      }
    }, [
      pendingNotificationAction,
      call?.callId,
      call?.incoming,
      acceptCall,
      finishCall,
      onNotificationActionHandled,
    ]);

    /* ------------------------------------------------------------------------ */
    /* SOCKET LISTENERS (with incoming Ringtone)                                */
    /* ------------------------------------------------------------------------ */

    useEffect(() => {
      mountedRef.current = true;

      const onIncomingCall = (payload: IncomingCallPayload) => {
        if (!payload?.callId || !payload?.offer?.sdp || !payload?.from)
          return;
        if (callRef.current) {
          if (callRef.current.callId === payload.callId) return;
          socket.emit("call:reject", { callId: payload.callId });
          return;
        }

        const incomingAvatar = isValidAvatarUri(payload.fromAvatar)
          ? payload.fromAvatar
          : null;

        const incomingCall: CallInfo = {
          callId: payload.callId,
          mode: payload.mode === "video" ? "video" : "audio",
          incoming: true,
          remoteUserId: String(payload.from),
          remoteName: payload.fromName ?? "Contact",
          remoteAvatar: incomingAvatar,
        };

        incomingOfferRef.current = payload.offer;
        finishedCallIdsRef.current.delete(payload.callId);
        pendingCandidatesRef.current = [];

        updateCall(incomingCall);
        setIsCallScreenVisible(true);
        setIsConnecting(false);
        setIsConnected(false);

        try {
          InCallManager.startRingtone(
            "_DEFAULT_",
            [0, 500, 1000, 500],
            "default",
            1,
          );
        } catch (err) {
          console.warn("Ringtone failed", err);
        }

        clearCallTimeout();
        callTimeoutRef.current = setTimeout(() => {
          if (getActiveCallId(callRef) === payload.callId) {
            void finishCall(true, true);
          }
        }, CALL_TIMEOUT_MS);
      };

      const onCallAnswered = async (payload: AnsweredPayload) => {
        if (!payload?.callId || !payload?.answer?.sdp) return;
        if (getActiveCallId(callRef) !== payload.callId) return;

        try {
          InCallManager.stopRingback();
        } catch {}

        const pc = peerConnectionRef.current;
        if (!pc) return;

        try {
          await pc.setRemoteDescription(
            new RTCSessionDescription({
              type: payload.answer.type,
              sdp: payload.answer.sdp,
            }),
          );
          await flushPendingCandidates(pc);
        } catch (error) {
          console.error("Unable to process call answer:", error);
          Alert.alert(
            "Connection error",
            "Unable to establish the call.",
          );
          void finishCall(true);
        }
      };

      const onIceCandidate = async (payload: IcePayload) => {
        if (!payload?.callId || !payload?.candidate?.candidate) return;
        if (getActiveCallId(callRef) !== payload.callId) return;
        const pc = peerConnectionRef.current;
        if (!pc || !pc.remoteDescription) {
          pendingCandidatesRef.current.push(payload.candidate);
          return;
        }
        try {
          await pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
        } catch (error) {
          console.warn("Unable to add ICE candidate:", error);
        }
      };

      const onCallRejected = (payload: CallEndPayload) => {
        if (getActiveCallId(callRef) !== payload?.callId) return;
        Alert.alert("Call declined", "The contact declined your call.");
        void finishCall(false);
      };

      const onCallEnded = (payload: CallEndPayload) => {
        if (getActiveCallId(callRef) !== payload?.callId) return;
        void finishCall(false);
      };

      socket.on("call:incoming", onIncomingCall);
      socket.on("call:answered", onCallAnswered);
      socket.on("call:ice", onIceCandidate);
      socket.on("call:rejected", onCallRejected);
      socket.on("call:ended", onCallEnded);
      if (socket.connected) socket.emit("call:resume", {});

      return () => {
        mountedRef.current = false;
        socket.off("call:incoming", onIncomingCall);
        socket.off("call:answered", onCallAnswered);
        socket.off("call:ice", onIceCandidate);
        socket.off("call:rejected", onCallRejected);
        socket.off("call:ended", onCallEnded);

        clearCallTimeout();
        const pc = peerConnectionRef.current;
        peerConnectionRef.current = null;
        if (pc) {
          try {
            pc.onicecandidate = null;
            pc.ontrack = null;
            pc.onconnectionstatechange = null;
            pc.close();
          } catch {}
        }
        stopStream(localStreamRef.current);
        stopStream(remoteStreamRef.current);
        localStreamRef.current = null;
        remoteStreamRef.current = null;
        try {
          InCallManager.stop();
        } catch {}
      };
    }, [
      socket,
      updateCall,
      finishCall,
      clearCallTimeout,
      flushPendingCandidates,
      stopStream,
    ]);

    /* ------------------------------------------------------------------------ */
    /* CONTROLS                                                                 */
    /* ------------------------------------------------------------------------ */

    const toggleMute = useCallback(() => {
      const stream = localStreamRef.current;
      if (!stream) return;
      const nextMuted = !isMuted;
      stream.getAudioTracks().forEach((track) => {
        track.enabled = !nextMuted;
      });
      setIsMuted(nextMuted);
    }, [isMuted]);

    const toggleSpeaker = useCallback(() => {
      const nextSpeaker = !isSpeakerOn;
      try {
        InCallManager.setSpeakerphoneOn(nextSpeaker);
        setIsSpeakerOn(nextSpeaker);
      } catch (error) {
        console.warn("Unable to change speaker:", error);
      }
    }, [isSpeakerOn]);

    const toggleCamera = useCallback(() => {
      const stream = localStreamRef.current;
      if (!stream) return;
      const nextEnabled = !isCameraEnabled;
      stream.getVideoTracks().forEach((track) => {
        track.enabled = nextEnabled;
      });
      setIsCameraEnabled(nextEnabled);
    }, [isCameraEnabled]);

    const switchCamera = useCallback(() => {
      const stream = localStreamRef.current;
      if (!stream) return;
      const videoTrack = stream.getVideoTracks()[0] as unknown as
        | { _switchCamera?: () => void }
        | undefined;
      if (typeof videoTrack?._switchCamera === "function") {
        videoTrack._switchCamera();
        setIsFrontCamera((prev) => !prev);
      }
    }, []);

    const ControlButton = ({
      icon,
      label,
      onPress,
      active = false,
    }: ControlButtonProps) => (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        style={[
          styles.controlButton,
          compact && styles.controlButtonCompact,
          active && styles.controlButtonActive,
        ]}
      >
        <Ionicons name={icon} size={23} color="#FFFFFF" />
        <Text style={styles.controlLabel}>{label}</Text>
      </Pressable>
    );

    /* ------------------------------------------------------------------------ */
    /* UI                                                                       */
    /* ------------------------------------------------------------------------ */

    const remoteVideoReady =
      call?.mode === "video" && !!remoteStream && !isConnecting;

    return (
      <>
        {showCallActions && (
          <View style={styles.callActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Start audio call"
            style={[
              styles.audioCallButton,
              (!selectedUser || !!call) && styles.disabledButton,
            ]}
            disabled={!selectedUser || !!call}
            onPress={() => void startCall("audio")}
          >
            <Ionicons name="call-outline" size={21} color="#FFFFFF" />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Start video call"
            style={[
              styles.videoCallButton,
              (!selectedUser || !!call) && styles.disabledButton,
            ]}
            disabled={!selectedUser || !!call}
            onPress={() => void startCall("video")}
          >
            <Ionicons name="videocam-outline" size={22} color="#FFFFFF" />
          </Pressable>
          </View>
        )}

        <Modal
          visible={!!call && isCallScreenVisible}
          animationType="slide"
          presentationStyle="fullScreen"
          statusBarTranslucent={false}
          onRequestClose={minimizeCall}
        >
          <SafeAreaView
            style={styles.container}
            edges={["top", "left", "right", "bottom"]}
          >
            <StatusBar barStyle="light-content" />

            {call?.mode === "video" && remoteVideoReady ? (
              <RTCView
                streamURL={remoteStream!.toURL()}
                style={styles.remoteVideo}
                objectFit="cover"
                zOrder={0}
              />
            ) : call?.mode === "video" ? (
              <View style={styles.videoAvatarOverlay}>
                <AvatarDisplay
                  uri={call.remoteAvatar}
                  size={140}
                  remoteName={call.remoteName}
                />
                <Text style={styles.overlayRemoteName}>
                  {call.remoteName}
                </Text>
                <Text style={styles.overlayCallStatus}>
                  {isConnected
                    ? "Connected"
                    : call.incoming
                      ? "Incoming video call"
                      : isConnecting
                        ? "Connecting…"
                        : "Calling…"}
                </Text>
              </View>
            ) : (
              <View style={styles.audioBackground}>
                <AvatarDisplay
                  uri={call?.remoteAvatar ?? null}
                  size={104}
                  remoteName={call?.remoteName}
                  backgroundColor="#35415B"
                />
                <Text style={styles.remoteName}>
                  {call?.remoteName ?? "Contact"}
                </Text>
                <Text style={styles.callStatus}>
                  {isConnected
                    ? "Connected"
                    : call?.incoming
                      ? "Incoming call"
                      : isConnecting
                        ? "Connecting…"
                        : "Calling…"}
                </Text>
                <Text style={styles.audioRouteText}>
                  {audioRoute === "BLUETOOTH"
                    ? "Bluetooth"
                    : audioRoute === "SPEAKER_PHONE"
                      ? "Speaker"
                      : "Earpiece"}
                </Text>
              </View>
            )}

            {call?.mode === "video" && (
              <View style={styles.videoHeader}>
                <View style={styles.videoNameContainer}>
                  <Text style={styles.videoRemoteName} numberOfLines={1}>
                    {call.remoteName}
                  </Text>
                  <Text style={styles.videoCallStatus}>
                    {isConnected
                      ? "Connected"
                      : call.incoming
                        ? "Incoming video call"
                        : "Connecting…"}
                  </Text>
                </View>
                {localStream && (
                  <RTCView
                    streamURL={localStream.toURL()}
                    style={[
                      styles.localVideo,
                      compact && styles.localVideoCompact,
                    ]}
                    objectFit="cover"
                    mirror={isFrontCamera}
                    zOrder={1}
                  />
                )}
              </View>
            )}

            {isConnecting && (
              <View style={styles.connectingIndicator}>
                <ActivityIndicator size="small" color="#FFFFFF" />
                <Text style={styles.connectingText}>Connecting</Text>
              </View>
            )}

            <View
              style={[
                styles.controlsContainer,
                compact && styles.controlsContainerCompact,
                wideScreen && styles.controlsContainerWide,
                { paddingBottom: Math.max(insets.bottom, 16) },
              ]}
            >
              {call?.incoming ? (
                <View style={styles.incomingActions}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Decline call"
                    style={[styles.largeActionButton, styles.declineButton]}
                    onPress={() => void finishCall(true, true)}
                  >
                    <Ionicons name="close" size={30} color="#FFFFFF" />
                    <Text style={styles.largeActionLabel}>Decline</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Answer call"
                    style={[styles.largeActionButton, styles.acceptButton]}
                    onPress={() => void acceptCall()}
                  >
                    <Ionicons
                      name={call.mode === "video" ? "videocam" : "call"}
                      size={28}
                      color="#FFFFFF"
                    />
                    <Text style={styles.largeActionLabel}>Answer</Text>
                  </Pressable>
                </View>
              ) : (
                <>
                  <View style={styles.controlRow}>
                    <ControlButton
                      icon={isMuted ? "mic-off-outline" : "mic-outline"}
                      label={isMuted ? "Unmute" : "Mute"}
                      onPress={toggleMute}
                      active={isMuted}
                    />
                    <ControlButton
                      icon={
                        isSpeakerOn
                          ? "volume-high-outline"
                          : "volume-mute-outline"
                      }
                      label={isSpeakerOn ? "Speaker" : "Earpiece"}
                      onPress={toggleSpeaker}
                      active={isSpeakerOn}
                    />
                    {call?.mode === "video" && (
                      <>
                        <ControlButton
                          icon={
                            isCameraEnabled
                              ? "videocam-outline"
                              : "videocam-off-outline"
                          }
                          label={isCameraEnabled ? "Camera off" : "Camera on"}
                          onPress={toggleCamera}
                          active={!isCameraEnabled}
                        />
                        <ControlButton
                          icon="camera-reverse-outline"
                          label="Flip"
                          onPress={switchCamera}
                        />
                      </>
                    )}
                  </View>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="End call"
                    style={styles.endCallButton}
                    onPress={() => void finishCall(true)}
                  >
                    <Ionicons
                      name="call"
                      size={27}
                      color="#FFFFFF"
                      style={styles.endCallIcon}
                    />
                    <Text style={styles.endCallLabel}>End call</Text>
                  </Pressable>
                </>
              )}
            </View>
          </SafeAreaView>
        </Modal>

        {call && !isCallScreenVisible && (
          <View style={styles.minimizedCall}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Return to active call"
              onPress={reopenCall}
              style={styles.minimizedCallInfo}
            >
              <AvatarDisplay
                uri={call.remoteAvatar}
                size={34}
                remoteName={call.remoteName}
                backgroundColor="#35523F"
              />
              <View style={styles.minimizedCallText}>
                <Text style={styles.minimizedCallName} numberOfLines={1}>
                  {call.remoteName}
                </Text>
                <Text style={styles.minimizedCallStatus} numberOfLines={1}>
                  {isConnected
                    ? "Connected · Tap to return"
                    : call.incoming
                      ? "Incoming call · Tap to return"
                      : "Connecting… · Tap to return"}
                </Text>
              </View>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="End active call"
              onPress={() => void finishCall(true)}
              style={styles.minimizedEndButton}
            >
              <Ionicons
                name="call"
                size={19}
                color="#FFFFFF"
                style={styles.endCallIcon}
              />
            </Pressable>
          </View>
        )}
      </>
    );
  },
);

export default CallManager;

/* -------------------------------------------------------------------------- */
/* RESPONSIVE STYLES                                                          */
/* -------------------------------------------------------------------------- */

const styles = StyleSheet.create({
  callActions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  audioCallButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#16A34A",
    alignItems: "center",
    justifyContent: "center",
  },
  videoCallButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#2563EB",
    alignItems: "center",
    justifyContent: "center",
  },
  disabledButton: { opacity: 0.45 },
  container: { flex: 1, backgroundColor: "#101522", overflow: "hidden" },
  audioBackground: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#101522",
    paddingHorizontal: 24,
    paddingBottom: 160,
  },
  remoteName: {
    color: "#FFFFFF",
    fontSize: 25,
    fontWeight: "700",
    textAlign: "center",
    marginTop: 18,
    marginBottom: 10,
  },
  callStatus: { color: "#C4CAD6", fontSize: 14, textAlign: "center" },
  audioRouteText: { color: "#87968B", fontSize: 12, marginTop: 8 },
  remoteVideo: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "#000000",
  },
  videoAvatarOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#101522",
    paddingBottom: 120,
  },
  overlayRemoteName: {
    color: "#FFFFFF",
    fontSize: 22,
    fontWeight: "700",
    marginTop: 18,
  },
  overlayCallStatus: { color: "#C4CAD6", fontSize: 13, marginTop: 8 },
  videoHeader: {
    position: "absolute",
    top: 12,
    left: 16,
    right: 16,
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    zIndex: 2,
    elevation: 2,
  },
  videoNameContainer: { flex: 1, minWidth: 0, marginRight: 12 },
  videoRemoteName: {
    color: "#FFFFFF",
    fontSize: 17,
    fontWeight: "700",
    textShadowColor: "#000000",
    textShadowRadius: 5,
  },
  videoCallStatus: {
    color: "#E5E7EB",
    fontSize: 12,
    marginTop: 4,
    textShadowColor: "#000000",
    textShadowRadius: 5,
  },
  localVideo: {
    width: 96,
    height: 140,
    borderRadius: 12,
    backgroundColor: "#252525",
    overflow: "hidden",
  },
  localVideoCompact: { width: 78, height: 112 },
  connectingIndicator: {
    position: "absolute",
    top: 70,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(0,0,0,0.55)",
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 20,
    zIndex: 3,
    elevation: 3,
  },
  connectingText: { color: "#FFFFFF", fontSize: 13 },
  controlsContainer: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 16,
    paddingTop: 18,
    paddingBottom: 16,
    backgroundColor: "rgba(16,21,34,0.94)",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  },
  controlsContainerCompact: {
    paddingTop: 12,
    paddingBottom: 10,
    paddingHorizontal: 10,
  },
  controlsContainerWide: { paddingHorizontal: 40 },
  controlRow: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 10,
    marginBottom: 18,
  },
  controlButton: {
    minWidth: 68,
    minHeight: 68,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
    paddingVertical: 10,
    borderRadius: 18,
    backgroundColor: "#30394B",
  },
  controlButtonCompact: {
    minWidth: 58,
    minHeight: 58,
    paddingHorizontal: 6,
    paddingVertical: 7,
    borderRadius: 15,
  },
  controlButtonActive: { backgroundColor: "#475569" },
  controlLabel: {
    color: "#FFFFFF",
    fontSize: 10,
    marginTop: 5,
    textAlign: "center",
  },
  endCallButton: {
    alignSelf: "center",
    width: 66,
    height: 66,
    borderRadius: 33,
    backgroundColor: "#DC2626",
    alignItems: "center",
    justifyContent: "center",
  },
  endCallIcon: { transform: [{ rotate: "135deg" }] },
  endCallLabel: { color: "#FFFFFF", fontSize: 10, marginTop: 2 },
  incomingActions: {
    flexDirection: "row",
    justifyContent: "space-evenly",
    alignItems: "center",
    paddingVertical: 8,
  },
  largeActionButton: {
    width: 78,
    height: 78,
    borderRadius: 39,
    alignItems: "center",
    justifyContent: "center",
  },
  acceptButton: { backgroundColor: "#16A34A" },
  declineButton: { backgroundColor: "#DC2626" },
  largeActionLabel: { color: "#FFFFFF", fontSize: 11, marginTop: 4 },
  minimizedCall: {
    position: "absolute",
    top: 8,
    left: 12,
    right: 12,
    zIndex: 9999,
    elevation: 20,
    minHeight: 66,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 16,
    backgroundColor: "#1B3528",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
    borderColor: "#356348",
  },
  minimizedCallInfo: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minWidth: 0,
  },
  minimizedCallText: { flex: 1, minWidth: 0 },
  minimizedCallName: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
  minimizedCallStatus: { color: "#C7E8D3", fontSize: 11, marginTop: 4 },
  minimizedEndButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#DC2626",
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 10,
  },
});