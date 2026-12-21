import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  useColorScheme,
  type GestureResponderEvent,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useEvent } from "expo";
import * as ImagePicker from "expo-image-picker";
import { VideoView, useVideoPlayer } from "expo-video";
import type { Socket } from "socket.io-client";
import { ScaledText as Text } from "./ScaledText";
import { useTheme } from "../context/ThemeContext";
import {
  createUserStatus,
  deleteUserStatus,
  getStatusMedia,
  getStatusViewers,
  getUserStatuses,
  recordStatusView,
  subscribeToStatusChanges,
  type StatusViewer,
  type UserStatus,
} from "../services/service";
import { MAX_MEDIA_DATA_URI_LENGTH, readUriAsBase64 } from "../services/media";
import { prepareStatusVideo } from "../services/statusVideo";
import type { User } from "../types/chat";

type Props = {
  socket: Socket | null;
  connected: boolean;
  currentUser: User;
  users: User[];
};

type StatusGroup = {
  userId: string;
  name: string;
  avatar?: string | null;
  statuses: UserStatus[];
};

const palette = {
  light: {
    background: "#FFFFFF",
    surface: "#F8FAF8",
    text: "#153C2B",
    secondary: "#748079",
    border: "#E5EBE7",
    accent: "#168553",
    danger: "#C43D3D",
  },
  dark: {
    background: "#101713",
    surface: "#151F19",
    text: "#E8F2EB",
    secondary: "#A4B3A8",
    border: "#29372E",
    accent: "#63D995",
    danger: "#FF8989",
  },
};

