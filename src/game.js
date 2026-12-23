// One online game: board, clocks, moves, draw offer, resign.
// Moves are sent to the server, which checks them and runs the clocks; the board
// follows the server through a live subscription (with a slow poll as a backup).
import { Chess } from 'chess.js';
import { Chessground } from '@lichess-org/chessground';
import { analyseGame, savedReview, KINDS, ORDER, evalText } from './analysis.js';
import { sb, state, esc, $, toast, names, serverNow, fmtClock, termHe, tc, onLeave, syncClock, avatar, hydrateAvatars, flame, gradeLabel } from './core.js';

function legalDests(chess) {
  const m = new Map();
  for (const mv of chess.moves({ verbose: true })) {
    if (!m.has(mv.from)) m.set(mv.from, []);
    m.get(mv.from).push(mv.to);
  }
  return m;
}
function pickPromotion(host, color) {
  return new Promise((resolve) => {
    const glyph = color === 'w' ? { q: '♕', r: '♖', b: '♗', n: '♘' } : { q: '♛', r: '♜', b: '♝', n: '♞' };
    const label = { q: 'מלכה', r: 'צריח', b: 'רץ', n: 'פרש' };
    const box = document.createElement('div');
    box.className = 'promo';
    box.innerHTML = '<div class="promo-card"><div class="promo-title">למה להכתיר?</div><div class="promo-row"></div></div>';
    for (const k of ['q', 'r', 'b', 'n']) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'promo-btn';
      b.innerHTML = `<span class="promo-glyph">${glyph[k]}</span><span>${label[k]}</span>`;
      b.onclick = () => {
        box.remove();
        resolve(k);
      };
      box.querySelector('.promo-row').appendChild(b);
    }
    host.appendChild(box);
  });
}

