import { appendDictatedListItem } from './utils';

export const GAME_PHASES = [
  { id: 'attack', label: 'Ataque / organización ofensiva' },
  { id: 'defence', label: 'Defensa / organización defensiva' },
  { id: 'attackingTransition', label: 'Transición ofensiva (tras recuperación)' },
  { id: 'defensiveTransition', label: 'Transición defensiva (tras pérdida)' },
  { id: 'setPiecesFor', label: 'Balón parado a favor' },
  { id: 'setPiecesAgainst', label: 'Balón parado en contra' },
  { id: 'observations', label: 'Observaciones' },
] as const;

export type GamePhase = typeof GAME_PHASES[number]['id'];
export type TeamSide = 'home' | 'away';
export type FootballFormat = 'F11' | 'F8';
export type TacticalPlayer = { id: string; label: string; x: number; y: number; important: boolean };
export type TacticalBoard = { formation: string; players: TacticalPlayer[] };
export type TeamAnalysis = {
  format: FootballFormat;
  base: TacticalBoard;
  variant: TacticalBoard;
  notes: Record<GamePhase, string>;
};
export type MatchAnalysis = { version: 1; home: TeamAnalysis; away: TeamAnalysis };

export const TACTICAL_FORMATIONS: Record<FootballFormat, readonly string[]> = {
  F11: ['4-3-3', '4-4-2', '4-2-3-1', '4-1-4-1', '3-5-2', '3-4-3', '5-3-2', '5-4-1'],
  F8: ['3-3-1', '3-2-2', '2-3-2', '2-4-1', '3-1-3'],
};

type PositionTemplate = readonly [label: string, x: number, y: number];
const BACK_FOUR: readonly PositionTemplate[] = [['LI', 16, 69], ['DFC', 39, 74], ['DFC', 61, 74], ['LD', 84, 69]];
const BACK_THREE: readonly PositionTemplate[] = [['DFC', 28, 73], ['DFC', 50, 76], ['DFC', 72, 73]];
const BACK_FIVE: readonly PositionTemplate[] = [['CAI', 14, 64], ...BACK_THREE, ['CAD', 86, 64]];
const FRONT_THREE: readonly PositionTemplate[] = [['EI', 20, 26], ['DC', 50, 17], ['ED', 80, 26]];
const FRONT_TWO: readonly PositionTemplate[] = [['DC', 39, 20], ['DC', 61, 20]];

const POSITION_TEMPLATES: Record<FootballFormat, Record<string, readonly PositionTemplate[]>> = {
  F11: {
    '4-3-3': [...BACK_FOUR, ['MC', 32, 46], ['MCD', 50, 57], ['MC', 68, 46], ...FRONT_THREE],
    '4-4-2': [...BACK_FOUR, ['MI', 18, 43], ['MC', 39, 51], ['MC', 61, 51], ['MD', 82, 43], ...FRONT_TWO],
    '4-2-3-1': [...BACK_FOUR, ['MCD', 38, 55], ['MCD', 62, 55], ['EI', 19, 32], ['MCO', 50, 35], ['ED', 81, 32], ['DC', 50, 16]],
    '4-1-4-1': [...BACK_FOUR, ['MCD', 50, 58], ['MI', 17, 37], ['MC', 38, 43], ['MC', 62, 43], ['MD', 83, 37], ['DC', 50, 17]],
    '3-5-2': [...BACK_THREE, ['CAI', 14, 44], ['MC', 34, 48], ['MCD', 50, 58], ['MC', 66, 48], ['CAD', 86, 44], ...FRONT_TWO],
    '3-4-3': [...BACK_THREE, ['CAI', 14, 46], ['MC', 39, 53], ['MC', 61, 53], ['CAD', 86, 46], ...FRONT_THREE],
    '5-3-2': [...BACK_FIVE, ['MC', 32, 44], ['MCD', 50, 53], ['MC', 68, 44], ...FRONT_TWO],
    '5-4-1': [...BACK_FIVE, ['MI', 19, 39], ['MC', 40, 48], ['MC', 60, 48], ['MD', 81, 39], ['DC', 50, 18]],
  },
  F8: {
    '3-3-1': [['LI', 20, 65], ['DFC', 50, 74], ['LD', 80, 65], ['MI', 22, 39], ['MC', 50, 47], ['MD', 78, 39], ['DC', 50, 19]],
    '3-2-2': [['LI', 20, 65], ['DFC', 50, 74], ['LD', 80, 65], ['MC', 36, 46], ['MC', 64, 46], ...FRONT_TWO],
    '2-3-2': [['DFC', 34, 72], ['DFC', 66, 72], ['MI', 20, 43], ['MC', 50, 51], ['MD', 80, 43], ...FRONT_TWO],
    '2-4-1': [['DFC', 34, 73], ['DFC', 66, 73], ['MI', 17, 40], ['MC', 39, 50], ['MC', 61, 50], ['MD', 83, 40], ['DC', 50, 18]],
    '3-1-3': [['LI', 20, 66], ['DFC', 50, 74], ['LD', 80, 66], ['MCD', 50, 49], ...FRONT_THREE],
  },
};

