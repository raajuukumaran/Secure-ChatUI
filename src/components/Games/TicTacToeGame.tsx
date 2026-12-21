import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  Modal,
  Platform,
  Pressable,
  StatusBar,
  StyleSheet,
  TouchableOpacity,
  View,
  useColorScheme,
} from "react-native";
import { ScaledText as Text } from "../ScaledText";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Socket } from "socket.io-client";

import { useTheme } from "../../context/ThemeContext";
import type { User } from "../../types/chat";
import type { GameCompletionDraft } from "../../types/history";

type Props = {
  onBack: () => void;
  onUpgrade?: (feature?: string) => void;
  onGameComplete?: (result: GameCompletionDraft) => void;
  socket?: Socket;
  currentUser?: User;
  users?: User[];
  connected?: boolean;
  incomingInvite?: { from: string; fromName: string } | null;
  pendingInviteAction?: "accept" | "decline" | null;
  onInviteActionHandled?: () => void;
  onRespondToInvite?: (from: string, accept: boolean) => void;
  onClearInvite?: () => void;
  onRegisterBackHandler?: (handler: (() => void) | null) => void;
};

type Cell = "X" | "O" | null;
type Board = Cell[];
type Mode = "ai" | "local" | "online";
type Status = "playing" | "won-x" | "won-o" | "draw";
type GamePhase = "menu" | "toss" | "playing";

const WIN_LINES: number[][] = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

const STATS_KEY = "tic_tac_toe_stats_v1";
type Stats = { wins: number; losses: number; draws: number; streak: number };
const EMPTY_STATS: Stats = { wins: 0, losses: 0, draws: 0, streak: 0 };

const TURN_SECONDS = 30;
const AI_DELAY_MS = 420;
const HINT_DURATION_MS = 2500;

const themes = {
  light: {
    background: "#FFFFFF",
    surface: "#F8FAF8",
    surfaceAlt: "#F1F5F2",
    text: "#153C2B",
    secondaryText: "#748079",
    accent: "#168553",
    border: "#E5EBE7",
    x: "#2563EB",
    o: "#EA580C",
    win: "#16A34A",
    winBg: "#DCFCE7",
    overlay: "rgba(255,255,255,0.94)",
    premiumBg: "#FEF3C7",
    premium: "#F59E0B",
    dangerBg: "#FEE2E2",
    danger: "#B91C1C",
    gold: "#D4A017",
    timerOk: "#16A34A",
    timerWarn: "#EA580C",
    timerDanger: "#DC2626",
    timerTrack: "#E5EBE7",
    hint: "#8B5CF6",
    hintBg: "#EDE9FE",
  },
  dark: {
    background: "#101713",
    surface: "#151F19",
    surfaceAlt: "#1C2720",
    text: "#E8F2EB",
    secondaryText: "#A4B3A8",
    accent: "#63D995",
    border: "#29372E",
    x: "#60A5FA",
    o: "#FB923C",
    win: "#4ADE80",
    winBg: "#14321F",
    overlay: "rgba(16,23,19,0.94)",
    premiumBg: "#3B2E11",
    premium: "#FBBF24",
    dangerBg: "#3F1D1D",
    danger: "#FCA5A5",
    gold: "#F5C242",
    timerOk: "#4ADE80",
    timerWarn: "#FB923C",
    timerDanger: "#F87171",
    timerTrack: "#29372E",
    hint: "#A78BFA",
    hintBg: "#2E1F4A",
  },
};

type ThemeColors = typeof themes.light;

function winnerOf(b: Board): { winner: Cell; line: number[] | null } {
  for (const line of WIN_LINES) {
    const [a, c, d] = line;
    if (b[a] && b[a] === b[c] && b[a] === b[d]) {
      return { winner: b[a], line };
    }
  }
  return { winner: null, line: null };
}

function isFull(b: Board) {
  return b.every((c) => c !== null);
}

function minimax(
  board: Board,
  player: "X" | "O",
  aiIs: "X" | "O",
): { score: number; move: number } {
  const { winner } = winnerOf(board);
  if (winner === aiIs) return { score: 10, move: -1 };
  if (winner && winner !== aiIs) return { score: -10, move: -1 };
  if (isFull(board)) return { score: 0, move: -1 };

  const opponent = player === "X" ? "O" : "X";
  let bestScore = player === aiIs ? -Infinity : Infinity;
  let bestMove = -1;

  for (let i = 0; i < board.length; i++) {
    if (board[i] !== null) continue;
    board[i] = player;
    const { score } = minimax(board, opponent, aiIs);
    board[i] = null;
    if (
      (player === aiIs && score > bestScore) ||
      (player !== aiIs && score < bestScore)
    ) {
      bestScore = score;
      bestMove = i;
    }
  }
  return { score: bestScore, move: bestMove };
}

function pickAiMove(board: Board, aiIs: "X" | "O"): number {
  const tryFind = (mark: "X" | "O"): number => {
    for (let i = 0; i < board.length; i++) {
      if (board[i] !== null) continue;
      board[i] = mark;
      const { winner } = winnerOf(board);
      board[i] = null;
      if (winner === mark) return i;
    }
    return -1;
  };

  const winNow = tryFind(aiIs);
  if (winNow !== -1) return winNow;

  const blockNow = tryFind(aiIs === "X" ? "O" : "X");
  if (blockNow !== -1) return blockNow;

  if (board[4] === null) return 4;

  const copy = [...board];
  const { move } = minimax(copy, aiIs, aiIs);
  if (move !== -1) return move;

  return copy.findIndex((c) => c === null);
}

function pickAutoMove(
  board: Board,
  humanIs: "X" | "O",
  aiIs: "X" | "O",
): number {
  const tryFind = (mark: "X" | "O"): number => {
    for (let i = 0; i < board.length; i++) {
      if (board[i] !== null) continue;
      board[i] = mark;
      const { winner } = winnerOf(board);
      board[i] = null;
      if (winner === mark) return i;
    }
    return -1;
  };

  const winNow = tryFind(humanIs);
  if (winNow !== -1) return winNow;

  const blockNow = tryFind(aiIs);
  if (blockNow !== -1) return blockNow;

  if (board[4] === null) return 4;

  const corners = [0, 2, 6, 8];
  for (const c of corners) if (board[c] === null) return c;

  return board.findIndex((c) => c === null);
}

function pickHintMove(board: Board, humanIs: "X" | "O", aiIs: "X" | "O"): number {
  const tryFind = (mark: "X" | "O"): number => {
    for (let i = 0; i < board.length; i++) {
      if (board[i] !== null) continue;
      board[i] = mark;
      const { winner } = winnerOf(board);
      board[i] = null;
      if (winner === mark) return i;
    }
    return -1;
  };

  const winNow = tryFind(humanIs);
  if (winNow !== -1) return winNow;

  const blockNow = tryFind(aiIs);
  if (blockNow !== -1) return blockNow;

  const copy = [...board];
  const { move } = minimax(copy, humanIs, humanIs);
  if (move !== -1) return move;

  return copy.findIndex((c) => c === null);
}

