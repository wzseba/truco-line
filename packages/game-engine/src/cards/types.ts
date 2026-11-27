export const SUITS = ['ESPADAS', 'BASTOS', 'OROS', 'COPAS'] as const;

/** Palo de la baraja española. */
export type Suit = (typeof SUITS)[number];

export const CARD_RANKS = [1, 2, 3, 4, 5, 6, 7, 10, 11, 12] as const;

/** Valor facial admitido en el mazo de 40 cartas (sin 8 ni 9). */
export type CardRank = (typeof CARD_RANKS)[number];

/** Carta española inmutable y JSON-serializable. */
export type Card = {
  readonly id: string;
  readonly suit: Suit;
  readonly rank: CardRank;
};
