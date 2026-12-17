(function () {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clone = (o) => JSON.parse(JSON.stringify(o));

  let user = null;
  let saved = null;
  let draft = null;
  let reconnectMounted = false;

  // ---------- helpers ----------
  function toast(msg, type = 'ok') {
    const el = document.createElement('div');
    el.className = 'toast ' + type;
    el.textContent = msg;
    $('#toasts').appendChild(el);
    setTimeout(() => el.remove(), 3800);
  }

  function confirmBox(title, text, yesLabel) {
    return new Promise((resolve) => {
      $('#m-title').textContent = title;
      $('#m-text').textContent = text;
      $('#m-yes').textContent = yesLabel || 'Confirm';
      $('#modal').classList.add('show');
      const done = (v) => { $('#modal').classList.remove('show'); $('#m-yes').onclick = $('#m-no').onclick = null; resolve(v); };
      $('#m-yes').onclick = () => done(true);
      $('#m-no').onclick = () => done(false);
    });
  }

  function busy(btn, on, label) {
    if (on) { btn.dataset.label = btn.textContent; btn.innerHTML = '<span class="spin"></span>' + esc(label || 'Working…'); btn.disabled = true; }
    else { btn.textContent = btn.dataset.label || btn.textContent; btn.disabled = false; }
  }

  function showAlert(el, msg, type = 'err') {
    el.className = 'alert ' + type + (msg ? ' show' : '');
    el.textContent = msg || '';
  }

  const ago = (d) => {
    if (!d) return '';
    const s = Math.max(1, Math.round((Date.now() - new Date(d)) / 1000));
    const units = [[86400, 'd'], [3600, 'h'], [60, 'm']];
    for (const [n, u] of units) if (s >= n) return Math.floor(s / n) + u;
    return s + 's';
  };

  $$('[data-eye]').forEach((b) => {
    b.innerHTML = window.VMDConnect.ICON.eye;
    b.addEventListener('click', () => { const i = document.getElementById(b.dataset.eye); i.type = i.type === 'password' ? 'text' : 'password'; });
  });

  // ---------- views ----------
  function showAuth(msg) {
    $('#dash').classList.add('hidden');
    $('#auth').classList.remove('hidden');
    $('#signout').classList.add('hidden');
    $('#nav-connect').classList.remove('hidden');
    $('#savebar').classList.remove('show');
    if (msg) showAlert($('#login-alert'), msg, 'info');
  }

  function showDash() {
    $('#auth').classList.add('hidden');
    $('#dash').classList.remove('hidden');
    $('#signout').classList.remove('hidden');
    $('#nav-connect').classList.add('hidden');
  }

  function renderHeader(data) {
    const u = data.user;
    $('#u-number').textContent = '+' + u.number;
    $('#avatar').textContent = (u.name || 'V').trim().charAt(0).toUpperCase() || 'V';
    const badge = $('#u-status');
    const linked = u.status === 'connected' || u.status === 'restart_requested';
    if (linked && data.online) { badge.className = 'badge on'; badge.textContent = 'Online'; }
    else if (u.status === 'logged_out') { badge.className = 'badge out'; badge.textContent = 'Logged out'; }
    else { badge.className = 'badge off'; badge.textContent = linked ? 'Server offline' : 'Offline'; }
    $('#u-server').textContent = u.server ? 'Server ' + u.server : '';
    $('#u-since').textContent = linked && u.connectedAt ? 'Up ' + ago(u.connectedAt) : '';
    $('#btn-restart').disabled = !(linked && data.online);
    $('#btn-logout').disabled = !linked;

    const needLink = !(linked && data.online);
    $('#reconnect').classList.toggle('hidden', !needLink);
    $('#reconnect-msg').textContent = u.status === 'logged_out'
      ? 'Your bot was logged out of WhatsApp. Link it again below, all your settings are kept.'
      : linked ? 'The server running your bot is offline. Linking again moves it to a healthy server.'
        : 'Your bot is not linked right now. Link it again, your settings are kept.';
    if (needLink && !reconnectMounted) {
      reconnectMounted = true;
      window.VMDConnect.mount($('#reconnect-root'), {
        requirePassword: false,
        prefillNumber: u.number,
        lockNumber: u.number,
        onConnected: () => setTimeout(() => load(true), 2500),
      });
    }
  }

  // ---------- settings form ----------
  function fillForm(s) {
    $$('[data-k]').forEach((el) => {
      const v = s[el.dataset.k];
      if (el.type === 'checkbox') el.checked = !!v;
      else if (el.dataset.type === 'emojis') el.value = (v || []).join(' ');
      else el.value = v ?? '';
    });
    $$('[data-seg]').forEach((seg) => seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === s[seg.dataset.seg])));
    renderSudo();
  }

  function renderSudo() {
    $('#sudo-tags').innerHTML = (draft.sudo || []).length
      ? draft.sudo.map((n) => `<span class="tag">+${esc(n)}<button type="button" data-rm="${esc(n)}" aria-label="Remove">✕</button></span>`).join('')
      : '<span class="note" style="margin:0">No sudo users yet.</span>';
    $$('[data-rm]').forEach((b) => b.addEventListener('click', () => { draft.sudo = draft.sudo.filter((x) => x !== b.dataset.rm); renderSudo(); dirtyCheck(); }));
  }

  function diff() {
    const out = {};
    for (const k of Object.keys(draft)) if (JSON.stringify(draft[k]) !== JSON.stringify(saved[k])) out[k] = draft[k];
    return out;
  }
  function dirtyCheck() { $('#savebar').classList.toggle('show', Object.keys(diff()).length > 0); }

  $$('[data-k]').forEach((el) => {
    const evt = el.type === 'checkbox' ? 'change' : 'input';
    el.addEventListener(evt, () => {
      if (!draft) return;
      const k = el.dataset.k;
      if (el.type === 'checkbox') draft[k] = el.checked;
      else if (el.dataset.type === 'emojis') draft[k] = el.value.split(/[\s,]+/).filter(Boolean);
      else draft[k] = el.value;
      dirtyCheck();
    });
  });
  $$('[data-seg]').forEach((seg) => seg.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !draft) return;
    draft[seg.dataset.seg] = b.dataset.v;
    seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    dirtyCheck();
  }));

  $('#sudo-add').addEventListener('click', () => {
    const n = $('#sudo-input').value.replace(/\D/g, '');
    if (n.length < 8 || n.length > 15) return toast('Enter a full number with country code', 'err');
    draft.sudo = draft.sudo || [];
    if (draft.sudo.includes(n)) return toast('Already added', 'err');
    if (draft.sudo.length >= 10) return toast('Maximum 10 sudo users', 'err');
    draft.sudo.push(n);
    $('#sudo-input').value = '';
    renderSudo();
    dirtyCheck();
  });

  $('#discard').addEventListener('click', () => { draft = clone(saved); fillForm(draft); dirtyCheck(); });

  $('#save').addEventListener('click', async () => {
    const changes = diff();
    if ('prefix' in changes && (/\s/.test(changes.prefix) || changes.prefix.length > 3)) return toast('Prefix must be 0-3 characters without spaces', 'err');
    for (const k of ['statusEmojis', 'reactEmojis']) if (k in changes && !changes[k].length) return toast('Add at least one emoji', 'err');
    const btn = $('#save');
    busy(btn, true, 'Saving…');
    try {
      const r = await window.VMD.saveSettings(changes, user && user.server);
      saved = clone(r.settings);
      draft = clone(r.settings);
      fillForm(draft);
      dirtyCheck();
      toast('Settings saved. Your bot updates within seconds.');
    } catch (e) {
      if (e.status === 401) return expire();
      toast(e.message, 'err');
    } finally {
      busy(btn, false);
    }
  });

  // ---------- account ----------
  $('#pw-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const a = $('#pw-alert');
    const cur = $('#pw-cur').value, n1 = $('#pw-new').value, n2 = $('#pw-new2').value;
    if (n1.length < 6) return showAlert(a, 'New password must be at least 6 characters.');
    if (n1 !== n2) return showAlert(a, 'New passwords do not match.');
    const btn = e.currentTarget.querySelector('button[type=submit]');
    busy(btn, true, 'Updating…');
    try {
      const r = await window.VMD.changePassword(cur, n1);
      window.VMD.setToken(r.token);
      e.currentTarget.reset();
      showAlert(a, 'Password updated.', 'ok');
    } catch (err) {
      if (err.status === 401) return expire();
      showAlert(a, err.message);
    } finally {
      busy(btn, false);
    }
  });

  $('#btn-restart').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    busy(btn, true, 'Restarting…');
    try { await window.VMD.botAction('restart', user.server); toast('Restart requested. Your bot reconnects in a few seconds.'); }
    catch (err) { if (err.status === 401) return expire(); toast(err.message, 'err'); }
    finally { busy(btn, false); }
  });

  $('#btn-logout').addEventListener('click', async (e) => {
    const ok = await confirmBox('Log out bot?', 'This unlinks the bot from your WhatsApp. Your settings and account stay, and you can link again any time.', 'Log out');
    if (!ok) return;
    const btn = e.currentTarget;
    busy(btn, true, 'Logging out…');
    try {
      await window.VMD.botAction('logout', user.server);
      toast('Bot logged out.');
      setTimeout(() => load(true), 2500);
    } catch (err) { if (err.status === 401) return expire(); toast(err.message, 'err'); }
    finally { busy(btn, false); }
  });

  $('#btn-refresh').addEventListener('click', () => load(true));
  $('#signout').addEventListener('click', () => { window.VMD.setToken(null); user = null; showAuth('Signed out.'); });

  function expire() {
    window.VMD.setToken(null);
    showAuth('Your session expired. Please log in again.');
  }

  // ---------- login ----------
  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const a = $('#login-alert');
    const number = $('#l-num').value.replace(/\D/g, '');
    const pw = $('#l-pw').value;
    if (number.length < 8) return showAlert(a, 'Enter your number with country code.');
    if (!pw) return showAlert(a, 'Enter your password.');
    const btn = e.currentTarget.querySelector('button[type=submit]');
    busy(btn, true, 'Logging in…');
    try {
      const r = await window.VMD.login(number, pw);
      window.VMD.setToken(r.token);
      showAlert(a, '');
      $('#l-pw').value = '';
      await load(true);
    } catch (err) {
      showAlert(a, err.message);
    } finally {
      busy(btn, false);
    }
  });

  $('#to-forgot').addEventListener('click', () => {
    $('#login-form').classList.add('hidden');
    $('#forgot-form').classList.remove('hidden');
    $('#auth-title').textContent = 'Reset password';
    $('#auth-sub').textContent = 'If your bot is online, we send a temporary password to your WhatsApp inbox.';
    $('#f-num').value = $('#l-num').value;
    showAlert($('#login-alert'), '');
  });
  $('#to-login').addEventListener('click', () => {
    $('#forgot-form').classList.add('hidden');
    $('#login-form').classList.remove('hidden');
    $('#auth-title').textContent = 'Welcome back';
    $('#auth-sub').textContent = 'Log in with your WhatsApp number and dashboard password.';
  });
  $('#forgot-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const a = $('#login-alert');
    const number = $('#f-num').value.replace(/\D/g, '');
    if (number.length < 8) return showAlert(a, 'Enter your number with country code.');
    const btn = e.currentTarget.querySelector('button[type=submit]');
    busy(btn, true, 'Sending…');
    try {
      const r = await window.VMD.forgot(number);
      showAlert(a, r.message + ' It can take up to 30 seconds to arrive.', 'ok');
    } catch (err) {
      showAlert(a, err.message);
    } finally {
      busy(btn, false);
    }
  });

  // ---------- data ----------
  async function load(resetForm) {
    try {
      const data = await window.VMD.me(user && user.server);
      user = data.user;
      showDash();
      renderHeader(data);
      if (resetForm || !saved || !Object.keys(diff()).length) {
        saved = clone(data.user.settings);
        draft = clone(data.user.settings);
        fillForm(draft);
        dirtyCheck();
      }
    } catch (e) {
      if (e.status === 401) return expire();
      if (!user) showAuth(e.message);
      else toast(e.message, 'err');
    }
  }

  // Sidebar highlight
  const io = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      if (en.isIntersecting) $$('#side a').forEach((a) => a.classList.toggle('active', a.getAttribute('href') === '#' + en.target.id));
    });
  }, { rootMargin: '-40% 0px -55% 0px' });
  $$('#settings-root .card').forEach((c) => io.observe(c));

  if (window.VMD.getToken()) load(true); else showAuth();
  setInterval(() => { if (user && !document.hidden) load(false); }, 30000);
})();
