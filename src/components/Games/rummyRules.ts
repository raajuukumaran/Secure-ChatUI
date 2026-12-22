export type RummySuit = "♠" | "♥" | "♣" | "♦" | "joker";

export type RummyCard = {
  id: string;
  suit: RummySuit;
  rank: number;
  printedJoker?: boolean;
};

export type RummyPlayer = {
  id: string;
  name: string;
  hand: RummyCard[];
  isAI?: boolean;
};

export type RummyState = {
  players: RummyPlayer[];
  stock: RummyCard[];
  discard: RummyCard[];
  wildRank: number;
  currentPlayer: number;
  drewCard: boolean;
  winnerId?: string;
};

type Meld = { mask: number; isSequence: boolean; isPure: boolean };

const SUITS: RummySuit[] = ["♠", "♥", "♣", "♦"];
const SUIT_ORDER: RummySuit[] = ["♠", "♥", "♣", "♦"];
const RANKS = Array.from({ length: 13 }, (_, index) => index + 1);
export const STARTING_HAND_SIZE = 13;

export function createRummyDeck(): RummyCard[] {
  return Array.from({ length: 2 }, (_, deckIndex) => [
    ...SUITS.flatMap((suit) =>
      RANKS.map((rank) => ({
        id: `${deckIndex}-${suit}-${rank}`,
        suit,
        rank,
      })),
    ),
    {
      id: `${deckIndex}-printed-joker`,
      suit: "joker" as const,
      rank: 0,
      printedJoker: true,
    },
  ]).flat();
}

export function shuffleCards(cards: RummyCard[]): RummyCard[] {
  const shuffled = [...cards];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
  }
  return shuffled;
}

export function createRummyState(
  players: Omit<RummyPlayer, "hand">[],
): RummyState {
  const stock = shuffleCards(createRummyDeck());
  const dealtPlayers = players.map((player) => ({
    ...player,
    hand: stock.splice(0, STARTING_HAND_SIZE),
  }));
  const discard = [stock.shift()!];
  const wildRank = Math.floor(Math.random() * 13) + 1;
  return {
    players: dealtPlayers,
    stock,
    discard,
    wildRank,
    currentPlayer: 0,
    drewCard: false,
  };
}

export function cardRankLabel(rank: number): string {
  if (rank === 1) return "A";
  if (rank === 11) return "J";
  if (rank === 12) return "Q";
  if (rank === 13) return "K";
  return String(rank);
}

export function cardValue(card: RummyCard): number {
  if (card.printedJoker) return 0;
  if (card.rank === 1 || card.rank >= 10) return 10;
  return card.rank;
}

function isWild(card: RummyCard, wildRank: number): boolean {
  return card.printedJoker === true || card.rank === wildRank;
}

function addMeld(
  melds: Meld[],
  mask: number,
  isSequence: boolean,
  isPure: boolean,
) {
  if (mask === 0 || !isSequence && bitCount(mask) < 3) return;
  if (!melds.some((meld) => meld.mask === mask && meld.isPure === isPure)) {
    melds.push({ mask, isSequence, isPure });
  }
}

function bitCount(mask: number): number {
  let count = 0;
  for (let bits = mask; bits; bits &= bits - 1) count += 1;
  return count;
}

function combinations<T>(values: T[], length: number): T[][] {
  const result: T[][] = [];
  const visit = (start: number, picked: T[]) => {
    if (picked.length === length) {
      result.push(picked);
      return;
    }
    for (let index = start; index <= values.length - (length - picked.length); index += 1) {
      visit(index + 1, [...picked, values[index]]);
    }
  };
  visit(0, []);
  return result;
}