export async function mountGame(host, gameId, opts = {}) {
  const me = state.user.id;
  // this game's own cleanup (another game may replace it on the same screen)
  const cleanup = [];
  const later = (fn) => cleanup.push(fn);
  const destroy = () => {
    while (cleanup.length) {
      try {
        cleanup.pop()();
      } catch (e) {}
    }
  };
  onLeave(() => { document.body.classList.remove('in-game'); destroy(); });
  let g = (await sb.from('games').select('*').eq('id', gameId).single()).data;
  if (!g) {
    host.innerHTML = '<div class="card">המשחק לא נמצא.</div>';
    return null;
  }
  const n = await names([g.white_id, g.black_id]);
  const myColor = g.white_id === me ? 'w' : g.black_id === me ? 'b' : null;
  const view = myColor || 'w';
  const opp = view === 'w' ? 'b' : 'w';
  const idOf = (c) => (c === 'w' ? g.white_id : g.black_id);
  let ratings = {}; // event points of each player
  async function loadRatings() {
    if (!g.event_id) return;
    const { data } = await sb.from('event_players').select('user_id, points, streak').eq('event_id', g.event_id).in('user_id', [g.white_id, g.black_id]);
    for (const r of data || []) ratings[r.user_id] = `${r.points} נק׳${flame(r.streak)}`;
  }
  await loadRatings();

  host.innerHTML = `
    <div class="game">
      <div>
        <div class="player" id="p-top"></div>
        <div class="board-wrap" id="bw"><div id="board" class="board-el"></div><div class="sq-layer" id="sq-layer"></div></div>
        <div class="player" id="p-bottom"></div>
        <div class="row replay" id="replay" hidden>
          <button class="btn small" data-r="first" title="התחלה">⏮</button>
          <button class="btn small" data-r="prev" title="מהלך אחורה">◀</button>
          <span class="muted small" id="replay-pos"></span>
          <button class="btn small" data-r="next" title="מהלך קדימה">▶</button>
          <button class="btn small" data-r="last" title="סוף">⏭</button>
        </div>
      </div>
      <div class="side">
        <div id="g-status"></div>
        <div id="review"></div>
        <div class="card" style="margin:0">
          <div class="spread"><b>מהלכים</b><span class="muted small">${tc(g.base_ms / 1000, g.inc_ms / 1000)}</span></div>
          <div class="moves" id="moves"></div>
        </div>
        <div class="row" id="g-actions"></div>
      </div>
    </div>`;

  let chess = new Chess();
  const rebuild = () => {
    chess = new Chess();
    for (const s of g.san_moves) chess.move(s);
  };
  rebuild();
  let pending = false; // a move of mine is on its way to the server

  const cg = Chessground($('#board', host), {
    orientation: view === 'w' ? 'white' : 'black',
    coordinates: true,
    animation: { duration: 150 },
    highlight: { lastMove: true, check: true },
    movable: { free: false, showDests: false, events: { after: onUserMove } },
    premovable: { enabled: true, showDests: false },
    draggable: { showGhost: true },
  });
  later(() => cg.destroy());

  const myTurn = () => g.status === 'active' && myColor && chess.turn() === myColor;
  // in a finished game the board can step through the moves (null = final position)
  let shown = null;
  let review = null; // result of the engine review
  function drawReview(k) {
    const layer = $('#sq-layer', host);
    layer.innerHTML = '';
    cg.setAutoShapes([]);
    const line = $('#review-line', host);
    if (line) line.innerHTML = '';
    if (!review || k < 1) return;
    const m = review.moves[k - 1];
    if (!m) return;
    const f = m.uci.charCodeAt(2) - 97;
    const r = +m.uci[3] - 1;
    const x = view === 'w' ? f : 7 - f;
    const y = view === 'w' ? 7 - r : r;
    const tint = ['brilliant', 'mistake', 'blunder'].includes(m.kind) ? `<div class="sq-tint ${m.kind}" style="left:${x * 12.5}%;top:${y * 12.5}%"></div>` : '';
    layer.innerHTML = `${tint}<i class="mk big ${m.kind}" style="left:calc(${(x + 1) * 12.5}% - 18px);top:calc(${y * 12.5}% - 10px)">${KINDS[m.kind].sym}</i>`;
    if (['inaccuracy', 'mistake', 'blunder'].includes(m.kind) && m.best) cg.setAutoShapes([{ orig: m.best.slice(0, 2), dest: m.best.slice(2, 4), brush: 'green' }]);
    if (line)
      line.innerHTML = `<i class="mk ${m.kind}">${KINDS[m.kind].sym}</i> <b>${esc(m.san)}</b> ${KINDS[m.kind].he}: ${KINDS[m.kind].desc}.
        ${m.bestSan && ['inaccuracy', 'mistake', 'blunder'].includes(m.kind) ? ` המהלך הטוב ביותר היה <b dir="ltr">${esc(m.bestSan)}</b> (החץ הירוק).` : ''}
        <span class="muted">הערכה: <span dir="ltr">${evalText(m.evalAfter)}</span></span>`;
  }
  function showPly(i) {
    const total = chess.history().length;
    shown = i == null || i >= total ? null : Math.max(0, i);
    if (shown == null) return syncBoard();
    const c = new Chess();
    const sans = chess.history();
    let last;
    for (let k = 0; k < shown; k++) last = c.move(sans[k]);
    cg.set({ fen: c.fen(), lastMove: last ? [last.from, last.to] : undefined, check: c.inCheck(), movable: { color: undefined, dests: new Map() } });
    renderMoves();
    drawReview(shown);
  }
  function syncBoard() {
    if (shown != null && g.status !== 'active') return showPly(shown);
    const hist = chess.history({ verbose: true });
    const last = hist[hist.length - 1];
    cg.set({
      fen: chess.fen(),
      turnColor: chess.turn() === 'w' ? 'white' : 'black',
      lastMove: last ? [last.from, last.to] : undefined,
      check: chess.inCheck(),
      movable: {
        color: g.status === 'active' && myColor ? (myColor === 'w' ? 'white' : 'black') : undefined,
        dests: myTurn() && !pending ? legalDests(chess) : new Map(),
      },
    });
    renderMoves();
    if (g.status !== 'active') drawReview(chess.history().length);
  }

  async function onUserMove(from, to) {
    if (!myTurn() || pending) return syncBoard();
    let promotion;
    const piece = chess.get(from);
    if (piece && piece.type === 'p' && (to[1] === '8' || to[1] === '1')) promotion = await pickPromotion($('#bw', host), myColor);
    let mv;
    try {
      mv = chess.move({ from, to, promotion });
    } catch (e) {
      return syncBoard();
    }
    const ply = chess.history().length - 1;
    pending = true;
    syncBoard();
    const { data, error } = await sb.functions.invoke('move', { body: { game_id: g.id, ply, uci: mv.lan } });
    pending = false;
    if (error || !data?.ok) {
      const why = data?.error;
      if (why === 'timeout') toast('נגמר לך הזמן', true);
      else if (why !== 'over') toast('המהלך לא נקלט, הלוח מתעדכן', true);
      await refresh();
      return;
    }
    // the live update will bring the clocks; keep the local position meanwhile
    syncBoard();
  }

  function renderMoves() {
    const sans = chess.history();
    const over = g.status !== 'active';
    const cur = shown == null ? sans.length : shown;
    const badge = (k) => (review && review.moves[k] ? `<i class="mk ${review.moves[k].kind}" title="${KINDS[review.moves[k].kind].he}">${KINDS[review.moves[k].kind].sym}</i>` : '');
    const cell = (k) => (sans[k] ? `<span class="m${over ? ' pick' : ''}${review && review.moves[k] ? ' k-' + review.moves[k].kind : ''}${over && cur === k + 1 ? ' on' : ''}" data-i="${k + 1}">${esc(sans[k])}${badge(k)}</span>` : '<span class="m"></span>');
    let html = '';
    for (let i = 0; i < sans.length; i += 2) html += `<div><span class="n">${i / 2 + 1}.</span>${cell(i)}${cell(i + 1)}</div>`;
    const box = $('#moves', host);
    box.innerHTML = html || '<span class="muted">עוד אין מהלכים</span>';
    if (shown == null) box.scrollTop = box.scrollHeight;
    if (over) box.querySelectorAll('[data-i]').forEach((el) => (el.onclick = () => showPly(+el.dataset.i)));
    const rp = $('#replay', host);
    rp.hidden = !over || !sans.length;
    $('#replay-pos', host).textContent = over ? `${cur} / ${sans.length}` : '';
  }

  function playerHtml(c) {
    const id = idOf(c);
    const r = ratings[id] != null ? `<span class="rating">(${ratings[id]})</span>` : '';
    const you = id === me ? ' <span class="muted small">(את/ה)</span>' : '';
    return `<div class="pl-id">${avatar(n[id], 40)}<div><span class="name">${esc(n[id].full_name)}</span>${r}${you}<div class="small muted">${c === 'w' ? 'לבן' : 'שחור'}${gradeLabel(n[id]) ? ', ' + esc(gradeLabel(n[id])) : ''}</div></div></div><div class="clock" id="clock-${c}"></div>`;
  }
  function renderPlayers() {
    $('#p-top', host).innerHTML = playerHtml(opp);
    $('#p-bottom', host).innerHTML = playerHtml(view);
    hydrateAvatars(host);
  }

  // remaining time of a side right now, as the server counts it
  function timeLeft(c) {
    const base = c === 'w' ? g.white_ms : g.black_ms;
    if (g.status !== 'active' || g.ply < 2 || chess.turn() !== c || !g.last_move_at) return base;
    return base - (serverNow() - new Date(g.last_move_at).getTime());
  }
  let lastFlagCheck = 0;
  function tickClocks() {
    for (const c of ['w', 'b']) {
      const el = $('#clock-' + c, host);
      if (!el) continue;
      const ms = timeLeft(c);
      el.textContent = fmtClock(ms);
      const running = g.status === 'active' && g.ply >= 2 && chess.turn() === c;
      el.className = 'clock' + (running ? (ms < 20000 ? ' low' : ' run') : '');
      if (running && ms <= 0 && Date.now() - lastFlagCheck > 1500) {
        lastFlagCheck = Date.now();
        sb.rpc('check_game', { p_game: g.id }).then(refresh);
      }
    }
    // the first move of each side has a 30 s limit (no clock yet)
    const st = $('#first-move', host);
    if (st && g.status === 'active' && g.ply < 2) {
      const since = new Date(g.ply === 0 ? g.created_at : g.last_move_at).getTime();
      const limit = g.event_id ? 30000 : 300000;
      st.textContent = Math.max(0, Math.ceil((limit - (serverNow() - since)) / 1000));
    }
  }
  const clockTimer = setInterval(tickClocks, 100);
  later(() => clearInterval(clockTimer));

  let confirmResign = 0;
  function renderStatus() {
    // phone play mode: while I am playing, the page shrinks to board, clocks and buttons
    document.body.classList.toggle('in-game', g.status === 'active' && !!myColor);
    const s = $('#g-status', host);
    const a = $('#g-actions', host);
    if (g.status === 'active') {
      let html = '';
      if (myColor) {
        if (g.ply < 2)
          html += `<div class="banner info">${chess.turn() === myColor ? 'תורך! יש לך <b id="first-move"></b> שניות למהלך הראשון.' : 'ממתינים למהלך הראשון של היריב (<b id="first-move"></b>)'}</div>`;
        else html += `<div class="banner info">${chess.turn() === myColor ? '<span class="turn">תורך</span>' : 'תור היריב'}</div>`;
        if (g.draw_offer && g.draw_offer !== myColor)
          html += `<div class="banner info" style="margin-top:8px">היריב מציע תיקו
            <div class="row" style="justify-content:center;margin-top:8px"><button class="btn small green" id="draw-yes">לקבל</button><button class="btn small" id="draw-no">לסרב</button></div></div>`;
      } else html += `<div class="banner info">צופה במשחק</div>`;
      s.innerHTML = html;
      a.innerHTML = myColor
        ? `<button class="btn danger" id="resign">${g.ply < 2 ? 'ביטול המשחק' : confirmResign ? 'בטוח? לחץ שוב לכניעה' : 'כניעה'}</button>
           ${g.ply >= 2 ? `<button class="btn" id="draw" ${g.draw_offer === myColor ? 'disabled' : ''}>${g.draw_offer === myColor ? 'הצעת תיקו נשלחה' : 'הצעת תיקו'}</button>` : ''}`
        : '';
      const r = $('#resign', host);
      if (r)
        r.onclick = async () => {
          if (g.ply >= 2 && !confirmResign) {
            confirmResign = 1;
            renderStatus();
            setTimeout(() => {
              confirmResign = 0;
              renderStatus();
            }, 4000);
            return;
          }
          await sb.rpc('resign', { p_game: g.id });
          refresh();
        };
      const d = $('#draw', host);
      if (d)
        d.onclick = async () => {
          await sb.rpc('offer_draw', { p_game: g.id });
          refresh();
        };
      const y = $('#draw-yes', host);
      if (y)
        y.onclick = async () => {
          await sb.rpc('offer_draw', { p_game: g.id });
          refresh();
        };
      const no = $('#draw-no', host);
      if (no)
        no.onclick = async () => {
          await sb.rpc('decline_draw', { p_game: g.id });
          refresh();
        };
    } else {
      let cls = 'draw';
      let text;
      if (g.status === 'aborted') text = 'המשחק בוטל' + (termHe[g.termination] ? ` (${termHe[g.termination]})` : '');
      else if (g.result === '1/2-1/2') text = 'תיקו';
      else {
        const winner = g.result === '1-0' ? 'w' : 'b';
        if (myColor) {
          cls = winner === myColor ? 'win' : 'loss';
          text = winner === myColor ? 'ניצחת! 🎉' : 'הפסדת';
        } else text = `${winner === 'w' ? 'הלבן' : 'השחור'} ניצח`;
      }
      const why = g.status === 'finished' && termHe[g.termination] ? `<div class="small" style="font-weight:600">${termHe[g.termination]}</div>` : '';
      let delta = '';
      if (myColor && g.status === 'finished' && g.white_points != null) {
        const pts = myColor === 'w' ? g.white_points : g.black_points;
        delta = `<div class="small" style="font-weight:600">+${pts} ${pts === 1 ? 'נקודה' : 'נקודות'}${pts >= 3 ? ' 🔥 בזכות רצף ניצחונות' : ''}</div>`;
      }
      s.innerHTML = `<div class="banner ${cls}">${text}${why}${delta}</div>${opts.afterText ? `<p class="muted small" style="text-align:center">${opts.afterText}</p>` : ''}`;
      a.innerHTML = '';
      renderReview();
    }
  }

  // ---------- engine review ----------
  let reviewing = false;
  function renderReview() {
    const box = $('#review', host);
    if (!box) return;
    if (g.status === 'active' || g.san_moves.length < 2) return (box.innerHTML = '');
    if (!review) {
      box.innerHTML = reviewing
        ? `<div class="review-card"><b>Stockfish מנתח את המשחק…</b><div class="progress"><span id="rv-bar"></span></div><div class="small muted" id="rv-txt"></div></div>`
        : `<button class="btn review-btn" id="rv-go">🔍 ניתוח המשחק</button>`;
      const go = $('#rv-go', host);
      if (go)
        go.onclick = async () => {
          reviewing = true;
          renderReview();
          try {
            review = await analyseGame(g.id, g.san_moves, (i, total) => {
              const bar = $('#rv-bar', host);
              if (bar) bar.style.width = (100 * i) / total + '%';
              const t = $('#rv-txt', host);
              if (t) t.textContent = `עמדה ${i} מתוך ${total}`;
            });
          } catch (e) {
            console.error(e);
            toast('הניתוח נכשל. נסו שוב.', true);
          }
          reviewing = false;
          renderReview();
          showPly(1);
        };
      return;
    }
    const col = (c) => {
      const id = idOf(c);
      return `<div class="rv-col"><div class="rv-who">${avatar(n[id], 28)}<b>${esc(n[id].full_name)}</b></div>
        <div class="rv-acc"><b>${review.accuracy[c] ?? '—'}</b><span>דיוק</span></div>
        ${ORDER.map((k) => `<div class="rv-row"><i class="mk ${k}">${KINDS[k].sym}</i><span>${KINDS[k].he}</span><b>${review.counts[c][k]}</b></div>`).join('')}</div>`;
    };
    box.innerHTML = `<div class="review-card"><h3 style="margin:0 0 8px">ניתוח המשחק</h3><div class="rv-cols">${col('w')}${col('b')}</div>
      <p class="review-line" id="review-line"></p>
      <p class="small muted" style="margin:6px 0 0">לחצו על מהלך ברשימה או השתמשו בחצים מתחת ללוח כדי לעבור על המשחק.</p></div>`;
    hydrateAvatars(box);
    renderMoves();
    drawReview(shown == null ? chess.history().length : shown);
  }

  let ended = g.status !== 'active';
  async function apply(row) {
    const plyChanged = row.ply !== g.ply || row.san_moves.length !== chess.history().length;
    g = { ...g, ...row };
    if (plyChanged && !pending) {
      rebuild();
      syncBoard();
      if (myTurn()) cg.playPremove();
    } else if (!pending) syncBoard();
    if (g.status !== 'active' && !ended) {
      ended = true;
      await loadRatings();
      renderPlayers();
      cg.set({ movable: { color: undefined, dests: new Map() } });
      cg.cancelPremove();
      if (opts.onEnd) opts.onEnd(g);
    }
    renderStatus();
  }
  async function refresh() {
    const { data } = await sb.from('games').select('*').eq('id', g.id).single();
    if (data) await apply(data);
  }

  const ch = sb
    .channel('game-' + g.id)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'games', filter: 'id=eq.' + g.id }, (p) => apply(p.new))
    .subscribe();
  later(() => sb.removeChannel(ch));
  const poll = setInterval(() => g.status === 'active' && refresh(), 5000);
  later(() => clearInterval(poll));
  if (!state.serverOffset) syncClock();

  $('#replay', host).addEventListener('click', (e) => {
    const b = e.target.closest('[data-r]');
    if (!b) return;
    const total = chess.history().length;
    const cur = shown == null ? total : shown;
    const to = { first: 0, prev: cur - 1, next: cur + 1, last: total }[b.dataset.r];
    showPly(to);
  });
  renderPlayers();
  // a finished game that someone already reviewed shows the shared review right away
  if (g.status === 'finished' && g.san_moves.length >= 2)
    savedReview(g.id, g.san_moves).then((r) => {
      if (r && !review) {
        review = r;
        renderReview();
      }
    }).catch(() => {});
  syncBoard();
  renderStatus();
  tickClocks();
  return { get game() { return g; }, refresh, destroy };
}
