import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Animated,
  Easing,
  Modal,
  PanResponder,
  Platform,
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
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { useTheme } from "../../context/ThemeContext";
import type { GameCompletionDraft } from "../../types/history";

type Props = {
  onBack: () => void;
  onUpgrade?: (feature?: string) => void;
  onGameComplete?: (result: GameCompletionDraft) => void;
};

type Direction = "up" | "down" | "left" | "right";
type Tile = { id: number; value: number; row: number; col: number; isNew?: boolean; isMerged?: boolean };
type Board = (number | 0)[][];

const SIZE = 4;
const STORAGE_KEY = "game_2048_state_v1";

const TILE_COLORS_LIGHT: Record<number, { bg: string; fg: string }> = {
  0:    { bg: "#CDC1B4", fg: "#CDC1B4" },
  2:    { bg: "#EEE4DA", fg: "#776E65" },
  4:    { bg: "#EDE0C8", fg: "#776E65" },
  8:    { bg: "#F2B179", fg: "#FFFFFF" },
  16:   { bg: "#F59563", fg: "#FFFFFF" },
  32:   { bg: "#F67C5F", fg: "#FFFFFF" },
  64:   { bg: "#F65E3B", fg: "#FFFFFF" },
  128:  { bg: "#EDCF72", fg: "#FFFFFF" },
  256:  { bg: "#EDCC61", fg: "#FFFFFF" },
  512:  { bg: "#EDC850", fg: "#FFFFFF" },
  1024: { bg: "#EDC53F", fg: "#FFFFFF" },
  2048: { bg: "#EDC22E", fg: "#FFFFFF" },
};
const TILE_COLORS_DARK: Record<number, { bg: string; fg: string }> = {
  0:    { bg: "#1E2A22", fg: "#1E2A22" },
  2:    { bg: "#2B3A30", fg: "#E8F2EB" },
  4:    { bg: "#33513D", fg: "#E8F2EB" },
  8:    { bg: "#3D7A54", fg: "#FFFFFF" },
  16:   { bg: "#4C9D69", fg: "#FFFFFF" },
  32:   { bg: "#5BB778", fg: "#FFFFFF" },
  64:   { bg: "#63D995", fg: "#0A1A10" },
  128:  { bg: "#A2E4B8", fg: "#0A1A10" },
  256:  { bg: "#B6ECC8", fg: "#0A1A10" },
  512:  { bg: "#C8F2D4", fg: "#0A1A10" },
  1024: { bg: "#DAF7E1", fg: "#0A1A10" },
  2048: { bg: "#EAFBEE", fg: "#0A1A10" },
};

function tileColor(v: number, isDark: boolean) {
  const palette = isDark ? TILE_COLORS_DARK : TILE_COLORS_LIGHT;
  return palette[v] ?? palette[2048];
}

const themes = {
  light: {
    background: "#FAF8EF",
    surface: "#FFFFFF",
    surfaceAlt: "#F1EDE4",
    boardBg: "#BBADA0",
    text: "#776E65",
    secondaryText: "#9C8E81",
    accent: "#168553",
    border: "#E5EBE7",
    overlay: "rgba(250,248,239,0.94)",
    danger: "#B91C1C",
    dangerBg: "#FEE2E2",
    gold: "#D4A017",
  },
  dark: {
    background: "#0F1A12",
    surface: "#151F19",
    surfaceAlt: "#1C2720",
    boardBg: "#101713",
    text: "#E8F2EB",
    secondaryText: "#A4B3A8",
    accent: "#63D995",
    border: "#29372E",
    overlay: "rgba(15,26,18,0.94)",
    danger: "#FCA5A5",
    dangerBg: "#3F1D1D",
    gold: "#F5C242",
  },
};
type ThemeColors = typeof themes.light;

/* ---------- Board helpers ---------- */
function emptyBoard(): Board {
  return Array.from({ length: SIZE }, () => Array(SIZE).fill(0));
}

function cloneBoard(b: Board): Board {
  return b.map((row) => [...row]);
}

function emptyCells(b: Board): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let r = 0; r < SIZE; r++)
    for (let c = 0; c < SIZE; c++) if (b[r][c] === 0) out.push([r, c]);
  return out;
}

function spawnTile(b: Board): Board {
  const empties = emptyCells(b);
  if (empties.length === 0) return b;
  const [r, c] = empties[Math.floor(Math.random() * empties.length)];
  b[r][c] = Math.random() < 0.9 ? 2 : 4;
  return b;
}

