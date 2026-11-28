import type { Card, CardRank } from './types.js';

/** Resultado de comparar dos cartas en una baza (`1`: gana `a`, `-1`: gana `b`, `0`: parda). */
export type CardComparisonResult = -1 | 0 | 1;

/**
 * Niveles base por rango según `docs/domain-rules.md §3` (1 = máxima fuerza, 14 = mínima).
 * Las 4 cartas especiales dependientes de palo se resuelven en `SPECIAL_CARD_STRENGTH`.
 */
const RANK_BASE_STRENGTH: Readonly<Record<CardRank, number>> = {
  3: 5,
  2: 6,
  1: 7,
  12: 8,
  11: 9,
  10: 10,
  7: 11,
  6: 12,
  5: 13,
  4: 14,
};

const SPECIAL_CARD_STRENGTH: Readonly<Record<string, number>> = {
  '1_ESPADAS': 1,
  '1_BASTOS': 2,
  '7_ESPADAS': 3,
  '7_OROS': 4,
};

function getCardStrengthTier(card: Card): number {
  return SPECIAL_CARD_STRENGTH[`${card.rank}_${card.suit}`] ?? RANK_BASE_STRENGTH[card.rank];
}

/** Retorna `1` si `a` vence a `b`, `-1` si `b` vence a `a`, `0` si empatan (parda). */
export function compareCard(a: Card, b: Card): CardComparisonResult {
  const tierA = getCardStrengthTier(a);
  const tierB = getCardStrengthTier(b);

  if (tierA < tierB) {
    return 1;
  }

  if (tierA > tierB) {
    return -1;
  }

  return 0;
}