/** Coin toss screen for Tic-Tac-Toe. Heads = you go first as X, Tails = AI/other player goes first as X. */
function CoinTossScreen({
  onResult,
  theme,
  styles,
  mode,
}: {
  onResult: (playerStarts: boolean) => void;
  theme: ThemeColors;
  styles: any;
  mode: Mode;
}) {
  const [flipping, setFlipping] = useState(false);
  const [result, setResult] = useState<"heads" | "tails" | null>(null);
  const flipAnim = useRef(new Animated.Value(0)).current;

  const flipCoin = () => {
    if (flipping) return;
    setFlipping(true);
    setResult(null);
    flipAnim.setValue(0);

    Animated.timing(flipAnim, {
      toValue: 10,
      duration: 1500,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== "web",
    }).start(() => {
      const isHeads = Math.random() > 0.5;
      setResult(isHeads ? "heads" : "tails");
      setFlipping(false);
      setTimeout(() => onResult(isHeads), 800);
    });
  };

  const rotateY = flipAnim.interpolate({
    inputRange: [0, 10],
    outputRange: ["0deg", "3600deg"],
  });

  const tossStatusText = flipping
    ? "Flipping..."
    : result
      ? result === "heads"
        ? "You go first (X)!"
        : mode === "ai"
          ? "AI goes first (X)!"
          : "Player 2 goes first (X)!"
      : "Tap the coin to flip";

  return (
    <View style={styles.tossContainer}>
      <Text style={styles.tossTitle}>Coin Toss</Text>
      <Text style={styles.tossSubtitle}>
        Heads = You start first as X
      </Text>
      <TouchableOpacity onPress={flipCoin} disabled={flipping} activeOpacity={0.8}>
        <Animated.View style={[styles.coin, { transform: [{ rotateY }] }]}>
          <Text style={styles.coinText}>
            {result ? (result === "heads" ? "♔" : "♚") : "?"}
          </Text>
        </Animated.View>
      </TouchableOpacity>
      <Text style={styles.tossStatus}>{tossStatusText}</Text>
    </View>
  );
}

