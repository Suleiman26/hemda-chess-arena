// Entry point: who is logged in, and which screen to show for the address.
import { sb, state, setView, esc, $, loadProfile, leaveScreen } from './core.js';
import { loginScreen, registerScreen } from './auth.js';
import { homeScreen, eventScreen, gameScreen } from './player.js';
import { adminScreen } from './admin.js';

const go = (hash) => {
  if (location.hash === hash) route();
  else location.hash = hash;
};

function nav() {
  const el = $('#nav');
  if (!state.profile) {
    el.innerHTML = '';
    return;
  }
  el.innerHTML = `<span class="who">${esc(state.profile.full_name)}</span>
    <a class="btn small" href="#/">אירועים</a>
    ${state.profile.is_admin ? '<a class="btn small" href="#/admin">ניהול</a>' : ''}
    <button class="btn small" id="logout">יציאה</button>`;
  $('#logout').onclick = async () => {
    await sb.auth.signOut();
    state.user = state.profile = null;
    go('#/login');
  };
}

let routing = 0;
async function route() {
  const my = ++routing;
  leaveScreen();
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (!state.profile) {
    nav();
    return parts[0] === 'register' ? registerScreen() : loginScreen(go);
  }
  if (state.profile.status !== 'approved') {
    await sb.auth.signOut();
    state.profile = null;
    nav();
    return setView('<div class="card narrow"><h1>החשבון עוד לא אושר</h1><p>כשהמארגן יאשר את הבקשה, יישלח אליך מייל.</p><a class="btn" href="#/login">לדף הכניסה</a></div>');
  }
  nav();
  setView('<div class="loading">טוען…</div>');
  try {
    const [a, b, c] = parts;
    if (a === 'event' && b) await eventScreen(b);
    else if (a === 'game' && b) await gameScreen(b);
    else if (a === 'admin' && state.profile.is_admin) await adminScreen(b || 'requests', c);
    else if (a === 'login' || a === 'register') go('#/');
    else await homeScreen();
  } catch (e) {
    console.error(e);
    if (my === routing) setView('<div class="card">משהו השתבש. נסו לרענן את הדף.</div>');
  }
}

window.addEventListener('hashchange', route);
sb.auth.onAuthStateChange((ev) => {
  if (ev === 'SIGNED_OUT') {
    state.user = state.profile = null;
  }
});
(async () => {
  await loadProfile();
  route();
})();
