import { assignSide, parsePgn, sideOf } from '../core/pgn';
import type { Game, TimeClass } from '../core/types';

const API = 'https://api.chess.com/pub/player/';
const DAY = 86_400_000;

export class ImportError extends Error {}

export const validUsername = (name: string) => /^[A-Za-z0-9_-]{2,30}$/.test(name);

async function get(url: string): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  } catch {
    throw new ImportError(
      "Chess.com didn't return a usable response. Check your connection and try again later, or upload a PGN file.",
    );
  }
  if (res.status === 404 || res.status === 410) {
    throw new ImportError('Chess.com has no public player with that username. Check the spelling.');
  }
  if (res.status === 403 || res.status === 429) {
    throw new ImportError(
      'Chess.com is limiting requests from your connection. Wait a while before trying again, or upload a PGN file.',
    );
  }
  if (!res.ok) {
    throw new ImportError(`Chess.com returned an error (${res.status}). Try again later, or upload a PGN file.`);
  }
  try {
    return await res.json();
  } catch {
    throw new ImportError('Chess.com returned data this app can\'t read. Try again later, or upload a PGN file.');
  }
}

/** The months in which the player has games, as YYYY/MM, oldest first. */
export async function fetchArchives(username: string): Promise<string[]> {
  const data = (await get(`${API}${username.toLowerCase()}/games/archives`)) as { archives?: unknown };
  if (!Array.isArray(data?.archives)) throw new ImportError('Chess.com returned data this app can\'t read.');
  return data.archives
    .map((url) => /\/games\/(\d{4}\/\d\d)$/.exec(String(url))?.[1])
    .filter((m): m is string => !!m)
    .sort();
}

interface FeedGame {
  url?: string;
  pgn?: string;
  rules?: string;
  time_class?: string;
  end_time?: number;
}

export async function fetchMonth(
  username: string,
  month: string,
): Promise<{ games: Game[]; variants: number; unreadable: number }> {
  const data = (await get(`${API}${username.toLowerCase()}/games/${month}`)) as { games?: FeedGame[] };
  if (!Array.isArray(data?.games)) throw new ImportError('Chess.com returned data this app can\'t read.');
  const out = { games: [] as Game[], variants: 0, unreadable: 0 };
  for (const g of data.games) {
    if (g.rules !== 'chess') {
      out.variants++;
      continue;
    }
    try {
      const at = g.end_time ? g.end_time * 1000 : Date.now();
      const parsed = parsePgn(g.pgn ?? '', at);
      const side = sideOf(parsed, username);
      if (!side) throw new Error('The player is not in this game.');
      const known: TimeClass[] = ['bullet', 'blitz', 'rapid', 'daily'];
      out.games.push({
        ...assignSide(parsed, side),
        source: 'chesscom',
        endTime: at,
        timeClass: known.find((t) => t === g.time_class) ?? parsed.timeClass,
      });
    } catch {
      out.unreadable++;
    }
  }
  return out;
}

/** True once a month has ended and Chess.com has had two days to finish its archive. */
export function monthIsComplete(month: string, now: number): boolean {
  const [y, m] = month.split('/').map(Number);
  return now > Date.UTC(y, m, 1) + 2 * DAY;
}

/** `imported` maps each month to whether it was complete when it was last read. */
export function monthsToCheck(archives: string[], imported: Record<string, boolean>): string[] {
  const newest = archives.at(-1);
  return archives.filter((m) => (m === newest && !imported[m]) || imported[m] === false).reverse();
}

export function earlierMonth(archives: string[], imported: Record<string, boolean>): string | null {
  return archives.filter((m) => !(m in imported)).at(-1) ?? null;
}
