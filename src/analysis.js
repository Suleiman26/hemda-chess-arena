// Game review with Stockfish, in the player's own browser.
// Each move is judged by how much it lowered the mover's chances (expected
// points, from the engine's evaluation), and a good piece sacrifice that is the
// best or nearly best move is "brilliant".
import { Chess } from 'chess.js';
import { sb } from './core.js';

const ENGINE_URL = 'engine/stockfish-19-lite-single.js';
const VERSION = 2;
// Same answer on every phone and computer: a fixed search depth, one thread,
// and an emptied hash before every position (never a time limit, which gives
// a slow phone a shallower search than a fast laptop).
const DEPTH = 13;

export const KINDS = {
  brilliant: { he: 'מבריק', sym: '!!', desc: 'הקרבה טובה: מוותרים על כלי ומקבלים יותר' },
  best: { he: 'הכי טוב', sym: '✦', desc: 'המהלך שהמנוע היה בוחר' },
  good: { he: 'טוב', sym: '✓', desc: 'כמעט כמו המהלך הטוב ביותר' },
  inaccuracy: { he: 'לא מדויק', sym: '?!', desc: 'החמיר קצת את המצב' },
  mistake: { he: 'שגיאה', sym: '?', desc: 'החמיר את המצב' },
  blunder: { he: 'בלאנדר', sym: '??', desc: 'שגיאה גסה שמשנה את המשחק' },
};
export const ORDER = ['brilliant', 'best', 'good', 'inaccuracy', 'mistake', 'blunder'];

// ---------- engine ----------
class Engine {
  constructor() {
    this.w = new Worker(ENGINE_URL);
    this.queue = Promise.resolve();
    this.listener = null;
    this.w.onmessage = (e) => this.listener && this.listener(String(e.data));
    this.ready = this.cmd('uci', (l) => l === 'uciok')
      .then(() => {
        this.w.postMessage('setoption name Threads value 1');
        this.w.postMessage('setoption name Hash value 16');
        return this.cmd('isready', (l) => l === 'readyok');
      });
  }
  cmd(text, done) {
    return new Promise((resolve) => {
      this.listener = (line) => {
        if (done(line)) {
          this.listener = null;
          resolve();
        }
      };
      this.w.postMessage(text);
    });
  }
  // evaluation of a position, from the side to move: { cp | mate, best, pv }
  evaluate(fen) {
    this.queue = this.queue.then(() =>
      this.ready
        .then(() => {
          this.w.postMessage('ucinewgame');
          return this.cmd('isready', (l) => l === 'readyok');
        })
        .then(
        () =>
          new Promise((resolve) => {
            let last = {};
            this.listener = (line) => {
              if (line.startsWith('info') && line.includes(' pv ') && !/multipv [2-9]/.test(line)) {
                const cp = line.match(/score cp (-?\d+)/);
                const mate = line.match(/score mate (-?\d+)/);
                last = { cp: cp ? +cp[1] : null, mate: mate ? +mate[1] : null, pv: line.split(' pv ')[1].trim().split(' ') };
              } else if (line.startsWith('bestmove')) {
                this.listener = null;
                resolve({ ...last, best: line.split(' ')[1] });
              }
            };
            this.w.postMessage('position fen ' + fen);
            this.w.postMessage('go depth ' + DEPTH);
          }),
      ),
    );
    return this.queue;
  }
  stop() {
    try {
      this.w.terminate();
    } catch (e) {}
  }
}

// chance to score for White (0..1) from an evaluation in White's view
function whiteWin(ev) {
  if (ev.mate != null) return ev.mate > 0 ? 1 : 0;
  return 1 / (1 + Math.exp(-0.00368208 * ev.cp));
}
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
function material(chess, color) {
  let s = 0;
  for (const row of chess.board()) for (const sq of row) if (sq) s += (sq.color === color ? 1 : -1) * VALUE[sq.type];
  return s;
}

function classify(loss, isBest) {
  if (isBest || loss < 0.005) return 'best';
  if (loss < 0.05) return 'good';
  if (loss < 0.1) return 'inaccuracy';
  if (loss < 0.2) return 'mistake';
  return 'blunder';
}

// A sacrifice: after the move, the opponent's best line wins at least two
// points of material back from the mover (beyond any trade), yet the move does
// not cost chances. Not counted when the mover was already winning easily.
function isSacrifice(fenBefore, uci, pvAfter, mover) {
  const c = new Chess(fenBefore);
  const start = material(c, mover);
  let mv;
  try {
    mv = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  } catch (e) {
    return false;
  }
  if (mv.piece === 'p' || mv.piece === 'k') return false;
  // play the opponent's best reply, my answer and his next move; if I am still
  // two points down, it was not a trade but a real sacrifice
  const line = (pvAfter || []).slice(0, pvAfter && pvAfter.length >= 3 ? 3 : 1);
  if (!line.length) return false;
  for (const m of line) {
    try {
      c.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] });
    } catch (e) {
      return false;
    }
  }
  return material(c, mover) - start <= -2;
}

