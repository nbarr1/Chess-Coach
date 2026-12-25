import { useSyncExternalStore } from 'react';
import { analyzeGame, LIMITS } from '../core/analyze';
import { assignSide, type ParsedGame, parsePgnFile, sideOf } from '../core/pgn';
import { dayOf } from '../core/schedule';
import { findFocus, type Focus } from '../core/session';
import type { Analysis, Attempt, Color, Game, Mistake, Puzzle, Settings } from '../core/types';
import { createBackup, readBackup } from '../io/backup';
import { earlierMonth, fetchArchives, fetchMonth, monthIsComplete, monthsToCheck } from '../io/chesscom';
import { type Data, Database, DEFAULT_SETTINGS, monthOf, needsDetails } from '../io/db';
import { Engine } from '../io/engine';

export interface Progress {
  gameId: string;
  done: number;
  total: number;
}

export interface State {
  status: 'loading' | 'ready' | 'failed';
  games: Game[];
  analyses: Map<string, Analysis>;
  mistakes: Map<string, Mistake>;
  puzzles: Puzzle[];
  attempts: Attempt[];
  settings: Settings;
  months: Data['months'];
  /** Games that pass the player's time control settings. */
  included: Game[];
  focus: Focus | null;
  importing: boolean;
  notice: { kind: 'info' | 'error'; text: string } | null;
  progress: Progress | null;
  waitingForTab: boolean;
  engineError: string | null;
}

export const isIncluded = (g: Game, s: Settings) =>
  g.timeClass === 'unknown' || s.timeClasses.includes(g.timeClass);

class Stopped extends Error {}
class EngineFailure extends Error {}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

class Coach {
  state: State = {
    status: 'loading', games: [], analyses: new Map(), mistakes: new Map(), puzzles: [], attempts: [],
    settings: DEFAULT_SETTINGS, months: {}, included: [], focus: null, importing: false, notice: null,
    progress: null, waitingForTab: false, engineError: null,
  };
  readonly engine = new Engine(`${import.meta.env.BASE_URL}engine/stockfish-19-lite-single.js`);

  private listeners = new Set<() => void>();
  private db!: Database;
  private generation = 0;
  private analyzing = false;
  private channel = new BroadcastChannel('chess-coach');

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getState = () => this.state;

  private set(patch: Partial<State>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((fn) => fn());
  }

  async start() {
    try {
      this.db = await Database.open();
      await this.reload();
      this.channel.onmessage = () => void this.reload().then(() => this.analyze());
      this.set({ status: 'ready' });
      void this.analyze();
    } catch {
      this.set({ status: 'failed' });
    }
  }

  private async reload() {
    const { generation, analyses, ...d } = await this.db.load();
    this.generation = generation;
    const included = d.games.filter((g) => isIncluded(g, d.settings)).sort((a, b) => b.endTime - a.endTime);
    const byGame = new Map(analyses.map((a) => [a.gameId, a]));
    const mistakes = new Map(
      included.flatMap((g) => (byGame.get(g.id)?.mistakes ?? []).map((m) => [m.id, m] as const)),
    );
    this.set({ ...d, analyses: byGame, included, mistakes, focus: findFocus(included, byGame) });
  }

  private async changed() {
    await this.reload();
    this.channel.postMessage('changed');
  }

  dismissNotice = () => this.set({ notice: null });

  async updateSettings(patch: Partial<Settings>) {
    await this.db.updateSettings(patch);
    await this.changed();
    void this.analyze();
  }

  // Importing

  async importFromChessCom(which: 'new' | 'earlier' | 'details') {
    if (this.state.importing) return;
    const username = this.state.settings.username.toLowerCase();
    const generation = this.generation;
    this.set({ importing: true, notice: null });
    let added = 0;
    let updated = 0;
    let variants = 0;
    let unreadable = 0;
    let kept = 0;
    try {
      const archives = which === 'details' ? [] : await fetchArchives(username);
      const imported = this.state.months[username] ?? {};
      const earlier = earlierMonth(archives, imported);
      const months = which === 'details' ? this.monthsMissingDetails().slice(0, 1) : which === 'new' ? monthsToCheck(archives, imported) : earlier ? [earlier] : [];
      if (!archives.length && which !== 'details') {
        this.set({ notice: { kind: 'info', text: 'Chess.com lists no games for this player yet.' } });
        return;
      }
      for (const month of months) {
        await pause(1000);
        const r = await fetchMonth(username, month);
        const saved = await this.db.addGames(r.games, generation, {
          username, month, complete: monthIsComplete(month, Date.now()),
        });
        added += saved.added;
        updated += saved.updated;
        variants += r.variants;
        unreadable += r.unreadable;
        kept += r.games.filter((g) => !isIncluded(g, this.state.settings)).length;
      }
      const parts = [
        which === 'earlier' && !months.length
          ? 'Every month on Chess.com is already imported.'
          : added ? `Imported ${count(added, 'game')}.` : which === 'details' ? '' : 'No new games.',
      ].filter(Boolean);
      if (updated) parts.push(`Added clock times and openings to ${count(updated, 'game')}.`);
      if (!parts.length) parts.push('Chess.com had nothing to add to these games.');
      if (kept && added) parts.push('Some have a time control that your settings exclude.');
      if (variants && added) parts.push(`Skipped ${count(variants, 'variant game')}.`);
      if (unreadable) parts.push(`${count(unreadable, 'game')} couldn't be read.`);
      this.set({ notice: { kind: 'info', text: parts.join(' ') } });
    } catch (e) {
      const text = `${added ? `Imported ${count(added, 'game')} before stopping. ` : ''}${(e as Error).message}`;
      this.set({ notice: { kind: 'error', text } });
    } finally {
      await this.afterImport();
      this.set({ importing: false });
    }
  }

