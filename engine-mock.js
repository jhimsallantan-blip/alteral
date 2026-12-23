/*
  Mock of the engine boundary used by the real app:
    VirtualCore, VActivityManager, VUserManager, ActiveDisplayService, ControlsGateway
  Signatures mirror the decompiled 1.5.69 classes so the port swaps this file
  for a WebView bridge and the UI stays the same.
  Errors are always { code, message }.
*/
window.AlteralEngine = (function () {
  'use strict';

  const latency = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const wait = () => latency(150 + Math.random() * 250);

  function fail(code, message) {
    const err = new Error(message);
    err.code = code;
    return Promise.reject(err);
  }

  // ---------- state ----------
  let apps = [
    { packageName: 'com.android.chrome', label: 'Chrome', tint: '#7FD8BE', spaces: [{ userId: 0, name: 'user 0' }, { userId: 10, name: 'work' }], running: true, displayId: 2, ramMB: 420 },
    { packageName: 'com.instagram.android', label: 'Instagram', tint: '#FFC857', spaces: [{ userId: 0, name: 'user 0' }], running: true, displayId: 3, ramMB: 380 },
    { packageName: 'com.whatsapp', label: 'WhatsApp', tint: '#FF6B5A', spaces: [{ userId: 0, name: 'user 0' }], running: false, displayId: 0, ramMB: 0 },
    { packageName: 'com.roblox.client', label: 'Roblox', tint: '#8FA6FF', spaces: [{ userId: 0, name: 'user 0' }], running: false, displayId: 0, ramMB: 0 },
    { packageName: 'com.discord', label: 'Discord', tint: '#B79CFF', spaces: [{ userId: 0, name: 'user 0' }], running: false, displayId: 0, ramMB: 0 },
    { packageName: 'com.spotify.music', label: 'Spotify', tint: '#9BE87B', spaces: [{ userId: 0, name: 'user 0' }], running: false, displayId: 0, ramMB: 0 },
    { packageName: 'org.telegram.messenger', label: 'Telegram', tint: '#8FDCFF', spaces: [], running: false, displayId: 0, ramMB: 0 },
    { packageName: 'com.google.android.youtube', label: 'YouTube', tint: '#FF9C9C', spaces: [], running: false, displayId: 0, ramMB: 0 }
  ];
  let nextDisplay = 4;

  const TINTS = ['#7FD8BE', '#FFC857', '#FF6B5A', '#8FA6FF', '#B79CFF', '#9BE87B', '#8FDCFF', '#FF9C9C'];
  const nativeLog = (message) => {
    try { if (window.AlteralNative && window.AlteralNative.log) window.AlteralNative.log(message + '\n'); } catch (err) { /* logging is optional */ }
  };
  // On the phone the native bridge lists the real installed apps; a plain
  // browser keeps the mock list above.
  if (window.AlteralNative && typeof window.AlteralNative.getApps === 'function') {
    try {
      nativeLog('bridge present');
      const seen = new Set();
      const real = [];
      for (const line of String(window.AlteralNative.getApps() || '').split('\n')) {
        const parts = line.split('\t');
        if (parts.length < 3 || !parts[0] || seen.has(parts[0])) continue;
        seen.add(parts[0]);
        real.push({
          packageName: parts[0],
          label: parts[1] || parts[0],
          category: parts[2] ? Number(parts[2]) : -1,
          icon: parts[3] ? 'data:image/png;base64,' + parts[3] : null,
          tint: TINTS[real.length % TINTS.length],
          spaces: [],
          running: false,
          displayId: 0,
          ramMB: 0
        });
      }
      nativeLog('parsed=' + real.length + ' firstIcon=' + (real[0] && real[0].icon ? real[0].icon.length : 0));
      if (real.length) apps = real.sort((a, b) => a.label.localeCompare(b.label));
    } catch (err) {
      nativeLog('bridge error: ' + err);
      // keep the mock list when the bridge misbehaves
    }
  } else {
    nativeLog('no bridge');
  }

  const device = { totalRamGB: 3.62, freeRamGB: 0.91, cores: 8 };

  let controls = {
    state: 'connected',
    method: 'wireless-adb',
    endpoint: '192.168.1.42:37123',
    attempts: 0,
    autoReconnect: true
  };

  const clone = (value) => JSON.parse(JSON.stringify(value));
  const findApp = (packageName) => apps.find((app) => app.packageName === packageName);

  function ramUsedMB() {
    return apps.reduce((sum, app) => sum + (app.running ? app.ramMB : 0), 0);
  }

  // ---------- VirtualCore ----------
  const VirtualCore = {
    get: () => VirtualCore,
    getInstalledApps: () => wait().then(() => clone(apps)),
    getLaunchIntent: (packageName) => {
      if (!findApp(packageName)) return fail('APP_NOT_FOUND', 'No installed app ' + packageName);
      return { packageName, action: 'android.intent.action.MAIN' };
    },
    getInstalledAppInfo: (packageName, userId) => {
      const app = findApp(packageName);
      if (!app) return fail('APP_NOT_FOUND', 'No installed app ' + packageName);
      const space = app.spaces.find((s) => s.userId === userId);
      if (!space) return fail('USER_NOT_FOUND', 'No space ' + userId + ' for ' + packageName);
      return { packageName, userId, running: app.running, displayId: app.displayId };
    },
    isAppRunning: (packageName, userId) => {
      const app = findApp(packageName);
      return Boolean(app && app.running && app.spaces.some((s) => s.userId === userId));
    },
    installPackageAsUser: (apkPath, userId) => {
      if (!apkPath) return fail('INVALID_INPUT', 'APK path is required');
      return wait().then(() => {
        const file = String(apkPath).replace(/.*\//, '').replace(/\.apk$/i, '');
        const packageName = 'com.sideload.' + (file.toLowerCase().replace(/[^a-z0-9]/g, '') || 'app');
        if (!findApp(packageName)) {
          apps.push({
            packageName,
            label: file || 'Installed app',
            tint: '#8FDCFF',
            spaces: [{ userId: 0, name: 'user 0' }],
            running: false,
            displayId: 0,
            ramMB: 0
          });
        }
        return { ok: true, packageName, userId };
      });
    },
    resolveActivityInfo: (intent) => {
      if (!intent || !intent.packageName) return fail('INVALID_INPUT', 'Intent has no package');
      return { packageName: intent.packageName, name: '.MainActivity' };
    },
    killApp: (packageName, userId) => {
      const app = findApp(packageName);
      if (!app) return fail('APP_NOT_FOUND', 'No installed app ' + packageName);
      app.running = false;
      app.displayId = 0;
      app.ramMB = 0;
      return true;
    },
    clearAppData: (packageName, userId) => {
      const app = findApp(packageName);
      if (!app) return fail('APP_NOT_FOUND', 'No installed app ' + packageName);
      if (!app.spaces.some((s) => s.userId === userId)) return fail('USER_NOT_FOUND', 'No space ' + userId);
      app.running = false;
      app.displayId = 0;
      app.ramMB = 0;
      return true;
    },
    uninstallPackage: (packageName) => {
      const app = findApp(packageName);
      if (!app) return fail('APP_NOT_FOUND', 'No installed app ' + packageName);
      apps = apps.filter((a) => a.packageName !== packageName);
      return true;
    }
  };

  // ---------- VActivityManager ----------
  const VActivityManager = {
    get: () => VActivityManager,
    startActivity: (intent, userId) => {
      const app = findApp(intent && intent.packageName);
      if (!app) return fail('APP_NOT_FOUND', 'Nothing to launch');
      if (!app.spaces.some((s) => s.userId === userId)) return fail('USER_NOT_FOUND', 'No space ' + userId);
      return true;
    },
    getActiveCloneKeys: () => apps
      .filter((app) => app.running)
      .map((app) => ({ packageName: app.packageName, userId: app.spaces[0].userId, displayId: app.displayId })),
    setActiveDisplay: (key, displayId) => {
      const app = findApp(key && key.packageName);
      if (!app) return fail('APP_NOT_FOUND', 'No clone ' + (key && key.packageName));
      app.displayId = displayId;
      return true;
    },
    getDisplayState: (key) => {
      const app = findApp(key && key.packageName);
      if (!app || !app.running) return 'closed';
      if (!app.displayId) return 'opening';
      return 'live';
    },
    sendDisplayInput: (displayId, event) => {
      if (!displayId) return fail('NO_DISPLAY', 'No display ' + displayId);
      if (!event) return fail('INVALID_INPUT', 'No input event');
      return true;
    }
  };

  // ---------- VUserManager ----------
  const VUserManager = {
    get: () => VUserManager,
    getUsers: (packageName) => {
      const app = findApp(packageName);
      if (!app) return fail('APP_NOT_FOUND', 'No installed app ' + packageName);
      return clone(app.spaces);
    },
    createUser: (packageName) => {
      const app = findApp(packageName);
      if (!app) return fail('APP_NOT_FOUND', 'No installed app ' + packageName);
      const userId = 10 + app.spaces.length;
      const space = { userId, name: 'space ' + userId };
      app.spaces.push(space);
      return clone(space);
    },
    deleteUser: (packageName, userId) => {
      const app = findApp(packageName);
      if (!app) return fail('APP_NOT_FOUND', 'No installed app ' + packageName);
      if (app.spaces.length < 2) return fail('LAST_SPACE', 'Cannot delete the only space');
      app.spaces = app.spaces.filter((s) => s.userId !== userId);
      return true;
    }
  };

  // ---------- ActiveDisplayService ----------
  const ActiveDisplayService = {
    sessions: () => apps
      .filter((app) => app.running)
      .map((app) => ({
        key: app.packageName,
        label: app.label,
        userId: app.spaces[0].userId,
        displayId: app.displayId,
        state: app.displayId ? 'live' : 'opening',
        ramMB: app.ramMB
      })),
    open: (key) => {
      const app = findApp(key && key.packageName);
      if (!app) return fail('APP_NOT_FOUND', 'No clone ' + (key && key.packageName));
      if (controls.state !== 'connected') return fail('NO_CONTROLS', 'Connect controls first');
      app.running = true;
      app.displayId = nextDisplay++;
      app.ramMB = 300 + Math.round(Math.random() * 180);
      return clone({ packageName: app.packageName, displayId: app.displayId });
    },
    close: (key) => {
      const app = findApp(key && key.packageName);
      if (!app) return fail('APP_NOT_FOUND', 'No clone ' + (key && key.packageName));
      app.running = false;
      app.displayId = 0;
      app.ramMB = 0;
      return true;
    },
    statusText: () => {
      const live = apps.filter((app) => app.running).length;
      return live ? live + ' live · ' + device.freeRamGB.toFixed(2) + ' GB free' : 'No live sessions';
    }
  };

  // ---------- ControlsGateway ----------
  const ControlsGateway = {
    state: () => controls.state,
    method: () => controls.method,
    endpoint: () => controls.endpoint,
    autoReconnect: () => controls.autoReconnect,
    attempts: () => controls.attempts,
    retry: () => {
      controls.state = 'retrying';
      controls.attempts = 1;
      return latency(900).then(() => {
        controls.state = 'connected';
        controls.attempts = 0;
        return controls.state;
      });
    },
    disconnect: () => {
      controls.state = 'none';
      controls.method = null;
      controls.endpoint = '';
      return true;
    },
    forget: () => {
      controls.state = 'pairing';
      controls.method = null;
      controls.endpoint = '';
      return true;
    },
    startPairing: () => {
      controls.state = 'pairing';
      return true;
    },
    submitCode: (code) => {
      if (!/^\d{6}$/.test(String(code || '').trim())) {
        return fail('INVALID_CODE', 'Enter the 6-digit code from Android Settings');
      }
      if (String(code).trim() === '000000') {
        controls.state = 'failed';
        return fail('AUTH_REJECTED', 'Android rejected the pairing code');
      }
      return latency(700).then(() => {
        controls.state = 'connected';
        controls.method = 'wireless-adb';
        controls.endpoint = '192.168.1.42:37123';
        return controls.state;
      });
    },
    connectPort: (port) => {
      const n = Number(port);
      if (!Number.isInteger(n) || n < 1 || n > 65535) {
        return fail('INVALID_PORT', 'Port must be 1-65535');
      }
      return latency(500).then(() => {
        controls.state = 'connected';
        controls.method = 'wireless-adb';
        controls.endpoint = '192.168.1.42:' + n;
        return controls.state;
      });
    },
    connectRoot: () => {
      return latency(600).then(() => {
        controls.state = 'connected';
        controls.method = 'root';
        controls.endpoint = 'su';
        return controls.state;
      });
    },
    connectPc: (port) => {
      const n = Number(port);
      if (!Number.isInteger(n) || n < 1 || n > 65535) {
        return fail('INVALID_PORT', 'Port must be 1-65535');
      }
      return latency(600).then(() => {
        controls.state = 'connected';
        controls.method = 'pc';
        controls.endpoint = '127.0.0.1:' + n;
        return controls.state;
      });
    }
  };

  // ---------- LicenseGateway ----------
  let license = { state: 'free', plan: { name: 'Free', expiresAt: null, devices: 0, maxDevices: 1 } };
  const licenseDevices = [{ id: 'this-phone', name: 'This phone', active: true }];
  const KEY_SHAPE = /^ALTR-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/;

  const LicenseGateway = {
    state: () => license.state,
    plan: () => clone(license.plan),
    devices: () => wait().then(() => clone(licenseDevices)),
    activate: (key) => {
      const value = String(key || '').trim().toUpperCase();
      if (!KEY_SHAPE.test(value)) return fail('INVALID_KEY', 'Keys look like ALTR-XXXX-XXXX-XXXX');
      if (value === 'ALTR-0000-0000-0000') return fail('KEY_REJECTED', 'The license server rejected this key');
      return wait().then(() => {
        license.state = 'pro';
        license.plan = { name: 'Pro', expiresAt: null, devices: 1, maxDevices: 3 };
        return clone({ state: license.state });
      });
    },
    signOut: () => {
      license.state = 'free';
      license.plan = { name: 'Free', expiresAt: null, devices: 0, maxDevices: 1 };
      return true;
    }
  };

  // ---------- RecoveryService ----------
  const recovery = { enabled: true, stallSeconds: 300, interval: 15, crashRestart: true, disconnectDialog: true };
  const RECOVERY_RANGES = { stallSeconds: [30, 3600], interval: [5, 120] };
  let recoveryEvents = [
    { time: Date.now() - 600000, name: 'activity_lost', detail: 'display 2 · Roblox' },
    { time: Date.now() - 540000, name: 'activity_repair', detail: 'restart queued' },
    { time: Date.now() - 300000, name: 'stall_suspected', detail: 'screen unchanged 90 s' }
  ];

  const RecoveryService = {
    settings: () => clone(recovery),
    set: (key, value) => {
      if (!(key in recovery)) return fail('UNKNOWN_KEY', 'No recovery setting ' + key);
      const range = RECOVERY_RANGES[key];
      if (range) {
        const n = Number(value);
        if (!Number.isInteger(n) || n < range[0] || n > range[1]) return fail('INVALID_VALUE', key + ' must be ' + range[0] + '-' + range[1]);
        recovery[key] = n;
      } else {
        if (typeof value !== 'boolean') return fail('INVALID_VALUE', key + ' must be on or off');
        recovery[key] = value;
      }
      return true;
    },
    events: () => wait().then(() => clone(recoveryEvents)),
    push: (name, detail) => {
      recoveryEvents.unshift({ time: Date.now(), name: String(name), detail: String(detail || '') });
      if (recoveryEvents.length > 200) recoveryEvents.length = 200;
      return true;
    }
  };

  // ---------- CookieStore ----------
  let cookies = [];
  let cookieSeq = 1;
  const CookieStore = {
    list: () => wait().then(() => cookies.map((c) => ({
      id: c.id,
      label: 'Cookie ' + c.id.slice(3),
      masked: '••••' + c.value.slice(-4),
      pkg: c.pkg,
      userId: c.userId
    }))),
    add: (blob) => {
      const value = String(blob || '').trim();
      if (!value.includes('.ROBLOSECURITY=') || value.length <= 40) return fail('INVALID_COOKIE', 'Paste a .ROBLOSECURITY cookie');
      const id = 'ck-' + cookieSeq++;
      cookies.unshift({ id, value, pkg: null, userId: null });
      return clone({ id });
    },
    assign: (pkg, userId, id) => {
      const cookie = cookies.find((c) => c.id === id);
      if (!cookie) return fail('NOT_FOUND', 'No cookie ' + id);
      const app = findApp(pkg);
      if (!app) return fail('APP_NOT_FOUND', 'No installed app ' + pkg);
      if (!app.spaces.some((s) => s.userId === userId)) return fail('USER_NOT_FOUND', 'No space ' + userId);
      cookie.pkg = pkg;
      cookie.userId = userId;
      return true;
    },
    remove: (id) => {
      const next = cookies.filter((c) => c.id !== id);
      if (next.length === cookies.length) return fail('NOT_FOUND', 'No cookie ' + id);
      cookies = next;
      return true;
    },
    exportBackup: () => JSON.stringify({ v: 1, ids: cookies.map((c) => c.id) }),
    importBackup: (text) => {
      let data = null;
      try { data = JSON.parse(text); } catch (err) { data = null; }
      if (!data || data.v !== 1 || !Array.isArray(data.ids)) return fail('INVALID_BACKUP', 'Not a cookie backup');
      return wait().then(() => cookies.filter((c) => data.ids.includes(c.id)).length);
    }
  };

  // ---------- BackupService ----------
  let backups = [
    { id: 'bk-1', name: 'Chrome + work', date: '2026-12-20', sizeKB: 184 },
    { id: 'bk-2', name: 'All apps', date: '2026-12-18', sizeKB: 512 }
  ];
  let backupSeq = 3;
  const BackupService = {
    list: () => wait().then(() => clone(backups)),
    create: () => wait().then(() => {
      const item = {
        id: 'bk-' + backupSeq,
        name: 'Backup ' + backupSeq,
        date: new Date().toISOString().slice(0, 10),
        sizeKB: 120 + Math.round(Math.random() * 400)
      };
      backupSeq += 1;
      backups.unshift(item);
      return clone(item);
    }),
    restore: (id) => {
      if (!backups.some((b) => b.id === id)) return fail('NOT_FOUND', 'No backup ' + id);
      return wait().then(() => true);
    }
  };

  // ---------- DiscordAlerts ----------
  const discord = { webhook: '', groups: { crashes: true, recovery: true, network: false, launch: true } };
  const WEBHOOK_SHAPE = /^https:\/\/(?:discord\.com|discordapp\.com)\/api\/(?:v\d+\/)?webhooks\/\d+\/[\w-]+$/;
  const DiscordAlerts = {
    config: () => clone(discord),
    setWebhook: (url) => {
      const value = String(url || '').trim();
      if (!WEBHOOK_SHAPE.test(value)) return fail('INVALID_WEBHOOK', 'Paste a Discord webhook URL (https://discord.com/api/webhooks/<id>/<token>)');
      discord.webhook = value;
      return true;
    },
    toggle: (group, on) => {
      if (!(group in discord.groups)) return fail('UNKNOWN_GROUP', 'No alert group ' + group);
      discord.groups[group] = Boolean(on);
      return true;
    },
    test: () => {
      if (!discord.webhook) return fail('NO_WEBHOOK', 'Save a webhook first');
      return wait().then(() => true);
    }
  };

  // ---------- UpdateService ----------
  const UPDATE_NOTES = [
    'Controls: pairing remembers the last port',
    'Recovery: stall detection waits 90 s before a repair',
    'Cookies: bulk paste assigns to the active space',
    'Sessions: stop is confirmed before the row disappears'
  ];
  const UpdateService = {
    version: () => '1.5.67',
    requiredMinimum: () => '1.5.0',
    check: () => wait().then(() => null),
    notes: () => clone(UPDATE_NOTES)
  };

  // ---------- LocationService ----------
  let locationEnabled = false;
  const locationSpoof = new Set();
  const LocationService = {
    settings: () => ({ enabled: locationEnabled }),
    set: (enabled) => {
      locationEnabled = Boolean(enabled);
      return true;
    },
    apps: () => apps
      .filter((app) => app.spaces.length > 0)
      .map((app) => ({ pkg: app.packageName, label: app.label, spoofed: locationSpoof.has(app.packageName) })),
    toggle: (pkg) => {
      if (!findApp(pkg)) return fail('APP_NOT_FOUND', 'No installed app ' + pkg);
      if (locationSpoof.has(pkg)) locationSpoof.delete(pkg);
      else locationSpoof.add(pkg);
      return true;
    }
  };

  // ---------- Diagnostics ----------
  const Diagnostics = {
    device: () => clone({ model: 'Pixel 7a', android: '14', cores: device.cores, totalRamGB: device.totalRamGB, freeRamGB: device.freeRamGB }),
    log: () => [
      'boot · mock engine',
      'controls · ' + controls.state + (controls.method ? ' · ' + controls.method : ''),
      'recovery · ' + (recovery.enabled ? 'enabled' : 'off'),
      'license · ' + license.state,
      'webhook · ' + (discord.webhook ? 'set' : 'not set')
    ]
  };

  // ---------- TaskManager ----------
  const TaskManager = {
    tasks: () => apps
      .filter((app) => app.running)
      .map((app) => ({ key: app.packageName, label: app.label, pkg: app.packageName, ramMB: app.ramMB })),
    kill: (key) => {
      const app = findApp(key);
      if (!app || !app.running) return fail('NOT_FOUND', 'No running task ' + key);
      app.running = false;
      app.displayId = 0;
      app.ramMB = 0;
      return true;
    }
  };

  // ---------- PluginStore ----------
  const plugins = [
    { id: 'controls', name: 'Controls helper', desc: 'adb pairing and input bridging', installed: false },
    { id: 'recovery', name: 'Recovery pack', desc: 'stall detection and restart rules', installed: true },
    { id: 'cookies', name: 'Cookie vault', desc: 'encrypted cookie backups', installed: false }
  ];
  const PluginStore = {
    list: () => wait().then(() => clone(plugins)),
    install: (id) => {
      const plugin = plugins.find((p) => p.id === id);
      if (!plugin) return fail('NOT_FOUND', 'No plugin ' + id);
      plugin.installed = true;
      return true;
    }
  };

  // small drift so the RAM figure moves like a real device
  setInterval(() => {
    device.freeRamGB = Math.max(0.35, Math.min(1.6, device.freeRamGB + (Math.random() - 0.5) * 0.06));
  }, 4000);

  return {
    VirtualCore,
    VActivityManager,
    VUserManager,
    ActiveDisplayService,
    ControlsGateway,
    LicenseGateway,
    RecoveryService,
    CookieStore,
    BackupService,
    DiscordAlerts,
    UpdateService,
    LocationService,
    Diagnostics,
    TaskManager,
    PluginStore,
    device: () => clone(device),
    ramUsedMB
  };
})();