export default function StatusTab({
  socket,
  connected,
  currentUser,
  users,
}: Props) {
  const systemScheme = useColorScheme();
  const { appTheme } = useTheme();
  const isDark =
    appTheme === "system" ? systemScheme === "dark" : appTheme === "dark";
  const theme = isDark ? palette.dark : palette.light;
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [statuses, setStatuses] = useState<UserStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [composerVisible, setComposerVisible] = useState(false);
  const [draftText, setDraftText] = useState("");
  const [draftMedia, setDraftMedia] = useState<{
    kind: "image" | "video";
    uri: string;
    trimmed?: boolean;
  } | null>(null);
  const [preparingMedia, setPreparingMedia] = useState(false);
  const [saving, setSaving] = useState(false);
  const [composerError, setComposerError] = useState("");
  const [storyGroup, setStoryGroup] = useState<StatusGroup | null>(null);
  const [storyIndex, setStoryIndex] = useState(0);
  const [storyPaused, setStoryPaused] = useState(false);
  const [zoomScale, setZoomScale] = useState(1);
  const [media, setMedia] = useState<{
    statusId: string;
    kind: "image" | "video";
    uri: string;
  } | null>(null);
  const [showViewers, setShowViewers] = useState(false);
  const [viewers, setViewers] = useState<StatusViewer[]>([]);
  const [viewersLoading, setViewersLoading] = useState(false);
  const [viewersError, setViewersError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const viewedIds = useRef(new Set<string>());
  const [storyProgress] = useState(() => new Animated.Value(0));
  const storyAnimation = useRef<Animated.CompositeAnimation | null>(null);
  const progressFraction = useRef(0);
  const storyPausedRef = useRef(false);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchHeld = useRef(false);
  const ignoreNextSideTap = useRef(false);
  const pinchStartDistance = useRef<number | null>(null);
  const pinchStartScale = useRef(1);
  const viewerTouchStartY = useRef<number | null>(null);

  const loadStatuses = useCallback(async () => {
    if (!socket || !connected) {
      setLoading(false);
      return;
    }
    const result = await getUserStatuses(socket);
    if (!result.ok) throw new Error(result.error);
    setStatuses(result.statuses);
    setError("");
    setLoading(false);
  }, [connected, socket]);

  useEffect(() => {
    if (!socket || !connected) return;
    let active = true;
    const refresh = () => {
      void loadStatuses().catch((loadError: unknown) => {
        console.error("[status] Could not load updates:", loadError);
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Could not load status updates.",
          );
          setLoading(false);
        }
      });
    };
    const unsubscribe = subscribeToStatusChanges(socket, refresh);
    refresh();
    return () => {
      active = false;
      unsubscribe();
    };
  }, [connected, loadStatuses, socket]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadStatuses();
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Could not refresh status updates.",
      );
    } finally {
      setRefreshing(false);
    }
  }, [loadStatuses]);

  const groups = useMemo<StatusGroup[]>(() => {
    const grouped = new Map<string, UserStatus[]>();
    for (const status of statuses) {
      const current = grouped.get(status.userId) ?? [];
      current.push(status);
      grouped.set(status.userId, current);
    }
    return Array.from(grouped, ([userId, userStatuses]) => {
      const owner =
        userId === currentUser.id
          ? currentUser
          : users.find((user) => user.id === userId);
      return {
        userId,
        name: owner?.name ?? "SecureChat user",
        avatar: owner?.avatar,
        statuses: userStatuses,
      };
    }).sort((left, right) => {
      if (left.userId === currentUser.id) return -1;
      if (right.userId === currentUser.id) return 1;
      return (
        new Date(right.statuses[0].createdAt).getTime() -
        new Date(left.statuses[0].createdAt).getTime()
      );
    });
  }, [currentUser, statuses, users]);

  const activeStatus = storyGroup?.statuses[storyIndex] ?? null;
  const activeStatusId = activeStatus?.id;
  const activeStatusKind = activeStatus?.kind;
  const isOwnStatus = activeStatus?.userId === currentUser.id;
  const storyDurationMs =
    activeStatusKind === "video" ? 15_000 : 7_000;

  const pauseStory = useCallback(() => {
    if (storyPausedRef.current) return;
    storyPausedRef.current = true;
    storyProgress.stopAnimation((value) => {
      progressFraction.current = value;
    });
    setStoryPaused(true);
  }, [storyProgress]);

  const resumeStory = useCallback(() => {
    if (!storyPausedRef.current) return;
    storyPausedRef.current = false;
    setStoryPaused(false);
  }, []);

  useEffect(
    () => () => {
      if (holdTimer.current) clearTimeout(holdTimer.current);
      storyAnimation.current?.stop();
    },
    [],
  );

  useEffect(() => {
    if (
      !activeStatusId ||
      activeStatusKind === "text" ||
      !socket ||
      !connected
    ) return;
    let active = true;
    void getStatusMedia(socket, activeStatusId)
      .then((result) => {
        if (!active) return;
        if (!result.ok) throw new Error(result.error);
        setMedia({
          statusId: activeStatusId,
          kind: result.kind,
          uri: result.mediaUri,
        });
        setError("");
      })
      .catch((loadError: unknown) => {
        console.error("[status] Could not load media:", loadError);
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Could not load this status media.",
          );
        }
      });
    return () => {
      active = false;
    };
  }, [activeStatusId, activeStatusKind, connected, socket]);

  useEffect(() => {
    if (
      !activeStatus ||
      isOwnStatus ||
      activeStatus.viewed ||
      viewedIds.current.has(activeStatus.id) ||
      !socket ||
      !connected
    ) {
      return;
    }
    viewedIds.current.add(activeStatus.id);
    void recordStatusView(socket, activeStatus.id)
      .then((result) => {
        if (!result.ok) throw new Error(result.error);
        return loadStatuses();
      })
      .catch((viewError: unknown) => {
        viewedIds.current.delete(activeStatus.id);
        console.error("[status] Could not record status view:", viewError);
      });
  }, [activeStatus, connected, isOwnStatus, loadStatuses, socket]);

  const closeStory = useCallback(() => {
    if (holdTimer.current) clearTimeout(holdTimer.current);
    holdTimer.current = null;
    touchHeld.current = false;
    pinchStartDistance.current = null;
    ignoreNextSideTap.current = false;
    storyAnimation.current?.stop();
    storyPausedRef.current = false;
    progressFraction.current = 0;
    storyProgress.setValue(0);
    setStoryPaused(false);
    setZoomScale(1);
    setStoryGroup(null);
    setStoryIndex(0);
    setMedia(null);
    setShowViewers(false);
    setViewers([]);
    setConfirmDelete(false);
    setDeleteError("");
  }, [storyProgress]);

  const openViewers = useCallback(async () => {
    if (!activeStatus || !isOwnStatus || !socket || !connected) return;
    pauseStory();
    setShowViewers(true);
    setViewersLoading(true);
    setViewersError("");
    try {
      const result = await getStatusViewers(socket, activeStatus.id);
      if (!result.ok) throw new Error(result.error);
      setViewers(result.viewers);
    } catch (loadError) {
      setViewersError(
        loadError instanceof Error ? loadError.message : "Could not load viewers.",
      );
    } finally {
      setViewersLoading(false);
    }
  }, [activeStatus, connected, isOwnStatus, pauseStory, socket]);

  const handleViewerTouchStart = useCallback((event: GestureResponderEvent) => {
    viewerTouchStartY.current = event.nativeEvent.touches[0]?.pageY ?? null;
  }, []);

  const handleViewerTouchEnd = useCallback(
    (event: GestureResponderEvent) => {
      const startY = viewerTouchStartY.current;
      const endY = event.nativeEvent.changedTouches[0]?.pageY;
      viewerTouchStartY.current = null;
      if (startY !== null && endY !== undefined && startY - endY > 28) {
        void openViewers();
      }
    },
    [openViewers],
  );

  const openGroup = useCallback(
    (group: StatusGroup) => {
      storyPausedRef.current = false;
      progressFraction.current = 0;
      storyAnimation.current?.stop();
      storyProgress.setValue(0);
      setStoryPaused(false);
      setZoomScale(1);
      setStoryGroup(group);
      setStoryIndex(0);
      setMedia(null);
      setShowViewers(false);
      setViewers([]);
    },
    [storyProgress],
  );

  const pickMedia = useCallback(async (kind: "image" | "video") => {
    let cleanup: (() => Promise<void> | void) | undefined;
    setPreparingMedia(kind === "video");
    setComposerError("");
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes:
          kind === "image"
            ? ImagePicker.MediaTypeOptions.Images
            : ImagePicker.MediaTypeOptions.Videos,
        allowsEditing: false,
        quality: 0.75,
        videoMaxDuration: 15,
        videoQuality: ImagePicker.UIImagePickerControllerQualityType.Low,
      });
      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];
      let mediaUri = asset.uri;
      let mimeType =
        kind === "image"
          ? asset.mimeType?.startsWith("image/")
            ? asset.mimeType
            : "image/jpeg"
          : asset.mimeType?.startsWith("video/")
            ? asset.mimeType
            : "video/mp4";
      let trimmed = false;
      if (kind === "video") {
        const prepared = await prepareStatusVideo(mediaUri, mimeType);
        mediaUri = prepared.uri;
        mimeType = prepared.mimeType;
        trimmed = prepared.trimmed;
        cleanup = prepared.cleanup;
      }

      const base64 =
        kind === "image" && asset.base64
          ? asset.base64
          : await readUriAsBase64(mediaUri);
      const uri = `data:${mimeType};base64,${base64}`;
      if (uri.length > MAX_MEDIA_DATA_URI_LENGTH) {
        throw new Error(
          kind === "image"
            ? "Image is too large. Pick a smaller one."
            : "Video is too large. Pick a shorter or smaller video.",
        );
      }
      setDraftMedia({ kind, uri, trimmed });
    } catch (pickError) {
      console.error("[status] Could not prepare media:", pickError);
      setComposerError(
        pickError instanceof Error ? pickError.message : "Could not load this media.",
      );
    } finally {
      try {
        await cleanup?.();
      } catch (cleanupError) {
        console.warn("[status] Could not clean up trimmed video:", cleanupError);
      }
      setPreparingMedia(false);
    }
  }, []);

  const publishStatus = useCallback(async () => {
    if (!socket || !connected) {
      setComposerError("Connect to SecureChat before posting a status.");
      return;
    }
    const text = draftText.trim();
    if (!draftMedia && !text) {
      setComposerError("Write a status or add a photo or video.");
      return;
    }
    setSaving(true);
    setComposerError("");
    try {
      const result = await createUserStatus(socket, {
        kind: draftMedia?.kind ?? "text",
        text,
        ...(draftMedia ? { mediaUri: draftMedia.uri } : {}),
      });
      if (!result.ok) throw new Error(result.error);
      setComposerVisible(false);
      setDraftText("");
      setDraftMedia(null);
      await loadStatuses();
    } catch (saveError) {
      setComposerError(
        saveError instanceof Error ? saveError.message : "Could not post your status.",
      );
    } finally {
      setSaving(false);
    }
  }, [connected, draftMedia, draftText, loadStatuses, socket]);

  const deleteActiveStatus = useCallback(() => {
    setDeleteError("");
    pauseStory();
    setConfirmDelete(true);
  }, [pauseStory]);

  const confirmDeleteStatus = useCallback(async () => {
    if (!activeStatus || !socket || !connected) return;
    try {
      const result = await deleteUserStatus(socket, activeStatus.id);
      if (!result.ok) throw new Error(result.error);
      closeStory();
      await loadStatuses();
    } catch (deleteError) {
      setDeleteError(
        deleteError instanceof Error
          ? deleteError.message
          : "Could not delete this status.",
      );
    }
  }, [activeStatus, closeStory, connected, loadStatuses, socket]);

  const moveStory = useCallback(
    (delta: number) => {
      if (!storyGroup) return;
      const next = storyIndex + delta;
      const currentGroupIndex = groups.findIndex(
        (group) => group.userId === storyGroup.userId,
      );
      let nextGroup: StatusGroup | undefined = storyGroup;
      let nextIndex = next;
      if (next < 0) {
        nextGroup = groups[currentGroupIndex - 1];
        if (!nextGroup) {
          closeStory();
          return;
        }
        nextIndex = nextGroup.statuses.length - 1;
      } else if (next >= storyGroup.statuses.length) {
        nextGroup = groups[currentGroupIndex + 1];
        if (!nextGroup) {
          closeStory();
          return;
        }
        nextIndex = 0;
      }
      storyPausedRef.current = false;
      progressFraction.current = 0;
      storyAnimation.current?.stop();
      storyProgress.setValue(0);
      setStoryPaused(false);
      setZoomScale(1);
      setStoryGroup(nextGroup);
      setStoryIndex(nextIndex);
      setShowViewers(false);
      setViewers([]);
      setMedia(null);
    },
    [closeStory, groups, storyGroup, storyIndex, storyProgress],
  );

  const startStoryProgress = useCallback(() => {
    if (!activeStatus || storyPaused || storyPausedRef.current) return;
    const remaining = Math.max(
      0,
      storyDurationMs * (1 - progressFraction.current),
    );
    storyAnimation.current = Animated.timing(storyProgress, {
      toValue: 1,
      duration: remaining,
      useNativeDriver: false,
    });
    storyAnimation.current.start(({ finished }) => {
      if (finished && !storyPausedRef.current) moveStory(1);
    });
  }, [activeStatus, moveStory, storyDurationMs, storyPaused, storyProgress]);

  useEffect(() => {
    if (!activeStatusId) {
      storyAnimation.current?.stop();
      return;
    }
    progressFraction.current = 0;
    storyProgress.setValue(0);
  }, [activeStatusId, storyProgress]);

  useEffect(() => {
    if (!activeStatusId || storyPaused) {
      storyAnimation.current?.stop();
      return;
    }
    startStoryProgress();
    return () => {
      storyAnimation.current?.stop();
    };
  }, [activeStatusId, startStoryProgress, storyPaused]);

  const handleStoryTouchStart = useCallback(
    (event: GestureResponderEvent) => {
      const { touches } = event.nativeEvent;
      ignoreNextSideTap.current = false;
      if (holdTimer.current) clearTimeout(holdTimer.current);

      if (activeStatusKind === "image" && touches.length >= 2) {
        const [first, second] = touches;
        const dx = first.pageX - second.pageX;
        const dy = first.pageY - second.pageY;
        pinchStartDistance.current = Math.sqrt(dx * dx + dy * dy);
        pinchStartScale.current = zoomScale;
        touchHeld.current = true;
        pauseStory();
        return;
      }

      if (touches.length === 1) {
        touchHeld.current = false;
        holdTimer.current = setTimeout(() => {
          touchHeld.current = true;
          ignoreNextSideTap.current = true;
          pauseStory();
        }, 200);
      }
    },
    [activeStatusKind, pauseStory, zoomScale],
  );

  const handleStoryTouchMove = useCallback(
    (event: GestureResponderEvent) => {
      if (activeStatusKind !== "image" || !pinchStartDistance.current) return;
      const { touches } = event.nativeEvent;
      if (touches.length < 2) return;
      const [first, second] = touches;
      const dx = first.pageX - second.pageX;
      const dy = first.pageY - second.pageY;
      const distance = Math.sqrt(dx * dx + dy * dy);
      setZoomScale(
        Math.min(
          3,
          Math.max(1, pinchStartScale.current * (distance / pinchStartDistance.current)),
        ),
      );
    },
    [activeStatusKind],
  );

  const handleStoryTouchEnd = useCallback(
    (event: GestureResponderEvent) => {
      if (holdTimer.current) {
        clearTimeout(holdTimer.current);
        holdTimer.current = null;
      }
      if (event.nativeEvent.touches.length > 0) {
        pinchStartDistance.current = null;
        return;
      }
      pinchStartDistance.current = null;
      if (touchHeld.current) {
        touchHeld.current = false;
        ignoreNextSideTap.current = true;
        resumeStory();
      }
    },
    [resumeStory],
  );

  const handleStorySideTap = useCallback(
    (delta: number) => {
      if (ignoreNextSideTap.current) {
        ignoreNextSideTap.current = false;
        return;
      }
      moveStory(delta);
    },
    [moveStory],
  );

  return (
    <View style={styles.container}>
      {!connected ? (
        <View style={styles.offlineNotice}>
          <Ionicons name="cloud-offline-outline" size={17} color={theme.secondary} />
          <Text style={styles.offlineText}>Connect to post or view saved updates.</Text>
        </View>
      ) : null}
      {error ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable onPress={() => void refresh()}>
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      ) : null}
      {connected && loading ? (
        <ActivityIndicator color={theme.accent} style={styles.loader} />
      ) : (
        <ScrollView
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void refresh()}
              tintColor={theme.accent}
            />
          }
        >
          <Text style={styles.sectionTitle}>My status</Text>
          <View style={styles.myStatusRow}>
            <Pressable
              onPress={() => setComposerVisible(true)}
              style={styles.avatarWrap}
              accessibilityRole="button"
              accessibilityLabel="Add a status update"
            >
              <StatusAvatar
                name={currentUser.name}
                avatar={currentUser.avatar}
                theme={theme}
                size={54}
              />
              <View style={styles.addBadge}>
                <Ionicons name="add" size={15} color="#FFFFFF" />
              </View>
            </Pressable>
            <View style={styles.myStatusDetails}>
              <Text style={styles.ownerName}>My updates</Text>
              <Text style={styles.ownerSubtitle}>
                {groups.find((group) => group.userId === currentUser.id)
                  ? "Tap to view or add another"
                  : "Share a photo, video, or text"}
              </Text>
            </View>
            {groups.find((group) => group.userId === currentUser.id) ? (
              <Pressable
                onPress={() =>
                  openGroup(groups.find((group) => group.userId === currentUser.id)!)
                }
                style={styles.viewOwnButton}
              >
                <Text style={styles.viewOwnText}>View</Text>
              </Pressable>
            ) : null}
          </View>

          <Text style={[styles.sectionTitle, styles.recentTitle]}>Recent updates</Text>
          {groups.filter((group) => group.userId !== currentUser.id).length === 0 ? (
            <View style={styles.empty}>
              <Ionicons name="radio-button-on-outline" size={28} color={theme.secondary} />
              <Text style={styles.emptyText}>Updates from your contacts appear here.</Text>
            </View>
          ) : (
            groups
              .filter((group) => group.userId !== currentUser.id)
              .map((group) => {
                const hasUnseen = group.statuses.some((status) => !status.viewed);
                return (
                  <Pressable
                    key={group.userId}
                    onPress={() => openGroup(group)}
                    style={styles.statusRow}
                  >
                    <StatusAvatar
                      name={group.name}
                      avatar={group.avatar}
                      theme={theme}
                      size={54}
                      highlighted={hasUnseen}
                    />
                    <View style={styles.statusDetails}>
                      <Text style={styles.ownerName} numberOfLines={1}>
                        {group.name}
                      </Text>
                      <Text style={styles.ownerSubtitle}>
                        {formatTime(group.statuses[0].createdAt)}
                        {group.statuses.length > 1
                          ? ` · ${group.statuses.length} updates`
                          : ""}
                      </Text>
                    </View>
                    <Ionicons
                      name="chevron-forward"
                      size={18}
                      color={theme.secondary}
                    />
                  </Pressable>
                );
              })
          )}
        </ScrollView>
      )}

      <Modal
        visible={composerVisible}
        animationType="slide"
        onRequestClose={() => setComposerVisible(false)}
      >
        <SafeAreaView style={styles.modalSafe} edges={["top", "bottom"]}>
          <View style={styles.composerHeader}>
            <Pressable
              onPress={() => setComposerVisible(false)}
              style={styles.headerIcon}
              accessibilityLabel="Close status composer"
            >
              <Ionicons name="close" size={24} color={theme.text} />
            </Pressable>
            <Text style={styles.modalTitle}>New status</Text>
            <Pressable
              onPress={() => void publishStatus()}
              disabled={saving || preparingMedia}
              style={[
                styles.postButton,
                (saving || preparingMedia) && styles.disabledButton,
              ]}
            >
              {saving ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <Text style={styles.postButtonText}>
                  {preparingMedia ? "Preparing…" : "Post"}
                </Text>
              )}
            </Pressable>
          </View>
          {draftMedia ? (
            <View style={styles.draftPreview}>
              {draftMedia.kind === "image" ? (
                <Image source={{ uri: draftMedia.uri }} style={styles.previewImage} />
              ) : (
                <View style={styles.videoPlaceholder}>
                  <Ionicons name="videocam" size={36} color={theme.accent} />
                  <Text style={styles.videoLabel}>
                    {draftMedia.trimmed
                      ? "Trimmed to the first 15 seconds"
                      : "Video selected"}
                  </Text>
                </View>
              )}
              <Pressable
                style={styles.removeMedia}
                onPress={() => setDraftMedia(null)}
                accessibilityLabel="Remove selected media"
              >
                <Ionicons name="close-circle" size={26} color={theme.danger} />
              </Pressable>
            </View>
          ) : null}
          <TextInput
            value={draftText}
            onChangeText={setDraftText}
            placeholder={draftMedia ? "Add a caption…" : "Write a status…"}
            placeholderTextColor={theme.secondary}
            multiline
            maxLength={2000}
            style={styles.statusInput}
            textAlignVertical="top"
            accessibilityLabel="Status text"
          />
          <Text style={styles.characterCount}>{draftText.length}/2000</Text>
          {composerError ? <Text style={styles.errorText}>{composerError}</Text> : null}
          <View style={styles.mediaActions}>
            <Pressable
              onPress={() => void pickMedia("image")}
              style={styles.mediaButton}
              disabled={saving || preparingMedia}
            >
              <Ionicons name="image-outline" size={20} color={theme.accent} />
              <Text style={styles.mediaButtonText}>Photo</Text>
            </Pressable>
            <Pressable
              onPress={() => void pickMedia("video")}
              style={styles.mediaButton}
              disabled={saving || preparingMedia}
            >
              <Ionicons name="videocam-outline" size={20} color={theme.accent} />
              <Text style={styles.mediaButtonText}>Video</Text>
            </Pressable>
          </View>
          {preparingMedia ? (
            <View style={styles.preparingRow}>
              <ActivityIndicator size="small" color={theme.accent} />
              <Text style={styles.preparingText}>
                Trimming the video to 15 seconds…
              </Text>
            </View>
          ) : null}
          <Text style={styles.expiryHint}>Your status disappears after 24 hours.</Text>
        </SafeAreaView>
      </Modal>

      <Modal
        visible={Boolean(activeStatus)}
        animationType="fade"
        onRequestClose={closeStory}
      >
        <SafeAreaView style={styles.storySafe} edges={["top", "bottom"]}>
          {activeStatus ? (
            <>
              <View style={styles.progressRow}>
                {storyGroup?.statuses.map((status, index) => (
                  <View
                    key={status.id}
                    style={styles.progressTrack}
                  >
                    <Animated.View
                      style={[
                        styles.progressFill,
                        index < storyIndex
                          ? styles.progressComplete
                          : index === storyIndex
                            ? {
                                width: storyProgress.interpolate({
                                  inputRange: [0, 1],
                                  outputRange: ["0%", "100%"],
                                }),
                              }
                            : null,
                      ]}
                    />
                  </View>
                ))}
              </View>
              <View style={styles.storyHeader}>
                <Pressable
                  onPress={closeStory}
                  style={styles.headerIcon}
                  accessibilityLabel="Close status"
                >
                  <Ionicons name="chevron-back" size={25} color="#FFFFFF" />
                </Pressable>
                <StatusAvatar
                  name={storyGroup?.name ?? "User"}
                  avatar={storyGroup?.avatar}
                  theme={theme}
                  size={36}
                />
                <View style={styles.storyOwner}>
                  <Text style={styles.storyOwnerName} numberOfLines={1}>
                    {storyGroup?.name}
                  </Text>
                  <Text style={styles.storyTime}>
                    {formatTime(activeStatus.createdAt)}
                  </Text>
                </View>
                {isOwnStatus ? (
                  <Pressable
                    onPress={deleteActiveStatus}
                    style={styles.headerIcon}
                    accessibilityLabel="Delete status"
                  >
                    <Ionicons name="trash-outline" size={21} color="#FFFFFF" />
                  </Pressable>
                ) : null}
              </View>
              <View
                style={styles.storyContent}
                onTouchStart={handleStoryTouchStart}
                onTouchMove={handleStoryTouchMove}
                onTouchEnd={handleStoryTouchEnd}
                onTouchCancel={handleStoryTouchEnd}
              >
                <Pressable
                  onPress={() => handleStorySideTap(-1)}
                  style={styles.storySide}
                  accessibilityLabel="Previous status"
                />
                {activeStatus.kind === "text" ? (
                  <View style={styles.textStatus}>
                    <Text style={styles.textStatusText}>{activeStatus.text}</Text>
                  </View>
                ) : media?.statusId === activeStatus.id &&
                  media.kind === "image" ? (
                  <Image
                    source={{ uri: media.uri }}
                    style={[
                      styles.storyImage,
                      { transform: [{ scale: zoomScale }] },
                    ]}
                    resizeMode="contain"
                  />
                ) : media?.statusId === activeStatus.id &&
                  media.kind === "video" ? (
                  <StatusVideo
                    uri={media.uri}
                    isPaused={storyPaused}
                    onTogglePause={storyPaused ? resumeStory : pauseStory}
                  />
                ) : (
                  <ActivityIndicator color="#FFFFFF" />
                )}
                <Pressable
                  onPress={() => handleStorySideTap(1)}
                  style={styles.storySide}
                  accessibilityLabel="Next status"
                />
                {zoomScale > 1.01 ? (
                  <Pressable
                    onPress={() => setZoomScale(1)}
                    style={styles.zoomReset}
                    accessibilityLabel="Reset photo zoom"
                  >
                    <Text style={styles.zoomResetText}>Reset zoom</Text>
                  </Pressable>
                ) : null}
              </View>
              {activeStatus.text && activeStatus.kind !== "text" ? (
                <Text style={styles.storyCaption}>{activeStatus.text}</Text>
              ) : null}
              {isOwnStatus ? (
                <View
                  style={styles.viewerHandle}
                  onTouchStart={handleViewerTouchStart}
                  onTouchEnd={handleViewerTouchEnd}
                >
                  <Pressable onPress={() => void openViewers()} style={styles.viewerHandleButton}>
                    <Ionicons name="eye-outline" size={19} color="#FFFFFF" />
                    <Text style={styles.viewerCount}>
                      {activeStatus.viewerCount}{" "}
                      {activeStatus.viewerCount === 1 ? "view" : "views"}
                    </Text>
                    <Text style={styles.swipeHint}>Swipe up to see viewers</Text>
                  </Pressable>
                </View>
              ) : null}
              {showViewers ? (
                <View style={styles.viewersSheet}>
                  <View style={styles.sheetHandle} />
                  <View style={styles.viewersHeader}>
                    <Text style={styles.viewersTitle}>
                      Viewers ({activeStatus.viewerCount})
                    </Text>
                    <Pressable
                      onPress={() => {
                        setShowViewers(false);
                        resumeStory();
                      }}
                      accessibilityLabel="Close viewers"
                    >
                      <Ionicons name="close" size={22} color={theme.text} />
                    </Pressable>
                  </View>
                  {viewersLoading ? (
                    <ActivityIndicator color={theme.accent} style={styles.sheetLoader} />
                  ) : viewersError ? (
                    <Text style={styles.errorText}>{viewersError}</Text>
                  ) : viewers.length === 0 ? (
                    <Text style={styles.emptyText}>No one has viewed this update yet.</Text>
                  ) : (
                    <ScrollView style={styles.viewerList}>
                      {viewers.map((viewer) => (
                        <View key={viewer.userId} style={styles.viewerRow}>
                          <StatusAvatar
                            name={viewer.name}
                            avatar={viewer.avatar}
                            theme={theme}
                            size={38}
                          />
                          <Text style={styles.viewerName} numberOfLines={1}>
                            {viewer.name}
                          </Text>
                          <Text style={styles.viewerTime}>
                            {formatTime(viewer.viewedAt)}
                          </Text>
                        </View>
                      ))}
                    </ScrollView>
                  )}
                </View>
              ) : null}
              {confirmDelete ? (
                <View style={styles.confirmOverlay}>
                  <View style={styles.confirmCard}>
                    <Text style={styles.confirmTitle}>Delete this status?</Text>
                    <Text style={styles.confirmText}>
                      It will be removed for everyone immediately.
                    </Text>
                    {deleteError ? (
                      <Text style={styles.deleteError}>{deleteError}</Text>
                    ) : null}
                    <View style={styles.confirmActions}>
                      <Pressable
                        onPress={() => {
                          setConfirmDelete(false);
                          resumeStory();
                        }}
                        style={styles.cancelDeleteButton}
                      >
                        <Text style={styles.cancelDeleteText}>Cancel</Text>
                      </Pressable>
                      <Pressable
                        onPress={() => void confirmDeleteStatus()}
                        style={styles.confirmDeleteButton}
                      >
                        <Text style={styles.confirmDeleteText}>Delete</Text>
                      </Pressable>
                    </View>
                  </View>
                </View>
              ) : null}
            </>
          ) : null}
        </SafeAreaView>
      </Modal>
    </View>
  );
}

