import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  StyleSheet,
  TouchableOpacity,
  View,
  useColorScheme,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { ScaledText as Text } from "../ScaledText";

import { useTheme } from "../../context/ThemeContext";
import type { GameCompletionDraft } from "../../types/history";

type Props = {
  onBack: () => void;
  onGameComplete?: (result: GameCompletionDraft) => void;
};

type RaceStatus = "ready" | "running" | "over";
type TrafficCar = { id: number; lane: number; y: number; color: string };

const LANE_COUNT = 3;
const PLAYER_Y = 82;
const TRAFFIC_COLORS = ["#F97316", "#3B82F6", "#A855F7", "#F43F5E"];

const themes = {
  light: {
    background: "#F6F9F7",
    surface: "#FFFFFF",
    text: "#173B29",
    secondaryText: "#718078",
    accent: "#168553",
    border: "#E2EAE4",
    road: "#30383D",
    roadEdge: "#E9B949",
    lane: "rgba(255,255,255,0.42)",
    playerCar: "#33D17A",
    overlay: "rgba(12, 19, 16, 0.78)",
  },
  dark: {
    background: "#101713",
    surface: "#151F19",
    text: "#E8F2EB",
    secondaryText: "#A4B3A8",
    accent: "#63D995",
    border: "#29372E",
    road: "#20282D",
    roadEdge: "#E9B949",
    lane: "rgba(255,255,255,0.4)",
    playerCar: "#63D995",
    overlay: "rgba(0, 0, 0, 0.72)",
  },
};

type ThemeColors = typeof themes.light;

