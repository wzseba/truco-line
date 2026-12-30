import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  applyCommand,
  calculateEnvido,
  compareCard,
  createDeck,
  createDomainError,
  createGame,
  dealNextHand,
  forfeitMatch,
  GAME_ENGINE_PACKAGE,
  GAME_ENGINE_VERSION,
  getLegalCommands,
  projectPlayerView,
  validateDeck,
} from '../index.js';

const TESTS_DIR = dirname(fileURLToPath(import.meta.url));
const ENGINE_ROOT = join(TESTS_DIR, '..', '..');
const SRC_DIR = join(ENGINE_ROOT, 'src');

function collectProductionSourceFiles(dir: string): string[] {
  const entries = readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];

  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'tests') {
        continue;
      }
      files.push(...collectProductionSourceFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.ts')) {
      files.push(fullPath);
    }
  }

  return files;
}

describe('T001 — Inicialización y pureza de @truco-online/game-engine', () => {
  it('expone metadatos iniciales del paquete sin lógica de partida aún', () => {
    expect(GAME_ENGINE_PACKAGE).toBe('@truco-online/game-engine');
    expect(GAME_ENGINE_VERSION).toBe('0.1.0');
  });

  it('no declara dependencias externas de runtime en package.json', () => {
    const rawPkg = readFileSync(join(ENGINE_ROOT, 'package.json'), 'utf8');
    const pkg = JSON.parse(rawPkg) as { dependencies?: Record<string, string> };
    expect(Object.keys(pkg.dependencies ?? {})).toHaveLength(0);
  });

  it('mantiene el código fuente del motor libre de I/O, reloj, aleatoriedad y frameworks', () => {
    const sourceFiles = collectProductionSourceFiles(SRC_DIR);
    expect(sourceFiles.length).toBeGreaterThan(0);

    const forbiddenPatterns: ReadonlyArray<{ label: string; regex: RegExp }> = [
      { label: 'Math.random', regex: /\bMath\.random\b/ },
      { label: 'Date / reloj', regex: /\bDate\b/ },
      { label: 'módulos node:*', regex: /['"]node:[^'"]+['"]/ },
      { label: 'express', regex: /['"]express['"]/ },
      { label: 'socket.io', regex: /['"]socket\.io['"]/ },
      { label: 'prisma', regex: /['"](@prisma\/client|prisma)['"]/ },
      { label: 'redis', regex: /['"](io)?redis['"]/ },
    ];

    for (const filePath of sourceFiles) {
      const content = readFileSync(filePath, 'utf8');
      for (const { label, regex } of forbiddenPatterns) {
        expect(content, `${filePath} no debe contener ${label}`).not.toMatch(regex);
      }
    }
  });
});

describe('T018 — Exports públicos de SPEC-001 y pureza reforzada del paquete', () => {
  it('publica todas las funciones del contrato SPEC-001 §4 desde la raíz del paquete', () => {
    const requiredFunctions: ReadonlyArray<readonly [string, unknown]> = [
      ['createDeck', createDeck],
      ['validateDeck', validateDeck],
      ['createGame', createGame],
      ['getLegalCommands', getLegalCommands],
      ['applyCommand', applyCommand],
      ['dealNextHand', dealNextHand],
      ['forfeitMatch', forfeitMatch],
      ['projectPlayerView', projectPlayerView],
      ['calculateEnvido', calculateEnvido],
      ['compareCard', compareCard],
      ['createDomainError', createDomainError],
    ];

    for (const [fnName, fnRef] of requiredFunctions) {
      expect(typeof fnRef, `${fnName} debe exportarse como función`).toBe('function');
    }

    const rawPkg = readFileSync(join(ENGINE_ROOT, 'package.json'), 'utf8');
    const pkg = JSON.parse(rawPkg) as {
      exports?: Record<string, { types?: string; default?: string }>;
    };
    expect(pkg.exports?.['.']).toEqual({
      types: './src/index.ts',
      default: './src/index.ts',
    });
  });

  it('mantiene tsconfig.json sin @types/node ni DOM y código productivo libre de globals impuros y any', () => {
    const rawTsconfig = readFileSync(join(ENGINE_ROOT, 'tsconfig.json'), 'utf8');
    const tsconfig = JSON.parse(rawTsconfig) as {
      compilerOptions?: { lib?: string[]; types?: string[] };
      exclude?: string[];
    };
    expect(tsconfig.compilerOptions?.types).toEqual([]);
    expect(tsconfig.compilerOptions?.lib).toEqual(['ES2023']);
    expect(tsconfig.exclude).toContain('src/tests/**');

    const sourceFiles = collectProductionSourceFiles(SRC_DIR);
    const extendedForbidden: ReadonlyArray<{ label: string; regex: RegExp }> = [
      { label: 'crypto', regex: /\bcrypto\b/ },
      { label: 'fetch', regex: /\bfetch\b/ },
      { label: 'process', regex: /\bprocess\b/ },
      { label: 'Buffer', regex: /\bBuffer\b/ },
      { label: 'setTimeout/Interval/Immediate', regex: /\bset(Timeout|Interval|Immediate)\b/ },
      { label: 'performance', regex: /\bperformance\b/ },
      { label: 'window/document', regex: /\b(window|document)\b/ },
      { label: 'fs/http/net/axios', regex: /['"](node:)?(fs|http|https|net|axios|node-fetch)['"]/ },
      { label: 'tipo explícito any', regex: /:\s*any\b|\bas\s+any\b|<any>/ },
    ];

    for (const filePath of sourceFiles) {
      const content = readFileSync(filePath, 'utf8');
      for (const { label, regex } of extendedForbidden) {
        expect(content, `${filePath} no debe contener ${label}`).not.toMatch(regex);
      }
    }
  });
});