  /** Months with games stored before the app read clock times, newest first. */
  monthsMissingDetails(): string[] {
    const { games, settings } = this.state;
    const months = games.filter((g) => needsDetails(g, settings.username)).map(monthOf);
    return [...new Set(months)].sort().reverse();
  }

  /** Imports games whose side is known, and returns the rest for the player to resolve. */
  async importPgn(text: string): Promise<{ unresolved: ParsedGame[]; problems: string[] }> {
    const { games, problems } = parsePgnFile(text, Date.now());
    const resolved: Game[] = [];
    const unresolved: ParsedGame[] = [];
    for (const g of games) {
      const side = sideOf(g, this.state.settings.username);
      if (side) resolved.push(assignSide(g, side));
      else unresolved.push(g);
    }
    if (resolved.length) await this.addPgnGames(resolved);
    return { unresolved, problems };
  }

  async resolveSide(games: ParsedGame[], side: Color) {
    await this.addPgnGames(games.map((g) => assignSide(g, side)));
  }

  private async addPgnGames(games: Game[]) {
    const { added, updated } = await this.db.addGames(games, this.generation);
    const excluded = games.filter((g) => !isIncluded(g, this.state.settings)).length;
    const parts = [added ? `Imported ${count(added, 'game')}.` : updated ? '' : 'These games are already imported.'].filter(Boolean);
    if (updated) parts.push(`Added clock times and openings to ${count(updated, 'game')}.`);
    if (excluded) parts.push(`${count(excluded, 'game')} won't appear because your settings exclude that time control.`);
    this.set({ notice: { kind: 'info', text: parts.join(' ') } });
    await this.afterImport();
  }

  private async afterImport() {
    await this.reload();
    if (this.state.games.length && !this.state.settings.firstImportAt) {
      await this.db.updateSettings({ firstImportAt: Date.now() });
      void navigator.storage?.persist?.();
    }
    await this.changed();
    void this.analyze();
  }

  // Analysis

  private nextGame(): Game | undefined {
    return this.state.included.find((g) => {
      const status = this.state.analyses.get(g.id)?.status;
      return status === undefined || status === 'partial';
    });
  }

  private async analyze() {
    if (this.analyzing || this.state.settings.paused || this.state.engineError || !this.nextGame()) return;
    this.analyzing = true;
    try {
      if (navigator.locks) {
        this.set({ waitingForTab: true });
        await navigator.locks.request('chess-coach-analysis', async () => {
          this.set({ waitingForTab: false });
          await this.reload();
          await this.analyzeAll();
        });
      } else await this.analyzeAll();
    } catch {
      this.set({ engineError: "The browser couldn't save the analysis. Check its free storage, then try again." });
    } finally {
      this.analyzing = false;
      this.set({ progress: null, waitingForTab: false });
    }
  }

  private async analyzeAll() {
    for (let game = this.nextGame(); game && !this.state.settings.paused; game = this.nextGame()) {
      const { id, moves } = game;
      const generation = this.generation;
      const total = moves.length + 1;
      const resume = this.state.analyses.get(id)?.evals;
      this.set({ progress: { gameId: id, done: resume?.length ?? 0, total } });
      try {
        const result = await analyzeGame(
          game,
          async (fen, limits) => {
            if (this.state.settings.paused || generation !== this.generation) throw new Stopped();
            try {
              return await this.engine.search(fen, limits);
            } catch (e) {
              throw new EngineFailure((e as Error).message);
            }
          },
          {
            limits: LIMITS[this.state.settings.depth],
            resume,
            onProgress: async (evals) => {
              const partial: Analysis = { gameId: id, status: 'partial', evals, accuracy: null, mistakes: [] };
              if (!(await this.db.saveAnalysis(partial, generation, Date.now()))) throw new Stopped();
              this.set({ progress: { gameId: id, done: evals.length, total } });
            },
          },
        );
        await this.db.saveAnalysis(result, generation, Date.now());
      } catch (e) {
        if (e instanceof EngineFailure) {
          this.set({ engineError: e.message });
          await this.reload();
          return;
        }
        if (!(e instanceof Stopped)) {
          const error = (e as Error).message;
          await this.db.saveAnalysis(
            { gameId: id, status: 'error', evals: [], accuracy: null, mistakes: [], error }, generation, Date.now(),
          );
        }
      }
      await this.changed();
    }
  }

  async retryAnalysis(gameId?: string) {
    if (gameId) await this.db.clearAnalysis(gameId);
    this.set({ engineError: null });
    await this.changed();
    void this.analyze();
  }

  // Practice

  async attempt(puzzleId: string, passed: boolean) {
    if (await this.db.attempt(puzzleId, passed, Date.now())) await this.changed();
  }

  async markReviewed(gameId: string) {
    await this.db.markReviewed(gameId, Date.now());
    await this.changed();
  }

  // Data

  async backup() {
    const now = Date.now();
    const { generation: _g, ...data } = await this.db.load();
    data.settings.lastBackupAt = now;
    const url = URL.createObjectURL(new Blob([createBackup(data, now)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `chess-coach-${dayOf(now)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    await this.updateSettings({ lastBackupAt: now });
  }

  readBackup = (text: string) => readBackup(text);

  async replaceAll(data: Data | null) {
    await this.db.replaceAll(data);
    this.set({ notice: null, engineError: null });
    await this.changed();
    void this.analyze();
  }
}

export const coach = new Coach();
export const useCoach = () => useSyncExternalStore(coach.subscribe, coach.getState);
