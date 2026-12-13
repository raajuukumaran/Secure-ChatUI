import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  TouchableOpacity,
  View,
  useColorScheme,
  useWindowDimensions,
} from "react-native";
import { ScaledText as Text } from "../ScaledText";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Socket } from "socket.io-client";

import { useTheme } from "../../context/ThemeContext";
import type { User } from "../../types/chat";
import type { GameCompletionDraft } from "../../types/history";

type Props = {
  onBack: () => void;
  socket?: Socket;
  currentUser?: User;
  onGameComplete?: (result: GameCompletionDraft) => void;
};

type Dir = "up" | "down" | "left" | "right";
type Point = { x: number; y: number };
type SpeedKey = "slow" | "normal" | "fast" | "insane";
type GameStatus = "idle" | "playing" | "paused" | "over";

const GRID = 15;
const SPEED_STEP = 6;
const HIGH_SCORE_KEY = "snake_high_score";
const TOP_SCORES_KEY = "snake_top_scores_v2";
const SPEED_KEY = "snake_speed_pref";

const SPEED_PRESETS: Record<
  SpeedKey,
  { label: string; initialMs: number; minMs: number }
> = {
  slow: { label: "Slow", initialMs: 320, minMs: 180 },
  normal: { label: "Normal", initialMs: 240, minMs: 110 },
  fast: { label: "Fast", initialMs: 170, minMs: 80 },
  insane: { label: "Insane", initialMs: 120, minMs: 55 },
};

type ScoreEntry = { score: number; date: string; speed: SpeedKey };

const themes = {
  light: {
    background: "#F7FAF8",
    surface: "#FFFFFF",
    surfaceAlt: "#F1F5F2",
    text: "#0E2E1F",
    secondaryText: "#6B7C74",
    mutedText: "#9AA7A0",
    accent: "#12A659",
    accentSoft: "#E6F7EE",
    accentSoftBorder: "#B8E6CD",
    border: "#E4EBE7",
    gridBg: "#EAF2ED",
    gridBgAlt: "#E1EBE5",
    gridBorder: "#D3DFD8",
    snakeHead: "#0E7A47",
    snakeBody: "#168553",
    apple: "#F04438",
    appleInner: "#FFD3D0",
    overlayBg: "rgba(247, 250, 248, 0.96)",
    overlayCard: "#FFFFFF",
    overlayShadow: "rgba(15, 40, 25, 0.10)",
    gold: "#E7A616",
    silver: "#94A3A0",
    bronze: "#B77B3A",
    primaryBtn: "#12A659",
    primaryBtnText: "#FFFFFF",
    ghostText: "#0E2E1F",
    dangerBg: "#FDEAEA",
    danger: "#C43D3D",
    sheetHandle: "#D3DFD8",
    separator: "#EDF2EF",
  },
  dark: {
    background: "#0B1410",
    surface: "#121D17",
    surfaceAlt: "#182620",
    text: "#EAF6EE",
    secondaryText: "#9DB1A5",
    mutedText: "#7A8F83",
    accent: "#3EE08A",
    accentSoft: "rgba(62, 224, 138, 0.15)",
    accentSoftBorder: "rgba(62, 224, 138, 0.35)",
    border: "#213029",
    gridBg: "#12211A",
    gridBgAlt: "#0F1C16",
    gridBorder: "#1D2C24",
    snakeHead: "#63FFA8",
    snakeBody: "#2BB673",
    apple: "#FF6B6B",
    appleInner: "#FFD0D0",
    overlayBg: "rgba(11, 20, 16, 0.94)",
    overlayCard: "#14201A",
    overlayShadow: "rgba(0, 0, 0, 0.45)",
    gold: "#F5C242",
    silver: "#9CA3AF",
    bronze: "#C08A52",
    primaryBtn: "#3EE08A",
    primaryBtnText: "#062513",
    ghostText: "#EAF6EE",
    dangerBg: "rgba(255, 107, 107, 0.14)",
    danger: "#FF8A8A",
    sheetHandle: "#2C3D34",
    separator: "#1C2A23",
  },
};

type ThemeColors = typeof themes.light;

