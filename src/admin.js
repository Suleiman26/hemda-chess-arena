// Organiser page: registration requests, participants, events, games, statistics.
import { sb, setView, esc, $, toast, names, tc, fmtDate, statusHe, termHe, pgn, onLeave, avatar, hydrateAvatars, trackChips, forgetName, byPoints, flame, gradeLabel } from './core.js';

const TABS = [
  ['requests', 'בקשות הרשמה'],
  ['players', 'משתתפים'],
  ['events', 'אירועים'],
  ['match', 'משחק בין שחקנים'],
  ['games', 'משחקים'],
  ['stats', 'סטטיסטיקות'],
];

export async function adminScreen(tab = 'requests', arg) {
  setView(`
    <h1>ניהול התחרות</h1>
    <div class="tabs">${TABS.map(([k, l]) => `<a class="btn small ${k === tab ? 'on' : ''}" href="#/admin/${k}">${l}<span id="badge-${k}"></span></a>`).join('')}</div>
    <div id="admin-body"><div class="loading">טוען…</div></div>`);
  const body = $('#admin-body');
  const { count } = await sb.from('profiles').select('id', { count: 'exact', head: true }).eq('status', 'pending');
  if (count) $('#badge-requests').textContent = ` (${count})`;
  if (tab === 'requests') return requests(body);
  if (tab === 'players') return players(body);
  if (tab === 'events') return arg ? eventDetail(body, +arg) : events(body);
  if (tab === 'match') return match(body);
  if (tab === 'games') return arg ? gameDetail(body, +arg) : games(body);
  if (tab === 'stats') return stats(body);
}

// ---------- registration requests ----------
async function requests(body) {
  const { data } = await sb.from('profiles').select('*').eq('status', 'pending').order('created_at');
  body.innerHTML = `<div class="card"><h2>בקשות שממתינות לאישור</h2>
    ${data?.length ? `<div class="scroll"><table><tr><th>שם</th><th>בית ספר</th><th>כיתה</th><th>מגמה</th><th>מורה</th><th>טלפון</th><th>מייל</th><th>נשלחה</th><th></th></tr>
      ${data.map((p) => `<tr><td><b>${esc(p.full_name)}</b>${p.role === 'teacher' ? ' <span class="pill">מורה</span>' : ''}</td><td>${esc(p.school)}</td><td>${p.role === 'teacher' ? '—' : esc(p.grade)}</td><td>${trackChips(p.tracks)}</td><td>${p.role === 'teacher' ? '—' : esc(p.teacher)}</td>
        <td dir="ltr">${esc(p.phone)}</td><td dir="ltr" class="small">${esc(p.email)}</td><td class="small muted">${fmtDate(p.created_at)}</td>
        <td class="row" style="flex-wrap:nowrap"><button class="btn small green" data-ok="${p.id}">אישור</button><button class="btn small danger" data-no="${p.id}">דחייה</button></td></tr>`).join('')}
    </table></div>` : '<p class="muted">אין בקשות חדשות.</p>'}</div>`;
  const decide = async (id, action, btn) => {
    btn.disabled = true;
    const { data: r, error } = await sb.functions.invoke('admin', { body: { action, user_id: id } });
    if (error || !r?.ok) return toast('הפעולה נכשלה', true);
    if (action === 'approve')
      toast(r.mail === 'sent' ? 'אושר ✓ ונשלח מייל' : r.mail === 'no_mail_settings' ? 'אושר ✓ (המייל עוד לא מוגדר, לא נשלח מייל)' : 'אושר ✓ אבל שליחת המייל נכשלה', r.mail !== 'sent');
    else toast('הבקשה נדחתה');
    adminScreen('requests');
  };
  body.querySelectorAll('[data-ok]').forEach((b) => (b.onclick = () => decide(b.dataset.ok, 'approve', b)));
  body.querySelectorAll('[data-no]').forEach((b) => (b.onclick = () => decide(b.dataset.no, 'reject', b)));
  const t = setInterval(async () => {
    const { count } = await sb.from('profiles').select('id', { count: 'exact', head: true }).eq('status', 'pending');
    if ((count || 0) !== (data?.length || 0)) adminScreen('requests');
  }, 20000);
  onLeave(() => clearInterval(t));
}