function buildMelds(cards: RummyCard[], wildRank: number): Meld[] {
  const melds: Meld[] = [];
  const wildcards = cards.flatMap((card, index) =>
    isWild(card, wildRank) ? [index] : [],
  );
  const addSequenceOptions = (
    suit: RummySuit,
    ranks: number[],
    index: number,
    usedMask: number,
    usedWildcard: boolean,
    pure: boolean,
  ) => {
    if (index === ranks.length) {
      addMeld(melds, usedMask, true, pure && !usedWildcard);
      return;
    }
    const rank = ranks[index];
    for (let cardIndex = 0; cardIndex < cards.length; cardIndex += 1) {
      const card = cards[cardIndex];
      if (
        card.suit === suit &&
        card.rank === rank &&
        !isWild(card, wildRank) &&
        (usedMask & (1 << cardIndex)) === 0
      ) {
        addSequenceOptions(
          suit,
          ranks,
          index + 1,
          usedMask | (1 << cardIndex),
          usedWildcard,
          pure,
        );
      }
    }
    if (!pure && wildcards.length > 0) {
      for (const wildcardIndex of wildcards) {
        if ((usedMask & (1 << wildcardIndex)) === 0) {
          addSequenceOptions(
            suit,
            ranks,
            index + 1,
            usedMask | (1 << wildcardIndex),
            true,
            false,
          );
        }
      }
    }
  };

  for (const suit of SUIT_ORDER) {
    for (let start = 1; start <= 13; start += 1) {
      for (let length = 3; length <= 13 - start + 1; length += 1) {
        const ranks = Array.from({ length }, (_, index) => start + index);
        addSequenceOptions(suit, ranks, 0, 0, false, true);
        if (wildcards.length > 0) {
          addSequenceOptions(suit, ranks, 0, 0, false, false);
        }
      }
    }
    addSequenceOptions(suit, [12, 13, 1], 0, 0, false, true);
    if (wildcards.length > 0) {
      addSequenceOptions(suit, [12, 13, 1], 0, 0, false, false);
    }
  }

  for (let rank = 1; rank <= 13; rank += 1) {
    if (rank === wildRank) continue;
    const naturalCards = cards.flatMap((card, index) =>
      card.rank === rank && !isWild(card, wildRank)
        ? [{ index, suit: card.suit }]
        : [],
    );
    for (const length of [3, 4]) {
      for (const suitGroup of combinations(SUIT_ORDER, length)) {
        const assignSet = (
          suitIndex: number,
          mask: number,
          naturalCount: number,
        ) => {
          if (suitIndex === suitGroup.length) {
            if (naturalCount > 0) addMeld(melds, mask, false, false);
            return;
          }
          const suit = suitGroup[suitIndex];
          for (const card of naturalCards) {
            if (
              card.suit === suit &&
              (mask & (1 << card.index)) === 0
            ) {
              assignSet(
                suitIndex + 1,
                mask | (1 << card.index),
                naturalCount + 1,
              );
            }
          }
          for (const wildcardIndex of wildcards) {
            if ((mask & (1 << wildcardIndex)) === 0) {
              assignSet(
                suitIndex + 1,
                mask | (1 << wildcardIndex),
                naturalCount,
              );
            }
          }
        };
        assignSet(0, 0, 0);
      }
    }
  }
  return melds;
}

export function isValidRummyHand(cards: RummyCard[], wildRank: number): boolean {
  if (cards.length !== STARTING_HAND_SIZE) return false;
  const melds = buildMelds(cards, wildRank);
  const byCard = cards.map((_, index) =>
    melds.filter((meld) => (meld.mask & (1 << index)) !== 0),
  );
  const failed = new Set<string>();
  const search = (
    usedMask: number,
    sequenceCount: number,
    hasPure: boolean,
  ): boolean => {
    if (usedMask === (1 << cards.length) - 1) {
      return sequenceCount >= 2 && hasPure;
    }
    const key = `${usedMask}:${sequenceCount}:${hasPure ? 1 : 0}`;
    if (failed.has(key)) return false;
    let firstMissing = 0;
    while ((usedMask & (1 << firstMissing)) !== 0) firstMissing += 1;
    for (const meld of byCard[firstMissing]) {
      if ((meld.mask & usedMask) !== 0) continue;
      if (
        search(
          usedMask | meld.mask,
          sequenceCount + (meld.isSequence ? 1 : 0),
          hasPure || meld.isPure,
        )
      ) {
        return true;
      }
    }
    failed.add(key);
    return false;
  };
  return search(0, 0, false);
}

export function chooseAiDiscard(cards: RummyCard[], wildRank: number): RummyCard {
  const wild = cards.filter((card) => isWild(card, wildRank));
  const candidates = cards.filter((card) => !isWild(card, wildRank));
  const valued = candidates.map((card) => {
    const pair = cards.some(
      (other) =>
        other.id !== card.id &&
        other.rank === card.rank &&
        !isWild(other, wildRank),
    );
    const neighbour = cards.some(
      (other) =>
        other.id !== card.id &&
        other.suit === card.suit &&
        !isWild(other, wildRank) &&
        Math.abs(other.rank - card.rank) <= 2,
    );
    return {
      card,
      score: cardValue(card) - (pair ? 5 : 0) - (neighbour ? 4 : 0),
    };
  });
  const lowest = valued.sort((first, second) => first.score - second.score)[0];
  return lowest?.card ?? wild[0] ?? cards[0];
}
