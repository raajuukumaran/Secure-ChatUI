import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator, Animated, Easing, Modal, Pressable, StatusBar, StyleSheet,
  Text, TouchableOpacity, View, useColorScheme, useWindowDimensions,
  Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { Chessboard, type ChessboardRef, type Move } from "@og-nav/expo-chessboard";
import { Chess } from "chess.ts";
import { Game as ChessEngine } from "js-chess-engine";

import { useTheme } from "../../context/ThemeContext";
import type { GameCompletionDraft } from "../../types/history";

type Props = {
  onBack: () => void;
  onUpgrade?: (feature?: string) => void;
  onGameComplete?: (result: GameCompletionDraft) => void;
};
type Difficulty = 1 | 2 | 3 | 4 | 5;
type GamePhase = "toss" | "playing";

const AI_DELAY_MS = 400;
const HINT_DURATION_MS = 4000;

const themes = {
  light: {
    background: "#FFFFFF", surface: "#F8FAF8", surfaceAlt: "#F1F5F2",
    text: "#153C2B", secondaryText: "#748079", accent: "#168553",
    border: "#E5EBE7", overlay: "rgba(255,255,255,0.94)",
    premiumBg: "#FEF3C7", premium: "#F59E0B",
    danger: "#B91C1C", gold: "#D4A017",
    hint: "#8B5CF6", hintBg: "#EDE9FE",
  },
  dark: {
    background: "#101713", surface: "#151F19", surfaceAlt: "#1C2720",
    text: "#E8F2EB", secondaryText: "#A4B3A8", accent: "#63D995",
    border: "#29372E", overlay: "rgba(16,23,19,0.94)",
    premiumBg: "#3B2E11", premium: "#FBBF24",
    danger: "#FCA5A5", gold: "#F5C242",
    hint: "#A78BFA", hintBg: "#2E1F4A",
  },
};

type ThemeColors = typeof themes.light;

function getBoardSquare(row: number, column: number, flipped: boolean): string {
  const file = flipped ? 7 - column : column;
  const rank = flipped ? row + 1 : 8 - row;
  return `${String.fromCharCode(97 + file)}${rank}`;
}

function CoinTossScreen({ onResult, theme, styles }: { onResult: (playerIsWhite: boolean) => void; theme: ThemeColors; styles: any; }) {
  const [flipping, setFlipping] = useState(false);
  const [result, setResult] = useState<"heads" | "tails" | null>(null);
  const flipAnim = useRef(new Animated.Value(0)).current;

  const flipCoin = () => {
    if (flipping) return;
    setFlipping(true);
    setResult(null);
    flipAnim.setValue(0);

    Animated.timing(flipAnim, {
      toValue: 10, duration: 1200, easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== "web",
    }).start(() => {
      const isHeads = Math.random() > 0.5;
      setResult(isHeads ? "heads" : "tails");
      setFlipping(false);
      setTimeout(() => onResult(isHeads), 800);
    });
  };

  const rotateY = flipAnim.interpolate({ inputRange: [0, 10], outputRange: ["0deg", "3600deg"] });

  return (
    <View style={styles.tossContainer}>
      <Text style={styles.tossTitle}>Coin Toss</Text>
      <Text style={styles.tossSubtitle}>Heads = You play White (First)</Text>
      <TouchableOpacity onPress={flipCoin} disabled={flipping} activeOpacity={0.8}>
        <Animated.View style={[styles.coin, { transform: [{ rotateY }] }]}>
          <Text style={styles.coinText}>{result ? (result === "heads" ? "♔" : "♚") : "?"}</Text>
        </Animated.View>
      </TouchableOpacity>
      <Text style={styles.tossStatus}>
        {flipping ? "Flipping..." : result ? (result === "heads" ? "You are White!" : "You are Black!") : "Tap the coin to flip"}
      </Text>
    </View>
  );
}