function StatusAvatar({
  name,
  avatar,
  theme,
  size,
  highlighted = false,
}: {
  name: string;
  avatar?: string | null;
  theme: (typeof palette)["light"];
  size: number;
  highlighted?: boolean;
}) {
  const styles = useMemo(() => createStyles(theme), [theme]);
  return (
    <View
      style={[
        styles.avatarRing,
        { width: size, height: size, borderRadius: size / 2 },
        highlighted && styles.highlightedRing,
      ]}
    >
      {avatar ? (
        <Image
          source={{ uri: avatar }}
          style={{
            width: size - 6,
            height: size - 6,
            borderRadius: (size - 6) / 2,
          }}
        />
      ) : (
        <View
          style={[
            styles.avatarFallback,
            {
              width: size - 6,
              height: size - 6,
              borderRadius: (size - 6) / 2,
            },
          ]}
        >
          <Text style={[styles.avatarLetter, { fontSize: Math.round(size * 0.34) }]}>
            {name.trim().charAt(0).toUpperCase() || "?"}
          </Text>
        </View>
      )}
    </View>
  );
}

function StatusVideo({
  uri,
  isPaused,
  onTogglePause,
}: {
  uri: string;
  isPaused: boolean;
  onTogglePause: () => void;
}) {
  const player = useVideoPlayer(uri, (videoPlayer) => {
    videoPlayer.loop = true;
    if (!isPaused) videoPlayer.play();
  });
  useEffect(() => {
    if (isPaused) player.pause();
    else player.play();
  }, [isPaused, player]);
  const { isPlaying } = useEvent(player, "playingChange", {
    isPlaying: player.playing,
  });
  return (
    <View style={videoStyles.container}>
      <VideoView
        style={StyleSheet.absoluteFill}
        player={player}
        contentFit="contain"
      />
      <Pressable
        style={videoStyles.toggle}
        onPress={onTogglePause}
        accessibilityRole="button"
        accessibilityLabel={isPlaying ? "Pause status video" : "Play status video"}
      >
        <Ionicons
          name={isPlaying ? "pause" : "play"}
          size={30}
          color="#FFFFFF"
        />
      </Pressable>
    </View>
  );
}

