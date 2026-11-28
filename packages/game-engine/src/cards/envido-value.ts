import type { Card } from './types.js';

const ENVIDO_PAIR_BONUS = 20;

function getCardEnvidoValue(card: Card): number {
  return card.rank >= 10 ? 0 : card.rank;
}

/**
 * Calcula los tantos de Envido (0–33) sobre las tres cartas originales de un jugador.
 * Sin flor, cuando hay dos o tres cartas del mismo palo toma las dos de mayor valor + 20.
 */
export function calculateEnvido(cards: readonly [Card, Card, Card]): number {
  const [c0, c1, c2] = cards;
  const pairs: ReadonlyArray<readonly [Card, Card]> = [
    [c0, c1],
    [c0, c2],
    [c1, c2],
  ];

  let bestScore = Math.max(getCardEnvidoValue(c0), getCardEnvidoValue(c1), getCardEnvidoValue(c2));

  for (const [a, b] of pairs) {
    if (a.suit === b.suit) {
      const pairScore = ENVIDO_PAIR_BONUS + getCardEnvidoValue(a) + getCardEnvidoValue(b);
      if (pairScore > bestScore) {
        bestScore = pairScore;
      }
    }
  }

  return bestScore;
}
