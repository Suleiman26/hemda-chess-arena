// Registration request: creates a blocked account and a "pending" profile.
// The student cannot log in until the organiser approves the request.
import { createClient } from 'npm:@supabase/supabase-js@2';
import nodemailer from 'npm:nodemailer@6.9.16';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

async function mail(to: string[], subject: string, html: string) {
  const user = Deno.env.get('GMAIL_USER');
  const pass = Deno.env.get('GMAIL_APP_PASSWORD');
  if (!user || !pass || !to.length) return;
  const t = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass } });
  await t.sendMail({ from: `"תחרות השחמט של חמד״ע" <${user}>`, to: to.join(','), subject, html });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  let b: Record<string, unknown>;
  try {
    b = await req.json();
  } catch {
    return json({ error: 'bad_request' }, 400);
  }
  const f = {
    full_name: clean(b.full_name, 80),
    phone: clean(b.phone, 20),
    email: clean(b.email, 120).toLowerCase(),
    school: clean(b.school, 80),
    grade: clean(b.grade, 20),
    teacher: clean(b.teacher, 80),
  };
  // a teacher has no grade and no teacher of their own
  const role = b.role === 'teacher' ? 'teacher' : 'student';
  const TRACKS = ['כימיה', 'פיזיקה', 'פיזיקה מחקרית', 'מ״ח'];
  const tracks = Array.isArray(b.tracks) ? [...new Set(b.tracks.filter((t) => typeof t === 'string' && TRACKS.includes(t)))] : [];
  const password = typeof b.password === 'string' ? b.password : '';
  const errors: string[] = [];
  if (f.full_name.length < 2) errors.push('full_name');
  if (!/^\+?[0-9][0-9\- ]{6,18}$/.test(f.phone)) errors.push('phone');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email)) errors.push('email');
  if (f.school.length < 2) errors.push('school');
  if (role === 'student' && f.grade.length < 1) errors.push('grade');
  if (role === 'student' && f.teacher.length < 2) errors.push('teacher');
  if (password.length < 8 || password.length > 72) errors.push('password');
  if ((role === 'student' && tracks.length < 1) || tracks.length > 2) errors.push('tracks');
  if (b.consent !== true) errors.push('consent');
  if (errors.length) return json({ error: 'invalid', fields: errors }, 400);

  // a simple brake against floods of requests
  const since = new Date(Date.now() - 60_000).toISOString();
  const { count } = await admin.from('profiles').select('id', { count: 'exact', head: true }).gte('created_at', since);
  if ((count ?? 0) > 30) return json({ error: 'busy' }, 429);

  // the full name is the username: it must be free
  const username = f.full_name;
  const { data: taken } = await admin.from('profiles').select('id').ilike('username', username.replace(/[%_\\]/g, (c) => '\\' + c)).limit(1);
  if (taken && taken.length) return json({ error: 'name_taken' }, 409);
  const { data: sameMail } = await admin.from('profiles').select('id').eq('email', f.email).limit(1);
  if (sameMail && sameMail.length) return json({ error: 'exists' }, 409);

  // sign-in uses an internal address; the student's own email is kept for notices only
  const { data, error } = await admin.auth.admin.createUser({
    email: `${crypto.randomUUID()}@players.hemda-chess.org`,
    password,
    email_confirm: true,
    ban_duration: '876000h', // blocked until approved
    user_metadata: { full_name: f.full_name },
  });
  if (error || !data.user) {
    return json({ error: 'failed' }, 500);
  }
  const { error: pe } = await admin.from('profiles').insert({ id: data.user.id, ...f, grade: role === 'teacher' ? null : f.grade, teacher: role === 'teacher' ? null : f.teacher, tracks, username, role });
  if (pe) {
    await admin.auth.admin.deleteUser(data.user.id);
    return json({ error: pe.code === '23505' ? 'name_taken' : 'failed' }, pe.code === '23505' ? 409 : 500);
  }

  // tell the organisers that a request is waiting
  try {
    const { data: admins } = await admin.from('profiles').select('email').eq('is_admin', true);
    const to = (admins ?? []).map((a) => a.email);
    await mail(
      to,
      `בקשת הרשמה חדשה: ${f.full_name}`,
      `<div dir="rtl" style="font-family:Arial,sans-serif;font-size:15px">
        <p>התקבלה בקשת הרשמה חדשה לתחרות השחמט:</p>
        <p><b>${esc(f.full_name)}</b>${role === 'teacher' ? ' (מורה)' : ''}<br>${esc(f.school)}${role === 'teacher' ? '' : `, כיתה ${esc(f.grade)}`}${tracks.length ? `<br>מגמה: ${esc(tracks.join(', '))}` : ''}${role === 'teacher' ? '' : `<br>מורה: ${esc(f.teacher)}`}</p>
        <p>לאישור, היכנסו לדף הניהול באתר.</p></div>`,
    );
  } catch (e) {
    console.error('mail to admins failed', e);
  }
  return json({ ok: true });
});
