'use strict';
const { app, BrowserWindow, ipcMain, shell, safeStorage, nativeTheme } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Store } = require('./store');
const { AdbManager } = require('./adb');
const { Builder } = require('./builder');
const tools = require('./tools');
const P = require('../shared/pet');

let win = null;
let store;
let adb;
let builder;
const logBuffer = [];
let logFile = null;

function log(message, level = 'info') {
  const entry = { time: new Date().toISOString(), level, message: String(message) };
  logBuffer.push(entry);
  if (logBuffer.length > 1000) logBuffer.shift();
  try { fs.appendFileSync(logFile, `${entry.time} [${level}] ${entry.message}\n`); } catch (_) { /* ignore */ }
  if (win && !win.isDestroyed()) win.webContents.send('log', entry);
}

/* ---------------- secrets (encrypted with Windows DPAPI via safeStorage) ---- */
async function keystorePassword() {
  const saved = store.get('signing');
  const available = await safeStorage.isAsyncEncryptionAvailable();
  if (saved && saved.enc && available) {
    try {
      const r = await safeStorage.decryptStringAsync(Buffer.from(saved.enc, 'base64'));
      if (r.shouldReEncrypt) store.set('signing', { enc: (await safeStorage.encryptStringAsync(r.result)).toString('base64') });
      return r.result;
    } catch (err) {
      log(`Chave de assinatura ilegível (${err.message}); uma nova será criada.`, 'warn');
    }
  }
  // A new password makes the old keystore unusable. Updating the pet then requires "Recomeçar do ovo".
  fs.rmSync(path.join(app.getPath('userData'), 'signing'), { recursive: true, force: true });
  const pass = crypto.randomBytes(24).toString('base64url');
  if (available) {
    store.set('signing', { enc: (await safeStorage.encryptStringAsync(pass)).toString('base64') });
  } else {
    log('Criptografia do Windows indisponível: a chave de assinatura não será lembrada entre sessões.', 'warn');
  }
  return pass;
}

/* ---------------- input validation (renderer -> main trust boundary) ------- */
const NUM = { sleepStart: [0, 23], sleepEnd: [0, 23], hatchSeconds: [10, 3600] };
const ENUM = { species: P.SPECIES.map((s) => s.id), difficulty: P.DIFFICULTY.map((d) => d.id) };
const COLORS = ['bodyColor', 'bellyColor', 'accentColor', 'background', 'uiAccent'];

function sanitizeState(input) {
  const s = { ...P.DEFAULTS };
  const src = input && typeof input === 'object' ? input : {};
  for (const [k, def] of Object.entries(P.DEFAULTS)) {
    const v = src[k];
    if (v === undefined || v === null) continue;
    if (NUM[k]) {
      const n = Math.round(Number(v));
      if (Number.isFinite(n)) s[k] = Math.min(NUM[k][1], Math.max(NUM[k][0], n));
    } else if (ENUM[k]) {
      if (ENUM[k].includes(String(v))) s[k] = String(v);
    } else if (COLORS.includes(k)) {
      if (/^#[0-9a-f]{6}$/i.test(String(v))) s[k] = String(v).toLowerCase();
    } else if (typeof def === 'boolean') {
      s[k] = Boolean(v);
    } else if (k === 'name') {
      s.name = String(v).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 14) || P.DEFAULTS.name;
    }
  }
  return s;
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function outputDir() {
  return path.join(app.getPath('documents'), 'Galaxy Watch Pet');
}

/* ---------------- IPC --------------------------------------------------------- */
function handle(channel, fn) {
  ipcMain.handle(channel, async (_e, ...args) => {
    try {
      return { ok: true, data: await fn(...args) };
    } catch (err) {
      log(err.message, 'error');
      return { ok: false, error: err.message };
    }
  });
}

function registerIpc() {
  handle('app:init', async () => ({
    defaults: P.DEFAULTS,
    state: sanitizeState({ ...P.DEFAULTS, ...(store.get('uiState') || {}) }),
    settings: { autoReconnect: true, ...(store.get('settings') || {}) },
    connection: store.get('connection') || {},
    logs: logBuffer,
    status: { state: adb.state, device: adb.device },
    outputDir: outputDir(),
    version: app.getVersion(),
  }));

  handle('state:save', async (state) => { store.set('uiState', sanitizeState(state)); });
  handle('settings:save', async (settings) => {
    store.set('settings', { autoReconnect: Boolean(settings && settings.autoReconnect) });
  });

  handle('adb:discover', async () => {
    const list = await adb.discover();
    log(list.length ? `Serviços ADB encontrados na rede: ${list.length}` : 'Nenhum serviço ADB encontrado via mDNS. Abra "Depuração sem fio" no relógio.');
    return list;
  });
  handle('adb:pair', async ({ host, port, code }) => adb.pair(host, port, code));
  handle('adb:connect', async ({ host, port }) => adb.connect(host, port));
  handle('adb:disconnect', async () => adb.disconnect());
  handle('adb:reconnect', async () => adb.reconnect());

  handle('build:start', async ({ state, install, reset }) => {
    const s = sanitizeState(state);
    store.set('uiState', s);
    return builder.build({ state: s, install: Boolean(install), reset: Boolean(reset) }, (p) => send('build:progress', p));
  });
  handle('shell:showApk', async (p) => {
    if (typeof p === 'string' && p.startsWith(outputDir()) && fs.existsSync(p)) shell.showItemInFolder(p);
  });
  handle('tools:status', async () => tools.status());
}

/* ---------------- window -------------------------------------------------------- */
function createWindow() {
  const [ww, wh] = (process.env.GWPET_WINDOW || '1380x900').split('x').map(Number);
  win = new BrowserWindow({
    width: ww || 1380,
    height: wh || 900,
    minWidth: 1120,
    minHeight: 720,
    backgroundColor: '#0a0b0f',
    title: 'Galaxy Watch Pet',
    icon: path.join(__dirname, '..', '..', 'assets', 'icon.png'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.removeMenu();
  win.once('ready-to-show', () => win.show());
  // Developer aid: GWPET_CAPTURE=<file.png> saves a screenshot of the window after a few seconds.
  if (process.env.GWPET_CAPTURE) {
    setTimeout(async () => {
      const img = await win.webContents.capturePage();
      fs.writeFileSync(process.env.GWPET_CAPTURE, img.toPNG());
      if (process.env.GWPET_CAPTURE_QUIT) app.quit();
    }, Number(process.env.GWPET_CAPTURE_DELAY || 4000));
  }
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });

  app.whenReady().then(async () => {
    nativeTheme.themeSource = 'dark';
    const userData = app.getPath('userData');
    fs.mkdirSync(path.join(userData, 'logs'), { recursive: true });
    logFile = path.join(userData, 'logs', 'app.log');
    store = new Store(userData);
    adb = new AdbManager(store, log);
    adb.on('status', (s) => send('adb:status', s));
    builder = new Builder({
      log,
      adb,
      keyDir: path.join(userData, 'signing'),
      getKeystorePassword: keystorePassword,
      outputDir: outputDir(),
    });
    registerIpc();
    createWindow();
    log(`Galaxy Watch Pet ${app.getVersion()} iniciado.`);
    try {
      await adb.init();
      adb.startWatchdog();
    } catch (err) {
      log(`Falha ao preparar o ADB: ${err.message}`, 'error');
    }
  });

  app.on('window-all-closed', () => {
    if (adb) adb.stopWatchdog();
    app.quit();
  });
}