// ---------- participants ----------
async function players(body) {
  const [{ data }, { data: pub }] = await Promise.all([
    sb.from('profiles').select('*').neq('status', 'pending').order('full_name'),
    sb.from('players').select('id, full_name, avatar_path'),
  ]);
  const pic = Object.fromEntries((pub || []).map((x) => [x.id, x]));
  const draw = (q = '') => {
    const list = (data || []).filter((p) => !q || [p.full_name, p.school, p.email, p.phone, p.teacher, ...(p.tracks || [])].join(' ').toLowerCase().includes(q.toLowerCase()));
    $('#plist').innerHTML = `<table><tr><th>שם</th><th>בית ספר</th><th>כיתה</th><th>מגמה</th><th>מורה</th><th>טלפון</th><th>מייל</th><th>מצב</th><th></th></tr>
      ${list.map((p) => `<tr><td><span class="name-cell">${avatar(pic[p.id] || p, 32)}<b>${esc(p.full_name)}</b>${p.is_admin ? ' <span class="pill">מנהל</span>' : ''}${p.role === 'teacher' ? ' <span class="pill teacher">מורה</span>' : ''}</span>
        ${pic[p.id]?.avatar_path ? `<button class="btn small" data-unpic="${p.id}">הסרת תמונה</button>` : ''}
        ${p.status === 'approved' ? `<button class="btn small" data-pw="${p.id}">סיסמה חדשה</button>` : ''}
        <button class="btn small" data-role="${p.id}" data-to="${p.role === 'teacher' ? 'student' : 'teacher'}">${p.role === 'teacher' ? 'סימון כתלמיד/ה' : 'סימון כמורה'}</button></td><td>${esc(p.school)}</td><td>${p.role === 'teacher' ? '—' : esc(p.grade)}</td><td>${trackChips(p.tracks)}</td><td>${p.role === 'teacher' ? '—' : esc(p.teacher)}</td>
        <td dir="ltr">${esc(p.phone)}</td><td dir="ltr" class="small">${esc(p.email)}</td><td><span class="pill ${p.status}">${statusHe[p.status]}</span></td>
        <td>${p.is_admin ? '' : p.status === 'approved' ? `<button class="btn small danger" data-block="${p.id}">חסימה</button>` : `<button class="btn small green" data-ok="${p.id}">אישור</button>`}</td></tr>`).join('')}</table>
      <p class="muted small">${list.length} משתתפים</p>`;
    body.querySelectorAll('[data-ok]').forEach((b) => (b.onclick = () => act(b.dataset.ok, 'approve')));
    body.querySelectorAll('[data-block]').forEach((b) => (b.onclick = () => act(b.dataset.block, 'reject')));
    body.querySelectorAll('[data-role]').forEach(
      (b) =>
        (b.onclick = async () => {
          const p = data.find((x) => x.id === b.dataset.role);
          const toTeacher = b.dataset.to === 'teacher';
          if (toTeacher && !confirm(`לסמן את ${p.full_name} כמורה? הכיתה ושם המורה יימחקו מהפרטים.`)) return;
          const { error } = await sb.rpc('admin_set_role', { p_user: p.id, p_role: b.dataset.to });
          if (error) return toast(/missing/.test(error.message) ? 'אי אפשר להחזיר לתלמיד: חסרים כיתה ושם מורה. צריך להירשם מחדש כתלמיד.' : 'השינוי נכשל', true);
          forgetName(p.id);
          toast(toTeacher ? `${p.full_name} מסומן/ת עכשיו כמורה` : `${p.full_name} מסומן/ת עכשיו כתלמיד/ה`);
          players(body);
        }),
    );
    body.querySelectorAll('[data-unpic]').forEach(
      (b) =>
        (b.onclick = async () => {
          if (!confirm('להסיר את התמונה של המשתתף?')) return;
          const path = pic[b.dataset.unpic].avatar_path;
          await sb.rpc('admin_clear_avatar', { p_user: b.dataset.unpic });
          await sb.storage.from('avatars').remove([path]);
          forgetName(b.dataset.unpic);
          toast('התמונה הוסרה');
          adminScreen('players');
        }),
    );
    body.querySelectorAll('[data-pw]').forEach(
      (b) =>
        (b.onclick = async () => {
          const who = (data || []).find((x) => x.id === b.dataset.pw);
          const pw = prompt(`סיסמה חדשה עבור ${who.full_name} (8 תווים לפחות). מסרו אותה לתלמיד, והוא יוכל להיכנס איתה.`);
          if (pw == null) return;
          if (pw.length < 8) return toast('הסיסמה צריכה להיות באורך 8 תווים לפחות', true);
          const { data: r, error } = await sb.functions.invoke('admin', { body: { action: 'set_password', user_id: who.id, password: pw } });
          toast(error || !r?.ok ? 'שינוי הסיסמה נכשל' : `הסיסמה של ${who.full_name} שונתה ✓`, !!(error || !r?.ok));
        }),
    );
    hydrateAvatars($('#plist'));
  };
  const act = async (id, action) => {
    const { data: r, error } = await sb.functions.invoke('admin', { body: { action, user_id: id } });
    if (error || !r?.ok) return toast('הפעולה נכשלה', true);
    toast(action === 'approve' ? 'אושר ✓' : 'החשבון נחסם');
    adminScreen('players');
  };
  body.innerHTML = `<div class="card"><div class="spread"><h2 style="margin:0">משתתפים</h2><input id="q" placeholder="חיפוש לפי שם, בית ספר, מייל…" style="max-width:280px"></div>
    <div class="scroll" id="plist" style="margin-top:10px"></div></div>`;
  $('#q').oninput = (e) => draw(e.target.value);
  draw();
}

