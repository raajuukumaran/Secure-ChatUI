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
  Platform,
  Pressable,
  SafeAreaView,
  StyleSheet,
  View,
} from "react-native";
import { ScaledText as Text } from "./ScaledText";
import { Ionicons } from "@expo/vector-icons";
import type { Socket } from "socket.io-client";

type CallMode = "audio" | "video";

type ChatUser = {
  userId?: string | number;
  id?: string | number;
  username?: string;
  name?: string;
  fullName?: string;
  avatar?: string | null; // <-- NEW
};

type CallInfo = {
  callId: string;
  mode: CallMode;
  incoming: boolean;
  remoteUserId: string;
  remoteName: string;
  remoteAvatar: string | null; // <-- NEW
};

type SessionData = {
  type: RTCSdpType;
  sdp: string;
};

type IncomingPayload = {
  callId: string;
  from: string | number;
  fromName?: string;
  fromAvatar?: string | null; // <-- NEW (server should send this if available)
  mode: CallMode;
  offer: SessionData;
};

type AnsweredPayload = {
  callId: string;
  from: string | number;
  answer: SessionData;
};

type IcePayload = {
  callId: string;
  candidate: RTCIceCandidateInit;
};

type Props = {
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

export type CallManagerHandle = {
  startAudioCall: () => void;
  startVideoCall: () => void;
};

const ICE_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
};

const TIMEOUT_MS = 45_000;

function getUserId(user: ChatUser | null): string | null {
  const id = user?.userId ?? user?.id;
  return id == null ? null : String(id);
}

function getUserName(user: ChatUser | null): string {
  return user?.fullName ?? user?.name ?? user?.username ?? "Contact";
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

function reportError(title: string, message: string) {
  if (Platform.OS === "web") {
    window.alert(`${title}\n\n${message}`);
  } else {
    Alert.alert(title, message);
  }
}

/**
 * Renders the remote user's avatar if available, otherwise the
 * default person icon. Falls back on image load failure.
 */
function AvatarDisplay({
  uri,
  size,
  remoteName,
}: {
  uri: string | null;
  size: number;
  remoteName?: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [uri]);

  const show = uri !== null && !failed;

  if (!show) {
    return (
      <Ionicons
        name="person-circle-outline"
        size={size}
        color="#FFFFFF"
        accessibilityLabel={remoteName ? `${remoteName}'s avatar` : "Contact"}
      />
    );
  }

  return (
    <Image
      source={{ uri: uri as string }}
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: "#252525",
      }}
      onError={() => setFailed(true)}
      accessibilityLabel={remoteName ? `${remoteName}'s avatar` : "Contact"}
    />
  );
}

