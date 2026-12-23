// Student screens: the list of events, and an event (standings + my game).
import { sb, state, setView, esc, $, toast, names, tc, fmtDate, statusHe, termHe, onLeave, syncClock, serverNow, avatar, hydrateAvatars, trackChips, byPoints, flame, gradeLabel } from './core.js';
import { myRecord } from './profile.js';
import { mountGame } from './game.js';

export async function homeScreen() {
  const me = state.user.id;
  const [{ data: events }, { data: mine }, { data: games }, pl, rec] = await Promise.all([
    sb.from('events').select('*').neq('status', 'draft').order('created_at', { ascending: false }).limit(40),
    sb.from('event_players').select('event_id, status').eq('user_id', me),
    sb.from('games').select('id, kind, white_id, black_id, base_ms, inc_ms, created_at').is('event_id', null).eq('status', 'active').or(`white_id.eq.${me},black_id.eq.${me}`),
    names([me], true).then((n) => n[me]),
    myRecord(me),
  ]);
  const reg = Object.fromEntries((mine || []).map((r) => [r.event_id, r.status]));
  const live = (events || []).filter((e) => e.status === 'running');
  const open = (events || []).filter((e) => e.status === 'open').sort((a, b) => new Date(a.starts_at || '2999') - new Date(b.starts_at || '2999'));
  const past = (events || []).filter((e) => e.status === 'finished' && (reg[e.id] === 'approved' || true)).slice(0, 6);
  const n = await names((games || []).flatMap((x) => [x.white_id, x.black_id]));
  const p = state.profile;
  const first = p.full_name.trim().split(/\s+/)[0];

  const regAction = (e) => {
    const r = reg[e.id];
    if (!r || r === 'withdrawn') return `<button class="btn primary" data-join="${e.id}">הרשמה</button>`;
    if (r === 'pending') return `<span class="pill pending">ממתין לאישור המארגן</span>`;
    if (r === 'rejected') return `<span class="pill rejected">ההרשמה לא אושרה</span>`;
    return `<a class="btn" href="#/event/${e.id}">רשום/ה ✓ לדף האירוע</a>`;
  };
  const dateBlock = (e) => {
    if (!e.starts_at) return `<div class="date-block soon"><b>בקרוב</b></div>`;
    const d = new Date(e.starts_at);
    return `<div class="date-block"><b>${d.getDate()}</b><span>${d.toLocaleDateString('he-IL', { month: 'short' })}</span><em>${d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}</em></div>`;
  };
  const heroFor = (e) => {
    const r = reg[e.id];
    const left = Math.max(0, Math.round((new Date(e.ends_at).getTime() - Date.now()) / 60000));
    const cta = r === 'approved'
      ? `<a class="btn hero-cta" href="#/event/${e.id}">כניסה לאירוע</a>`
      : !r || r === 'withdrawn' ? `<button class="btn hero-cta" data-join="${e.id}" data-go="1">הצטרפות עכשיו</button>` : `<span class="pill pending">ממתין לאישור המארגן</span>`;
    return `<section class="hero">
      <div class="hero-live"><span class="dot"></span>מתקיים עכשיו</div>
      <h2 class="hero-title">${esc(e.title)}</h2>
      <p class="hero-meta">בליץ <span class="tc">${tc(e.base_seconds, e.increment_seconds)}</span>, עוד ${left} דקות. ניצחון שווה 2 נקודות, ורצף ניצחונות שווה יותר.</p>
      ${cta}
    </section>`;
  };

  setView(`
    <section class="me-card">
      <a href="#/profile" class="me-photo" aria-label="הפרופיל שלי">${avatar(pl, 76)}</a>
      <div class="me-text">
        <h1 class="display">שלום, ${esc(first)}</h1>
        <div class="me-sub">${p.role === 'teacher' || !p.grade ? '' : `<span>${esc(gradeLabel(p))}</span>`}${trackChips(p.tracks)}</div>
      </div>
      <a class="me-record" href="#/profile" title="הפרופיל שלי">
        <span><b>${rec.games}</b>משחקים</span><span class="w"><b>${rec.wins}</b>ניצחונות</span>
      </a>
    </section>

    ${(games || []).length ? `<section class="waiting">${games.map((x) => {
      const opp = x.white_id === me ? x.black_id : x.white_id;
      return `<div class="waiting-row">${avatar(n[opp], 40)}<div><b>${x.kind === 'duel' ? 'דו־קרב' : 'משחק מהמארגן'} מול ${esc(n[opp].full_name)}</b><span><span class="tc">${tc(x.base_ms / 1000, x.inc_ms / 1000)}</span>, את/ה משחק/ת ב${x.white_id === me ? 'לבן' : 'שחור'}</span></div><a class="btn green" href="#/game/${x.id}">למשחק</a></div>`;
    }).join('')}</section>` : ''}

    ${live.map(heroFor).join('')}

    <section class="duel-call">
      <div><h2>דו־קרב</h2><p>מזמינים חבר או חברה למשחק, גם כשאין אירוע.</p></div>
      <a class="btn primary" href="#/players">אתגר שחקן</a>
    </section>

    <h2 class="section-title">אירועים קרובים</h2>
    ${open.length ? `<div class="ev-list">${open.map((e) => `<div class="ev-row">${dateBlock(e)}
        <div class="ev-main"><h3>${esc(e.title)}</h3>
          <p><span class="tc">${tc(e.base_seconds, e.increment_seconds)}</span> בליץ, ${e.duration_minutes} דקות${e.registration === 'approval' ? ', הרשמה באישור המארגן' : ''}</p>
          ${e.description ? `<p class="ev-desc">${esc(e.description)}</p>` : ''}</div>
        <div class="ev-act">${regAction(e)}</div></div>`).join('')}</div>`
      : `<p class="empty">אין כרגע אירועים פתוחים להרשמה. בינתיים אפשר לאתגר מישהו לדו־קרב.</p>`}

    ${past.length ? `<h2 class="section-title">אירועים שהיו</h2><div class="past-list">${past.map((e) => {
      const pl2 = rec.places[e.id];
      const medal = pl2 ? ['🥇', '🥈', '🥉'][pl2.place - 1] || '' : '';
      return `<a class="past-row" href="#/event/${e.id}"><span class="past-title">${esc(e.title)}</span>
        <span class="past-me">${pl2 ? `${medal} מקום ${pl2.place} מתוך ${pl2.of}, ${pl2.points} נקודות` : 'לא השתתפת'}</span></a>`;
    }).join('')}</div>` : ''}`);
  hydrateAvatars();
  document.querySelectorAll('[data-join]').forEach((b) => {
    b.onclick = async () => {
      b.disabled = true;
      const { data, error } = await sb.rpc('join_event', { p_event: +b.dataset.join });
      if (error) return toast('ההרשמה נכשלה', true);
      toast(data === 'pending' ? 'נשלחה בקשת הרשמה למארגן' : 'נרשמת לאירוע ✓');
      if (b.dataset.go && data === 'approved') location.hash = '#/event/' + b.dataset.join;
      else homeScreen();
    };
  });
  const ch = sb.channel('events-list').on('postgres_changes', { event: '*', schema: 'public', table: 'events' }, () => homeScreen()).subscribe();
  onLeave(() => sb.removeChannel(ch));
}

