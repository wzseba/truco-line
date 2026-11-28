import { describe, expect, expectTypeOf, it } from 'vitest';
import type { Card, CardRank, Suit } from '../index.js';
import { calculateEnvido } from '../index.js';

function card(rank: CardRank, suit: Suit): Card {
  return Object.freeze({ id: `${rank}_${suit}`, suit, rank });
}

describe('T008 — Cálculo de tantos del Envido (calculateEnvido)', () => {
  it('expone la firma exacta esperada en SPEC-001', () => {
    expectTypeOf(calculateEnvido).parameters.toEqualTypeOf<[readonly [Card, Card, Card]]>();
    expectTypeOf(calculateEnvido).returns.toEqualTypeOf<number>();
  });

  it.each<{
    readonly description: string;
    readonly hand: readonly [Card, Card, Card];
    readonly expected: number;
  }>([
    {
      description: 'tres palos distintos con figuras (mínimo 0)',
      hand: [card(10, 'ESPADAS'), card(11, 'BASTOS'), card(12, 'OROS')],
      expected: 0,
    },
    {
      description: 'tres palos distintos con 1 como mayor',
      hand: [card(1, 'ESPADAS'), card(12, 'OROS'), card(11, 'COPAS')],
      expected: 1,
    },
    {
      description: 'tres palos distintos con 7 como mayor (ejemplo domain-rules)',
      hand: [card(7, 'ESPADAS'), card(6, 'OROS'), card(5, 'BASTOS')],
      expected: 7,
    },
    {
      description: 'dos figuras del mismo palo (20) aunque la tercera sea un 7 de otro palo',
      hand: [card(12, 'ESPADAS'), card(11, 'ESPADAS'), card(7, 'OROS')],
      expected: 20,
    },
    {
      description: 'dos figuras del mismo palo y otra figura distinta (20)',
      hand: [card(10, 'COPAS'), card(12, 'COPAS'), card(11, 'BASTOS')],
      expected: 20,
    },
    {
      description: '7 y figura del mismo palo (27)',
      hand: [card(7, 'BASTOS'), card(12, 'BASTOS'), card(6, 'OROS')],
      expected: 27,
    },
    {
      description: '7 y 6 del mismo palo (máximo 33)',
      hand: [card(7, 'ESPADAS'), card(6, 'ESPADAS'), card(5, 'OROS')],
      expected: 33,
    },
    {
      description: 'tres cartas del mismo palo sin flor: toma las dos mayores (7 + 6 + 20 = 33)',
      hand: [card(5, 'OROS'), card(7, 'OROS'), card(6, 'OROS')],
      expected: 33,
    },
    {
      description: 'tres cartas del mismo palo sin flor: 1, 4 y 7 (7 + 4 + 20 = 31)',
      hand: [card(1, 'BASTOS'), card(4, 'BASTOS'), card(7, 'BASTOS')],
      expected: 31,
    },
    {
      description: 'tres figuras del mismo palo sin flor (0 + 0 + 20 = 20)',
      hand: [card(10, 'COPAS'), card(11, 'COPAS'), card(12, 'COPAS')],
      expected: 20,
    },
    {
      description: 'tres cartas del mismo palo con un 7 y dos figuras (7 + 0 + 20 = 27)',
      hand: [card(12, 'ESPADAS'), card(7, 'ESPADAS'), card(11, 'ESPADAS')],
      expected: 27,
    },
  ])('calcula $expected para $description', ({ hand, expected }) => {
    const frozenHand = Object.freeze([hand[0], hand[1], hand[2]]) as readonly [Card, Card, Card];
    const result = calculateEnvido(frozenHand);

    expect(result).toBe(expected);
    expect(Number.isInteger(result)).toBe(true);
    expect(result).toBeGreaterThanOrEqual(0);
    expect(result).toBeLessThanOrEqual(33);
  });

  it('es invariante ante el orden de las tres cartas', () => {
    const a = card(4, 'BASTOS');
    const b = card(7, 'BASTOS');
    const c = card(1, 'BASTOS');

    const permutations: ReadonlyArray<readonly [Card, Card, Card]> = [
      [a, b, c],
      [a, c, b],
      [b, a, c],
      [b, c, a],
      [c, a, b],
      [c, b, a],
    ];

    for (const permutation of permutations) {
      expect(calculateEnvido(permutation)).toBe(31);
    }
  });
});