// Slide + merge one line left; return score gained and whether the line changed.
function slideLine(line: number[]): { line: number[]; score: number; moved: boolean } {
  const filtered = line.filter((v) => v !== 0);
  const merged: number[] = [];
  let score = 0;
  let i = 0;
  while (i < filtered.length) {
    if (i + 1 < filtered.length && filtered[i] === filtered[i + 1]) {
      const v = filtered[i] * 2;
      merged.push(v);
      score += v;
      i += 2;
    } else {
      merged.push(filtered[i]);
      i++;
    }
  }
  while (merged.length < SIZE) merged.push(0);
  const moved = merged.some((v, idx) => v !== line[idx]);
  return { line: merged, score, moved };
}

function rotateCW(b: Board): Board {
  const out = emptyBoard();
  for (let r = 0; r < SIZE; r++)
    for (let c = 0; c < SIZE; c++) out[c][SIZE - 1 - r] = b[r][c];
  return out;
}
function rotateCCW(b: Board): Board {
  const out = emptyBoard();
  for (let r = 0; r < SIZE; r++)
    for (let c = 0; c < SIZE; c++) out[SIZE - 1 - c][r] = b[r][c];
  return out;
}

function applyMove(b: Board, dir: Direction): { board: Board; score: number; moved: boolean } {
  // Rotate so we can always slide left, then rotate back.
  let work = cloneBoard(b);
  let rotations = 0;
  if (dir === "up") rotations = 1;
  else if (dir === "right") rotations = 2;
  else if (dir === "down") rotations = 3;
  for (let i = 0; i < rotations; i++) work = rotateCW(work);

  let score = 0;
  let moved = false;
  const next = work.map((row) => {
    const r = slideLine(row);
    score += r.score;
    if (r.moved) moved = true;
    return r.line;
  });

  let out = next;
  for (let i = 0; i < (4 - rotations) % 4; i++) out = rotateCW(out);
  return { board: out, score, moved };
}

function hasMoves(b: Board): boolean {
  for (let r = 0; r < SIZE; r++)
    for (let c = 0; c < SIZE; c++) {
      if (b[r][c] === 0) return true;
      if (c + 1 < SIZE && b[r][c] === b[r][c + 1]) return true;
      if (r + 1 < SIZE && b[r][c] === b[r + 1][c]) return true;
    }
  return false;
}

function bestTile(b: Board): number {
  let m = 0;
  for (const row of b) for (const v of row) if (v > m) m = v;
  return m;
}

