// Organiser actions that touch accounts: approve or reject a registration
// request (and email the student when approved).
import { createClient } from 'npm:@supabase/supabase-js@2';
import nodemailer from 'npm:nodemailer@6.9.16';

const SITE = 'https://hemda-chess-arena.github.io/';
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

async function mail(to: string, subject: string, html: string) {
  const user = Deno.env.get('GMAIL_USER');
  const pass = Deno.env.get('GMAIL_APP_PASSWORD');
  if (!user || !pass) return 'no_mail_settings';
  const t = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass } });
  await t.sendMail({ from: `"תחרות השחמט של חמד״ע" <${user}>`, to, subject, html });
  return 'sent';
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
  const { data: u } = await db.auth.getUser(token);
  if (!u?.user) return json({ error: 'auth' }, 401);
  const { data: me } = await db.from('profiles').select('is_admin, status').eq('id', u.user.id).single();
  if (!me?.is_admin || me.status !== 'approved') return json({ error: 'not_admin' }, 403);

  const b = await req.json().catch(() => ({}));
  const id = typeof b.user_id === 'string' ? b.user_id : '';
  const { data: p } = await db.from('profiles').select('*').eq('id', id).single();
  if (!p) return json({ error: 'no_user' }, 404);

  if (b.action === 'approve') {
    const { error } = await db.auth.admin.updateUserById(id, { ban_duration: 'none' });
    if (error) return json({ error: 'failed' }, 500);
    await db.from('profiles').update({ status: 'approved', decided_at: new Date().toISOString() }).eq('id', id);
    await db.from('players').upsert({ id, full_name: p.full_name, grade: p.grade, role: p.role ?? 'student' });
    let mailed = 'not_sent';
    try {
      mailed = await mail(
        p.email,
        'ההרשמה שלך לתחרות השחמט אושרה',
        `<div dir="rtl" style="font-family:Arial,sans-serif;font-size:16px;line-height:1.6">
          <p>שלום ${esc(p.full_name)},</p>
          <p>בקשת ההרשמה שלך לתחרות השחמט <b>אושרה</b>.</p>
          <p>אפשר להיכנס עכשיו. שם המשתמש שלך הוא השם המלא שכתבת בהרשמה: <b>${esc(p.username || p.full_name)}</b>, והסיסמה היא זו שבחרת.</p>
          <p><a href="${SITE}" style="background:#e3b341;color:#111;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:bold">כניסה לאתר התחרות</a></p>
          <p>בהצלחה!</p></div>`,
      );
    } catch (e) {
      console.error('approval mail failed', e);
      mailed = 'failed';
    }
    return json({ ok: true, mail: mailed });
  }
  // a student forgot the password: the organiser sets a new one and passes it on
  if (b.action === 'set_password') {
    const pw = typeof b.password === 'string' ? b.password : '';
    if (pw.length < 8 || pw.length > 72) return json({ error: 'short' }, 400);
    const { error } = await db.auth.admin.updateUserById(id, { password: pw });
    if (error) return json({ error: 'failed' }, 500);
    return json({ ok: true });
  }
  if (b.action === 'reject') {
    await db.auth.admin.updateUserById(id, { ban_duration: '876000h' });
    await db.from('profiles').update({ status: 'rejected', decided_at: new Date().toISOString() }).eq('id', id);
    await db.from('players').delete().eq('id', id);
    return json({ ok: true });
  }
  return json({ error: 'action' }, 400);
});
