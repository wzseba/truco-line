import { createDomainError, type DomainError } from '../state/errors.js';
import { CARD_RANKS, type Card, type CardRank, SUITS, type Suit } from './types.js';

const DECK_SIZE = SUITS.length * CARD_RANKS.length;
const VALID_SUITS: ReadonlySet<string> = new Set(SUITS);
const VALID_RANKS: ReadonlySet<number> = new Set(CARD_RANKS);

/** Resultado discriminado de la validación estructural y de unicidad de un mazo. */
export type DeckValidationResult =
  | { readonly ok: true; readonly deck: readonly Card[] }
  | { readonly ok: false; readonly error: DomainError };

/**
 * Genera la baraja española estándar de 40 cartas únicas (4 palos × 10 rangos, sin 8 ni 9).
 * La mezcla criptográfica corresponde al adaptador externo del servidor.
 */
export function createDeck(): readonly Card[] {
  const deck: Card[] = [];

  for (const suit of SUITS) {
    for (const rank of CARD_RANKS) {
      deck.push({
        id: `${rank}_${suit}`,
        suit,
        rank,
      });
    }
  }

  return deck;
}

/**
 * Valida que un mazo inyectado contenga exactamente las 40 cartas españolas únicas
 * y sin identificadores repetidos, retornando una copia defensiva o `INVALID_DECK`.
 */
export function validateDeck(deck: readonly Card[]): DeckValidationResult {
  if (!Array.isArray(deck) || deck.length !== DECK_SIZE) {
    return {
      ok: false,
      error: createDomainError(
        'INVALID_DECK',
        `El mazo debe contener exactamente ${DECK_SIZE} cartas.`,
      ),
    };
  }

  const seenIds = new Set<string>();
  const seenCardKeys = new Set<string>();
  const normalizedDeck: Card[] = [];

  for (const card of deck) {
    if (card === null || typeof card !== 'object') {
      return {
        ok: false,
        error: createDomainError('INVALID_DECK', 'El mazo contiene una carta inválida.'),
      };
    }

    if (typeof card.id !== 'string' || card.id.trim().length === 0) {
      return {
        ok: false,
        error: createDomainError(
          'INVALID_DECK',
          'Cada carta del mazo debe tener un identificador válido.',
        ),
      };
    }

    if (!isValidSuit(card.suit) || !isValidRank(card.rank)) {
      return {
        ok: false,
        error: createDomainError(
          'INVALID_DECK',
          `La carta '${card.id}' tiene un palo o rango inválido.`,
        ),
      };
    }

    if (seenIds.has(card.id)) {
      return {
        ok: false,
        error: createDomainError('INVALID_DECK', `Identificador de carta duplicado: '${card.id}'.`),
      };
    }

    const cardKey = `${card.rank}_${card.suit}`;
    if (seenCardKeys.has(cardKey)) {
      return {
        ok: false,
        error: createDomainError(
          'INVALID_DECK',
          `Carta duplicada en el mazo: ${card.rank} de ${card.suit}.`,
        ),
      };
    }

    seenIds.add(card.id);
    seenCardKeys.add(cardKey);
    normalizedDeck.push({
      id: card.id,
      suit: card.suit,
      rank: card.rank,
    });
  }

  return {
    ok: true,
    deck: normalizedDeck,
  };
}

function isValidSuit(suit: unknown): suit is Suit {
  return typeof suit === 'string' && VALID_SUITS.has(suit);
}

function isValidRank(rank: unknown): rank is CardRank {
  return typeof rank === 'number' && Number.isInteger(rank) && VALID_RANKS.has(rank);
}
