import { Chess, DEFAULT_POSITION } from 'chess.js';
import { openingOf } from './openings';
import type { Color, Game, TimeClass } from './types';

/** Splits text that holds several games, ignoring tag-like text inside comments. */
export function splitPgn(text: string): string[] {
  const games: string[] = [];
  let lines: string[] = [];
  let depth = 0;
  let sawMoves = false;
  const flush = () => {
    if (lines.join('').trim()) games.push(lines.join('\n').trim());
    lines = [];
    sawMoves = false;
  };
  for (const line of text.replace(/^\uFEFF/, '').split(/\r\n?|\n/)) {
    const isTag = depth === 0 && /^\s*\[\w+\s+"/.test(line);
    if (isTag && sawMoves) flush();
    lines.push(line);
    if (isTag) continue;
    if (line.trim()) sawMoves = true;
    for (const ch of line) {
      if (ch === '{') depth = 1;
      else if (ch === '}') depth = 0;
      else if (ch === ';' && depth === 0) break;
    }
  }
  flush();
  return games;
}

export function hash(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

export function timeClassOf(control: string | undefined): TimeClass {
  if (!control) return 'unknown';
  if (/^1\/\d+$/.test(control)) return 'daily';
  const m = /^(\d+)(?:\+(\d+(?:\.\d+)?))?$/.exec(control);
  if (!m) return 'unknown';
  const seconds = Number(m[1]) + 40 * Number(m[2] ?? 0);
  return seconds < 180 ? 'bullet' : seconds < 600 ? 'blitz' : 'rapid';
}

/** Returns a normalized game link, or undefined when the link is not a Chess.com game. */
export function chessComUrl(link: string | undefined): string | undefined {
  const m = /^https?:\/\/(?:www\.)?chess\.com\/(?:game\/)?(live|daily)(?:\/game)?\/(\d+)/.exec(link ?? '');
  return m ? `https://www.chess.com/game/${m[1]}/${m[2]}` : undefined;
}

/** A game without the player's side, which a PGN alone does not state. */
export type ParsedGame = Omit<Game, 'playerColor' | 'playerRating' | 'opponentRating' | 'result'> & {
  whiteRating?: number;
  blackRating?: number;
  winner: Color | 'draw';
};

/** Reads the clock comments that Chess.com and Lichess write after each move. */
function readClocks(chess: Chess): (number | null)[] {
  const byFen = new Map(chess.getComments().map((c) => [c.fen, c.comment]));
  const clocks = chess.history({ verbose: true }).map((m) => {
    const t = /\[%clk\s+(\d+):(\d\d):(\d\d(?:\.\d+)?)\]/.exec(byFen.get(m.after) ?? '');
    return t ? Number(t[1]) * 3600 + Number(t[2]) * 60 + Number(t[3]) : null;
  });
  return clocks.some((c) => c !== null) ? clocks : [];
}

export class PgnError extends Error {}

function endTimeOf(h: Record<string, string>, fallback: number): number {
  const date = /^(\d{4})\.(\d\d)\.(\d\d)$/;
  const time = /^(\d\d):(\d\d):(\d\d)/;
  const d = date.exec(h.EndDate ?? '') ?? date.exec(h.UTCDate ?? '') ?? date.exec(h.Date ?? '');
  if (!d) return fallback;
  const t = time.exec((h.EndDate ? h.EndTime : h.UTCTime) ?? '');
  const at = Date.UTC(+d[1], +d[2] - 1, +d[3], +(t?.[1] ?? 12), +(t?.[2] ?? 0), +(t?.[3] ?? 0));
  return Number.isNaN(at) ? fallback : at;
}

export function parsePgn(pgn: string, now: number): ParsedGame {
  const chess = new Chess();
  try {
    chess.loadPgn(pgn);
  } catch (e) {
    throw new PgnError(`The moves can't be read: ${(e as Error).message.split('\n')[0]}`);
  }
  const h = chess.getHeaders();
  if (h.Variant && !/^(standard|chess)$/i.test(h.Variant)) {
    throw new PgnError(`${h.Variant} is a chess variant, which this app doesn't support.`);
  }
  const moves = chess.history();
  if (!moves.length) throw new PgnError('The game has no moves.');
  let winner: Color | 'draw';
  if (h.Result === '1-0') winner = 'w';
  else if (h.Result === '0-1') winner = 'b';
  else if (h.Result === '1/2-1/2') winner = 'draw';
  else if (chess.isCheckmate()) winner = chess.turn() === 'w' ? 'b' : 'w';
  else if (chess.isDraw()) winner = 'draw';
  else throw new PgnError('The game has no result, so it might be unfinished.');

  const url = chessComUrl(h.Link) ?? chessComUrl(h.Site);
  const white = h.White || '?';
  const black = h.Black || '?';
  const initialFen = h.FEN || DEFAULT_POSITION;
  const fingerprint = hash(
    [white.toLowerCase(), black.toLowerCase(), h.Date ?? '', initialFen, moves.join(' ')].join('|'),
  );
  const rating = (s: string | undefined) => (s && /^\d{2,4}$/.test(s) ? Number(s) : undefined);
  return {
    id: url ?? `pgn:${fingerprint}`,
    fingerprint,
    source: 'pgn',
    url,
    white,
    black,
    whiteRating: rating(h.WhiteElo),
    blackRating: rating(h.BlackElo),
    winner,
    timeClass: timeClassOf(h.TimeControl),
    endTime: endTimeOf(h, now),
    initialFen,
    moves,
    clocks: readClocks(chess),
    timeControl: h.TimeControl,
    opening: openingOf(h),
  };
}

export function assignSide(p: ParsedGame, side: Color): Game {
  const { whiteRating, blackRating, winner, ...game } = p;
  return {
    ...game,
    playerColor: side,
    playerRating: side === 'w' ? whiteRating : blackRating,
    opponentRating: side === 'w' ? blackRating : whiteRating,
    result: winner === 'draw' ? 'draw' : winner === side ? 'win' : 'loss',
  };
}

export function sideOf(p: Pick<ParsedGame, 'white' | 'black'>, username: string): Color | null {
  const name = username.toLowerCase();
  if (!name) return null;
  if (p.white.toLowerCase() === name) return 'w';
  if (p.black.toLowerCase() === name) return 'b';
  return null;
}

export interface PgnFile {
  games: ParsedGame[];
  problems: string[];
}

export function parsePgnFile(text: string, now: number): PgnFile {
  const out: PgnFile = { games: [], problems: [] };
  splitPgn(text).forEach((pgn, i) => {
    try {
      out.games.push(parsePgn(pgn, now));
    } catch (e) {
      out.problems.push(`Game ${i + 1}: ${(e as Error).message}`);
    }
  });
  return out;
}
