// Login and registration request screens.
import { sb, setView, esc, $, toast, loadProfile, TRACKS } from './core.js';

export function loginScreen(go) {
  setView(`
    <div class="card narrow">
      <h1>כניסה</h1>
      <form id="login">
        <label for="email">שם משתמש (השם המלא שלך, כמו בהרשמה)</label>
        <input id="email" type="text" autocomplete="username" required>
        <label for="pw">סיסמה</label>
        <input id="pw" type="password" autocomplete="current-password" required>
        <button class="btn primary wide" type="submit">כניסה</button>
        <div class="note" id="msg"></div>
      </form>
      <p class="muted small" style="margin-top:16px">עדיין אין לך חשבון? <a href="#/register">שליחת בקשת הרשמה</a></p>
    </div>`);
  $('#login').onsubmit = async (e) => {
    e.preventDefault();
    const msg = $('#msg');
    msg.className = 'note';
    msg.textContent = 'מתחבר…';
    // students sign in with their full name; the organiser may also use an email
    const who = $('#email').value.trim();
    let address = who;
    if (!who.includes('@')) {
      const { data, error: e1 } = await sb.rpc('login_address', { p_username: who });
      if (e1 || !data) {
        msg.className = 'note bad';
        msg.textContent = 'הכניסה נכשלה. נסו שוב בעוד רגע.';
        return;
      }
      address = data;
    }
    const { error } = await sb.auth.signInWithPassword({ email: address, password: $('#pw').value });
    if (error) {
      msg.className = 'note bad';
      msg.textContent = /banned/i.test(error.message)
        ? 'בקשת ההרשמה שלך עדיין לא אושרה. כשהיא תאושר, יישלח אליך מייל.'
        : 'השם או הסיסמה לא נכונים. שם המשתמש הוא השם המלא שכתבת בהרשמה.';
      return;
    }
    await loadProfile();
    go('#/');
  };
}

const FIELDS = [
  ['full_name', 'שם מלא (זה יהיה שם המשתמש שלך)', 'text', 'username'],
  ['phone', 'מספר טלפון', 'tel', 'tel'],
  ['email', 'מייל (לקבלת הודעה כשההרשמה תאושר)', 'email', 'email'],
  ['school', 'שם בית הספר', 'text', 'organization'],
  ['teacher', 'שם המורה', 'text', 'off'],
];
const FIELD_ERR = {
  full_name: 'שם מלא',
  phone: 'מספר טלפון תקין',
  email: 'מייל תקין',
  school: 'שם בית ספר',
  grade: 'כיתה',
  tracks: 'מגמה (אחת או שתיים)',
  teacher: 'שם המורה',
  password: 'סיסמה של 8 תווים לפחות',
  consent: 'אישור תנאי השמירה של המידע',
};