const CallManager = forwardRef<CallManagerHandle, Props>(
  function CallManager(
    {
      socket,
      currentUserId,
      selectedUser,
      showCallActions = true,
    },
    ref,
  ) {
    const [call, setCall] = useState<CallInfo | null>(null);
    const [localStream, setLocalStream] = useState<MediaStream | null>(null);
    const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
    const [connecting, setConnecting] = useState(false);
    const [connected, setConnected] = useState(false);
    const [muted, setMuted] = useState(false);
    const [speaker, setSpeaker] = useState(true);
    const [cameraEnabled, setCameraEnabled] = useState(true);
    const [frontCamera, setFrontCamera] = useState(true);

    const callRef = useRef<CallInfo | null>(null);
    const pcRef = useRef<RTCPeerConnection | null>(null);
    const localRef = useRef<MediaStream | null>(null);
    const remoteRef = useRef<MediaStream | null>(null);
    const offerRef = useRef<SessionData | null>(null);
    const candidatesRef = useRef<RTCIceCandidateInit[]>([]);
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const finishedRef = useRef(new Set<string>());
    const mountedRef = useRef(true);
    const audioRef = useRef<HTMLAudioElement | null>(null);
    const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
    const localVideoRef = useRef<HTMLVideoElement | null>(null);
    const ringtoneRef = useRef<HTMLAudioElement | null>(null);

    const updateCall = useCallback((next: CallInfo | null) => {
      callRef.current = next;
      if (mountedRef.current) setCall(next);
    }, []);

    const clearTimer = useCallback(() => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    }, []);

    const stopStream = useCallback((stream: MediaStream | null) => {
      stream?.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {}
      });
    }, []);

    const releaseMedia = useCallback(() => {
      stopStream(localRef.current);
      stopStream(remoteRef.current);

      localRef.current = null;
      remoteRef.current = null;

      if (mountedRef.current) {
        setLocalStream(null);
        setRemoteStream(null);
      }
    }, [stopStream]);

    const finishCall = useCallback(
      (notifyRemote = true, reject = false) => {
        const active = callRef.current;
        if (!active || finishedRef.current.has(active.callId)) return;

        finishedRef.current.add(active.callId);
        clearTimer();

        if (ringtoneRef.current) {
          ringtoneRef.current.pause();
          ringtoneRef.current.currentTime = 0;
        }

        if (notifyRemote) {
          socket.emit(
            reject && active.incoming ? "call:reject" : "call:end",
            { callId: active.callId },
          );
        }

        updateCall(null);

        const pc = pcRef.current;
        pcRef.current = null;

        if (pc) {
          pc.onicecandidate = null;
          pc.ontrack = null;
          pc.onconnectionstatechange = null;

          try {
            pc.close();
          } catch {}
        }

        releaseMedia();
        offerRef.current = null;
        candidatesRef.current = [];

        setConnecting(false);
        setConnected(false);
        setMuted(false);
        setSpeaker(true);
        setCameraEnabled(true);
        setFrontCamera(true);
      },
      [socket, clearTimer, updateCall, releaseMedia],
    );

    const getMedia = useCallback(async (mode: CallMode) => {
      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices?.getUserMedia
      ) {
        throw new Error(
          "This browser does not support camera or microphone access. Use a recent browser over HTTPS or localhost.",
        );
      }

      return navigator.mediaDevices.getUserMedia({
        audio: true,
        video:
          mode === "video"
            ? {
                width: { ideal: 640 },
                height: { ideal: 480 },
                facingMode: "user",
              }
            : false,
      });
    }, []);

    const makePeerConnection = useCallback(
      (callId: string) => {
        const pc = new RTCPeerConnection(ICE_CONFIG);
        pcRef.current = pc;

        pc.onicecandidate = (event) => {
          if (!event.candidate || callRef.current?.callId !== callId) {
            return;
          }

          socket.emit("call:ice", {
            callId,
            candidate: event.candidate.toJSON(),
          });
        };

        pc.ontrack = (event) => {
          if (callRef.current?.callId !== callId) return;

          let stream = event.streams[0];

          if (!stream) {
            stream = remoteRef.current ?? new MediaStream();
            const exists = stream
              .getTracks()
              .some((track) => track.id === event.track.id);

            if (!exists) stream.addTrack(event.track);
          }

          remoteRef.current = stream;
          if (mountedRef.current) setRemoteStream(stream);
        };

        pc.onconnectionstatechange = () => {
          if (callRef.current?.callId !== callId) return;

          if (pc.connectionState === "connected") {
            clearTimer();
            setConnecting(false);
            setConnected(true);
          } else if (pc.connectionState === "failed") {
            reportError(
              "Call connection failed",
              "The call could not connect. Check your network and try again.",
            );
            finishCall(true);
          } else if (
            pc.connectionState === "disconnected" ||
            pc.connectionState === "connecting"
          ) {
            setConnecting(true);
          }
        };

        return pc;
      },
      [socket, clearTimer, finishCall],
    );

    const flushCandidates = useCallback(async (pc: RTCPeerConnection) => {
      const pending = [...candidatesRef.current];
      candidatesRef.current = [];

      for (const candidate of pending) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(candidate));
        } catch (error) {
          console.warn("Unable to add queued ICE candidate:", error);
        }
      }
    }, []);

    const startCall = useCallback(
      async (mode: CallMode) => {
        if (callRef.current) {
          reportError("Call in progress", "Finish the current call first.");
          return;
        }

        const targetId = getUserId(selectedUser);

        if (!targetId || targetId === String(currentUserId)) {
          reportError("Unable to call", "Select a valid contact first.");
          return;
        }

        if (!socket.connected) {
          reportError(
            "Connection unavailable",
            "SecureChat is not connected to the server. Reconnect and try again.",
          );
          return;
        }

        const next: CallInfo = {
          callId: `${Date.now()}-${String(currentUserId)}`,
          mode,
          incoming: false,
          remoteUserId: targetId,
          remoteName: getUserName(selectedUser),
          remoteAvatar: getUserAvatar(selectedUser), // <-- NEW
        };

        finishedRef.current.delete(next.callId);
        updateCall(next);
        setConnecting(true);
        setConnected(false);

        try {
          const stream = await getMedia(mode);

          const activeCall = callRef.current as CallInfo | null;

          if (activeCall?.callId !== next.callId) {
            stopStream(stream);
            return;
          }

          localRef.current = stream;
          setLocalStream(stream);

          const pc = makePeerConnection(next.callId);
          stream.getTracks().forEach((track) => {
            pc.addTrack(track, stream);
          });

          const offer = await pc.createOffer({
            offerToReceiveAudio: true,
            offerToReceiveVideo: mode === "video",
          });

          if (!offer.sdp) throw new Error("Could not create call offer.");

          await pc.setLocalDescription(offer);

          socket.emit(
            "call:invite",
            {
              callId: next.callId,
              to: targetId,
              mode,
              offer: { type: offer.type, sdp: offer.sdp },
            },
            (ack?: { ok?: boolean; error?: string }) => {
              if (ack?.ok === false || !ack?.ok) {
                reportError(
                  "Call failed",
                  ack?.error ?? "The server could not start this call.",
                );
                finishCall(false);
              }
            },
          );

          clearTimer();
          timerRef.current = setTimeout(() => {
            if (callRef.current?.callId === next.callId) {
              reportError("No answer", "The contact did not answer.");
              finishCall(true);
            }
          }, TIMEOUT_MS);
        } catch (error) {
          console.error("Unable to start web call:", error);
          reportError(
            "Unable to start call",
            error instanceof Error
              ? error.message
              : "Check your browser's microphone and camera permissions.",
          );
          finishCall(false);
        }
      },
      [
        selectedUser,
        currentUserId,
        socket,
        updateCall,
        getMedia,
        stopStream,
        makePeerConnection,
        clearTimer,
        finishCall,
      ],
    );

    useImperativeHandle(
      ref,
      () => ({
        startAudioCall: () => void startCall("audio"),
        startVideoCall: () => void startCall("video"),
      }),
      [startCall],
    );

    const acceptCall = useCallback(async () => {
      const active = callRef.current;
      const offer = offerRef.current;

      if (!active?.incoming || !offer?.sdp) return;

      try {
        setConnecting(true);

        const stream = await getMedia(active.mode);

        if (callRef.current?.callId !== active.callId) {
          stopStream(stream);
          return;
        }

        localRef.current = stream;
        setLocalStream(stream);

        const pc = makePeerConnection(active.callId);
        stream.getTracks().forEach((track) => {
          pc.addTrack(track, stream);
        });

        await pc.setRemoteDescription(new RTCSessionDescription(offer));

        await flushCandidates(pc);

        const answer = await pc.createAnswer();
        if (!answer.sdp) throw new Error("Could not create call answer.");

        await pc.setLocalDescription(answer);

        socket.emit("call:answer", {
          callId: active.callId,
          answer: { type: answer.type, sdp: answer.sdp },
        });

        updateCall({ ...active, incoming: false });
      } catch (error) {
        console.error("Unable to answer web call:", error);
        reportError(
          "Unable to answer",
          error instanceof Error ? error.message : "Please try again.",
        );
        finishCall(true);
      }
    }, [
      getMedia,
      stopStream,
      makePeerConnection,
      flushCandidates,
      socket,
      updateCall,
      finishCall,
    ]);

    useEffect(() => {
      mountedRef.current = true;

      const onIncoming = (payload: IncomingPayload) => {
        if (!payload?.callId || !payload.offer?.sdp || payload.from == null) {
          return;
        }

        if (callRef.current) {
          socket.emit("call:reject", { callId: payload.callId });
          return;
        }

        if (payload.from === currentUserId) return;

        // Prefer avatar from the incoming payload; fall back to the
        // currently selected user's avatar (usually the same person).
        const incomingAvatar =
          (isValidAvatarUri(payload.fromAvatar)
            ? payload.fromAvatar
            : null) ?? getUserAvatar(selectedUser);

        const incoming: CallInfo = {
          callId: payload.callId,
          mode: payload.mode === "video" ? "video" : "audio",
          incoming: true,
          remoteUserId: String(payload.from),
          remoteName: payload.fromName ?? "Contact",
          remoteAvatar: incomingAvatar, // <-- NEW
        };

        offerRef.current = payload.offer;
        candidatesRef.current = [];
        finishedRef.current.delete(payload.callId);

        updateCall(incoming);
        setConnecting(false);
        setConnected(false);

        if (ringtoneRef.current) {
          ringtoneRef.current.loop = true;
          ringtoneRef.current.play().catch((e) => {
            console.warn("Autoplay blocked for ringtone", e);
          });
        }

        clearTimer();
        timerRef.current = setTimeout(() => {
          if (callRef.current?.callId === payload.callId) {
            finishCall(true, true);
          }
        }, TIMEOUT_MS);
      };

      const onAnswered = async (payload: AnsweredPayload) => {
        if (
          !payload?.callId ||
          !payload.answer?.sdp ||
          callRef.current?.callId !== payload.callId
        ) {
          return;
        }

        const pc = pcRef.current;
        if (!pc) return;

        try {
          await pc.setRemoteDescription(
            new RTCSessionDescription(payload.answer),
          );
          await flushCandidates(pc);
        } catch (error) {
          console.error("Unable to process answer:", error);
          finishCall(true);
        }
      };

      const onIce = async (payload: IcePayload) => {
        if (
          !payload?.callId ||
          !payload.candidate?.candidate ||
          callRef.current?.callId !== payload.callId
        ) {
          return;
        }

        const pc = pcRef.current;

        if (!pc || !pc.remoteDescription) {
          candidatesRef.current.push(payload.candidate);
          return;
        }

        try {
          await pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
        } catch (error) {
          console.warn("Unable to add ICE candidate:", error);
        }
      };

      const onRejected = (payload: { callId: string }) => {
        if (callRef.current?.callId !== payload?.callId) return;
        reportError("Call declined", "The contact declined your call.");
        finishCall(false);
      };

      const onEnded = (payload: { callId: string }) => {
        if (callRef.current?.callId === payload?.callId) {
          finishCall(false);
        }
      };

      socket.on("call:incoming", onIncoming);
      socket.on("call:answered", onAnswered);
      socket.on("call:ice", onIce);
      socket.on("call:rejected", onRejected);
      socket.on("call:ended", onEnded);

      return () => {
        mountedRef.current = false;
        socket.off("call:incoming", onIncoming);
        socket.off("call:answered", onAnswered);
        socket.off("call:ice", onIce);
        socket.off("call:rejected", onRejected);
        socket.off("call:ended", onEnded);

        clearTimer();

        const pc = pcRef.current;
        pcRef.current = null;

        if (pc) {
          try {
            pc.close();
          } catch {}
        }

        stopStream(localRef.current);
        stopStream(remoteRef.current);

        localRef.current = null;
        remoteRef.current = null;
      };
    }, [
      socket,
      currentUserId,
      updateCall,
      clearTimer,
      flushCandidates,
      finishCall,
      stopStream,
      selectedUser,
    ]);

    useEffect(() => {
      if (audioRef.current && remoteStream) {
        audioRef.current.srcObject = remoteStream;
        void audioRef.current.play().catch(() => {});
      }
    }, [remoteStream]);

    useEffect(() => {
      if (remoteVideoRef.current && remoteStream) {
        remoteVideoRef.current.srcObject = remoteStream;
        void remoteVideoRef.current.play().catch(() => undefined);
      }
    }, [remoteStream, call?.mode]);

    useEffect(() => {
      if (localVideoRef.current && localStream) {
        localVideoRef.current.srcObject = localStream;
        void localVideoRef.current.play().catch(() => undefined);
      }
    }, [localStream, call?.mode]);

    const toggleMute = () => {
      const nextMuted = !muted;
      localRef.current?.getAudioTracks().forEach((track) => {
        track.enabled = !nextMuted;
      });
      setMuted(nextMuted);
    };

    const toggleCamera = () => {
      const next = !cameraEnabled;
      localRef.current?.getVideoTracks().forEach((track) => {
        track.enabled = next;
      });
      setCameraEnabled(next);
    };

    const switchCamera = async () => {
      if (!localRef.current || call?.mode !== "video") return;

      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const cameras = devices.filter(
          (device) => device.kind === "videoinput",
        );

        if (cameras.length < 2) {
          reportError("Camera unavailable", "No second camera was found.");
          return;
        }

        const nextFront = !frontCamera;
        const chosen =
          cameras.find((device) =>
            nextFront
              ? /front|user|facetime/i.test(device.label)
              : /back|rear|environment/i.test(device.label),
          ) ?? cameras[nextFront ? 0 : cameras.length - 1];

        const stream = await navigator.mediaDevices.getUserMedia({
          video: { deviceId: { exact: chosen.deviceId } },
          audio: false,
        });

        const nextTrack = stream.getVideoTracks()[0];
        const oldTrack = localRef.current.getVideoTracks()[0];

        const sender = pcRef.current
          ?.getSenders()
          .find((item) => item.track?.kind === "video");

        if (nextTrack && sender) {
          await sender.replaceTrack(nextTrack);
          if (oldTrack) {
            localRef.current.removeTrack(oldTrack);
            oldTrack.stop();
          }
          localRef.current.addTrack(nextTrack);
          setLocalStream(new MediaStream(localRef.current.getTracks()));
          setFrontCamera(nextFront);
        } else {
          stream.getTracks().forEach((track) => track.stop());
        }
      } catch (error) {
        console.warn("Unable to switch camera:", error);
        reportError("Camera switch failed", "Could not switch cameras.");
      }
    };

    const Control = ({
      icon,
      label,
      onPress,
      active = false,
    }: {
      icon: keyof typeof Ionicons.glyphMap;
      label: string;
      onPress: () => void;
      active?: boolean;
    }) => (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        style={[styles.control, active && styles.controlActive]}
      >
        <Ionicons name={icon} size={24} color="#FFFFFF" />
        <Text style={styles.controlLabel}>{label}</Text>
      </Pressable>
    );

    // Video "connecting" placeholder: show the remote avatar until video arrives.
    const remoteVideoReady = !!remoteStream;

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

        <audio
          ref={ringtoneRef}
          src="https://actions.google.com/sounds/v1/alarms/phone_alerts_and_rings.ogg"
        />

        <Modal
          visible={!!call}
          animationType="slide"
          onRequestClose={() => finishCall(true, !!call?.incoming)}
        >
          <SafeAreaView style={styles.container}>
            <View style={styles.mediaArea}>
              {call?.mode === "video" ? (
                <>
                  <video
                    ref={remoteVideoRef}
                    autoPlay
                    playsInline
                    style={{
                      width: "100%",
                      height: "100%",
                      objectFit: "cover",
                      backgroundColor: "#000000",
                    }}
                  />

                  {/* While remote video is not yet flowing, show their avatar. */}
                  {!remoteVideoReady && (
                    <View style={styles.videoAvatarOverlay} pointerEvents="none">
                      <AvatarDisplay
                        uri={call.remoteAvatar}
                        size={140}
                        remoteName={call.remoteName}
                      />
                      <Text style={styles.remoteName}>{call.remoteName}</Text>
                    </View>
                  )}

                  <video
                    ref={localVideoRef}
                    autoPlay
                    muted
                    playsInline
                    style={{
                      position: "absolute",
                      top: 20,
                      right: 16,
                      width: 110,
                      height: 155,
                      objectFit: "cover",
                      borderRadius: 12,
                      backgroundColor: "#252525",
                    }}
                  />
                </>
              ) : (
                <View style={styles.audioContent}>
                  <AvatarDisplay
                    uri={call?.remoteAvatar ?? null}
                    size={140}
                    remoteName={call?.remoteName}
                  />
                  <Text style={styles.remoteName}>
                    {call?.remoteName ?? "Contact"}
                  </Text>
                </View>
              )}

              <audio ref={audioRef} autoPlay />

              <View style={styles.callInfo}>
                <Text style={styles.status}>
                  {connected
                    ? "Connected"
                    : call?.incoming
                      ? `Incoming ${call.mode} call`
                      : connecting
                        ? "Connecting..."
                        : "Calling..."}
                </Text>
              </View>
            </View>

            {connecting && (
              <View style={styles.connecting}>
                <ActivityIndicator color="#FFFFFF" />
                <Text style={styles.controlLabel}>Connecting...</Text>
              </View>
            )}

            <View style={styles.controls}>
              {call?.incoming ? (
                <View style={styles.incomingRow}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Decline call"
                    style={[styles.largeButton, styles.decline]}
                    onPress={() => finishCall(true, true)}
                  >
                    <Ionicons name="close" size={30} color="#FFFFFF" />
                    <Text style={styles.controlLabel}>Decline</Text>
                  </Pressable>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Answer call"
                    style={[styles.largeButton, styles.accept]}
                    onPress={() => void acceptCall()}
                  >
                    <Ionicons
                      name={call.mode === "video" ? "videocam" : "call"}
                      size={30}
                      color="#FFFFFF"
                    />
                    <Text style={styles.controlLabel}>Answer</Text>
                  </Pressable>
                </View>
              ) : (
                <>
                  <View style={styles.controlRow}>
                    <Control
                      icon={muted ? "mic-off-outline" : "mic-outline"}
                      label={muted ? "Unmute" : "Mute"}
                      onPress={toggleMute}
                      active={muted}
                    />

                    <Control
                      icon={
                        speaker
                          ? "volume-high-outline"
                          : "volume-mute-outline"
                      }
                      label={speaker ? "Speaker" : "Audio"}
                      onPress={() => setSpeaker((value) => !value)}
                      active={speaker}
                    />

                    {call?.mode === "video" && (
                      <>
                        <Control
                          icon={
                            cameraEnabled
                              ? "videocam-outline"
                              : "videocam-off-outline"
                          }
                          label={cameraEnabled ? "Camera off" : "Camera on"}
                          onPress={toggleCamera}
                          active={!cameraEnabled}
                        />
                        <Control
                          icon="camera-reverse-outline"
                          label="Flip"
                          onPress={() => void switchCamera()}
                        />
                      </>
                    )}
                  </View>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="End call"
                    style={styles.endButton}
                    onPress={() => finishCall(true)}
                  >
                    <Ionicons
                      name="call"
                      size={29}
                      color="#FFFFFF"
                      style={styles.endIcon}
                    />
                    <Text style={styles.controlLabel}>End call</Text>
                  </Pressable>
                </>
              )}
            </View>
          </SafeAreaView>
        </Modal>
      </>
    );
  },
);

