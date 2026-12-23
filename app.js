/*
  Alteral frontend - state, rendering and interaction.
  Engine data only ever reaches the DOM as text nodes, never innerHTML.
  Backdrop blur is never used: this WebView mis-renders it.
*/
(function () {
  'use strict';

  const E = window.AlteralEngine;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  const state = {
    apps: [],
    sessions: [],
    controls: { state: 'none', method: null, endpoint: '' },
    device: { totalRamGB: 3.62, freeRamGB: 0.91, cores: 8 },
    activeSpace: {},
    screen: 'home'
  };

  // ---------- tiny DOM helpers ----------
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const key of Object.keys(attrs)) {
        const value = attrs[key];
        if (value === null || value === undefined || value === false) continue;
        if (key.slice(0, 2) === 'on') el.addEventListener(key.slice(2), value);
        else el.setAttribute(key, value === true ? '' : value);
      }
    }
    for (const kid of kids.flat()) {
      if (kid === null || kid === undefined || kid === false) continue;
      el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }

  const ICONS = {
    search: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/></svg>',
    chev: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>',
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="6" height="6" rx="1.3"/><rect x="14" y="4" width="6" height="6" rx="1.3"/><rect x="4" y="14" width="6" height="6" rx="1.3"/><rect x="14" y="14" width="6" height="6" rx="1.3"/></svg>',
    monitor: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>',
    gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.2"/><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2Z"/></svg>'
  };

  function ico(name) {
    const span = document.createElement('span');
    span.innerHTML = ICONS[name];
    return span.firstElementChild;
  }

  function appIcon(app, cls) {
    if (app.icon) return h('img', { class: 'app-icon' + (cls ? ' ' + cls : ''), src: app.icon, alt: '' });
    const el = h('div', { class: 'app-icon' + (cls ? ' ' + cls : '') });
    el.style.background = app.tint;
    el.textContent = app.label.slice(0, 1).toUpperCase();
    return el;
  }

  // ---------- toast ----------
  let toastTimer = null;
  function toast(message) {
    const el = $('#toast');
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
  }

  // ---------- sheet ----------
  const sheetWrap = $('#sheet-wrap');
  const sheet = $('#sheet');
  let lastFocus = null;

  function openSheet(content) {
    if (!sheetWrap.classList.contains('open')) lastFocus = document.activeElement;
    sheet.replaceChildren(content);
    sheetWrap.classList.add('open');
    sheetWrap.setAttribute('aria-hidden', 'false');
    const first = sheet.querySelector('button, input, [tabindex]');
    if (first) setTimeout(() => first.focus(), 60);
  }

  function closeSheet() {
    sheetWrap.classList.remove('open');
    sheetWrap.setAttribute('aria-hidden', 'true');
    if (lastFocus && lastFocus.focus) lastFocus.focus();
    lastFocus = null;
  }

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (sheetWrap.classList.contains('open')) { event.preventDefault(); closeSheet(); return; }
      if ($('#preview').classList.contains('open')) { event.preventDefault(); closePreview(); return; }
      return;
    }
    if (!sheetWrap.classList.contains('open')) {
      if (!preview.classList.contains('open')) return;
      if (event.key !== 'Tab') return;
      const focusable = $$('button, [tabindex]:not([tabindex="-1"])', preview)
        .filter((el) => !el.disabled);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = $$('button, input, [tabindex]:not([tabindex="-1"])', sheet)
      .filter((el) => !el.disabled);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  });

  $('#sheet-scrim').addEventListener('click', closeSheet);

  // ---------- data ----------
  function syncControls() {
    const C = E.ControlsGateway;
    state.controls = {
      state: C.state(), method: C.method(), endpoint: C.endpoint(),
      autoReconnect: C.autoReconnect(), attempts: C.attempts()
    };
  }

  async function refresh() {
    state.apps = await E.VirtualCore.getInstalledApps();
    state.sessions = E.ActiveDisplayService.sessions();
    state.device = E.device();
    syncControls();
    for (const app of state.apps) {
      if (!(app.packageName in state.activeSpace) && app.spaces.length) {
        state.activeSpace[app.packageName] = app.spaces[0].userId;
      }
    }
    render();
  }

  async function run(action) {
    try {
      await action();
      await refresh();
      return true;
    } catch (err) {
      toast(err.message || 'Something went wrong');
      return false;
    }
  }

  // ---------- render: header + live strip ----------
  function renderReadiness() {
    const btn = $('#controls-btn');
    btn.dataset.state = state.controls.state;
    btn.setAttribute('aria-label', 'Controls: ' + state.controls.state);
  }

  function renderLiveStrip() {
    const strip = $('#live-strip');
    const count = state.sessions.length;
    strip.classList.toggle('quiet', count === 0);
    $('#live-count').textContent = count ? count + ' live' : 'No live sessions';
    $('#live-ram').textContent = state.device.freeRamGB.toFixed(2) + ' GB free';
    strip.setAttribute('aria-label', count + ' live sessions, ' + state.device.freeRamGB.toFixed(2) + ' of ' + state.device.totalRamGB.toFixed(2) + ' GB RAM free');
  }

  // ---------- render: deck ----------
  function clonedApps() { return state.apps.filter((app) => app.spaces.length > 0); }

  function appCard(app) {
    const activeSpace = state.activeSpace[app.packageName] ?? app.spaces[0].userId;
    const card = h('article', { class: 'card', 'data-pkg': app.packageName, 'aria-label': app.label });

    const head = h('div', { class: 'card-head' },
      appIcon(app),
      h('div', { class: 'card-title' },
        h('h2', null, app.label),
        h('div', { class: 'sub' }, app.spaces.length + (app.spaces.length === 1 ? ' space' : ' spaces'))
      ),
      h('button', { class: 'card-more', 'data-act': 'more', 'aria-label': 'More actions for ' + app.label }, '⋯')
    );

    const spaces = h('div', { class: 'spaces', role: 'group', 'aria-label': 'Spaces' });
    for (const space of app.spaces) {
      spaces.append(h('button', {
        class: 'chip' + (space.userId === activeSpace ? ' active' : ''),
        'data-act': 'space',
        'data-user': space.userId,
        'aria-pressed': space.userId === activeSpace ? 'true' : 'false'
      }, space.name));
    }

    const stateLine = h('div', { class: 'state-line' + (app.running ? ' running' : '') },
      h('span', { class: 's-dot' }),
      app.running ? 'Running · display ' + app.displayId + ' · ' + app.ramMB + ' MB' : 'Idle'
    );

    const canLive = state.controls.state === 'connected';
    const actions = h('div', { class: 'actions' },
      h('button', { class: 'btn ghost', 'data-act': 'open' }, 'Open'),
      h('button', {
        class: 'btn primary',
        'data-act': 'live',
        disabled: canLive ? null : true,
        'aria-label': canLive ? 'Start live session for ' + app.label : 'Live needs controls connected'
      }, app.running ? 'Live' : 'Go live')
    );

    card.append(head, spaces, stateLine, actions);
    return card;
  }

  function addCard() {
    return h('button', { class: 'card add', 'data-act': 'add', 'aria-label': 'Add an app' },
      h('span', { class: 'plus' }, '+'),
      'Clone or install an app'
    );
  }

  function renderDeck() {
    const deck = $('#deck');
    deck.replaceChildren(...clonedApps().map(appCard), addCard());
    const dots = $('#dots');
    dots.replaceChildren(...clonedApps().map(() => h('i')));
    updateDeck();
  }

  let deckTick = false;
  function updateDeck() {
    const deck = $('#deck');
    const cards = $$('.card:not(.add)', deck);
    if (!cards.length) return;
    const pad = parseFloat(getComputedStyle(deck).paddingLeft) || 0;
    let nearest = 0;
    let best = Infinity;
    cards.forEach((card, index) => {
      const distance = Math.abs(card.offsetLeft - pad - deck.scrollLeft);
      if (distance < best) { best = distance; nearest = index; }
    });
    cards.forEach((card, index) => card.classList.toggle('is-near', index !== nearest));
    $$('#dots i').forEach((dot, index) => dot.classList.toggle('on', index === nearest));
  }

  $('#deck').addEventListener('scroll', () => {
    if (deckTick) return;
    deckTick = true;
    requestAnimationFrame(() => { updateDeck(); deckTick = false; });
  }, { passive: true });

  // ---------- render: sessions ----------
  function renderSessions() {
    const host = $('#sessions-list');
    const recovery = E.RecoveryService.settings();
    const recoveryPanel = h('div', { class: 'panel' },
      h('button', { class: 'panel-row', 'data-act': 'recovery' },
        h('span', { class: 'label' }, 'Recovery'),
        h('span', { class: 'meta' }, recovery.enabled ? 'on · stall ' + recovery.stallSeconds + ' s' : 'off'),
        h('span', { class: 'chev' }, ico('chev'))
      )
    );
    const stats = h('div', { class: 'stats' },
      h('div', { class: 'stat' }, h('b', null, String(state.sessions.length)), h('span', null, 'live')),
      h('div', { class: 'stat' }, h('b', null, E.ramUsedMB() + ' MB'), h('span', null, 'app RAM')),
      h('div', { class: 'stat' }, h('b', null, state.controls.method ? controlsLabel(state.controls.method) : 'Off'), h('span', null, 'controls'))
    );
    if (!state.sessions.length) {
      host.replaceChildren(stats, h('div', { class: 'empty' }, 'Nothing is running. Go live on an app to start a session.'), recoveryPanel);
      return;
    }
    const panel = h('div', { class: 'panel' });
    for (const session of state.sessions) {
      const app = state.apps.find((a) => a.packageName === session.key);
      panel.append(h('div', { class: 'session-row' },
        h('div', { class: 'session-head' },
          app ? appIcon(app) : h('div', { class: 'app-icon' }, session.label.slice(0, 1).toUpperCase()),
          h('div', { class: 'session-title' },
            h('span', { class: 'label' }, session.label),
            h('span', { class: 'meta' }, 'display ' + session.displayId + ' · ' + session.ramMB + ' MB')
          ),
          h('span', { class: 'session-state ' + session.state }, session.state)
        ),
        h('div', { class: 'session-actions' },
          h('button', { class: 'chip', 'data-preview': session.key, 'aria-label': 'Preview ' + session.label }, 'Preview'),
          h('button', { class: 'chip danger', 'data-kill': session.key, 'aria-label': 'Stop ' + session.label }, 'Stop')
        )
      ));
    }
    host.replaceChildren(stats, panel, recoveryPanel);
  }

  // ---------- render: settings ----------
  function settingsRow(label, meta, act) {
    return h('button', { class: 'panel-row', 'data-act': act },
      h('span', { class: 'label' }, label),
      meta ? h('span', { class: 'meta' }, meta) : null,
      h('span', { class: 'chev' }, ico('chev'))
    );
  }

  function renderSettings() {
    const host = $('#settings-content');
    const plan = E.LicenseGateway.plan();
    const recovery = E.RecoveryService.settings();
    const discord = E.DiscordAlerts.config();
    host.replaceChildren(
      h('div', { class: 'panel' },
        h('div', { class: 'panel-head' }, 'Account'),
        settingsRow('License', plan.name.toUpperCase(), 'license'),
        settingsRow('Controls', state.controls.method || state.controls.state, 'controls')
      ),
      h('div', { class: 'panel' },
        h('div', { class: 'panel-head' }, 'Sessions'),
        settingsRow('Recovery', recovery.enabled ? 'on' : 'off', 'recovery'),
        settingsRow('Logs', null, 'logs')
      ),
      h('div', { class: 'panel' },
        h('div', { class: 'panel-head' }, 'Data'),
        settingsRow('Cookie sessions', null, 'cookies'),
        settingsRow('Backup', null, 'backup'),
        settingsRow('Location', E.LocationService.settings().enabled ? 'on' : 'off', 'location')
      ),
      h('div', { class: 'panel' },
        h('div', { class: 'panel-head' }, 'Alerts'),
        settingsRow('Discord', discord.webhook ? 'set' : 'not set', 'discord')
      ),
      h('div', { class: 'panel' },
        h('div', { class: 'panel-head' }, 'System'),
        settingsRow('Updates', E.UpdateService.version(), 'updates'),
        settingsRow('Diagnostics', null, 'diag'),
        settingsRow('Plugins', null, 'plugins'),
        settingsRow('App manage', null, 'app-manage'),
        settingsRow('Task manage', null, 'task-manage'),
        settingsRow('About Altertal', E.UpdateService.version(), 'about')
      )
    );
  }

  // ---------- render ----------
  function render() {
    renderReadiness();
    renderLiveStrip();
    renderDeck();
    renderSessions();
    renderSettings();
  }

  // ---------- sheets ----------
  function controlsLabel(method) {
    return method === 'root' ? 'Root access' : method === 'pc' ? 'PC adb' : 'Wireless ADB';
  }

  function controlsSheet(error, selected) {
    const c = state.controls;
    const method = selected || c.method || 'wireless-adb';
    const wrap = h('div', null, h('div', { class: 'sheet-handle' }));

    wrap.append(
      h('h2', null, 'Controls'),
      h('div', { class: 'status-line', 'data-state': c.state },
        h('span', { class: 's-dot' }),
        c.state === 'connected' ? controlsLabel(c.method) + (c.endpoint ? ' · ' + c.endpoint : '')
          : c.state === 'retrying' ? 'Reconnecting · attempt ' + (c.attempts || 1)
          : c.state === 'pairing' ? 'Pairing needed'
          : c.state === 'failed' ? 'Connection failed'
          : 'Controls off'
      )
    );

    if (error) wrap.append(h('p', { class: 'sheet-sub', style: 'color:var(--danger)' }, error));

    if (c.state === 'connected' || c.state === 'retrying') {
      const retry = h('button', { class: 'btn' }, 'Retry now');
      retry.addEventListener('click', async () => {
        const pending = E.ControlsGateway.retry();
        syncControls();
        openSheet(controlsSheet());
        await pending;
        await refresh();
        if (sheetWrap.classList.contains('open')) openSheet(controlsSheet());
      });
      const forget = h('button', { class: 'btn' }, 'Forget');
      forget.addEventListener('click', () => {
        E.ControlsGateway.forget();
        syncControls();
        openSheet(controlsSheet());
      });
      wrap.append(
        h('p', { class: 'sheet-sub' }, 'Auto-reconnect is on. The connection retries by itself and the dot shows its state.'),
        h('div', { class: 'sheet-actions' }, retry, forget)
      );
      return wrap;
    }

    const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Connection method' },
      [['root', 'Root'], ['wireless-adb', 'Wireless ADB'], ['pc', 'PC']].map(([m, label]) => {
        const b = h('button', { class: 'seg-btn' + (m === method ? ' active' : ''), 'aria-pressed': m === method ? 'true' : 'false' }, label);
        b.addEventListener('click', () => openSheet(controlsSheet(null, m)));
        return b;
      })
    );

    const inline = h('div', { class: 'err' });

    if (method === 'root') {
      const btn = h('button', { class: 'btn primary' }, 'Connect with root');
      btn.addEventListener('click', async () => {
        inline.textContent = '';
        btn.disabled = true;
        try { await E.ControlsGateway.connectRoot(); await refresh(); closeSheet(); toast('Controls connected'); }
        catch (err) { inline.textContent = err.message; }
        finally { btn.disabled = false; }
      });
      wrap.append(
        seg,
        h('p', { class: 'sheet-sub' }, 'Runs su on this device and connects the helper as shell. Needs a rooted phone.'),
        h('div', { class: 'sheet-actions' }, btn),
        inline
      );
    } else if (method === 'pc') {
      const port = h('input', { id: 'pc-port', inputmode: 'numeric', placeholder: '5555', 'aria-label': 'PC adb port' });
      const btn = h('button', { class: 'btn primary' }, 'Connect to PC');
      btn.addEventListener('click', async () => {
        inline.textContent = '';
        btn.disabled = true;
        try { await E.ControlsGateway.connectPc(port.value || 5555); await refresh(); closeSheet(); toast('Controls connected'); }
        catch (err) { inline.textContent = err.message; }
        finally { btn.disabled = false; }
      });
      wrap.append(
        seg,
        h('p', { class: 'sheet-sub' }, 'Enable USB debugging, plug into a computer running adb, then connect to its port.'),
        h('div', { class: 'field' }, h('label', { for: 'pc-port' }, 'adb port'), port),
        h('div', { class: 'sheet-actions' }, btn),
        inline
      );
    } else {
      const port = h('input', { id: 'pair-port', inputmode: 'numeric', placeholder: 'Connection port', 'aria-label': 'Connection port' });
      const code = h('input', { id: 'pair-code', inputmode: 'numeric', maxlength: '6', placeholder: '6-digit pairing code', 'aria-label': 'Six digit pairing code' });
      const pair = h('button', { class: 'btn primary' }, 'Pair device');
      pair.addEventListener('click', async () => {
        inline.textContent = '';
        try {
          await E.ControlsGateway.submitCode(code.value);
          await refresh();
          closeSheet();
          toast('Controls connected');
        } catch (err) {
          syncControls();
          openSheet(controlsSheet(err.message));
        }
      });
      const connect = h('button', { class: 'btn' }, 'Connect with port');
      connect.addEventListener('click', async () => {
        inline.textContent = '';
        try {
          await E.ControlsGateway.connectPort(port.value);
          await refresh();
          closeSheet();
          toast('Controls connected');
        } catch (err) {
          inline.textContent = err.message;
        }
      });

      wrap.append(
        seg,
        h('p', { class: 'sheet-sub' }, 'Enable Wireless debugging in Android Settings, tap Start pairing, then enter the code here.'),
        h('div', { class: 'field' }, h('label', { for: 'pair-code' }, 'Pairing code'), code),
        h('div', { class: 'field' }, h('label', { for: 'pair-port' }, 'Connection port (optional)'), port, inline),
        h('div', { class: 'sheet-actions' }, pair, connect)
      );
    }

    return wrap;
  }

  function licenseSheet() {
    const plan = E.LicenseGateway.plan();
    const wrap = h('div', null, h('div', { class: 'sheet-handle' }));
    wrap.append(
      h('h2', null, 'License'),
      h('div', { class: 'status-line', 'data-state': plan.name === 'Free' ? 'none' : 'connected' },
        h('span', { class: 's-dot' }),
        plan.name + ' · ' + plan.devices + '/' + plan.maxDevices + ' devices'
      )
    );
    const devices = h('div', { class: 'jump-list' });
    E.LicenseGateway.devices().then((list) => {
      devices.replaceChildren(...list.map((d) => h('div', { class: 'jump-row' },
        h('span', null, d.name),
        h('span', { class: 'meta' }, d.active ? 'this device' : 'inactive')
      )));
    });

    const key = h('input', { id: 'license-key', placeholder: 'ALTR-XXXX-XXXX-XXXX', 'aria-label': 'License key' });
    const inline = h('div', { class: 'err' });
    const activate = h('button', { class: 'btn primary' }, 'Activate');
    activate.addEventListener('click', async () => {
      inline.textContent = '';
      activate.disabled = true;
      try {
        await E.LicenseGateway.activate(key.value);
        await refresh();
        openSheet(licenseSheet());
        toast('License activated');
      } catch (err) {
        inline.textContent = err.message;
        activate.disabled = false;
      }
    });
    const actions = h('div', { class: 'sheet-actions' }, activate);
    if (plan.name !== 'Free') {
      const out = h('button', { class: 'btn' }, 'Sign out');
      out.addEventListener('click', async () => {
        E.LicenseGateway.signOut();
        await refresh();
        openSheet(licenseSheet());
      });
      actions.append(out);
    }
    wrap.append(
      h('div', { class: 'field' }, h('label', { for: 'license-key' }, 'License key'), key, inline),
      actions,
      h('p', { class: 'sheet-sub', style: 'margin-top:16px' }, 'One key covers up to ' + plan.maxDevices + ' devices.'),
      devices
    );
    return wrap;
  }

  // ---------- sheets: recovery, logs, cookies, backup ----------
  function timeAgo(ms) {
    const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
    if (s < 60) return s + ' s ago';
    if (s < 3600) return Math.round(s / 60) + ' min ago';
    return Math.round(s / 3600) + ' h ago';
  }

  function eventRow(ev) {
    return h('div', { class: 'jump-row' },
      h('span', null, ev.name),
      h('span', { class: 'meta' }, (ev.detail ? ev.detail + ' · ' : '') + timeAgo(ev.time))
    );
  }

  function recoverySheet() {
    const wrap = h('div', null, h('div', { class: 'sheet-handle' }), h('h2', null, 'Recovery'));
    const inline = h('div', { class: 'err' });

    const toggleRow = (label, key) => {
      const on = E.RecoveryService.settings()[key];
      const chip = h('button', { class: 'chip' + (on ? ' active' : ''), 'aria-pressed': on ? 'true' : 'false' }, on ? 'On' : 'Off');
      chip.addEventListener('click', async () => {
        inline.textContent = '';
        try { await E.RecoveryService.set(key, !E.RecoveryService.settings()[key]); await refresh(); openSheet(recoverySheet()); }
        catch (err) { inline.textContent = err.message; }
      });
      return h('div', { class: 'panel-row' }, h('span', { class: 'label' }, label), chip);
    };

    const numberRow = (label, key) => {
      const input = h('input', {
        class: 'mini-input', inputmode: 'numeric',
        value: String(E.RecoveryService.settings()[key]), 'aria-label': label
      });
      const save = h('button', { class: 'chip' }, 'Save');
      save.addEventListener('click', async () => {
        inline.textContent = '';
        try { await E.RecoveryService.set(key, Number(input.value)); await refresh(); openSheet(recoverySheet()); toast(label + ' saved'); }
        catch (err) { inline.textContent = err.message; }
      });
      return h('div', { class: 'panel-row' }, h('span', { class: 'label' }, label), input, save);
    };

    const panel = h('div', { class: 'panel' },
      toggleRow('Recovery enabled', 'enabled'),
      toggleRow('Restart on crash', 'crashRestart'),
      toggleRow('Disconnect dialog', 'disconnectDialog'),
      numberRow('Stall window (s)', 'stallSeconds'),
      numberRow('Check interval (s)', 'interval')
    );

    const events = h('div', { class: 'jump-list' });
    E.RecoveryService.events().then((list) => {
      events.replaceChildren(...(list.length ? list.slice(0, 8).map(eventRow) : [h('div', { class: 'empty' }, 'No events yet.')]));
    });

    wrap.append(panel, inline, h('div', { class: 'panel-head' }, 'Recent events'), events);
    return wrap;
  }

  function logsSheet() {
    const list = h('div', { class: 'jump-list' });
    E.RecoveryService.events().then((events) => {
      list.replaceChildren(...(events.length
        ? events.slice(0, 200).map(eventRow)
        : [h('div', { class: 'empty' }, 'No events yet.')]));
    });
    return h('div', null,
      h('div', { class: 'sheet-handle' }),
      h('h2', null, 'Logs'),
      h('p', { class: 'sheet-sub' }, 'Recovery events, newest first.'),
      list
    );
  }

  function cookiesSheet() {
    const wrap = h('div', null, h('div', { class: 'sheet-handle' }), h('h2', null, 'Cookie sessions'));
    const inline = h('div', { class: 'err' });
    const input = h('input', { id: 'cookie-input', placeholder: '.ROBLOSECURITY=...', 'aria-label': 'Cookie value' });
    const addBtn = h('button', { class: 'btn primary' }, 'Add');
    addBtn.addEventListener('click', async () => {
      inline.textContent = '';
      addBtn.disabled = true;
      try { await E.CookieStore.add(input.value); input.value = ''; await refresh(); openSheet(cookiesSheet()); toast('Cookie added'); }
      catch (err) { inline.textContent = err.message; }
      finally { addBtn.disabled = false; }
    });

    const list = h('div', { class: 'jump-list' });
    E.CookieStore.list().then((cookies) => {
      list.replaceChildren(...(cookies.length
        ? cookies.map((c) => h('div', { class: 'jump-row' },
          h('span', null, c.label),
          h('span', { class: 'meta' }, c.masked + (c.pkg ? ' · ' + c.pkg : ' · unassigned'))
        ))
        : [h('div', { class: 'empty' }, 'No cookies yet.')]));
    });

    const exportOut = h('pre', { class: 'code', hidden: true });
    const exportBtn = h('button', { class: 'btn' }, 'Export backup');
    exportBtn.addEventListener('click', () => {
      exportOut.hidden = false;
      exportOut.textContent = E.CookieStore.exportBackup();
    });
    const importInput = h('input', { placeholder: 'Paste a backup', 'aria-label': 'Cookie backup to import' });
    const importBtn = h('button', { class: 'btn' }, 'Import');
    importBtn.addEventListener('click', async () => {
      inline.textContent = '';
      try { toast(await E.CookieStore.importBackup(importInput.value) + ' cookies matched'); }
      catch (err) { inline.textContent = err.message; }
    });

    wrap.append(
      h('div', { class: 'field' }, h('label', { for: 'cookie-input' }, 'Bulk paste'), input, inline),
      h('div', { class: 'sheet-actions' }, addBtn),
      list,
      h('div', { class: 'panel-head' }, 'Backup'),
      h('div', { class: 'field' }, importInput),
      h('div', { class: 'sheet-actions' }, exportBtn, importBtn),
      exportOut
    );
    return wrap;
  }

  function cookiePicker(app) {
    const userId = state.activeSpace[app.packageName] ?? app.spaces[0].userId;
    const list = h('div', { class: 'jump-list' });
    E.CookieStore.list().then((cookies) => {
      list.replaceChildren(...(cookies.length
        ? cookies.map((c) => h('button', { class: 'jump-row', 'data-cookie': c.id },
          h('span', null, c.label),
          h('span', { class: 'meta' }, c.masked)))
        : [h('div', { class: 'empty' }, 'No cookies yet. Add one in Settings → Cookie sessions.')]));
    });
    return h('div', { 'data-picker-pkg': app.packageName, 'data-picker-user': String(userId) },
      h('div', { class: 'sheet-handle' }),
      h('h2', null, 'Assign cookie'),
      h('p', { class: 'sheet-sub' }, app.label + ' · space ' + userId),
      list
    );
  }

  function backupSheet() {
    const wrap = h('div', null, h('div', { class: 'sheet-handle' }), h('h2', null, 'Backup'));
    const createBtn = h('button', { class: 'btn primary' }, 'Create backup');
    createBtn.addEventListener('click', async () => {
      createBtn.disabled = true;
      try { await E.BackupService.create(); await refresh(); openSheet(backupSheet()); toast('Backup created'); }
      finally { createBtn.disabled = false; }
    });
    const list = h('div', { class: 'jump-list' });
    E.BackupService.list().then((items) => {
      list.replaceChildren(...items.map((b) => h('div', { class: 'jump-row' },
        h('span', null, b.name),
        h('span', { class: 'meta' }, b.date + ' · ' + b.sizeKB + ' KB'),
        h('button', { class: 'chip', 'data-restore': b.id }, 'Restore')
      )));
    });
    wrap.append(createBtn, list);
    return wrap;
  }

  // ---------- sheets: discord, updates, diagnostics, manage, about ----------
  function diagRow(label, value) {
    return h('div', { class: 'panel-row' }, h('span', { class: 'label' }, label), h('span', { class: 'meta' }, value));
  }

  function discordSheet() {
    const wrap = h('div', null, h('div', { class: 'sheet-handle' }), h('h2', null, 'Discord alerts'));
    const inline = h('div', { class: 'err' });
    const cfg = E.DiscordAlerts.config();
    const webhook = h('input', { id: 'webhook-input', placeholder: 'https://discord.com/api/webhooks/…', value: cfg.webhook, 'aria-label': 'Webhook URL' });
    const save = h('button', { class: 'btn primary' }, 'Save');
    save.addEventListener('click', async () => {
      inline.textContent = '';
      save.disabled = true;
      try { await E.DiscordAlerts.setWebhook(webhook.value); await refresh(); openSheet(discordSheet()); toast('Webhook saved'); }
      catch (err) { inline.textContent = err.message; }
      finally { save.disabled = false; }
    });

    const groups = h('div', { class: 'panel' });
    for (const [key, label] of [['crashes', 'Crashes & exits'], ['recovery', 'Recovery & rejoins'], ['network', 'Network changes'], ['launch', 'Launch failures']]) {
      const on = cfg.groups[key];
      const chip = h('button', { class: 'chip' + (on ? ' active' : ''), 'aria-pressed': on ? 'true' : 'false' }, on ? 'On' : 'Off');
      chip.addEventListener('click', async () => {
        try { await E.DiscordAlerts.toggle(key, !E.DiscordAlerts.config().groups[key]); openSheet(discordSheet()); }
        catch (err) { inline.textContent = err.message; }
      });
      groups.append(h('div', { class: 'panel-row' }, h('span', { class: 'label' }, label), chip));
    }

    const test = h('button', { class: 'btn' }, 'Send test');
    test.addEventListener('click', async () => {
      try { await E.DiscordAlerts.test(); toast('Test sent'); }
      catch (err) { inline.textContent = err.message; }
    });

    wrap.append(
      h('div', { class: 'field' }, h('label', { for: 'webhook-input' }, 'Webhook URL'), webhook, inline),
      h('div', { class: 'sheet-actions' }, save, test),
      h('div', { class: 'panel-head' }, 'Notify me about'),
      groups
    );
    return wrap;
  }

  function updatesSheet() {
    const status = h('p', { class: 'sheet-sub' }, 'Current version ' + E.UpdateService.version());
    const check = h('button', { class: 'btn primary' }, 'Check for updates');
    check.addEventListener('click', async () => {
      check.disabled = true;
      try {
        const update = await E.UpdateService.check();
        status.textContent = update ? 'Update available: ' + update.version : 'Up to date · ' + E.UpdateService.version();
      } finally { check.disabled = false; }
    });
    const notes = h('div', { class: 'jump-list' });
    for (const note of E.UpdateService.notes()) notes.append(h('div', { class: 'jump-row' }, note));
    return h('div', null,
      h('div', { class: 'sheet-handle' }),
      h('h2', null, 'Updates'),
      h('div', { class: 'panel' },
        diagRow('Installed', E.UpdateService.version()),
        diagRow('Required minimum', E.UpdateService.requiredMinimum())
      ),
      status,
      check,
      h('div', { class: 'panel-head' }, 'What is new'),
      notes
    );
  }

  function diagnosticsSheet() {
    const d = E.Diagnostics.device();
    return h('div', null,
      h('div', { class: 'sheet-handle' }),
      h('h2', null, 'Diagnostics'),
      h('div', { class: 'panel' },
        diagRow('Model', d.model),
        diagRow('Android', d.android),
        diagRow('Cores', String(d.cores)),
        diagRow('RAM', d.freeRamGB.toFixed(2) + ' / ' + d.totalRamGB.toFixed(2) + ' GB'),
        diagRow('Controls', state.controls.state + (state.controls.method ? ' · ' + state.controls.method : ''))
      ),
      h('div', { class: 'panel-head' }, 'Engine log'),
      h('pre', { class: 'code' }, E.Diagnostics.log().join('\n'))
    );
  }

  function appManageSheet() {
    const wrap = h('div', null, h('div', { class: 'sheet-handle' }), h('h2', null, 'App manage'));
    const apps = clonedApps();
    if (!apps.length) wrap.append(h('div', { class: 'empty' }, 'No cloned apps.'));
    for (const app of apps) {
      wrap.append(h('div', { class: 'jump-row' },
        appIcon(app),
        h('span', null, app.label),
        h('span', { class: 'meta' }, app.spaces.length + ' spaces · ' + (app.running ? app.ramMB + ' MB live' : 'idle')),
        h('button', { class: 'chip', 'data-clear': app.packageName }, 'Clear data'),
        h('button', { class: 'chip', 'data-uninstall': app.packageName }, 'Uninstall')
      ));
    }
    return wrap;
  }

  function taskManageSheet() {
    const tasks = E.TaskManager.tasks();
    return h('div', null,
      h('div', { class: 'sheet-handle' }),
      h('h2', null, 'Task manage'),
      h('div', { class: 'jump-list' },
        ...(tasks.length
          ? tasks.map((t) => h('div', { class: 'jump-row' },
            h('span', null, t.label),
            h('span', { class: 'meta' }, t.ramMB + ' MB'),
            h('button', { class: 'chip', 'data-task-kill': t.key }, 'Kill')))
          : [h('div', { class: 'empty' }, 'No running tasks.')])
      )
    );
  }

  function aboutSheet() {
    return h('div', null,
      h('div', { class: 'sheet-handle' }),
      h('h2', null, 'Altertal'),
      h('p', { class: 'sheet-sub' }, 'App cloner with virtual spaces, live displays and adb controls.'),
      h('div', { class: 'panel' },
        diagRow('Version', E.UpdateService.version()),
        diagRow('Sandbox', 'VirtualApp (com.lody.virtual)'),
        diagRow('License', E.LicenseGateway.plan().name)
      ),
      h('p', { class: 'sheet-sub' }, 'The sandbox core is third-party open source. The Altertal interface and services are its own.')
    );
  }

  function locationSheet() {
    const settings = E.LocationService.settings();
    const wrap = h('div', null, h('div', { class: 'sheet-handle' }), h('h2', null, 'Location'));
    const toggleChip = h('button', {
      class: 'chip' + (settings.enabled ? ' active' : ''),
      'aria-pressed': settings.enabled ? 'true' : 'false'
    }, settings.enabled ? 'On' : 'Off');
    toggleChip.addEventListener('click', async () => {
      await E.LocationService.set(!E.LocationService.settings().enabled);
      await refresh();
      openSheet(locationSheet());
    });
    wrap.append(
      h('div', { class: 'panel' },
        h('div', { class: 'panel-row' }, h('span', { class: 'label' }, 'Spoof location'), toggleChip)
      )
    );
    const list = h('div', { class: 'panel' });
    for (const app of E.LocationService.apps()) {
      const chip = h('button', {
        class: 'chip' + (app.spoofed ? ' active' : ''),
        'aria-pressed': app.spoofed ? 'true' : 'false'
      }, app.spoofed ? 'On' : 'Off');
      chip.addEventListener('click', async () => {
        await E.LocationService.toggle(app.pkg);
        openSheet(locationSheet());
      });
      list.append(h('div', { class: 'panel-row' }, h('span', { class: 'label' }, app.label), chip));
    }
    wrap.append(h('div', { class: 'panel-head' }, 'Per app'), list);
    return wrap;
  }

  function spacesSheet(app) {
    const activeId = state.activeSpace[app.packageName] ?? app.spaces[0].userId;
    const list = h('div', { class: 'panel' });
    for (const space of app.spaces) {
      const active = space.userId === activeId;
      list.append(h('div', { class: 'panel-row' },
        h('span', { class: 'label' }, space.name),
        h('span', { class: 'meta' }, 'user ' + space.userId),
        h('button', {
          class: 'chip', 'data-space-use': space.userId, 'data-pkg': app.packageName,
          'aria-pressed': active ? 'true' : 'false'
        }, active ? 'Active' : 'Use'),
        h('button', {
          class: 'chip danger', 'data-space-del': space.userId, 'data-pkg': app.packageName,
          disabled: app.spaces.length < 2 ? true : null,
          'aria-label': 'Delete ' + space.name
        }, 'Delete')
      ));
    }
    return h('div', null,
      h('div', { class: 'sheet-handle' }),
      h('h2', null, 'Spaces · ' + app.label),
      h('p', { class: 'sheet-sub' }, app.spaces.length + ' spaces. New launches go to the active one.'),
      list
    );
  }

  function pluginsSheet() {
    const list = h('div', { class: 'jump-list' });
    E.PluginStore.list().then((items) => {
      list.replaceChildren(...items.map((p) => h('div', { class: 'jump-row' },
        h('span', null, p.name),
        h('span', { class: 'meta' }, p.desc),
        p.installed
          ? h('span', { class: 'chip' }, 'Installed')
          : h('button', { class: 'chip', 'data-plugin': p.id }, 'Install')
      )));
    });
    return h('div', null,
      h('div', { class: 'sheet-handle' }),
      h('h2', null, 'Plugins'),
      h('p', { class: 'sheet-sub' }, 'Optional helpers for the sandbox.'),
      list
    );
  }

  function jumpSheet() {
    const input = h('input', { id: 'jump-input', placeholder: 'Find an app', 'aria-label': 'Find an app' });
    const list = h('div', { class: 'jump-list' });

    const fill = () => {
      const q = input.value.trim().toLowerCase();
      const apps = clonedApps().filter((app) => app.label.toLowerCase().includes(q));
      list.replaceChildren(...(apps.length ? apps.map((app) => h('button', {
        class: 'jump-row', 'data-jump': app.packageName
      }, appIcon(app), app.label, h('span', { class: 'meta' }, app.spaces.length + ' space' + (app.spaces.length === 1 ? '' : 's'))))
        : [h('div', { class: 'empty' }, 'No app matches "', input.value, '".')]));
    };
    input.addEventListener('input', fill);
    fill();

    return h('div', null,
      h('div', { class: 'sheet-handle' }),
      h('h2', null, 'Jump to app'),
      h('div', { class: 'field' }, input),
      list
    );
  }

  function addSheet(filter) {
    const mode = filter || 'all';
    const listable = state.apps.filter((app) => app.spaces.length === 0 && (mode === 'all' || app.category === 0));
    const list = h('div', { class: 'jump-list' },
      ...(listable.length
        ? listable.map((app) => h('button', { class: 'jump-row', 'data-add': app.packageName }, appIcon(app), app.label))
        : [h('div', { class: 'empty' }, mode === 'games' ? 'No games found.' : 'Every installed app is already cloned.')])
    );
    const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Filter apps' },
      [['all', 'All apps'], ['games', 'Games']].map(([m, label]) => {
        const b = h('button', { class: 'seg-btn' + (m === mode ? ' active' : ''), 'aria-pressed': m === mode ? 'true' : 'false' }, label);
        b.addEventListener('click', () => openSheet(addSheet(m)));
        return b;
      })
    );
    const fileInput = h('input', { type: 'file', accept: '.apk,application/vnd.android.package-archive', id: 'apk-file', class: 'visually-hidden' });
    const fileName = h('span', { class: 'file-name' }, 'No APK chosen');
    const apkErr = h('div', { class: 'err' });
    let chosen = null;
    const apk = h('button', { class: 'btn', disabled: true }, 'Install APK');
    const applyFile = (file) => {
      chosen = file || null;
      apkErr.textContent = '';
      fileName.textContent = chosen ? chosen.name + ' · ' + Math.max(1, Math.round(chosen.size / 1024)) + ' KB' : 'No APK chosen';
      apk.disabled = !chosen;
    };
    const pick = h('button', { class: 'file-drop', type: 'button' },
      h('span', { class: 'file-plus' }, '+'),
      h('span', null, 'Choose an APK'),
      fileName
    );
    pick.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', () => applyFile(fileInput.files && fileInput.files[0]));
    ['dragenter', 'dragover'].forEach((type) => pick.addEventListener(type, (event) => {
      event.preventDefault();
      pick.classList.add('dragging');
    }));
    ['dragleave', 'drop'].forEach((type) => pick.addEventListener(type, (event) => {
      event.preventDefault();
      pick.classList.remove('dragging');
    }));
    pick.addEventListener('drop', (event) => {
      const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
      if (file) applyFile(file);
    });
    apk.addEventListener('click', async () => {
      apkErr.textContent = '';
      if (!chosen) { apkErr.textContent = 'Choose an APK first'; return; }
      if (!/\.apk$/i.test(chosen.name)) { apkErr.textContent = 'That is not an APK file'; return; }
      apk.disabled = true;
      try {
        // the real bridge hands the File to the native installer; the mock takes its name
        await E.VirtualCore.installPackageAsUser(chosen.name, 0);
        await refresh();
        closeSheet();
        toast('Installed');
      } catch (err) {
        apkErr.textContent = err.message;
      } finally {
        apk.disabled = !chosen;
      }
    });
    return h('div', null,
      h('div', { class: 'sheet-handle' }),
      h('h2', null, 'Add an app'),
      h('p', { class: 'sheet-sub' }, 'Pick an installed app to clone, or install an APK.'),
      seg,
      list,
      h('div', { class: 'panel-head' }, 'Install an APK'),
      pick,
      fileInput,
      apkErr,
      h('div', { class: 'sheet-actions' }, apk)
    );
  }

  function appSheet(app) {
    return h('div', null,
      h('div', { class: 'sheet-handle' }),
      h('h2', null, app.label),
      h('p', { class: 'sheet-sub' }, app.running ? 'Running on display ' + app.displayId : 'Not running'),
      h('div', { class: 'panel' },
        h('button', { class: 'panel-row', 'data-sheet-act': 'kill', 'data-pkg': app.packageName }, h('span', { class: 'label' }, 'Kill app')),
        h('button', { class: 'panel-row', 'data-sheet-act': 'space', 'data-pkg': app.packageName }, h('span', { class: 'label' }, 'New space')),
        h('button', { class: 'panel-row', 'data-sheet-act': 'spaces', 'data-pkg': app.packageName },
          h('span', { class: 'label' }, 'Manage spaces'),
          h('span', { class: 'meta' }, String(app.spaces.length))
        ),
        h('button', { class: 'panel-row', 'data-sheet-act': 'cookie', 'data-pkg': app.packageName }, h('span', { class: 'label' }, 'Assign cookie')),
        h('button', { class: 'panel-row', 'data-sheet-act': 'remove', 'data-pkg': app.packageName }, h('span', { class: 'label' }, 'Remove clone'))
      )
    );
  }

  // ---------- live preview ----------
  const preview = $('#preview');
  const stage = $('#preview-stage');
  let previewSession = null;
  let previewOpener = null;
  let stageDown = false;

  function openPreview(session, opener) {
    previewSession = session;
    previewOpener = opener || null;
    $('#preview-name').textContent = session.label;
    $('#preview-icon').textContent = session.label.slice(0, 1).toUpperCase();
    $('#preview-display').textContent = 'display ' + session.displayId;
    $('#preview-badge').textContent = session.state;
    $('#preview-app').textContent = session.label;
    preview.classList.add('open');
    preview.setAttribute('aria-hidden', 'false');
    $('#preview-close').focus();
  }

  function closePreview() {
    preview.classList.remove('open');
    preview.setAttribute('aria-hidden', 'true');
    previewSession = null;
    if (previewOpener && previewOpener.focus) previewOpener.focus();
    previewOpener = null;
  }

  function sendDisplay(displayId, payload) {
    Promise.resolve(E.VActivityManager.sendDisplayInput(displayId, payload)).catch((err) => toast(err.message));
  }

  function stagePoint(event) {
    const rect = stage.getBoundingClientRect();
    const x = Math.round((event.clientX - rect.left) / rect.width * 720);
    const y = Math.round((event.clientY - rect.top) / rect.height * 1280);
    return { x: Math.max(0, Math.min(720, x)), y: Math.max(0, Math.min(1280, y)) };
  }

  function placeMarker(point) {
    const marker = $('#preview-marker');
    marker.style.left = (point.x / 720 * 100) + '%';
    marker.style.top = (point.y / 1280 * 100) + '%';
  }

  function stageInput(event, type) {
    if (!previewSession) return;
    const point = stagePoint(event);
    sendDisplay(previewSession.displayId, { type, x: point.x, y: point.y });
    placeMarker(point);
  }

  stage.addEventListener('pointerdown', (event) => {
    stageDown = true;
    try { stage.setPointerCapture(event.pointerId); } catch (err) { /* synthetic or stale pointer */ }
    stageInput(event, 'down');
  });
  stage.addEventListener('pointermove', (event) => { if (stageDown) stageInput(event, 'move'); });
  stage.addEventListener('pointerup', (event) => { stageDown = false; stageInput(event, 'up'); });
  stage.addEventListener('pointercancel', () => { stageDown = false; });

  $('#preview-close').addEventListener('click', closePreview);
  $('#preview-back').addEventListener('click', () => { if (previewSession) sendDisplay(previewSession.displayId, { type: 'key', key: 'BACK' }); });
  $('#preview-enter').addEventListener('click', () => { if (previewSession) sendDisplay(previewSession.displayId, { type: 'key', key: 'ENTER' }); });

  // ---------- events ----------
  $('#controls-btn').addEventListener('click', () => openSheet(controlsSheet()));
  $('#live-strip').addEventListener('click', () => switchScreen('sessions'));
  $('#search').addEventListener('click', () => openSheet(jumpSheet()));

  $$('.tab').forEach((tab) => tab.addEventListener('click', () => switchScreen(tab.dataset.screen)));

  function switchScreen(name) {
    state.screen = name;
    $$('.screen').forEach((screen) => screen.classList.toggle('active', screen.id === 'screen-' + name));
    $$('.tab').forEach((tab) => {
      const on = tab.dataset.screen === name;
      tab.classList.toggle('active', on);
      if (on) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    });
  }

  // deck actions, spaces, add, long press
  const deck = $('#deck');
  let pressTimer = null;
  let pressStart = null;

  deck.addEventListener('pointerdown', (event) => {
    const card = event.target.closest('.card');
    if (!card || card.classList.contains('add') || event.target.closest('button')) return;
    pressStart = { x: event.clientX, y: event.clientY };
    pressTimer = setTimeout(() => {
      pressTimer = null;
      const app = state.apps.find((a) => a.packageName === card.dataset.pkg);
      if (app) { if (navigator.vibrate) navigator.vibrate(8); openSheet(appSheet(app)); }
    }, 480);
  });
  const cancelPress = () => { clearTimeout(pressTimer); pressTimer = null; pressStart = null; };
  deck.addEventListener('pointermove', (event) => {
    if (!pressStart) return;
    if (Math.hypot(event.clientX - pressStart.x, event.clientY - pressStart.y) > 8) cancelPress();
  });
  deck.addEventListener('pointerup', cancelPress);
  deck.addEventListener('pointercancel', cancelPress);
  deck.addEventListener('contextmenu', (event) => event.preventDefault());

  deck.addEventListener('click', async (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    const act = button.dataset.act;
    if (act === 'add') return openSheet(addSheet());
    const card = button.closest('.card');
    if (!card) return;
    const app = state.apps.find((a) => a.packageName === card.dataset.pkg);
    if (!app) return;
    const userId = state.activeSpace[app.packageName] ?? app.spaces[0].userId;
    if (act === 'space') {
      state.activeSpace[app.packageName] = Number(button.dataset.user);
      renderDeck();
      return;
    }
    if (act === 'more') { openSheet(appSheet(app)); return; }
    if (act === 'open' || act === 'live') {
      button.disabled = true;
      try {
        if (act === 'open') {
          if (await run(async () => {
            const intent = await E.VirtualCore.getLaunchIntent(app.packageName);
            await E.VActivityManager.startActivity(intent, userId);
          })) toast('Opening ' + app.label);
        } else {
          if (await run(async () => {
            if (app.running) await E.VActivityManager.sendDisplayInput(app.displayId, { type: 'focus' });
            else await E.ActiveDisplayService.open({ packageName: app.packageName });
          })) toast(app.running ? 'Switched to ' + app.label : 'Live session started');
        }
      } finally {
        button.disabled = false;
      }
    }
  });

  sheet.addEventListener('click', async (event) => {
    const jump = event.target.closest('[data-jump]');
    if (jump) {
      closeSheet();
      const deckEl = $('#deck');
      const card = $(`.card[data-pkg="${jump.dataset.jump}"]`, deckEl);
      if (card) deckEl.scrollTo({ left: card.offsetLeft - (deckEl.clientWidth - card.offsetWidth) / 2, behavior: 'smooth' });
      return;
    }
    const add = event.target.closest('[data-add]');
    if (add) {
      closeSheet();
      if (await run(() => E.VUserManager.createUser(add.dataset.add))) toast('Cloned');
      return;
    }
    const cookieBtn = event.target.closest('[data-cookie]');
    if (cookieBtn) {
      const picker = cookieBtn.closest('[data-picker-pkg]');
      try {
        await E.CookieStore.assign(picker.dataset.pickerPkg, Number(picker.dataset.pickerUser), cookieBtn.dataset.cookie);
        closeSheet();
        toast('Cookie assigned');
      } catch (err) { toast(err.message); }
      return;
    }
    const restoreBtn = event.target.closest('[data-restore]');
    if (restoreBtn) {
      if (await run(() => E.BackupService.restore(restoreBtn.dataset.restore))) toast('Backup restored');
      return;
    }
    const clearBtn = event.target.closest('[data-clear]');
    if (clearBtn) {
      const pkg = clearBtn.dataset.clear;
      const app = state.apps.find((a) => a.packageName === pkg);
      const userId = state.activeSpace[pkg] ?? (app && app.spaces[0] ? app.spaces[0].userId : 0);
      if (await run(() => E.VirtualCore.clearAppData(pkg, userId))) { openSheet(appManageSheet()); toast('Data cleared'); }
      return;
    }
    const uninstallBtn = event.target.closest('[data-uninstall]');
    if (uninstallBtn) {
      if (await run(() => E.VirtualCore.uninstallPackage(uninstallBtn.dataset.uninstall))) { openSheet(appManageSheet()); toast('Uninstalled'); }
      return;
    }
    const taskKill = event.target.closest('[data-task-kill]');
    if (taskKill) {
      if (await run(() => E.TaskManager.kill(taskKill.dataset.taskKill))) { openSheet(taskManageSheet()); toast('Task killed'); }
      return;
    }
    const spaceUse = event.target.closest('[data-space-use]');
    if (spaceUse) {
      const pkg = spaceUse.dataset.pkg;
      state.activeSpace[pkg] = Number(spaceUse.dataset.spaceUse);
      renderDeck();
      const app = state.apps.find((a) => a.packageName === pkg);
      if (app) openSheet(spacesSheet(app));
      return;
    }
    const spaceDel = event.target.closest('[data-space-del]');
    if (spaceDel) {
      const pkg = spaceDel.dataset.pkg;
      if (await run(() => E.VUserManager.deleteUser(pkg, Number(spaceDel.dataset.spaceDel)))) {
        delete state.activeSpace[pkg];
        const app = state.apps.find((a) => a.packageName === pkg);
        if (app) openSheet(spacesSheet(app));
        toast('Space deleted');
      }
      return;
    }
    const pluginBtn = event.target.closest('[data-plugin]');
    if (pluginBtn) {
      try {
        await E.PluginStore.install(pluginBtn.dataset.plugin);
        openSheet(pluginsSheet());
        toast('Plugin installed');
      } catch (err) { toast(err.message); }
      return;
    }
    const act = event.target.closest('[data-sheet-act]');
    if (act) {
      const app = state.apps.find((a) => a.packageName === act.dataset.pkg);
      closeSheet();
      if (!app) return;
      if (act.dataset.sheetAct === 'kill') {
        const userId = state.activeSpace[app.packageName] ?? app.spaces[0].userId;
        await E.VirtualCore.killApp(app.packageName, userId);
        await refresh();
        toast('Killed');
      }
      if (act.dataset.sheetAct === 'space') { if (await run(() => E.VUserManager.createUser(app.packageName))) toast('Space added'); }
      if (act.dataset.sheetAct === 'cookie') openSheet(cookiePicker(app));
      if (act.dataset.sheetAct === 'spaces') openSheet(spacesSheet(app));
      if (act.dataset.sheetAct === 'remove') { toast('Remove needs the native bridge'); }
    }
  });

  $('#sessions-list').addEventListener('click', async (event) => {
    const recoveryRow = event.target.closest('[data-act="recovery"]');
    if (recoveryRow) { openSheet(recoverySheet()); return; }
    const previewBtn = event.target.closest('[data-preview]');
    if (previewBtn) {
      const session = state.sessions.find((s) => s.key === previewBtn.dataset.preview);
      if (session) openPreview(session, previewBtn);
      return;
    }
    const kill = event.target.closest('[data-kill]');
    if (!kill) return;
    kill.disabled = true;
    try {
      if (await run(() => E.ActiveDisplayService.close({ packageName: kill.dataset.kill }))) toast('Session stopped');
    } finally {
      kill.disabled = false;
    }
  });

  $('#settings-content').addEventListener('click', (event) => {
    const row = event.target.closest('[data-act]');
    if (!row) return;
    const act = row.dataset.act;
    if (act === 'controls') openSheet(controlsSheet());
    if (act === 'license') openSheet(licenseSheet());
    if (act === 'recovery') openSheet(recoverySheet());
    if (act === 'logs') openSheet(logsSheet());
    if (act === 'cookies') openSheet(cookiesSheet());
    if (act === 'backup') openSheet(backupSheet());
    if (act === 'location') openSheet(locationSheet());
    if (act === 'discord') openSheet(discordSheet());
    if (act === 'updates') openSheet(updatesSheet());
    if (act === 'diag') openSheet(diagnosticsSheet());
    if (act === 'plugins') openSheet(pluginsSheet());
    if (act === 'app-manage') openSheet(appManageSheet());
    if (act === 'task-manage') openSheet(taskManageSheet());
    if (act === 'about') openSheet(aboutSheet());
  });

  // ---------- boot ----------
  syncControls();
  renderReadiness();
  renderSettings();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => { /* offline cache is optional */ });
  }
  refresh().catch((err) => toast(err.message || 'Failed to load'));
})();
