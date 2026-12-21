import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  useColorScheme,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { Socket } from "socket.io-client";
import { ScaledText as Text } from "./ScaledText";
import { useTheme } from "../context/ThemeContext";
import {
  getCallHistory,
  type CallHistoryEntry,
} from "../services/service";
import type { User } from "../types/chat";

type Props = {
  socket: Socket | null;
  connected: boolean;
  users: User[];
  onCallUser?: (user: User, mode: "audio" | "video") => void;
};

type Filter = "all" | "missed" | "outgoing" | "incoming";

const colors = {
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

export default function CallHistoryTab({
  socket,
  connected,
  users,
  onCallUser,
}: Props) {
  const systemScheme = useColorScheme();
  const { appTheme } = useTheme();
  const isDark =
    appTheme === "system" ? systemScheme === "dark" : appTheme === "dark";
  const theme = isDark ? colors.dark : colors.light;
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [calls, setCalls] = useState<CallHistoryEntry[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const loadCalls = useCallback(async () => {
    if (!socket || !connected) {
      setLoading(false);
      return;
    }
    const result = await getCallHistory(socket);
    if (!result.ok) throw new Error(result.error);
    setCalls(result.calls);
    setError("");
    setLoading(false);
  }, [connected, socket]);

  useEffect(() => {
    let active = true;
    if (!socket || !connected) return;
    const refresh = () => {
      void loadCalls().catch((loadError: unknown) => {
        console.error("[call-history] Could not load calls:", loadError);
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Could not load call history.",
          );
          setLoading(false);
        }
      });
    };
    socket.on("call:ended", refresh);
    socket.on("call:rejected", refresh);
    refresh();
    return () => {
      active = false;
      socket.off("call:ended", refresh);
      socket.off("call:rejected", refresh);
    };
  }, [connected, loadCalls, socket]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadCalls();
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Could not refresh call history.",
      );
    } finally {
      setRefreshing(false);
    }
  }, [loadCalls]);

  const visibleCalls = calls.filter((call) => {
    if (filter === "outgoing") return call.direction === "outgoing";
    if (filter === "incoming") return call.direction === "incoming";
    if (filter === "missed") {
      return (
        call.status === "missed" ||
        (call.status === "rejected" && call.direction === "incoming")
      );
    }
    return true;
  });

  return (
    <View style={styles.container}>
      <View style={styles.filters}>
        {(
          [
            ["all", "All"],
            ["missed", "Missed"],
            ["outgoing", "Dialled"],
            ["incoming", "Received"],
          ] as const
        ).map(([key, label]) => {
          const selected = filter === key;
          return (
            <Pressable
              key={key}
              onPress={() => setFilter(key)}
              style={[styles.filterButton, selected && styles.selectedFilter]}
              accessibilityRole="button"
              accessibilityState={{ selected }}
            >
              <Text
                style={[
                  styles.filterText,
                  selected && styles.selectedFilterText,
                ]}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {error ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable onPress={() => void refresh()}>
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      ) : null}

      {!connected ? (
        <View style={styles.empty}>
          <Ionicons name="cloud-offline-outline" size={30} color={theme.secondary} />
          <Text style={styles.emptyText}>Connect to load call history.</Text>
        </View>
      ) : loading ? (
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
          {visibleCalls.length === 0 ? (
            <View style={styles.empty}>
              <Ionicons name="call-outline" size={30} color={theme.secondary} />
              <Text style={styles.emptyText}>No calls in this list yet.</Text>
            </View>
          ) : (
            visibleCalls.map((call) => {
              const peer = users.find((user) => user.id === call.peerId);
              const missed =
                call.status === "missed" ||
                (call.status === "rejected" && call.direction === "incoming");
              const statusLabel = missed
                ? "Missed call"
                : call.direction === "outgoing"
                  ? call.status === "completed"
                    ? `Dialled · ${formatDuration(call.durationSeconds)}`
                    : "Dialled"
                  : call.status === "completed"
                    ? `Received · ${formatDuration(call.durationSeconds)}`
                    : "Received";
              return (
                <View key={call.id} style={styles.callRow}>
                  <View style={styles.avatar}>
                    <Text style={styles.avatarText}>
                      {(peer?.name ?? call.peerName).trim().charAt(0).toUpperCase() ||
                        "?"}
                    </Text>
                  </View>
                  <View style={styles.callDetails}>
                    <Text style={styles.peerName} numberOfLines={1}>
                      {peer?.name ?? call.peerName}
                    </Text>
                    <View style={styles.callMeta}>
                      <Ionicons
                        name={
                          call.direction === "outgoing"
                            ? "arrow-up-outline"
                            : "arrow-down-outline"
                        }
                        size={14}
                        color={missed ? theme.danger : theme.accent}
                      />
                      <Text
                        style={[
                          styles.callStatus,
                          missed && styles.missedStatus,
                        ]}
                        numberOfLines={1}
                      >
                        {statusLabel} · {formatTime(call.occurredAt)}
                      </Text>
                    </View>
                  </View>
                  <Pressable
                    disabled={!peer || !onCallUser}
                    onPress={() => peer && onCallUser?.(peer, call.mode)}
                    accessibilityRole="button"
                    accessibilityLabel={`Call ${peer?.name ?? call.peerName} by ${call.mode}`}
                    style={styles.callBackButton}
                  >
                    <Ionicons
                      name={call.mode === "video" ? "videocam-outline" : "call-outline"}
                      size={20}
                      color={theme.accent}
                    />
                  </Pressable>
                </View>
              );
            })
          )}
        </ScrollView>
      )}
    </View>
  );
}

function formatTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function formatDuration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return minutes > 0 ? `${minutes}:${String(remainder).padStart(2, "0")}` : `${remainder}s`;
}

function createStyles(theme: (typeof colors)["light"]) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.background },
    filters: {
      flexDirection: "row",
      gap: 7,
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.border,
    },
    filterButton: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 18,
      backgroundColor: theme.surface,
    },
    selectedFilter: { backgroundColor: theme.accent },
    filterText: { color: theme.secondary, fontSize: 12, fontWeight: "700" },
    selectedFilterText: { color: "#FFFFFF" },
    list: { flexGrow: 1, paddingHorizontal: 14, paddingBottom: 8 },
    loader: { marginTop: 32 },
    empty: {
      flex: 1,
      minHeight: 180,
      alignItems: "center",
      justifyContent: "center",
      gap: 10,
    },
    emptyText: { color: theme.secondary, fontSize: 13, textAlign: "center" },
    errorBox: {
      margin: 12,
      padding: 12,
      borderRadius: 12,
      backgroundColor: theme.surface,
      gap: 7,
    },
    errorText: { color: theme.danger, fontSize: 12 },
    retryText: { color: theme.accent, fontSize: 12, fontWeight: "700" },
    callRow: {
      minHeight: 70,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.border,
    },
    avatar: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.accent + "22",
    },
    avatarText: { color: theme.accent, fontSize: 16, fontWeight: "800" },
    callDetails: { flex: 1, minWidth: 0, gap: 4 },
    peerName: { color: theme.text, fontSize: 14, fontWeight: "700" },
    callMeta: { flexDirection: "row", alignItems: "center", gap: 4 },
    callStatus: { flex: 1, color: theme.secondary, fontSize: 11 },
    missedStatus: { color: theme.danger },
    callBackButton: {
      width: 40,
      height: 40,
      alignItems: "center",
      justifyContent: "center",
    },
  });
}
