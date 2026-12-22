import type { Limits } from '../core/analyze';
import type { SearchResult } from '../core/types';

interface Job {
  fen: string;
  limits: Limits;
  urgent: boolean;
  resolve: (r: SearchResult) => void;
  reject: (e: Error) => void;
}

/** Reads one UCI "info" line and converts its score to White's point of view. */
export function parseInfo(line: string, whiteToMove: boolean): SearchResult | null {
  if (/\b(upperbound|lowerbound)\b/.test(line)) return null;
  const score = /\bscore (cp|mate) (-?\d+)/.exec(line);
  const pv = / pv (.+)$/.exec(line);
  if (!score || !pv) return null;
  const value = Number(score[2]) * (whiteToMove ? 1 : -1);
  const moves = pv[1].trim().split(/\s+/);
  return { [score[1]]: value, best: moves[0], pv: moves };
}

/** Runs one search at a time. Urgent searches go ahead of waiting background work. */
export class Engine {
  private worker: Worker | null = null;
  private jobs: Job[] = [];
  private current: { job: Job; last: SearchResult | null; timer: number } | null = null;
  private ready = false;

  constructor(private readonly url: string) {}

  search(fen: string, limits: Limits, urgent = false): Promise<SearchResult> {
    return new Promise((resolve, reject) => {
      const job = { fen, limits, urgent, resolve, reject };
      const at = urgent ? this.jobs.findIndex((j) => !j.urgent) : -1;
      if (at === -1) this.jobs.push(job);
      else this.jobs.splice(at, 0, job);
      this.start();
      this.next();
    });
  }

  private start() {
    if (this.worker) return;
    this.ready = false;
    const worker = new Worker(this.url);
    this.worker = worker;
    worker.onmessage = (e) => this.receive(String(e.data));
    worker.onerror = () => this.fail(new Error('The chess engine stopped. Reload the page to try again.'));
    worker.postMessage('uci');
    worker.postMessage('setoption name Hash value 32');
    worker.postMessage('isready');
  }

  private receive(line: string) {
    if (line === 'readyok') {
      this.ready = true;
      this.next();
      return;
    }
    const cur = this.current;
    if (!cur) return;
    if (line.startsWith('info ')) {
      cur.last = parseInfo(line, cur.job.fen.split(' ')[1] === 'w') ?? cur.last;
    } else if (line.startsWith('bestmove ')) {
      clearTimeout(cur.timer);
      this.current = null;
      const best = line.split(' ')[1];
      if (!cur.last || best === '(none)') cur.job.reject(new Error("The chess engine couldn't evaluate a position."));
      else cur.job.resolve(cur.last.best === best ? cur.last : { ...cur.last, best, pv: [best] });
      this.next();
    }
  }

  private next() {
    if (!this.ready || this.current || !this.worker) return;
    const job = this.jobs.shift();
    if (!job) return;
    const timer = window.setTimeout(
      () => this.fail(new Error('The chess engine stopped responding. Reload the page to try again.')),
      job.limits.movetime + 30_000,
    );
    this.current = { job, last: null, timer };
    this.worker.postMessage(`position fen ${job.fen}`);
    const depth = job.limits.depth ? `depth ${job.limits.depth} ` : '';
    this.worker.postMessage(`go ${depth}movetime ${job.limits.movetime}`);
  }

  private fail(error: Error) {
    this.worker?.terminate();
    this.worker = null;
    const jobs = this.current ? [this.current.job, ...this.jobs] : this.jobs;
    if (this.current) clearTimeout(this.current.timer);
    this.current = null;
    this.jobs = [];
    jobs.forEach((j) => j.reject(error));
  }
}
