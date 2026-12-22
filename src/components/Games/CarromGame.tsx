import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  StyleSheet,
  TouchableOpacity,
  View,
  useColorScheme,
  useWindowDimensions,
  type GestureResponderEvent,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { ScaledText as Text } from "../ScaledText";
import type { Socket } from "socket.io-client";

import { useTheme } from "../../context/ThemeContext";
import type { GameCompletionDraft } from "../../types/history";
import type { User } from "../../types/chat";

type Props = {
  onBack: () => void;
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
};

type Player = 0 | 1;
type GameMode = "friends-online" | "ai" | "friends-offline";
type GamePhase = "menu" | "playing";
type PieceKind = "light" | "dark" | "queen" | "striker";
type Piece = {
  id: string;
  kind: PieceKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  potted: boolean;
};
type Scores = [number, number];

const POCKETS = [
  { x: 12, y: 12 },
  { x: 88, y: 12 },
  { x: 12, y: 88 },
  { x: 88, y: 88 },
];
const MIN_STRIKER_X = 28;
const MAX_STRIKER_X = 72;
const MIN_POWER = 0.8;
const MAX_POWER = 3.2;
const POWER_STEP = 0.3;
const MAX_PULL_PERCENT = 22;

function createPieces(player: Player = 0): Piece[] {
  const positions = [
    { x: 50, y: 50, kind: "queen" as const },
    { x: 50, y: 41, kind: "light" as const },
    { x: 50, y: 59, kind: "dark" as const },
    { x: 41, y: 50, kind: "dark" as const },
    { x: 59, y: 50, kind: "light" as const },
    { x: 43.6, y: 43.6, kind: "light" as const },
    { x: 56.4, y: 43.6, kind: "dark" as const },
    { x: 43.6, y: 56.4, kind: "dark" as const },
    { x: 56.4, y: 56.4, kind: "light" as const },
  ];
  return [
    ...positions.map((position, index) => ({
      id: `coin-${index}`,
      ...position,
      vx: 0,
      vy: 0,
      potted: false,
    })),
    {
      id: "striker",
      kind: "striker",
      x: 50,
      y: player === 0 ? 82 : 18,
      vx: 0,
      vy: 0,
      potted: false,
    },
  ];
}

function advancePieces(pieces: Piece[]) {
  const next = pieces.map((piece) => ({ ...piece }));

  for (const piece of next) {
    if (piece.potted) continue;
    piece.x += piece.vx;
    piece.y += piece.vy;
    if (piece.x < 11) {
      piece.x = 11;
      piece.vx = Math.abs(piece.vx) * 0.72;
    } else if (piece.x > 89) {
      piece.x = 89;
      piece.vx = -Math.abs(piece.vx) * 0.72;
    }
    if (piece.y < 11) {
      piece.y = 11;
      piece.vy = Math.abs(piece.vy) * 0.72;
    } else if (piece.y > 89) {
      piece.y = 89;
      piece.vy = -Math.abs(piece.vy) * 0.72;
    }
    piece.vx *= 0.986;
    piece.vy *= 0.986;
  }

  for (let first = 0; first < next.length; first += 1) {
    const a = next[first];
    if (a.potted) continue;
    for (let second = first + 1; second < next.length; second += 1) {
      const b = next[second];
      if (b.potted) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const distance = Math.hypot(dx, dy);
      if (distance === 0 || distance >= 6.4) continue;
      const nx = dx / distance;
      const ny = dy / distance;
      const overlap = (6.4 - distance) / 2;
      a.x -= nx * overlap;
      a.y -= ny * overlap;
      b.x += nx * overlap;
      b.y += ny * overlap;
      const closingSpeed = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
      if (closingSpeed > 0) {
        a.vx -= closingSpeed * nx * 0.82;
        a.vy -= closingSpeed * ny * 0.82;
        b.vx += closingSpeed * nx * 0.82;
        b.vy += closingSpeed * ny * 0.82;
      }
    }
  }

  for (const piece of next) {
    if (piece.potted) continue;
    if (
      POCKETS.some(
        (pocket) => Math.hypot(piece.x - pocket.x, piece.y - pocket.y) < 6,
      )
    ) {
      piece.potted = true;
      piece.vx = 0;
      piece.vy = 0;
    }
    if (Math.abs(piece.vx) < 0.035) piece.vx = 0;
    if (Math.abs(piece.vy) < 0.035) piece.vy = 0;
  }

  for (const piece of next) {
    if (piece.kind === "striker" && (Math.abs(piece.vx) < 0.035 || Math.abs(piece.vy) < 0.035)) {
      if (Math.abs(piece.vx) < 0.035) piece.vx = 0;
      if (Math.abs(piece.vy) < 0.035) piece.vy = 0;
    }
  }

  return {
    pieces: next,
    moving: next.some(
      (piece) =>
        !piece.potted &&
        (Math.abs(piece.vx) >= 0.035 || Math.abs(piece.vy) >= 0.035),
    ),
  };
}

const themes = {
  light: {
    background: "#F7F9F7",
    surface: "#FFFFFF",
    text: "#173B29",
    secondaryText: "#718078",
    accent: "#168553",
    border: "#E2EAE4",
    board: "#D5AA70",
    rail: "#8D5B32",
    pocket: "#3A2416",
    lightCoin: "#FFF5DB",
    darkCoin: "#422F28",
    queen: "#D84646",
    striker: "#F7F7F2",
    line: "#986A41",
  },
  dark: {
    background: "#101713",
    surface: "#151F19",
    text: "#E8F2EB",
    secondaryText: "#A4B3A8",
    accent: "#63D995",
    border: "#29372E",
    board: "#8C6846",
    rail: "#513923",
    pocket: "#1C120D",
    lightCoin: "#FFF0C8",
    darkCoin: "#2A211E",
    queen: "#F26B6B",
    striker: "#F0EFE5",
    line: "#D0A16B",
  },
};

type ThemeColors = typeof themes.light;