export async function gameScreen(id) {
  setView(`<p><a href="#/" id="back">→ חזרה</a></p><div id="game-area"></div>`);
  $('#back').onclick = (e) => {
    if (history.length > 1) {
      e.preventDefault();
      history.back();
    }
  };
  await mountGame($('#game-area'), +id);
}

export async function eventScreen(id) {
  id = +id;
  const me = state.user.id;
  let ev = (await sb.from('events').select('*').eq('id', id).single()).data;
  if (!ev) return setView('<div class="card">האירוע לא נמצא.</div>');
  setView(`
    <div class="spread"><h1 style="margin:0">${esc(ev.title)}</h1><span id="ev-time" class="muted"></span></div>
    <p class="muted">בליץ <span class="tc">${tc(ev.base_seconds, ev.increment_seconds)}</span> · ${ev.duration_minutes} דקות</p>
    <p class="rules">ניצחון 2 נקודות · תיקו 1 · הפסד 0 · ניצחון שני ברצף 3 · שלישי ומעלה 4 🔥</p>
    <div id="me-box"></div>
    <div id="game-area"></div>
    <div class="row toggles" id="toggles" hidden>
      <button class="btn small" id="t-table">📊 טבלת הנקודות</button>
      <button class="btn small" id="t-games">♟ המשחקים שלי</button>
    </div>
    <div class="card" id="table-card"><h2>טבלת הנקודות</h2><div class="scroll" id="table"></div></div>
    <div class="card" id="games-card" hidden><h2>המשחקים שלי באירוע</h2><div class="scroll" id="my-games"></div></div>`);

  let mine = null;
  let rows = [];
  let myGames = [];
  // while playing, the standings and my games open only on request
  const open = { table: false, games: false };
  $('#t-table').onclick = () => {
    open.table = !open.table;
    layout();
  };
  $('#t-games').onclick = () => {
    open.games = !open.games;
    layout();
  };
  function layout() {
    const playing = !!(mine && mine.current_game);
    $('#toggles').hidden = !playing;
    $('#table-card').hidden = playing && !open.table;
    $('#games-card').hidden = !myGames.length || (playing && !open.games);
    $('#t-table').className = 'btn small' + (open.table ? ' on' : '');
    $('#t-games').className = 'btn small' + (open.games ? ' on' : '');
    $('#t-table').textContent = (open.table ? 'הסתרת ' : '') + '📊 טבלת הנקודות';
    $('#t-games').textContent = (open.games ? 'הסתרת ' : '') + '♟ המשחקים שלי';
  }
  let mounted = null; // id of the game on screen
  let ctrl = null;

  async function load() {
    const [{ data: e }, { data: ps }, { data: gs }] = await Promise.all([
      sb.from('events').select('*').eq('id', id).single(),
      sb.from('event_players').select('*').eq('event_id', id).in('status', ['approved', 'pending']),
      sb.from('games').select('id, white_id, black_id, status, result, termination, ply, white_points, black_points').eq('event_id', id).neq('status', 'active').or(`white_id.eq.${me},black_id.eq.${me}`).order('id', { ascending: false }),
    ]);
    if (e) ev = e;
    rows = ps || [];
    myGames = gs || [];
    mine = rows.find((r) => r.user_id === me) || null;
    await render();
  }

  async function render() {
    const n = await names([...rows.map((r) => r.user_id), ...myGames.flatMap((x) => [x.white_id, x.black_id])]);
    $('#my-games').innerHTML = myGames.length
      ? `<table><tr><th>יריב</th><th>צבע</th><th>תוצאה</th><th class="num">נקודות</th><th class="num">מהלכים</th><th></th></tr>
        ${myGames.map((x) => {
          const white = x.white_id === me;
          const opp = white ? x.black_id : x.white_id;
          let res = 'בוטל';
          let cls = 'muted';
          if (x.status === 'finished') {
            if (x.result === '1/2-1/2') res = 'תיקו';
            else if ((x.result === '1-0') === white) [res, cls] = ['ניצחון', 'win-t'];
            else [res, cls] = ['הפסד', 'loss-t'];
          }
          const d = x.white_points == null ? '' : Number(white ? x.white_points : x.black_points);
          return `<tr><td>${esc(n[opp].full_name)}</td><td>${white ? '⚪ לבן' : '⚫ שחור'}</td><td class="${cls}"><b>${res}</b> <span class="small muted">${termHe[x.termination] && x.status === 'finished' ? termHe[x.termination] : ''}</span></td>
            <td class="num">${d === '' ? '' : '+' + d}</td><td class="num">${Math.ceil(x.ply / 2)}</td><td><a class="btn small" href="#/game/${x.id}">צפייה</a></td></tr>`;
        }).join('')}</table>`
      : '';
    const ranked = rows.filter((r) => r.status === 'approved').sort(byPoints);
    const medal = (i) => (ev.status === 'finished' ? ['🥇', '🥈', '🥉'][i] || '' : '');
    $('#table').innerHTML = ranked.length
      ? `<table><tr><th>#</th><th>שם</th><th class="hide-sm">כיתה</th><th class="num">נקודות</th><th class="num">משחקים</th><th class="num">נ׳</th><th class="num">ת׳</th><th class="num">ה׳</th><th></th></tr>
        ${ranked.map((r, i) => `<tr class="${r.user_id === me ? 'me' : ''}"><td>${i + 1} ${medal(i)}</td><td><span class="name-cell">${avatar(n[r.user_id], 28)}${esc(n[r.user_id].full_name)}</span></td><td class="muted hide-sm">${esc(n[r.user_id].role === 'teacher' ? 'מורה' : n[r.user_id].grade || '')}</td>
          <td class="num"><b>${r.points}</b>${flame(r.streak)}</td><td class="num">${r.games}</td><td class="num">${r.wins}</td><td class="num">${r.draws}</td><td class="num">${r.losses}</td>
          <td class="small muted">${r.current_game ? '♟ משחק' : ev.status === 'running' && !r.active ? 'בהפסקה' : ''}</td></tr>`).join('')}</table>`
      : '<p class="muted">עוד אין משתתפים רשומים.</p>';
    hydrateAvatars($('#table'));

    const box = $('#me-box');
    if (!mine) {
      box.innerHTML = ev.status === 'finished' ? '' : `<div class="card spread"><span>לא נרשמת לאירוע הזה.</span><button class="btn primary" id="join">הרשמה</button></div>`;
      const j = $('#join');
      if (j)
        j.onclick = async () => {
          await sb.rpc('join_event', { p_event: id });
          load();
        };
    } else if (mine.status === 'pending') {
      box.innerHTML = '<div class="card"><span class="pill pending">ההרשמה ממתינה לאישור המארגן</span></div>';
    } else if (ev.status === 'open') {
      box.innerHTML = '<div class="banner info">נרשמת ✓ האירוע יתחיל כשהמארגן יפעיל אותו. השאירו את הדף פתוח, והמשחק הראשון ייפתח לבד.</div>';
    } else if (ev.status === 'running') {
      if (!mine.current_game) {
        box.innerHTML = mine.active
          ? `<div class="card spread"><span>⏳ מחפש לך יריב…</span><button class="btn small" id="pause">הפסקה</button></div>`
          : `<div class="card spread"><span>את/ה בהפסקה ולא תקבל/י יריבים.</span><button class="btn green" id="resume">אני מוכן/ה לשחק</button></div>`;
      } else box.innerHTML = '';
      const p = $('#pause');
      if (p) p.onclick = () => sb.rpc('set_active', { p_event: id, p_active: false }).then(load);
      const r = $('#resume');
      if (r) r.onclick = () => sb.rpc('set_active', { p_event: id, p_active: true }).then(load);
    } else box.innerHTML = '<div class="banner info">האירוע הסתיים. תודה על ההשתתפות!</div>';

    layout();
    // show my game; a finished game stays on screen until the next one starts
    if (mine && mine.current_game && mine.current_game !== mounted) {
      mounted = mine.current_game;
      open.table = open.games = false;
      if (ctrl) ctrl.destroy();
      toast('נמצא יריב! המשחק מתחיל');
      ctrl = await mountGame($('#game-area'), mounted, { afterText: 'היריב הבא יגיע אוטומטית בעוד כמה שניות.' });
    }
  }

  function tick() {
    const el = $('#ev-time');
    if (!el) return;
    if (ev.status === 'running' && ev.ends_at) {
      const left = new Date(ev.ends_at).getTime() - serverNow();
      el.textContent = left > 0 ? `נותרו ${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, '0')}` : 'זמן האירוע נגמר: המשחקים האחרונים מסתיימים';
    } else el.textContent = '';
  }

  await load();
  syncClock(id);
  const pinger = setInterval(() => {
    if (ev.status !== 'finished') syncClock(id);
  }, 10000);
  const ticker = setInterval(tick, 500);
  const poll = setInterval(load, 10000); // standings: every 10 s (live updates come only for my own row)
  onLeave(() => [pinger, ticker, poll].forEach(clearInterval));
  let deb;
  const later = () => {
    clearTimeout(deb);
    deb = setTimeout(load, 250);
  };
  const ch = sb
    .channel('event-' + id)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'event_players', filter: 'user_id=eq.' + me }, (p) => (p.new?.event_id ?? p.old?.event_id) === id && later())
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'events', filter: 'id=eq.' + id }, later)
    .subscribe();
  onLeave(() => sb.removeChannel(ch));
}
