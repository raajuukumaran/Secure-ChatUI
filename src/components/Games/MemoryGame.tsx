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
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { useTheme } from "../../context/ThemeContext";
import type { GameCompletionDraft } from "../../types/history";

type Props = {
  onBack: () => void;
  onGameComplete?: (result: GameCompletionDraft) => void;
};

type Difficulty = "easy" | "normal" | "hard";

type Card = {
  id: number;        // index in the board array
  glyph: string;     // the "face" of the card (emoji, letter, icon name…)
  pairId: number;    // cards sharing the same pairId match
};

type BoardCard = Card & {
  flipped: boolean;
  matched: boolean;
  flipError: boolean;
};

const GLYPHS = [
  "🚀", "🎨", "🍀", "🎧", "🌙", "⚡", "🔥", "🌟",
  "🎲", "🎯", "💎", "🌈", "🦋", "🍁", "🐬", "🎸",
];

const DIFFICULTY_CONFIG: Record<
  Difficulty,
  { label: string; cols: number; rows: number; pairs: number }
> = {
  easy: { label: "Easy", cols: 4, rows: 3, pairs: 6 },
  normal: { label: "Normal", cols: 4, rows: 4, pairs: 8 },
  hard: { label: "Hard", cols: 4, rows: 5, pairs: 10 },
};

const STORAGE_PREFIX = "memory_best_";
const DIFFICULTY_KEY = "memory_difficulty";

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
    cardFace: "#FFFFFF",
    cardFaceBorder: "#E1EBE5",
    cardBack: "#12A659",
    cardBackInner: "#0F8F4D",
    cardBackGlyph: "#FFFFFF",
    cardMatched: "#DDF5E5",
    cardMatchedBorder: "#8FD8AE",
    cardWrong: "#FDEAEA",
    cardWrongBorder: "#F0A5A5",
    overlayBg: "rgba(247, 250, 248, 0.96)",
    overlayCard: "#FFFFFF",
    overlayShadow: "rgba(15, 40, 25, 0.10)",
    primaryBtn: "#12A659",
    primaryBtnText: "#FFFFFF",
    ghostText: "#0E2E1F",
    dangerBg: "#FDEAEA",
    danger: "#C43D3D",
    sheetHandle: "#D3DFD8",
    separator: "#EDF2EF",
    gold: "#E7A616",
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
    cardFace: "#14201A",
    cardFaceBorder: "#1D2C24",
    cardBack: "#3EE08A",
    cardBackInner: "#2BC473",
    cardBackGlyph: "#062513",
    cardMatched: "rgba(62, 224, 138, 0.16)",
    cardMatchedBorder: "rgba(62, 224, 138, 0.5)",
    cardWrong: "rgba(255, 107, 107, 0.16)",
    cardWrongBorder: "rgba(255, 107, 107, 0.5)",
    overlayBg: "rgba(11, 20, 16, 0.94)",
    overlayCard: "#14201A",
    overlayShadow: "rgba(0, 0, 0, 0.45)",
    primaryBtn: "#3EE08A",
    primaryBtnText: "#062513",
    ghostText: "#EAF6EE",
    dangerBg: "rgba(255, 107, 107, 0.14)",
    danger: "#FF8A8A",
    sheetHandle: "#2C3D34",
    separator: "#1C2A23",
    gold: "#F5C242",
  },
};
type ThemeColors = typeof themes.light;

function shuffle<T>(arr: T[]): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function buildBoard(difficulty: Difficulty): BoardCard[] {
  const { pairs } = DIFFICULTY_CONFIG[difficulty];
  const chosen = shuffle(GLYPHS).slice(0, pairs);
  const pairs_dupes: Array<{ glyph: string; pairId: number }> = [];
  chosen.forEach((glyph, idx) => {
    pairs_dupes.push({ glyph, pairId: idx });
    pairs_dupes.push({ glyph, pairId: idx });
  });
  const shuffled = shuffle(pairs_dupes);
  return shuffled.map((p, id) => ({
    id,
    glyph: p.glyph,
    pairId: p.pairId,
    flipped: false,
    matched: false,
    flipError: false,
  }));
}