export default function TicTacToeGame({
  onBack,
  onUpgrade,
  onGameComplete,
  socket,
  currentUser,
  users = [],
  connected = false,
  incomingInvite = null,
  pendingInviteAction = null,
  onInviteActionHandled,
  onRespondToInvite,
  onClearInvite,
  onRegisterBackHandler,
}: Props) {
  const systemColorScheme = useColorScheme();
  const { appTheme } = useTheme();
  const isDark =
    appTheme === "system"
      ? systemColorScheme === "dark"
      : appTheme === "dark";
  const theme: ThemeColors = isDark ? themes.dark : themes.light;
  const styles = useMemo(() => createStyles(theme), [theme]);

  const [phase, setPhase] = useState<GamePhase>("menu");
  const [playerStarts, setPlayerStarts] = useState(true);
  const [board, setBoard] = useState<Board>(Array(9).fill(null));
  const [turn, setTurn] = useState<"X" | "O">("X");
  const [status, setStatus] = useState<Status>("playing");
  const [mode, setMode] = useState<Mode>("ai");
  const [winLine, setWinLine] = useState<number[] | null>(null);
  const [aiThinking, setAiThinking] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [friendPickerOpen, setFriendPickerOpen] = useState(false);
  const [pendingInviteName, setPendingInviteName] = useState<string | null>(null);
  const [onlineGameId, setOnlineGameId] = useState<string | null>(null);
  const [onlineSymbol, setOnlineSymbol] = useState<"X" | "O">("X");
  const [opponentQuit, setOpponentQuit] = useState(false);
  const [stats, setStats] = useState<Stats>(EMPTY_STATS);
  const [hintIndex, setHintIndex] = useState<number | null>(null);
  const [turnExtensionUsed, setTurnExtensionUsed] = useState(false);
  const [isAutoMoving, setIsAutoMoving] = useState(false);

  const [secondsLeft, setSecondsLeft] = useState<number>(TURN_SECONDS);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const aiTurnRef = useRef<"X" | "O" | null>(null);
  const timeoutHandledRef = useRef(false);
  const completionRecordedRef = useRef(false);
  const hintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectRequestedRef = useRef(false);

  // In AI mode, human plays whichever side they were assigned by the toss.
  // If playerStarts is true, human is X. Otherwise human is O.
  const humanIs: "X" | "O" = playerStarts ? "X" : "O";
  const aiIs: "X" | "O" = playerStarts ? "O" : "X";

  useEffect(() => {
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(STATS_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as Stats;
          if (parsed && typeof parsed.wins === "number") setStats(parsed);
        }
      } catch {}
    })();
  }, []);

  const persistStats = useCallback(async (next: Stats) => {
    setStats(next);
    try {
      await AsyncStorage.setItem(STATS_KEY, JSON.stringify(next));
    } catch {}
  }, []);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const clearHint = useCallback(() => {
    if (hintTimerRef.current) {
      clearTimeout(hintTimerRef.current);
      hintTimerRef.current = null;
    }
    setHintIndex(null);
  }, []);

  useEffect(() => {
    if (!socket) return;
    const onRejected = () => setPendingInviteName(null);
    const onStarted = (payload: {
      gameId: string;
      xId: string;
      oId: string;
      board?: Board;
      turn?: "X" | "O";
    }) => {
      setMode("online");
      setOnlineGameId(payload.gameId);
      setOnlineSymbol(payload.xId === currentUser?.id ? "X" : "O");
      setPlayerStarts(payload.xId === currentUser?.id);
      setTurn(payload.turn ?? "X");
      setBoard(payload.board ?? Array(9).fill(null));
      setStatus("playing");
      setWinLine(null);
      setSecondsLeft(TURN_SECONDS);
      setTurnExtensionUsed(false);
      setIsAutoMoving(false);
      setOpponentQuit(false);
      reconnectRequestedRef.current = true;
      completionRecordedRef.current = false;
      setPendingInviteName(null);
      setFriendPickerOpen(false);
      onClearInvite?.();
      setPhase("playing");
    };
    const onMove = (payload: { index: number; symbol: "X" | "O" }) => {
      setBoard((prev) => {
        if (prev[payload.index] !== null) return prev;
        const next = [...prev];
        next[payload.index] = payload.symbol;
        return next;
      });
      setTurn(payload.symbol === "X" ? "O" : "X");
      setAiThinking(false);
    };
    const onEnded = (payload?: { reason?: string }) => {
      setOnlineGameId(null);
      if (payload?.reason === "opponent_quit") {
        setStatus("draw");
        setOpponentQuit(true);
      }
      setAiThinking(false);
    };

    socket.on("tictactoe:invite-rejected", onRejected);
    socket.on("tictactoe:started", onStarted);
    socket.on("tictactoe:move", onMove);
    socket.on("tictactoe:ended", onEnded);
    return () => {
      socket.off("tictactoe:invite-rejected", onRejected);
      socket.off("tictactoe:started", onStarted);
      socket.off("tictactoe:move", onMove);
      socket.off("tictactoe:ended", onEnded);
    };
  }, [socket, currentUser?.id, onClearInvite]);

  useEffect(() => {
    if (!connected || !socket?.connected) {
      reconnectRequestedRef.current = false;
      return;
    }
    if (phase !== "menu" || reconnectRequestedRef.current) return;

    reconnectRequestedRef.current = true;
    socket.emit(
      "tictactoe:reconnect",
      {},
      (result: {
        ok: boolean;
        gameId?: string;
        xId?: string;
        oId?: string;
        turn?: "X" | "O";
        board?: Board;
      }) => {
        if (!result.ok || !result.gameId || !result.xId || !result.oId) return;
        const playerIsX = result.xId === currentUser?.id;
        setMode("online");
        setOnlineGameId(result.gameId);
        setOnlineSymbol(playerIsX ? "X" : "O");
        setPlayerStarts(playerIsX);
        setTurn(result.turn ?? "X");
        setBoard(result.board ?? Array(9).fill(null));
        setStatus("playing");
        setWinLine(null);
        setOpponentQuit(false);
        setSecondsLeft(TURN_SECONDS);
        setTurnExtensionUsed(false);
        setIsAutoMoving(false);
        completionRecordedRef.current = false;
        setPhase("playing");
      },
    );
  }, [connected, currentUser?.id, phase, socket]);

  const startGameAfterToss = useCallback(
    (starts: boolean, nextMode: Mode = mode) => {
      setPlayerStarts(starts);
      // X always goes first in tic-tac-toe
      setTurn("X");
      setBoard(Array(9).fill(null));
      setStatus("playing");
      completionRecordedRef.current = false;
      setWinLine(null);
      setAiThinking(false);
      setSecondsLeft(TURN_SECONDS);
      setTurnExtensionUsed(false);
      setIsAutoMoving(false);
      setMenuOpen(false);
      clearHint();
      setPhase("playing");
      setMode(nextMode);
    },
    [mode, clearHint],
  );

  const handleTossResult = useCallback(
    (starts: boolean) => {
      startGameAfterToss(starts);
    },
    [startGameAfterToss],
  );

  const newGame = useCallback(
    (nextMode: Mode = mode) => {
      clearTimer();
      clearHint();
      aiTurnRef.current = null;
      timeoutHandledRef.current = false;
      completionRecordedRef.current = false;
      if (onlineGameId && socket?.connected) {
        socket.emit("tictactoe:end", { gameId: onlineGameId, reason: "quit" });
      }
      setOnlineGameId(null);
      setOpponentQuit(false);
      setTurnExtensionUsed(false);
      setIsAutoMoving(false);
      setBoard(Array(9).fill(null));
      setTurn("X");
      setStatus("playing");
      setWinLine(null);
      setAiThinking(false);
      setMode(nextMode);
      setMenuOpen(false);
      setSecondsLeft(TURN_SECONDS);
      setPhase(nextMode === "online" ? "menu" : "toss");
    },
    [mode, clearTimer, clearHint, onlineGameId, socket],
  );

  const finishGame = useCallback(
    (finalStatus: Status) => {
      clearTimer();
      clearHint();
      if (mode === "online" && onlineGameId && socket?.connected) {
        socket.emit(
          "tictactoe:end",
          { gameId: onlineGameId, reason: "completed" },
          () => setOnlineGameId(null),
        );
      }
      setStatus(finalStatus);
      if (!completionRecordedRef.current) {
        completionRecordedRef.current = true;
        const humanWon =
          (finalStatus === "won-x" && humanIs === "X") ||
          (finalStatus === "won-o" && humanIs === "O");
        onGameComplete?.({
          gameKey: "tictactoe",
          result:
            finalStatus === "draw"
              ? "draw"
              : mode === "ai"
                ? humanWon
                  ? "won"
                  : "lost"
                : "completed",
          details: { mode, outcome: finalStatus },
        });
      }
      if (mode !== "ai") return;
      if (finalStatus === "won-x") {
        // X won. If human is X, that's a win; otherwise a loss.
        if (humanIs === "X") {
          void persistStats({
            wins: stats.wins + 1,
            losses: stats.losses,
            draws: stats.draws,
            streak: stats.streak + 1,
          });
        } else {
          void persistStats({
            wins: stats.wins,
            losses: stats.losses + 1,
            draws: stats.draws,
            streak: 0,
          });
        }
      } else if (finalStatus === "won-o") {
        if (humanIs === "O") {
          void persistStats({
            wins: stats.wins + 1,
            losses: stats.losses,
            draws: stats.draws,
            streak: stats.streak + 1,
          });
        } else {
          void persistStats({
            wins: stats.wins,
            losses: stats.losses + 1,
            draws: stats.draws,
            streak: 0,
          });
        }
      } else if (finalStatus === "draw") {
        void persistStats({
          wins: stats.wins,
          losses: stats.losses,
          draws: stats.draws + 1,
          streak: 0,
        });
      }
    },
    [mode, stats, persistStats, clearTimer, clearHint, humanIs, onGameComplete, onlineGameId, socket],
  );

  useEffect(() => {
    if (phase !== "playing" || status !== "playing") return;
    const { winner, line } = winnerOf(board);
    if (winner) {
      setWinLine(line);
      finishGame(winner === "X" ? "won-x" : "won-o");
      return;
    }
    if (isFull(board)) {
      setWinLine(null);
      finishGame("draw");
    }
  }, [board, status, finishGame, phase]);

  useEffect(() => {
    if (phase !== "playing" || status !== "playing") return;
    timeoutHandledRef.current = false;
    const resetTimer = setTimeout(() => {
      setSecondsLeft(TURN_SECONDS);
      setTurnExtensionUsed(false);
      setIsAutoMoving(false);
    }, 0);
    return () => clearTimeout(resetTimer);
  }, [turn, status, phase]);

  const countsForThisDevice =
    mode !== "online" || turn === onlineSymbol;

  useEffect(() => {
    if (phase !== "playing" || status !== "playing" || !countsForThisDevice) {
      clearTimer();
      return;
    }
    clearTimer();
    timerRef.current = setInterval(() => {
      setSecondsLeft((s) => (s <= 1 ? 0 : s - 1));
    }, 1000);
    return () => clearTimer();
  }, [turn, status, phase, clearTimer, countsForThisDevice]);

  useEffect(() => {
    if (phase !== "playing" || status !== "playing") {
      timeoutHandledRef.current = false;
      return;
    }
    if (secondsLeft > 0) {
      timeoutHandledRef.current = false;
      return;
    }
    if (timeoutHandledRef.current) return;
    timeoutHandledRef.current = true;

    clearTimer();
    clearHint();

    if (!countsForThisDevice || (mode === "ai" && turn !== humanIs)) return;
    let autoMoveTimer: ReturnType<typeof setTimeout> | null = null;
    const loaderTimer = setTimeout(() => {
      setIsAutoMoving(true);
      autoMoveTimer = setTimeout(() => {
        if (winnerOf(board).winner) {
          setIsAutoMoving(false);
          return;
        }
        const moveSymbol = mode === "ai" ? humanIs : turn;
        const move = pickAutoMove(
          [...board],
          moveSymbol,
          moveSymbol === "X" ? "O" : "X",
        );
        if (move < 0 || board[move] !== null) {
          setIsAutoMoving(false);
          return;
        }
        const next = [...board];
        next[move] = moveSymbol;
        setBoard(next);
        const nextTurn = moveSymbol === "X" ? "O" : "X";
        setTurn(nextTurn);
        if (mode === "online" && onlineGameId && socket?.connected) {
          socket.emit("tictactoe:move", {
            gameId: onlineGameId,
            index: move,
            symbol: moveSymbol,
          });
        }
        setIsAutoMoving(false);
      }, 500);
    }, 0);
    return () => {
      clearTimeout(loaderTimer);
      if (autoMoveTimer) clearTimeout(autoMoveTimer);
    };
  }, [
    secondsLeft,
    status,
    mode,
    turn,
    humanIs,
    aiIs,
    clearTimer,
    clearHint,
    phase,
    countsForThisDevice,
    board,
    onlineGameId,
    socket,
  ]);

  useEffect(() => {
    if (phase !== "playing") return;
    if (mode !== "ai") return;
    if (status !== "playing") return;
    if (turn !== aiIs) return;
    if (aiTurnRef.current === aiIs) return;

    aiTurnRef.current = aiIs;
    setAiThinking(true);

    const t = setTimeout(() => {
      setBoard((prev) => {
        if (winnerOf(prev).winner) return prev;
        const move = pickAiMove([...prev], aiIs);
        if (move === -1 || prev[move] !== null) return prev;
        const next = [...prev];
        next[move] = aiIs;
        return next;
      });
      setTurn(humanIs);
      setAiThinking(false);
      aiTurnRef.current = null;
    }, AI_DELAY_MS);

    return () => {
      if (aiTurnRef.current === aiIs) {
        clearTimeout(t);
        aiTurnRef.current = null;
        setAiThinking(false);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, status, turn, aiIs, humanIs, phase]);

  const handleCellPress = useCallback(
    (index: number) => {
      if (phase !== "playing") return;
      if (status !== "playing") return;
      if (isAutoMoving) return;
      if (board[index] !== null) return;
      if (mode === "ai" && turn !== humanIs) return;
      if (mode === "online" && turn !== onlineSymbol) return;

      clearHint();

      const next = [...board];
      next[index] = turn;
      setBoard(next);
      setTurn(turn === "X" ? "O" : "X");
      setIsAutoMoving(false);
      if (mode === "online" && onlineGameId && socket) {
        socket.emit("tictactoe:move", {
          gameId: onlineGameId,
          index,
          symbol: turn,
        });
      }
    },
    [board, turn, status, mode, humanIs, clearHint, phase, onlineSymbol, onlineGameId, socket, isAutoMoving],
  );

  const requestHint = useCallback(() => {
    if (phase !== "playing") return;
    if (status !== "playing") return;
    if (mode === "ai" && turn !== humanIs) return;
    if (mode === "local") return;

    const move = pickHintMove([...board], humanIs, aiIs);
    if (move === -1) return;

    clearHint();
    setHintIndex(move);
    hintTimerRef.current = setTimeout(() => {
      hintTimerRef.current = null;
      setHintIndex(null);
    }, HINT_DURATION_MS);
  }, [board, status, mode, turn, humanIs, aiIs, clearHint, phase]);

  const addExtraTime = useCallback(() => {
    if (
      turnExtensionUsed ||
      !countsForThisDevice ||
      status !== "playing" ||
      secondsLeft <= 0 ||
      isAutoMoving
    ) return;
    setSecondsLeft((remaining) => remaining + 10);
    setTurnExtensionUsed(true);
  }, [countsForThisDevice, isAutoMoving, secondsLeft, status, turnExtensionUsed]);

  useEffect(() => {
    return () => {
      clearTimer();
      clearHint();
    };
  }, [clearTimer, clearHint]);

  const humanWins = mode === "ai" ? stats.wins : 0;
  const aiWins = mode === "ai" ? stats.losses : 0;
  const draws = mode === "ai" ? stats.draws : 0;

  const timerColor =
    secondsLeft > 15
      ? theme.timerOk
      : secondsLeft > 5
        ? theme.timerWarn
        : theme.timerDanger;
  const timerPct = Math.max(0, Math.min(1, secondsLeft / TURN_SECONDS));

  const canHint =
    phase === "playing" && status === "playing" && mode === "ai" && turn === humanIs;

  const sendFriendInvite = (friend: User) => {
    if (!socket) return;
    setPendingInviteName(friend.name);
    socket.emit(
      "tictactoe:invite",
      { to: friend.id },
      (result: { ok: boolean; error?: string }) => {
        if (!result.ok) {
          setPendingInviteName(null);
          Alert.alert("Could not send invite", result.error ?? "Please try again.");
        }
      },
    );
  };

  const respondToInvite = useCallback((accept: boolean) => {
    if (!incomingInvite || !socket) return;
    if (onRespondToInvite) {
      onRespondToInvite(incomingInvite.from, accept);
    } else {
      socket.emit("tictactoe:respond", { from: incomingInvite.from, accept });
    }
    if (!accept) onClearInvite?.();
  }, [incomingInvite, onClearInvite, onRespondToInvite, socket]);

  useEffect(() => {
    if (!incomingInvite || !pendingInviteAction) return;
    respondToInvite(pendingInviteAction === "accept");
    onInviteActionHandled?.();
  }, [incomingInvite, onInviteActionHandled, pendingInviteAction, respondToInvite]);

  const openOnlineFriends = () => {
    setMenuOpen(false);
    setMode("online");
    setFriendPickerOpen(true);
  };

  const chooseMode = (nextMode: Mode) => {
    setMode(nextMode);
    setBoard(Array(9).fill(null));
    setTurn("X");
    setStatus("playing");
    setWinLine(null);
    setSecondsLeft(TURN_SECONDS);
    completionRecordedRef.current = false;
    clearHint();
    clearTimer();
    if (nextMode === "online") {
      setFriendPickerOpen(true);
    } else {
      setPhase("toss");
    }
  };

  const requestBack = useCallback(() => {
    if (phase !== "playing") {
      onBack();
      return;
    }
    if (mode === "online" && onlineGameId) {
      Alert.alert(
        "Tic-Tac-Toe match in progress",
        "You can leave and resume this match later, or quit and notify your friend.",
        [
          { text: "Stay", style: "cancel" },
          { text: "Leave and resume", onPress: onBack },
          {
            text: "Quit match",
            style: "destructive",
            onPress: () => {
              if (!socket?.connected) {
                Alert.alert(
                  "Can't quit yet",
                  "Reconnect to the server before quitting this match.",
                );
                return;
              }
              socket.emit(
                "tictactoe:end",
                { gameId: onlineGameId, reason: "quit" },
                (result: { ok: boolean; error?: string }) => {
                  if (!result.ok) {
                    Alert.alert(
                      "Could not quit match",
                      result.error ?? "Please try again.",
                    );
                    return;
                  }
                  setOnlineGameId(null);
                  onBack();
                },
              );
            },
          },
        ],
      );
      return;
    }
    Alert.alert("Leave Tic-Tac-Toe?", "Do you want to leave this game?", [
      { text: "Stay", style: "cancel" },
      { text: "Quit", style: "destructive", onPress: onBack },
    ]);
  }, [mode, onBack, onlineGameId, phase, socket]);

  useEffect(() => {
    onRegisterBackHandler?.(requestBack);
    return () => onRegisterBackHandler?.(null);
  }, [onRegisterBackHandler, requestBack]);

  if (phase === "menu") {
    return (
      <SafeAreaView style={styles.safe} edges={["top", "left", "right", "bottom"]}>
        <StatusBar barStyle={isDark ? "light-content" : "dark-content"} />
        <View style={styles.header}>
          <TouchableOpacity onPress={requestBack} style={styles.backButton}>
            <Ionicons name="arrow-back" size={24} color={theme.text} />
          </TouchableOpacity>
          <View style={styles.headerCenter}>
            <Text style={styles.headerTitle}>Tic-Tac-Toe</Text>
          </View>
          <View style={{ width: 44 }} />
        </View>
        <View style={styles.modeMenu}>
          <Text style={styles.modeMenuTitle}>Choose a match</Text>
          <TouchableOpacity style={styles.modeCard} onPress={() => chooseMode("ai")} activeOpacity={0.8}>
            <Ionicons name="hardware-chip-outline" size={30} color={theme.accent} />
            <View style={styles.modeCardText}>
              <Text style={styles.modeCardTitle}>Play with AI</Text>
              <Text style={styles.modeCardSubtitle}>Challenge the computer</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={theme.secondaryText} />
          </TouchableOpacity>
          <TouchableOpacity style={styles.modeCard} onPress={() => chooseMode("online")} activeOpacity={0.8}>
            <Ionicons name="globe-outline" size={30} color={theme.accent} />
            <View style={styles.modeCardText}>
              <Text style={styles.modeCardTitle}>Play with Friends</Text>
              <Text style={styles.modeCardSubtitle}>Invite an online friend</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={theme.secondaryText} />
          </TouchableOpacity>
          <TouchableOpacity style={styles.modeCard} onPress={() => chooseMode("local")} activeOpacity={0.8}>
            <Ionicons name="people-outline" size={30} color={theme.accent} />
            <View style={styles.modeCardText}>
              <Text style={styles.modeCardTitle}>Friends Offline</Text>
              <Text style={styles.modeCardSubtitle}>Two players on this device</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={theme.secondaryText} />
          </TouchableOpacity>
        </View>

        {incomingInvite && (
          <Modal visible transparent animationType="fade">
            <View style={[styles.resultOverlay, { backgroundColor: theme.overlay }]}>
              <Ionicons name="game-controller-outline" size={54} color={theme.accent} />
              <Text style={styles.resultTitle}>{incomingInvite.fromName} invited you</Text>
              <TouchableOpacity
                onPress={() => respondToInvite(true)}
                style={[styles.primaryBtn, { backgroundColor: theme.accent }]}
              >
                <Text style={styles.primaryBtnText}>Accept</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => respondToInvite(false)}>
                <Text style={{ color: theme.danger, marginTop: 12 }}>Decline</Text>
              </TouchableOpacity>
            </View>
          </Modal>
        )}

        <Modal
          visible={friendPickerOpen}
          transparent
          animationType="slide"
          onRequestClose={() => setFriendPickerOpen(false)}
        >
          <View style={[styles.friendSheet, { backgroundColor: theme.overlay }]}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>Choose an online friend</Text>
            {users.filter((friend) => friend.id !== currentUser?.id).map((friend) => (
              <TouchableOpacity
                key={friend.id}
                style={styles.friendRow}
                disabled={pendingInviteName !== null}
                onPress={() => sendFriendInvite(friend)}
              >
                <View style={styles.friendAvatar}>
                  <Text style={styles.friendAvatarText}>{friend.name.charAt(0).toUpperCase()}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.sheetRowTitle}>{friend.name}</Text>
                  <Text style={styles.sheetRowSubtitle}>
                    {friend.online ? "Online" : "Invite by notification"}
                  </Text>
                </View>
                <Ionicons name="send-outline" size={20} color={theme.accent} />
              </TouchableOpacity>
            ))}
            {users.filter((friend) => friend.id !== currentUser?.id).length === 0 && (
              <Text style={styles.sheetRowSubtitle}>No friends are available.</Text>
            )}
            {pendingInviteName && (
              <Text style={styles.sheetRowSubtitle}>Waiting for {pendingInviteName} to accept...</Text>
            )}
            <TouchableOpacity
              style={[styles.primaryBtn, { backgroundColor: theme.surfaceAlt }]}
              onPress={() => {
                setFriendPickerOpen(false);
                setPendingInviteName(null);
              }}
            >
              <Text style={[styles.primaryBtnText, { color: theme.text }]}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </Modal>
      </SafeAreaView>
    );
  }

  // ----- Toss phase -----
  if (phase === "toss") {
    return (
      <SafeAreaView style={styles.safe} edges={["top", "left", "right", "bottom"]}>
        <StatusBar barStyle={isDark ? "light-content" : "dark-content"} />
        <View style={styles.header}>
          <TouchableOpacity onPress={requestBack} style={styles.backButton}>
            <Ionicons name="arrow-back" size={24} color={theme.text} />
          </TouchableOpacity>
          <View style={styles.headerCenter}>
            <Text style={styles.headerTitle}>Tic-Tac-Toe</Text>
            <View style={styles.headerModePill}>
              <Ionicons
                name={
                  mode === "ai"
                    ? "hardware-chip-outline"
                    : mode === "online"
                      ? "globe-outline"
                      : "people-outline"
                }
                size={11}
                color={theme.accent}
              />
              <Text style={styles.headerModeText}>
                {mode === "ai"
                  ? "Play with AI"
                  : mode === "online"
                    ? "Play with Friends"
                    : "Friends Offline"}
              </Text>
            </View>
          </View>
          <View style={{ width: 44 }} />
        </View>
        <CoinTossScreen
          onResult={handleTossResult}
          theme={theme}
          styles={styles}
          mode={mode}
        />
      </SafeAreaView>
    );
  }

  // ----- Playing phase -----
  return (
    <SafeAreaView
      style={styles.safe}
      edges={["top", "left", "right", "bottom"]}
    >
      <StatusBar barStyle={isDark ? "light-content" : "dark-content"} />

      <View style={styles.header}>
        <TouchableOpacity onPress={requestBack} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={theme.text} />
        </TouchableOpacity>
        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle}>Tic-Tac-Toe</Text>
          <View style={styles.headerModePill}>
            <Ionicons
              name={
                mode === "ai"
                  ? "hardware-chip-outline"
                  : mode === "online"
                    ? "globe-outline"
                    : "people-outline"
              }
              size={11}
              color={theme.accent}
            />
            <Text style={styles.headerModeText}>
              {mode === "ai"
                ? "Play with AI"
                : mode === "online"
                  ? "Play with Friends"
                  : "Friends Offline"}
            </Text>
          </View>
        </View>
        <TouchableOpacity
          onPress={() => setMenuOpen(true)}
          style={styles.menuButton}
          accessibilityLabel="Open game menu"
        >
          <Ionicons name="ellipsis-vertical" size={22} color={theme.text} />
        </TouchableOpacity>
      </View>

      <View style={styles.modeRow}>
        <TouchableOpacity
          onPress={() => newGame("ai")}
          activeOpacity={0.7}
          style={[
            styles.modeChip,
            mode === "ai" && {
              backgroundColor: theme.accent,
              borderColor: theme.accent,
            },
          ]}
        >
          <Ionicons
            name="hardware-chip-outline"
            size={14}
            color={mode === "ai" ? "#FFFFFF" : theme.text}
          />
          <Text
            style={[
              styles.modeChipText,
              { color: mode === "ai" ? "#FFFFFF" : theme.text },
            ]}
          >
            Play with AI
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => newGame("local")}
          activeOpacity={0.7}
          style={[
            styles.modeChip,
            mode === "local" && {
              backgroundColor: theme.accent,
              borderColor: theme.accent,
            },
          ]}
        >
          <Ionicons
            name="people-outline"
            size={14}
            color={mode === "local" ? "#FFFFFF" : theme.text}
          />
          <Text
            style={[
              styles.modeChipText,
              { color: mode === "local" ? "#FFFFFF" : theme.text },
            ]}
          >
            Friends Offline
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={openOnlineFriends}
          activeOpacity={0.7}
          style={[
            styles.modeChip,
            mode === "online" && {
              backgroundColor: theme.accent,
              borderColor: theme.accent,
            },
          ]}
        >
          <Ionicons
            name="globe-outline"
            size={14}
            color={mode === "online" ? "#FFFFFF" : theme.text}
          />
          <Text
            style={[
              styles.modeChipText,
              { color: mode === "online" ? "#FFFFFF" : theme.text },
            ]}
          >
            Friends
          </Text>
        </TouchableOpacity>
      </View>

      {incomingInvite && (
        <Modal visible transparent animationType="fade">
          <View style={[styles.resultOverlay, { backgroundColor: theme.overlay }]}>
            <Ionicons name="game-controller-outline" size={54} color={theme.accent} />
            <Text style={styles.resultTitle}>{incomingInvite.fromName} invited you</Text>
            <TouchableOpacity
              onPress={() => respondToInvite(true)}
              style={[styles.primaryBtn, { backgroundColor: theme.accent }]}
            >
              <Text style={styles.primaryBtnText}>Accept</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => respondToInvite(false)}>
              <Text style={{ color: theme.danger, marginTop: 12 }}>Decline</Text>
            </TouchableOpacity>
          </View>
        </Modal>
      )}

      <Modal
        visible={friendPickerOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setFriendPickerOpen(false)}
      >
        <View style={[styles.friendSheet, { backgroundColor: theme.overlay }]}>
          <View style={styles.sheetHandle} />
          <Text style={styles.sheetTitle}>Choose an online friend</Text>
          {users.filter((friend) => friend.id !== currentUser?.id).map((friend) => (
            <TouchableOpacity
              key={friend.id}
              style={styles.friendRow}
              disabled={pendingInviteName !== null}
              onPress={() => sendFriendInvite(friend)}
            >
              <View style={styles.friendAvatar}>
                <Text style={styles.friendAvatarText}>{friend.name.charAt(0).toUpperCase()}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.sheetRowTitle}>{friend.name}</Text>
                <Text style={styles.sheetRowSubtitle}>
                  {friend.online ? "Online" : "Invite by notification"}
                </Text>
              </View>
              <Ionicons name="send-outline" size={20} color={theme.accent} />
            </TouchableOpacity>
          ))}
          {users.filter((friend) => friend.id !== currentUser?.id).length === 0 && (
            <Text style={styles.sheetRowSubtitle}>No friends are available.</Text>
          )}
          {pendingInviteName && (
            <Text style={styles.sheetRowSubtitle}>Waiting for {pendingInviteName} to accept...</Text>
          )}
          <TouchableOpacity
            style={[styles.primaryBtn, { backgroundColor: theme.surfaceAlt }]}
            onPress={() => {
              setFriendPickerOpen(false);
              setPendingInviteName(null);
            }}
          >
            <Text style={[styles.primaryBtnText, { color: theme.text }]}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </Modal>

      <View style={styles.statusRow}>
        <View style={styles.statusBanner}>
          {status === "playing" ? (
            <>
              {(isAutoMoving || aiThinking) && (
                <ActivityIndicator size="small" color={theme.accent} />
              )}
              <View
                style={[
                  styles.turnDot,
                  { backgroundColor: turn === "X" ? theme.x : theme.o },
                ]}
              />
              <Text style={styles.statusText}>
                {isAutoMoving
                  ? "Time is up — making a move"
                  : mode === "ai"
                    ? turn === humanIs
                      ? "Your turn"
                      : aiThinking
                        ? "AI thinking…"
                        : "AI turn"
                    : mode === "online"
                      ? turn === onlineSymbol
                        ? "Your turn"
                        : "Friend's turn"
                      : `Player ${turn}'s turn`}
              </Text>
              {countsForThisDevice && (
                <>
                  <View
                    style={[
                      styles.timerPill,
                      { backgroundColor: timerColor + "22" },
                    ]}
                  >
                    <Ionicons name="time-outline" size={12} color={timerColor} />
                    <Text style={[styles.timerText, { color: timerColor }]}>
                      {secondsLeft}s
                    </Text>
                  </View>
                  {!turnExtensionUsed && !isAutoMoving && (
                    <TouchableOpacity
                      onPress={addExtraTime}
                      style={styles.extraTimeButton}
                      accessibilityRole="button"
                      accessibilityLabel="Add 10 seconds to this turn"
                    >
                      <Text style={styles.extraTimeText}>+10s</Text>
                    </TouchableOpacity>
                  )}
                </>
              )}
            </>
          ) : status === "draw" ? (
            <Text style={styles.statusText}>
              {opponentQuit ? "Your friend quit the match" : "It's a draw!"}
            </Text>
          ) : (
            <Text
              style={[
                styles.statusText,
                { color: theme.win, fontWeight: "800" },
              ]}
            >
              {mode === "ai"
                ? status === "won-x"
                  ? humanIs === "X"
                    ? "You win!"
                    : "AI wins"
                  : humanIs === "O"
                    ? "You win!"
                    : "AI wins"
                : status === "won-x"
                  ? "Player X wins!"
                  : "Player O wins!"}
            </Text>
          )}
        </View>

        {status === "playing" && countsForThisDevice && (
          <View
            style={[styles.timerTrack, { backgroundColor: theme.timerTrack }]}
          >
            <View
              style={{
                height: "100%",
                width: `${timerPct * 100}%`,
                backgroundColor: timerColor,
                borderRadius: 4,
              }}
            />
          </View>
        )}
      </View>

      <View style={styles.boardWrap}>
        <View style={styles.board}>
          {board.map((cell, idx) => {
            const isWinning = winLine?.includes(idx) ?? false;
            const isHinted = hintIndex === idx;
            return (
              <TouchableOpacity
                key={idx}
                activeOpacity={0.75}
                onPress={() => handleCellPress(idx)}
                disabled={status !== "playing" || cell !== null}
                style={[
                  styles.cell,
                  isWinning && {
                    backgroundColor: theme.winBg,
                    borderColor: theme.win,
                  },
                  isHinted && {
                    borderColor: theme.hint,
                    backgroundColor: theme.hintBg,
                    borderWidth: 2,
                  },
                ]}
              >
                {cell && (
                  <Text
                    style={[
                      styles.cellMark,
                      { color: cell === "X" ? theme.x : theme.o },
                    ]}
                  >
                    {cell}
                  </Text>
                )}
                {isHinted && !cell && (
                  <Ionicons
                    name="sparkles"
                    size={28}
                    color={theme.hint}
                    style={{ position: "absolute" }}
                  />
                )}
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      <View style={styles.scoreRow}>
        <View style={styles.scoreCell}>
          <Text style={styles.scoreLabel}>YOU</Text>
          <Text style={[styles.scoreValue, { color: theme.x }]}>
            {humanWins}
          </Text>
        </View>
        <View style={styles.scoreCell}>
          <Text style={styles.scoreLabel}>DRAWS</Text>
          <Text style={styles.scoreValue}>{draws}</Text>
        </View>
        <View style={styles.scoreCell}>
          <Text style={styles.scoreLabel}>{mode === "ai" ? "AI" : "P2"}</Text>
          <Text style={[styles.scoreValue, { color: theme.o }]}>{aiWins}</Text>
        </View>

        <TouchableOpacity
          onPress={requestHint}
          disabled={!canHint}
          style={[
            styles.restartBtn,
            {
              backgroundColor: canHint ? theme.hint : theme.surfaceAlt,
              opacity: canHint ? 1 : 0.5,
            },
          ]}
          activeOpacity={0.85}
          accessibilityLabel="Show hint"
        >
          <Ionicons
            name="bulb-outline"
            size={20}
            color={canHint ? "#FFFFFF" : theme.secondaryText}
          />
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => newGame(mode)}
          style={[styles.restartBtn, { backgroundColor: theme.accent }]}
          activeOpacity={0.85}
        >
          <Ionicons name="refresh" size={18} color="#FFFFFF" />
        </TouchableOpacity>
      </View>

      {status !== "playing" && (
        <Modal visible transparent animationType="fade">
          <View
            style={[styles.resultOverlay, { backgroundColor: theme.overlay }]}
          >
            <Ionicons
              name={
                status === "draw"
                  ? "remove-circle-outline"
                  : (status === "won-x" && humanIs === "X") ||
                      (status === "won-o" && humanIs === "O")
                    ? "trophy"
                    : "sad-outline"
              }
              size={54}
              color={
                status === "draw"
                  ? theme.secondaryText
                  : (status === "won-x" && humanIs === "X") ||
                      (status === "won-o" && humanIs === "O")
                    ? theme.gold
                    : theme.o
              }
            />
            <Text style={styles.resultTitle}>
              {status === "draw"
                ? opponentQuit ? "Your friend quit the match" : "Draw"
                : mode === "ai"
                  ? (status === "won-x" && humanIs === "X") ||
                    (status === "won-o" && humanIs === "O")
                    ? "You win!"
                    : "AI wins"
                  : status === "won-x"
                    ? "Player X wins!"
                    : "Player O wins!"}
            </Text>
            {mode === "ai" && (
              <Text style={styles.resultSubtitle}>
                Streak: {stats.streak}
              </Text>
            )}
            <TouchableOpacity
              onPress={() => newGame(mode)}
              style={[styles.primaryBtn, { backgroundColor: theme.accent }]}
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
        </Modal>
      )}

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
          <Pressable style={styles.sheetCard} onPress={() => {}}>
            <SafeAreaView edges={["bottom"]}>
              <View style={styles.sheetHandle} />
              <Text style={styles.sheetTitle}>Game Menu</Text>

              <TouchableOpacity
                onPress={() => newGame(mode)}
                style={styles.sheetRow}
                activeOpacity={0.7}
              >
                <View
                  style={[
                    styles.sheetIconWrap,
                    { backgroundColor: theme.surfaceAlt },
                  ]}
                >
                  <Ionicons name="refresh" size={18} color={theme.accent} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.sheetRowTitle}>Restart</Text>
                  <Text style={styles.sheetRowSubtitle}>
                    New game, new toss
                  </Text>
                </View>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => newGame("ai")}
                style={styles.sheetRow}
                activeOpacity={0.7}
              >
                <View
                  style={[
                    styles.sheetIconWrap,
                    { backgroundColor: theme.surfaceAlt },
                  ]}
                >
                  <Ionicons
                    name="hardware-chip-outline"
                    size={18}
                    color={theme.accent}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.sheetRowTitle}>Play vs AI</Text>
                  <Text style={styles.sheetRowSubtitle}>
                    Classic single-player
                  </Text>
                </View>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => newGame("local")}
                style={styles.sheetRow}
                activeOpacity={0.7}
              >
                <View
                  style={[
                    styles.sheetIconWrap,
                    { backgroundColor: theme.surfaceAlt },
                  ]}
                >
                  <Ionicons
                    name="people-outline"
                    size={18}
                    color={theme.accent}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.sheetRowTitle}>2 Players</Text>
                  <Text style={styles.sheetRowSubtitle}>
                    Pass the phone and take turns
                  </Text>
                </View>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={openOnlineFriends}
                style={styles.sheetRow}
                activeOpacity={0.7}
              >
                <View
                  style={[
                    styles.sheetIconWrap,
                    { backgroundColor: theme.premiumBg },
                  ]}
                >
                  <Ionicons
                    name="globe-outline"
                    size={18}
                    color={theme.accent}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.sheetRowTitle}>
                    Play with Friends
                  </Text>
                  <Text style={styles.sheetRowSubtitle}>
                    Invite an online friend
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
                <View
                  style={[
                    styles.sheetIconWrap,
                    { backgroundColor: theme.dangerBg },
                  ]}
                >
                  <Ionicons
                    name="log-out-outline"
                    size={18}
                    color={theme.danger}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text
                    style={[styles.sheetRowTitle, { color: theme.danger }]}
                  >
                    Exit game
                  </Text>
                  <Text style={styles.sheetRowSubtitle}>
                    Return to games list
                  </Text>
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
    backButton: {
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
    headerTitle: { fontSize: 17, fontWeight: "700", color: theme.text },
    headerModePill: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 8,
      backgroundColor: theme.surfaceAlt,
    },
    headerModeText: {
      fontSize: 10,
      fontWeight: "700",
      color: theme.accent,
      letterSpacing: 0.4,
    },
    menuButton: {
      width: 44,
      height: 44,
      alignItems: "center",
      justifyContent: "center",
    },

    modeRow: {
      flexDirection: "row",
      paddingHorizontal: 12,
      paddingTop: 10,
      paddingBottom: 4,
      gap: 8,
    },
    modeChip: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      paddingVertical: 10,
      borderRadius: 12,
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.border,
      position: "relative",
    },
    modeChipLocked: {
      backgroundColor: theme.premiumBg,
      borderColor: theme.premium,
    },
    modeChipText: { fontSize: 12, fontWeight: "700" },
    proBadgeMini: {
      position: "absolute",
      top: -6,
      right: -4,
      backgroundColor: theme.premium,
      paddingHorizontal: 5,
      paddingVertical: 1,
      borderRadius: 4,
    },
    proBadgeMiniText: {
      color: "#FFFFFF",
      fontSize: 8,
      fontWeight: "800",
      letterSpacing: 0.4,
    },

    statusRow: {
      paddingHorizontal: 20,
      paddingTop: 10,
      alignItems: "center",
    },
    statusBanner: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 14,
      paddingVertical: 8,
      backgroundColor: theme.surface,
      borderRadius: 20,
    },
    turnDot: { width: 10, height: 10, borderRadius: 5 },
    statusText: { flexShrink: 1, fontSize: 13, fontWeight: "700", color: theme.text },

    timerPill: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 10,
      marginLeft: 4,
    },
    timerText: { fontSize: 11, fontWeight: "800" },
    extraTimeButton: {
      minHeight: 28,
      justifyContent: "center",
      paddingHorizontal: 8,
      borderRadius: 9,
      backgroundColor: theme.surfaceAlt,
    },
    extraTimeText: { fontSize: 11, fontWeight: "800", color: theme.accent },
    timerTrack: {
      width: "100%",
      height: 4,
      borderRadius: 2,
      marginTop: 10,
      overflow: "hidden",
    },

    boardWrap: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 16,
      paddingVertical: 16,
    },
    board: {
      width: "100%",
      maxWidth: 420,
      aspectRatio: 1,
      flexDirection: "row",
      flexWrap: "wrap",
      backgroundColor: theme.surface,
      borderRadius: 20,
      padding: 8,
      gap: 6,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
    },
    cell: {
      width: "31.8%",
      height: "31.8%",
      borderRadius: 14,
      backgroundColor: theme.background,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
    },
    cellMark: {
      fontSize: 58,
      fontWeight: "900",
      lineHeight: 62,
      textAlign: "center",
    },

    scoreRow: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 16,
      paddingVertical: 12,
      gap: 8,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.border,
    },
    scoreCell: {
      flex: 1,
      alignItems: "center",
      paddingVertical: 8,
      backgroundColor: theme.surface,
      borderRadius: 12,
    },
    scoreLabel: {
      fontSize: 9,
      fontWeight: "800",
      letterSpacing: 1,
      color: theme.secondaryText,
    },
    scoreValue: { fontSize: 18, fontWeight: "800", color: theme.text },
    restartBtn: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: "center",
      justifyContent: "center",
    },

    resultOverlay: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      gap: 10,
      paddingHorizontal: 24,
    },
    resultTitle: {
      fontSize: 26,
      fontWeight: "800",
      color: theme.text,
      marginTop: 8,
    },
    resultSubtitle: {
      fontSize: 13,
      color: theme.secondaryText,
      marginBottom: 6,
    },
    primaryBtn: {
      marginTop: 14,
      borderRadius: 14,
      paddingHorizontal: 28,
      paddingVertical: 14,
      minWidth: 180,
      alignItems: "center",
    },
    primaryBtnText: { color: "#FFFFFF", fontSize: 15, fontWeight: "700" },
    backLink: { marginTop: 12, paddingVertical: 8 },
    backLinkText: { fontSize: 13, fontWeight: "700" },

    modeMenu: {
      flex: 1,
      justifyContent: "center",
      gap: 12,
      paddingHorizontal: 20,
    },
    modeMenuTitle: {
      fontSize: 24,
      fontWeight: "800",
      color: theme.text,
      textAlign: "center",
      marginBottom: 12,
    },
    modeCard: {
      flexDirection: "row",
      alignItems: "center",
      gap: 14,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      padding: 16,
    },
    modeCardText: { flex: 1 },
    modeCardTitle: { fontSize: 16, fontWeight: "800", color: theme.text },
    modeCardSubtitle: { fontSize: 12, color: theme.secondaryText, marginTop: 3 },

    friendSheet: {
      marginTop: "auto",
      maxHeight: "70%",
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      borderWidth: 1,
      borderColor: theme.border,
      paddingHorizontal: 20,
      paddingTop: 10,
      paddingBottom: 24,
    },
    friendRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      borderRadius: 14,
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 12,
      marginBottom: 8,
    },
    friendAvatar: {
      width: 42,
      height: 42,
      borderRadius: 21,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.accent,
    },
    friendAvatarText: { color: "#FFFFFF", fontSize: 18, fontWeight: "800" },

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

    // Coin toss styles
    tossContainer: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 24,
    },
    tossTitle: {
      fontSize: 28,
      fontWeight: "800",
      color: theme.text,
    },
    tossSubtitle: {
      fontSize: 14,
      color: theme.secondaryText,
      marginTop: 8,
      marginBottom: 40,
      textAlign: "center",
    },
    coin: {
      width: 120,
      height: 120,
      borderRadius: 60,
      backgroundColor: theme.premiumBg,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 4,
      borderColor: theme.premium,
    },
    coinText: { fontSize: 48 },
    tossStatus: {
      fontSize: 16,
      color: theme.text,
      marginTop: 30,
      textAlign: "center",
    },
  });
}