export default function TwentyFortyEightGame({
  onBack,
  onGameComplete,
}: Props) {
  const systemColorScheme = useColorScheme();
  const { appTheme } = useTheme();
  const isDark =
    appTheme === "system"
      ? systemColorScheme === "dark"
      : appTheme === "dark";
  const theme: ThemeColors = isDark ? themes.dark : themes.light;
  const styles = useMemo(() => createStyles(theme), [theme]);

  const { width: winW } = useWindowDimensions();

  const [board, setBoard] = useState<Board>(() => spawnTile(spawnTile(emptyBoard())));
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(0);
  const [bestTileReached, setBestTileReached] = useState(2);
  const [moves, setMoves] = useState(0);
  const [gameOver, setGameOver] = useState(false);
  const [won, setWon] = useState(false);
  const [wonAcknowledged, setWonAcknowledged] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [undoStack, setUndoStack] = useState<
    Array<{ board: Board; score: number; moves: number; bestTile: number }>
  >([]);
  const completionRecordedRef = useRef(false);

  // Animated scale for the winning badge pulse.
  const pulse = useRef(new Animated.Value(1)).current;

  /* ---------------- Load & save ---------------- */
  useEffect(() => {
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as {
            board: Board;
            score: number;
            best: number;
            bestTile: number;
          };
          if (parsed?.board?.length === SIZE) {
            setBoard(parsed.board);
            setScore(parsed.score ?? 0);
            setBest(parsed.best ?? 0);
            setBestTileReached(parsed.bestTile ?? 2);
          }
        } else {
          const b = spawnTile(spawnTile(emptyBoard()));
          setBoard(b);
        }
        const bestScore = await AsyncStorage.getItem("game_2048_best_v1");
        if (bestScore) setBest((prev) => Math.max(prev, parseInt(bestScore, 10) || 0));
      } catch {}
    })();
  }, []);

  // Persist best score
  useEffect(() => {
    if (best > 0) {
      void AsyncStorage.setItem("game_2048_best_v1", String(best));
    }
  }, [best]);

  // Persist board & score
  useEffect(() => {
    if (gameOver) return;
    void AsyncStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ board, score, best, bestTile: bestTileReached }),
    );
  }, [board, score, best, bestTileReached, gameOver]);

  /* ---------------- New game ---------------- */
  const newGame = useCallback(() => {
    const fresh = spawnTile(spawnTile(emptyBoard()));
    completionRecordedRef.current = false;
    setBoard(fresh);
    setScore(0);
    setMoves(0);
    setGameOver(false);
    setWon(false);
    setWonAcknowledged(false);
    setUndoStack([]);
    setBestTileReached(bestTile(fresh));
    setMenuOpen(false);
  }, []);

  useEffect(() => {
    if (!gameOver || completionRecordedRef.current) return;
    completionRecordedRef.current = true;
    onGameComplete?.({
      gameKey: "2048",
      score,
      result: won ? "won" : "over",
      details: { moves, bestTile: bestTileReached },
    });
  }, [bestTileReached, gameOver, moves, onGameComplete, score, won]);

  /* ---------------- Move ---------------- */
  const doMove = useCallback(
    (dir: Direction) => {
      if (gameOver) return;
      setBoard((prev) => {
        const { board: movedBoard, score: gained, moved } = applyMove(prev, dir);
        if (!moved) return prev;

        // push undo snapshot
        setUndoStack((stack) =>
          [...stack, { board: prev, score, moves, bestTile: bestTileReached }].slice(-1),
        );

        const withSpawn = spawnTile(cloneBoard(movedBoard));
        const newScore = score + gained;
        const newBest = Math.max(best, newScore);
        const topTile = bestTile(withSpawn);
        const newBestTile = Math.max(bestTileReached, topTile);

        setScore(newScore);
        setBest(newBest);
        setBestTileReached(newBestTile);
        setMoves((m) => m + 1);

        if (topTile >= 2048 && !wonAcknowledged && !won) {
          setWon(true);
          Animated.sequence([
            Animated.timing(pulse, { toValue: 1.15, duration: 180, easing: Easing.out(Easing.quad), useNativeDriver: Platform.OS !== "web" }),
            Animated.timing(pulse, { toValue: 1, duration: 180, easing: Easing.in(Easing.quad), useNativeDriver: Platform.OS !== "web" }),
          ]).start();
        }

        if (!hasMoves(withSpawn)) setGameOver(true);

        return withSpawn;
      });
    },
    [best, bestTileReached, gameOver, moves, score, won, wonAcknowledged, pulse],
  );

  const undo = useCallback(() => {
    setUndoStack((stack) => {
      if (stack.length === 0) return stack;
      const last = stack[stack.length - 1];
      setBoard(last.board);
      setScore(last.score);
      setMoves(last.moves);
      setBestTileReached(last.bestTile);
      setGameOver(false);
      return stack.slice(0, -1);
    });
    setMenuOpen(false);
  }, []);

  /* ---------------- Swipe ---------------- */
  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderRelease: (_, g) => {
        const { dx, dy } = g;
        const ax = Math.abs(dx);
        const ay = Math.abs(dy);
        if (ax < 24 && ay < 24) return;
        if (ax > ay) doMove(dx > 0 ? "right" : "left");
        else doMove(dy > 0 ? "down" : "up");
      },
    }),
  ).current;

  /* ---------------- Layout ---------------- */
  const boardMax = 520;
  const boardSize = Math.min(winW - 24, boardMax);
  const gap = 8;
  const cellSize = (boardSize - gap * (SIZE + 1)) / SIZE;

  /* ---------------- UI ---------------- */
  return (
    <SafeAreaView
      style={styles.safe}
      edges={["top", "left", "right", "bottom"]}
    >
      <StatusBar barStyle={isDark ? "light-content" : "dark-content"} />

      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={onBack} style={styles.iconBtn}>
          <Ionicons name="arrow-back" size={24} color={theme.text} />
        </TouchableOpacity>
        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle}>2048</Text>
          <View style={styles.headerPill}>
            <Ionicons name="trophy" size={11} color={theme.gold} />
            <Text style={styles.headerPillText}>{bestTileReached}</Text>
          </View>
        </View>
        <TouchableOpacity onPress={() => setMenuOpen(true)} style={styles.iconBtn}>
          <Ionicons name="ellipsis-vertical" size={22} color={theme.text} />
        </TouchableOpacity>
      </View>

      {/* Score row */}
      <View style={styles.scoreRow}>
        <View style={styles.scoreCell}>
          <Text style={styles.scoreLabel}>SCORE</Text>
          <Text style={styles.scoreValue}>{score}</Text>
        </View>
        <View style={styles.scoreCell}>
          <Text style={styles.scoreLabel}>BEST</Text>
          <Text style={[styles.scoreValue, { color: theme.accent }]}>{best}</Text>
        </View>
        <View style={styles.scoreCell}>
          <Text style={styles.scoreLabel}>MOVES</Text>
          <Text style={styles.scoreValue}>{moves}</Text>
        </View>
      </View>

      {/* Board */}
      <View style={styles.boardOuter}>
        <View
          style={[
            styles.board,
            {
              width: boardSize,
              height: boardSize,
              padding: gap,
              backgroundColor: theme.boardBg,
            },
          ]}
          {...panResponder.panHandlers}
        >
          {board.map((row, r) =>
            row.map((v, c) => {
              const color = tileColor(v, isDark);
              return (
                <View
                  key={`${r}-${c}`}
                  style={[
                    styles.cell,
                    {
                      width: cellSize,
                      height: cellSize,
                      left: gap + c * (cellSize + gap),
                      top: gap + r * (cellSize + gap),
                      borderRadius: cellSize * 0.12,
                      backgroundColor: v === 0 ? theme.surfaceAlt : color.bg,
                    },
                  ]}
                >
                  {v > 0 && (
                    <Text
                      style={{
                        color: color.fg,
                        fontWeight: "900",
                        fontSize: cellSize * (v >= 1000 ? 0.32 : v >= 100 ? 0.4 : 0.46),
                      }}
                    >
                      {v}
                    </Text>
                  )}
                </View>
              );
            }),
          )}

          {/* Game Over */}
          {gameOver && (
            <View style={[styles.overlay, { backgroundColor: theme.overlay }]}>
              <Ionicons name="sad-outline" size={48} color={theme.secondaryText} />
              <Text style={styles.overlayTitle}>Game Over</Text>
              <Text style={styles.overlaySub}>
                Score {score} · Best tile {bestTileReached}
              </Text>
              <TouchableOpacity
                style={[styles.primaryBtn, { backgroundColor: theme.accent }]}
                onPress={newGame}
                activeOpacity={0.85}
              >
                <Text style={styles.primaryBtnText}>Play Again</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={onBack} style={styles.backLink}>
                <Text style={[styles.backLinkText, { color: theme.accent }]}>
                  Back to games
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Won */}
          {won && !wonAcknowledged && !gameOver && (
            <View style={[styles.overlay, { backgroundColor: theme.overlay }]}>
              <Animated.View style={{ transform: [{ scale: pulse }] }}>
                <Ionicons name="trophy" size={56} color={theme.gold} />
              </Animated.View>
              <Text style={styles.overlayTitle}>You reached 2048!</Text>
              <Text style={styles.overlaySub}>
                Score {score} · {moves} moves
              </Text>
              <TouchableOpacity
                style={[styles.primaryBtn, { backgroundColor: theme.accent }]}
                onPress={() => {
                  setWonAcknowledged(true);
                }}
                activeOpacity={0.85}
              >
                <Text style={styles.primaryBtnText}>Keep Going</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={newGame} style={styles.backLink}>
                <Text style={[styles.backLinkText, { color: theme.accent }]}>
                  New Game
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </View>

      {/* Hint */}
      <View style={styles.hintBar}>
        <Ionicons name="swap-horizontal-outline" size={14} color={theme.secondaryText} />
        <Text style={styles.hintText}>Swipe to move tiles</Text>
      </View>

      {/* Menu */}
      <Modal
        visible={menuOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setMenuOpen(false)}
      >
        <Pressable style={styles.sheetOverlay} onPress={() => setMenuOpen(false)}>
          <Pressable style={styles.sheetCard} onPress={() => {}}>
            <SafeAreaView edges={["bottom"]}>
              <View style={styles.sheetHandle} />
              <Text style={styles.sheetTitle}>Game Menu</Text>

              <TouchableOpacity
                onPress={newGame}
                style={styles.sheetRow}
                activeOpacity={0.7}
              >
                <View style={[styles.sheetIconWrap, { backgroundColor: theme.surfaceAlt }]}>
                  <Ionicons name="refresh" size={18} color={theme.accent} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.sheetRowTitle}>New game</Text>
                  <Text style={styles.sheetRowSubtitle}>Start fresh</Text>
                </View>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={undo}
                disabled={undoStack.length === 0}
                style={[styles.sheetRow, undoStack.length === 0 && { opacity: 0.4 }]}
                activeOpacity={0.7}
              >
                <View style={[styles.sheetIconWrap, { backgroundColor: theme.surfaceAlt }]}>
                  <Ionicons name="arrow-undo" size={18} color={theme.accent} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.sheetRowTitle}>Undo</Text>
                  <Text style={styles.sheetRowSubtitle}>Revert the last move</Text>
                </View>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => {
                  setMenuOpen(false);
                  // "How to play" — simple alert is fine for now.
                }}
                style={styles.sheetRow}
                activeOpacity={0.7}
              >
                <View style={[styles.sheetIconWrap, { backgroundColor: theme.surfaceAlt }]}>
                  <Ionicons name="help-circle-outline" size={18} color={theme.accent} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.sheetRowTitle}>How to play</Text>
                  <Text style={styles.sheetRowSubtitle}>
                    Swipe tiles to merge equal numbers
                  </Text>
                </View>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => {
                  setMenuOpen(false);
                  onBack();
                }}
                style={styles.sheetRow}
                activeOpacity={0.7}
              >
                <View style={[styles.sheetIconWrap, { backgroundColor: theme.dangerBg }]}>
                  <Ionicons name="log-out-outline" size={18} color={theme.danger} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.sheetRowTitle, { color: theme.danger }]}>
                    Exit game
                  </Text>
                  <Text style={styles.sheetRowSubtitle}>Return to games list</Text>
                </View>
              </TouchableOpacity>
            </SafeAreaView>
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

