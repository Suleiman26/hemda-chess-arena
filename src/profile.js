// A player's own profile: photo (the only thing they can change), details, record.
import { sb, state, setView, esc, $, toast, avatar, hydrateAvatars, trackChips, names, forgetName, statusHe, byPoints, gradeLabel } from './core.js';

// my results over all games, and my place in each event
export async function myRecord(me) {
  const [{ data: games }, { data: mine }] = await Promise.all([
    sb.from('games').select('white_id, black_id, result').eq('status', 'finished').or(`white_id.eq.${me},black_id.eq.${me}`),
    sb.from('event_players').select('event_id, points, games, status').eq('user_id', me).eq('status', 'approved'),
  ]);
  const rec = { games: 0, wins: 0, draws: 0, losses: 0, places: {} };
  for (const g of games || []) {
    rec.games++;
    if (g.result === '1/2-1/2') rec.draws++;
    else if ((g.result === '1-0') === (g.white_id === me)) rec.wins++;
    else rec.losses++;
  }
  const ids = (mine || []).map((r) => r.event_id);
  if (ids.length) {
    const { data: all } = await sb.from('event_players').select('event_id, user_id, points, best_streak, wins, losses').in('event_id', ids).eq('status', 'approved');
    for (const id of ids) {
      const t = (all || []).filter((r) => r.event_id === id).sort(byPoints);
      const i = t.findIndex((r) => r.user_id === me);
      rec.places[id] = { place: i + 1, of: t.length, points: t[i]?.points ?? 0, played: (mine.find((m) => m.event_id === id) || {}).games || 0 };
    }
  }
  return rec;
}

// square crop, 256 px, JPEG: small and fast to load for everyone
function shrink(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const side = Math.min(img.width, img.height);
      const c = document.createElement('canvas');
      c.width = c.height = 256;
      c.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 256, 256);
      URL.revokeObjectURL(img.src);
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('blob'))), 'image/jpeg', 0.85);
    };
    img.onerror = () => reject(new Error('image'));
    img.src = URL.createObjectURL(file);
  });
}