// ---------- events ----------
function eventForm(e = {}) {
  const local = (d) => (d ? new Date(new Date(d).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '');
  return `<form id="evf" class="card"><h2>${e.id ? 'עריכת אירוע' : 'אירוע חדש'}</h2>
    <label>שם האירוע</label><input id="f-title" required value="${esc(e.title || '')}" placeholder="למשל: בליץ חנוכה">
    <label>תיאור (לא חובה)</label><textarea id="f-desc" rows="2">${esc(e.description || '')}</textarea>
    <div class="grid2">
      <div><label>זמן לכל שחקן (דקות)</label><input id="f-base" type="number" min="0.5" max="60" step="0.5" value="${e.base_seconds ? e.base_seconds / 60 : 3}"></div>
      <div><label>תוספת לכל מהלך (שניות)</label><input id="f-inc" type="number" min="0" max="60" value="${e.increment_seconds ?? 2}"></div>
      <div><label>משך האירוע (דקות)</label><input id="f-min" type="number" min="5" max="300" value="${e.duration_minutes || 30}"></div>
      <div><label>מועד מתוכנן (לא חובה)</label><input id="f-start" type="datetime-local" value="${local(e.starts_at)}"></div>
      <div><label>הרשמה</label><select id="f-reg"><option value="open">חופשית: נרשמים מיד</option><option value="approval" ${e.registration === 'approval' ? 'selected' : ''}>באישור שלי</option></select></div>
      <div><label>מצב</label><select id="f-status"><option value="open">פתוח להרשמה (התלמידים רואים)</option><option value="draft" ${e.status === 'draft' ? 'selected' : ''}>טיוטה (מוסתר)</option></select></div>
    </div>
    <div class="row" style="margin-top:14px"><button class="btn primary" type="submit">שמירה</button>${e.id ? `<a class="btn" href="#/admin/events/${e.id}">ביטול</a>` : ''}</div></form>`;
}
async function saveEvent(id) {
  const v = (x) => $(x).value;
  const { data, error } = await sb.rpc('admin_save_event', {
    p_id: id || null,
    p_title: v('#f-title').trim(),
    p_description: v('#f-desc').trim(),
    p_base: Math.round(parseFloat(v('#f-base')) * 60),
    p_inc: parseInt(v('#f-inc'), 10) || 0,
    p_minutes: parseInt(v('#f-min'), 10),
    p_registration: v('#f-reg'),
    p_starts_at: v('#f-start') ? new Date(v('#f-start')).toISOString() : null,
    p_status: v('#f-status'),
  });
  if (error) return toast('השמירה נכשלה. בדוק את הערכים (זמן בין חצי דקה ל-60 דקות).', true);
  toast('נשמר ✓');
  location.hash = '#/admin/events/' + data;
}

async function events(body) {
  const [{ data: evs }, { data: eps }] = await Promise.all([
    sb.from('events').select('*').order('created_at', { ascending: false }),
    sb.from('event_players').select('event_id, status'),
  ]);
  const cnt = {};
  for (const r of eps || []) {
    cnt[r.event_id] = cnt[r.event_id] || { approved: 0, pending: 0 };
    if (cnt[r.event_id][r.status] != null) cnt[r.event_id][r.status]++;
  }
  body.innerHTML = `${eventForm()}
    <div class="card"><h2>האירועים שלי</h2>${evs?.length ? `<table><tr><th>אירוע</th><th>זמן</th><th>מצב</th><th class="num">רשומים</th><th></th></tr>
      ${evs.map((e) => `<tr><td><b>${esc(e.title)}</b><div class="small muted">${e.registration === 'approval' ? 'הרשמה באישור' : 'הרשמה חופשית'}${e.starts_at ? ' · ' + fmtDate(e.starts_at) : ''}</div></td>
        <td class="tc">${tc(e.base_seconds, e.increment_seconds)}</td><td><span class="pill ${e.status}">${statusHe[e.status]}</span></td>
        <td class="num">${cnt[e.id]?.approved || 0}${cnt[e.id]?.pending ? ` <span class="pill pending">+${cnt[e.id].pending}</span>` : ''}</td>
        <td><a class="btn small" href="#/admin/events/${e.id}">ניהול</a></td></tr>`).join('')}</table>` : '<p class="muted">עוד לא יצרת אירועים.</p>'}</div>`;
  $('#evf').onsubmit = (ev) => {
    ev.preventDefault();
    saveEvent(null);
  };
}

async function eventDetail(body, id) {
  const load = async () => {
    const [{ data: e }, { data: ps }, { data: gs }, { data: pres }] = await Promise.all([
      sb.from('events').select('*').eq('id', id).single(),
      sb.from('event_players').select('*').eq('event_id', id),
      sb.from('games').select('*').eq('event_id', id).order('id', { ascending: false }),
      sb.from('event_presence').select('user_id, seen_at').eq('event_id', id),
    ]);
    const seen = Object.fromEntries((pres || []).map((r) => [r.user_id, new Date(r.seen_at).getTime()]));
    if (!e) return (body.innerHTML = '<div class="card">האירוע לא נמצא.</div>');
    const n = await names([...(ps || []).map((p) => p.user_id), ...(gs || []).flatMap((g) => [g.white_id, g.black_id])]);
    const approved = (ps || []).filter((p) => p.status === 'approved').sort(byPoints);
    const pending = (ps || []).filter((p) => p.status === 'pending');
    const active = (gs || []).filter((g) => g.status === 'active');
    const done = (gs || []).filter((g) => g.status !== 'active');
    const left = e.ends_at ? Math.max(0, Math.round((new Date(e.ends_at) - Date.now()) / 60000)) : null;
    body.innerHTML = `
      <p><a href="#/admin/events">→ כל האירועים</a></p>
      <div class="card spread"><div><h2 style="margin:0">${esc(e.title)} <span class="pill ${e.status}">${statusHe[e.status]}</span></h2>
        <div class="muted small">בליץ <span class="tc">${tc(e.base_seconds, e.increment_seconds)}</span> · ${e.duration_minutes} דקות${e.status === 'running' ? ` · נותרו כ-${left} דקות` : ''}</div></div>
        <div class="row">
          ${['draft', 'open'].includes(e.status) ? `<button class="btn green" id="start">▶ התחלת האירוע</button><a class="btn" href="#/admin/events/${id}/edit">עריכה</a><button class="btn danger" id="del">מחיקה</button>` : ''}
          ${e.status === 'running' ? `<button class="btn danger" id="end">סיום האירוע</button>` : ''}
          <a class="btn" href="#/event/${id}">מסך התלמידים</a></div></div>
      ${e.status === 'running' ? '<div class="banner info" style="margin-bottom:14px">המערכת מצמידה יריבים לבד. רק תלמידים שהדף של האירוע פתוח אצלם מקבלים יריב.</div>' : ''}
      ${pending.length ? `<div class="card"><h2>ממתינים לאישור הרשמה לאירוע</h2><table>${pending.map((p) => `<tr><td>${esc(n[p.user_id].full_name)}</td><td class="muted">${esc(gradeLabel(n[p.user_id]))}</td>
        <td class="row"><button class="btn small green" data-yes="${p.user_id}">אישור</button><button class="btn small danger" data-no="${p.user_id}">דחייה</button></td></tr>`).join('')}</table></div>` : ''}
      <div class="grid2">
        <div class="card"><h2>טבלת הנקודות (${approved.length})</h2><div class="scroll"><table><tr><th>#</th><th>שם</th><th class="num">נקודות</th><th class="num">נ׳</th><th class="num">ת׳</th><th class="num">ה׳</th><th></th></tr>
          ${approved.map((p, i) => `<tr><td>${i + 1}</td><td><span class="name-cell">${avatar(n[p.user_id], 26)}${esc(n[p.user_id].full_name)}</span></td><td class="num"><b>${p.points}</b>${flame(p.streak)}</td>
            <td class="num">${p.wins}</td><td class="num">${p.draws}</td><td class="num">${p.losses}</td><td class="small muted">${p.current_game ? '♟' : e.status === 'running' ? (!p.active ? 'בהפסקה' : seen[p.user_id] > Date.now() - 40000 ? 'ממתין' : 'לא מחובר') : ''}</td></tr>`).join('')}</table></div></div>
        <div class="card"><h2>משחקים</h2>
          ${active.length ? `<h3>עכשיו (${active.length})</h3>${active.map((g) => `<div class="spread small"><span>${esc(n[g.white_id].full_name)} – ${esc(n[g.black_id].full_name)} · ${g.ply} מהלכים</span><a class="btn small" href="#/game/${g.id}">צפייה</a></div>`).join('')}` : ''}
          <h3>הסתיימו (${done.length})</h3>${done.slice(0, 40).map((g) => `<div class="spread small" style="margin-bottom:4px"><span>${esc(n[g.white_id].full_name)} <b class="tc">${g.result || '–'}</b> ${esc(n[g.black_id].full_name)} <span class="muted">${termHe[g.termination] || ''}</span></span><a class="btn small" href="#/admin/games/${g.id}">מהלכים</a></div>`).join('') || '<p class="muted small">עוד אין.</p>'}
        </div></div>`;
    hydrateAvatars(body);
    const on = (sel, fn) => $(sel) && ($(sel).onclick = fn);
    on('#start', async () => {
      if (!approved.length) return toast('אין עדיין משתתפים רשומים', true);
      await sb.rpc('admin_start_event', { p_id: id });
      toast('האירוע התחיל ✓');
      load();
    });
    on('#end', async () => {
      if (!confirm('לסיים את האירוע? לא ייפתחו משחקים חדשים, והמשחקים שכבר רצים יסתיימו כרגיל.')) return;
      await sb.rpc('admin_end_event', { p_id: id });
      load();
    });
    on('#del', async () => {
      if (!confirm('למחוק את האירוע?')) return;
      await sb.rpc('admin_delete_event', { p_id: id });
      location.hash = '#/admin/events';
    });
    body.querySelectorAll('[data-yes]').forEach((b) => (b.onclick = () => sb.rpc('admin_decide_registration', { p_event: id, p_user: b.dataset.yes, p_approve: true }).then(load)));
    body.querySelectorAll('[data-no]').forEach((b) => (b.onclick = () => sb.rpc('admin_decide_registration', { p_event: id, p_user: b.dataset.no, p_approve: false }).then(load)));
  };
  if (location.hash.endsWith('/edit')) {
    const { data: e } = await sb.from('events').select('*').eq('id', id).single();
    body.innerHTML = eventForm(e || {});
    $('#evf').onsubmit = (ev) => {
      ev.preventDefault();
      saveEvent(id);
    };
    return;
  }
  await load();
  let deb;
  const later = () => {
    clearTimeout(deb);
    deb = setTimeout(load, 400);
  };
  const ch = sb
    .channel('admin-event-' + id)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'event_players', filter: 'event_id=eq.' + id }, later)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'games', filter: 'event_id=eq.' + id }, later)
    .subscribe();
  const t = setInterval(load, 15000);
  onLeave(() => {
    sb.removeChannel(ch);
    clearInterval(t);
  });
}

