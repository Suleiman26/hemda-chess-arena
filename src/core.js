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

// names of players by id (only name and school are visible to students)
const nameCache = new Map();
export async function names(ids) {
  const need = [...new Set(ids)].filter((id) => id && !nameCache.has(id));
  if (need.length) {
    const { data } = await sb.from('players').select('id, full_name, school').in('id', need);
    for (const p of data || []) nameCache.set(p.id, p);
  }
  const out = {};
  for (const id of ids) out[id] = nameCache.get(id) || { full_name: '—', school: '' };
  return out;
}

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