export default CallManager;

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
  container: {
    flex: 1,
    backgroundColor: "#101522",
  },
  mediaArea: {
    flex: 1,
    backgroundColor: "#101522",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  audioContent: {
    alignItems: "center",
    justifyContent: "center",
  },
  remoteName: {
    marginTop: 14,
    color: "#FFFFFF",
    fontSize: 24,
    fontWeight: "700",
  },
  videoAvatarOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#101522",
  },
  callInfo: {
    position: "absolute",
    top: 20,
    left: 20,
  },
  status: {
    color: "#FFFFFF",
    fontSize: 14,
  },
  connecting: {
    position: "absolute",
    top: 70,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#30394B",
    padding: 12,
    borderRadius: 20,
  },
  controls: {
    paddingHorizontal: 20,
    paddingTop: 22,
    paddingBottom: 30,
    backgroundColor: "#101522",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  },
  controlRow: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 12,
    marginBottom: 24,
  },
  control: {
    minWidth: 72,
    alignItems: "center",
    justifyContent: "center",
    padding: 12,
    borderRadius: 16,
    backgroundColor: "#30394B",
  },
  controlActive: {
    backgroundColor: "#475569",
  },
  controlLabel: {
    marginTop: 6,
    color: "#FFFFFF",
    fontSize: 11,
    textAlign: "center",
  },
  endButton: {
    alignSelf: "center",
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: "#DC2626",
    alignItems: "center",
    justifyContent: "center",
  },
  endIcon: {
    transform: [{ rotate: "135deg" }],
  },
  incomingRow: {
    flexDirection: "row",
    justifyContent: "space-evenly",
    alignItems: "center",
  },
  largeButton: {
    width: 86,
    height: 86,
    borderRadius: 43,
    alignItems: "center",
    justifyContent: "center",
  },
  accept: {
    backgroundColor: "#16A34A",
  },
  decline: {
    backgroundColor: "#DC2626",
  },
});