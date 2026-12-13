import React, { useEffect, useMemo, useRef, useState } from "react";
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

type Player = 0 | 1;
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
    if (piece.potted || piece.kind === "striker") continue;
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

export default function CarromGame({ onBack, onGameComplete }: Props) {
  const systemColorScheme = useColorScheme();
  const { appTheme } = useTheme();
  const isDark =
    appTheme === "system" ? systemColorScheme === "dark" : appTheme === "dark";
  const theme: ThemeColors = isDark ? themes.dark : themes.light;
  const styles = useMemo(() => createStyles(theme), [theme]);

  const [pieces, setPieces] = useState<Piece[]>(() => createPieces());
  const [currentPlayer, setCurrentPlayer] = useState<Player>(0);
  const [scores, setScores] = useState<Scores>([0, 0]);
  const [aimOffset, setAimOffset] = useState(0);
  const [power, setPower] = useState(1.7);
  const [moving, setMoving] = useState(false);
  const [gameOver, setGameOver] = useState(false);

  const piecesRef = useRef(pieces);
  const playerRef = useRef<Player>(0);
  const scoresRef = useRef<Scores>([0, 0]);
  const shotPotsRef = useRef(0);
  const completedRef = useRef(false);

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
    }, 32);

    return () => clearInterval(timer);
  }, [moving, onGameComplete]);

  const adjustAim = (delta: number) => {
    setAimOffset((value) => Math.max(-55, Math.min(55, value + delta)));
  };

  const shoot = () => {
    if (moving || gameOver) return;
    const striker = piecesRef.current.find(
      (piece) => piece.kind === "striker",
    );
    if (!striker) return;
    const angle = ((currentPlayer === 0 ? -90 : 90) + aimOffset) * (Math.PI / 180);
    const next = piecesRef.current.map((piece) =>
      piece.kind === "striker"
        ? {
            ...piece,
            potted: false,
            vx: Math.cos(angle) * power,
            vy: Math.sin(angle) * power,
          }
        : piece,
    );
    shotPotsRef.current = 0;
    piecesRef.current = next;
    setPieces(next);
    setMoving(true);
  };

  const resetGame = () => {
    const next = createPieces();
    piecesRef.current = next;
    playerRef.current = 0;
    scoresRef.current = [0, 0];
    shotPotsRef.current = 0;
    completedRef.current = false;
    setPieces(next);
    setCurrentPlayer(0);
    setScores([0, 0]);
    setAimOffset(0);
    setPower(1.7);
    setMoving(false);
    setGameOver(false);
  };

  const coinColor = (kind: PieceKind) => {
    if (kind === "light") return theme.lightCoin;
    if (kind === "dark") return theme.darkCoin;
    if (kind === "queen") return theme.queen;
    return theme.striker;
  };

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
          accessibilityLabel="Restart carrom"
        >
          <Ionicons name="refresh-outline" size={21} color={theme.text} />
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
                Player {player + 1}
                {currentPlayer === player && !gameOver ? " · Turn" : ""}
              </Text>
              <Text style={styles.scoreValue}>{scores[player as Player]}</Text>
            </View>
          ))}
        </View>

        <Text style={styles.instruction}>
          Aim with the arrows, set your power, then shoot to pocket coins.
        </Text>

        <View style={styles.boardFrame}>
          <View style={styles.board}>
            <View style={styles.boardInner} />
            <View style={[styles.baseline, styles.topBaseline]} />
            <View style={[styles.baseline, styles.bottomBaseline]} />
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
              />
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
            <Text style={styles.gameOverTitle}>Board cleared!</Text>
            <Text style={styles.gameOverSubtitle}>
              Player {scores[0] === scores[1] ? "1 and Player 2 tied" : scores[0] > scores[1] ? "1 wins" : "2 wins"}
            </Text>
            <TouchableOpacity onPress={resetGame} style={styles.shootButton}>
              <Text style={styles.shootButtonText}>Play again</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.controls}>
            <View style={styles.controlRow}>
              <TouchableOpacity
                style={styles.controlButton}
                onPress={() => adjustAim(-10)}
                disabled={moving}
                accessibilityLabel="Aim left"
              >
                <Ionicons name="arrow-undo-outline" size={19} color={theme.text} />
              </TouchableOpacity>
              <Text style={styles.controlLabel}>
                Aim {aimOffset > 0 ? "+" : ""}
                {aimOffset}°
              </Text>
              <TouchableOpacity
                style={styles.controlButton}
                onPress={() => adjustAim(10)}
                disabled={moving}
                accessibilityLabel="Aim right"
              >
                <Ionicons name="arrow-redo-outline" size={19} color={theme.text} />
              </TouchableOpacity>
            </View>

            <View style={styles.controlRow}>
              <TouchableOpacity
                style={styles.smallControl}
                onPress={() => setPower((value) => Math.max(0.8, value - 0.3))}
                disabled={moving}
              >
                <Text style={styles.smallControlText}>−</Text>
              </TouchableOpacity>
              <Text style={styles.controlLabel}>
                Power {Math.round(power * 10)}/10
              </Text>
              <TouchableOpacity
                style={styles.smallControl}
                onPress={() => setPower((value) => Math.min(3.2, value + 0.3))}
                disabled={moving}
              >
                <Text style={styles.smallControlText}>+</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.shootButton, moving && styles.disabled]}
                onPress={shoot}
                disabled={moving}
              >
                <Ionicons name="navigate" size={17} color="#FFFFFF" />
                <Text style={styles.shootButtonText}>
                  {moving ? "Moving…" : "Shoot"}
                </Text>
              </TouchableOpacity>
            </View>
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
    },
    board: {
      flex: 1,
      position: "relative",
      overflow: "hidden",
      borderRadius: 13,
      backgroundColor: theme.board,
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
    baseline: {
      position: "absolute",
      left: "22%",
      right: "22%",
      height: 1,
      backgroundColor: theme.line,
    },
    topBaseline: { top: "19%" },
    bottomBaseline: { bottom: "19%" },
    pocket: {
      position: "absolute",
      width: 22,
      height: 22,
      borderRadius: 11,
      backgroundColor: theme.pocket,
      borderWidth: 2,
      borderColor: theme.rail,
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
  });
}
