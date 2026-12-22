import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  PanResponder,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
  useColorScheme,
  useWindowDimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useAudioPlayer } from "expo-audio";
import type { Socket } from "socket.io-client";
import { ScaledText as Text } from "../ScaledText";
import { useTheme } from "../../context/ThemeContext";
import type { GameCompletionDraft } from "../../types/history";
import type { User } from "../../types/chat";
import {
  cardRankLabel,
  cardValue,
  chooseAiDiscard,
  createRummyState,
  isValidRummyHand,
  shuffleCards,
  type RummyCard,
  type RummyPlayer,
  type RummyState,
} from "./rummyRules";

type Props = {
  onBack: () => void;
  onGameComplete?: (result: GameCompletionDraft) => void;
  socket?: Socket;
  currentUser?: User;
  users?: User[];
  connected?: boolean;
  incomingInvite?: { lobbyId: string; from: string; fromName: string } | null;
  pendingInviteAction?: "accept" | "decline" | null;
  onInviteActionHandled?: () => void;
  onRespondToInvite?: (
    lobbyId: string,
    from: string,
    accept: boolean,
  ) => void;
  onClearInvite?: () => void;
};

type Mode = "ai" | "local" | "online";
type Screen = "menu" | "setup" | "lobby" | "playing" | "over";
type RoomPlayer = { id: string; name: string; handCount: number };
type Lobby = {
  lobbyId: string;
  hostId: string;
  maxPlayers: number;
  phase: "lobby" | "playing" | "finished";
  players: RoomPlayer[];
};
type OnlineSnapshot = {
  lobbyId: string;
  players: RoomPlayer[];
  stockCount: number;
  discard: RummyCard[];
  wildRank: number;
  currentPlayer: number;
  drewCard: boolean;
  winnerId?: string;
  scores?: Record<string, number>;
};
type ServerAck = { ok: boolean; error?: string; lobby?: Lobby };

const CAPACITIES = [2, 4, 6];
const CARD_RED = new Set(["♥", "♦"]);
const cardStyles = StyleSheet.create({
  handCard: { marginHorizontal: 2, width: 52, height: 76 },
  card: {
    width: 52,
    height: 76,
    borderRadius: 8,
    padding: 5,
    backgroundColor: "#FFFDF7",
    borderWidth: 1,
    borderColor: "#DDD6C8",
    elevation: 4,
  },
  redCard: { backgroundColor: "#FFFDF7" },
  blackCard: { backgroundColor: "#FFFDF7" },
  redText: { color: "#C3323A" },
  cardCorner: { color: "#202A35", fontSize: 14, fontWeight: "900" },
  cardSuit: { color: "#202A35", fontSize: 13, marginTop: -2 },
  cardCenter: {
    color: "#202A35",
    fontSize: 27,
    textAlign: "center",
    marginTop: 1,
  },
  jokerCard: { alignItems: "center", justifyContent: "center", backgroundColor: "#FFF7E5" },
  jokerMark: { color: "#A94A3B", fontSize: 30, fontWeight: "900" },
  jokerLabel: { color: "#70442F", fontSize: 7, fontWeight: "900", letterSpacing: 1 },
  selectedCard: { borderColor: "#F1C85E", borderWidth: 2, elevation: 8 },
});

function copyState(state: RummyState): RummyState {
  return {
    ...state,
    players: state.players.map((player) => ({
      ...player,
      hand: player.hand.map((card) => ({ ...card })),
    })),
    stock: state.stock.map((card) => ({ ...card })),
    discard: state.discard.map((card) => ({ ...card })),
  };
}

function isCard(value: unknown): value is RummyCard {
  if (!value || typeof value !== "object") return false;
  const card = value as Partial<RummyCard>;
  return (
    typeof card.id === "string" &&
    (card.suit === "♠" ||
      card.suit === "♥" ||
      card.suit === "♣" ||
      card.suit === "♦" ||
      card.suit === "joker") &&
    typeof card.rank === "number"
  );
}

function CardFace({
  card,
  selected,
  width = 52,
  height = 76,
}: {
  card: RummyCard;
  selected?: boolean;
  width?: number;
  height?: number;
}) {
  const padding = Math.max(2, Math.round(width * 0.1));
  if (card.printedJoker) {
    return (
      <View
        style={[
          cardStyles.card,
          cardStyles.jokerCard,
          { width, height, padding },
          selected && cardStyles.selectedCard,
        ]}
      >
        <Text style={[cardStyles.jokerMark, { fontSize: Math.max(17, width * 0.56) }]}>J</Text>
        <Text style={[cardStyles.jokerLabel, { fontSize: Math.max(5, width * 0.12) }]}>JOKER</Text>
      </View>
    );
  }
  const red = CARD_RED.has(card.suit);
  return (
    <View
      style={[
        cardStyles.card,
        { width, height, padding },
        selected && cardStyles.selectedCard,
        red ? cardStyles.redCard : cardStyles.blackCard,
      ]}
    >
      <Text style={[cardStyles.cardCorner, { fontSize: Math.max(9, width * 0.25) }, red && cardStyles.redText]}>
        {cardRankLabel(card.rank)}
      </Text>
      <Text style={[cardStyles.cardSuit, { fontSize: Math.max(8, width * 0.22) }, red && cardStyles.redText]}>{card.suit}</Text>
      <Text style={[cardStyles.cardCenter, { fontSize: Math.max(15, width * 0.54) }, red && cardStyles.redText]}>{card.suit}</Text>
    </View>
  );
}

function MovingCard({
  card,
  selected,
  disabled,
  index,
  cardWidth,
  cardHeight,
  overlap,
  onSelect,
  onDiscard,
}: {
  card: RummyCard;
  selected: boolean;
  disabled: boolean;
  index: number;
  cardWidth: number;
  cardHeight: number;
  overlap: number;
  onSelect: () => void;
  onDiscard: () => void;
}) {
  const [drag] = useState(() => new Animated.ValueXY());
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => !disabled,
        onMoveShouldSetPanResponder: (_, gesture) =>
          !disabled && (Math.abs(gesture.dx) > 5 || Math.abs(gesture.dy) > 5),
        onPanResponderMove: (_, gesture) => drag.setValue({ x: gesture.dx, y: gesture.dy }),
        onPanResponderRelease: (_, gesture) => {
          if (gesture.dy < -48) {
            Animated.timing(drag, {
              toValue: { x: gesture.dx * 0.4, y: -118 },
              duration: 130,
              useNativeDriver: true,
            }).start(() => {
              drag.setValue({ x: 0, y: 0 });
              onDiscard();
            });
            return;
          }
          if (Math.abs(gesture.dx) < 8 && Math.abs(gesture.dy) < 8) onSelect();
          Animated.spring(drag, {
            toValue: { x: 0, y: 0 },
            useNativeDriver: true,
            speed: 28,
            bounciness: 5,
          }).start();
        },
        onPanResponderTerminate: () => {
          Animated.spring(drag, {
            toValue: { x: 0, y: 0 },
            useNativeDriver: true,
          }).start();
        },
      }),
    [disabled, drag, onDiscard, onSelect],
  );
  const [entrance] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.spring(entrance, {
      toValue: 1,
      delay: Math.min(index * 24, 288),
      useNativeDriver: true,
      speed: 18,
      bounciness: 4,
    }).start();
  }, [card.id, entrance, index]);
  return (
    <Animated.View
      {...responder.panHandlers}
      style={[
        cardStyles.handCard,
        {
          width: cardWidth,
          height: cardHeight,
          marginHorizontal: 0,
          marginLeft: index === 0 ? 0 : -overlap,
          zIndex: selected ? 20 : index,
        },
        {
          opacity: entrance,
          transform: [
            { translateX: drag.x },
            { translateY: Animated.add(drag.y, entrance.interpolate({
              inputRange: [0, 1],
              outputRange: [70, selected ? -10 : 0],
            })) },
          ],
        },
      ]}
    >
      <CardFace
        card={card}
        selected={selected}
        width={cardWidth}
        height={cardHeight}
      />
    </Animated.View>
  );
}

