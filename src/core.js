// Shared helpers: connection, current user, small UI tools.
import { createClient } from '@supabase/supabase-js';

export const SUPABASE_URL = 'https://hnbiapgrhklbeuurypro.supabase.co';
// public key: what it can do is limited by the database's security rules
export const SUPABASE_KEY = 'sb_publishable_X7b8uQqwpahYfMXTQFZvxA_26ihzKRl';

export const sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true },
});

export const state = { user: null, profile: null, serverOffset: 0 };

export const $ = (sel, root = document) => root.querySelector(sel);
export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function toast(text, bad = false) {
  const t = $('#toast');
  t.textContent = text;
  t.className = 'toast' + (bad ? ' bad' : '');
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), 3500);
}

export function setView(html) {
  const v = $('#view');
  v.innerHTML = html;
  return v;
}

// cleanup for the current screen (timers, live subscriptions)
const cleanups = [];
export function onLeave(fn) {
  cleanups.push(fn);
}
export function leaveScreen() {
  while (cleanups.length) {
    try {
      cleanups.pop()();
    } catch (e) {}
  }
}

export async function loadProfile() {
  const { data } = await sb.auth.getUser();
  state.user = data?.user || null;
  state.profile = null;
  if (state.user) {
    const r = await sb.from('profiles').select('*').eq('id', state.user.id).maybeSingle();
    state.profile = r.data || null;
  }
  return state.profile;
}

// server clock minus local clock, from the "ping" call
export async function syncClock(eventId = null) {
  const t0 = Date.now();
  const { data, error } = await sb.rpc('ping', { p_event: eventId });
  const t1 = Date.now();
  if (!error && data) state.serverOffset = new Date(data).getTime() - (t0 + t1) / 2;
  return !error;
}
export const serverNow = () => Date.now() + state.serverOffset;

export function fmtClock(ms) {
  ms = Math.max(0, ms);
  const total = Math.floor(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  if (ms < 10000) return `${m}:${String(s).padStart(2, '0')}.${Math.floor((ms % 1000) / 100)}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}
export const tc = (base, inc) => `${base % 60 === 0 ? base / 60 : (base / 60).toFixed(1)}+${inc}`;
export const fmtDate = (d) =>
  d ? new Date(d).toLocaleString('he-IL', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
export const statusHe = {
  draft: 'טיוטה',
  open: 'פתוח להרשמה',
  running: 'מתקיים עכשיו',
  finished: 'הסתיים',
  pending: 'ממתין לאישור',
  approved: 'מאושר',
  rejected: 'נדחה',
  withdrawn: 'בוטל',
};
export const termHe = {
  checkmate: 'מט',
  timeout: 'נגמר הזמן',
  resign: 'כניעה',
  agreement: 'תיקו בהסכמה',
  stalemate: 'פט',
  insufficient: 'אין מספיק כלים למט',
  repetition: 'חזרה משולשת',
  'fifty moves': 'חוק 50 המהלכים',
  aborted: 'בוטל',
  'white did not move': 'הלבן לא שיחק בזמן',
  'black did not move': 'השחור לא שיחק בזמן',
};

// what players may see about each other: name, grade, photo
const nameCache = new Map();
export async function names(ids, fresh = false) {
  const need = [...new Set(ids)].filter((id) => id && (fresh || !nameCache.has(id)));
  if (need.length) {
    const { data } = await sb.from('players').select('id, full_name, grade, role, avatar_path').in('id', need);
    for (const p of data || []) nameCache.set(p.id, p);
  }
  const out = {};
  for (const id of ids) out[id] = nameCache.get(id) || { id, full_name: '—', grade: '', role: 'student', avatar_path: null };
  return out;
}
export const forgetName = (id) => nameCache.delete(id);

// ---------- photos ----------
// Photos are private: the page asks for short-lived links, in one batch.
const urlCache = new Map();
export function avatar(p, size = 36) {
  const name = (p && p.full_name) || '?';
  let hue = 0;
  for (const ch of name) hue = (hue * 31 + ch.charCodeAt(0)) % 360;
  const inner = p && p.avatar_path ? `<img data-avatar="${esc(p.avatar_path)}" alt="">` : `<span>${esc(name.trim()[0] || '?')}</span>`;
  return `<span class="av" style="--s:${size}px;--h:${hue}">${inner}</span>`;
}
export async function hydrateAvatars(root = document) {
  const imgs = [...root.querySelectorAll('img[data-avatar]')];
  const need = [...new Set(imgs.map((i) => i.dataset.avatar))].filter((p) => !urlCache.has(p));
  if (need.length) {
    const { data } = await sb.storage.from('avatars').createSignedUrls(need, 3600);
    for (const r of data || []) if (r.signedUrl) urlCache.set(r.path, r.signedUrl);
  }
  for (const i of imgs) {
    const u = urlCache.get(i.dataset.avatar);
    if (u) i.src = u;
    else i.replaceWith(Object.assign(document.createElement('span'), { textContent: '?' }));
  }
}

export const TRACKS = ['כימיה', 'פיזיקה', 'פיזיקה מחקרית', 'מ״ח'];
const TRACK_CLASS = { 'כימיה': 'chem', 'פיזיקה': 'phys', 'פיזיקה מחקרית': 'research', 'מ״ח': 'brain' };
export const trackChips = (tracks) => (tracks || []).map((t) => `<span class="track ${TRACK_CLASS[t] || ''}">${esc(t)}</span>`).join('');

export function pgn(game, n) {
  const res = game.result || '*';
  const head = [
    `[Event "${game.event_title || 'Online game'}"]`,
    `[Date "${(game.created_at || '').slice(0, 10).replace(/-/g, '.')}"]`,
    `[White "${n[game.white_id]?.full_name || '?'}"]`,
    `[Black "${n[game.black_id]?.full_name || '?'}"]`,
    `[Result "${res}"]`,
    `[TimeControl "${game.base_ms / 1000}+${game.inc_ms / 1000}"]`,
  ].join('\n');
  const parts = [];
  (game.san_moves || []).forEach((m, i) => parts.push(i % 2 === 0 ? `${i / 2 + 1}. ${m}` : m));
  return `${head}\n\n${parts.join(' ')} ${res}\n`;
}

// arena order: points, then longest win streak, most wins, fewest losses
export const byPoints = (a, b) => b.points - a.points || b.best_streak - a.best_streak || b.wins - a.wins || a.losses - b.losses;
export const flame = (streak) => (streak >= 2 ? ` <span class="flame" title="רצף של ${streak} ניצחונות: הניצחון הבא שווה 4 נקודות">🔥${streak}</span>` : '');

// "כיתה ט" for a student, "מורה" for a teacher
export const gradeLabel = (p) => (!p ? '' : p.role === 'teacher' ? 'מורה' : p.grade ? 'כיתה ' + p.grade : '');
