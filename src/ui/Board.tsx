import { Chess, type Square } from 'chess.js';
import { type CSSProperties, useEffect, useId, useState } from 'react';
import { Chessboard } from 'react-chessboard';
import { toUci } from '../core/tactics';
import type { Color } from '../core/types';

const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' } as const;

function describe(fen: string): string {
  const pieces = new Chess(fen).board().flat().filter((p) => p !== null);
  const side = (c: Color) =>
    pieces.filter((p) => p.color === c).map((p) => `${NAMES[p.type]} ${p.square}`).join(', ');
  return `White: ${side('w')}. Black: ${side('b')}.`;
}

interface Props {
  fen: string;
  orientation: Color;
  /** Squares of the last move, or of the move being discussed. */
  marked?: string;
  arrow?: string;
  onMove?: (uci: string) => void;
}

export function Board({ fen, orientation, marked, arrow, onMove }: Props) {
  const id = useId().replace(/\W/g, '');
  const [from, setFrom] = useState<string | null>(null);
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);
  const [text, setText] = useState('');
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    setFrom(null);
    setPromotion(null);
    setText('');
    setInvalid(false);
  }, [fen]);

  const chess = new Chess(fen);
  const legal = onMove ? chess.moves({ verbose: true }) : [];

  function tryMove(a: string, b: string): boolean {
    const options = legal.filter((m) => m.from === a && m.to === b);
    if (!options.length || !onMove) return false;
    setFrom(null);
    if (options.length > 1) {
      setPromotion({ from: a, to: b });
      return false;
    }
    onMove(toUci(options[0]));
    return true;
  }

  function submit(value: string) {
    const typed = value.trim();
    const byUci = legal.find((m) => toUci(m) === typed.toLowerCase());
    if (byUci) return onMove?.(toUci(byUci));
    try {
      onMove?.(toUci(new Chess(fen).move(typed)));
    } catch {
      setInvalid(true);
    }
  }

  const styles: Record<string, CSSProperties> = {};
  if (marked) {
    styles[marked.slice(0, 2)] = { background: 'var(--mark)' };
    styles[marked.slice(2, 4)] = { background: 'var(--mark)' };
  }
  if (from) {
    styles[from] = { background: 'var(--pick)' };
    for (const m of legal.filter((x) => x.from === from)) {
      styles[m.to] = {
        ...styles[m.to],
        backgroundImage: m.captured
          ? 'radial-gradient(circle, transparent 58%, var(--dot) 60%)'
          : 'radial-gradient(circle, var(--dot) 17%, transparent 19%)',
      };
    }
  }

  return (
    <div className="board">
      <div className="board-frame" data-fen={fen}>
        <Chessboard
          options={{
            id,
            position: fen,
            boardOrientation: orientation === 'w' ? 'white' : 'black',
            allowDragging: !!onMove,
            allowDrawingArrows: false,
            canDragPiece: ({ piece }) => !!onMove && piece.pieceType[0] === chess.turn(),
            onPieceDrop: ({ sourceSquare, targetSquare }) =>
              targetSquare ? tryMove(sourceSquare, targetSquare) : false,
            onSquareClick: ({ square }) => {
              if (!onMove) return;
              if (from && tryMove(from, square)) return;
              const piece = chess.get(square as Square);
              setFrom(piece?.color === chess.turn() && square !== from ? square : null);
            },
            squareStyles: styles,
            arrows: arrow
              ? [{ startSquare: arrow.slice(0, 2), endSquare: arrow.slice(2, 4), color: 'var(--arrow)' }]
              : [],
            darkSquareStyle: { backgroundColor: 'var(--dark-square)' },
            lightSquareStyle: { backgroundColor: 'var(--light-square)' },
            darkSquareNotationStyle: { color: 'var(--light-square)' },
            lightSquareNotationStyle: { color: 'var(--square-text)' },
            animationDurationInMs: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180,
          }}
        />
        {promotion && (
          <div className="promotion" role="group" aria-label="Choose a promotion piece">
            {(['q', 'r', 'b', 'n'] as const).map((p) => (
              <button key={p} type="button" autoFocus={p === 'q'} onClick={() => onMove?.(promotion.from + promotion.to + p)}>
                {NAMES[p]}
              </button>
            ))}
            <button type="button" className="plain" onClick={() => setPromotion(null)}>Cancel</button>
          </div>
        )}
      </div>
      <p className="visually-hidden">{describe(fen)}</p>
      {onMove && (
        <form
          className="type-move"
          onSubmit={(e) => {
            e.preventDefault();
            submit(text);
          }}
        >
          <label htmlFor={`${id}-move`}>Or type a move</label>
          <input
            id={`${id}-move`} value={text} placeholder="Nf3" autoComplete="off" autoCapitalize="off" spellCheck={false}
            aria-invalid={invalid} aria-describedby={invalid ? `${id}-error` : undefined}
            onChange={(e) => {
              setText(e.target.value);
              setInvalid(false);
            }}
          />
          <button type="submit" disabled={!text.trim()}>Play move</button>
          {invalid && <span id={`${id}-error`} role="alert" className="error-text">That move isn't legal here.</span>}
        </form>
      )}
    </div>
  );
}