// per-move accuracy from the loss of winning chances (in %), averaged per player
const moveAccuracy = (lossPct) => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * lossPct) - 3.1669));

// The review saved for this game, if someone already ran it (everyone sees that one).
export async function savedReview(gameId, sans) {
  const { data } = await sb.from('game_reviews').select('version, data').eq('game_id', gameId).maybeSingle();
  return data && data.version >= VERSION && data.data.moves.length === sans.length ? data.data : null;
}

export async function analyseGame(gameId, sans, onProgress) {
  const shared = await savedReview(gameId, sans);
  if (shared) return shared;
  const result = await runAnalysis(sans, onProgress);
  // keep the first one saved; if another player beat us to it, show theirs
  const { data, error } = await sb.rpc('save_review', { p_game: gameId, p_version: VERSION, p_data: result });
  if (error) console.warn('review not saved', error.message);
  return data && data.moves ? data : result;
}

async function runAnalysis(sans, onProgress) {

  const chess = new Chess();
  const fens = [chess.fen()];
  const ucis = [];
  for (const s of sans) {
    const m = chess.move(s);
    ucis.push(m.lan);
    fens.push(chess.fen());
  }
  const eng = new Engine();
  const evals = []; // White's view
  try {
    for (let i = 0; i < fens.length; i++) {
      const c = new Chess(fens[i]);
      let ev = { cp: 0, mate: null, best: null, pv: [] };
      if (!c.isGameOver()) ev = await eng.evaluate(fens[i]);
      const sign = c.turn() === 'w' ? 1 : -1;
      // after checkmate the side to move has lost
      if (c.isCheckmate()) evals.push({ cp: null, mate: c.turn() === 'w' ? -1 : 1, best: null, pv: [] });
      else evals.push({ cp: ev.cp == null ? null : ev.cp * sign, mate: ev.mate == null ? null : ev.mate * sign, best: ev.best, pv: ev.pv || [] });
      if (onProgress) onProgress(i + 1, fens.length);
    }
  } finally {
    eng.stop();
  }

  const moves = [];
  const acc = { w: [], b: [] };
  for (let i = 0; i < sans.length; i++) {
    const mover = i % 2 === 0 ? 'w' : 'b';
    const before = whiteWin(evals[i]);
    const after = whiteWin(evals[i + 1]);
    const mBefore = mover === 'w' ? before : 1 - before;
    const mAfter = mover === 'w' ? after : 1 - after;
    const loss = Math.max(0, mBefore - mAfter);
    const isBest = evals[i].best === ucis[i];
    let kind = classify(loss, isBest);
    if ((kind === 'best' || (kind === 'good' && loss < 0.02)) && mBefore < 0.95 && mAfter > 0.35 && isSacrifice(fens[i], ucis[i], evals[i + 1].pv, mover)) kind = 'brilliant';
    let bestSan = null;
    if (!isBest && evals[i].best) {
      try {
        const c = new Chess(fens[i]);
        bestSan = c.move({ from: evals[i].best.slice(0, 2), to: evals[i].best.slice(2, 4), promotion: evals[i].best[4] }).san;
      } catch (e) {}
    }
    moves.push({ san: sans[i], uci: ucis[i], kind, loss: +loss.toFixed(3), best: evals[i].best, bestSan, evalAfter: evals[i + 1] });
    acc[mover].push(moveAccuracy(loss * 100));
  }
  const avg = (a) => (a.length ? Math.round((a.reduce((s, x) => s + x, 0) / a.length) * 10) / 10 : null);
  const count = (c) => Object.fromEntries(ORDER.map((k) => [k, moves.filter((m, i) => (i % 2 === 0 ? 'w' : 'b') === c && m.kind === k).length]));
  const result = { moves, accuracy: { w: avg(acc.w), b: avg(acc.b) }, counts: { w: count('w'), b: count('b') }, start: evals[0] };
  return result;
}

export function evalText(ev) {
  if (!ev) return '';
  if (ev.mate != null) return ev.mate === 0 ? 'מט' : `מט ב-${Math.abs(ev.mate)} ל${ev.mate > 0 ? 'לבן' : 'שחור'}`;
  const v = ev.cp / 100;
  return (v > 0 ? '+' : '') + v.toFixed(1);
}