function createStyles(theme: ThemeColors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: theme.background },
    header: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 8,
      paddingVertical: 10,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.border,
    },
    iconBtn: {
      width: 44,
      height: 44,
      alignItems: "center",
      justifyContent: "center",
    },
    headerCenter: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
    },
    headerTitle: { fontSize: 17, fontWeight: "800", color: theme.text },
    headerPill: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 8,
      backgroundColor: theme.surfaceAlt,
    },
    headerPillText: { fontSize: 10, fontWeight: "800", color: theme.gold },

    scoreRow: {
      flexDirection: "row",
      paddingHorizontal: 12,
      paddingVertical: 10,
      gap: 8,
    },
    scoreCell: {
      flex: 1,
      alignItems: "center",
      paddingVertical: 8,
      borderRadius: 12,
      backgroundColor: theme.surface,
    },
    scoreLabel: {
      fontSize: 9,
      fontWeight: "800",
      letterSpacing: 1,
      color: theme.secondaryText,
    },
    scoreValue: { fontSize: 16, fontWeight: "800", color: theme.text },

    boardOuter: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 12,
    },
    board: {
      position: "relative",
      borderRadius: 16,
      overflow: "hidden",
    },
    cell: {
      position: "absolute",
      alignItems: "center",
      justifyContent: "center",
    },

    overlay: {
      ...StyleSheet.absoluteFill,
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      paddingHorizontal: 20,
    },
    overlayTitle: {
      fontSize: 24,
      fontWeight: "800",
      color: theme.text,
      textAlign: "center",
    },
    overlaySub: {
      fontSize: 13,
      color: theme.secondaryText,
      textAlign: "center",
      lineHeight: 19,
    },
    primaryBtn: {
      marginTop: 10,
      borderRadius: 14,
      paddingHorizontal: 28,
      paddingVertical: 14,
      minWidth: 180,
      alignItems: "center",
    },
    primaryBtnText: { color: "#FFFFFF", fontSize: 15, fontWeight: "700" },
    backLink: { marginTop: 8, paddingVertical: 8 },
    backLinkText: { fontSize: 13, fontWeight: "700" },

    hintBar: {
      paddingVertical: 10,
      paddingHorizontal: 20,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
    },
    hintText: {
      fontSize: 11,
      color: theme.secondaryText,
      fontWeight: "600",
    },

    sheetOverlay: {
      flex: 1,
      backgroundColor: "rgba(0,0,0,0.45)",
      justifyContent: "flex-end",
    },
    sheetCard: {
      backgroundColor: theme.background,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      paddingHorizontal: 20,
      paddingTop: 10,
      paddingBottom: 10,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
    },
    sheetHandle: {
      alignSelf: "center",
      width: 44,
      height: 4,
      borderRadius: 2,
      backgroundColor: theme.border,
      marginBottom: 8,
    },
    sheetTitle: {
      fontSize: 16,
      fontWeight: "800",
      color: theme.text,
      textAlign: "center",
      marginBottom: 8,
    },
    sheetRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingVertical: 12,
    },
    sheetIconWrap: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: "center",
      justifyContent: "center",
    },
    sheetRowTitle: { fontSize: 15, fontWeight: "600", color: theme.text },
    sheetRowSubtitle: {
      fontSize: 11,
      color: theme.secondaryText,
      marginTop: 2,
    },
  });
}