export default function ChessGame({
  onBack,
  onUpgrade,
  onGameComplete,
}: Props) {
  const systemColorScheme = useColorScheme();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const { appTheme } = useTheme();
  const isDark = appTheme === "system" ? systemColorScheme === "dark" : appTheme === "dark";
  const theme: ThemeColors = isDark ? themes.dark : themes.light;
  const styles = useMemo(() => createStyles(theme), [theme]);
  const boardSize = Math.max(
    160,
    Math.min(340, screenWidth - 32, screenHeight - 180),
  );

  const chess = useMemo(() => new Chess(), []);
  const boardRef = useRef<ChessboardRef>(null);

  const [phase, setPhase] = useState<GamePhase>("toss");
  const [playerIsWhite, setPlayerIsWhite] = useState(true);
  const [fen, setFen] = useState(chess.fen());
  const [thinking, setThinking] = useState(false);
  const [status, setStatus] = useState<"playing" | "won" | "lost" | "draw">("playing");
  const [showTurnWaitIndicator, setShowTurnWaitIndicator] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [hintSquares, setHintSquares] = useState<{ from: string; to: string } | null>(null);
  const [nativeSelectedSquare, setNativeSelectedSquare] = useState<string | null>(null);
  const hintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const completionRecordedRef = useRef(false);

  const clearHint = useCallback(() => {
    if (hintTimerRef.current) { clearTimeout(hintTimerRef.current); hintTimerRef.current = null; }
    setHint(null); setHintSquares(null);
  }, []);

  const startNewGame = useCallback(() => {
    // 重置 chess 实例：通过加载初始 FEN 来重置内部状态
    completionRecordedRef.current = false;
    chess.load("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
    setFen(chess.fen());
    setStatus("playing");
    setThinking(false);
    setShowTurnWaitIndicator(false);
    setNativeSelectedSquare(null);
    clearHint();
    setPhase("toss");
  }, [chess, clearHint]);

  useEffect(() => {
    if (
      phase !== "playing" ||
      status === "playing" ||
      completionRecordedRef.current
    ) {
      return;
    }
    completionRecordedRef.current = true;
    onGameComplete?.({
      gameKey: "chess",
      result: status,
      details: {
        playerColor: playerIsWhite ? "white" : "black",
        moves: chess.history().length,
      },
    });
  }, [chess, onGameComplete, phase, playerIsWhite, status]);

  useEffect(() => {
    if (phase !== "playing" || status !== "playing") return;
    const playerTurn = chess.turn() === (playerIsWhite ? "w" : "b");
    if (!playerTurn) return;

    const timer = setTimeout(() => setShowTurnWaitIndicator(true), 30_000);
    return () => clearTimeout(timer);
  }, [phase, status, playerIsWhite, chess, fen]);

  // AI 走棋逻辑
  useEffect(() => {
    if (phase !== "playing" || status !== "playing") return;
    const turn = chess.turn();
    const aiIsWhite = !playerIsWhite;
    const aiTurn = (aiIsWhite && turn === "w") || (!aiIsWhite && turn === "b");
    if (!aiTurn) return;

    const timer = setTimeout(() => {
      try {
        const engine = new ChessEngine(chess.fen());
        const result = engine.ai({ level: 3 });
        const moveObj = result.move as Record<string, string>;
        const fromKey = Object.keys(moveObj)[0];
        const toSquare = fromKey ? moveObj[fromKey] : undefined;
        if (!fromKey || !toSquare) throw new Error("AI returned no move.");

        const board = boardRef.current;
        if (!board) throw new Error("Chessboard is not ready.");
        board.animateMove(fromKey.toLowerCase(), toSquare.toLowerCase(), "q");
      } catch (e) {
        console.warn("AI move failed:", e);
      } finally {
        setThinking(false);
      }
    }, AI_DELAY_MS);
    return () => clearTimeout(timer);
  }, [phase, status, playerIsWhite, chess, fen]);

  // 游戏结束检测
  useEffect(() => {
    if (phase !== "playing") return;
    if (chess.gameOver()) {
      if (chess.inCheckmate()) {
        const loserIsWhite = chess.turn() === "w";
        const playerIsLoser = (loserIsWhite && playerIsWhite) || (!loserIsWhite && !playerIsWhite);
        setStatus(playerIsLoser ? "lost" : "won");
      } else {
        setStatus("draw");
      }
    }
  }, [fen, phase, playerIsWhite, chess]);

  // 处理用户拖拽
  const handleBoardMove = useCallback((move: Move) => {
    if (phase !== "playing" || status !== "playing") return;

    setShowTurnWaitIndicator(false);
    setNativeSelectedSquare(null);
    setFen(chess.fen());
    if (move.color === (playerIsWhite ? "w" : "b")) {
      setThinking(true);
      clearHint();
    } else {
      setThinking(false);
    }
  }, [phase, status, playerIsWhite, chess, clearHint]);

  const playerColor = playerIsWhite ? "w" : "b";
  const nativeLegalTargets = useMemo(
    () =>
      nativeSelectedSquare
        ? chess
            .moves({ square: nativeSelectedSquare, verbose: true })
            .map((move) => move.to)
        : [],
    [chess, fen, nativeSelectedSquare],
  );
  const handleNativeSquarePress = useCallback(
    (square: string) => {
      if (
        phase !== "playing" ||
        status !== "playing" ||
        chess.turn() !== playerColor
      ) {
        return;
      }

      const piece = chess.get(square);
      if (!nativeSelectedSquare) {
        if (piece?.color === playerColor) setNativeSelectedSquare(square);
        return;
      }

      if (square === nativeSelectedSquare) {
        setNativeSelectedSquare(null);
        return;
      }

      const move = chess
        .moves({ square: nativeSelectedSquare, verbose: true })
        .find((candidate) => candidate.to === square);
      if (move) {
        setNativeSelectedSquare(null);
        boardRef.current?.animateMove(
          move.from,
          move.to,
          move.promotion,
        );
        return;
      }

      setNativeSelectedSquare(
        piece?.color === playerColor ? square : null,
      );
    },
    [chess, nativeSelectedSquare, phase, playerColor, status],
  );

  // 提示功能
  const requestHint = useCallback(() => {
    if (phase !== "playing" || status !== "playing") return;
    const turn = chess.turn();
    const playerTurn = (playerIsWhite && turn === "w") || (!playerIsWhite && turn === "b");
    if (!playerTurn) return;

    try {
      const engine = new ChessEngine(chess.fen());
      const result = engine.ai({ level: 3, play: false });
      const moveObj = result.move as Record<string, string>;
      const from = Object.keys(moveObj)[0].toLowerCase();
      const to = moveObj[Object.keys(moveObj)[0]].toLowerCase();

      setHint(`Try ${from.toUpperCase()} → ${to.toUpperCase()}`);
      setHintSquares({ from, to });

      if (hintTimerRef.current) clearTimeout(hintTimerRef.current);
      hintTimerRef.current = setTimeout(() => {
        hintTimerRef.current = null;
        setHint(null); setHintSquares(null);
      }, HINT_DURATION_MS);
    } catch (e) { console.warn("Hint failed:", e); }
  }, [phase, status, playerIsWhite, chess]);

  useEffect(() => () => { if (hintTimerRef.current) clearTimeout(hintTimerRef.current); }, []);

  if (phase === "toss") {
    return (
      <SafeAreaView style={styles.safe} edges={["top", "left", "right", "bottom"]}>
        <StatusBar barStyle={isDark ? "light-content" : "dark-content"} />
        <CoinTossScreen onResult={(isWhite) => { setPlayerIsWhite(isWhite); setThinking(!isWhite); setPhase("playing"); }} theme={theme} styles={styles} />
      </SafeAreaView>
    );
  }

  // 关键：playerSide 始终为玩家所执的一方，保证可以拖动
  const playerSide = playerIsWhite ? "white" : "black";

  return (
    <SafeAreaView style={styles.safe} edges={["top", "left", "right", "bottom"]}>
      <StatusBar barStyle={isDark ? "light-content" : "dark-content"} />

      <View style={styles.header}>
        <TouchableOpacity onPress={onBack} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={theme.text} />
        </TouchableOpacity>
        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle}>Chess</Text>
          <View style={styles.headerModePill}>
            <Ionicons name="people-outline" size={11} color={theme.accent} />
            <Text style={styles.headerModeText}>{playerIsWhite ? "You are White" : "You are Black"}</Text>
          </View>
        </View>
        <TouchableOpacity onPress={startNewGame} style={styles.menuButton}>
          <Ionicons name="refresh" size={22} color={theme.text} />
        </TouchableOpacity>
      </View>

      <View style={styles.statusRow}>
        {showTurnWaitIndicator && (
          <ActivityIndicator size="small" color={theme.accent} />
        )}
        <Text style={styles.statusText}>
          {showTurnWaitIndicator
            ? "Still your turn — take your time"
            : status === "playing"
              ? thinking
                ? "AI thinking…"
                : `${chess.turn() === "w" ? "White" : "Black"}'s turn`
              : status === "won"
                ? "You win!"
                : status === "lost"
                  ? "AI wins"
                  : "Draw"}
        </Text>
      </View>
      {status === "playing" && (
        <Text style={styles.statusHint}>
          Pawns block the king, queen, bishops, and rooks at first; knights can jump.
        </Text>
      )}

      {hint && (
        <View style={styles.hintBanner}>
          <Ionicons name="bulb-outline" size={14} color={theme.hint} />
          <Text style={[styles.hintText, { color: theme.hint }]}>{hint}</Text>
        </View>
      )}

      <View style={styles.boardWrap}>
        <View style={[styles.boardFrame, { width: boardSize, height: boardSize }]}>
          <Chessboard
            ref={boardRef}
            chess={chess}
            boardSize={boardSize}
            playerSide={playerSide}
            boardOrientation={playerIsWhite ? "white" : "black"}
            gestureEnabled={Platform.OS === "web"}
            onMove={handleBoardMove}
            highlightedSquares={hintSquares ? [
              { square: hintSquares.from as any, type: "ring", color: theme.hint },
              { square: hintSquares.to as any, type: "fill", color: theme.hint + "CC" },
            ] : undefined}
          />
          {Platform.OS !== "web" && (
            <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
              {Array.from({ length: 8 }, (_, row) => (
                <View key={row} style={styles.nativeBoardRow}>
                  {Array.from({ length: 8 }, (_, column) => {
                    const square = getBoardSquare(row, column, !playerIsWhite);
                    const isSelected = square === nativeSelectedSquare;
                    const isLegalTarget = nativeLegalTargets.includes(square);
                    return (
                      <Pressable
                        key={square}
                        style={[
                          styles.nativeBoardSquare,
                          isSelected && styles.nativeSelectedSquare,
                        ]}
                        onPress={() => handleNativeSquarePress(square)}
                        accessibilityRole="button"
                        accessibilityLabel={`Chess square ${square}`}
                      >
                        {isLegalTarget && <View style={styles.nativeLegalTarget} />}
                      </Pressable>
                    );
                  })}
                </View>
              ))}
            </View>
          )}
        </View>
      </View>

      <View style={styles.scoreRow}>
        <TouchableOpacity onPress={requestHint} style={[styles.restartBtn, { backgroundColor: theme.hint }]}>
          <Ionicons name="bulb-outline" size={18} color="#FFFFFF" />
        </TouchableOpacity>
        <TouchableOpacity onPress={startNewGame} style={[styles.restartBtn, { backgroundColor: theme.accent }]}>
          <Ionicons name="refresh" size={18} color="#FFFFFF" />
        </TouchableOpacity>
      </View>

      {status !== "playing" && (
        <Modal visible transparent animationType="fade">
          <View style={[styles.resultOverlay, { backgroundColor: theme.overlay }]}>
            <Ionicons name={status === "won" ? "trophy" : status === "lost" ? "sad-outline" : "remove-circle-outline"} size={54} color={status === "won" ? theme.gold : theme.danger} />
            <Text style={styles.resultTitle}>{status === "won" ? "You win!" : status === "lost" ? "AI wins" : "Draw"}</Text>
            <TouchableOpacity onPress={startNewGame} style={[styles.primaryBtn, { backgroundColor: theme.accent }]}>
              <Text style={styles.primaryBtnText}>New Game</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={onBack}><Text style={{ color: theme.accent, marginTop: 12 }}>Back</Text></TouchableOpacity>
          </View>
        </Modal>
      )}
    </SafeAreaView>
  );
}