const videoStyles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
  },
  toggle: {
    width: 58,
    height: 58,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 29,
    backgroundColor: "#00000077",
  },
});

function formatTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      });
}

function createStyles(theme: (typeof palette)["light"]) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.background },
    list: { flexGrow: 1, paddingHorizontal: 16, paddingBottom: 18 },
    offlineNotice: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 16,
      paddingVertical: 10,
      backgroundColor: theme.surface,
    },
    offlineText: { flex: 1, color: theme.secondary, fontSize: 12 },
    errorBox: {
      margin: 12,
      padding: 12,
      borderRadius: 12,
      backgroundColor: theme.surface,
      gap: 7,
    },
    errorText: { color: theme.danger, fontSize: 12 },
    retryText: { color: theme.accent, fontSize: 12, fontWeight: "700" },
    loader: { marginTop: 32 },
    sectionTitle: {
      marginTop: 14,
      marginBottom: 10,
      color: theme.secondary,
      fontSize: 12,
      fontWeight: "800",
      textTransform: "uppercase",
      letterSpacing: 0.7,
    },
    recentTitle: {
      paddingTop: 16,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.border,
    },
    myStatusRow: {
      minHeight: 70,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
    },
    avatarWrap: { position: "relative" },
    addBadge: {
      position: "absolute",
      right: -1,
      bottom: 0,
      width: 21,
      height: 21,
      borderRadius: 11,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.accent,
      borderWidth: 2,
      borderColor: theme.background,
    },
    myStatusDetails: { flex: 1 },
    ownerName: { color: theme.text, fontSize: 14, fontWeight: "700" },
    ownerSubtitle: { color: theme.secondary, fontSize: 11, marginTop: 4 },
    viewOwnButton: {
      paddingVertical: 8,
      paddingHorizontal: 13,
      borderRadius: 16,
      backgroundColor: theme.surface,
    },
    viewOwnText: { color: theme.accent, fontSize: 12, fontWeight: "700" },
    empty: {
      minHeight: 170,
      alignItems: "center",
      justifyContent: "center",
      gap: 10,
    },
    emptyText: { color: theme.secondary, fontSize: 12, textAlign: "center" },
    statusRow: {
      minHeight: 70,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.border,
    },
    statusDetails: { flex: 1 },
    avatarRing: {
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 2,
      borderColor: theme.border,
    },
    highlightedRing: { borderColor: theme.accent },
    avatarFallback: {
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.accent + "22",
    },
    avatarLetter: { color: theme.accent, fontWeight: "800" },
    modalSafe: { flex: 1, backgroundColor: theme.background },
    composerHeader: {
      minHeight: 56,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 14,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.border,
    },
    headerIcon: {
      width: 40,
      height: 40,
      alignItems: "center",
      justifyContent: "center",
    },
    modalTitle: { flex: 1, color: theme.text, fontSize: 17, fontWeight: "800" },
    postButton: {
      minWidth: 62,
      height: 36,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 12,
      borderRadius: 18,
      backgroundColor: theme.accent,
    },
    disabledButton: { opacity: 0.6 },
    postButtonText: { color: "#FFFFFF", fontSize: 13, fontWeight: "800" },
    draftPreview: {
      height: 240,
      margin: 16,
      overflow: "hidden",
      borderRadius: 14,
      backgroundColor: theme.surface,
    },
    previewImage: { width: "100%", height: "100%", resizeMode: "contain" },
    videoPlaceholder: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
    },
    videoLabel: { color: theme.secondary, fontSize: 13 },
    removeMedia: { position: "absolute", right: 8, top: 8 },
    statusInput: {
      minHeight: 170,
      marginHorizontal: 16,
      marginTop: 18,
      padding: 15,
      borderRadius: 14,
      color: theme.text,
      backgroundColor: theme.surface,
      fontSize: 17,
      lineHeight: 24,
    },
    characterCount: {
      alignSelf: "flex-end",
      marginHorizontal: 18,
      marginTop: 6,
      color: theme.secondary,
      fontSize: 11,
    },
    mediaActions: {
      flexDirection: "row",
      gap: 12,
      paddingHorizontal: 16,
      paddingTop: 18,
    },
    mediaButton: {
      minHeight: 42,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 14,
      borderRadius: 22,
      backgroundColor: theme.surface,
    },
    mediaButtonText: { color: theme.text, fontSize: 12, fontWeight: "700" },
    preparingRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      marginTop: 16,
    },
    preparingText: { color: theme.secondary, fontSize: 11 },
    expiryHint: {
      marginTop: 16,
      color: theme.secondary,
      fontSize: 11,
      textAlign: "center",
    },
    storySafe: { flex: 1, backgroundColor: "#050806" },
    progressRow: {
      flexDirection: "row",
      gap: 4,
      paddingHorizontal: 10,
      paddingTop: 6,
    },
    progressTrack: {
      height: 3,
      flex: 1,
      borderRadius: 2,
      backgroundColor: "#FFFFFF55",
      overflow: "hidden",
    },
    progressFill: {
      height: "100%",
      borderRadius: 2,
      backgroundColor: "#FFFFFF",
    },
    progressComplete: { width: "100%" },
    storyHeader: {
      height: 56,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 8,
    },
    storyOwner: { flex: 1 },
    storyOwnerName: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" },
    storyTime: { color: "#FFFFFFAA", fontSize: 10, marginTop: 2 },
    storyContent: {
      flex: 1,
      flexDirection: "row",
      alignItems: "stretch",
      justifyContent: "center",
      minHeight: 0,
      overflow: "hidden",
    },
    storySide: { width: "12%", zIndex: 2 },
    zoomReset: {
      position: "absolute",
      top: 12,
      right: 12,
      zIndex: 3,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 16,
      backgroundColor: "#00000099",
    },
    zoomResetText: { color: "#FFFFFF", fontSize: 12, fontWeight: "600" },
    storyImage: {
      ...StyleSheet.absoluteFill,
      width: "100%",
      height: "100%",
    },
    textStatus: {
      flex: 1,
      marginHorizontal: 8,
      alignItems: "center",
      justifyContent: "center",
      padding: 28,
      borderRadius: 14,
      backgroundColor: "#173B2A",
    },
    textStatusText: {
      color: "#FFFFFF",
      fontSize: 25,
      lineHeight: 34,
      fontWeight: "700",
      textAlign: "center",
    },
    storyCaption: {
      paddingHorizontal: 24,
      paddingVertical: 10,
      color: "#FFFFFF",
      fontSize: 14,
      textAlign: "center",
    },
    viewerHandle: {
      minHeight: 54,
      alignItems: "center",
      justifyContent: "center",
    },
    viewerHandleButton: {
      width: "100%",
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      paddingVertical: 10,
    },
    viewerCount: { color: "#FFFFFF", fontSize: 12, fontWeight: "700" },
    swipeHint: { color: "#FFFFFFAA", fontSize: 10 },
    viewersSheet: {
      position: "absolute",
      left: 0,
      right: 0,
      bottom: 0,
      maxHeight: "65%",
      minHeight: 220,
      paddingHorizontal: 16,
      paddingTop: 8,
      paddingBottom: 20,
      borderTopLeftRadius: 18,
      borderTopRightRadius: 18,
      backgroundColor: theme.background,
    },
    sheetHandle: {
      alignSelf: "center",
      width: 38,
      height: 4,
      marginBottom: 12,
      borderRadius: 2,
      backgroundColor: theme.border,
    },
    viewersHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingBottom: 10,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.border,
    },
    viewersTitle: { color: theme.text, fontSize: 15, fontWeight: "800" },
    sheetLoader: { marginTop: 26 },
    viewerList: { flexGrow: 0 },
    viewerRow: {
      minHeight: 54,
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.border,
    },
    viewerName: { flex: 1, color: theme.text, fontSize: 13, fontWeight: "600" },
    viewerTime: { color: theme.secondary, fontSize: 10 },
    confirmOverlay: {
      ...StyleSheet.absoluteFill,
      alignItems: "center",
      justifyContent: "center",
      padding: 24,
      backgroundColor: "#00000099",
    },
    confirmCard: {
      width: "100%",
      maxWidth: 340,
      padding: 20,
      borderRadius: 16,
      backgroundColor: theme.background,
    },
    confirmTitle: { color: theme.text, fontSize: 16, fontWeight: "800" },
    confirmText: { marginTop: 8, color: theme.secondary, fontSize: 13 },
    deleteError: { marginTop: 10, color: theme.danger, fontSize: 12 },
    confirmActions: {
      flexDirection: "row",
      justifyContent: "flex-end",
      gap: 10,
      marginTop: 20,
    },
    cancelDeleteButton: {
      paddingHorizontal: 14,
      paddingVertical: 9,
      borderRadius: 20,
      backgroundColor: theme.surface,
    },
    cancelDeleteText: { color: theme.text, fontSize: 12, fontWeight: "700" },
    confirmDeleteButton: {
      paddingHorizontal: 16,
      paddingVertical: 9,
      borderRadius: 20,
      backgroundColor: theme.danger,
    },
    confirmDeleteText: { color: "#FFFFFF", fontSize: 12, fontWeight: "800" },
  });
}
