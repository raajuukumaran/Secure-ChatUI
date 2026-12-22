import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  Easing,
  StyleSheet,
  TouchableOpacity,
  View,
  useColorScheme,
  type GestureResponderEvent,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { ScaledText as Text } from "../ScaledText";
import { useAudioPlayer } from "expo-audio";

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
  const [soundEnabled, setSoundEnabled] = useState(true);

  const statusRef = useRef<RaceStatus>("ready");
  const laneRef = useRef(1);
  const trafficRef = useRef<TrafficCar[]>([]);
  const scoreRef = useRef(0);
  const tickRef = useRef(0);
  const nextCarIdRef = useRef(0);
  const completionSentRef = useRef(false);
  const roadSizeRef = useRef(1);
  const swipeLastXRef = useRef<number | null>(null);
  const [roadMotion] = useState(() => new Animated.Value(0));
  const [steeringTilt] = useState(() => new Animated.Value(0));
  const [collisionShake] = useState(() => new Animated.Value(0));
  const enginePlayer = useAudioPlayer(
    require("../../../assets/audio/car-engine.wav"),
  );
  const lanePlayer = useAudioPlayer(
    require("../../../assets/audio/lane-change.wav"),
  );
  const crashPlayer = useAudioPlayer(
    require("../../../assets/audio/car-crash.wav"),
  );
  const speedLevel = Math.min(6, 1 + Math.floor(score / 100));

  const finishRace = useCallback(() => {
    if (completionSentRef.current) return;
    completionSentRef.current = true;
    statusRef.current = "over";
    setStatus("over");
    if (soundEnabled) {
      crashPlayer.seekTo(0);
      crashPlayer.play();
    }
    Animated.sequence([
      Animated.timing(collisionShake, {
        toValue: 1,
        duration: 55,
        useNativeDriver: true,
      }),
      Animated.timing(collisionShake, {
        toValue: -1,
        duration: 75,
        useNativeDriver: true,
      }),
      Animated.timing(collisionShake, {
        toValue: 0,
        duration: 80,
        useNativeDriver: true,
      }),
    ]).start();
    const finalScore = scoreRef.current;
    onGameComplete?.({
      gameKey: "car-race",
      score: finalScore,
      result: "over",
      details: { distance: finalScore, carsDodged: Math.floor(finalScore / 10) },
    });
  }, [collisionShake, crashPlayer, onGameComplete, soundEnabled]);

  useEffect(() => {
    // AudioPlayer properties are mutable by design; this configures its loop.
    // eslint-disable-next-line react-hooks/immutability
    enginePlayer.loop = true;
    if (status === "running" && soundEnabled) enginePlayer.play();
    else enginePlayer.pause();

    return () => enginePlayer.pause();
  }, [enginePlayer, soundEnabled, status]);

  useEffect(() => {
    if (status !== "running") return;
    roadMotion.setValue(0);
    const animation = Animated.loop(
      Animated.timing(roadMotion, {
        toValue: 1,
        duration: Math.max(240, 680 - speedLevel * 65),
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    animation.start();
    return () => animation.stop();
  }, [roadMotion, speedLevel, status]);

  useEffect(() => {
    if (status !== "running") return;
    const timer = setInterval(() => {
      if (statusRef.current !== "running") return;
      tickRef.current += 1;
      const currentLevel = Math.min(6, 1 + Math.floor(scoreRef.current / 100));
      const speed = 3.5 + (currentLevel - 1) * 0.7;
      const spawnInterval = Math.max(4, 10 - currentLevel);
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
      if (tickRef.current % spawnInterval === 0) {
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
    if (nextLane === laneRef.current) return;
    laneRef.current = nextLane;
    setPlayerLane(nextLane);
    if (soundEnabled) {
      lanePlayer.seekTo(0);
      lanePlayer.play();
    }
    steeringTilt.stopAnimation();
    steeringTilt.setValue(direction);
    Animated.spring(steeringTilt, {
      toValue: 0,
      damping: 7,
      stiffness: 150,
      useNativeDriver: true,
    }).start();
  };

  const shouldCaptureRoadTouch = () => statusRef.current === "running";
  const onRoadTouchGrant = (event: GestureResponderEvent) => {
    swipeLastXRef.current = event.nativeEvent.pageX;
  };
  const onRoadTouchMove = (event: GestureResponderEvent) => {
    const lastX = swipeLastXRef.current;
    const currentX = event.nativeEvent.pageX;
    if (lastX === null || statusRef.current !== "running") return;

    const delta = currentX - lastX;
    const stepDistance = Math.max(16, roadSizeRef.current * 0.06);
    const steps = Math.min(
      LANE_COUNT - 1,
      Math.floor(Math.abs(delta) / stepDistance),
    );
    if (steps === 0) return;

    const direction: -1 | 1 = delta < 0 ? -1 : 1;
    for (let step = 0; step < steps; step += 1) {
      movePlayer(direction);
    }
    swipeLastXRef.current = lastX + direction * steps * stepDistance;
  };
  const onRoadTouchRelease = (event: GestureResponderEvent) => {
    onRoadTouchMove(event);
    swipeLastXRef.current = null;
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top", "left", "right", "bottom"]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={onBack} style={styles.headerButton}>
          <Ionicons name="arrow-back" size={23} color={theme.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Car Racing</Text>
        <TouchableOpacity
          onPress={() => setSoundEnabled((enabled) => !enabled)}
          style={styles.headerButton}
          accessibilityRole="button"
          accessibilityLabel={soundEnabled ? "Mute racing sounds" : "Enable racing sounds"}
        >
          <Ionicons
            name={soundEnabled ? "volume-high-outline" : "volume-mute-outline"}
            size={21}
            color={theme.text}
          />
        </TouchableOpacity>
      </View>

      <View style={styles.content}>
        <View style={styles.scorePanel}>
          <View>
            <Text style={styles.scoreCaption}>DISTANCE</Text>
            <Text style={styles.scoreValue}>{score} m</Text>
          </View>
          <View style={styles.statusGroup}>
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
            <View style={styles.speedChip} accessibilityLabel={`Speed level ${speedLevel}`}>
              <Ionicons name="speedometer-outline" size={13} color={theme.accent} />
              <Text style={styles.speedText}>Lv {speedLevel}</Text>
            </View>
          </View>
        </View>

        <Animated.View
          style={[
            styles.roadStage,
            {
              transform: [
                {
                  translateX: collisionShake.interpolate({
                    inputRange: [-1, 0, 1],
                    outputRange: [-9, 0, 9],
                  }),
                },
              ],
            },
          ]}
        >
          <View
            style={styles.road}
            onLayout={(event) => {
              roadSizeRef.current = event.nativeEvent.layout.width;
            }}
            onStartShouldSetResponder={shouldCaptureRoadTouch}
            onMoveShouldSetResponder={shouldCaptureRoadTouch}
            onResponderGrant={onRoadTouchGrant}
            onResponderMove={onRoadTouchMove}
            onResponderRelease={onRoadTouchRelease}
            onResponderTerminate={() => {
              swipeLastXRef.current = null;
            }}
          >
            <View style={[styles.roadBorder, styles.leftRoadBorder]} />
            <View style={[styles.roadBorder, styles.rightRoadBorder]} />
            <View style={styles.roadHorizon} />
            {[33.33, 66.66].map((left) =>
              [-12, 13, 38, 63, 88].map((top, index) => (
                <Animated.View
                  key={`${left}-${index}`}
                  style={[
                    styles.laneDash,
                    {
                      left: `${left}%`,
                      top: `${top}%`,
                      transform: [
                        {
                          translateY: roadMotion.interpolate({
                            inputRange: [0, 1],
                            outputRange: [0, 25],
                          }),
                        },
                      ],
                    },
                  ]}
                />
              )),
            )}

            {traffic.map((car) => (
              <View
                key={car.id}
                style={[
                  styles.car,
                  {
                    left: `${((car.lane + 0.5) / LANE_COUNT) * 100}%`,
                    top: `${car.y}%`,
                    transform: [
                      { perspective: 700 },
                      { translateX: -16 },
                      { scale: 0.62 + ((car.y + 12) / 117) * 0.42 },
                      { rotateX: "-9deg" },
                    ],
                    backgroundColor: car.color,
                  },
                ]}
              >
                <Ionicons name="car-sport" size={23} color="#FFFFFF" />
              </View>
            ))}

            {status === "running" && (
              <Animated.View
                style={[
                  styles.playerCar,
                  {
                    left: `${((playerLane + 0.5) / LANE_COUNT) * 100}%`,
                    top: `${PLAYER_Y}%`,
                    transform: [
                      { perspective: 700 },
                      { translateX: -17 },
                      { scale: 1.04 },
                      { rotateX: "-9deg" },
                      {
                        rotateZ: steeringTilt.interpolate({
                          inputRange: [-1, 0, 1],
                          outputRange: ["-12deg", "0deg", "12deg"],
                        }),
                      },
                    ],
                  },
                ]}
              >
                <Ionicons name="car-sport" size={25} color="#102119" />
              </Animated.View>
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
        </Animated.View>

        <View style={styles.controls}>
          <Text style={styles.controlHint}>
            {status === "running"
              ? "Swipe left or right on the road to steer"
              : `Starting lane ${playerLane + 1} · Avoid traffic as speed rises`}
          </Text>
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
    statusGroup: { flexDirection: "row", alignItems: "center", gap: 7 },
    speedChip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: 9,
      paddingVertical: 6,
      borderRadius: 20,
      backgroundColor: theme.background,
    },
    speedText: { color: theme.text, fontSize: 11, fontWeight: "800" },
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
      transform: [{ perspective: 900 }, { rotateX: "7deg" }],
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
    roadHorizon: {
      position: "absolute",
      top: "7%",
      left: "24%",
      right: "24%",
      height: 2,
      borderRadius: 1,
      backgroundColor: theme.roadEdge,
      opacity: 0.6,
    },
    laneDash: {
      position: "absolute",
      width: 3,
      height: "12%",
      marginLeft: -1.5,
      borderRadius: 2,
      backgroundColor: theme.lane,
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
      shadowColor: "#000000",
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.35,
      shadowRadius: 5,
      elevation: 5,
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
      shadowColor: "#000000",
      shadowOffset: { width: 0, height: 7 },
      shadowOpacity: 0.55,
      shadowRadius: 8,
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
    controlHint: {
      color: theme.secondaryText,
      fontSize: 12,
      textAlign: "center",
    },
  });
}