export async function profileScreen() {
  const me = state.user.id;
  const p = state.profile;
  const [pl, rec, { data: evs }] = await Promise.all([
    names([me], true).then((n) => n[me]),
    myRecord(me),
    sb.from('events').select('id, title, status, finished_at, started_at').in('status', ['running', 'finished']).order('created_at', { ascending: false }),
  ]);
  const myEvents = (evs || []).filter((e) => rec.places[e.id]);
  const lock = '<span class="lock" title="לא ניתן לשנות. לשינוי פנו למארגן">🔒</span>';
  setView(`
    <section class="profile">
      <div class="profile-head">
        <div class="photo-box">${avatar(pl, 132)}
          <label class="btn small" for="pic">${pl.avatar_path ? 'החלפת תמונה' : 'הוספת תמונה'}</label>
          <input id="pic" type="file" accept="image/jpeg,image/png,image/webp" hidden>
          ${pl.avatar_path ? '<button class="btn small danger" id="pic-del">הסרה</button>' : ''}
        </div>
        <div>
          <h1 class="display">${esc(p.full_name)}</h1>
          <div class="who-line"><span>${esc(gradeLabel(p))}</span><span>${esc(p.school)}</span></div>
          <div class="tracks">${trackChips(p.tracks)}</div>
          <p class="muted small">שחקנים אחרים רואים רק את השם, התמונה והכיתה שלך.</p>
        </div>
      </div>

      <div class="record">
        <div><b>${rec.games}</b><span>משחקים</span></div>
        <div class="w"><b>${rec.wins}</b><span>ניצחונות</span></div>
        <div><b>${rec.draws}</b><span>תיקו</span></div>
        <div class="l"><b>${rec.losses}</b><span>הפסדים</span></div>
      </div>

      <div class="grid2">
        <div class="card"><h2>האירועים שלי</h2>
          ${myEvents.length ? `<table><tr><th>אירוע</th><th class="num">מקום</th><th class="num">נקודות</th><th class="num">משחקים</th><th></th></tr>
            ${myEvents.map((e) => {
              const r = rec.places[e.id];
              const medal = e.status === 'finished' ? ['🥇', '🥈', '🥉'][r.place - 1] || '' : '';
              return `<tr><td>${esc(e.title)}${e.status === 'running' ? ' <span class="pill running">עכשיו</span>' : ''}</td><td class="num">${medal} ${r.place}/${r.of}</td><td class="num"><b>${r.points}</b></td><td class="num">${r.played}</td>
                <td><a class="btn small" href="#/event/${e.id}">${e.status === 'finished' ? 'תוצאות' : 'כניסה'}</a></td></tr>`;
            }).join('')}</table>` : '<p class="muted">עוד לא השתתפת באירוע. האירועים הפתוחים מחכים בדף הבית.</p>'}
        </div>
        <div class="card"><h2>הפרטים שלי</h2>
          <dl class="details">
            <dt>שם מלא</dt><dd>${esc(p.full_name)} ${lock}</dd>
            <dt>מייל</dt><dd dir="ltr">${esc(p.email)} ${lock}</dd>
            <dt>טלפון</dt><dd dir="ltr">${esc(p.phone)} ${lock}</dd>
            ${p.role === 'teacher' ? '<dt>תפקיד</dt><dd>מורה</dd>' : `<dt>מורה</dt><dd>${esc(p.teacher)} ${lock}</dd>`}
            <dt>מגמות</dt><dd>${esc((p.tracks || []).join(', ') || '—')}</dd>
            <dt>מצב החשבון</dt><dd>${statusHe[p.status]}</dd>
          </dl>
          <p class="muted small">צריך לתקן פרט? פנו למארגן התחרות.</p>
        </div>
        <div class="card"><h2>שינוי סיסמה</h2>
          <form id="pw-form">
            <label for="pw1">סיסמה חדשה (לפחות 8 תווים)</label>
            <input type="password" id="pw1" minlength="8" autocomplete="new-password" required>
            <label for="pw2">שוב את הסיסמה החדשה</label>
            <input type="password" id="pw2" minlength="8" autocomplete="new-password" required>
            <button class="btn primary wide" type="submit">שמירת הסיסמה</button>
          </form>
        </div>
      </div>
    </section>`);
  hydrateAvatars();

  $('#pic').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    if (!/^image\//.test(f.type)) return toast('אפשר להעלות רק תמונה', true);
    toast('מעלה את התמונה…');
    try {
      const blob = await shrink(f);
      const path = `${me}/${Date.now()}.jpg`;
      const up = await sb.storage.from('avatars').upload(path, blob, { contentType: 'image/jpeg' });
      if (up.error) throw up.error;
      const { error } = await sb.rpc('set_my_avatar', { p_path: path });
      if (error) throw error;
      if (pl.avatar_path) await sb.storage.from('avatars').remove([pl.avatar_path]);
      forgetName(me);
      toast('התמונה עודכנה ✓');
      profileScreen();
    } catch (err) {
      console.error(err);
      toast('העלאת התמונה נכשלה. נסו תמונה אחרת (JPG או PNG).', true);
    }
  };
  $('#pw-form').onsubmit = async (e) => {
    e.preventDefault();
    const a = $('#pw1').value, b = $('#pw2').value;
    if (a.length < 8) return toast('הסיסמה צריכה לפחות 8 תווים', true);
    if (a !== b) return toast('שתי הסיסמאות לא זהות', true);
    const { error } = await sb.auth.updateUser({ password: a });
    if (error) return toast(/different/i.test(error.message) ? 'זו כבר הסיסמה הנוכחית שלך' : 'שמירת הסיסמה נכשלה. נסו שוב.', true);
    e.target.reset();
    toast('הסיסמה נשמרה ✓');
  };
  const del = $('#pic-del');
  if (del)
    del.onclick = async () => {
      await sb.rpc('set_my_avatar', { p_path: null });
      await sb.storage.from('avatars').remove([pl.avatar_path]);
      forgetName(me);
      toast('התמונה הוסרה');
      profileScreen();
    };
}
