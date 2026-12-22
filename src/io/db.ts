import { type DBSchema, type IDBPDatabase, openDB } from 'idb';
import { attemptId, dayOf, recordAttempt } from '../core/schedule';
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
    return new Database(db);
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

  /** Adds games that are not already stored, and returns how many were new. */
  async addGames(
    games: Game[],
    generation: number,
    month?: { username: string; month: string; complete: boolean },
  ): Promise<number> {
    const tx = this.db.transaction(['games', 'meta'], 'readwrite');
    const meta = tx.objectStore('meta');
    if (((await meta.get('generation')) ?? 0) !== generation) return 0;
    const store = tx.objectStore('games');
    const existing = await store.getAll();
    const ids = new Set(existing.map((g) => g.id));
    const prints = new Set(existing.map((g) => g.fingerprint));
    let added = 0;
    for (const g of games) {
      if (ids.has(g.id) || prints.has(g.fingerprint)) continue;
      ids.add(g.id);
      prints.add(g.fingerprint);
      await store.put(g);
      added++;
    }
    if (month) {
      const months = ((await meta.get('months')) as Data['months']) ?? {};
      months[month.username] = { ...months[month.username], [month.month]: month.complete };
      await meta.put(months, 'months');
    }
    await tx.done;
    return added;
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