function keyOf(p: Point) {
  return `${p.x},${p.y}`;
}
function samePoint(a: Point, b: Point) {
  return a.x === b.x && a.y === b.y;
}
function randomApple(snake: Point[]): Point {
  const taken = new Set(snake.map(keyOf));
  const free: Point[] = [];
  for (let x = 0; x < GRID; x++) {
    for (let y = 0; y < GRID; y++) {
      if (!taken.has(`${x},${y}`)) free.push({ x, y });
    }
  }
  return free[Math.floor(Math.random() * free.length)] ?? { x: 0, y: 0 };
}
function wrap(n: number) {
  return ((n % GRID) + GRID) % GRID;
}

export default function SnakeGame({ onBack, onGameComplete }: Props) {
  const systemColorScheme = useColorScheme();
  const { appTheme } = useTheme();
  const isDark =
    appTheme === "system"
      ? systemColorScheme === "dark"
      : appTheme === "dark";
  const theme: ThemeColors = isDark ? themes.dark : themes.light;
  const styles = useMemo(() => createStyles(theme), [theme]);

  const insets = useSafeAreaInsets();
  const { width: winW, height: winH } = useWindowDimensions();

  const SCREEN_H_PADDING = 24;
  const HEADER_EST = 60;
  const SCORE_EST = 78;
  const HINT_EST = 32;
  const BOTTOM_PADDING = Math.max(12, insets.bottom) + 12;

  const boardSize = useMemo(() => {
    const availableW = winW - SCREEN_H_PADDING;
    const availableH =
      winH -
      insets.top -
      insets.bottom -
      HEADER_EST -
      SCORE_EST -
      HINT_EST -
      BOTTOM_PADDING;
    return Math.max(180, Math.floor(Math.min(availableW, availableH)));
  }, [winW, winH, insets.top, insets.bottom]);

  const cellSize = boardSize / GRID;

  /* State */
  const [snake, setSnake] = useState<Point[]>([
    { x: 7, y: 7 },
    { x: 6, y: 7 },
    { x: 5, y: 7 },
  ]);
  const [apple, setApple] = useState<Point>({ x: 10, y: 7 });
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(0);
  const [topScores, setTopScores] = useState<ScoreEntry[]>([]);
  const [speed, setSpeed] = useState<SpeedKey>("normal");
  const [status, setStatus] = useState<GameStatus>("idle");
  const [menuOpen, setMenuOpen] = useState(false);
  const [scoresOpen, setScoresOpen] = useState(false);

  /* Refs */
  const dirRef = useRef<Dir>("right");
  const queueRef = useRef<Dir[]>([]);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const currentIntervalRef = useRef<number>(SPEED_PRESETS.normal.initialMs);

  const snakeRef = useRef(snake);
  useEffect(() => {
    snakeRef.current = snake;
  }, [snake]);
  const appleRef = useRef(apple);
  useEffect(() => {
    appleRef.current = apple;
  }, [apple]);
  const scoreRef = useRef(0);
  useEffect(() => {
    scoreRef.current = score;
  }, [score]);
  const speedRef = useRef<SpeedKey>("normal");
  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);
  const runningRef = useRef(false);

  useEffect(() => {
    (async () => {
      try {
        const [hs, tops, pref] = await Promise.all([
          AsyncStorage.getItem(HIGH_SCORE_KEY),
          AsyncStorage.getItem(TOP_SCORES_KEY),
          AsyncStorage.getItem(SPEED_KEY),
        ]);
        if (hs) setBest(parseInt(hs, 10) || 0);
        if (tops) {
          const parsed = JSON.parse(tops) as ScoreEntry[];
          if (Array.isArray(parsed)) setTopScores(parsed);
        }
        if (pref && pref in SPEED_PRESETS) setSpeed(pref as SpeedKey);
      } catch {}
    })();
  }, []);

  const clearTick = useCallback(() => {
    runningRef.current = false;
    if (tickRef.current) {
      clearInterval(tickRef.current);
      tickRef.current = null;
    }
  }, []);

  const persistTopScore = useCallback(
    async (finalScore: number, usedSpeed: SpeedKey) => {
      if (finalScore <= 0) return;
      const entry: ScoreEntry = {
        score: finalScore,
        date: new Date().toISOString(),
        speed: usedSpeed,
      };
      const next = [...topScores, entry]
        .sort((a, b) => b.score - a.score)
        .slice(0, 10);
      setTopScores(next);
      void AsyncStorage.setItem(TOP_SCORES_KEY, JSON.stringify(next));

      if (finalScore > best) {
        setBest(finalScore);
        void AsyncStorage.setItem(HIGH_SCORE_KEY, String(finalScore));
      }
    },
    [best, topScores],
  );

  const resetBoard = useCallback(
    (nextSpeed: SpeedKey = speed) => {
      const start = [
        { x: 7, y: 7 },
        { x: 6, y: 7 },
        { x: 5, y: 7 },
      ];
      setSnake(start);
      snakeRef.current = start;
      setApple(randomApple(start));
      dirRef.current = "right";
      queueRef.current = [];
      setScore(0);
      scoreRef.current = 0;
      currentIntervalRef.current = SPEED_PRESETS[nextSpeed].initialMs;
    },
    [speed],
  );

  const endGame = useCallback(() => {
    clearTick();
    setStatus("over");
    const finalScore = scoreRef.current;
    const usedSpeed = speedRef.current;
    void persistTopScore(finalScore, usedSpeed);
    onGameComplete?.({
      gameKey: "snake",
      score: finalScore,
      result: "over",
      details: { speed: usedSpeed },
    });
  }, [clearTick, onGameComplete, persistTopScore]);

  const step = useCallback(() => {
    if (!runningRef.current) return;

    if (queueRef.current.length > 0) {
      const nextDir = queueRef.current.shift()!;
      const opposite: Record<Dir, Dir> = {
        up: "down",
        down: "up",
        left: "right",
        right: "left",
      };
      if (nextDir !== opposite[dirRef.current]) {
        dirRef.current = nextDir;
      }
    }

    const prev = snakeRef.current;
    const head = prev[0];
    const d = dirRef.current;

    let nx = head.x;
    let ny = head.y;
    if (d === "up") ny -= 1;
    else if (d === "down") ny += 1;
    else if (d === "left") nx -= 1;
    else nx += 1;
    const next: Point = { x: wrap(nx), y: wrap(ny) };

    const willEat = samePoint(next, appleRef.current);
    const bodyToCheck = willEat ? prev : prev.slice(0, prev.length - 1);
    if (bodyToCheck.some((p) => samePoint(p, next))) {
      endGame();
      return;
    }

    const body = [next, ...prev];
    if (!willEat) body.pop();
    setSnake(body);
    snakeRef.current = body;

    if (willEat) {
      setScore((s) => {
        const ns = s + 10;
        scoreRef.current = ns;
        return ns;
      });
      setApple(randomApple(body));

      const preset = SPEED_PRESETS[speedRef.current];
      const nextInterval = Math.max(
        preset.minMs,
        currentIntervalRef.current - SPEED_STEP,
      );
      if (nextInterval !== currentIntervalRef.current) {
        currentIntervalRef.current = nextInterval;
        if (tickRef.current) {
          clearInterval(tickRef.current);
          tickRef.current = setInterval(step, nextInterval);
          runningRef.current = true;
        }
      }
    }
  }, [endGame]);

  const startGame = useCallback(() => {
    clearTick();
    resetBoard(speed);
    setStatus("playing");
    currentIntervalRef.current = SPEED_PRESETS[speed].initialMs;
    runningRef.current = true;
    tickRef.current = setInterval(step, currentIntervalRef.current);
  }, [clearTick, resetBoard, speed, step]);

  const restartGame = useCallback(() => {
    setMenuOpen(false);
    startGame();
  }, [startGame]);

  const togglePause = useCallback(() => {
    if (status === "playing") {
      clearTick();
      setStatus("paused");
    } else if (status === "paused") {
      setStatus("playing");
      runningRef.current = true;
      tickRef.current = setInterval(step, currentIntervalRef.current);
    }
  }, [clearTick, status, step]);

  const changeSpeed = useCallback(
    async (next: SpeedKey) => {
      setSpeed(next);
      speedRef.current = next;
      void AsyncStorage.setItem(SPEED_KEY, next);
      clearTick();
      resetBoard(next);
      setStatus("idle");
      setMenuOpen(false);
    },
    [clearTick, resetBoard],
  );

  const pushDirection = useCallback(
    (d: Dir) => {
      if (!runningRef.current) return;
      const opposite: Record<Dir, Dir> = {
        up: "down",
        down: "up",
        left: "right",
        right: "left",
      };
      const last =
        queueRef.current[queueRef.current.length - 1] ?? dirRef.current;
      if (d !== opposite[last] && d !== last) {
        queueRef.current.push(d);
        if (queueRef.current.length > 3) queueRef.current.shift();
      }
    },
    [],
  );

  useEffect(() => {
    return () => clearTick();
  }, [clearTick]);

  /* ---------- Gesture handler ---------- */
  /* Native gesture — bypasses Android's touch dispatcher entirely. */
  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .minDistance(8)
        .runOnJS(true)
        .onEnd((event) => {
          const { translationX, translationY } = event;
          const ax = Math.abs(translationX);
          const ay = Math.abs(translationY);
          if (ax < 24 && ay < 24) return;
          if (!runningRef.current) return;
          if (ax > ay) {
            pushDirection(translationX > 0 ? "right" : "left");
          } else {
            pushDirection(translationY > 0 ? "down" : "up");
          }
        }),
    [pushDirection],
  );

  const cells = useMemo(() => {
    const map: Record<string, "snake" | "head" | "apple"> = {};
    if (snake.length > 0) map[`${snake[0].x},${snake[0].y}`] = "head";
    for (let i = 1; i < snake.length; i++) {
      map[`${snake[i].x},${snake[i].y}`] = "snake";
    }
    map[`${apple.x},${apple.y}`] = "apple";

    const out: Array<{
      x: number;
      y: number;
      type: "empty" | "snake" | "head" | "apple";
    }> = [];
    for (let y = 0; y < GRID; y++) {
      for (let x = 0; x < GRID; x++) {
        const t = map[`${x},${y}`] ?? "empty";
        out.push({ x, y, type: t });
      }
    }
    return out;
  }, [snake, apple]);

  const showOverlay =
    status === "idle" || status === "paused" || status === "over";

  const tilePad = Math.max(1.5, cellSize * 0.055);
  const tileRadius = cellSize * 0.16;

  return (
    <SafeAreaView style={styles.safe} edges={["top", "left", "right"]}>
      <StatusBar barStyle={isDark ? "light-content" : "dark-content"} />

      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={onBack}
          style={styles.iconButton}
          accessibilityLabel="Go back"
        >
          <Ionicons name="chevron-back" size={22} color={theme.text} />
        </TouchableOpacity>

        <View style={styles.headerTitleWrap}>
          <Text style={styles.headerTitle}>Snake</Text>
          <View
            style={[
              styles.speedPill,
              {
                backgroundColor: theme.accentSoft,
                borderColor: theme.accentSoftBorder,
              },
            ]}
          >
            <Ionicons
              name="speedometer-outline"
              size={11}
              color={theme.accent}
            />
            <Text style={styles.speedPillText}>
              {SPEED_PRESETS[speed].label}
            </Text>
          </View>
        </View>

        <TouchableOpacity
          onPress={() => setMenuOpen(true)}
          style={styles.iconButton}
          accessibilityLabel="Open game menu"
        >
          <Ionicons
            name="ellipsis-horizontal"
            size={22}
            color={theme.text}
          />
        </TouchableOpacity>
      </View>

      {/* Score strip */}
      <View style={styles.scoreStrip}>
        <View style={styles.scoreCard}>
          <View style={styles.scoreCardHeader}>
            <Ionicons
              name="flash-outline"
              size={12}
              color={theme.secondaryText}
            />
            <Text style={styles.scoreCardLabel}>SCORE</Text>
          </View>
          <Text style={styles.scoreCardValue}>{score}</Text>
        </View>

        <View style={styles.scoreCard}>
          <View style={styles.scoreCardHeader}>
            <Ionicons name="trophy-outline" size={12} color={theme.gold} />
            <Text style={styles.scoreCardLabel}>BEST</Text>
          </View>
          <Text style={[styles.scoreCardValue, { color: theme.accent }]}>
            {best}
          </Text>
        </View>

        <TouchableOpacity
          onPress={togglePause}
          disabled={status === "idle" || status === "over"}
          style={[
            styles.pauseCircle,
            (status === "idle" || status === "over") && { opacity: 0.4 },
          ]}
          accessibilityLabel={
            status === "paused" ? "Resume game" : "Pause game"
          }
        >
          <Ionicons
            name={status === "paused" ? "play" : "pause"}
            size={20}
            color={theme.text}
          />
        </TouchableOpacity>
      </View>

      {/* Board — wrapped in GestureDetector for reliable swipe */}
      <View style={styles.boardArea}>
        <GestureDetector gesture={panGesture}>
          <View
            style={[
              styles.board,
              {
                width: boardSize,
                height: boardSize,
                backgroundColor: theme.gridBg,
                borderColor: theme.gridBorder,
              },
            ]}
          >
            {/* Cells */}
            {cells.map((c) => {
              const isHead = c.type === "head";
              const isBody = c.type === "snake";
              const isApple = c.type === "apple";
              const checker = (c.x + c.y) % 2 === 0;

              return (
                <View
                  key={`${c.x},${c.y}`}
                  pointerEvents="none"
                  style={{
                    position: "absolute",
                    width: cellSize,
                    height: cellSize,
                    left: c.x * cellSize,
                    top: c.y * cellSize,
                    padding: tilePad,
                  }}
                >
                  <View
                    style={{
                      flex: 1,
                      borderRadius: tileRadius,
                      backgroundColor: checker
                        ? theme.gridBg
                        : theme.gridBgAlt,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    {isApple && (
                      <View
                        style={{
                          width: "76%",
                          height: "76%",
                          borderRadius: cellSize * 0.38,
                          backgroundColor: theme.apple,
                          alignItems: "center",
                          justifyContent: "center",
                          shadowColor: theme.apple,
                          shadowOpacity: 0.5,
                          shadowRadius: cellSize * 0.4,
                          shadowOffset: { width: 0, height: 0 },
                          elevation: 4,
                        }}
                      >
                        <View
                          style={{
                            width: "24%",
                            height: "24%",
                            borderRadius: cellSize * 0.12,
                            backgroundColor: theme.appleInner,
                            opacity: 0.9,
                          }}
                        />
                      </View>
                    )}

                    {(isHead || isBody) && (
                      <View
                        style={{
                          width: isHead ? "92%" : "84%",
                          height: isHead ? "92%" : "84%",
                          borderRadius:
                            cellSize * (isHead ? 0.3 : 0.24),
                          backgroundColor: isHead
                            ? theme.snakeHead
                            : theme.snakeBody,
                          shadowColor: isHead
                            ? theme.snakeHead
                            : theme.snakeBody,
                          shadowOpacity: isHead ? 0.55 : 0.18,
                          shadowRadius: isHead ? cellSize * 0.4 : 0,
                          shadowOffset: { width: 0, height: 0 },
                          elevation: isHead ? 5 : 1,
                        }}
                      />
                    )}
                  </View>
                </View>
              );
            })}

            {/* Overlay */}
            {showOverlay && (
              <Pressable
                style={[
                  styles.overlay,
                  { backgroundColor: theme.overlayBg },
                ]}
                onPress={() => {}}
              >
                <Pressable
                  style={[
                    styles.overlayCard,
                    {
                      backgroundColor: theme.overlayCard,
                      shadowColor: theme.overlayShadow,
                    },
                  ]}
                  onPress={() => {}}
                >
                  <View style={styles.overlayIconWrap}>
                    <Ionicons
                      name={
                        status === "over"
                          ? "sad-outline"
                          : status === "paused"
                            ? "pause-outline"
                            : "game-controller-outline"
                      }
                      size={24}
                      color={theme.accent}
                    />
                  </View>

                  <Text style={styles.overlayTitle}>
                    {status === "over"
                      ? "Game Over"
                      : status === "paused"
                        ? "Paused"
                        : "Ready to play?"}
                  </Text>

                  <Text style={styles.overlaySubtitle}>
                    {status === "over"
                      ? `You scored ${score} · Best ${best}`
                      : status === "paused"
                        ? "Take a breath, then continue."
                        : "Swipe to steer. Walls wrap. Only a self-bite ends the game."}
                  </Text>

                  <TouchableOpacity
                    onPress={
                      status === "paused"
                        ? togglePause
                        : status === "over"
                          ? restartGame
                          : startGame
                    }
                    style={[
                      styles.primaryBtn,
                      { backgroundColor: theme.primaryBtn },
                    ]}
                    activeOpacity={0.85}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  >
                    <Text
                      style={[
                        styles.primaryBtnText,
                        { color: theme.primaryBtnText },
                      ]}
                    >
                      {status === "over"
                        ? "Play Again"
                        : status === "paused"
                          ? "Resume"
                          : "Start"}
                    </Text>
                  </TouchableOpacity>

                  {status !== "idle" && (
                    <TouchableOpacity
                      onPress={() => {
                        setStatus("idle");
                        resetBoard(speed);
                        clearTick();
                      }}
                      activeOpacity={0.7}
                      style={styles.secondaryBtn}
                    >
                      <Text
                        style={[
                          styles.secondaryBtnText,
                          { color: theme.ghostText },
                        ]}
                      >
                        {status === "over" ? "New game" : "Restart"}
                      </Text>
                    </TouchableOpacity>
                  )}
                </Pressable>
              </Pressable>
            )}
          </View>
        </GestureDetector>
      </View>

      {/* Bottom hint */}
      <View
        style={[
          styles.hintBar,
          {
            paddingBottom: Math.max(8, insets.bottom),
            backgroundColor: theme.background,
            borderTopColor: theme.border,
          },
        ]}
      >
        <Ionicons
          name="swap-horizontal-outline"
          size={13}
          color={theme.mutedText}
        />
        <Text style={styles.hintText}>Swipe anywhere on the board</Text>
      </View>

      {/* Menu sheet */}
      <Modal
        visible={menuOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setMenuOpen(false)}
      >
        <Pressable
          style={styles.sheetOverlay}
          onPress={() => setMenuOpen(false)}
        >
          <Pressable
            style={[
              styles.sheetCard,
              { paddingBottom: Math.max(12, insets.bottom) },
            ]}
            onPress={() => {}}
          >
            <View
              style={[
                styles.sheetHandle,
                { backgroundColor: theme.sheetHandle },
              ]}
            />
            <Text style={styles.sheetTitle}>Game Menu</Text>

            <SheetRow
              icon="refresh-outline"
              title="Restart"
              subtitle="Start a fresh game"
              onPress={restartGame}
              theme={theme}
            />

            {(status === "playing" || status === "paused") && (
              <SheetRow
                icon={
                  status === "paused" ? "play-outline" : "pause-outline"
                }
                title={status === "paused" ? "Resume" : "Pause"}
                subtitle={
                  status === "paused"
                    ? "Continue playing"
                    : "Freeze the game"
                }
                onPress={() => {
                  togglePause();
                  setMenuOpen(false);
                }}
                theme={theme}
              />
            )}

            <SheetRow
              icon="trophy-outline"
              iconColor={theme.gold}
              title="Top Scores"
              subtitle="Your local leaderboard"
              onPress={() => {
                setMenuOpen(false);
                setScoresOpen(true);
              }}
              theme={theme}
            />

            <View style={styles.sectionDivider} />
            <Text style={styles.sectionTitle}>SPEED</Text>
            <View style={styles.speedGrid}>
              {(Object.keys(SPEED_PRESETS) as SpeedKey[]).map((k) => {
                const isSel = speed === k;
                return (
                  <TouchableOpacity
                    key={k}
                    onPress={() => void changeSpeed(k)}
                    activeOpacity={0.7}
                    style={[
                      styles.speedChip,
                      {
                        backgroundColor: isSel
                          ? theme.accent
                          : theme.surfaceAlt,
                        borderColor: isSel
                          ? theme.accent
                          : theme.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.speedChipText,
                        { color: isSel ? "#FFFFFF" : theme.text },
                      ]}
                    >
                      {SPEED_PRESETS[k].label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.sectionDivider} />

            <SheetRow
              icon="log-out-outline"
              iconColor={theme.danger}
              iconBg={theme.dangerBg}
              title="Exit game"
              subtitle="Return to profile"
              onPress={() => {
                setMenuOpen(false);
                onBack();
              }}
              theme={theme}
            />
          </Pressable>
        </Pressable>
      </Modal>

      {/* Top scores */}
      <Modal
        visible={scoresOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setScoresOpen(false)}
      >
        <Pressable
          style={styles.modalOverlay}
          onPress={() => setScoresOpen(false)}
        >
          <Pressable
            style={[styles.scoresCard, { backgroundColor: theme.surface }]}
            onPress={() => {}}
          >
            <View style={styles.scoresHeader}>
              <View
                style={[
                  styles.scoresIconWrap,
                  { backgroundColor: theme.accentSoft },
                ]}
              >
                <Ionicons name="trophy" size={20} color={theme.gold} />
              </View>
              <Text style={styles.scoresTitle}>Top Scores</Text>
              <TouchableOpacity
                onPress={() => setScoresOpen(false)}
                style={styles.scoresClose}
              >
                <Ionicons
                  name="close"
                  size={20}
                  color={theme.secondaryText}
                />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 340 }}>
              {topScores.length === 0 ? (
                <Text style={styles.emptyText}>
                  No scores yet — play a game to set the first record.
                </Text>
              ) : (
                topScores.slice(0, 10).map((s, idx) => {
                  const medal =
                    idx === 0
                      ? theme.gold
                      : idx === 1
                        ? theme.silver
                        : idx === 2
                          ? theme.bronze
                          : theme.surfaceAlt;
                  return (
                    <View key={idx} style={styles.scoreListItem}>
                      <View
                        style={[
                          styles.rankBadge,
                          { backgroundColor: medal },
                        ]}
                      >
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: "800",
                            color: idx < 3 ? "#FFFFFF" : theme.text,
                          }}
                        >
                          {idx + 1}
                        </Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.scoreListValue}>{s.score}</Text>
                        <Text style={styles.scoreListMeta}>
                          {SPEED_PRESETS[s.speed]?.label ?? s.speed} ·{" "}
                          {new Date(s.date).toLocaleDateString()}
                        </Text>
                      </View>
                    </View>
                  );
                })
              )}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

function SheetRow({
  icon,
  iconColor,
  iconBg,
  title,
  subtitle,
  onPress,
  theme,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  iconColor?: string;
  iconBg?: string;
  title: string;
  subtitle: string;
  onPress: () => void;
  theme: ThemeColors;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingVertical: 12,
      }}
    >
      <View
        style={{
          width: 40,
          height: 40,
          borderRadius: 12,
          backgroundColor: iconBg ?? theme.surfaceAlt,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Ionicons
          name={icon}
          size={19}
          color={iconColor ?? theme.accent}
        />
      </View>
      <View style={{ flex: 1 }}>
        <Text
          style={{ fontSize: 15, fontWeight: "700", color: theme.text }}
        >
          {title}
        </Text>
        <Text
          style={{
            fontSize: 11.5,
            color: theme.secondaryText,
            marginTop: 2,
          }}
        >
          {subtitle}
        </Text>
      </View>
      <Ionicons
        name="chevron-forward"
        size={18}
        color={theme.mutedText}
      />
    </TouchableOpacity>
  );
}

function createStyles(theme: ThemeColors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: theme.background },

    header: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 10,
      paddingVertical: 10,
      gap: 6,
    },
    iconButton: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.surface,
    },
    headerTitleWrap: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 10,
    },
    headerTitle: {
      fontSize: 20,
      fontWeight: "800",
      color: theme.text,
      letterSpacing: 0.3,
    },
    speedPill: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderRadius: 999,
      borderWidth: 1,
    },
    speedPillText: {
      fontSize: 10.5,
      fontWeight: "800",
      color: theme.accent,
      letterSpacing: 0.3,
    },

    scoreStrip: {
      flexDirection: "row",
      alignItems: "stretch",
      paddingHorizontal: 12,
      paddingBottom: 10,
      gap: 8,
    },
    scoreCard: {
      flex: 1,
      backgroundColor: theme.surface,
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
    },
    scoreCardHeader: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
    },
    scoreCardLabel: {
      fontSize: 9.5,
      fontWeight: "800",
      letterSpacing: 1.2,
      color: theme.secondaryText,
    },
    scoreCardValue: {
      fontSize: 22,
      fontWeight: "900",
      color: theme.text,
      marginTop: 2,
    },
    pauseCircle: {
      width: 56,
      borderRadius: 14,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
    },

    boardArea: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 12,
    },
    board: {
      borderRadius: 22,
      borderWidth: 1,
      position: "relative",
      overflow: "hidden",
    },

    overlay: {
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      borderRadius: 22,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 16,
    },
    overlayCard: {
      width: "100%",
      maxWidth: 320,
      borderRadius: 22,
      paddingHorizontal: 20,
      paddingVertical: 20,
      alignItems: "center",
      shadowOffset: { width: 0, height: 12 },
      shadowOpacity: 1,
      shadowRadius: 22,
      elevation: 12,
    },
    overlayIconWrap: {
      width: 48,
      height: 48,
      borderRadius: 24,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.accentSoft,
      marginBottom: 10,
    },
    overlayTitle: {
      fontSize: 19,
      fontWeight: "800",
      color: theme.text,
      textAlign: "center",
    },
    overlaySubtitle: {
      fontSize: 12.5,
      color: theme.secondaryText,
      textAlign: "center",
      lineHeight: 18,
      marginTop: 6,
      marginBottom: 14,
    },
    primaryBtn: {
      width: "100%",
      paddingVertical: 13,
      borderRadius: 13,
      alignItems: "center",
    },
    primaryBtnText: { fontSize: 15, fontWeight: "800", letterSpacing: 0.3 },
    secondaryBtn: {
      paddingVertical: 8,
      paddingHorizontal: 14,
      marginTop: 4,
    },
    secondaryBtnText: { fontSize: 13, fontWeight: "700" },

    hintBar: {
      paddingTop: 8,
      paddingHorizontal: 20,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      borderTopWidth: StyleSheet.hairlineWidth,
    },
    hintText: {
      fontSize: 11,
      color: theme.mutedText,
      fontWeight: "600",
      letterSpacing: 0.2,
    },

    sheetOverlay: {
      flex: 1,
      backgroundColor: "rgba(0,0,0,0.35)",
      justifyContent: "flex-end",
    },
    sheetCard: {
      backgroundColor: theme.surface,
      borderTopLeftRadius: 26,
      borderTopRightRadius: 26,
      paddingHorizontal: 20,
      paddingTop: 10,
    },
    sheetHandle: {
      alignSelf: "center",
      width: 42,
      height: 4,
      borderRadius: 2,
      marginBottom: 12,
    },
    sheetTitle: {
      fontSize: 16,
      fontWeight: "800",
      color: theme.text,
      textAlign: "center",
      marginBottom: 6,
    },
    sectionDivider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: theme.separator,
      marginVertical: 8,
    },
    sectionTitle: {
      fontSize: 10,
      fontWeight: "800",
      letterSpacing: 1.4,
      color: theme.secondaryText,
      marginTop: 4,
      marginBottom: 8,
      marginLeft: 2,
    },
    speedGrid: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
      marginBottom: 4,
    },
    speedChip: {
      paddingHorizontal: 14,
      paddingVertical: 9,
      borderRadius: 12,
      borderWidth: 1,
      minWidth: 76,
      alignItems: "center",
    },
    speedChipText: { fontSize: 13, fontWeight: "700" },

    modalOverlay: {
      flex: 1,
      backgroundColor: "rgba(0,0,0,0.5)",
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 24,
    },
    scoresCard: {
      width: "100%",
      maxWidth: 380,
      borderRadius: 22,
      padding: 18,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
    },
    scoresHeader: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      marginBottom: 8,
    },
    scoresIconWrap: {
      width: 40,
      height: 40,
      borderRadius: 12,
      alignItems: "center",
      justifyContent: "center",
    },
    scoresTitle: {
      flex: 1,
      fontSize: 18,
      fontWeight: "800",
      color: theme.text,
    },
    scoresClose: {
      width: 32,
      height: 32,
      borderRadius: 16,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.surfaceAlt,
    },
    scoreListItem: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingVertical: 10,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.separator,
    },
    rankBadge: {
      width: 28,
      height: 28,
      borderRadius: 14,
      alignItems: "center",
      justifyContent: "center",
    },
    scoreListValue: {
      fontSize: 16,
      fontWeight: "800",
      color: theme.text,
    },
    scoreListMeta: {
      fontSize: 11,
      color: theme.secondaryText,
      marginTop: 2,
    },
    emptyText: {
      fontSize: 13,
      color: theme.secondaryText,
      textAlign: "center",
      paddingVertical: 24,
    },
  });
}