export function registerScreen() {
  setView(`
    <div class="card narrow">
      <h1>בקשת הרשמה</h1>
      <p class="muted small">הבקשה תגיע למארגן התחרות. אחרי שהוא יאשר אותה, יישלח אליך מייל ואפשר יהיה להיכנס.</p>
      <form id="reg" novalidate>
        <fieldset class="role-pick"><legend>נרשמים בתור</legend>
          <label class="role-opt"><input type="radio" name="role" value="student" checked><span>תלמיד/ה</span></label>
          <label class="role-opt"><input type="radio" name="role" value="teacher"><span>מורה</span></label>
        </fieldset>
        ${FIELDS.map(([k, l, t, ac]) => `<div class="fld${k === 'teacher' ? ' student-only' : ''}"><label for="${k}">${l}</label><input id="${k}" type="${t}" autocomplete="${ac}" required></div>`).join('')}
        <div class="fld student-only"><label for="grade">כיתה</label>
        <select id="grade" required><option value="">בחירת כיתה</option>${['ז', 'ח', 'ט', 'י', 'יא', 'יב'].map((g) => `<option>${g}</option>`).join('')}</select></div>
        <fieldset class="tracks-pick"><legend>מגמה <span class="muted" id="tracks-hint">(אפשר לסמן עד שתיים)</span></legend>
          ${TRACKS.map((t) => `<label class="track-opt"><input type="checkbox" name="track" value="${t}"><span>${t}</span></label>`).join('')}
        </fieldset>
        <label for="password">סיסמה (8 תווים לפחות)</label>
        <input id="password" type="password" autocomplete="new-password" minlength="8" required>
        <label for="password2">אימות סיסמה</label>
        <input id="password2" type="password" autocomplete="new-password" required>
        <label class="check" style="margin-top:14px"><input id="consent" type="checkbox">
          <span>אני מסכים/ה שהפרטים שמילאתי יישמרו לצורך ניהול התחרות בלבד. הטלפון והמייל גלויים רק למארגן, ושאר המשתתפים רואים רק שם ובית ספר.</span></label>
        <button class="btn primary wide" type="submit">שליחת בקשה</button>
        <div class="note" id="msg"></div>
      </form>
      <p class="muted small" style="margin-top:16px">כבר יש לך חשבון? <a href="#/login">כניסה</a></p>
    </div>`);
  // a teacher has no grade and no teacher; the track is optional for teachers
  const isTeacher = () => document.querySelector('input[name=role]:checked').value === 'teacher';
  document.querySelectorAll('input[name=role]').forEach((r) =>
    r.addEventListener('change', () => {
      document.querySelectorAll('.student-only').forEach((el) => (el.hidden = isTeacher()));
      $('#tracks-hint').textContent = isTeacher() ? '(לא חובה, עד שתיים)' : '(אפשר לסמן עד שתיים)';
    }),
  );
  // at most two tracks: the others are disabled once two are chosen
  const boxes = [...document.querySelectorAll('input[name=track]')];
  boxes.forEach((b) =>
    b.addEventListener('change', () => {
      const n = boxes.filter((x) => x.checked).length;
      boxes.forEach((x) => (x.disabled = !x.checked && n >= 2));
    }),
  );
  $('#reg').onsubmit = async (e) => {
    e.preventDefault();
    const msg = $('#msg');
    const body = Object.fromEntries(FIELDS.map(([k]) => [k, $('#' + k).value.trim()]));
    body.role = isTeacher() ? 'teacher' : 'student';
    body.grade = isTeacher() ? '' : $('#grade').value;
    if (isTeacher()) body.teacher = '';
    body.tracks = boxes.filter((x) => x.checked).map((x) => x.value);
    if (!isTeacher() && (!body.grade || !body.tracks.length)) {
      msg.className = 'note bad';
      msg.textContent = !body.grade ? 'צריך לבחור כיתה.' : 'צריך לסמן מגמה אחת לפחות.';
      return;
    }
    body.password = $('#password').value;
    body.consent = $('#consent').checked;
    if (!body.consent) {
      msg.className = 'note bad';
      msg.textContent = 'צריך לסמן את האישור על שמירת הפרטים.';
      return;
    }
    if (body.password.length < 8) {
      msg.className = 'note bad';
      msg.textContent = 'הסיסמה צריכה להיות באורך 8 תווים לפחות.';
      return;
    }
    if (body.password !== $('#password2').value) {
      msg.className = 'note bad';
      msg.textContent = 'שתי הסיסמאות לא זהות.';
      return;
    }
    msg.className = 'note';
    msg.textContent = 'שולח…';
    const btn = e.submitter;
    if (btn) btn.disabled = true;
    const { data, error } = await sb.functions.invoke('register', { body });
    if (btn) btn.disabled = false;
    if (error) {
      let info = {};
      try {
        info = await error.context.json();
      } catch (x) {}
      msg.className = 'note bad';
      if (info.error === 'invalid') msg.textContent = 'חסר או לא תקין: ' + info.fields.map((f) => FIELD_ERR[f] || f).join(', ') + '.';
      else if (info.error === 'exists') msg.textContent = 'כבר קיימת בקשה או חשבון עם המייל הזה.';
      else if (info.error === 'name_taken') msg.textContent = 'כבר רשום משתמש בשם הזה. הוסיפו פרט שיבדיל ביניכם, למשל אות של שם נוסף.';
      else if (info.error === 'busy') msg.textContent = 'יש עומס כרגע. נסו שוב בעוד דקה.';
      else msg.textContent = 'השליחה נכשלה. נסו שוב.';
      return;
    }
    if (data?.ok) {
      setView(`<div class="card narrow"><h1>הבקשה נשלחה ✓</h1>
        <p>תודה, ${esc(body.full_name)}. הבקשה שלך הגיעה למארגן התחרות.</p>
        <p>כשהיא תאושר, יישלח מייל לכתובת <b dir="ltr">${esc(body.email)}</b>.</p>
        <p>שם המשתמש שלך לכניסה: <b>${esc(body.full_name)}</b>, עם הסיסמה שבחרת.</p>
        <a class="btn" href="#/login">לדף הכניסה</a></div>`);
      toast('הבקשה נשלחה');
    }
  };
}