function createStyles(theme: ThemeColors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: theme.background },
    header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border },
    backButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
    headerCenter: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
    headerTitle: { fontSize: 17, fontWeight: "700", color: theme.text },
    headerModePill: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, backgroundColor: theme.surfaceAlt },
    headerModeText: { fontSize: 10, fontWeight: "700", color: theme.accent, letterSpacing: 0.4 },
    menuButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
    statusRow: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 8, paddingHorizontal: 20, paddingTop: 10 },
    statusText: { fontSize: 13, fontWeight: "700", color: theme.text },
    statusHint: { fontSize: 11, color: theme.secondaryText, textAlign: "center", paddingHorizontal: 12, paddingTop: 4 },
    hintBanner: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, marginHorizontal: 20, marginTop: 8, paddingVertical: 8, borderRadius: 10, backgroundColor: theme.hintBg },
    hintText: { fontSize: 12, fontWeight: "700" },
    boardWrap: { flex: 1, alignItems: "center", justifyContent: "center", paddingVertical: 8 },
    boardFrame: { position: "relative" },
    nativeBoardRow: { flex: 1, flexDirection: "row" },
    nativeBoardSquare: { flex: 1, alignItems: "center", justifyContent: "center" },
    nativeSelectedSquare: { backgroundColor: "rgba(99, 217, 149, 0.35)" },
    nativeLegalTarget: {
      width: "28%",
      aspectRatio: 1,
      borderRadius: 100,
      backgroundColor: "rgba(21, 60, 43, 0.38)",
    },
    scoreRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", paddingHorizontal: 16, paddingVertical: 12, gap: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
    restartBtn: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
    resultOverlay: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10, paddingHorizontal: 24 },
    resultTitle: { fontSize: 26, fontWeight: "800", color: theme.text, marginTop: 8 },
    primaryBtn: { marginTop: 14, borderRadius: 14, paddingHorizontal: 28, paddingVertical: 14, minWidth: 180, alignItems: "center" },
    primaryBtnText: { color: "#FFFFFF", fontSize: 15, fontWeight: "700" },
    tossContainer: { flex: 1, alignItems: "center", justifyContent: "center" },
    tossTitle: { fontSize: 28, fontWeight: "800", color: theme.text },
    tossSubtitle: { fontSize: 14, color: theme.secondaryText, marginTop: 8, marginBottom: 40 },
    coin: { width: 120, height: 120, borderRadius: 60, backgroundColor: theme.premiumBg, alignItems: "center", justifyContent: "center", borderWidth: 4, borderColor: theme.premium },
    coinText: { fontSize: 48 },
    tossStatus: { fontSize: 16, color: theme.text, marginTop: 30 },
  });
}