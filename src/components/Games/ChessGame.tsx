import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator, Alert, Animated, Easing, Modal, Pressable, StatusBar, StyleSheet,
  Text, TouchableOpacity, View, useColorScheme, useWindowDimensions,
  Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { Chessboard, type ChessboardRef, type Move } from "@og-nav/expo-chessboard";
import { Chess } from "chess.ts";
import { Game as ChessEngine } from "js-chess-engine";
import type { Socket } from "socket.io-client";

import { useTheme } from "../../context/ThemeContext";
import type { GameCompletionDraft } from "../../types/history";
import type { User } from "../../types/chat";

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
type Difficulty = 1 | 2 | 3 | 4 | 5;
type GamePhase = "menu" | "toss" | "playing";
type GameMode = "friends-online" | "ai" | "friends-offline";

const AI_DELAY_MS = 400;
const HINT_DURATION_MS = 4000;
const TURN_TIMEOUT_SECONDS = 30;
const EXTRA_TIME_SECONDS = 10;
const INITIAL_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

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

function CoinTossScreen({
  onResult,
  theme,
  styles,
}: {
  onResult: (playerIsWhite: boolean) => void;
  theme: ThemeColors;
  styles: any;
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
      duration: 1200,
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

  return (
    <View style={styles.tossContainer}>
      <Text style={styles.tossTitle}>Coin Toss</Text>
      <Text style={styles.tossSubtitle}>Heads = Play White first</Text>
      <TouchableOpacity onPress={flipCoin} disabled={flipping} activeOpacity={0.8}>
        <Animated.View style={[styles.coin, { transform: [{ rotateY }] }]}>
          <Text style={styles.coinText}>
            {result ? (result === "heads" ? "♔" : "♚") : "?"}
          </Text>
        </Animated.View>
      </TouchableOpacity>
      <Text style={styles.tossStatus}>
        {flipping
          ? "Flipping..."
          : result
            ? (result === "heads" ? "You are White!" : "You are Black!")
            : "Tap the coin to toss"}
      </Text>
    </View>
  );
}

export default function ChessGame({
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

  const [phase, setPhase] = useState<GamePhase>("menu");
  const [mode, setMode] = useState<GameMode>("friends-online");
  const [playerIsWhite, setPlayerIsWhite] = useState(true);
  const [onlineGameId, setOnlineGameId] = useState<string | null>(null);
  const [friendPickerOpen, setFriendPickerOpen] = useState(false);
  const [pendingInviteName, setPendingInviteName] = useState<string | null>(null);
  const [fen, setFen] = useState(chess.fen());
  const [thinking, setThinking] = useState(false);
  const [status, setStatus] = useState<"playing" | "won" | "lost" | "draw">("playing");
  const [turnSeconds, setTurnSeconds] = useState(TURN_TIMEOUT_SECONDS);
  const [hasExtendedTurn, setHasExtendedTurn] = useState(false);
  const [isAutoMoving, setIsAutoMoving] = useState(false);
  const [opponentQuit, setOpponentQuit] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [hintSquares, setHintSquares] = useState<{ from: string; to: string } | null>(null);
  const [nativeSelectedSquare, setNativeSelectedSquare] = useState<string | null>(null);
  const hintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressLocalMoveRef = useRef(false);
  const completionRecordedRef = useRef(false);
  const autoMoveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const timedMoveAttemptedRef = useRef(false);
  const playerColor = playerIsWhite ? "w" : "b";
  const isPlayerTurn =
    mode === "friends-offline" || chess.turn() === playerColor;

  const resetTurnClock = useCallback(() => {
    if (autoMoveTimerRef.current) {
      clearTimeout(autoMoveTimerRef.current);
      autoMoveTimerRef.current = null;
    }
    timedMoveAttemptedRef.current = false;
    setTurnSeconds(TURN_TIMEOUT_SECONDS);
    setHasExtendedTurn(false);
    setIsAutoMoving(false);
  }, []);

  const clearHint = useCallback(() => {
    if (hintTimerRef.current) { clearTimeout(hintTimerRef.current); hintTimerRef.current = null; }
    setHint(null); setHintSquares(null);
  }, []);

  useEffect(() => {
    if (!socket) return;
    const onInviteRejected = () => {
      setPendingInviteName(null);
    };
    const onStarted = (payload: {
      gameId: string;
      whiteId: string;
      blackId: string;
      fen?: string;
    }) => {
      chess.load(payload.fen ?? INITIAL_FEN);
      setMode("friends-online");
      setOnlineGameId(payload.gameId);
      setPlayerIsWhite(payload.whiteId === currentUser?.id);
      setFen(chess.fen());
      setStatus("playing");
      setThinking(payload.whiteId !== currentUser?.id);
      setOpponentQuit(false);
      setPendingInviteName(null);
      setFriendPickerOpen(false);
      resetTurnClock();
      onClearInvite?.();
      setPhase("playing");
    };
    const onMove = (payload: { from: string; to: string; promotion?: string }) => {
      suppressLocalMoveRef.current = true;
      boardRef.current?.animateMove(
        payload.from.toLowerCase(),
        payload.to.toLowerCase(),
        payload.promotion ?? "q",
      );
      setThinking(false);
      setTimeout(() => {
        suppressLocalMoveRef.current = false;
      }, 100);
    };
    const onEnded = (payload?: { reason?: string }) => {
      setOnlineGameId(null);
      setThinking(false);
      if (payload?.reason === "opponent_quit") {
        setStatus("draw");
        setOpponentQuit(true);
      }
    };

    socket.on("chess:invite-rejected", onInviteRejected);
    socket.on("chess:started", onStarted);
    socket.on("chess:move", onMove);
    socket.on("chess:ended", onEnded);
    return () => {
      socket.off("chess:invite-rejected", onInviteRejected);
      socket.off("chess:started", onStarted);
      socket.off("chess:move", onMove);
      socket.off("chess:ended", onEnded);
    };
  }, [socket, currentUser?.id, chess, onClearInvite, resetTurnClock]);

  useEffect(() => {
    if (!connected || !socket?.connected || phase !== "menu") return;
    socket.emit(
      "chess:reconnect",
      {},
      (result: {
        ok: boolean;
        gameId?: string;
        whiteId?: string;
        blackId?: string;
        turn?: "w" | "b";
        fen?: string;
      }) => {
        if (
          !result.ok ||
          !result.gameId ||
          !result.whiteId ||
          !result.blackId ||
          !result.fen
        ) {
          return;
        }

        chess.load(result.fen);
        setMode("friends-online");
        setOnlineGameId(result.gameId);
        setPlayerIsWhite(result.whiteId === currentUser?.id);
        setFen(chess.fen());
        setStatus("playing");
        setThinking(result.turn !== (result.whiteId === currentUser?.id ? "w" : "b"));
        setOpponentQuit(false);
        resetTurnClock();
        setPhase("playing");
      },
    );
  }, [connected, currentUser?.id, phase, resetTurnClock, socket, chess]);

  const startNewGame = useCallback(() => {
    // 重置 chess 实例：通过加载初始 FEN 来重置内部状态
    if (onlineGameId && socket?.connected) {
      socket.emit("chess:end", { gameId: onlineGameId });
    }
    completionRecordedRef.current = false;
    chess.load(INITIAL_FEN);
    setFen(chess.fen());
    setStatus("playing");
    setThinking(false);
    setOpponentQuit(false);
    resetTurnClock();
    setNativeSelectedSquare(null);
    clearHint();
    setOnlineGameId(null);
    setPhase(mode === "friends-online" ? "menu" : "toss");
  }, [chess, clearHint, mode, onlineGameId, resetTurnClock, socket]);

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

  const makeTimedOutMove = useCallback(() => {
    if (timedMoveAttemptedRef.current) return;
    timedMoveAttemptedRef.current = true;
    setIsAutoMoving(true);
    setThinking(true);
    autoMoveTimerRef.current = setTimeout(() => {
      autoMoveTimerRef.current = null;
      try {
        const engine = new ChessEngine(chess.fen());
        const result = engine.ai({ level: 3 });
        const moveObj = result.move as Record<string, string>;
        const from = Object.keys(moveObj)[0];
        const to = from ? moveObj[from] : undefined;
        if (!from || !to) throw new Error("AI returned no legal move.");

        const board = boardRef.current;
        if (!board) throw new Error("Chessboard is not ready.");
        board.animateMove(from.toLowerCase(), to.toLowerCase(), "q");
      } catch (error) {
        setIsAutoMoving(false);
        setThinking(false);
        Alert.alert(
          "Automatic move failed",
          error instanceof Error ? error.message : "Please make a move manually.",
        );
      }
    }, AI_DELAY_MS);
  }, [chess]);

  useEffect(() => {
    if (phase !== "playing" || status !== "playing" || !isPlayerTurn) return;

    const timer = setInterval(() => {
      setTurnSeconds((remaining) => {
        if (remaining <= 1) {
          clearInterval(timer);
          return 0;
        }
        return remaining - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [fen, isPlayerTurn, phase, status]);

  useEffect(() => {
    if (
      phase !== "playing" ||
      status !== "playing" ||
      !isPlayerTurn ||
      turnSeconds !== 0 ||
      timedMoveAttemptedRef.current
    ) {
      return;
    }

    const timer = setTimeout(makeTimedOutMove, 0);
    return () => clearTimeout(timer);
  }, [isPlayerTurn, makeTimedOutMove, phase, status, turnSeconds]);

  useEffect(
    () => () => {
      if (autoMoveTimerRef.current) clearTimeout(autoMoveTimerRef.current);
    },
    [],
  );

  // AI 走棋逻辑
  useEffect(() => {
    if (mode !== "ai" || phase !== "playing" || status !== "playing") return;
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
  }, [mode, phase, status, playerIsWhite, chess, fen]);

  // 游戏结束检测
  useEffect(() => {
    if (phase !== "playing") return;
    if (chess.gameOver()) {
      if (mode === "friends-online" && onlineGameId && socket?.connected) {
        socket.emit("chess:end", { gameId: onlineGameId, reason: "completed" }, () => {
          setOnlineGameId(null);
        });
      }
      if (chess.inCheckmate()) {
        const loserIsWhite = chess.turn() === "w";
        const playerIsLoser = (loserIsWhite && playerIsWhite) || (!loserIsWhite && !playerIsWhite);
        setStatus(playerIsLoser ? "lost" : "won");
      } else {
        setStatus("draw");
      }
    }
  }, [fen, phase, playerIsWhite, chess, mode, onlineGameId, socket]);

  // 处理用户拖拽
  const handleBoardMove = useCallback((move: Move) => {
    if (phase !== "playing" || status !== "playing") return;
    resetTurnClock();
    if (suppressLocalMoveRef.current) {
      setFen(chess.fen());
      setThinking(false);
      return;
    }

    setNativeSelectedSquare(null);
    setFen(chess.fen());
    if (mode === "ai") {
      if (move.color === (playerIsWhite ? "w" : "b")) {
        setThinking(true);
        clearHint();
      } else {
        setThinking(false);
      }
    } else if (mode === "friends-offline") {
      setThinking(false);
      clearHint();
    } else if (mode === "friends-online" && onlineGameId && socket) {
      socket.emit("chess:move", {
        gameId: onlineGameId,
        from: move.from,
        to: move.to,
        promotion: move.promotion,
        fen: chess.fen(),
      });
      setThinking(true);
      clearHint();
    }
  }, [
    phase,
    status,
    mode,
    playerIsWhite,
    chess,
    clearHint,
    onlineGameId,
    resetTurnClock,
    socket,
  ]);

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
        status !== "playing"
      ) {
        return;
      }
      if (mode === "ai" && chess.turn() !== playerColor) return;
      if (mode === "friends-online" && chess.turn() !== playerColor) return;

      const piece = chess.get(square);
      if (!nativeSelectedSquare) {
        if (
          mode === "friends-offline"
            ? piece?.color === chess.turn()
            : piece?.color === playerColor
        ) {
          setNativeSelectedSquare(square);
        }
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
        (mode === "friends-offline" ? piece?.color === chess.turn() : piece?.color === playerColor)
          ? square
          : null,
      );
    },
    [chess, nativeSelectedSquare, phase, playerColor, status, mode],
  );

  // 提示功能
  const requestHint = useCallback(() => {
    if (mode !== "ai" || phase !== "playing" || status !== "playing") return;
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
  }, [mode, phase, status, playerIsWhite, chess]);

  useEffect(() => () => { if (hintTimerRef.current) clearTimeout(hintTimerRef.current); }, []);

  const chooseMode = (nextMode: GameMode) => {
    setMode(nextMode);
    chess.load("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
    setFen(chess.fen());
    setOpponentQuit(false);
    resetTurnClock();
    if (nextMode === "friends-online") {
      setFriendPickerOpen(true);
      setPhase("menu");
    } else {
      setStatus("playing");
      setPhase("toss");
    }
  };

  const requestBack = useCallback(() => {
    if (phase !== "playing") {
      onBack();
      return;
    }

    if (mode === "friends-online" && onlineGameId) {
      Alert.alert(
        "Chess match in progress",
        "You can leave and resume this match later, or quit and notify your opponent.",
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
                "chess:end",
                { gameId: onlineGameId },
                (result: { ok: boolean; error?: string }) => {
                  if (!result.ok) {
                    Alert.alert(
                      "Could not quit match",
                      result.error ?? "Please try again.",
                    );
                    return;
                  }
                  onBack();
                },
              );
            },
          },
        ],
      );
      return;
    }

    Alert.alert("Leave Chess?", "Do you want to leave this game?", [
      { text: "Stay", style: "cancel" },
      { text: "Quit", style: "destructive", onPress: onBack },
    ]);
  }, [mode, onBack, onlineGameId, phase, socket]);

  useEffect(() => {
    onRegisterBackHandler?.(requestBack);
    return () => onRegisterBackHandler?.(null);
  }, [onRegisterBackHandler, requestBack]);

  const addExtraTime = useCallback(() => {
    if (!isPlayerTurn || hasExtendedTurn || isAutoMoving) return;
    setHasExtendedTurn(true);
    setTurnSeconds((remaining) => remaining + EXTRA_TIME_SECONDS);
    timedMoveAttemptedRef.current = false;
  }, [hasExtendedTurn, isAutoMoving, isPlayerTurn]);

  const sendFriendInvite = (friend: User) => {
    if (!socket) return;
    setPendingInviteName(friend.name);
    socket.emit(
      "chess:invite",
      { to: friend.id },
      (result: { ok: boolean; error?: string }) => {
        if (!result.ok) {
          setPendingInviteName(null);
          Alert.alert("Chess invite not sent", result.error ?? "Please try again.");
        }
      },
    );
  };

  const respondToInvite = useCallback(
    (accept: boolean) => {
      if (!incomingInvite || !connected) return;
      onRespondToInvite?.(incomingInvite.from, accept);
      if (!accept) onClearInvite?.();
    },
    [connected, incomingInvite, onClearInvite, onRespondToInvite],
  );

  useEffect(() => {
    if (!pendingInviteAction || !incomingInvite || !connected) return;
    respondToInvite(pendingInviteAction === "accept");
    onInviteActionHandled?.();
  }, [
    connected,
    incomingInvite,
    onInviteActionHandled,
    pendingInviteAction,
    respondToInvite,
  ]);

  if (phase === "menu") {
    const friends = users.filter(
      (friend) =>
        friend.id !== currentUser?.id,
    );
    return (
      <SafeAreaView style={styles.safe} edges={["top", "left", "right", "bottom"]}>
        <StatusBar barStyle={isDark ? "light-content" : "dark-content"} />
        <View style={styles.header}>
          <TouchableOpacity onPress={requestBack} style={styles.backButton}>
            <Ionicons name="arrow-back" size={24} color={theme.text} />
          </TouchableOpacity>
          <View style={styles.headerCenter}>
            <Text style={styles.headerTitle}>Chess</Text>
          </View>
          <View style={styles.menuButton} />
        </View>
        <View style={styles.modeMenu}>
          <Text style={styles.modeMenuTitle}>Choose a match</Text>
          <TouchableOpacity
            style={styles.modeCard}
            onPress={() => chooseMode("friends-online")}
            activeOpacity={0.8}
          >
            <Ionicons name="globe-outline" size={30} color={theme.accent} />
            <View style={styles.modeCardText}>
              <Text style={styles.modeCardTitle}>Play with Friends</Text>
              <Text style={styles.modeCardSubtitle}>Send an invite and play online</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={theme.secondaryText} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.modeCard}
            onPress={() => chooseMode("ai")}
            activeOpacity={0.8}
          >
            <Ionicons name="hardware-chip-outline" size={30} color={theme.accent} />
            <View style={styles.modeCardText}>
              <Text style={styles.modeCardTitle}>Play with AI</Text>
              <Text style={styles.modeCardSubtitle}>Challenge the chess engine</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={theme.secondaryText} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.modeCard}
            onPress={() => chooseMode("friends-offline")}
            activeOpacity={0.8}
          >
            <Ionicons name="people-outline" size={30} color={theme.accent} />
            <View style={styles.modeCardText}>
              <Text style={styles.modeCardTitle}>Play with Friends Offline</Text>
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

        <Modal visible={friendPickerOpen} transparent animationType="slide" onRequestClose={() => setFriendPickerOpen(false)}>
          <View style={[styles.friendSheet, { backgroundColor: theme.overlay }]}>
            <View style={styles.friendSheetHandle} />
            <Text style={styles.friendSheetTitle}>Choose a friend</Text>
            {friends.length === 0 ? (
              <Text style={styles.friendSheetEmpty}>No friends are available.</Text>
            ) : (
              friends.map((friend) => (
                <TouchableOpacity
                  key={friend.id}
                  style={styles.friendRow}
                  onPress={() => sendFriendInvite(friend)}
                  disabled={pendingInviteName !== null || !connected}
                >
                  <View style={styles.friendAvatar}>
                    <Text style={styles.friendAvatarText}>{friend.name.charAt(0).toUpperCase()}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.friendName}>{friend.name}</Text>
                    <Text style={styles.friendStatus}>
                      {friend.online ? "Online" : "Invite by notification"}
                    </Text>
                  </View>
                  {pendingInviteName === friend.name ? (
                    <ActivityIndicator size="small" color={theme.accent} />
                  ) : (
                    <Ionicons name="send-outline" size={20} color={theme.accent} />
                  )}
                </TouchableOpacity>
              ))
            )}
            {pendingInviteName && (
              <Text style={styles.friendSheetEmpty}>Waiting for {pendingInviteName} to accept...</Text>
            )}
            <TouchableOpacity
              onPress={() => {
                setFriendPickerOpen(false);
                setPendingInviteName(null);
              }}
              style={[styles.primaryBtn, { backgroundColor: theme.surfaceAlt }]}
            >
              <Text style={[styles.primaryBtnText, { color: theme.text }]}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </Modal>
      </SafeAreaView>
    );
  }

  if (phase === "toss") {
    return (
      <SafeAreaView style={styles.safe} edges={["top", "left", "right", "bottom"]}>
        <StatusBar barStyle={isDark ? "light-content" : "dark-content"} />
        <View style={styles.header}>
          <TouchableOpacity onPress={requestBack} style={styles.backButton}>
            <Ionicons name="arrow-back" size={24} color={theme.text} />
          </TouchableOpacity>
          <View style={styles.headerCenter}>
            <Text style={styles.headerTitle}>Chess</Text>
          </View>
          <View style={styles.menuButton} />
        </View>
        <CoinTossScreen
          onResult={(isWhite) => {
            setPlayerIsWhite(isWhite);
            setThinking(mode === "ai" && !isWhite);
            setStatus("playing");
            setPhase("playing");
          }}
          theme={theme}
          styles={styles}
        />
      </SafeAreaView>
    );
  }

  // AI and online modes have a fixed side; offline mode follows the current turn.
  const boardPlayerIsWhite =
    mode === "friends-offline" ? chess.turn() === "w" : playerIsWhite;
  const playerSide = boardPlayerIsWhite ? "white" : "black";

  return (
    <SafeAreaView style={styles.safe} edges={["top", "left", "right", "bottom"]}>
      <StatusBar barStyle={isDark ? "light-content" : "dark-content"} />

      <View style={styles.header}>
        <TouchableOpacity onPress={requestBack} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={theme.text} />
        </TouchableOpacity>
        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle}>Chess</Text>
          <View style={styles.headerModePill}>
            <Ionicons
              name={mode === "ai" ? "hardware-chip-outline" : "people-outline"}
              size={11}
              color={theme.accent}
            />
            <Text style={styles.headerModeText}>
              {mode === "ai"
                ? playerIsWhite ? "You are White" : "You are Black"
                : mode === "friends-offline"
                  ? "2 players"
                  : playerIsWhite ? "Playing White" : "Playing Black"}
            </Text>
          </View>
        </View>
        <TouchableOpacity onPress={startNewGame} style={styles.menuButton}>
          <Ionicons name="refresh" size={22} color={theme.text} />
        </TouchableOpacity>
      </View>

      <View style={styles.statusRow}>
        {(thinking || isAutoMoving) && (
          <ActivityIndicator size="small" color={theme.accent} />
        )}
        <Text style={styles.statusText}>
          {status === "playing"
            ? isAutoMoving
              ? "Time is up — AI is moving"
              : thinking
                ? mode === "ai"
                  ? "AI thinking…"
                  : "Waiting for friend…"
                : `${chess.turn() === "w" ? "White" : "Black"}'s turn`
            : opponentQuit
              ? "Your opponent quit the match"
              : status === "won"
                ? mode === "ai" ? "You win!" : "White wins!"
                : status === "lost"
                  ? mode === "ai" ? "AI wins" : "Black wins"
                  : "Draw"}
        </Text>
        {status === "playing" && isPlayerTurn && (
          <>
            <Text style={styles.turnTimer}>{turnSeconds}s</Text>
            {!hasExtendedTurn && !isAutoMoving && (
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
            boardOrientation={boardPlayerIsWhite ? "white" : "black"}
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
                    const square = getBoardSquare(row, column, !boardPlayerIsWhite);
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
            <Text style={styles.resultTitle}>
              {status === "won"
                ? mode === "ai" ? "You win!" : "White wins!"
                : status === "lost"
                  ? mode === "ai" ? "AI wins" : "Black wins"
                  : opponentQuit ? "Your opponent quit the match" : "Draw"}
            </Text>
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
    statusRow: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingTop: 10 },
    statusText: { flexShrink: 1, fontSize: 13, fontWeight: "700", color: theme.text },
    turnTimer: { minWidth: 34, textAlign: "right", fontSize: 13, fontWeight: "800", color: theme.accent },
    extraTimeButton: { minHeight: 32, justifyContent: "center", paddingHorizontal: 9, borderRadius: 9, backgroundColor: theme.surfaceAlt },
    extraTimeText: { fontSize: 12, fontWeight: "800", color: theme.accent },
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
    modeMenu: { flex: 1, justifyContent: "center", gap: 12, paddingHorizontal: 20 },
    modeMenuTitle: { fontSize: 24, fontWeight: "800", color: theme.text, textAlign: "center", marginBottom: 12 },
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
      paddingBottom: 24,
    },
    friendSheetHandle: {
      alignSelf: "center",
      width: 44,
      height: 4,
      borderRadius: 2,
      backgroundColor: theme.border,
      marginTop: 10,
      marginBottom: 14,
    },
    friendSheetTitle: { fontSize: 20, fontWeight: "800", color: theme.text, textAlign: "center", marginBottom: 12 },
    friendSheetEmpty: { fontSize: 13, color: theme.secondaryText, textAlign: "center", paddingVertical: 20 },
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
    friendName: { fontSize: 15, fontWeight: "800", color: theme.text },
    friendStatus: { fontSize: 11, color: theme.accent, marginTop: 2 },
    tossContainer: { flex: 1, alignItems: "center", justifyContent: "center" },
    tossTitle: { fontSize: 28, fontWeight: "800", color: theme.text },
    tossSubtitle: { fontSize: 14, color: theme.secondaryText, marginTop: 8, marginBottom: 40 },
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
    tossStatus: { fontSize: 16, color: theme.text, marginTop: 30 },
  });
}