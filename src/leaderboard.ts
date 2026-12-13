export interface ScoreEntry {
  name: string;
  score: number;
  accuracy: number; // 0-100
  avgReactionMs: number;
  date: string; // ISO
}

const KEY = 'skyline-flick-leaderboard-v1';
const BEST_KEY = 'skyline-flick-best-v1';
export const MAX_ENTRIES = 10;

export function loadLeaderboard(): ScoreEntry[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ScoreEntry[];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((e) => typeof e?.score === 'number' && typeof e?.name === 'string')
      .sort((a, b) => b.score - a.score)
      .slice(0, MAX_ENTRIES);
  } catch {
    return [];
  }
}

export function qualifies(score: number): boolean {
  if (score <= 0) return false;
  const board = loadLeaderboard();
  return board.length < MAX_ENTRIES || score > board[board.length - 1].score;
}

/** Adds an entry, returns the updated board and the rank (1-based) or -1. */
export function addScore(entry: ScoreEntry): { board: ScoreEntry[]; rank: number } {
  const board = [...loadLeaderboard(), entry].sort((a, b) => b.score - a.score);
  const rank = board.indexOf(entry) + 1;
  const trimmed = board.slice(0, MAX_ENTRIES);
  try {
    localStorage.setItem(KEY, JSON.stringify(trimmed));
  } catch {
    // Storage full/blocked: game still works, board just won't persist.
  }
  return { board: trimmed, rank: rank <= MAX_ENTRIES ? rank : -1 };
}

export function loadBest(): number {
  try {
    return Number(localStorage.getItem(BEST_KEY)) || 0;
  } catch {
    return 0;
  }
}

export function saveBest(score: number) {
  try {
    if (score > loadBest()) localStorage.setItem(BEST_KEY, String(score));
  } catch {
    /* ignore */
  }
}
