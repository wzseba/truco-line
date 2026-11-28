import { describe, expect, expectTypeOf, it } from 'vitest';
import type { Card, CardRank, Suit } from '../index.js';
import { compareCard, createDeck, SUITS } from '../index.js';

function card(rank: CardRank, suit: Suit, id = `${rank}_${suit}`): Card {
  return Object.freeze({ id, suit, rank });
}

const HIERARCHY_TIERS: ReadonlyArray<readonly Card[]> = [
  [card(1, 'ESPADAS')], // 1
  [card(1, 'BASTOS')], // 2
  [card(7, 'ESPADAS')], // 3
  [card(7, 'OROS')], // 4
  SUITS.map((suit) => card(3, suit)), // 5
  SUITS.map((suit) => card(2, suit)), // 6
  [card(1, 'OROS'), card(1, 'COPAS')], // 7
  SUITS.map((suit) => card(12, suit)), // 8
  SUITS.map((suit) => card(11, suit)), // 9
  SUITS.map((suit) => card(10, suit)), // 10
  [card(7, 'BASTOS'), card(7, 'COPAS')], // 11
  SUITS.map((suit) => card(6, suit)), // 12
  SUITS.map((suit) => card(5, suit)), // 13
  SUITS.map((suit) => card(4, suit)), // 14
];

describe('T004 — Jerarquía de cartas y compareCard', () => {
  it('expone la firma exacta esperada en SPEC-001', () => {
    expectTypeOf(compareCard).parameters.toEqualTypeOf<[Card, Card]>();
    expectTypeOf(compareCard).returns.toEqualTypeOf<-1 | 0 | 1>();
  });

  it('cubre los 14 niveles de fuerza y las 40 cartas únicas de la baraja', () => {
    expect(HIERARCHY_TIERS).toHaveLength(14);
    const allTierCards = HIERARCHY_TIERS.flat();
    expect(allTierCards).toHaveLength(40);
    expect(new Set(allTierCards.map((c) => `${c.rank}_${c.suit}`)).size).toBe(40);
  });

  it('respeta la jerarquía estricta entre los 14 niveles (1 vence a 2..14)', () => {
    for (let higherIdx = 0; higherIdx < HIERARCHY_TIERS.length; higherIdx++) {
      const higherTier = HIERARCHY_TIERS[higherIdx];
      expect(higherTier).toBeDefined();
      if (!higherTier) continue;

      for (let lowerIdx = higherIdx + 1; lowerIdx < HIERARCHY_TIERS.length; lowerIdx++) {
        const lowerTier = HIERARCHY_TIERS[lowerIdx];
        expect(lowerTier).toBeDefined();
        if (!lowerTier) continue;

        for (const stronger of higherTier) {
          for (const weaker of lowerTier) {
            expect(
              compareCard(stronger, weaker),
              `${stronger.id} (nivel ${higherIdx + 1}) debe vencer a ${weaker.id} (nivel ${lowerIdx + 1})`,
            ).toBe(1);
            expect(
              compareCard(weaker, stronger),
              `${weaker.id} (nivel ${lowerIdx + 1}) debe perder contra ${stronger.id} (nivel ${higherIdx + 1})`,
            ).toBe(-1);
          }
        }
      }
    }
  });

  it('devuelve 0 (parda) para todos los empates equivalentes dentro del mismo nivel', () => {
    for (let tierIdx = 0; tierIdx < HIERARCHY_TIERS.length; tierIdx++) {
      const tier = HIERARCHY_TIERS[tierIdx];
      expect(tier).toBeDefined();
      if (!tier) continue;

      for (const a of tier) {
        for (const b of tier) {
          expect(
            compareCard(a, b),
            `${a.id} y ${b.id} en nivel ${tierIdx + 1} deben empatar (0)`,
          ).toBe(0);
        }
      }
    }
  });

  it('satisface antisimetría, transitividad e independencia del id de carta sobre las 40 cartas', () => {
    const deck = createDeck();

    for (const a of deck) {
      expect(compareCard(a, a)).toBe(0);

      for (const b of deck) {
        const ab = compareCard(a, b);
        const ba = compareCard(b, a);
        expect(ab).toBe(ba === 0 ? 0 : (-ba as -1 | 1));

        const aCustom = card(a.rank, a.suit, 'custom-id-a');
        const bCustom = card(b.rank, b.suit, 'custom-id-b');
        expect(compareCard(aCustom, bCustom)).toBe(ab);
      }
    }

    // Transitividad de orden total estricto por categorías
    for (const a of deck) {
      for (const b of deck) {
        if (compareCard(a, b) !== 1) continue;
        for (const c of deck) {
          if (compareCard(b, c) === 1) {
            expect(compareCard(a, c)).toBe(1);
          }
        }
      }
    }
  });
});
