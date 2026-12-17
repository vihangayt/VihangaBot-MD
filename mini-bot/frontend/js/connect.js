/* Reusable "connect your bot" widget (pair code + QR). */
(function () {
  const ICON = {
    phone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 18h2"/></svg>',
    qr: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3"/></svg>',
    eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
    copy: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  };
  const LINK_TTL = 180;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function pwFields(id, required) {
    if (!required) return '';
    return `
      <div class="field">
        <label for="${id}-pw">Dashboard password <span class="hint">min 6 characters</span></label>
        <div class="input-group">
          <input class="input" id="${id}-pw" type="password" autocomplete="new-password" placeholder="Create a password" style="padding-left:16px">
          <button type="button" class="eye" data-eye="${id}-pw" aria-label="Show password">${ICON.eye}</button>
        </div>
      </div>
      <div class="field">
        <label for="${id}-pw2">Confirm password</label>
        <input class="input" id="${id}-pw2" type="password" autocomplete="new-password" placeholder="Repeat the password">
      </div>`;
  }

  function mount(root, opts = {}) {
    const id = 'c' + Math.random().toString(36).slice(2, 7);
    const requirePassword = opts.requirePassword !== false;
    root.innerHTML = `
      <div class="tabs" role="tablist">
        <button class="tab active" data-tab="pair" role="tab">${ICON.phone} Pair code</button>
        <button class="tab" data-tab="qr" role="tab">${ICON.qr} Scan QR</button>
      </div>
      <div class="alert err" data-alert></div>

      <form class="stage show" data-stage="pair-form" novalidate>
        <div class="field">
          <label for="${id}-num">WhatsApp number <span class="hint">with country code</span></label>
          <div class="input-group">
            <span class="prefix">+</span>
            <input class="input" id="${id}-num" inputmode="numeric" autocomplete="tel" placeholder="94771234567" maxlength="20">
          </div>
        </div>
        ${pwFields(id + 'p', requirePassword)}
        <button class="btn block" type="submit">Get pairing code</button>
        ${requirePassword ? '<p class="note">Your password is sent to your WhatsApp inbox once the bot connects.</p>' : ''}
      </form>

      <div class="stage" data-stage="pair-code">
        <div class="code-box">
          <div class="code-label">Your pairing code</div>
          <div class="code" data-code></div>
          <button class="btn ghost sm" type="button" data-copy>${ICON.copy} Copy code</button>
        </div>
        <div class="howto" style="margin-top:18px">
          <ol>
            <li>Open <b>WhatsApp</b> on your phone</li>
            <li>Go to <b>Settings → Linked devices → Link a device</b></li>
            <li>Tap <b>Link with phone number instead</b></li>
            <li>Enter the code above</li>
          </ol>
        </div>
        <div class="waiting"><span class="spin"></span> Waiting for you to link · <span class="timer" data-timer>3:00</span></div>
        <p class="note"><button class="link-btn" type="button" data-restart>Start over</button></p>
      </div>

      <form class="stage" data-stage="qr-form" novalidate>
        ${pwFields(id + 'q', requirePassword)}
        <div class="howto" style="margin-bottom:16px">
          <ol>
            <li>Open <b>WhatsApp → Settings → Linked devices</b></li>
            <li>Tap <b>Link a device</b> and scan the QR</li>
          </ol>
        </div>
        <button class="btn block" type="submit">Generate QR code</button>
        ${requirePassword ? '<p class="note">Your password is sent to your WhatsApp inbox once the bot connects.</p>' : ''}
      </form>

      <div class="stage" data-stage="qr-show">
        <div class="qr-wrap">
          <div class="qr-frame">
            <span class="corner c1"></span><span class="corner c2"></span><span class="corner c3"></span><span class="corner c4"></span>
            <div class="qr-canvas blur" data-qr><div class="qr-overlay" data-qr-overlay><span class="spin"></span><span>Preparing a secure QR…</span></div></div>
            <div class="qr-scan"></div>
          </div>
        </div>
        <div class="waiting"><span class="spin"></span> Scan with WhatsApp · <span class="timer" data-timer>3:00</span></div>
        <p class="note"><button class="link-btn" type="button" data-restart>Start over</button></p>
      </div>

      <div class="stage" data-stage="done">
        <div class="success">
          <div class="check">${ICON.check}</div>
          <h3>Bot connected!</h3>
          <p data-done-text></p>
          <a class="btn" href="dashboard" data-done-link>Open dashboard</a>
        </div>
      </div>`;

    const $ = (sel) => root.querySelector(sel);
    const $$ = (sel) => [...root.querySelectorAll(sel)];
    const alertBox = $('[data-alert]');
    let tab = 'pair';
    let job = null; // { base, id, timer, poll, qr }

    const showErr = (msg) => { alertBox.textContent = msg; alertBox.classList.toggle('show', !!msg); };
    const stage = (name) => $$('.stage').forEach((s) => s.classList.toggle('show', s.dataset.stage === name));

    $$('[data-eye]').forEach((b) => b.addEventListener('click', () => {
      const inp = root.querySelector('#' + b.dataset.eye);
      inp.type = inp.type === 'password' ? 'text' : 'password';
    }));

    $$('.tab').forEach((t) => t.addEventListener('click', () => {
      if (job) return;
      tab = t.dataset.tab;
      $$('.tab').forEach((x) => x.classList.toggle('active', x === t));
      showErr('');
      stage(tab === 'pair' ? 'pair-form' : 'qr-form');
    }));

    function readPassword(prefix) {
      if (!requirePassword) return { password: undefined };
      const a = root.querySelector('#' + id + prefix + '-pw').value;
      const b = root.querySelector('#' + id + prefix + '-pw2').value;
      if (a.length < 6) return { error: 'Password must be at least 6 characters.' };
      if (a.length > 64) return { error: 'Password is too long.' };
      if (a !== b) return { error: 'Passwords do not match.' };
      return { password: a };
    }

    function setBusy(form, busy, label) {
      const btn = form.querySelector('button[type=submit]');
      if (busy) { btn.dataset.label = btn.textContent; btn.innerHTML = '<span class="spin"></span>' + esc(label); }
      else if (btn.dataset.label) btn.textContent = btn.dataset.label;
      btn.disabled = busy;
    }

    function startTimer() {
      const end = Date.now() + LINK_TTL * 1000;
      const tick = () => {
        const left = Math.max(0, Math.round((end - Date.now()) / 1000));
        $$('[data-timer]').forEach((el) => (el.textContent = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0')));
        if (!left) fail('Linking timed out. Please try again.');
      };
      tick();
      return setInterval(tick, 1000);
    }

    function stop() {
      if (!job) return;
      clearInterval(job.timer);
      clearTimeout(job.poll);
      job = null;
    }

    function reset(cancel = true) {
      if (job && cancel) window.VMD.cancelLink(job.base, job.id);
      stop();
      stage(tab === 'pair' ? 'pair-form' : 'qr-form');
    }

    function fail(msg) {
      reset(true);
      showErr(msg);
    }

    function renderQr(data) {
      const box = $('[data-qr]');
      const size = 520;
      if (!job.qr && window.QRCodeStyling) {
        job.qr = new window.QRCodeStyling({
          width: size, height: size, type: 'canvas', data, margin: 6,
          qrOptions: { errorCorrectionLevel: 'M' },
          image: 'assets/logo.png',
          imageOptions: { hideBackgroundDots: true, imageSize: 0.4, margin: 3, crossOrigin: 'anonymous' },
          dotsOptions: { type: 'square', color: '#0b1220' },
          cornersSquareOptions: { type: 'extra-rounded', color: '#1fa2ff' },
          cornersDotOptions: { type: 'dot', color: '#0b1220' },
          backgroundOptions: { color: '#ffffff' },
        });
        [...box.children].forEach((c) => { if (!c.matches('[data-qr-overlay]')) c.remove(); });
        job.qr.append(box);
      } else if (job.qr) {
        job.qr.update({ data });
      } else {
        // Fallback when the QR library failed to load.
        let img = box.querySelector('img');
        if (!img) { img = document.createElement('img'); img.alt = 'WhatsApp QR'; box.prepend(img); }
        img.src = 'https://api.qrserver.com/v1/create-qr-code/?size=480x480&ecc=H&data=' + encodeURIComponent(data);
      }
      box.classList.remove('blur');
      $('[data-qr-overlay]').classList.add('hidden');
    }

    function connected(number) {
      stop();
      stage('done');
      $('[data-done-text]').innerHTML = requirePassword
        ? `+${esc(number || '')} is live. We sent your password to your <b>WhatsApp inbox</b>, use it to log in to the dashboard.`
        : `+${esc(number || '')} is live again. Your settings were kept.`;
      opts.onConnected && opts.onConnected(number);
    }

    async function poll() {
      if (!job) return;
      const current = job;
      try {
        const st = await window.VMD.linkStatus(current.base, current.id);
        if (job !== current) return;
        if (st.status === 'connected') return connected(st.number);
        if (st.status === 'failed' || st.status === 'expired') return fail(st.error || 'Linking failed. Please try again.');
        if (st.status === 'qr' && st.qr && st.qr !== current.lastQr) { current.lastQr = st.qr; renderQr(st.qr); }
      } catch (e) {
        if (e.status === 404) return fail('This link request expired. Please try again.');
      }
      if (job === current) current.poll = setTimeout(poll, 2000);
    }

    function showCode(code) {
      const clean = String(code).replace(/[^A-Z0-9]/gi, '').toUpperCase();
      $('[data-code]').innerHTML = clean.split('').map((ch, i) =>
        (i === 4 ? '<span class="sep">–</span>' : '') + `<span class="ch" style="animation-delay:${i * 45}ms">${esc(ch)}</span>`).join('');
      $('[data-copy]').onclick = async () => {
        try { await navigator.clipboard.writeText(clean); $('[data-copy]').innerHTML = ICON.check + ' Copied'; }
        catch { $('[data-copy]').textContent = clean; }
        setTimeout(() => ($('[data-copy]').innerHTML = ICON.copy + ' Copy code'), 2000);
      };
    }

    $('[data-stage="pair-form"]').addEventListener('submit', async (e) => {
      e.preventDefault();
      showErr('');
      const form = e.currentTarget;
      const number = root.querySelector('#' + id + '-num').value.replace(/\D/g, '').replace(/^00/, '');
      if (number.length < 8 || number.length > 15) return showErr('Enter your full number with country code, e.g. 94771234567');
      if (opts.lockNumber && number !== opts.lockNumber) return showErr('Use the number of this account: +' + opts.lockNumber);
      const pw = readPassword('p');
      if (pw.error) return showErr(pw.error);
      setBusy(form, true, 'Requesting code…');
      try {
        const r = await window.VMD.startLink('pair', { number, password: pw.password });
        job = { base: r.base, id: r.id };
        showCode(r.code);
        stage('pair-code');
        job.timer = startTimer();
        job.poll = setTimeout(poll, 2500);
      } catch (err) {
        showErr(err.message);
      } finally {
        setBusy(form, false);
      }
    });

    $('[data-stage="qr-form"]').addEventListener('submit', async (e) => {
      e.preventDefault();
      showErr('');
      const form = e.currentTarget;
      const pw = readPassword('q');
      if (pw.error) return showErr(pw.error);
      setBusy(form, true, 'Starting…');
      try {
        const r = await window.VMD.startLink('qr', { password: pw.password });
        job = { base: r.base, id: r.id };
        const box = $('[data-qr]');
        box.classList.add('blur');
        $('[data-qr-overlay]').classList.remove('hidden');
        stage('qr-show');
        job.timer = startTimer();
        job.poll = setTimeout(poll, 1200);
      } catch (err) {
        showErr(err.message);
      } finally {
        setBusy(form, false);
      }
    });

    $$('[data-restart]').forEach((b) => b.addEventListener('click', () => reset(true)));
    window.addEventListener('beforeunload', () => { if (job) window.VMD.cancelLink(job.base, job.id); });

    if (opts.prefillNumber) root.querySelector('#' + id + '-num').value = opts.prefillNumber;
    return { reset };
  }

  window.VMDConnect = { mount, ICON };
})();