function formatTime(totalMs: number): string {
  const total = Math.max(0, Math.floor(totalMs / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
}

export default function MemoryGame({ onBack, onGameComplete }: Props) {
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

  /* ---------- State ---------- */
  const [difficulty, setDifficulty] = useState<Difficulty>("normal");
  const [board, setBoard] = useState<BoardCard[]>(() =>
    buildBoard("normal"),
  );
  const [firstId, setFirstId] = useState<number | null>(null);
  const [secondId, setSecondId] = useState<number | null>(null);
  const [moves, setMoves] = useState(0);
  const [matchedPairs, setMatchedPairs] = useState(0);
  const [gameState, setGameState] = useState<"idle" | "playing" | "won">(
    "idle",
  );
  const [elapsedMs, setElapsedMs] = useState(0);
  const [bestMoves, setBestMoves] = useState<number | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [busy, setBusy] = useState(false); // during mismatch flip-back

  /* ---------- Refs ---------- */
  const startedAtRef = useRef<number | null>(null);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const compareTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const completionRecordedRef = useRef(false);

  const totalPairs = DIFFICULTY_CONFIG[difficulty].pairs;

  /* ---------- Hydrate ---------- */
  useEffect(() => {
    (async () => {
      try {
        const savedDiff = await AsyncStorage.getItem(DIFFICULTY_KEY);
        if (
          savedDiff === "easy" ||
          savedDiff === "normal" ||
          savedDiff === "hard"
        ) {
          setDifficulty(savedDiff);
          setBoard(buildBoard(savedDiff));
        }
      } catch {}
    })();
  }, []);

  /* ---------- Load best for current difficulty ---------- */
  useEffect(() => {
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(
          `${STORAGE_PREFIX}${difficulty}`,
        );
        setBestMoves(raw ? parseInt(raw, 10) || null : null);
      } catch {
        setBestMoves(null);
      }
    })();
  }, [difficulty]);

  /* ---------- Timer ---------- */
  const clearTick = useCallback(() => {
    if (tickRef.current) {
      clearInterval(tickRef.current);
      tickRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (gameState !== "playing") {
      clearTick();
      return;
    }
    if (!startedAtRef.current) startedAtRef.current = Date.now();
    clearTick();
    tickRef.current = setInterval(() => {
      if (startedAtRef.current) {
        setElapsedMs(Date.now() - startedAtRef.current);
      }
    }, 500);
    return () => clearTick();
  }, [gameState, clearTick]);

  /* ---------- Helpers ---------- */
  const clearPendingCompare = useCallback(() => {
    if (compareTimeoutRef.current) {
      clearTimeout(compareTimeoutRef.current);
      compareTimeoutRef.current = null;
    }
  }, []);

  const resetGame = useCallback(
    (nextDifficulty: Difficulty = difficulty) => {
      clearTick();
      clearPendingCompare();
      startedAtRef.current = null;
      setElapsedMs(0);
      setMoves(0);
      setMatchedPairs(0);
      setFirstId(null);
      setSecondId(null);
      setBusy(false);
      setGameState("idle");
      completionRecordedRef.current = false;
      setBoard(buildBoard(nextDifficulty));
      setMenuOpen(false);
    },
    [difficulty, clearTick, clearPendingCompare],
  );

  const pickDifficulty = useCallback(
    async (d: Difficulty) => {
      setDifficulty(d);
      setMenuOpen(false);
      try {
        await AsyncStorage.setItem(DIFFICULTY_KEY, d);
      } catch {}
      resetGame(d);
    },
    [resetGame],
  );

  useEffect(() => {
    if (gameState !== "won" || completionRecordedRef.current) return;
    completionRecordedRef.current = true;
    onGameComplete?.({
      gameKey: "memory",
      result: "won",
      details: {
        difficulty,
        moves,
        durationSeconds: Math.floor(elapsedMs / 1000),
      },
    });
  }, [difficulty, elapsedMs, gameState, moves, onGameComplete]);

  const startGame = useCallback(() => {
    // First tap of the game just needs to change state; the board is
    // already built. Any flip triggers "playing" below as well.
    setGameState("playing");
    if (!startedAtRef.current) startedAtRef.current = Date.now();
  }, []);

  /* ---------- Card tap ---------- */
  const onCardPress = useCallback(
    (card: BoardCard) => {
      if (busy) return;
      if (gameState === "won") return;
      if (card.matched || card.flipped) return;

      // First tap ever → start the game and timer.
      if (gameState === "idle") {
        setGameState("playing");
        if (!startedAtRef.current) startedAtRef.current = Date.now();
      }

      // Reveal the tapped card immediately.
      setBoard((prev) =>
        prev.map((c) => (c.id === card.id ? { ...c, flipped: true } : c)),
      );

      // First card of the pair.
      if (firstId === null) {
        setFirstId(card.id);
        return;
      }

      // Second card of the pair.
      const aId = firstId;
      const bId = card.id;
      setSecondId(bId);
      setMoves((m) => m + 1);

      const a = board.find((c) => c.id === aId);
      const isMatch = a && a.pairId === card.pairId;

      if (isMatch) {
        // Mark matched and count.
        setBoard((prev) =>
          prev.map((c) =>
            c.id === aId || c.id === bId
              ? { ...c, matched: true, flipped: true }
              : c,
          ),
        );
        setFirstId(null);
        setSecondId(null);
        setMatchedPairs((n) => {
          const next = n + 1;
          if (next >= totalPairs) {
            // Win!
            clearTick();
            const finalMoves = moves + 1;
            void (async () => {
              try {
                if (
                  bestMoves === null ||
                  finalMoves < bestMoves
                ) {
                  setBestMoves(finalMoves);
                  await AsyncStorage.setItem(
                    `${STORAGE_PREFIX}${difficulty}`,
                    String(finalMoves),
                  );
                }
              } catch {}
              setGameState("won");
            })();
          }
          return next;
        });
      } else {
        // Wrong: show briefly, then flip back.
        setBusy(true);
        clearPendingCompare();
        compareTimeoutRef.current = setTimeout(() => {
          setBoard((prev) =>
            prev.map((c) =>
              c.id === aId || c.id === bId
                ? { ...c, flipped: false, flipError: false }
                : c,
            ),
          );
          setFirstId(null);
          setSecondId(null);
          setBusy(false);
          compareTimeoutRef.current = null;
        }, 700);

        // Mark both as wrong so they flash red.
        setBoard((prev) =>
          prev.map((c) =>
            c.id === aId || c.id === bId
              ? { ...c, flipError: true }
              : c,
          ),
        );
      }
    },
    [
      busy,
      gameState,
      firstId,
      board,
      totalPairs,
      moves,
      bestMoves,
      difficulty,
      clearTick,
      clearPendingCompare,
    ],
  );

  /* ---------- Grid sizing ---------- */
  const GRID_H_PADDING = 24;
  const HEADER_EST = 60;
  const SCORE_EST = 78;
  const HINT_EST = 32;
  const BOTTOM_PADDING = Math.max(12, insets.bottom) + 12;

  const maxGridW = winW - GRID_H_PADDING;
  const maxGridH =
    winH -
    insets.top -
    insets.bottom -
    HEADER_EST -
    SCORE_EST -
    HINT_EST -
    BOTTOM_PADDING;

  const { cols, rows } = DIFFICULTY_CONFIG[difficulty];
  const gap = 8;
  const cellSize = useMemo(() => {
    const byW = (maxGridW - gap * (cols - 1)) / cols;
    const byH = (maxGridH - gap * (rows - 1)) / rows;
    return Math.max(44, Math.floor(Math.min(byW, byH)));
  }, [maxGridW, maxGridH, cols, rows]);

  const gridW = cols * cellSize + gap * (cols - 1);
  const gridH = rows * cellSize + gap * (rows - 1);

  /* ---------- UI ---------- */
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
          <Text style={styles.headerTitle}>Memory</Text>
          <View
            style={[
              styles.diffPill,
              {
                backgroundColor: theme.accentSoft,
                borderColor: theme.accentSoftBorder,
              },
            ]}
          >
            <Ionicons
              name="grid-outline"
              size={11}
              color={theme.accent}
            />
            <Text style={styles.diffPillText}>
              {DIFFICULTY_CONFIG[difficulty].label}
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
              name="swap-horizontal-outline"
              size={12}
              color={theme.secondaryText}
            />
            <Text style={styles.scoreCardLabel}>MOVES</Text>
          </View>
          <Text style={styles.scoreCardValue}>{moves}</Text>
        </View>

        <View style={styles.scoreCard}>
          <View style={styles.scoreCardHeader}>
            <Ionicons
              name="checkmark-done-outline"
              size={12}
              color={theme.accent}
            />
            <Text style={styles.scoreCardLabel}>PAIRS</Text>
          </View>
          <Text style={[styles.scoreCardValue, { color: theme.accent }]}>
            {matchedPairs} / {totalPairs}
          </Text>
        </View>

        <View style={styles.scoreCard}>
          <View style={styles.scoreCardHeader}>
            <Ionicons
              name="time-outline"
              size={12}
              color={theme.secondaryText}
            />
            <Text style={styles.scoreCardLabel}>TIME</Text>
          </View>
          <Text style={styles.scoreCardValue}>
            {formatTime(elapsedMs)}
          </Text>
        </View>
      </View>

      {/* Board */}
      <View style={styles.boardArea}>
        <View
          style={{
            width: gridW,
            height: gridH,
            flexDirection: "row",
            flexWrap: "wrap",
            gap,
          }}
        >
          {board.map((c) => {
            const showFace = c.flipped || c.matched;
            const isMatched = c.matched;
            const isWrong = c.flipError;

            const bg = isMatched
              ? theme.cardMatched
              : isWrong
                ? theme.cardWrong
                : showFace
                  ? theme.cardFace
                  : theme.cardBack;

            const border = isMatched
              ? theme.cardMatchedBorder
              : isWrong
                ? theme.cardWrongBorder
                : showFace
                  ? theme.cardFaceBorder
                  : theme.cardBackInner;

            const content = showFace ? (
              <Text
                style={{
                  fontSize: cellSize * 0.5,
                  textAlign: "center",
                }}
              >
                {c.glyph}
              </Text>
            ) : (
              <Ionicons
                name="help"
                size={cellSize * 0.42}
                color={theme.cardBackGlyph}
              />
            );

            return (
              <TouchableOpacity
                key={c.id}
                onPress={() => onCardPress(c)}
                activeOpacity={0.85}
                disabled={
                  c.matched || c.flipped || busy || gameState === "won"
                }
                style={{
                  width: cellSize,
                  height: cellSize,
                  borderRadius: cellSize * 0.22,
                  backgroundColor: bg,
                  borderWidth: 1.5,
                  borderColor: border,
                  alignItems: "center",
                  justifyContent: "center",
                  shadowColor: isMatched
                    ? theme.accent
                    : isWrong
                      ? theme.danger
                      : "#000",
                  shadowOpacity: isMatched || isWrong ? 0.35 : 0.06,
                  shadowRadius: isMatched || isWrong ? 8 : 3,
                  shadowOffset: { width: 0, height: 2 },
                  elevation: isMatched || isWrong ? 4 : 1,
                }}
              >
                {content}
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Win overlay inside the board area */}
        {gameState === "won" && (
          <View
            style={[styles.overlay, { backgroundColor: theme.overlayBg }]}
          >
            <View
              style={[
                styles.overlayCard,
                {
                  backgroundColor: theme.overlayCard,
                  shadowColor: theme.overlayShadow,
                },
              ]}
            >
              <View style={styles.overlayIconWrap}>
                <Ionicons name="trophy" size={26} color={theme.gold} />
              </View>
              <Text style={styles.overlayTitle}>All pairs found!</Text>
              <Text style={styles.overlaySubtitle}>
                {moves} moves · {formatTime(elapsedMs)}
                {bestMoves !== null
                  ? `\nBest: ${bestMoves} moves`
                  : ""}
              </Text>

              <TouchableOpacity
                onPress={() => resetGame(difficulty)}
                style={[
                  styles.primaryBtn,
                  { backgroundColor: theme.primaryBtn },
                ]}
                activeOpacity={0.85}
              >
                <Text
                  style={[
                    styles.primaryBtnText,
                    { color: theme.primaryBtnText },
                  ]}
                >
                  Play Again
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setMenuOpen(true)}
                activeOpacity={0.7}
                style={styles.secondaryBtn}
              >
                <Text
                  style={[
                    styles.secondaryBtnText,
                    { color: theme.ghostText },
                  ]}
                >
                  Change difficulty
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* Start overlay */}
        {gameState === "idle" && (
          <View
            style={[styles.overlay, { backgroundColor: theme.overlayBg }]}
          >
            <View
              style={[
                styles.overlayCard,
                {
                  backgroundColor: theme.overlayCard,
                  shadowColor: theme.overlayShadow,
                },
              ]}
            >
              <View style={styles.overlayIconWrap}>
                <Ionicons
                  name="grid-outline"
                  size={26}
                  color={theme.accent}
                />
              </View>
              <Text style={styles.overlayTitle}>Ready to play?</Text>
              <Text style={styles.overlaySubtitle}>
                Flip cards to find every matching pair. Fewer moves is
                better.
              </Text>
              <TouchableOpacity
                onPress={startGame}
                style={[
                  styles.primaryBtn,
                  { backgroundColor: theme.primaryBtn },
                ]}
                activeOpacity={0.85}
              >
                <Text
                  style={[
                    styles.primaryBtnText,
                    { color: theme.primaryBtnText },
                  ]}
                >
                  Start
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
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
          name="hand-left-outline"
          size={13}
          color={theme.mutedText}
        />
        <Text style={styles.hintText}>
          Tap two cards to find a pair
        </Text>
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
              subtitle="Shuffle and start over"
              onPress={() => resetGame(difficulty)}
              theme={theme}
            />

            <SheetRow
              icon="help-circle-outline"
              title="How to play"
              subtitle="Tap two cards to find a pair"
              onPress={() => {
                // simple inline "how to play" via the same sheet
                // nothing extra needed
                setMenuOpen(false);
                setGameState("idle");
                resetGame(difficulty);
              }}
              theme={theme}
            />

            <View style={styles.sectionDivider} />
            <Text style={styles.sectionTitle}>DIFFICULTY</Text>
            <View style={styles.diffGrid}>
              {(Object.keys(DIFFICULTY_CONFIG) as Difficulty[]).map(
                (d) => {
                  const isSel = difficulty === d;
                  return (
                    <TouchableOpacity
                      key={d}
                      onPress={() => void pickDifficulty(d)}
                      activeOpacity={0.7}
                      style={[
                        styles.diffChip,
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
                          styles.diffChipText,
                          { color: isSel ? "#FFFFFF" : theme.text },
                        ]}
                      >
                        {DIFFICULTY_CONFIG[d].label}
                      </Text>
                    </TouchableOpacity>
                  );
                },
              )}
            </View>

            <View style={styles.sectionDivider} />

            <SheetRow
              icon="log-out-outline"
              iconColor={theme.danger}
              iconBg={theme.dangerBg}
              title="Exit game"
              subtitle="Return to games list"
              onPress={() => {
                setMenuOpen(false);
                onBack();
              }}
              theme={theme}
            />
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
        <Ionicons name={icon} size={19} color={iconColor ?? theme.accent} />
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
      <Ionicons name="chevron-forward" size={18} color={theme.mutedText} />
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
    diffPill: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderRadius: 999,
      borderWidth: 1,
    },
    diffPillText: {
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
      paddingHorizontal: 12,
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
      fontSize: 18,
      fontWeight: "900",
      color: theme.text,
      marginTop: 2,
    },

    boardArea: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 12,
      position: "relative",
    },
    overlay: {
      ...StyleSheet.absoluteFill,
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
    diffGrid: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
      marginBottom: 4,
    },
    diffChip: {
      paddingHorizontal: 14,
      paddingVertical: 9,
      borderRadius: 12,
      borderWidth: 1,
      minWidth: 76,
      alignItems: "center",
    },
    diffChipText: { fontSize: 13, fontWeight: "700" },
  });
}