// ---------- one game between two chosen players ----------
async function match(body) {
  const { data } = await sb.from('profiles').select('id, full_name, school').eq('status', 'approved').order('full_name');
  const opts = (data || []).map((p) => `<option value="${p.id}">${esc(p.full_name)} (${esc(p.school)})</option>`).join('');
  body.innerHTML = `<form id="mf" class="card narrow" style="margin:0 auto 14px"><h2>משחק בין שני שחקנים</h2>
    <p class="muted small">המשחק יופיע לשני השחקנים בדף הבית שלהם. יש להם 5 דקות להתחיל.</p>
    <label>לבן</label><select id="m-w">${opts}</select>
    <label>שחור</label><select id="m-b">${opts}</select>
    <div class="grid2"><div><label>זמן לכל שחקן (דקות)</label><input id="m-base" type="number" min="0.5" max="60" step="0.5" value="5"></div>
      <div><label>תוספת למהלך (שניות)</label><input id="m-inc" type="number" min="0" max="60" value="3"></div></div>
    <button class="btn primary wide" type="submit">יצירת המשחק</button></form>`;
  if ((data || []).length > 1) $('#m-b').selectedIndex = 1;
  $('#mf').onsubmit = async (e) => {
    e.preventDefault();
    const w = $('#m-w').value;
    const b = $('#m-b').value;
    if (w === b) return toast('צריך שני שחקנים שונים', true);
    const { data: gid, error } = await sb.rpc('admin_create_game', {
      p_white: w,
      p_black: b,
      p_base: Math.round(parseFloat($('#m-base').value) * 60),
      p_inc: parseInt($('#m-inc').value, 10) || 0,
    });
    if (error) return toast('יצירת המשחק נכשלה', true);
    toast('המשחק נוצר ✓');
    location.hash = '#/game/' + gid;
  };
}