export const TACTICAL_POSITION_LEGEND = 'POR: portero · DFC: central · LI/LD: lateral · CAI/CAD: carrilero · MCD: pivote · MC: interior/medio · MCO: mediapunta · MI/MD: medio de banda · EI/ED: extremo · DC: delantero';

export function createTacticalBoard(format: FootballFormat, formation = TACTICAL_FORMATIONS[format][0]): TacticalBoard {
  if (!TACTICAL_FORMATIONS[format].includes(formation)) throw new Error('Sistema no válido para esta modalidad.');
  const positions: readonly PositionTemplate[] = [['POR', 50, 90], ...POSITION_TEMPLATES[format][formation]];
  const players = positions.map(([label, x, y], index) => ({ id: `slot-${index}`, label, x, y, important: false }));
  return { formation, players };
}

export function createTeamAnalysis(format: FootballFormat = 'F11'): TeamAnalysis {
  return {
    format,
    base: createTacticalBoard(format),
    variant: createTacticalBoard(format),
    notes: { attack: '', defence: '', attackingTransition: '', defensiveTransition: '', setPiecesFor: '', setPiecesAgainst: '', observations: '' },
  };
}

export function createMatchAnalysis(): MatchAnalysis {
  return { version: 1, home: createTeamAnalysis(), away: createTeamAnalysis() };
}

export function clampPitchPosition(x: number, y: number) {
  return { x: Math.min(92, Math.max(8, x)), y: Math.min(94, Math.max(6, y)) };
}

export function appendTacticalDictation(existing: string, transcript: string): string {
  return transcript.split(/\r?\n|[.!?;]+(?:\s+|$)/)
    .map(sentence => sentence.replace(/^[\s\-•]+/, '').trim())
    .filter(Boolean)
    .reduce((text, sentence) => appendDictatedListItem(text, sentence), existing);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isBoard(value: unknown, format: FootballFormat): value is TacticalBoard {
  if (!isRecord(value) || typeof value.formation !== 'string'
    || !TACTICAL_FORMATIONS[format].includes(value.formation) || !Array.isArray(value.players)
    || value.players.length !== (format === 'F11' ? 11 : 8)) return false;
  const ids = new Set<string>();
  return value.players.every((player: unknown) => {
    if (!isRecord(player) || typeof player.id !== 'string' || ids.has(player.id)
      || typeof player.label !== 'string' || player.label.length > 60
      || typeof player.important !== 'boolean'
      || typeof player.x !== 'number' || !Number.isFinite(player.x) || player.x < 8 || player.x > 92
      || typeof player.y !== 'number' || !Number.isFinite(player.y) || player.y < 6 || player.y > 94) return false;
    ids.add(player.id);
    return true;
  });
}

function isTeamAnalysis(value: unknown): value is TeamAnalysis {
  if (!isRecord(value)) return false;
  const notes = value.notes;
  return (value.format === 'F11' || value.format === 'F8')
    && isBoard(value.base, value.format) && isBoard(value.variant, value.format)
    && isRecord(notes) && GAME_PHASES.every(phase => typeof notes[phase.id] === 'string');
}

export function readMatchAnalysis(value: unknown): MatchAnalysis {
  if (value == null || (isRecord(value) && Object.keys(value).length === 0)) return createMatchAnalysis();
  if (!isRecord(value) || value.version !== 1 || !isTeamAnalysis(value.home) || !isTeamAnalysis(value.away)) {
    throw new Error('El análisis guardado tiene un formato no válido. No se sobrescribirá; contacta con el administrador.');
  }
  return { version: 1, home: value.home, away: value.away };
}
