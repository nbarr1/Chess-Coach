import { type DBSchema, type IDBPDatabase, openDB } from 'idb';
import { attemptId, dayOf, recordAttempt } from '../core/schedule';
import { reclassify } from '../core/themes';
import type { Analysis, Attempt, Game, Puzzle, Settings } from '../core/types';

export interface Data {
  games: Game[];
  analyses: Analysis[];
  puzzles: Puzzle[];
  attempts: Attempt[];
  settings: Settings;
  /** Months read from Chess.com for each username, and whether each was complete. */
  months: Record<string, Record<string, boolean>>;
}

export const DEFAULT_SETTINGS: Settings = {
  username: '',
  timeClasses: ['blitz', 'rapid'],
  depth: 'standard',
  paused: false,
};

interface Schema extends DBSchema {
  games: { key: string; value: Game };
  analyses: { key: string; value: Analysis };
  puzzles: { key: string; value: Puzzle };
  attempts: { key: string; value: Attempt };
  meta: { key: string; value: unknown };
}

/** Raise this when the rules for types of mistake change, so stored ones are updated. */
const THEME_VERSION = 2;

/** The Chess.com archive month that a game belongs to, as YYYY/MM. */
export const monthOf = (g: Game) => new Date(g.endTime).toISOString().slice(0, 7).replace('-', '/');

/** True for a Chess.com game of this player that was stored before clock times were read. */
export function needsDetails(g: Game, username: string): boolean {
  const player = g.playerColor === 'w' ? g.white : g.black;
  return g.source === 'chesscom' && !g.clocks && player.toLowerCase() === username.toLowerCase();
}

/** Adds details that an earlier version of the app didn't store. Returns null when nothing is missing. */
function fillIn(old: Game, found: Game): Game | null {
  if (old.clocks || !found.clocks) return null;
  return {
    ...old,
    clocks: found.moves.join() === old.moves.join() ? found.clocks : [],
    timeControl: old.timeControl ?? found.timeControl,
    opening: old.opening ?? found.opening,
  };
}

const STORES = ['games', 'analyses', 'puzzles', 'attempts', 'meta'] as const;

/**
 * Every bulk replacement changes `generation`. Work that started before a
 * restore or an erase carries the earlier value, so its writes are discarded.
 */
export class Database {
  private constructor(private readonly db: IDBPDatabase<Schema>) {}

  static async open(name = 'chess-coach'): Promise<Database> {
    const db = await openDB<Schema>(name, 1, {
      upgrade(d) {
        d.createObjectStore('games', { keyPath: 'id' });
        d.createObjectStore('analyses', { keyPath: 'gameId' });
        d.createObjectStore('puzzles', { keyPath: 'id' });
        d.createObjectStore('attempts', { keyPath: 'id' });
        d.createObjectStore('meta');
      },
      blocking: (_c, _b, e) => (e.target as IDBDatabase).close(),
    });
    const database = new Database(db);
    await database.updateThemes();
    return database;
  }

  private async updateThemes(): Promise<void> {
    const tx = this.db.transaction(['analyses', 'meta'], 'readwrite');
    if ((await tx.objectStore('meta').get('themeVersion')) !== THEME_VERSION) {
      for (const a of await tx.objectStore('analyses').getAll()) {
        await tx.objectStore('analyses').put({ ...a, mistakes: a.mistakes.map(reclassify) });
      }
      await tx.objectStore('meta').put(THEME_VERSION, 'themeVersion');
    }
    await tx.done;
  }

  async load(): Promise<Data & { generation: number }> {
    const tx = this.db.transaction(STORES);
    const [games, analyses, puzzles, attempts, settings, months, generation] = await Promise.all([
      tx.objectStore('games').getAll(),
      tx.objectStore('analyses').getAll(),
      tx.objectStore('puzzles').getAll(),
      tx.objectStore('attempts').getAll(),
      tx.objectStore('meta').get('settings'),
      tx.objectStore('meta').get('months'),
      tx.objectStore('meta').get('generation'),
    ]);
    return {
      games, analyses, puzzles, attempts,
      settings: { ...DEFAULT_SETTINGS, ...(settings as Partial<Settings>) },
      months: (months as Data['months']) ?? {},
      generation: (generation as number) ?? 0,
    };
  }

