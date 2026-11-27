import { describe, expect, it } from 'vitest';
import type { Card, CardRank, Suit } from '../index.js';
import { CARD_RANKS, createDeck, SUITS, validateDeck } from '../index.js';

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    Object.freeze(value);
    for (const key of Object.keys(value)) {
      const prop = (value as Record<string, unknown>)[key];
      if (prop !== null && typeof prop === 'object' && !Object.isFrozen(prop)) {
        deepFreeze(prop);
      }
    }
  }
  return value;
}

describe('T003 — Baraja española de 40 cartas y validador de mazo', () => {
  describe('createDeck', () => {
    it('genera exactamente 40 cartas únicas (4 palos × 10 rangos sin 8 ni 9)', () => {
      const deck = createDeck();

      expect(deck).toHaveLength(40);

      const ids = new Set(deck.map((card) => card.id));
      expect(ids.size).toBe(40);

      for (const suit of SUITS) {
        const cardsOfSuit = deck.filter((card) => card.suit === suit);
        expect(cardsOfSuit).toHaveLength(10);

        const ranksOfSuit = cardsOfSuit.map((card) => card.rank);
        expect(ranksOfSuit).toEqual([...CARD_RANKS]);
      }

      expect(deck.some((card) => (card.rank as number) === 8 || (card.rank as number) === 9)).toBe(
        false,
      );
    });

    it('es determinista, JSON-serializable y devuelve copias independientes en cada llamada', () => {
      const first = createDeck();
      const second = createDeck();

      expect(first).toEqual(second);
      expect(first).not.toBe(second);
      expect(first[0]).not.toBe(second[0]);
      expect(JSON.parse(JSON.stringify(first))).toEqual(first);
    });
  });

  describe('validateDeck', () => {
    it('acepta el mazo base y un mazo mezclado de 40 cartas únicas sin mutar la entrada', () => {
      const baseDeck = createDeck();
      const reversedDeck = deepFreeze([...baseDeck].reverse());

      const baseResult = validateDeck(baseDeck);
      expect(baseResult.ok).toBe(true);
      if (baseResult.ok) {
        expect(baseResult.deck).toHaveLength(40);
      }

      const shuffledResult = validateDeck(reversedDeck);
      expect(shuffledResult.ok).toBe(true);
      if (shuffledResult.ok) {
        expect(shuffledResult.deck).toEqual(reversedDeck);
        expect(shuffledResult.deck).not.toBe(reversedDeck);
      }
    });

    it('acepta un mazo de 40 cartas válidas con IDs únicos personalizados', () => {
      const customIdDeck: readonly Card[] = createDeck().map((card, index) => ({
        ...card,
        id: `card-${index}`,
      }));

      const result = validateDeck(customIdDeck);
      expect(result.ok).toBe(true);
    });

    it.each([
      { name: 'mazo vacío', deck: [] as readonly Card[] },
      { name: 'mazo incompleto (39 cartas)', deck: createDeck().slice(0, 39) },
      {
        name: 'mazo excedido (41 cartas)',
        deck: [...createDeck(), { id: 'extra', suit: 'ESPADAS' as Suit, rank: 1 as CardRank }],
      },
    ])('rechaza tamaño inválido ($name) con INVALID_DECK', ({ deck }) => {
      const result = validateDeck(deck);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('INVALID_DECK');
      }
    });

    it('rechaza carta duplicada por palo y rango aunque tenga distinto id', () => {
      const baseDeck = createDeck();
      const firstCard = baseDeck[0];
      expect(firstCard).toBeDefined();
      if (!firstCard) return;

      const duplicatedComboDeck: readonly Card[] = [
        ...baseDeck.slice(0, 39),
        { id: 'duplicate-card-id', suit: firstCard.suit, rank: firstCard.rank },
      ];

      const result = validateDeck(duplicatedComboDeck);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('INVALID_DECK');
      }
    });

    it('rechaza IDs duplicados aunque palo y rango sean distintos', () => {
      const baseDeck = createDeck();
      const firstCard = baseDeck[0];
      const lastCard = baseDeck[39];
      expect(firstCard).toBeDefined();
      expect(lastCard).toBeDefined();
      if (!firstCard || !lastCard) return;

      const duplicatedIdDeck: readonly Card[] = [
        ...baseDeck.slice(0, 39),
        { id: firstCard.id, suit: lastCard.suit, rank: lastCard.rank },
      ];

      const result = validateDeck(duplicatedIdDeck);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('INVALID_DECK');
      }
    });

    it('rechaza rango inválido (ej. 8 o 9), palo inválido o id vacío con INVALID_DECK', () => {
      const baseDeck = createDeck();

      const invalidRankDeck: readonly Card[] = [
        ...baseDeck.slice(0, 39),
        { id: '8_COPAS', suit: 'COPAS', rank: 8 as unknown as CardRank },
      ];
      const invalidSuitDeck: readonly Card[] = [
        ...baseDeck.slice(0, 39),
        { id: '1_TREBOL', suit: 'TREBOL' as unknown as Suit, rank: 1 },
      ];
      const emptyIdDeck: readonly Card[] = [
        ...baseDeck.slice(0, 39),
        { id: '   ', suit: 'COPAS', rank: 12 },
      ];

      for (const invalidDeck of [invalidRankDeck, invalidSuitDeck, emptyIdDeck]) {
        const result = validateDeck(invalidDeck);
        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(result.error.code).toBe('INVALID_DECK');
        }
      }
    });
  });
});