export default function CarromGame({
  onBack,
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
}: Props) {
  const systemColorScheme = useColorScheme();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const { appTheme } = useTheme();
  const isDark =
    appTheme === "system" ? systemColorScheme === "dark" : appTheme === "dark";
  const theme: ThemeColors = isDark ? themes.dark : themes.light;
  const styles = useMemo(() => createStyles(theme), [theme]);

  const [phase, setPhase] = useState<GamePhase>("menu");
  const [mode, setMode] = useState<GameMode>("friends-offline");
  const [pieces, setPieces] = useState<Piece[]>(() => createPieces());
  const [currentPlayer, setCurrentPlayer] = useState<Player>(0);
  const [scores, setScores] = useState<Scores>([0, 0]);
  const [aimOffset, setAimOffset] = useState(0);
  const [strikerPosition, setStrikerPosition] = useState(50);
  const [power, setPower] = useState(1.7);
  const [moving, setMoving] = useState(false);
  const [gameOver, setGameOver] = useState(false);
  const [friendPickerOpen, setFriendPickerOpen] = useState(false);
  const [pendingInviteName, setPendingInviteName] = useState<string | null>(null);
  const [onlineGameId, setOnlineGameId] = useState<string | null>(null);
  const [onlinePlayerIndex, setOnlinePlayerIndex] = useState<Player>(0);
  const [onlineTurnReady, setOnlineTurnReady] = useState(true);

  const piecesRef = useRef(pieces);
  const playerRef = useRef<Player>(0);
  const scoresRef = useRef<Scores>([0, 0]);
  const shotPotsRef = useRef(0);
  const completedRef = useRef(false);
  const boardSizeRef = useRef({ width: 1, height: 1 });
  const boardOriginRef = useRef({ x: 0, y: 0 });
  const boardOriginReadyRef = useRef(false);
  const boardRef = useRef<React.ElementRef<typeof View>>(null);
  const gestureRef = useRef<{
    kind: "position" | "shot";
    startX: number;
    startY: number;
    touchStartX: number;
    touchStartY: number;
  } | null>(null);
  const pendingStateOwnerRef = useRef<Player | null>(null);

  const boardSize = Math.max(
    160,
    Math.min(430, screenWidth - 36, screenHeight * 0.4),
  );

  const publishOnlineState = useCallback(
    (nextPieces: Piece[], nextPlayer: Player) => {
      if (
        mode !== "friends-online" ||
        !onlineGameId ||
        pendingStateOwnerRef.current !== onlinePlayerIndex ||
        !socket?.connected
      ) {
        return;
      }

      pendingStateOwnerRef.current = null;
      socket.emit(
        "carrom:state",
        {
          gameId: onlineGameId,
          pieces: nextPieces,
          scores: scoresRef.current,
          currentPlayer: nextPlayer,
        },
        (result: { ok: boolean; error?: string }) => {
          if (!result.ok) {
            Alert.alert(
              "Carrom sync failed",
              result.error ?? "Reconnect to continue the match.",
            );
            return;
          }
          setOnlineTurnReady(true);
        },
      );
    },
    [mode, onlineGameId, onlinePlayerIndex, socket],
  );

  useEffect(() => {
    if (!moving) return;
    const timer = setInterval(() => {
      const previous = piecesRef.current;
      const result = advancePieces(previous);
      const newlyPotted = result.pieces.filter((piece) => {
        const oldPiece = previous.find((item) => item.id === piece.id);
        return (
          piece.kind !== "striker" &&
          piece.potted &&
          oldPiece !== undefined &&
          !oldPiece.potted
        );
      });
      const strikerPotted = result.pieces.some(
        (piece) => piece.kind === "striker" && piece.potted,
      );
      const player = playerRef.current;

      if (newlyPotted.length > 0) {
        shotPotsRef.current += newlyPotted.length;
        const points = newlyPotted.reduce(
          (total, piece) => total + (piece.kind === "queen" ? 3 : 1),
          0,
        );
        const updated: Scores = [...scoresRef.current];
        updated[player] += points;
        scoresRef.current = updated;
        setScores(updated);
      }

      if (strikerPotted) {
        const updated: Scores = [...scoresRef.current];
        updated[player] = Math.max(0, updated[player] - 1);
        scoresRef.current = updated;
        setScores(updated);
      }

      if (result.moving) {
        piecesRef.current = result.pieces;
        setPieces(result.pieces);
        return;
      }

      setMoving(false);
      const coinsRemaining = result.pieces.filter(
        (piece) => piece.kind !== "striker" && !piece.potted,
      ).length;

      if (coinsRemaining === 0) {
        setGameOver(true);
        publishOnlineState(result.pieces, player);
        if (!completedRef.current) {
          completedRef.current = true;
          const finalScores = scoresRef.current;
          onGameComplete?.({
            gameKey: "carrom",
            score: Math.max(...finalScores),
            result: "completed",
            details: {
              player1Score: finalScores[0],
              player2Score: finalScores[1],
            },
          });
        }
        piecesRef.current = result.pieces;
        setPieces(result.pieces);
        return;
      }

      const nextPlayer: Player =
        shotPotsRef.current > 0 && !strikerPotted
          ? player
          : player === 0
            ? 1
            : 0;
      shotPotsRef.current = 0;
      playerRef.current = nextPlayer;
      setCurrentPlayer(nextPlayer);
      const restingPieces = result.pieces.map((piece) =>
        piece.kind === "striker"
          ? {
              ...piece,
              x: 50,
              y: nextPlayer === 0 ? 82 : 18,
              vx: 0,
              vy: 0,
              potted: false,
            }
          : piece,
      );
      piecesRef.current = restingPieces;
      setPieces(restingPieces);
      setStrikerPosition(50);
      publishOnlineState(restingPieces, nextPlayer);
    }, 32);

    return () => clearInterval(timer);
  }, [moving, onGameComplete, publishOnlineState]);

  const isLocalTurn =
    mode !== "friends-online" || currentPlayer === onlinePlayerIndex;
  const canShoot =
    phase === "playing" &&
    !moving &&
    !gameOver &&
    isLocalTurn &&
    onlineTurnReady &&
    !(mode === "ai" && currentPlayer === 1);

  const setStrikerAt = useCallback(
    (position: number) => {
      if (!canShoot) return;
      const nextPosition = Math.max(
        MIN_STRIKER_X,
        Math.min(MAX_STRIKER_X, position),
      );
      const nextPieces = piecesRef.current.map((piece) =>
        piece.kind === "striker" ? { ...piece, x: nextPosition } : piece,
      );
      piecesRef.current = nextPieces;
      setPieces(nextPieces);
      setStrikerPosition(nextPosition);
    },
    [canShoot],
  );

  const performShot = useCallback(
    (
      shotPower = power,
      shotAimOffset = aimOffset,
      relay = true,
      shotOwner: Player = currentPlayer,
      shotStrikerX?: number,
    ) => {
      if (moving || gameOver || phase !== "playing") return;
      if (relay && !canShoot) return;
      const activeSocket = socket;
      if (relay && mode === "friends-online" && !activeSocket?.connected) {
        Alert.alert("Connection lost", "Reconnect before taking your turn.");
        return;
      }

      const strikerPiece = piecesRef.current.find(
        (piece) => piece.kind === "striker",
      );
      if (!strikerPiece) return;
      const angle =
        ((shotOwner === 0 ? -90 : 90) + shotAimOffset) *
        (Math.PI / 180);
      const next = piecesRef.current.map((piece) =>
        piece.kind === "striker"
          ? {
              ...piece,
              x: shotStrikerX ?? piece.x,
              potted: false,
              vx: Math.cos(angle) * shotPower,
              vy: Math.sin(angle) * shotPower,
            }
          : piece,
      );
      shotPotsRef.current = 0;
      playerRef.current = shotOwner;
      setCurrentPlayer(shotOwner);
      setStrikerPosition(shotStrikerX ?? strikerPiece.x);
      piecesRef.current = next;
      setPieces(next);
      setMoving(true);

      if (mode === "friends-online" && relay && activeSocket && onlineGameId) {
        pendingStateOwnerRef.current = onlinePlayerIndex;
        setOnlineTurnReady(false);
        activeSocket.emit(
          "carrom:shot",
          {
            gameId: onlineGameId,
            player: shotOwner,
            strikerX: shotStrikerX ?? strikerPiece.x,
            aimOffset: shotAimOffset,
            power: shotPower,
          },
          (result: { ok: boolean; error?: string }) => {
            if (!result.ok) {
              pendingStateOwnerRef.current = null;
              setOnlineTurnReady(true);
              setMoving(false);
              Alert.alert(
                "Shot not sent",
                result.error ?? "Please try again.",
              );
            }
          },
        );
      }
    },
    [
      aimOffset,
      canShoot,
      currentPlayer,
      gameOver,
      mode,
      moving,
      onlineGameId,
      onlinePlayerIndex,
      phase,
      power,
      socket,
    ],
  );

  const shoot = () => performShot(power, aimOffset);

  const startLocalGame = (nextMode: GameMode) => {
    setMode(nextMode);
    setPhase("playing");
    setOnlineGameId(null);
    setOnlinePlayerIndex(0);
    setOnlineTurnReady(true);
    const next = createPieces(0);
    piecesRef.current = next;
    playerRef.current = 0;
    scoresRef.current = [0, 0];
    shotPotsRef.current = 0;
    completedRef.current = false;
    pendingStateOwnerRef.current = null;
    setPieces(next);
    setCurrentPlayer(0);
    setScores([0, 0]);
    setAimOffset(0);
    setStrikerPosition(50);
    setPower(1.7);
    setMoving(false);
    setGameOver(false);
    setStrikerPosition(50);
  };

  const resetGame = () => {
    if (mode === "friends-online" && onlineGameId) {
      socket?.emit("carrom:end", { gameId: onlineGameId });
      setOnlineGameId(null);
      setPhase("menu");
      setMode("friends-offline");
      return;
    }
    startLocalGame(mode);
  };

  const chooseMode = (nextMode: GameMode) => {
    if (nextMode === "friends-online") {
      setMode(nextMode);
      setPhase("menu");
      setFriendPickerOpen(true);
      return;
    }
    setFriendPickerOpen(false);
    startLocalGame(nextMode);
  };

  const sendFriendInvite = (friend: User) => {
    if (!socket?.connected) {
      Alert.alert("Not connected", "Reconnect before inviting a friend.");
      return;
    }
    setPendingInviteName(friend.name);
    socket.emit(
      "carrom:invite",
      { to: friend.id },
      (result: { ok: boolean; error?: string }) => {
        if (!result.ok) {
          setPendingInviteName(null);
          Alert.alert(
            "Carrom invite not sent",
            result.error ?? "Please try again.",
          );
        }
      },
    );
  };

  useEffect(() => {
    if (!socket) return;

    const onStarted = (payload: {
      gameId: string;
      playerOneId: string;
      playerTwoId: string;
      pieces?: Piece[];
      scores?: Scores;
      currentPlayer?: Player;
    }) => {
      if (!currentUser || !payload?.gameId) return;
      const localIndex: Player =
        payload.playerOneId === currentUser.id ? 0 : 1;
      if (
        payload.playerOneId !== currentUser.id &&
        payload.playerTwoId !== currentUser.id
      ) {
        return;
      }

      const nextPieces = payload.pieces ?? createPieces(0);
      const nextScores = payload.scores ?? [0, 0];
      const nextPlayer = payload.currentPlayer ?? 0;
      piecesRef.current = nextPieces;
      scoresRef.current = nextScores;
      playerRef.current = nextPlayer;
      setPieces(nextPieces);
      setScores(nextScores);
      setCurrentPlayer(nextPlayer);
      setStrikerPosition(50);
      setAimOffset(0);
      setMoving(false);
      setGameOver(false);
      setOnlinePlayerIndex(localIndex);
      setOnlineGameId(payload.gameId);
      setOnlineTurnReady(true);
      setPendingInviteName(null);
      onClearInvite?.();
      setMode("friends-online");
      setPhase("playing");
      completedRef.current = false;
    };

    const onShot = (payload: {
      gameId: string;
      player: Player;
      strikerX: number;
      aimOffset: number;
      power: number;
    }) => {
      if (
        payload?.gameId !== onlineGameId ||
        payload.player === onlinePlayerIndex ||
        !Number.isFinite(payload.strikerX) ||
        !Number.isFinite(payload.aimOffset) ||
        !Number.isFinite(payload.power)
      ) {
        return;
      }
      pendingStateOwnerRef.current = null;
      setOnlineTurnReady(false);
      performShot(
        Math.max(MIN_POWER, Math.min(MAX_POWER, payload.power)),
        Math.max(-180, Math.min(180, payload.aimOffset)),
        false,
        payload.player,
        Math.max(MIN_STRIKER_X, Math.min(MAX_STRIKER_X, payload.strikerX)),
      );
    };

    const onState = (payload: {
      gameId: string;
      pieces: Piece[];
      scores: Scores;
      currentPlayer: Player;
    }) => {
      if (
        payload?.gameId !== onlineGameId ||
        !Array.isArray(payload.pieces) ||
        !Array.isArray(payload.scores)
      ) {
        return;
      }
      piecesRef.current = payload.pieces;
      scoresRef.current = payload.scores;
      playerRef.current = payload.currentPlayer;
      setPieces(payload.pieces);
      setScores(payload.scores);
      setCurrentPlayer(payload.currentPlayer);
      setStrikerPosition(
        payload.pieces.find((piece) => piece.kind === "striker")?.x ?? 50,
      );
      setMoving(false);
      setOnlineTurnReady(true);
      setGameOver(
        payload.pieces.every(
          (piece) => piece.kind === "striker" || piece.potted,
        ),
      );
    };

    const onEnded = (payload: { gameId: string; reason?: string }) => {
      if (payload?.gameId !== onlineGameId) return;
      setMoving(false);
      setOnlineTurnReady(false);
      setGameOver(true);
      if (payload.reason === "opponent_quit") {
        Alert.alert("Match ended", "Your friend left the Carrom match.");
      }
    };

    const onInviteRejected = () => {
      setPendingInviteName(null);
      Alert.alert("Carrom invite declined", "Your friend declined the match.");
    };

    socket.on("carrom:started", onStarted);
    socket.on("carrom:shot", onShot);
    socket.on("carrom:state", onState);
    socket.on("carrom:ended", onEnded);
    socket.on("carrom:invite-rejected", onInviteRejected);
    return () => {
      socket.off("carrom:started", onStarted);
      socket.off("carrom:shot", onShot);
      socket.off("carrom:state", onState);
      socket.off("carrom:ended", onEnded);
      socket.off("carrom:invite-rejected", onInviteRejected);
    };
  }, [
    currentUser,
    onClearInvite,
    onlineGameId,
    onlinePlayerIndex,
    performShot,
    socket,
  ]);

  useEffect(() => {
    if (
      !pendingInviteAction ||
      !incomingInvite ||
      !connected ||
      !onRespondToInvite
    ) {
      return;
    }
    onRespondToInvite(incomingInvite.from, pendingInviteAction === "accept");
    onInviteActionHandled?.();
  }, [
    connected,
    incomingInvite,
    onInviteActionHandled,
    onRespondToInvite,
    pendingInviteAction,
  ]);

  useEffect(() => {
    if (mode !== "friends-online" || phase !== "playing" || !socket?.connected) {
      return;
    }
    socket.emit(
      "carrom:reconnect",
      {},
      (result: {
        ok: boolean;
        gameId?: string;
        playerOneId?: string;
        playerTwoId?: string;
        pieces?: Piece[];
        scores?: Scores;
        currentPlayer?: Player;
        error?: string;
      }) => {
        if (
          !result.ok ||
          !currentUser ||
          result.gameId !== onlineGameId ||
          !result.pieces ||
          !result.scores ||
          result.currentPlayer === undefined
        ) {
          return;
        }
        const localIndex: Player =
          result.playerOneId === currentUser.id ? 0 : 1;
        piecesRef.current = result.pieces;
        scoresRef.current = result.scores;
        playerRef.current = result.currentPlayer;
        setPieces(result.pieces);
        setScores(result.scores);
        setCurrentPlayer(result.currentPlayer);
        setOnlinePlayerIndex(localIndex);
        setOnlineTurnReady(true);
      },
    );
  }, [connected, currentUser, mode, onlineGameId, phase, socket]);

  const getBoardTouchPercent = useCallback((event: GestureResponderEvent) => {
    const { width, height } = boardSizeRef.current;
    const { x, y } = boardOriginRef.current;
    if (!boardOriginReadyRef.current) {
      return {
        x: (event.nativeEvent.locationX / width) * 100,
        y: (event.nativeEvent.locationY / height) * 100,
      };
    }
    return {
      x: ((event.nativeEvent.pageX - x) / width) * 100,
      y: ((event.nativeEvent.pageY - y) / height) * 100,
    };
  }, []);

  const canStartBoardGesture = useCallback(
    (event: GestureResponderEvent) => {
      if (!canShoot) return false;
      const { x, y } = getBoardTouchPercent(event);
      const strikerPiece = piecesRef.current.find(
        (piece) => piece.kind === "striker",
      );
      if (!strikerPiece) return false;
      const nearStriker =
        Math.hypot(x - strikerPiece.x, y - strikerPiece.y) <= 12;
      const baselineY = currentPlayer === 0 ? 82 : 18;
      const onBaseline = Math.abs(y - baselineY) <= 12 && x >= 23 && x <= 77;
      return nearStriker || onBaseline;
    },
    [canShoot, currentPlayer, getBoardTouchPercent],
  );

  const updateGesture = useCallback(
    (dx: number, dy: number, shouldShoot = false) => {
      const gesture = gestureRef.current;
      if (!gesture || !canShoot) return;
      const { width, height } = boardSizeRef.current;
      const xDelta = (dx / width) * 100;
      const yDelta = (dy / height) * 100;

      if (
        gesture.kind === "position" ||
        (gesture.kind === "shot" && Math.abs(yDelta) < 3.5)
      ) {
        setStrikerAt(gesture.startX + xDelta);
        return;
      }

      const pullX = -xDelta;
      const pullY = -yDelta;
      const pullDistance = Math.hypot(pullX, pullY);
      if (pullDistance < 0.1) return;

      const absoluteAngle = Math.atan2(pullY, pullX) * (180 / Math.PI);
      const baselineAngle = currentPlayer === 0 ? -90 : 90;
      let nextAimOffset = absoluteAngle - baselineAngle;
      if (nextAimOffset > 180) nextAimOffset -= 360;
      if (nextAimOffset < -180) nextAimOffset += 360;
      nextAimOffset = Math.max(-180, Math.min(180, nextAimOffset));
      const nextPower =
        MIN_POWER +
        Math.min(pullDistance / MAX_PULL_PERCENT, 1) *
          (MAX_POWER - MIN_POWER);
      setAimOffset(nextAimOffset);
      setPower(nextPower);

      if (shouldShoot && pullDistance >= 3) {
        performShot(nextPower, nextAimOffset);
      }
    },
    [canShoot, currentPlayer, performShot, setStrikerAt],
  );

  const onBoardResponderGrant = (event: GestureResponderEvent) => {
    if (!canStartBoardGesture(event)) return;
    const { x, y } = getBoardTouchPercent(event);
    const strikerPiece = piecesRef.current.find(
      (piece) => piece.kind === "striker",
    );
    if (!strikerPiece) return;
    const nearStriker =
      Math.hypot(x - strikerPiece.x, y - strikerPiece.y) <= 12;
    if (nearStriker) {
      gestureRef.current = {
        kind: "shot",
        startX: strikerPiece.x,
        startY: strikerPiece.y,
        touchStartX: event.nativeEvent.pageX,
        touchStartY: event.nativeEvent.pageY,
      };
    } else {
      const baselineY = currentPlayer === 0 ? 82 : 18;
      setStrikerAt(x);
      gestureRef.current = {
        kind: "position",
        startX: x,
        startY: baselineY,
        touchStartX: event.nativeEvent.pageX,
        touchStartY: event.nativeEvent.pageY,
      };
    }
  };
  const onBoardResponderMove = (event: GestureResponderEvent) => {
    const gesture = gestureRef.current;
    if (!gesture) return;
    updateGesture(
      event.nativeEvent.pageX - gesture.touchStartX,
      event.nativeEvent.pageY - gesture.touchStartY,
    );
  };
  const onBoardResponderRelease = (event: GestureResponderEvent) => {
    const gesture = gestureRef.current;
    if (gesture) {
      updateGesture(
        event.nativeEvent.pageX - gesture.touchStartX,
        event.nativeEvent.pageY - gesture.touchStartY,
        true,
      );
    }
    gestureRef.current = null;
  };

  const powerTrackWidthRef = useRef(1);
  const updatePowerFromTouch = (event: GestureResponderEvent) => {
    if (!canShoot) return;
    const ratio = Math.max(
      0,
      Math.min(1, event.nativeEvent.locationX / powerTrackWidthRef.current),
    );
    setPower(MIN_POWER + ratio * (MAX_POWER - MIN_POWER));
  };
  const directionDialSizeRef = useRef(1);
  const updateDirectionFromTouch = (event: GestureResponderEvent) => {
    if (!canShoot) return;
    const size = directionDialSizeRef.current;
    const dx = event.nativeEvent.locationX - size / 2;
    const dy = event.nativeEvent.locationY - size / 2;
    if (Math.hypot(dx, dy) < size * 0.14) return;

    const absoluteAngle = Math.atan2(dy, dx) * (180 / Math.PI);
    const baselineAngle = currentPlayer === 0 ? -90 : 90;
    let offset = absoluteAngle - baselineAngle;
    if (offset > 180) offset -= 360;
    if (offset < -180) offset += 360;
    setAimOffset(offset);
  };

  useEffect(() => {
    if (
      mode !== "ai" ||
      phase !== "playing" ||
      currentPlayer !== 1 ||
      moving ||
      gameOver
    ) {
      return;
    }

    const timer = setTimeout(() => {
      const target = piecesRef.current
        .filter((piece) => piece.kind !== "striker" && !piece.potted)
        .sort(
          (first, second) =>
            Math.hypot(first.x - 50, first.y - 18) -
            Math.hypot(second.x - 50, second.y - 18),
        )[0];
      if (!target) return;
      const angle =
        Math.atan2(target.y - 18, target.x - 50) * (180 / Math.PI);
      let aim = angle - 90;
      if (aim > 180) aim -= 360;
      if (aim < -180) aim += 360;
      const strikerPiece = piecesRef.current.find(
        (piece) => piece.kind === "striker",
      );
      if (!strikerPiece) return;
      const offset = Math.max(-180, Math.min(180, aim));
      const shotPower = 1.5 + Math.random() * 0.8;
      setAimOffset(offset);
      setPower(shotPower);
      performShot(shotPower, offset, false, 1, strikerPiece.x);
    }, 650);

    return () => clearTimeout(timer);
  }, [currentPlayer, gameOver, mode, moving, performShot, phase]);

  const coinColor = (kind: PieceKind) => {
    if (kind === "light") return theme.lightCoin;
    if (kind === "dark") return theme.darkCoin;
    if (kind === "queen") return theme.queen;
    return theme.striker;
  };
  const striker = pieces.find((piece) => piece.kind === "striker");
  const aimAngle = (currentPlayer === 0 ? -90 : 90) + aimOffset;
  const aimRadians = (aimAngle * Math.PI) / 180;
  const guideLength = 20;
  const strikerX = striker?.x ?? strikerPosition;
  const strikerY = striker?.y ?? (currentPlayer === 0 ? 82 : 18);
  const guideCenterX =
    strikerX + Math.cos(aimRadians) * (guideLength / 2);
  const guideCenterY =
    strikerY + Math.sin(aimRadians) * (guideLength / 2);
  const guideEndX = strikerX + Math.cos(aimRadians) * guideLength;
  const guideEndY = strikerY + Math.sin(aimRadians) * guideLength;
  const powerProgress = ((power - MIN_POWER) / (MAX_POWER - MIN_POWER)) * 100;
  const powerLevel = Math.round(powerProgress / 12.5) + 1;

  if (phase === "menu") {
    const friends = users.filter((friend) => friend.id !== currentUser?.id);
    return (
      <SafeAreaView style={styles.safe} edges={["top", "left", "right", "bottom"]}>
        <View style={styles.header}>
          <TouchableOpacity onPress={onBack} style={styles.headerButton}>
            <Ionicons name="arrow-back" size={23} color={theme.text} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Carrom</Text>
          <View style={styles.headerButton} />
        </View>
        <View style={styles.modeMenu}>
          <Text style={styles.modeMenuTitle}>Choose how to play</Text>
          {([
            ["friends-online", "Play with Friends", "Invite a friend to a live match", "people-outline"],
            ["ai", "Play with AI", "Practice against the computer", "hardware-chip-outline"],
            ["friends-offline", "Play Offline", "Two players on this device", "phone-portrait-outline"],
          ] as const).map(([nextMode, title, subtitle, icon]) => (
            <TouchableOpacity
              key={nextMode}
              onPress={() => chooseMode(nextMode)}
              style={styles.modeCard}
              activeOpacity={0.8}
            >
              <Ionicons name={icon} size={28} color={theme.accent} />
              <View style={styles.modeCardText}>
                <Text style={styles.modeCardTitle}>{title}</Text>
                <Text style={styles.modeCardSubtitle}>{subtitle}</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={theme.secondaryText} />
            </TouchableOpacity>
          ))}
          {incomingInvite && (
            <View style={styles.incomingInviteCard}>
              <Text style={styles.inviteTitle}>
                {incomingInvite.fromName} invited you to play
              </Text>
              <View style={styles.inviteActions}>
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={() => onRespondToInvite?.(incomingInvite.from, false)}
                  style={[styles.inviteButton, styles.declineButton]}
                >
                  <Text style={styles.inviteButtonText}>Decline</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={() => onRespondToInvite?.(incomingInvite.from, true)}
                  disabled={!connected}
                  style={[styles.inviteButton, styles.acceptButton, !connected && styles.disabled]}
                >
                  <Text style={styles.inviteButtonText}>Accept</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>

        <Modal
          visible={friendPickerOpen}
          transparent
          animationType="slide"
          onRequestClose={() => {
            setFriendPickerOpen(false);
            setPendingInviteName(null);
            setMode("friends-offline");
          }}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.friendSheet}>
              <Text style={styles.modeMenuTitle}>Choose a friend</Text>
              {!connected && (
                <Text style={styles.friendEmpty}>Connect to invite friends.</Text>
              )}
              {friends.length === 0 ? (
                <Text style={styles.friendEmpty}>No friends are available.</Text>
              ) : (
                friends.map((friend) => (
                  <TouchableOpacity
                    key={friend.id}
                    onPress={() => sendFriendInvite(friend)}
                    disabled={!connected || pendingInviteName !== null}
                    style={styles.friendRow}
                  >
                    <View style={styles.friendAvatar}>
                      <Text style={styles.friendAvatarText}>
                        {friend.name.charAt(0).toUpperCase()}
                      </Text>
                    </View>
                    <View style={styles.modeCardText}>
                      <Text style={styles.modeCardTitle}>{friend.name}</Text>
                      <Text style={styles.modeCardSubtitle}>
                        {friend.online ? "Online" : "Invite by notification"}
                      </Text>
                    </View>
                    {pendingInviteName === friend.name ? (
                      <ActivityIndicator size="small" color={theme.accent} />
                    ) : (
                      <Ionicons name="send-outline" size={18} color={theme.accent} />
                    )}
                  </TouchableOpacity>
                ))
              )}
              {pendingInviteName && (
                <Text style={styles.friendEmpty}>
                  Waiting for {pendingInviteName} to accept…
                </Text>
              )}
              <TouchableOpacity
                onPress={() => {
                  setFriendPickerOpen(false);
                  setPendingInviteName(null);
                  setMode("friends-offline");
                }}
                style={styles.cancelButton}
              >
                <Text style={styles.cancelButtonText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top", "left", "right", "bottom"]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={onBack} style={styles.headerButton}>
          <Ionicons name="arrow-back" size={23} color={theme.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Carrom</Text>
        <TouchableOpacity
          onPress={resetGame}
          style={styles.headerButton}
          accessibilityLabel={mode === "friends-online" ? "Leave carrom match" : "Restart carrom"}
        >
          <Ionicons
            name={mode === "friends-online" ? "exit-outline" : "refresh-outline"}
            size={21}
            color={theme.text}
          />
        </TouchableOpacity>
      </View>

      <View style={styles.content}>
        <View style={styles.scoreRow}>
          {[0, 1].map((player) => (
            <View
              key={player}
              style={[
                styles.scoreCard,
                currentPlayer === player && !gameOver && styles.activeScore,
              ]}
            >
              <Text style={styles.playerLabel}>
                {mode === "ai" && player === 1
                  ? "AI"
                  : mode === "friends-online"
                    ? player === onlinePlayerIndex
                      ? "You"
                      : "Friend"
                    : `Player ${player + 1}`}
                {currentPlayer === player && !gameOver ? " · Turn" : ""}
              </Text>
              <Text style={styles.scoreValue}>{scores[player as Player]}</Text>
            </View>
          ))}
        </View>

        <Text style={styles.instruction}>
          Drag across your baseline to position. Pull in any direction from the striker to aim 360° and release to shoot.
        </Text>

        <View style={[styles.boardFrame, { width: boardSize, height: boardSize }]}>
          <View
            ref={boardRef}
            style={styles.board}
            onLayout={(event) => {
              const { width, height } = event.nativeEvent.layout;
              boardSizeRef.current = { width, height };
              boardRef.current?.measureInWindow((x, y, measuredWidth, measuredHeight) => {
                boardOriginRef.current = { x, y };
                boardOriginReadyRef.current = true;
                boardSizeRef.current = {
                  width: measuredWidth || width,
                  height: measuredHeight || height,
                };
              });
            }}
            onStartShouldSetResponder={canStartBoardGesture}
            onMoveShouldSetResponder={() => !!gestureRef.current}
            onResponderGrant={onBoardResponderGrant}
            onResponderMove={onBoardResponderMove}
            onResponderRelease={onBoardResponderRelease}
            onResponderTerminate={() => {
              gestureRef.current = null;
            }}
          >
            <View style={styles.boardInner} />
            <View pointerEvents="none" style={styles.centerCircle} />
            <View pointerEvents="none" style={styles.centerDot} />
            <View style={[styles.baseline, styles.topBaseline]} />
            <View style={[styles.baseline, styles.bottomBaseline]} />
            <View style={[styles.baseline, styles.topBaselineInner]} />
            <View style={[styles.baseline, styles.bottomBaselineInner]} />
            {[
              { key: "topLeft", style: styles.topLeft },
              { key: "topRight", style: styles.topRight },
              { key: "bottomLeft", style: styles.bottomLeft },
              { key: "bottomRight", style: styles.bottomRight },
            ].map(({ key, style }) => (
              <View
                key={key}
                pointerEvents="none"
                style={[styles.baselineMark, style]}
              />
            ))}
            {!moving && !gameOver && (
              <>
                <View
                  pointerEvents="none"
                  style={[
                    styles.aimGuide,
                    {
                      left: `${guideCenterX - guideLength / 2}%`,
                      top: `${guideCenterY}%`,
                      transform: [
                        { translateY: -1 },
                        { rotate: `${aimAngle}deg` },
                      ],
                    },
                  ]}
                />
                <View
                  pointerEvents="none"
                  style={[
                    styles.aimArrow,
                    {
                      left: `${guideEndX}%`,
                      top: `${guideEndY}%`,
                      transform: [
                        { translateX: -7 },
                        { translateY: -7 },
                        { rotate: `${aimAngle + 90}deg` },
                      ],
                    },
                  ]}
                >
                  <Ionicons name="arrow-up" size={14} color={theme.accent} />
                </View>
              </>
            )}
            {POCKETS.map((pocket, index) => (
              <View
                key={index}
                style={[
                  styles.pocket,
                  {
                    left: `${pocket.x}%`,
                    top: `${pocket.y}%`,
                    transform: [{ translateX: -11 }, { translateY: -11 }],
                  },
                ]}
              >
                <View style={styles.pocketHole} />
              </View>
            ))}
            {pieces
              .filter((piece) => !piece.potted)
              .map((piece) => (
                <View
                  key={piece.id}
                  style={[
                    styles.piece,
                    piece.kind === "striker" ? styles.striker : styles.coin,
                    {
                      left: `${piece.x}%`,
                      top: `${piece.y}%`,
                      backgroundColor: coinColor(piece.kind),
                      transform: [{ translateX: -11 }, { translateY: -11 }],
                    },
                  ]}
                >
                  {piece.kind === "queen" && (
                    <View style={styles.queenDot} />
                  )}
                  {piece.kind === "striker" && (
                    <View style={styles.strikerDot} />
                  )}
                </View>
              ))}
          </View>
        </View>

        {gameOver ? (
          <View style={styles.gameOverCard}>
            <Text style={styles.gameOverTitle}>
              {mode === "friends-online" && onlineGameId
                ? "Match ended"
                : "Board cleared!"}
            </Text>
            <Text style={styles.gameOverSubtitle}>
              {scores[0] === scores[1]
                ? "The match is tied"
                : mode === "ai"
                  ? (scores[0] > scores[1] ? "You win" : "AI wins")
                  : mode === "friends-online"
                    ? (scores[onlinePlayerIndex] > scores[onlinePlayerIndex === 0 ? 1 : 0]
                        ? "You win"
                        : "Your friend wins")
                    : `Player ${scores[0] > scores[1] ? "1" : "2"} wins`}
            </Text>
            <TouchableOpacity onPress={resetGame} style={styles.shootButton}>
              <Text style={styles.shootButtonText}>
                {mode === "friends-online" ? "Back to modes" : "Play again"}
              </Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.controls}>
            <View style={styles.directionRow}>
              <View
                onLayout={(event) => {
                  directionDialSizeRef.current = event.nativeEvent.layout.width;
                }}
                onStartShouldSetResponder={() => canShoot}
                onMoveShouldSetResponder={() => canShoot}
                onResponderGrant={updateDirectionFromTouch}
                onResponderMove={updateDirectionFromTouch}
                accessibilityRole="adjustable"
                accessibilityLabel="Carrom direction, rotate through 360 degrees"
                accessibilityValue={{
                  min: 0,
                  max: 359,
                  now: ((Math.round(aimAngle) % 360) + 360) % 360,
                }}
                style={styles.directionDial}
              >
                <View pointerEvents="none" style={styles.directionRing} />
                <View
                  pointerEvents="none"
                  style={[
                    styles.directionNeedle,
                    { transform: [{ rotate: `${aimAngle + 90}deg` }] },
                  ]}
                >
                  <Ionicons name="arrow-up" size={18} color={theme.accent} />
                </View>
                <View pointerEvents="none" style={styles.directionHub} />
              </View>
              <View style={styles.directionCopy}>
                <Text style={styles.powerLabel}>Direction</Text>
                <Text style={styles.directionValue}>
                  {((Math.round(aimAngle) % 360) + 360) % 360}°
                </Text>
                <Text style={styles.directionHint}>Drag around the dial for full 360° aiming</Text>
              </View>
            </View>
            <View style={styles.powerRow}>
              <TouchableOpacity
                style={styles.smallControl}
                onPress={() =>
                  setPower((value) =>
                    Math.max(
                      MIN_POWER,
                      Number((value - POWER_STEP).toFixed(1)),
                    ),
                  )
                }
                disabled={!canShoot || power <= MIN_POWER}
                accessibilityLabel="Decrease shot power"
              >
                <Text style={styles.smallControlText}>−</Text>
              </TouchableOpacity>
              <View style={styles.powerMeter}>
                <View style={styles.powerMeterLabelRow}>
                  <Text style={styles.powerLabel}>Power</Text>
                  <Text style={styles.powerValue}>{powerLevel}/9</Text>
                </View>
                <View
                  onLayout={(event) => {
                    powerTrackWidthRef.current = event.nativeEvent.layout.width;
                  }}
                  onStartShouldSetResponder={() => canShoot}
                  onMoveShouldSetResponder={() => canShoot}
                  onResponderGrant={updatePowerFromTouch}
                  onResponderMove={updatePowerFromTouch}
                  accessibilityRole="progressbar"
                  accessibilityLabel="Shot power"
                  accessibilityValue={{
                    min: 1,
                    max: 9,
                    now: powerLevel,
                  }}
                  style={styles.powerTrack}
                >
                  <View
                    style={[
                      styles.powerFill,
                      { width: `${powerProgress}%` },
                    ]}
                  />
                </View>
              </View>
              <TouchableOpacity
                style={styles.smallControl}
                onPress={() =>
                  setPower((value) =>
                    Math.min(
                      MAX_POWER,
                      Number((value + POWER_STEP).toFixed(1)),
                    ),
                  )
                }
                disabled={!canShoot || power >= MAX_POWER}
                accessibilityLabel="Increase shot power"
              >
                <Text style={styles.smallControlText}>+</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.shootButton, !canShoot && styles.disabled]}
                onPress={shoot}
                disabled={!canShoot}
              >
                <Ionicons name="navigate" size={17} color="#FFFFFF" />
                <Text style={styles.shootButtonText}>Shoot</Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.turnHint}>
              {mode === "ai" && currentPlayer === 1
                ? "AI is aiming…"
                : mode === "friends-online" && !onlineTurnReady
                  ? "Syncing shot…"
                  : `Striker ${Math.round(strikerPosition)}% · Direction ${((Math.round(aimAngle) % 360) + 360) % 360}°`}
            </Text>
          </View>
        )}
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
    modeMenu: {
      flex: 1,
      justifyContent: "center",
      padding: 20,
      gap: 12,
    },
    modeMenuTitle: {
      color: theme.text,
      fontSize: 21,
      fontWeight: "800",
      textAlign: "center",
      marginBottom: 8,
    },
    modeCard: {
      minHeight: 76,
      flexDirection: "row",
      alignItems: "center",
      gap: 14,
      paddingHorizontal: 15,
      paddingVertical: 12,
      borderRadius: 16,
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.border,
    },
    modeCardText: { flex: 1, gap: 3 },
    modeCardTitle: { color: theme.text, fontSize: 15, fontWeight: "800" },
    modeCardSubtitle: { color: theme.secondaryText, fontSize: 12 },
    incomingInviteCard: {
      padding: 16,
      gap: 12,
      borderRadius: 16,
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.accent,
    },
    inviteTitle: { color: theme.text, fontSize: 15, fontWeight: "800" },
    inviteActions: { flexDirection: "row", justifyContent: "flex-end", gap: 10 },
    inviteButton: {
      minWidth: 90,
      alignItems: "center",
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 10,
    },
    declineButton: { backgroundColor: theme.border },
    acceptButton: { backgroundColor: theme.accent },
    inviteButtonText: { color: "#FFFFFF", fontSize: 13, fontWeight: "800" },
    modalOverlay: {
      flex: 1,
      justifyContent: "flex-end",
      backgroundColor: "rgba(0,0,0,0.55)",
    },
    friendSheet: {
      maxHeight: "78%",
      padding: 20,
      gap: 12,
      borderTopLeftRadius: 22,
      borderTopRightRadius: 22,
      backgroundColor: theme.background,
    },
    friendEmpty: {
      color: theme.secondaryText,
      fontSize: 13,
      textAlign: "center",
      paddingVertical: 8,
    },
    friendRow: {
      minHeight: 58,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingHorizontal: 8,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.border,
    },
    friendAvatar: {
      width: 38,
      height: 38,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 19,
      backgroundColor: theme.accent,
    },
    friendAvatarText: { color: "#FFFFFF", fontSize: 15, fontWeight: "800" },
    cancelButton: {
      alignItems: "center",
      paddingVertical: 12,
      borderRadius: 12,
      backgroundColor: theme.surface,
    },
    cancelButtonText: { color: theme.text, fontSize: 14, fontWeight: "700" },
    content: { flex: 1, padding: 18, gap: 12 },
    scoreRow: { flexDirection: "row", gap: 10 },
    scoreCard: {
      flex: 1,
      minHeight: 62,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 13,
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.border,
    },
    activeScore: { borderColor: theme.accent, borderWidth: 2 },
    playerLabel: { color: theme.secondaryText, fontSize: 11, fontWeight: "600" },
    scoreValue: { color: theme.text, fontSize: 22, fontWeight: "800" },
    instruction: {
      color: theme.secondaryText,
      fontSize: 12,
      lineHeight: 18,
      textAlign: "center",
    },
    boardFrame: {
      width: "100%",
      maxWidth: 430,
      aspectRatio: 1,
      alignSelf: "center",
      padding: 9,
      borderRadius: 20,
      backgroundColor: theme.rail,
      borderWidth: 3,
      borderColor: theme.line,
      elevation: 4,
    },
    board: {
      flex: 1,
      position: "relative",
      overflow: "hidden",
      borderRadius: 13,
      backgroundColor: theme.board,
      borderWidth: 1,
      borderColor: theme.line,
    },
    boardInner: {
      position: "absolute",
      left: "7%",
      top: "7%",
      right: "7%",
      bottom: "7%",
      borderWidth: 1,
      borderColor: theme.line,
      borderRadius: 5,
    },
    centerCircle: {
      position: "absolute",
      left: "40%",
      top: "40%",
      width: "20%",
      height: "20%",
      borderRadius: 100,
      borderWidth: 1,
      borderColor: theme.line,
    },
    centerDot: {
      position: "absolute",
      left: "49%",
      top: "49%",
      width: "2%",
      height: "2%",
      borderRadius: 100,
      backgroundColor: theme.line,
    },
    baseline: {
      position: "absolute",
      left: "22%",
      right: "22%",
      height: 1,
      backgroundColor: theme.line,
    },
    topBaseline: { top: "19%" },
    bottomBaseline: { bottom: "19%" },
    topBaselineInner: { top: "21%" },
    bottomBaselineInner: { bottom: "21%" },
    baselineMark: {
      position: "absolute",
      width: 8,
      height: 8,
      borderRadius: 4,
      borderWidth: 1,
      borderColor: theme.line,
    },
    topLeft: { left: "19%", top: "16%" },
    topRight: { right: "19%", top: "16%" },
    bottomLeft: { left: "19%", bottom: "16%" },
    bottomRight: { right: "19%", bottom: "16%" },
    aimGuide: {
      position: "absolute",
      width: "20%",
      height: 2,
      backgroundColor: theme.accent,
      opacity: 0.75,
    },
    aimArrow: {
      position: "absolute",
      alignItems: "center",
      justifyContent: "center",
    },
    pocket: {
      position: "absolute",
      width: 24,
      height: 24,
      borderRadius: 12,
      backgroundColor: theme.board,
      borderWidth: 3,
      borderColor: theme.rail,
      alignItems: "center",
      justifyContent: "center",
    },
    pocketHole: {
      width: 14,
      height: 14,
      borderRadius: 7,
      backgroundColor: theme.pocket,
    },
    piece: {
      position: "absolute",
      width: 22,
      height: 22,
      borderRadius: 11,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: "rgba(45, 28, 12, 0.45)",
      elevation: 2,
    },
    coin: { width: 18, height: 18, borderRadius: 9 },
    striker: { width: 23, height: 23, borderRadius: 12, borderWidth: 2 },
    queenDot: {
      width: 5,
      height: 5,
      borderRadius: 3,
      backgroundColor: "#FFFFFF",
    },
    strikerDot: {
      width: 7,
      height: 7,
      borderRadius: 4,
      borderWidth: 1,
      borderColor: theme.accent,
    },
    controls: { gap: 10 },
    directionRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
    },
    directionDial: {
      width: 54,
      height: 54,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 27,
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.border,
    },
    directionRing: {
      position: "absolute",
      width: 42,
      height: 42,
      borderRadius: 21,
      borderWidth: 1,
      borderColor: theme.accent,
      opacity: 0.6,
    },
    directionNeedle: {
      position: "absolute",
      width: 54,
      height: 54,
      alignItems: "center",
      justifyContent: "flex-start",
      paddingTop: 5,
    },
    directionHub: {
      width: 6,
      height: 6,
      borderRadius: 3,
      backgroundColor: theme.accent,
    },
    directionCopy: { flex: 1, gap: 1 },
    directionValue: { color: theme.text, fontSize: 15, fontWeight: "800" },
    directionHint: { color: theme.secondaryText, fontSize: 10 },
    controlRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 10,
    },
    controlButton: {
      width: 42,
      height: 40,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 12,
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.border,
    },
    controlLabel: {
      minWidth: 72,
      color: theme.text,
      fontSize: 12,
      fontWeight: "700",
      textAlign: "center",
    },
    positionValue: {
      minWidth: 42,
      color: theme.accent,
      fontSize: 12,
      fontWeight: "800",
      textAlign: "center",
    },
    smallControl: {
      width: 34,
      height: 34,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 10,
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.border,
    },
    smallControlText: { color: theme.text, fontSize: 19, fontWeight: "700" },
    powerRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    powerMeter: { flex: 1, gap: 5 },
    powerMeterLabelRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    powerLabel: { color: theme.secondaryText, fontSize: 11, fontWeight: "700" },
    powerValue: { color: theme.text, fontSize: 11, fontWeight: "800" },
    powerTrack: {
      height: 8,
      overflow: "hidden",
      borderRadius: 5,
      backgroundColor: theme.border,
    },
    powerFill: {
      height: "100%",
      borderRadius: 5,
      backgroundColor: theme.accent,
    },
    shootButton: {
      minHeight: 42,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      paddingHorizontal: 16,
      borderRadius: 12,
      backgroundColor: theme.accent,
    },
    shootButtonText: { color: "#FFFFFF", fontSize: 13, fontWeight: "800" },
    disabled: { opacity: 0.55 },
    gameOverCard: {
      alignItems: "center",
      gap: 8,
      padding: 14,
      borderRadius: 14,
      backgroundColor: theme.surface,
    },
    gameOverTitle: { color: theme.text, fontSize: 17, fontWeight: "800" },
    gameOverSubtitle: { color: theme.secondaryText, fontSize: 13 },
    turnHint: { color: theme.secondaryText, fontSize: 11, textAlign: "center" },
  });
}