  /** Adds new games, and fills in details that stored games are missing. */
  async addGames(
    games: Game[],
    generation: number,
    month?: { username: string; month: string; complete: boolean },
  ): Promise<{ added: number; updated: number }> {
    const tx = this.db.transaction(['games', 'meta'], 'readwrite');
    const meta = tx.objectStore('meta');
    if (((await meta.get('generation')) ?? 0) !== generation) return { added: 0, updated: 0 };
    const store = tx.objectStore('games');
    const existing = await store.getAll();
    const ids = new Map(existing.map((g) => [g.id, g]));
    const prints = new Map(existing.map((g) => [g.fingerprint, g]));
    let added = 0;
    let updated = 0;
    for (const g of games) {
      const old = ids.get(g.id) ?? prints.get(g.fingerprint);
      const next = old ? fillIn(old, g) : g;
      if (!next) continue;
      ids.set(next.id, next);
      prints.set(next.fingerprint, next);
      await store.put(next);
      if (old) updated++;
      else added++;
    }
    if (month) {
      // A game that Chess.com no longer lists can't be filled in, so stop asking for it.
      for (const g of ids.values()) {
        if (needsDetails(g, month.username) && monthOf(g) === month.month) await store.put({ ...g, clocks: [] });
      }
      const months = ((await meta.get('months')) as Data['months']) ?? {};
      months[month.username] = { ...months[month.username], [month.month]: month.complete };
      await meta.put(months, 'months');
    }
    await tx.done;
    return { added, updated };
  }

  /** Saves analysis, and creates a puzzle for each key mistake once it is done. */
  async saveAnalysis(a: Analysis, generation: number, now: number): Promise<boolean> {
    const tx = this.db.transaction(['games', 'analyses', 'puzzles', 'meta'], 'readwrite');
    const current = (await tx.objectStore('meta').get('generation')) ?? 0;
    if (current !== generation || !(await tx.objectStore('games').get(a.gameId))) return false;
    await tx.objectStore('analyses').put(a);
    if (a.status === 'done') {
      const puzzles = tx.objectStore('puzzles');
      for (const m of a.mistakes) {
        if (!(await puzzles.get(m.id))) await puzzles.put({ id: m.id, stage: 0, due: dayOf(now) });
      }
    }
    await tx.done;
    return true;
  }

  /** Records a result unless the puzzle already has one for the day. */
  async attempt(puzzleId: string, passed: boolean, now: number): Promise<boolean> {
    const tx = this.db.transaction(['puzzles', 'attempts'], 'readwrite');
    const puzzle = await tx.objectStore('puzzles').get(puzzleId);
    const earlier = await tx.objectStore('attempts').get(attemptId(puzzleId, dayOf(now)));
    const result = puzzle && recordAttempt(puzzle, earlier ? [earlier] : [], passed, now);
    if (!result) return false;
    await tx.objectStore('puzzles').put(result.puzzle);
    await tx.objectStore('attempts').put(result.attempt);
    await tx.done;
    return true;
  }

  async markReviewed(gameId: string, now: number): Promise<void> {
    const tx = this.db.transaction('games', 'readwrite');
    const g = await tx.store.get(gameId);
    if (g && !g.reviewedAt) await tx.store.put({ ...g, reviewedAt: now });
    await tx.done;
  }

  async clearAnalysis(gameId: string): Promise<void> {
    await this.db.delete('analyses', gameId);
  }

  async updateSettings(patch: Partial<Settings>): Promise<void> {
    const tx = this.db.transaction('meta', 'readwrite');
    const old = (await tx.store.get('settings')) as Partial<Settings> | undefined;
    await tx.store.put({ ...DEFAULT_SETTINGS, ...old, ...patch }, 'settings');
    await tx.done;
  }

  /** Replaces everything in one transaction. With no data, erases everything. */
  async replaceAll(data: Data | null): Promise<void> {
    const tx = this.db.transaction(STORES, 'readwrite');
    const generation = ((await tx.objectStore('meta').get('generation')) as number) ?? 0;
    for (const s of STORES) await tx.objectStore(s).clear();
    await tx.objectStore('meta').put(generation + 1, 'generation');
    await tx.objectStore('meta').put(THEME_VERSION, 'themeVersion');
    if (data) {
      for (const g of data.games) await tx.objectStore('games').put(g);
      for (const a of data.analyses) await tx.objectStore('analyses').put(a);
      for (const p of data.puzzles) await tx.objectStore('puzzles').put(p);
      for (const a of data.attempts) await tx.objectStore('attempts').put(a);
      await tx.objectStore('meta').put(data.settings, 'settings');
      await tx.objectStore('meta').put(data.months, 'months');
    }
    await tx.done;
  }
}