// ---------- game archive ----------
async function games(body) {
  const [{ data: gs }, { data: evs }] = await Promise.all([
    sb.from('games').select('id, kind, event_id, white_id, black_id, status, result, termination, ply, created_at, base_ms, inc_ms').order('id', { ascending: false }).limit(300),
    sb.from('events').select('id, title'),
  ]);
  const et = Object.fromEntries((evs || []).map((e) => [e.id, e.title]));
  const n = await names((gs || []).flatMap((g) => [g.white_id, g.black_id]));
  body.innerHTML = `<div class="card"><h2>כל המשחקים</h2><p class="muted small">כל מהלך בכל משחק נשמר. לחיצה על משחק מציגה את המהלכים ומאפשרת להוריד קובץ PGN.</p>
    <div class="scroll"><table><tr><th>#</th><th>לבן</th><th>תוצאה</th><th>שחור</th><th>אירוע</th><th class="num">מהלכים</th><th>תאריך</th><th></th></tr>
    ${(gs || []).map((g) => `<tr><td class="muted">${g.id}</td><td>${esc(n[g.white_id].full_name)}</td><td class="tc">${g.status === 'active' ? '<span class="pill running">משחק</span>' : g.status === 'aborted' ? '<span class="muted">בוטל</span>' : g.result}</td>
      <td>${esc(n[g.black_id].full_name)}</td><td class="small">${esc(et[g.event_id] || (g.kind === 'duel' ? 'דו־קרב' : 'משחק מהמארגן'))}</td><td class="num">${g.ply}</td><td class="small muted">${fmtDate(g.created_at)}</td>
      <td><a class="btn small" href="#/admin/games/${g.id}">פתיחה</a></td></tr>`).join('')}</table></div>
    <button class="btn" id="all-pgn" style="margin-top:10px">הורדת כל המשחקים (PGN)</button></div>`;
  $('#all-pgn').onclick = async () => {
    const { data: full } = await sb.from('games').select('*').neq('status', 'aborted').order('id');
    const nn = await names((full || []).flatMap((g) => [g.white_id, g.black_id]));
    download('all-games.pgn', (full || []).map((g) => pgn({ ...g, event_title: et[g.event_id] }, nn)).join('\n'));
  };
}