export default function RummyGame({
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
  const { appTheme } = useTheme();
  const isDark =
    appTheme === "system" ? systemColorScheme === "dark" : appTheme === "dark";
  const theme = useMemo(() => (isDark ? palette.dark : palette.light), [isDark]);
  const styles = useMemo(() => createStyles(theme), [theme]);
  const { width } = useWindowDimensions();
  const [screen, setScreen] = useState<Screen>("menu");
  const [mode, setMode] = useState<Mode>("ai");
  const [seatCount, setSeatCount] = useState(2);
  const [localTurnReady, setLocalTurnReady] = useState(true);
  const [state, setState] = useState<RummyState | null>(null);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [busy, setBusy] = useState(false);
  const [lobby, setLobby] = useState<Lobby | null>(null);
  const [onlineHand, setOnlineHand] = useState<RummyCard[]>([]);
  const [onlineSnapshot, setOnlineSnapshot] = useState<OnlineSnapshot | null>(null);
  const [selectedFriends, setSelectedFriends] = useState<string[]>([]);
  const [winner, setWinner] = useState<{ id: string; name: string } | null>(null);
  const [discardPulse] = useState(() => new Animated.Value(1));
  const discardSound = useAudioPlayer(require("../../../assets/audio/card-drop.wav"));
  const slideSound = useAudioPlayer(require("../../../assets/audio/card-slide.wav"));
  const shuffleSound = useAudioPlayer(require("../../../assets/audio/card-shuffle.wav"));
  const onlineGameIdRef = useRef<string | null>(null);
  const aiTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const completionSentRef = useRef(false);
  const isOnline =
    mode === "online" ||
    lobby !== null ||
    onlineSnapshot !== null ||
    incomingInvite !== null;
  const onlineMeIndex =
    onlineSnapshot?.players.findIndex((player) => player.id === currentUser?.id) ?? -1;
  const myTurn = isOnline
    ? onlineSnapshot?.currentPlayer === onlineMeIndex
    : mode === "local"
      ? localTurnReady
      : state?.currentPlayer === 0;
  const activePlayers = isOnline
    ? onlineSnapshot?.players ?? []
    : state?.players.map((player) => ({
        id: player.id,
        name: player.name,
        handCount: player.hand.length,
      })) ?? [];
  const myHand = isOnline
    ? onlineHand
    : state?.players[state.currentPlayer]?.hand ?? [];
  const stockCount = isOnline ? onlineSnapshot?.stockCount ?? 0 : state?.stock.length ?? 0;
  const discardStack = isOnline
    ? onlineSnapshot?.discard ?? []
    : state?.discard ?? [];
  const topDiscard = discardStack[discardStack.length - 1];
  const drewCard = isOnline
    ? onlineSnapshot?.drewCard ?? false
    : state?.drewCard ?? false;

  const playSound = useCallback(
    (player: typeof discardSound) => {
      if (!soundEnabled) return;
      player.seekTo(0);
      player.play();
    },
    [soundEnabled],
  );

  const reset = useCallback(() => {
    if (aiTimerRef.current) clearTimeout(aiTimerRef.current);
    if (socket?.connected && (lobby?.lobbyId || onlineSnapshot?.lobbyId)) {
      socket.emit("rummy:end", {
        lobbyId: lobby?.lobbyId ?? onlineSnapshot?.lobbyId,
      });
    }
    setState(null);
    setOnlineHand([]);
    setOnlineSnapshot(null);
    setLobby(null);
    setWinner(null);
    setSelectedCardId(null);
    setMessage("");
    setScreen("menu");
    setBusy(false);
    onlineGameIdRef.current = null;
    completionSentRef.current = false;
  }, [lobby?.lobbyId, onlineSnapshot?.lobbyId, socket]);

  const finishGame = useCallback(
    (winnerPlayer: { id: string; name: string }, result: "won" | "lost") => {
      if (completionSentRef.current) return;
      completionSentRef.current = true;
      setWinner(winnerPlayer);
      setScreen("over");
      if (mode !== "online" && state) {
        const human = state.players.find((player) => player.id === currentUser?.id);
        const deadwood =
          human?.hand.reduce((total, card) => total + cardValue(card), 0) ?? 0;
        onGameComplete?.({
          gameKey: "rummy",
          score: result === "won" ? 0 : deadwood,
          result,
          details: { mode, players: state.players.length },
        });
      } else {
        onGameComplete?.({
          gameKey: "rummy",
          score: result === "won" ? 0 : 80,
          result,
          details: { mode: "online", players: onlineSnapshot?.players.length ?? 0 },
        });
      }
    },
    [currentUser?.id, mode, onGameComplete, onlineSnapshot?.players.length, state],
  );

  const startLocal = (nextMode: "ai" | "local") => {
    const players: Omit<RummyPlayer, "hand">[] = Array.from(
      { length: seatCount },
      (_, index) => {
        if (index === 0) {
          return {
            id: currentUser?.id ?? "local-player",
            name: currentUser?.name ?? "You",
          };
        }
        return nextMode === "ai"
          ? { id: `ai-${index}`, name: `AI ${index}`, isAI: true }
          : { id: `local-player-${index + 1}`, name: `Player ${index + 1}` };
      },
    );
    setMode(nextMode);
    setState(createRummyState(players));
    setLocalTurnReady(true);
    setWinner(null);
    setSelectedCardId(null);
    setMessage("");
    setScreen("playing");
    setBusy(false);
    completionSentRef.current = false;
    playSound(shuffleSound);
  };

  const setOnlineData = useCallback(
    (snapshot: OnlineSnapshot, hand: RummyCard[]) => {
      setOnlineSnapshot(snapshot);
      setOnlineHand(hand);
      if (snapshot.winnerId) {
        const winnerPlayer = snapshot.players.find(
          (player) => player.id === snapshot.winnerId,
        );
        if (winnerPlayer) {
          finishGame(
            winnerPlayer,
            winnerPlayer.id === currentUser?.id ? "won" : "lost",
          );
        }
      } else {
        setScreen("playing");
      }
    },
    [currentUser?.id, finishGame],
  );

  useEffect(() => {
    if (!socket) return;
    const onLobby = (payload: Lobby) => {
      if (payload?.lobbyId !== onlineGameIdRef.current) return;
      setLobby(payload);
      setScreen(payload.phase === "playing" ? "playing" : "lobby");
    };
    const onStarted = (payload: { snapshot?: OnlineSnapshot; hand?: RummyCard[] }) => {
      const snapshot = payload?.snapshot;
      if (!snapshot || !Array.isArray(payload.hand)) return;
      onlineGameIdRef.current = snapshot.lobbyId;
      setMode("online");
      setLobby((current) =>
        current?.lobbyId === snapshot.lobbyId
          ? { ...current, phase: "playing" }
          : current,
      );
      setOnlineData(snapshot, payload.hand.filter(isCard));
      playSound(shuffleSound);
    };
    const onState = (payload: { snapshot?: OnlineSnapshot; hand?: RummyCard[] }) => {
      if (
        !payload?.snapshot ||
        payload.snapshot.lobbyId !== onlineGameIdRef.current ||
        !Array.isArray(payload.hand)
      ) {
        return;
      }
      setOnlineData(payload.snapshot, payload.hand.filter(isCard));
    };
    const onInviteRejected = (payload: { lobbyId?: string; reason?: string }) => {
      if (payload?.lobbyId !== onlineGameIdRef.current) return;
      setMessage(payload.reason ?? "A friend could not join the table.");
    };
    const onEnded = (payload: { lobbyId?: string; reason?: string }) => {
      if (payload?.lobbyId !== onlineGameIdRef.current) return;
      setMessage(payload.reason ?? "The online table has ended.");
      setScreen("over");
    };
    socket.on("rummy:lobby", onLobby);
    socket.on("rummy:started", onStarted);
    socket.on("rummy:state", onState);
    socket.on("rummy:invite-rejected", onInviteRejected);
    socket.on("rummy:ended", onEnded);
    return () => {
      socket.off("rummy:lobby", onLobby);
      socket.off("rummy:started", onStarted);
      socket.off("rummy:state", onState);
      socket.off("rummy:invite-rejected", onInviteRejected);
      socket.off("rummy:ended", onEnded);
    };
  }, [playSound, setOnlineData, socket, shuffleSound]);

  useEffect(() => {
    if (
      !incomingInvite ||
      !pendingInviteAction ||
      !onRespondToInvite ||
      !connected
    ) {
      return;
    }
    onlineGameIdRef.current = incomingInvite.lobbyId;
    onRespondToInvite(
      incomingInvite.lobbyId,
      incomingInvite.from,
      pendingInviteAction === "accept",
    );
    onInviteActionHandled?.();
    onClearInvite?.();
  }, [
    incomingInvite,
    onClearInvite,
    onInviteActionHandled,
    onRespondToInvite,
    pendingInviteAction,
    connected,
  ]);

  useEffect(() => {
    if (!socket?.connected || !connected) return;
    socket.emit(
      "rummy:reconnect",
      undefined,
      (response: {
        ok: boolean;
        error?: string;
        lobby?: Lobby;
        snapshot?: OnlineSnapshot;
        hand?: RummyCard[];
      }) => {
        if (!response.ok || !response.lobby) return;
        onlineGameIdRef.current = response.lobby.lobbyId;
        setMode("online");
        setLobby(response.lobby);
        if (response.snapshot && Array.isArray(response.hand)) {
          setOnlineData(response.snapshot, response.hand.filter(isCard));
        } else {
          setScreen("lobby");
        }
      },
    );
  }, [connected, setOnlineData, socket]);

  useEffect(
    () => () => {
      if (aiTimerRef.current) clearTimeout(aiTimerRef.current);
    },
    [],
  );

  const createOnlineRoom = () => {
    if (!socket?.connected || !currentUser) {
      Alert.alert("Offline", "Connect to SecureChat before creating an online table.");
      return;
    }
    setBusy(true);
    setMode("online");
    socket.emit(
      "rummy:create",
      { maxPlayers: seatCount },
      (response: ServerAck) => {
        setBusy(false);
        if (!response.ok || !response.lobby) {
          Alert.alert("Could not create table", response.error ?? "Please try again.");
          return;
        }
        onlineGameIdRef.current = response.lobby.lobbyId;
        setLobby(response.lobby);
        setScreen("lobby");
      },
    );
  };

  const inviteSelectedFriends = () => {
    if (!socket?.connected || !lobby) return;
    const availableSeats = Math.max(0, lobby.maxPlayers - lobby.players.length);
    const invitees = selectedFriends.filter(
      (id) => !lobby.players.some((player) => player.id === id),
    );
    if (invitees.length === 0) {
      setMessage("Select at least one friend who is not already at the table.");
      return;
    }
    setBusy(true);
    let remaining = invitees.length;
    let sent = 0;
    let lastError = "";
    invitees.forEach((to) => {
      socket.emit(
        "rummy:invite",
        { lobbyId: lobby.lobbyId, to },
        (response: { ok: boolean; error?: string }) => {
          if (response.ok) sent += 1;
          else if (response.error) lastError = response.error;
          remaining -= 1;
          if (remaining === 0) {
            setBusy(false);
            setSelectedFriends([]);
            setMessage(
              sent > 0
                ? `Sent ${sent} invitation${sent === 1 ? "" : "s"}${availableSeats < sent ? "; only open seats can join" : ""}.`
                : lastError || "No invitations could be sent.",
            );
          }
        },
      );
    });
  };

  const startOnlineMatch = () => {
    if (!socket?.connected || !lobby) return;
    socket.emit(
      "rummy:start",
      { lobbyId: lobby.lobbyId },
      (response: ServerAck) => {
        if (!response.ok) {
          setMessage(response.error ?? "The table could not start.");
          return;
        }
        setMessage("");
      },
    );
  };

  const drawCard = (fromDiscard: boolean) => {
    if (!myTurn || drewCard) return;
    if (isOnline) {
      if (!socket?.connected || !onlineSnapshot) return;
      socket.emit(
        "rummy:draw",
        { lobbyId: onlineSnapshot.lobbyId, fromDiscard },
        (response: { ok: boolean; error?: string }) => {
          if (!response.ok) setMessage(response.error ?? "Could not draw a card.");
          else playSound(slideSound);
        },
      );
      return;
    }
    if (!state) return;
    const next = copyState(state);
    if (fromDiscard) {
      if (!next.discard.length) return;
      next.players[next.currentPlayer].hand.push(next.discard.pop()!);
    } else {
      if (!next.stock.length) {
        const top = next.discard.pop();
        next.stock = shuffleCards(next.discard);
        next.discard = top ? [top] : [];
      }
      if (!next.stock.length) {
        setMessage("No cards are left to draw. Start a new round.");
        return;
      }
      next.players[next.currentPlayer].hand.push(next.stock.pop()!);
    }
    next.drewCard = true;
    setState(next);
    setSelectedCardId(null);
    setMessage("");
    playSound(slideSound);
  };

  const discardCard = (cardId: string) => {
    if (!myTurn || !drewCard) return;
    if (isOnline) {
      if (!socket?.connected || !onlineSnapshot) return;
      socket.emit(
        "rummy:discard",
        { lobbyId: onlineSnapshot.lobbyId, cardId },
        (response: { ok: boolean; error?: string }) => {
          if (!response.ok) setMessage(response.error ?? "Could not discard that card.");
          else {
            setSelectedCardId(null);
            playSound(discardSound);
          }
        },
      );
      return;
    }
    if (!state) return;
    const next = copyState(state);
    const player = next.players[next.currentPlayer];
    const cardIndex = player.hand.findIndex((card) => card.id === cardId);
    if (cardIndex < 0) return;
    const [card] = player.hand.splice(cardIndex, 1);
    next.discard.push(card);
    next.currentPlayer = (next.currentPlayer + 1) % next.players.length;
    next.drewCard = false;
    setState(next);
    if (mode === "local") setLocalTurnReady(false);
    setSelectedCardId(null);
    setMessage("");
    Animated.sequence([
      Animated.spring(discardPulse, { toValue: 1.15, useNativeDriver: true }),
      Animated.spring(discardPulse, { toValue: 1, useNativeDriver: true }),
    ]).start();
    playSound(discardSound);
  };

  const declare = (discardId: string) => {
    if (!myTurn || !drewCard) return;
    if (isOnline) {
      if (!socket?.connected || !onlineSnapshot) return;
      socket.emit(
        "rummy:declare",
        { lobbyId: onlineSnapshot.lobbyId, discardId },
        (response: { ok: boolean; error?: string }) => {
          if (!response.ok) setMessage(response.error ?? "That hand is not a valid declaration.");
          else playSound(discardSound);
        },
      );
      return;
    }
    if (!state) return;
    const player = state.players[state.currentPlayer];
    const remaining = player.hand.filter((card) => card.id !== discardId);
    if (remaining.length !== 13 || !isValidRummyHand(remaining, state.wildRank)) {
      setMessage("A valid declaration needs two sequences, including one pure sequence.");
      return;
    }
    const next = copyState(state);
    next.players[next.currentPlayer].hand = remaining;
    next.discard.push(player.hand.find((card) => card.id === discardId)!);
    next.winnerId = player.id;
    setState(next);
    finishGame(
      { id: player.id, name: player.name },
      player.id === currentUser?.id ? "won" : "lost",
    );
    playSound(discardSound);
  };

  const selectedCard = myHand.find((card) => card.id === selectedCardId);

  const aiTurn = useCallback(() => {
    if (mode !== "ai" || !state || state.currentPlayer === 0 || screen !== "playing") {
      return;
    }
    aiTimerRef.current = setTimeout(() => {
      const next = copyState(state);
      const player = next.players[next.currentPlayer];
      if (!next.drewCard) {
        const top = next.discard[next.discard.length - 1];
        const wantsDiscard =
          top &&
          player.hand.some(
            (card) =>
              card.suit === top.suit &&
              Math.abs(card.rank - top.rank) <= 2,
          );
        if (wantsDiscard && next.discard.length > 1) {
          player.hand.push(next.discard.pop()!);
        } else {
          if (next.stock.length === 0) {
            const kept = next.discard.pop();
            next.stock = shuffleCards(next.discard);
            next.discard = kept ? [kept] : [];
          }
          if (!next.stock.length) return;
          player.hand.push(next.stock.pop()!);
        }
        next.drewCard = true;
        playSound(slideSound);
      }
      const hand = next.players[next.currentPlayer].hand;
      const declaration = hand.find((card) =>
        isValidRummyHand(hand.filter((item) => item.id !== card.id), next.wildRank),
      );
      if (declaration) {
        next.players[next.currentPlayer].hand = hand.filter(
          (card) => card.id !== declaration.id,
        );
        next.discard.push(declaration);
        next.winnerId = player.id;
        setState(next);
        finishGame({ id: player.id, name: player.name }, "lost");
        return;
      }
      const discard = chooseAiDiscard(hand, next.wildRank);
      const index = hand.findIndex((card) => card.id === discard.id);
      if (index >= 0) next.discard.push(hand.splice(index, 1)[0]);
      next.drewCard = false;
      next.currentPlayer = (next.currentPlayer + 1) % next.players.length;
      setState(next);
      playSound(discardSound);
    }, 650);
  }, [discardSound, finishGame, mode, playSound, screen, slideSound, state]);

  useEffect(() => {
    aiTurn();
    return () => {
      if (aiTimerRef.current) clearTimeout(aiTimerRef.current);
    };
  }, [aiTurn]);

  const playerName = activePlayers[isOnline ? onlineSnapshot?.currentPlayer ?? 0 : state?.currentPlayer ?? 0]?.name;
  const currentUserId = currentUser?.id;
  const friendList = users.filter(
    (user) =>
      user.id !== currentUserId &&
      !lobby?.players.some((player) => player.id === user.id),
  );
  const currentHand = myHand;
  const handWidth = Math.max(220, width - 24);
  const cardWidth = Math.min(48, Math.max(30, Math.floor(handWidth / 13 + 12)));
  const cardStep = (handWidth - cardWidth) / 12;
  const cardOverlap = cardWidth - cardStep;
  const cardHeight = Math.round(cardWidth * 1.46);

  if (screen === "menu" || screen === "setup") {
    return (
      <SafeAreaView style={styles.safe} edges={["top", "left", "right", "bottom"]}>
        <View style={styles.header}>
          <TouchableOpacity onPress={onBack} style={styles.iconButton}>
            <Ionicons name="arrow-back" size={22} color={theme.text} />
          </TouchableOpacity>
          <View style={styles.titleWrap}>
            <Text style={styles.title}>Rummy</Text>
            <Text style={styles.subtitle}>Classic 13-card Indian Rummy</Text>
          </View>
          <TouchableOpacity
            onPress={() => setSoundEnabled((enabled) => !enabled)}
            style={styles.iconButton}
            accessibilityLabel={soundEnabled ? "Mute card sounds" : "Enable card sounds"}
          >
            <Ionicons
              name={soundEnabled ? "volume-high-outline" : "volume-mute-outline"}
              size={21}
              color={theme.text}
            />
          </TouchableOpacity>
        </View>
        <ScrollView contentContainerStyle={styles.menuContent}>
          <View style={styles.hero}>
            <View style={styles.heroDeck}>
              <View style={[styles.heroCard, styles.heroCardBack]}>
                <Text style={styles.heroBackMark}>✦</Text>
              </View>
              <View style={[styles.heroCard, styles.heroCardFace]}>
                <Text style={styles.heroRank}>A</Text>
                <Text style={styles.heroSuit}>♠</Text>
              </View>
              <View style={[styles.heroCard, styles.heroCardRed]}>
                <Text style={styles.heroRankRed}>K</Text>
                <Text style={styles.heroSuitRed}>♥</Text>
              </View>
            </View>
            <Text style={styles.heroTitle}>Your table is ready</Text>
            <Text style={styles.heroText}>
              Build sequences, protect your jokers, and declare a valid hand.
            </Text>
            <View style={styles.rulePills}>
              <Text style={styles.rulePill}>13 cards</Text>
              <Text style={styles.rulePill}>2 sequences</Text>
              <Text style={styles.rulePill}>1 pure sequence</Text>
            </View>
          </View>

          <Text style={styles.sectionTitle}>Choose your table</Text>
          <View style={styles.modeList}>
            <ModeButton
              icon="sparkles-outline"
              title="Play vs AI"
              subtitle="Challenge smart computer opponents"
              onPress={() => {
                setMode("ai");
                setScreen("setup");
              }}
              styles={styles}
              theme={theme}
            />
            <ModeButton
              icon="people-outline"
              title="Pass & Play"
              subtitle="Take turns on one device"
              onPress={() => {
                setMode("local");
                setScreen("setup");
              }}
              styles={styles}
              theme={theme}
            />
            <ModeButton
              icon="globe-outline"
              title="Play online"
              subtitle="Create a private table and invite friends"
              onPress={() => {
                setMode("online");
                setScreen("setup");
              }}
              styles={styles}
              theme={theme}
            />
          </View>
          <TouchableOpacity
            style={styles.backToGames}
            onPress={onBack}
            accessibilityRole="button"
          >
            <Text style={styles.backToGamesText}>Back to Games</Text>
          </TouchableOpacity>
        </ScrollView>

        {screen === "setup" && (
          <View style={styles.modalScrim}>
            <View style={styles.setupSheet}>
              <View style={styles.sheetHandle} />
              <Text style={styles.setupTitle}>
                {mode === "ai"
                  ? "Choose AI table size"
                  : mode === "local"
                    ? "Choose players"
                    : "Create private table"}
              </Text>
              <Text style={styles.setupSubtitle}>
                {mode === "online"
                  ? "You can invite friends after the table is created."
                  : "Players receive 13 cards each."}
              </Text>
              <View style={styles.seatOptions}>
                {CAPACITIES.map((count) => (
                  <TouchableOpacity
                    key={count}
                    onPress={() => setSeatCount(count)}
                    style={[
                      styles.seatOption,
                      seatCount === count && styles.seatOptionSelected,
                    ]}
                  >
                    <Text
                      style={[
                        styles.seatCount,
                        seatCount === count && styles.seatSelectedText,
                      ]}
                    >
                      {count}
                    </Text>
                    <Text
                      style={[
                        styles.seatLabel,
                        seatCount === count && styles.seatSelectedText,
                      ]}
                    >
                      players
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              <TouchableOpacity
                style={styles.primaryButton}
                onPress={() => {
                  if (mode === "online") createOnlineRoom();
                  else startLocal(mode);
                }}
                disabled={busy}
              >
                {busy ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <>
                    <Ionicons
                      name={mode === "online" ? "add-circle-outline" : "play"}
                      size={18}
                      color="#FFFFFF"
                    />
                    <Text style={styles.primaryButtonText}>
                      {mode === "online" ? "Create Table" : "Deal Cards"}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.cancelButton}
                onPress={() => setScreen("menu")}
              >
                <Text style={styles.cancelText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
        {incomingInvite && !pendingInviteAction && (
          <View style={styles.modalScrim}>
            <View style={styles.invitePromptCard}>
              <View style={styles.invitePromptIcon}>
                <Ionicons name="card" size={27} color={theme.accent} />
              </View>
              <Text style={styles.setupTitle}>Rummy invitation</Text>
              <Text style={styles.invitePromptText}>
                {incomingInvite.fromName} invited you to join a private table.
              </Text>
              <TouchableOpacity
                style={styles.primaryButton}
                disabled={!connected}
                onPress={() => {
                  onRespondToInvite?.(
                    incomingInvite.lobbyId,
                    incomingInvite.from,
                    true,
                  );
                  setMode("online");
                  onClearInvite?.();
                }}
              >
                <Ionicons name="checkmark" size={18} color="#FFFFFF" />
                <Text style={styles.primaryButtonText}>Accept & Join</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.cancelButton}
                onPress={() => {
                  onRespondToInvite?.(
                    incomingInvite.lobbyId,
                    incomingInvite.from,
                    false,
                  );
                  onClearInvite?.();
                }}
              >
                <Text style={styles.cancelText}>Decline</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </SafeAreaView>
    );
  }

  if (screen === "lobby" && lobby) {
    const openSeats = Math.max(0, lobby.maxPlayers - lobby.players.length);
    const isHost = lobby.hostId === currentUser?.id;
    return (
      <SafeAreaView style={styles.safe} edges={["top", "left", "right", "bottom"]}>
        <View style={styles.header}>
          <TouchableOpacity onPress={reset} style={styles.iconButton}>
            <Ionicons name="arrow-back" size={22} color={theme.text} />
          </TouchableOpacity>
          <View style={styles.titleWrap}>
            <Text style={styles.title}>Friends table</Text>
            <Text style={styles.subtitle}>
              {lobby.players.length}/{lobby.maxPlayers} players
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => {
              setSoundEnabled((enabled) => !enabled);
              playSound(slideSound);
            }}
            style={styles.iconButton}
          >
            <Ionicons name="volume-high-outline" size={20} color={theme.text} />
          </TouchableOpacity>
        </View>
        <ScrollView contentContainerStyle={styles.lobbyContent}>
          <View style={styles.lobbyStatus}>
            <View style={styles.onlineDot} />
            <Text style={styles.lobbyStatusText}>
              {connected ? "Connected · waiting for players" : "Reconnecting to table…"}
            </Text>
          </View>
          <View style={styles.lobbyPlayers}>
            {Array.from({ length: lobby.maxPlayers }, (_, index) => {
              const player = lobby.players[index];
              return (
                <View key={player?.id ?? `open-${index}`} style={styles.lobbySeat}>
                  <View style={styles.seatAvatar}>
                    <Ionicons
                      name={player ? "person" : "person-add-outline"}
                      size={20}
                      color={player ? theme.accent : theme.muted}
                    />
                  </View>
                  <Text style={styles.lobbyPlayerName}>
                    {player?.name ?? "Open seat"}
                  </Text>
                  {player?.id === lobby.hostId && (
                    <Text style={styles.hostLabel}>HOST</Text>
                  )}
                </View>
              );
            })}
          </View>
          {isHost && openSeats > 0 && (
            <View style={styles.invitePanel}>
              <Text style={styles.sectionTitle}>Invite friends</Text>
              <Text style={styles.inviteHint}>
                Send as many invites as you like; only {openSeats} open seat
                {openSeats === 1 ? "" : "s"} can be accepted.
              </Text>
              {friendList.length === 0 ? (
                <Text style={styles.emptyText}>No friends are available to invite.</Text>
              ) : (
                friendList.map((friend) => {
                  const selected = selectedFriends.includes(friend.id);
                  return (
                    <TouchableOpacity
                      key={friend.id}
                      onPress={() =>
                        setSelectedFriends((ids) =>
                          selected
                            ? ids.filter((id) => id !== friend.id)
                            : [...ids, friend.id],
                        )
                      }
                      style={styles.friendRow}
                    >
                      <View style={styles.friendAvatar}>
                        <Text style={styles.friendAvatarText}>
                          {(friend.name || "?").slice(0, 1).toUpperCase()}
                        </Text>
                      </View>
                      <Text style={styles.friendName}>{friend.name}</Text>
                      <Ionicons
                        name={selected ? "checkbox" : "square-outline"}
                        size={22}
                        color={selected ? theme.accent : theme.muted}
                      />
                    </TouchableOpacity>
                  );
                })
              )}
              <TouchableOpacity
                style={[
                  styles.secondaryButton,
                  (busy || !connected) && styles.buttonDisabled,
                ]}
                onPress={inviteSelectedFriends}
                disabled={busy || selectedFriends.length === 0 || !connected}
              >
                <Ionicons name="paper-plane-outline" size={17} color={theme.accent} />
                <Text style={styles.secondaryButtonText}>Send invitations</Text>
              </TouchableOpacity>
            </View>
          )}
          {message ? <Text style={styles.noticeText}>{message}</Text> : null}
          {isHost ? (
            <TouchableOpacity
              style={[
                styles.primaryButton,
                (lobby.players.length < 2 || !connected) && styles.buttonDisabled,
              ]}
              onPress={startOnlineMatch}
              disabled={lobby.players.length < 2 || !connected}
            >
              <Ionicons name="play" size={18} color="#FFFFFF" />
              <Text style={styles.primaryButtonText}>
                Deal {lobby.players.length >= 2 ? `· ${lobby.players.length} players` : "· Need 2"}
              </Text>
            </TouchableOpacity>
          ) : (
            <View style={styles.waitingCard}>
              <ActivityIndicator color={theme.accent} />
              <Text style={styles.waitingText}>Waiting for the host to deal…</Text>
            </View>
          )}
        </ScrollView>
      </SafeAreaView>
    );
  }

  if (screen === "over") {
    return (
      <SafeAreaView style={styles.safe} edges={["top", "left", "right", "bottom"]}>
        <View style={styles.header}>
          <TouchableOpacity onPress={reset} style={styles.iconButton}>
            <Ionicons name="arrow-back" size={22} color={theme.text} />
          </TouchableOpacity>
          <Text style={styles.title}>Round complete</Text>
          <View style={styles.iconButton} />
        </View>
        <View style={styles.resultContent}>
          <View style={styles.resultIcon}>
            <Ionicons
              name={winner?.id === currentUser?.id ? "trophy" : "sparkles"}
              size={34}
              color="#F6C453"
            />
          </View>
          <Text style={styles.resultTitle}>
            {winner?.id === currentUser?.id ? "Rummy!" : `${winner?.name ?? "A player"} declared`}
          </Text>
          <Text style={styles.resultText}>
            {winner?.id === currentUser?.id
              ? "You made a valid hand with two sequences and a pure sequence."
              : "The round is over. Sharpen your sequences and try again."}
          </Text>
          {message ? <Text style={styles.noticeText}>{message}</Text> : null}
          <TouchableOpacity style={styles.primaryButton} onPress={reset}>
            <Ionicons name="refresh" size={18} color="#FFFFFF" />
            <Text style={styles.primaryButtonText}>New table</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.cancelButton} onPress={onBack}>
            <Text style={styles.cancelText}>Back to Games</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const currentPlayerIndex = isOnline
    ? onlineSnapshot?.currentPlayer ?? 0
    : state?.currentPlayer ?? 0;
  const visiblePlayers = activePlayers.filter(
    (_, index) => index !== (isOnline ? onlineMeIndex : currentPlayerIndex),
  );
  const validDeclaration =
    drewCard &&
    !!selectedCard &&
    isValidRummyHand(
      currentHand.filter((card) => card.id !== selectedCard.id),
      isOnline ? onlineSnapshot?.wildRank ?? 1 : state?.wildRank ?? 1,
    );

  return (
    <SafeAreaView style={styles.safe} edges={["top", "left", "right", "bottom"]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={reset} style={styles.iconButton}>
          <Ionicons name="arrow-back" size={22} color={theme.text} />
        </TouchableOpacity>
        <View style={styles.titleWrap}>
          <Text style={styles.title}>Rummy</Text>
          <Text style={styles.subtitle}>
            {isOnline ? "Online friends" : mode === "ai" ? "vs AI" : "Pass & Play"}
          </Text>
        </View>
        <TouchableOpacity
          onPress={() => setSoundEnabled((enabled) => !enabled)}
          style={styles.iconButton}
          accessibilityLabel={soundEnabled ? "Mute card sounds" : "Enable card sounds"}
        >
          <Ionicons
            name={soundEnabled ? "volume-high-outline" : "volume-mute-outline"}
            size={20}
            color={theme.text}
          />
        </TouchableOpacity>
      </View>
      <View style={styles.tableOuter}>
        <View style={styles.table}>
          <View style={styles.tableHeader}>
            <View style={styles.tableBadge}>
              <Text style={styles.tableBadgeText}>WILD · {cardRankLabel(isOnline ? onlineSnapshot?.wildRank ?? 1 : state?.wildRank ?? 1)}</Text>
            </View>
            <Text style={styles.roundLabel}>
              {isOnline ? `${activePlayers.length} at table` : `${activePlayers.length} players`}
            </Text>
          </View>
          <View style={styles.opponents}>
            {visiblePlayers.map((player) => (
              <View key={player.id} style={styles.opponent}>
                <View style={styles.opponentAvatar}>
                  <Text style={styles.opponentInitial}>
                    {player.name.slice(0, 1).toUpperCase()}
                  </Text>
                </View>
                <Text style={styles.opponentName} numberOfLines={1}>
                  {player.name}
                </Text>
                <View style={styles.backCards}>
                  <View style={[styles.miniBack, { left: 0 }]} />
                  <View style={[styles.miniBack, { left: 6 }]} />
                  <View style={[styles.miniBack, { left: 12 }]} />
                </View>
                <Text style={styles.handCount}>{player.handCount}</Text>
              </View>
            ))}
          </View>
          <View style={styles.piles}>
            <TouchableOpacity
              onPress={() => drawCard(false)}
              disabled={!myTurn || drewCard || stockCount === 0}
              style={styles.pileButton}
              accessibilityLabel={`Draw from stock, ${stockCount} cards remaining`}
            >
              <View style={styles.cardBack}>
                <View style={styles.cardBackPattern}>
                  <Text style={styles.cardBackMark}>✦</Text>
                </View>
              </View>
              <Text style={styles.pileLabel}>STOCK</Text>
              <Text style={styles.pileCount}>{stockCount}</Text>
            </TouchableOpacity>
            <View style={styles.tableCenter}>
              <Ionicons name="sparkles" size={15} color="#F6D779" />
              <Text style={styles.centerLabel}>
                {drewCard ? "Choose a card to discard" : `${playerName ?? "Player"}'s turn`}
              </Text>
              <Text style={styles.centerSubLabel}>
                {myTurn
                  ? drewCard
                    ? "Drag a card up or tap Discard"
                    : "Draw from either pile"
                  : "Waiting for their move"}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => drawCard(true)}
              disabled={!myTurn || drewCard || !topDiscard}
              style={styles.pileButton}
              accessibilityLabel="Draw the top discard"
            >
              <Animated.View style={{ transform: [{ scale: discardPulse }] }}>
                {topDiscard ? (
                  <CardFace card={topDiscard} />
                ) : (
                  <View style={[styles.card, styles.emptyCard]}>
                    <Ionicons name="add" size={25} color={theme.muted} />
                  </View>
                )}
              </Animated.View>
              <Text style={styles.pileLabel}>DISCARD</Text>
              <Text style={styles.pileCount}>{discardStack.length}</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.bottomRow}>
            <View style={styles.turnIndicator}>
              <View style={[styles.onlineDot, !myTurn && styles.dotMuted]} />
              <Text style={styles.turnText}>
                {myTurn ? "Your turn" : `${playerName ?? "Player"} is playing`}
              </Text>
            </View>
            <Text style={styles.drawHint}>
              {drewCard ? `${currentHand.length} cards · select one` : "Pick a pile to draw"}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.handArea}>
        <View style={styles.handHeader}>
          <View>
            <Text style={styles.handTitle}>
              {mode === "local" ? playerName ?? "Player hand" : "Your hand"}
            </Text>
            <Text style={styles.handSubtitle}>{currentHand.length} cards · drag up to discard</Text>
          </View>
          <View style={styles.handBadge}>
            <Text style={styles.handBadgeText}>
              {currentHand.filter((card) => card.suit === "joker" || card.rank === (isOnline ? onlineSnapshot?.wildRank : state?.wildRank)).length} jokers
            </Text>
          </View>
        </View>
        <ScrollView
          style={{ alignSelf: "center" }}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[
            styles.handCards,
            { width: handWidth, paddingHorizontal: 0 },
          ]}
        >
          {currentHand.map((card, index) => (
            <MovingCard
              key={`${card.id}-${index}`}
              card={card}
              selected={selectedCardId === card.id}
              disabled={!myTurn || !drewCard}
              index={index}
              cardWidth={cardWidth}
              cardHeight={cardHeight}
              overlap={cardOverlap}
              onSelect={() => setSelectedCardId(card.id)}
              onDiscard={() => discardCard(card.id)}
            />
          ))}
        </ScrollView>
        <View style={styles.actionRow}>
          {message ? (
            <Text style={styles.inlineNotice} numberOfLines={2}>
              {message}
            </Text>
          ) : (
            <Text style={styles.instruction}>
              {drewCard
                ? "Tap a card to select it, or drag it upward to discard"
                : "A pure sequence has no joker"}
            </Text>
          )}
          <TouchableOpacity
            onPress={() => selectedCard && discardCard(selectedCard.id)}
            disabled={!selectedCard || !myTurn || !drewCard}
            style={[
              styles.discardButton,
              (!selectedCard || !myTurn || !drewCard) && styles.buttonDisabled,
            ]}
          >
            <Ionicons name="arrow-up" size={16} color="#FFFFFF" />
            <Text style={styles.discardButtonText}>Discard</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => selectedCard && declare(selectedCard.id)}
            disabled={!validDeclaration}
            style={[
              styles.declareButton,
              !validDeclaration && styles.buttonDisabled,
            ]}
          >
            <Text style={styles.declareButtonText}>Declare</Text>
          </TouchableOpacity>
        </View>
      </View>
      {mode === "local" && !myTurn && (
        <View style={styles.passOverlay}>
          <View style={styles.passCard}>
            <Ionicons name="hand-left-outline" size={28} color={theme.accent} />
            <Text style={styles.passTitle}>Pass to {playerName}</Text>
            <Text style={styles.passSubtitle}>Keep your hand private from other players.</Text>
            <TouchableOpacity
              style={styles.primaryButton}
              onPress={() => {
                setLocalTurnReady(true);
                setMessage("");
              }}
            >
              <Text style={styles.primaryButtonText}>Ready</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}

function ModeButton({
  icon,
  title,
  subtitle,
  onPress,
  styles,
  theme,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle: string;
  onPress: () => void;
  styles: ReturnType<typeof createStyles>;
  theme: typeof palette.light;
}) {
  return (
    <TouchableOpacity style={styles.modeButton} onPress={onPress}>
      <View style={styles.modeIcon}>
        <Ionicons name={icon} size={22} color={theme.accent} />
      </View>
      <View style={styles.modeText}>
        <Text style={styles.modeTitle}>{title}</Text>
        <Text style={styles.modeSubtitle}>{subtitle}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={theme.muted} />
    </TouchableOpacity>
  );
}

const palette = {
  light: {
    background: "#F5F7F2",
    surface: "#FFFFFF",
    text: "#173B29",
    muted: "#718078",
    accent: "#147A4B",
    border: "#E0E7DF",
    felt: "#125B3A",
    feltLight: "#176B45",
    rail: "#754927",
    gold: "#E8BC62",
  },
  dark: {
    background: "#0D1711",
    surface: "#15231A",
    text: "#E8F2EB",
    muted: "#A4B3A8",
    accent: "#63D995",
    border: "#2B3A30",
    felt: "#0F4E32",
    feltLight: "#145F3C",
    rail: "#513923",
    gold: "#E8BC62",
  },
};

function createStyles(theme: typeof palette.light) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: theme.background },
    header: {
      minHeight: 62,
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 14,
      gap: 10,
    },
    iconButton: {
      width: 40,
      height: 40,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 20,
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.border,
    },
    titleWrap: { flex: 1 },
    title: { color: theme.text, fontSize: 20, fontWeight: "800" },
    subtitle: { color: theme.muted, fontSize: 11, marginTop: 1 },
    menuContent: { padding: 18, paddingBottom: 34 },
    hero: {
      alignItems: "center",
      backgroundColor: theme.felt,
      borderRadius: 24,
      padding: 22,
      marginBottom: 24,
      overflow: "hidden",
    },
    heroDeck: { height: 118, width: 180, alignItems: "center", justifyContent: "center" },
    heroCard: {
      position: "absolute",
      width: 70,
      height: 102,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: "rgba(255,255,255,0.28)",
      padding: 8,
      backgroundColor: "#FFFFFF",
      elevation: 5,
    },
    heroCardBack: {
      backgroundColor: "#C24D38",
      transform: [{ rotate: "-16deg" }, { translateX: -38 }, { translateY: 4 }],
      alignItems: "center",
      justifyContent: "center",
    },
    heroCardFace: { transform: [{ rotate: "-4deg" }, { translateY: -5 }] },
    heroCardRed: {
      transform: [{ rotate: "12deg" }, { translateX: 38 }, { translateY: 4 }],
    },
    heroBackMark: { fontSize: 30, color: "#F6DDBA" },
    heroRank: { color: "#1E293B", fontSize: 22, fontWeight: "900" },
    heroSuit: { color: "#1E293B", fontSize: 38, alignSelf: "center" },
    heroRankRed: { color: "#C3323A", fontSize: 22, fontWeight: "900" },
    heroSuitRed: { color: "#C3323A", fontSize: 38, alignSelf: "center" },
    heroTitle: { color: "#FFFFFF", fontSize: 21, fontWeight: "800", marginTop: 10 },
    heroText: {
      color: "rgba(255,255,255,0.78)",
      textAlign: "center",
      fontSize: 13,
      lineHeight: 19,
      marginTop: 7,
      maxWidth: 280,
    },
    rulePills: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 7, marginTop: 16 },
    rulePill: {
      color: "#FFF7DF",
      backgroundColor: "rgba(255,255,255,0.12)",
      overflow: "hidden",
      borderRadius: 14,
      paddingHorizontal: 10,
      paddingVertical: 6,
      fontSize: 10,
      fontWeight: "700",
    },
    sectionTitle: { color: theme.text, fontSize: 15, fontWeight: "800", marginBottom: 10 },
    modeList: { gap: 10 },
    modeButton: {
      minHeight: 76,
      paddingHorizontal: 13,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 18,
    },
    modeIcon: {
      width: 44,
      height: 44,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 14,
      backgroundColor: theme.accent + "18",
    },
    modeText: { flex: 1 },
    modeTitle: { color: theme.text, fontSize: 14, fontWeight: "800" },
    modeSubtitle: { color: theme.muted, fontSize: 11, marginTop: 3 },
    backToGames: { alignSelf: "center", padding: 15, marginTop: 8 },
    backToGamesText: { color: theme.accent, fontSize: 13, fontWeight: "700" },
    modalScrim: {
      ...StyleSheet.absoluteFill,
      justifyContent: "flex-end",
      backgroundColor: "rgba(0,0,0,0.48)",
    },
    setupSheet: {
      backgroundColor: theme.surface,
      borderTopLeftRadius: 28,
      borderTopRightRadius: 28,
      paddingHorizontal: 22,
      paddingTop: 12,
      paddingBottom: 28,
    },
    sheetHandle: {
      width: 40,
      height: 4,
      borderRadius: 2,
      alignSelf: "center",
      backgroundColor: theme.border,
      marginBottom: 18,
    },
    setupTitle: { color: theme.text, fontSize: 19, fontWeight: "800" },
    setupSubtitle: { color: theme.muted, fontSize: 12, marginTop: 5 },
    invitePromptCard: {
      width: "100%",
      maxWidth: 350,
      alignSelf: "center",
      padding: 22,
      borderRadius: 24,
      backgroundColor: theme.surface,
      gap: 12,
    },
    invitePromptIcon: {
      width: 54,
      height: 54,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 18,
      backgroundColor: theme.accent + "18",
      alignSelf: "center",
    },
    invitePromptText: { color: theme.muted, fontSize: 13, lineHeight: 19, textAlign: "center", marginBottom: 5 },
    seatOptions: { flexDirection: "row", gap: 10, marginVertical: 18 },
    seatOption: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      minHeight: 68,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.background,
    },
    seatOptionSelected: { backgroundColor: theme.accent, borderColor: theme.accent },
    seatCount: { color: theme.text, fontSize: 20, fontWeight: "900" },
    seatLabel: { color: theme.muted, fontSize: 10, marginTop: 1 },
    seatSelectedText: { color: "#FFFFFF" },
    primaryButton: {
      minHeight: 48,
      paddingHorizontal: 18,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      backgroundColor: theme.accent,
      borderRadius: 15,
    },
    primaryButtonText: { color: "#FFFFFF", fontSize: 14, fontWeight: "800" },
    cancelButton: { alignItems: "center", paddingVertical: 14 },
    cancelText: { color: theme.muted, fontSize: 13, fontWeight: "700" },
    lobbyContent: { padding: 18, paddingBottom: 30 },
    lobbyStatus: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 15 },
    onlineDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: "#37C782" },
    lobbyStatusText: { color: theme.muted, fontSize: 12 },
    lobbyPlayers: { gap: 9, marginBottom: 20 },
    lobbySeat: {
      minHeight: 60,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingHorizontal: 13,
      backgroundColor: theme.surface,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: theme.border,
    },
    seatAvatar: {
      width: 36,
      height: 36,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 18,
      backgroundColor: theme.accent + "18",
    },
    lobbyPlayerName: { flex: 1, color: theme.text, fontSize: 13, fontWeight: "700" },
    hostLabel: { color: theme.accent, fontSize: 9, fontWeight: "900" },
    invitePanel: {
      padding: 15,
      borderRadius: 18,
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.border,
      marginBottom: 18,
    },
    inviteHint: { color: theme.muted, fontSize: 11, lineHeight: 16, marginTop: -4, marginBottom: 10 },
    friendRow: {
      minHeight: 48,
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
    },
    friendAvatar: {
      width: 30,
      height: 30,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 15,
      backgroundColor: theme.accent + "20",
    },
    friendAvatarText: { color: theme.accent, fontSize: 12, fontWeight: "800" },
    friendName: { flex: 1, color: theme.text, fontSize: 13, fontWeight: "600" },
    secondaryButton: {
      minHeight: 42,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 7,
      borderWidth: 1,
      borderColor: theme.accent,
      borderRadius: 13,
      marginTop: 10,
    },
    secondaryButtonText: { color: theme.accent, fontSize: 12, fontWeight: "800" },
    emptyText: { color: theme.muted, fontSize: 12, marginBottom: 8 },
    noticeText: { color: theme.accent, fontSize: 12, lineHeight: 18, marginVertical: 10 },
    waitingCard: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 10,
      padding: 18,
    },
    waitingText: { color: theme.muted, fontSize: 13 },
    tableOuter: {
      flex: 1,
      marginHorizontal: 12,
      marginBottom: 10,
      padding: 6,
      backgroundColor: theme.rail,
      borderRadius: 27,
      borderWidth: 2,
      borderColor: theme.gold,
      minHeight: 250,
    },
    table: {
      flex: 1,
      borderRadius: 22,
      backgroundColor: theme.felt,
      padding: 13,
      overflow: "hidden",
    },
    tableHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    tableBadge: {
      paddingHorizontal: 10,
      paddingVertical: 5,
      backgroundColor: "rgba(0,0,0,0.18)",
      borderRadius: 12,
    },
    tableBadgeText: { color: "#F8E8B8", fontSize: 10, fontWeight: "900", letterSpacing: 0.6 },
    roundLabel: { color: "rgba(255,255,255,0.75)", fontSize: 10, fontWeight: "600" },
    opponents: { flexDirection: "row", justifyContent: "center", gap: 8, flexWrap: "wrap", marginTop: 12 },
    opponent: {
      minWidth: 76,
      alignItems: "center",
      paddingHorizontal: 8,
      paddingVertical: 7,
      borderRadius: 14,
      backgroundColor: "rgba(0,0,0,0.15)",
    },
    opponentAvatar: {
      width: 28,
      height: 28,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 14,
      backgroundColor: "#F5E9CE",
    },
    opponentInitial: { color: "#69442C", fontSize: 12, fontWeight: "900" },
    opponentName: { color: "#FFFFFF", fontSize: 10, fontWeight: "700", maxWidth: 72, marginTop: 3 },
    backCards: { height: 18, width: 40, marginTop: 3, position: "relative" },
    miniBack: {
      position: "absolute",
      width: 13,
      height: 18,
      borderRadius: 3,
      borderWidth: 1,
      borderColor: "#F3D69E",
      backgroundColor: "#A94435",
      top: 0,
    },
    handCount: { color: "#EEDCA9", fontSize: 9, fontWeight: "800", marginTop: 1 },
    piles: {
      flex: 1,
      minHeight: 128,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-around",
    },
    pileButton: { alignItems: "center", justifyContent: "center", minWidth: 74 },
    cardBack: {
      width: 52,
      height: 76,
      borderRadius: 8,
      padding: 4,
      backgroundColor: "#B24839",
      borderWidth: 1,
      borderColor: "#F1D99F",
      elevation: 4,
    },
    cardBackPattern: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 5,
      borderWidth: 1,
      borderColor: "#F1D99F",
      backgroundColor: "#96382F",
    },
    cardBackMark: { color: "#F8DFA5", fontSize: 23 },
    card: {
      width: 52,
      height: 76,
      borderRadius: 8,
      padding: 5,
      backgroundColor: "#FFFDF7",
      borderWidth: 1,
      borderColor: "#DDD6C8",
      elevation: 4,
    },
    redCard: { backgroundColor: "#FFFDF7" },
    blackCard: { backgroundColor: "#FFFDF7" },
    redText: { color: "#C3323A" },
    cardCorner: { color: "#202A35", fontSize: 14, fontWeight: "900" },
    cardSuit: { color: "#202A35", fontSize: 13, marginTop: -2 },
    cardCenter: {
      color: "#202A35",
      fontSize: 27,
      textAlign: "center",
      marginTop: 1,
    },
    jokerCard: { alignItems: "center", justifyContent: "center", backgroundColor: "#FFF7E5" },
    jokerMark: { color: "#A94A3B", fontSize: 30, fontWeight: "900" },
    jokerLabel: { color: "#70442F", fontSize: 7, fontWeight: "900", letterSpacing: 1 },
    selectedCard: { borderColor: "#F1C85E", borderWidth: 2, elevation: 8 },
    emptyCard: { alignItems: "center", justifyContent: "center", borderStyle: "dashed" },
    pileLabel: { color: "#F8E8B8", fontSize: 9, fontWeight: "900", letterSpacing: 1, marginTop: 5 },
    pileCount: { color: "rgba(255,255,255,0.7)", fontSize: 9, marginTop: 1 },
    tableCenter: { alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
    centerLabel: { color: "#FFF8E8", fontSize: 12, fontWeight: "800", textAlign: "center", marginTop: 5 },
    centerSubLabel: { color: "rgba(255,255,255,0.7)", fontSize: 9, textAlign: "center", marginTop: 4 },
    bottomRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingTop: 8,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderColor: "rgba(255,255,255,0.2)",
    },
    turnIndicator: { flexDirection: "row", alignItems: "center", gap: 6 },
    dotMuted: { backgroundColor: "#D5B866" },
    turnText: { color: "#FFFFFF", fontSize: 10, fontWeight: "700" },
    drawHint: { color: "rgba(255,255,255,0.66)", fontSize: 9 },
    handArea: { paddingTop: 8, paddingBottom: 8 },
    handHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, marginBottom: 6 },
    handTitle: { color: theme.text, fontSize: 14, fontWeight: "900" },
    handSubtitle: { color: theme.muted, fontSize: 10, marginTop: 2 },
    handBadge: { backgroundColor: theme.accent + "18", borderRadius: 10, paddingHorizontal: 9, paddingVertical: 5 },
    handBadgeText: { color: theme.accent, fontSize: 9, fontWeight: "800" },
    handCards: { alignItems: "flex-end", minHeight: 92, paddingTop: 8, paddingBottom: 6 },
    handCard: { marginHorizontal: 2, width: 52, height: 76 },
    actionRow: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingTop: 2 },
    instruction: { flex: 1, color: theme.muted, fontSize: 9, lineHeight: 13 },
    inlineNotice: { flex: 1, color: "#A54A39", fontSize: 9, lineHeight: 12 },
    discardButton: { minHeight: 39, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, paddingHorizontal: 10, borderRadius: 12, backgroundColor: "#AF4938" },
    discardButtonText: { color: "#FFFFFF", fontSize: 10, fontWeight: "800" },
    declareButton: { minHeight: 39, alignItems: "center", justifyContent: "center", paddingHorizontal: 10, borderRadius: 12, backgroundColor: "#B98522" },
    declareButtonText: { color: "#FFFFFF", fontSize: 10, fontWeight: "900" },
    buttonDisabled: { opacity: 0.42 },
    passOverlay: {
      ...StyleSheet.absoluteFill,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: "rgba(0,0,0,0.55)",
      padding: 25,
    },
    passCard: { width: "100%", maxWidth: 330, alignItems: "center", gap: 12, padding: 22, borderRadius: 22, backgroundColor: theme.surface },
    passTitle: { color: theme.text, fontSize: 18, fontWeight: "900" },
    passSubtitle: { color: theme.muted, fontSize: 12, textAlign: "center", marginBottom: 3 },
    resultContent: { flex: 1, alignItems: "center", justifyContent: "center", padding: 28 },
    resultIcon: { width: 78, height: 78, alignItems: "center", justifyContent: "center", borderRadius: 39, backgroundColor: "#F6C45322" },
    resultTitle: { color: theme.text, fontSize: 25, fontWeight: "900", marginTop: 20, textAlign: "center" },
    resultText: { color: theme.muted, fontSize: 13, lineHeight: 19, textAlign: "center", maxWidth: 300, marginTop: 9, marginBottom: 22 },
  });
}
