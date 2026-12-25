export type Color = 'w' | 'b';
export type TimeClass = 'bullet' | 'blitz' | 'rapid' | 'daily' | 'unknown';
export type Phase = 'opening' | 'middlegame' | 'endgame';
export type Theme =
  | 'allowed-mate' | 'missed-mate' | 'hanging-piece' | 'missed-capture'
  | 'allowed-fork' | 'missed-fork'
  | 'allowed-discovery' | 'missed-discovery' | 'allowed-skewer' | 'missed-skewer'
  | 'allowed-pin' | 'missed-pin' | 'allowed-trap' | 'missed-trap'
  | 'other';

export interface Game {
  id: string;
  /** Matches the same game across the Chess.com feed and uploaded PGN files. */
  fingerprint: string;
  source: 'chesscom' | 'pgn';
  url?: string;
  white: string;
  black: string;
  playerColor: Color;
  playerRating?: number;
  opponentRating?: number;
  result: 'win' | 'loss' | 'draw';
  timeClass: TimeClass;
  endTime: number;
  initialFen: string;
  moves: string[];
  /**
   * Seconds left after each move. An empty list means the source has no clock
   * times, and a missing one means the game was stored before they were read.
   */
  clocks?: (number | null)[];
  /** Starting seconds and increment, such as 600 or 180+2. */
  timeControl?: string;
  /** The opening's name without its variation. */
  opening?: string;
  reviewedAt?: number;
}

/** A score from White's point of view. A mate of 3 means White mates in 3. */
export interface Score {
  cp?: number;
  mate?: number;
  /** Set when the game is over in this position. */
  final?: 'w' | 'b' | 'draw';
}

export interface Evaluation extends Score {
  best?: string;
}

export interface SearchResult extends Evaluation {
  /** Principal variation in UCI notation. */
  pv: string[];
}

export interface Mistake {
  id: string;
  gameId: string;
  ply: number;
  fen: string;
  color: Color;
  played: string;
  best: string;
  bestLine: string[];
  replyLine: string[];
  winBefore: number;
  winAfter: number;
  theme: Theme;
  phase: Phase;
}

export interface Analysis {
  gameId: string;
  status: 'partial' | 'done' | 'error';
  evals: Evaluation[];
  /** The player's estimated accuracy, or null when the player made no moves. */
  accuracy: number | null;
  mistakes: Mistake[];
  error?: string;
}

export interface Puzzle {
  id: string;
  stage: number;
  /** Local calendar day, as YYYY-MM-DD. */
  due: string;
}

/** The first result for one puzzle on one day. */
export interface Attempt {
  id: string;
  puzzleId: string;
  day: string;
  at: number;
  passed: boolean;
}

export interface Settings {
  username: string;
  timeClasses: TimeClass[];
  depth: 'standard' | 'deep';
  paused: boolean;
  lastBackupAt?: number;
  firstImportAt?: number;
}