export default function CarRacingGame({ onBack, onGameComplete }: Props) {
  const systemColorScheme = useColorScheme();
  const { appTheme } = useTheme();
  const isDark =
    appTheme === "system" ? systemColorScheme === "dark" : appTheme === "dark";
  const theme: ThemeColors = isDark ? themes.dark : themes.light;
  const styles = useMemo(() => createStyles(theme), [theme]);

  const [status, setStatus] = useState<RaceStatus>("ready");
  const [playerLane, setPlayerLane] = useState(1);
  const [traffic, setTraffic] = useState<TrafficCar[]>([]);
  const [score, setScore] = useState(0);

  const statusRef = useRef<RaceStatus>("ready");
  const laneRef = useRef(1);
  const trafficRef = useRef<TrafficCar[]>([]);
  const scoreRef = useRef(0);
  const tickRef = useRef(0);
  const nextCarIdRef = useRef(0);
  const completionSentRef = useRef(false);

  const finishRace = useCallback(() => {
    if (completionSentRef.current) return;
    completionSentRef.current = true;
    statusRef.current = "over";
    setStatus("over");
    const finalScore = scoreRef.current;
    onGameComplete?.({
      gameKey: "car-race",
      score: finalScore,
      result: "over",
      details: { distance: finalScore, carsDodged: Math.floor(finalScore / 10) },
    });
  }, [onGameComplete]);

  useEffect(() => {
    if (status !== "running") return;
    const timer = setInterval(() => {
      if (statusRef.current !== "running") return;
      tickRef.current += 1;
      const speed = Math.min(7, 3.5 + scoreRef.current / 180);
      let next = trafficRef.current.map((car) => ({
        ...car,
        y: car.y + speed,
      }));

      const collision = next.some(
        (car) => car.lane === laneRef.current && car.y >= PLAYER_Y - 9 && car.y <= PLAYER_Y + 2,
      );
      if (collision) {
        trafficRef.current = next;
        setTraffic(next);
        finishRace();
        return;
      }

      const passed = next.filter((car) => car.y > 105).length;
      next = next.filter((car) => car.y <= 105);
      if (tickRef.current % 9 === 0) {
        const lane = Math.floor(Math.random() * LANE_COUNT);
        next.push({
          id: nextCarIdRef.current++,
          lane,
          y: -12,
          color: TRAFFIC_COLORS[Math.floor(Math.random() * TRAFFIC_COLORS.length)],
        });
      }

      if (passed > 0) {
        scoreRef.current += passed * 10;
        setScore(scoreRef.current);
      }
      trafficRef.current = next;
      setTraffic(next);
    }, 100);

    return () => clearInterval(timer);
  }, [finishRace, status]);

  const startRace = () => {
    const initial: TrafficCar[] = [
      {
        id: nextCarIdRef.current++,
        lane: Math.floor(Math.random() * LANE_COUNT),
        y: -15,
        color: TRAFFIC_COLORS[0],
      },
    ];
    statusRef.current = "running";
    laneRef.current = 1;
    trafficRef.current = initial;
    scoreRef.current = 0;
    tickRef.current = 0;
    completionSentRef.current = false;
    setStatus("running");
    setPlayerLane(1);
    setTraffic(initial);
    setScore(0);
  };

  const movePlayer = (direction: -1 | 1) => {
    if (statusRef.current !== "running") return;
    const nextLane = Math.max(0, Math.min(LANE_COUNT - 1, laneRef.current + direction));
    laneRef.current = nextLane;
    setPlayerLane(nextLane);
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top", "left", "right", "bottom"]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={onBack} style={styles.headerButton}>
          <Ionicons name="arrow-back" size={23} color={theme.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Car Racing</Text>
        <View style={styles.headerButton} />
      </View>

      <View style={styles.content}>
        <View style={styles.scorePanel}>
          <View>
            <Text style={styles.scoreCaption}>DISTANCE</Text>
            <Text style={styles.scoreValue}>{score} m</Text>
          </View>
          <View style={styles.statusChip}>
            <View
              style={[
                styles.statusDot,
                status === "running" && styles.statusDotActive,
              ]}
            />
            <Text style={styles.statusText}>
              {status === "running" ? "Racing" : status === "over" ? "Finished" : "Ready"}
            </Text>
          </View>
        </View>

        <View style={styles.roadStage}>
          <View style={styles.road}>
            <View style={[styles.roadBorder, styles.leftRoadBorder]} />
            <View style={[styles.roadBorder, styles.rightRoadBorder]} />
            <View style={[styles.laneLine, { left: "33.33%" }]} />
            <View style={[styles.laneLine, { left: "66.66%" }]} />

            {traffic.map((car) => (
              <View
                key={car.id}
                style={[
                  styles.car,
                  {
                    left: `${((car.lane + 0.5) / LANE_COUNT) * 100}%`,
                    top: `${car.y}%`,
                    transform: [{ translateX: -16 }],
                    backgroundColor: car.color,
                  },
                ]}
              >
                <Ionicons name="car-sport" size={23} color="#FFFFFF" />
              </View>
            ))}

            {status === "running" && (
              <View
                style={[
                  styles.playerCar,
                  {
                    left: `${((playerLane + 0.5) / LANE_COUNT) * 100}%`,
                    top: `${PLAYER_Y}%`,
                    transform: [{ translateX: -17 }],
                  },
                ]}
              >
                <Ionicons name="car-sport" size={25} color="#102119" />
              </View>
            )}

            {status !== "running" && (
              <View style={[styles.overlay, { backgroundColor: theme.overlay }]}>
                <View style={styles.overlayCard}>
                  <Ionicons
                    name={status === "over" ? "trophy-outline" : "speedometer-outline"}
                    size={34}
                    color={theme.accent}
                  />
                  <Text style={styles.overlayTitle}>
                    {status === "over" ? "Race complete" : "Ready to race?"}
                  </Text>
                  <Text style={styles.overlayDescription}>
                    {status === "over"
                      ? `You travelled ${score} metres.`
                      : "Switch lanes to avoid traffic and keep moving."}
                  </Text>
                  <TouchableOpacity onPress={startRace} style={styles.startButton}>
                    <Text style={styles.startButtonText}>
                      {status === "over" ? "Race again" : "Start race"}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </View>
        </View>

        <View style={styles.controls}>
          <Text style={styles.controlHint}>Tap to change lanes</Text>
          <View style={styles.controlRow}>
            <TouchableOpacity
              style={styles.directionButton}
              onPress={() => movePlayer(-1)}
              disabled={status !== "running" || playerLane === 0}
              accessibilityRole="button"
              accessibilityLabel="Move car left"
            >
              <Ionicons name="arrow-back" size={25} color={theme.text} />
            </TouchableOpacity>
            <View style={styles.laneIndicator}>
              <Text style={styles.laneIndicatorText}>
                Lane {playerLane + 1} of {LANE_COUNT}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.directionButton}
              onPress={() => movePlayer(1)}
              disabled={status !== "running" || playerLane === LANE_COUNT - 1}
              accessibilityRole="button"
              accessibilityLabel="Move car right"
            >
              <Ionicons name="arrow-forward" size={25} color={theme.text} />
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </SafeAreaView>
  );
}

function createStyles(theme: ThemeColors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: theme.background },
    header: {
      minHeight: 56,
      paddingHorizontal: 14,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.border,
    },
    headerButton: {
      width: 42,
      height: 42,
      alignItems: "center",
      justifyContent: "center",
    },
    headerTitle: { color: theme.text, fontSize: 18, fontWeight: "800" },
    content: { flex: 1, padding: 18, gap: 12 },
    scorePanel: {
      minHeight: 62,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 14,
      borderRadius: 14,
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.border,
    },
    scoreCaption: {
      color: theme.secondaryText,
      fontSize: 10,
      fontWeight: "800",
      letterSpacing: 0.8,
    },
    scoreValue: { color: theme.text, fontSize: 22, fontWeight: "800" },
    statusChip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 7,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 20,
      backgroundColor: theme.background,
    },
    statusDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: theme.secondaryText,
    },
    statusDotActive: { backgroundColor: theme.accent },
    statusText: { color: theme.text, fontSize: 11, fontWeight: "700" },
    roadStage: { flex: 1, minHeight: 220, alignItems: "center" },
    road: {
      width: "84%",
      maxWidth: 360,
      height: "100%",
      minHeight: 220,
      position: "relative",
      overflow: "hidden",
      backgroundColor: theme.road,
      borderRadius: 18,
    },
    roadBorder: {
      position: "absolute",
      top: 0,
      bottom: 0,
      width: 4,
      backgroundColor: theme.roadEdge,
    },
    leftRoadBorder: { left: 0 },
    rightRoadBorder: { right: 0 },
    laneLine: {
      position: "absolute",
      top: 0,
      bottom: 0,
      borderLeftWidth: 2,
      borderStyle: "dashed",
      borderColor: theme.lane,
    },
    car: {
      width: 32,
      height: 46,
      position: "absolute",
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 9,
      borderWidth: 1,
      borderColor: "rgba(255,255,255,0.7)",
    },
    playerCar: {
      width: 34,
      height: 50,
      position: "absolute",
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 10,
      backgroundColor: theme.playerCar,
      borderWidth: 2,
      borderColor: "#FFFFFF",
      elevation: 3,
    },
    overlay: {
      ...StyleSheet.absoluteFill,
      alignItems: "center",
      justifyContent: "center",
      padding: 18,
    },
    overlayCard: {
      width: "100%",
      maxWidth: 280,
      alignItems: "center",
      gap: 10,
      padding: 20,
      borderRadius: 18,
      backgroundColor: theme.surface,
    },
    overlayTitle: { color: theme.text, fontSize: 19, fontWeight: "800" },
    overlayDescription: {
      color: theme.secondaryText,
      fontSize: 13,
      lineHeight: 19,
      textAlign: "center",
    },
    startButton: {
      minHeight: 44,
      minWidth: 130,
      alignItems: "center",
      justifyContent: "center",
      marginTop: 4,
      paddingHorizontal: 18,
      borderRadius: 12,
      backgroundColor: theme.accent,
    },
    startButtonText: { color: "#FFFFFF", fontSize: 14, fontWeight: "800" },
    controls: { alignItems: "center", gap: 8 },
    controlHint: { color: theme.secondaryText, fontSize: 11 },
    controlRow: {
      width: "100%",
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 12,
    },
    directionButton: {
      width: 56,
      height: 48,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 14,
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.border,
    },
    laneIndicator: {
      minWidth: 112,
      alignItems: "center",
    },
    laneIndicatorText: { color: theme.text, fontSize: 13, fontWeight: "700" },
  });
}