async function gameDetail(body, id) {
  const [{ data: g }, { data: mv }] = await Promise.all([
    sb.from('games').select('*').eq('id', id).single(),
    sb.from('moves').select('*').eq('game_id', id).order('ply'),
  ]);
  if (!g) return (body.innerHTML = '<div class="card">המשחק לא נמצא.</div>');
  const ev = g.event_id ? (await sb.from('events').select('title').eq('id', g.event_id).single()).data : null;
  const n = await names([g.white_id, g.black_id]);
  const text = pgn({ ...g, event_title: ev?.title }, n);
  body.innerHTML = `<p><a href="#/admin/games">→ כל המשחקים</a></p>
    <div class="card"><h2>${esc(n[g.white_id].full_name)} – ${esc(n[g.black_id].full_name)} <span class="tc">${g.result || ''}</span></h2>
      <p class="muted small">${esc(ev?.title || 'משחק יחיד')} · ${fmtDate(g.created_at)} · ${termHe[g.termination] || (g.status === 'active' ? 'במהלך משחק' : '')}</p>
      <pre class="pgn">${esc(text)}</pre>
      <div class="row"><button class="btn" id="dl">הורדת PGN</button><a class="btn" href="#/game/${g.id}">על הלוח</a></div>
      <h3>כל המהלכים עם השעונים</h3><div class="scroll"><table><tr><th class="num">#</th><th>מהלך</th><th class="num">שעון לבן</th><th class="num">שעון שחור</th><th>זמן</th></tr>
      ${(mv || []).map((m) => `<tr><td class="num">${Math.floor(m.ply / 2) + 1}${m.ply % 2 ? '…' : '.'}</td><td dir="ltr">${esc(m.san)}</td><td class="num">${(m.white_ms / 1000).toFixed(1)}</td><td class="num">${(m.black_ms / 1000).toFixed(1)}</td><td class="small muted">${new Date(m.played_at).toLocaleTimeString('he-IL')}</td></tr>`).join('')}</table></div></div>`;
  $('#dl').onclick = () => download(`game-${g.id}.pgn`, text);
}

