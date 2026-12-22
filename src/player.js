// Student screens: the list of events, and an event (standings + my game).
import { sb, state, setView, esc, $, toast, names, tc, fmtDate, statusHe, onLeave, syncClock, serverNow } from './core.js';
import { mountGame } from './game.js';

export async function homeScreen() {
  const me = state.user.id;
  const [{ data: events }, { data: mine }, { data: games }] = await Promise.all([
    sb.from('events').select('*').neq('status', 'draft').order('created_at', { ascending: false }).limit(40),
    sb.from('event_players').select('event_id, status').eq('user_id', me),
    sb.from('games').select('id, white_id, black_id, base_ms, inc_ms, created_at').is('event_id', null).eq('status', 'active').or(`white_id.eq.${me},black_id.eq.${me}`),
  ]);
  const reg = Object.fromEntries((mine || []).map((r) => [r.event_id, r.status]));
  const order = { running: 0, open: 1, finished: 2 };
  const list = (events || []).sort((a, b) => order[a.status] - order[b.status]).filter((e, i, arr) => e.status !== 'finished' || arr.filter((x) => x.status === 'finished').indexOf(e) < 5);
  const n = await names((games || []).flatMap((x) => [x.white_id, x.black_id]));

  const card = (e) => {
    const r = reg[e.id];
    let action = '';
    if (e.status === 'finished') action = `<a class="btn" href="#/event/${e.id}">תוצאות</a>`;
    else if (!r || r === 'withdrawn') action = `<button class="btn primary" data-join="${e.id}">הרשמה</button>`;
    else if (r === 'pending') action = `<span class="pill pending">ממתין לאישור המארגן</span>`;
    else if (r === 'rejected') action = `<span class="pill rejected">ההרשמה לא אושרה</span>`;
    else action = `<a class="btn ${e.status === 'running' ? 'green' : ''}" href="#/event/${e.id}">${e.status === 'running' ? 'כניסה לאירוע ▶' : 'לדף האירוע'}</a>`;
    return `<div class="card event-card">
      <div><h2 style="margin:0">${esc(e.title)} <span class="pill ${e.status}">${statusHe[e.status]}</span></h2>
        <div class="meta">בליץ <span class="tc">${tc(e.base_seconds, e.increment_seconds)}</span> · ${e.duration_minutes} דקות${e.starts_at ? ' · ' + fmtDate(e.starts_at) : ''}${e.registration === 'approval' ? ' · הרשמה באישור' : ''}${r === 'approved' ? ' · <b style="color:var(--green)">רשום/ה ✓</b>' : ''}</div>
        ${e.description ? `<div class="small" style="margin-top:6px">${esc(e.description)}</div>` : ''}</div>
      <div>${action}</div></div>`;
  };
  setView(`
    ${(games || []).length ? `<div class="card"><h2>משחק שמחכה לך</h2>${games.map((x) => `<div class="spread" style="margin-top:6px"><span>${esc(n[x.white_id].full_name)} נגד ${esc(n[x.black_id].full_name)} · <span class="tc">${tc(x.base_ms / 1000, x.inc_ms / 1000)}</span></span><a class="btn green" href="#/game/${x.id}">למשחק ▶</a></div>`).join('')}</div>` : ''}
    <h1>אירועים</h1>
    ${list.length ? list.map(card).join('') : '<div class="card muted">עדיין אין אירועים. כשהמארגן יפתח אירוע, הוא יופיע כאן.</div>'}`);
  document.querySelectorAll('[data-join]').forEach((b) => {
    b.onclick = async () => {
      b.disabled = true;
      const { data, error } = await sb.rpc('join_event', { p_event: +b.dataset.join });
      if (error) toast('ההרשמה נכשלה', true);
      else toast(data === 'pending' ? 'נשלחה בקשת הרשמה למארגן' : 'נרשמת לאירוע ✓');
      homeScreen();
    };
  });
  const ch = sb.channel('events-list').on('postgres_changes', { event: '*', schema: 'public', table: 'events' }, () => homeScreen()).subscribe();
  onLeave(() => sb.removeChannel(ch));
}

export async function gameScreen(id) {
  setView(`<p><a href="#/">→ חזרה</a></p><div id="game-area"></div>`);
  await mountGame($('#game-area'), +id);
}

export async function eventScreen(id) {
  id = +id;
  const me = state.user.id;
  let ev = (await sb.from('events').select('*').eq('id', id).single()).data;
  if (!ev) return setView('<div class="card">האירוע לא נמצא.</div>');
  setView(`
    <div class="spread"><h1 style="margin:0">${esc(ev.title)}</h1><span id="ev-time" class="muted"></span></div>
    <p class="muted">בליץ <span class="tc">${tc(ev.base_seconds, ev.increment_seconds)}</span> · ${ev.duration_minutes} דקות · כולם מתחילים מדירוג 1200</p>
    <div id="me-box"></div>
    <div id="game-area"></div>
    <div class="card"><h2>טבלת דירוג</h2><div class="scroll" id="table"></div></div>`);

  let mine = null;
  let rows = [];
  let mounted = null; // id of the game on screen
  let ctrl = null;

  async function load() {
    const [{ data: e }, { data: ps }] = await Promise.all([
      sb.from('events').select('*').eq('id', id).single(),
      sb.from('event_players').select('*').eq('event_id', id).in('status', ['approved', 'pending']),
    ]);
    if (e) ev = e;
    rows = ps || [];
    mine = rows.find((r) => r.user_id === me) || null;
    await render();
  }

  async function render() {
    const n = await names(rows.map((r) => r.user_id));
    const ranked = rows.filter((r) => r.status === 'approved').sort((a, b) => b.rating - a.rating || b.wins - a.wins || a.games - b.games);
    const medal = (i) => (ev.status === 'finished' ? ['🥇', '🥈', '🥉'][i] || '' : '');
    $('#table').innerHTML = ranked.length
      ? `<table><tr><th>#</th><th>שם</th><th class="hide-sm">בית ספר</th><th class="num">דירוג</th><th class="num">משחקים</th><th class="num">נ׳</th><th class="num">ת׳</th><th class="num">ה׳</th><th></th></tr>
        ${ranked.map((r, i) => `<tr class="${r.user_id === me ? 'me' : ''}"><td>${i + 1} ${medal(i)}</td><td>${esc(n[r.user_id].full_name)}</td><td class="muted hide-sm">${esc(n[r.user_id].school)}</td>
          <td class="num"><b>${Math.round(r.rating)}</b></td><td class="num">${r.games}</td><td class="num">${r.wins}</td><td class="num">${r.draws}</td><td class="num">${r.losses}</td>
          <td class="small muted">${r.current_game ? '♟ משחק' : ev.status === 'running' && !r.active ? 'בהפסקה' : ''}</td></tr>`).join('')}</table>`
      : '<p class="muted">עוד אין משתתפים רשומים.</p>';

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

    // show my game; a finished game stays on screen until the next one starts
    if (mine && mine.current_game && mine.current_game !== mounted) {
      mounted = mine.current_game;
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
  const poll = setInterval(load, 15000);
  onLeave(() => [pinger, ticker, poll].forEach(clearInterval));
  let deb;
  const later = () => {
    clearTimeout(deb);
    deb = setTimeout(load, 250);
  };
  const ch = sb
    .channel('event-' + id)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'event_players', filter: 'event_id=eq.' + id }, later)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'events', filter: 'id=eq.' + id }, later)
    .subscribe();
  onLeave(() => sb.removeChannel(ch));
}
