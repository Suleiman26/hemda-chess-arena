// Duels: challenge another player, and answer challenges from anywhere on the site.
import { sb, state, setView, esc, $, toast, avatar, hydrateAvatars, names, onLeave, gradeLabel } from './core.js';

export const TIME_CONTROLS = [
  [60, 0],
  [180, 0],
  [180, 2],
  [300, 0],
  [300, 3],
  [600, 0],
];
export const tcLabel = (b, i) => `${b / 60}+${i}`;
const ERR = { already: 'כבר יש ביניכם אתגר פתוח', 'too many': 'אפשר לשלוח עד 3 אתגרים פתוחים בבת אחת', 'no player': 'השחקן לא זמין' };

export async function playersScreen() {
  const me = state.user.id;
  const [{ data: all }, { data: out }] = await Promise.all([
    sb.from('players').select('id, full_name, grade, role, avatar_path').neq('id', me).order('full_name'),
    sb.from('challenges').select('*').eq('from_id', me).eq('status', 'pending').gt('created_at', new Date(Date.now() - 300000).toISOString()),
  ]);
  const waiting = new Set((out || []).map((c) => c.to_id));
  let pick = 0; // chosen time control
  setView(`
    <section class="duels">
      <h1 class="display">דו־קרב</h1>
      <p class="lead">בוחרים יריב ושולחים לו אתגר. אם הוא מאשר, המשחק נפתח לשניכם מיד. משחקי דו־קרב לא משנים דירוג באירועים.</p>
      <div class="tc-pick" role="radiogroup" aria-label="זמן למשחק">${TIME_CONTROLS.map(([b, i], k) => `<button class="tc-chip${k === pick ? ' on' : ''}" data-k="${k}" role="radio" aria-checked="${k === pick}"><b>${tcLabel(b, i)}</b><span>${b / 60} דק׳${i ? ` ועוד ${i} שנ׳` : ''}</span></button>`).join('')}</div>
      <input id="q" class="search" placeholder="חיפוש שחקן לפי שם או כיתה">
      <div id="plist" class="player-list"></div>
    </section>`);
  const draw = () => {
    const q = $('#q').value.trim();
    const list = (all || []).filter((p) => !q || (p.full_name + ' ' + gradeLabel(p)).includes(q));
    $('#plist').innerHTML = list.length
      ? list.map((p) => `<div class="player-row">${avatar(p, 44)}<div class="pr-name"><b>${esc(p.full_name)}</b><span>${esc(gradeLabel(p))}</span></div>
          ${waiting.has(p.id) ? `<button class="btn small" data-cancel="${p.id}">ממתין לתשובה · ביטול</button>` : `<button class="btn small primary" data-ch="${p.id}">אתגר</button>`}</div>`).join('')
      : '<p class="muted">לא נמצאו שחקנים.</p>';
    hydrateAvatars($('#plist'));
  };
  draw();
  $('#q').oninput = draw;
  document.querySelectorAll('.tc-chip').forEach((b) => {
    b.onclick = () => {
      pick = +b.dataset.k;
      document.querySelectorAll('.tc-chip').forEach((x) => {
        x.classList.toggle('on', +x.dataset.k === pick);
        x.setAttribute('aria-checked', +x.dataset.k === pick);
      });
    };
  });
  $('#plist').onclick = async (e) => {
    const ch = e.target.closest('[data-ch]');
    const cancel = e.target.closest('[data-cancel]');
    if (ch) {
      ch.disabled = true;
      const [b, i] = TIME_CONTROLS[pick];
      const { error } = await sb.rpc('send_challenge', { p_to: ch.dataset.ch, p_base: b, p_inc: i });
      if (error) {
        ch.disabled = false;
        return toast(ERR[(error.message || '').trim()] || 'שליחת האתגר נכשלה', true);
      }
      waiting.add(ch.dataset.ch);
      toast('האתגר נשלח. כשהיריב יאשר, המשחק ייפתח.');
      draw();
    }
    if (cancel) {
      const c = (out || []).find((x) => x.to_id === cancel.dataset.cancel);
      const { data: fresh } = await sb.from('challenges').select('id').eq('from_id', me).eq('to_id', cancel.dataset.cancel).eq('status', 'pending');
      for (const x of fresh || (c ? [c] : [])) await sb.rpc('cancel_challenge', { p_id: x.id });
      waiting.delete(cancel.dataset.cancel);
      toast('האתגר בוטל');
      draw();
    }
  };
}

// ---------- incoming challenges, on every page ----------
let dockShown = new Set();
async function showIncoming() {
  const me = state.user.id;
  const { data } = await sb.from('challenges').select('*').eq('to_id', me).eq('status', 'pending').gt('created_at', new Date(Date.now() - 300000).toISOString()).order('id');
  const dock = $('#dock');
  const list = data || [];
  dockShown = new Set(list.map((c) => c.id));
  if (!list.length) {
    dock.hidden = true;
    dock.innerHTML = '';
    return;
  }
  const n = await names(list.map((c) => c.from_id));
  dock.innerHTML = list
    .map((c) => `<div class="challenge" data-id="${c.id}">${avatar(n[c.from_id], 40)}
      <div><b>${esc(n[c.from_id].full_name)}</b> מזמין/ה אותך לדו־קרב<div class="small">${tcLabel(c.base_seconds, c.increment_seconds)} · ${esc(gradeLabel(n[c.from_id]))}</div></div>
      <div class="row"><button class="btn small green" data-yes="${c.id}">לשחק</button><button class="btn small" data-no="${c.id}">לא עכשיו</button></div></div>`)
    .join('');
  dock.hidden = false;
  hydrateAvatars(dock);
}

export function startChallengeWatch() {
  const me = state.user.id;
  const dock = $('#dock');
  dock.onclick = async (e) => {
    const y = e.target.closest('[data-yes]');
    const no = e.target.closest('[data-no]');
    if (!y && !no) return;
    const id = +(y || no).dataset[y ? 'yes' : 'no'];
    const { data: gid, error } = await sb.rpc('answer_challenge', { p_id: id, p_accept: !!y });
    await showIncoming();
    if (error) return toast('לא ניתן לענות לאתגר', true);
    if (y && gid) location.hash = '#/game/' + gid;
    else if (y) toast('האתגר כבר לא בתוקף', true);
  };
  showIncoming();
  const ch = sb
    .channel('challenges-' + me)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'challenges', filter: 'to_id=eq.' + me }, () => showIncoming())
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'challenges', filter: 'from_id=eq.' + me }, async (p) => {
      if (p.new.status === 'accepted' && p.new.game_id) {
        const n = await names([p.new.to_id]);
        toast(`${n[p.new.to_id].full_name} קיבל/ה את האתגר. המשחק מתחיל!`);
        location.hash = '#/game/' + p.new.game_id;
      } else if (p.new.status === 'declined') {
        const n = await names([p.new.to_id]);
        toast(`${n[p.new.to_id].full_name} לא יכול/ה לשחק עכשיו`);
      }
    })
    .subscribe();
  // challenges expire after 5 minutes: refresh the dock now and then
  const t = setInterval(() => dockShown.size && showIncoming(), 30000);
  return () => {
    sb.removeChannel(ch);
    clearInterval(t);
  };
}