function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/x-chess-pgn' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------- statistics ----------
async function stats(body) {
  const [{ data: ps }, { data: gs }, { data: evs }, { data: eps }] = await Promise.all([
    sb.from('profiles').select('id, status, school, grade, tracks, created_at'),
    sb.from('games').select('id, kind, white_id, black_id, status, result, termination, ply, created_at, event_id'),
    sb.from('events').select('id, title, status'),
    sb.from('event_players').select('event_id, user_id, status, points, best_streak, games, wins, losses'),
  ]);
  const P = ps || [];
  const G = gs || [];
  const fin = G.filter((g) => g.status === 'finished');
  const by = (arr, f) => arr.reduce((m, x) => ((m[f(x)] = (m[f(x)] || 0) + 1), m), {});
  const schools = by(P.filter((p) => p.status === 'approved'), (p) => p.school);
  const tracks = {};
  for (const p of P.filter((x) => x.status === 'approved')) for (const t of p.tracks || []) tracks[t] = (tracks[t] || 0) + 1;
  const duels = G.filter((g) => g.kind === 'duel').length;
  const terms = by(fin, (g) => g.termination);
  const results = by(fin, (g) => g.result);
  // overall record per player
  const rec = {};
  for (const g of fin) {
    for (const [id, c] of [[g.white_id, 'w'], [g.black_id, 'b']]) {
      rec[id] = rec[id] || { games: 0, wins: 0, draws: 0 };
      rec[id].games++;
      if (g.result === '1/2-1/2') rec[id].draws++;
      else if ((g.result === '1-0') === (c === 'w')) rec[id].wins++;
    }
  }
  const top = Object.entries(rec).sort((a, b) => b[1].wins - a[1].wins || b[1].games - a[1].games).slice(0, 10);
  const n = await names(top.map(([id]) => id));
  const days = by(G, (g) => g.created_at.slice(0, 10));
  const bars = (obj, label = (k) => k) => {
    const max = Math.max(1, ...Object.values(obj));
    return Object.entries(obj).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<tr><td>${esc(label(k))}</td><td style="width:55%"><div class="bar" style="width:${(v / max) * 100}%"></div></td><td class="num">${v}</td></tr>`).join('');
  };
  const avgPly = fin.length ? Math.round(fin.reduce((s, g) => s + g.ply, 0) / fin.length / 2) : 0;
  body.innerHTML = `
    <div class="stats">
      <div class="stat"><div class="v">${P.filter((p) => p.status === 'approved').length}</div><div class="k">משתתפים מאושרים</div></div>
      <div class="stat"><div class="v">${P.filter((p) => p.status === 'pending').length}</div><div class="k">בקשות ממתינות</div></div>
      <div class="stat"><div class="v">${(evs || []).length}</div><div class="k">אירועים</div></div>
      <div class="stat"><div class="v">${fin.length}</div><div class="k">משחקים שהסתיימו</div></div>
      <div class="stat"><div class="v">${G.filter((g) => g.status === 'active').length}</div><div class="k">משחקים עכשיו</div></div>
      <div class="stat"><div class="v">${avgPly}</div><div class="k">מהלכים בממוצע למשחק</div></div>
      <div class="stat"><div class="v">${duels}</div><div class="k">משחקי דו־קרב</div></div>
    </div>
    <div class="grid2">
      <div class="card"><h2>הכי הרבה ניצחונות (כל האירועים)</h2><table><tr><th>#</th><th>שם</th><th class="num">ניצחונות</th><th class="num">משחקים</th></tr>
        ${top.map(([id, r], i) => `<tr><td>${i + 1}</td><td><span class="name-cell">${avatar(n[id], 26)}${esc(n[id].full_name)}</span></td><td class="num"><b>${r.wins}</b></td><td class="num">${r.games}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">עוד אין משחקים</td></tr>'}</table></div>
      <div class="card"><h2>משתתפים לפי בית ספר</h2><table>${bars(schools) || '<tr><td class="muted">אין עדיין</td></tr>'}</table></div>
      <div class="card"><h2>משתתפים לפי מגמה</h2><table>${bars(tracks) || '<tr><td class="muted">אין עדיין</td></tr>'}</table></div>
      <div class="card"><h2>איך נגמרו המשחקים</h2><table>${bars(terms, (k) => termHe[k] || k) || '<tr><td class="muted">אין עדיין</td></tr>'}</table>
        <p class="small muted">לבן ניצח ${results['1-0'] || 0} · שחור ניצח ${results['0-1'] || 0} · תיקו ${results['1/2-1/2'] || 0} · בוטלו ${G.filter((g) => g.status === 'aborted').length}</p></div>
      <div class="card"><h2>משחקים לפי יום</h2><table>${bars(days, (k) => new Date(k).toLocaleDateString('he-IL')) || '<tr><td class="muted">אין עדיין</td></tr>'}</table></div>
    </div>
    <div class="card"><h2>אירועים</h2><table><tr><th>אירוע</th><th>מצב</th><th class="num">משתתפים</th><th class="num">משחקים</th><th>מקום ראשון</th></tr>
      ${await Promise.all((evs || []).map(async (e) => {
        const ep = (eps || []).filter((x) => x.event_id === e.id && x.status === 'approved').sort(byPoints);
        const nn = ep[0] ? await names([ep[0].user_id]) : {};
        return `<tr><td>${esc(e.title)}</td><td><span class="pill ${e.status}">${statusHe[e.status]}</span></td><td class="num">${ep.length}</td><td class="num">${G.filter((g) => g.event_id === e.id && g.status === 'finished').length}</td>
          <td>${ep[0] && ep[0].games ? `${esc(nn[ep[0].user_id].full_name)} (${ep[0].points} נק׳)` : '—'}</td></tr>`;
      })).then((r) => r.join(''))}</table></div>`;
  hydrateAvatars(body);
}
