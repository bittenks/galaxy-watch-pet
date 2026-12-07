'use strict';
/**
 * ADB over Wi-Fi: discovery (mDNS), pairing, connection, device info,
 * automatic reconnection and installation of the pet app.
 */
const { EventEmitter } = require('events');
const tools = require('./tools');
const { run } = require('./util');

const HOST_RE = /^(?:\d{1,3}(?:\.\d{1,3}){3}|\[[0-9a-fA-F:]+\]|[a-zA-Z0-9.-]+)$/;

function validateEndpoint(host, port) {
  host = String(host || '').trim();
  port = Number(port);
  if (!HOST_RE.test(host)) throw new Error('Endereço IP inválido.');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Porta inválida.');
  return `${host}:${port}`;
}

/** Maps the Android API level to the Wear OS release and max WFF version. */
function wearOsFromSdk(sdk) {
  const map = {
    30: ['Wear OS 3', 0], 33: ['Wear OS 4', 1], 34: ['Wear OS 5', 2], 35: ['Wear OS 5.1', 3], 36: ['Wear OS 6', 4],
  };
  if (sdk >= 37) return { wearOs: 'Wear OS 6+', wff: 4 };
  const e = map[sdk] || (sdk > 30 && sdk < 33 ? ['Wear OS 3', 0] : ['Desconhecido', 0]);
  return { wearOs: e[0], wff: e[1] };
}

class AdbManager extends EventEmitter {
  constructor(store, log) {
    super();
    this.store = store;
    this.log = log;
    this.adb = null;
    this.device = null; // { serial, model, ... }
    this.state = 'disconnected'; // disconnected | connecting | connected
    this.watchTimer = null;
    this.reconnecting = false;
    this.failures = 0;
  }

  async init() {
    this.adb = await tools.ensureAdb({ log: this.log });
    this.log(`ADB: ${this.adb}`);
    const v = await this.exec(['version']);
    this.log(v.stdout.split(/\r?\n/).slice(0, 2).join(' | '));
    await this.exec(['start-server']);
    const mdns = await this.exec(['mdns', 'check']);
    this.log(`mDNS: ${(mdns.stdout || mdns.stderr).trim().split(/\r?\n/)[0]}`);
  }

  exec(args, opts = {}) {
    return run(this.adb, args, { timeout: opts.timeout || 30000, ...opts });
  }

  setState(state, extra = {}) {
    this.state = state;
    this.emit('status', { state, device: this.device, ...extra });
  }

  async devices() {
    const r = await this.exec(['devices', '-l']);
    return r.stdout.split(/\r?\n/).slice(1)
      .map((l) => l.trim()).filter(Boolean)
      .map((l) => {
        const [serial, status, ...rest] = l.split(/\s+/);
        const props = Object.fromEntries(rest.map((p) => p.split(':')).filter((p) => p.length === 2));
        return { serial, status, ...props };
      });
  }

  /** Lists Wireless debugging services announced on the LAN (adb mdns services). */
  async discover() {
    const r = await this.exec(['mdns', 'services'], { timeout: 15000 });
    const out = [];
    for (const line of r.stdout.split(/\r?\n/)) {
      const m = line.trim().match(/^(\S+)\s+(_adb[-\w]*\._tcp)\.?\s+(\S+):(\d+)$/);
      if (!m) continue;
      out.push({
        name: m[1],
        type: m[2].includes('pairing') ? 'pairing' : m[2].includes('tls-connect') ? 'connect' : 'legacy',
        host: m[3],
        port: Number(m[4]),
      });
    }
    return out;
  }

  async pair(host, port, code) {
    const ep = validateEndpoint(host, port);
    code = String(code || '').trim();
    if (!/^\d{6}$/.test(code)) throw new Error('O código de pareamento deve ter 6 dígitos.');
    this.log(`Pareando com ${ep}...`);
    // The pairing code is passed only to adb and never stored or logged.
    const r = await this.exec(['pair', ep, code], { timeout: 30000 });
    let out = (r.stdout + r.stderr).trim();
    if (!/Successfully paired/i.test(out)) {
      // The watch regenerates the pairing port when the dialog reopens; retry on the one announced via mDNS.
      const svc = (await this.discover().catch(() => []))
        .find((s) => s.type === 'pairing' && s.host === String(host).trim() && s.port !== Number(port));
      if (svc) {
        this.log(`A porta de pareamento mudou para ${svc.port}. Tentando novamente...`);
        const r2 = await this.exec(['pair', `${svc.host}:${svc.port}`, code], { timeout: 30000 });
        out = (r2.stdout + r2.stderr).trim();
      }
    }
    if (!/Successfully paired/i.test(out)) throw new Error(`Falha no pareamento: ${out || 'sem resposta'}`);
    this.log('Pareamento concluído.');
    const guid = (out.match(/guid=([\w-]+)/) || [])[1];
    this.store.set('connection', { ...(this.store.get('connection') || {}), host: String(host).trim(), pairedGuid: guid || null });
    return out;
  }

  async connect(host, port, { quiet = false } = {}) {
    const ep = validateEndpoint(host, port);
    if (!quiet) this.log(`Conectando a ${ep}...`);
    this.setState('connecting');
    // A stale "offline" entry makes adb answer "already connected" without reconnecting.
    const stale = (await this.devices()).find((d) => d.serial === ep && d.status !== 'device');
    if (stale) await this.exec(['disconnect', ep]).catch(() => {});
    const r = await this.exec(['connect', ep], { timeout: 20000 });
    const out = (r.stdout + r.stderr).trim();
    if (!/connected to|already connected/i.test(out)) {
      this.setState('disconnected');
      throw new Error(`Falha na conexão: ${out || 'sem resposta'}`);
    }
    await this.refresh(ep);
    if (!this.device) throw new Error(`O dispositivo ${ep} não respondeu (verifique se a depuração foi autorizada no relógio).`);
    return this.device;
  }

  async disconnect() {
    if (this.device) await this.exec(['disconnect', this.device.serial]).catch(() => {});
    this.device = null;
    this.setState('disconnected');
  }

  async getprop(serial, name) {
    const r = await this.exec(['-s', serial, 'shell', 'getprop', name], { timeout: 10000 });
    return r.stdout.trim();
  }

  async deviceInfo(serial) {
    const props = ['ro.product.model', 'ro.product.manufacturer', 'ro.product.name', 'ro.product.device',
      'ro.build.version.release', 'ro.build.version.sdk', 'ro.build.display.id', 'ro.build.characteristics',
      'ro.build.version.oneui'];
    const r = await this.exec(['-s', serial, 'shell', props.map((p) => `echo "$(getprop ${p})"`).join(';')], { timeout: 15000 });
    const vals = r.stdout.split(/\r?\n/);
    const p = Object.fromEntries(props.map((k, i) => [k, (vals[i] || '').trim()]));
    const size = await this.exec(['-s', serial, 'shell', 'wm', 'size'], { timeout: 10000 });
    const dens = await this.exec(['-s', serial, 'shell', 'wm', 'density'], { timeout: 10000 });
    const sizes = [...size.stdout.matchAll(/(\d+)x(\d+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
    const [w, h] = sizes[sizes.length - 1] || [0, 0]; // override size wins if present
    // Google ships com.google.wear.watchface.runtime; Samsung ships its own com.samsung.wear.watchface.runtime.
    let runtimeVersion = null;
    for (const pkgName of ['com.samsung.wear.watchface.runtime', 'com.google.wear.watchface.runtime']) {
      const rt = await this.exec(['-s', serial, 'shell', 'dumpsys', 'package', pkgName], { timeout: 15000 });
      runtimeVersion = (rt.stdout.match(/versionName=(\S+)/) || [])[1] || null;
      if (runtimeVersion) break;
    }
    const sdk = Number(p['ro.build.version.sdk']) || 0;
    const w8 = wearOsFromSdk(sdk);
    const oneui = p['ro.build.version.oneui'] ? (Number(p['ro.build.version.oneui']) / 10000).toFixed(1).replace(/\.0$/, '') : null;
    return {
      serial,
      model: p['ro.product.model'],
      manufacturer: p['ro.product.manufacturer'],
      device: p['ro.product.device'],
      android: p['ro.build.version.release'],
      sdk,
      build: p['ro.build.display.id'],
      isWatch: /watch/.test(p['ro.build.characteristics']),
      oneUi: oneui,
      wearOs: w8.wearOs,
      wffMax: w8.wff,
      wffRuntime: runtimeVersion,
      width: w,
      height: h,
      density: Number((dens.stdout.match(/(\d+)\s*$/m) || [])[1]) || null,
    };
  }

  /** Picks the active device (prefers the given serial / saved one / any watch). */
  async refresh(preferSerial) {
    const list = (await this.devices()).filter((d) => d.status === 'device');
    const saved = this.store.get('connection') || {};
    const pick = list.find((d) => d.serial === preferSerial)
      || list.find((d) => d.serial === (this.device && this.device.serial))
      || list.find((d) => saved.lastSerial && d.serial === saved.lastSerial)
      || list.find((d) => saved.mdnsName && d.serial.startsWith(saved.mdnsName))
      || list[0];
    if (!pick) {
      if (this.device) this.log('Conexão com o relógio perdida.');
      this.device = null;
      this.setState('disconnected');
      return null;
    }
    if (!this.device || this.device.serial !== pick.serial) {
      const info = await this.deviceInfo(pick.serial);
      this.device = info;
      this.log(`Conectado: ${info.manufacturer} ${info.model} | Android ${info.android} (API ${info.sdk}) | ${info.wearOs}` +
        `${info.oneUi ? ` | One UI ${info.oneUi} Watch` : ''} | ${info.width}x${info.height}`);
      if (!info.isWatch) this.log('Aviso: o dispositivo conectado não se identifica como relógio.');
      const conn = { ...(this.store.get('connection') || {}), lastSerial: pick.serial, model: info.model };
      const m = pick.serial.match(/^(.+):(\d+)$/);
      if (m) { conn.host = m[1]; conn.port = Number(m[2]); }
      if (/^adb-/.test(pick.serial)) conn.mdnsName = pick.serial.split('.')[0];
      this.store.set('connection', conn);
    }
    this.setState('connected');
    return this.device;
  }

  /**
   * Tries saved endpoint first; if the watch changed its port (common after
   * Wi-Fi debugging restarts), looks it up again through mDNS.
   */
  async reconnect() {
    if (this.reconnecting) return null;
    this.reconnecting = true;
    try {
      const existing = await this.refresh();
      if (existing) return existing;
      const saved = this.store.get('connection') || {};
      if (saved.host && saved.port) {
        try {
          return await this.connect(saved.host, saved.port, { quiet: true });
        } catch (_) { /* fall through to mDNS */ }
      }
      const services = await this.discover().catch(() => []);
      const svc = services.find((s) => s.type === 'connect' && saved.mdnsName && s.name.startsWith(saved.mdnsName))
        || services.find((s) => s.type === 'connect' && saved.host && s.host === saved.host)
        || services.find((s) => s.type === 'legacy' && saved.host && s.host === saved.host);
      if (svc) {
        this.log(`Relógio encontrado via mDNS em ${svc.host}:${svc.port}. Reconectando...`);
        return await this.connect(svc.host, svc.port, { quiet: true });
      }
      this.setState('disconnected');
      return null;
    } catch (err) {
      this.setState('disconnected');
      return null;
    } finally {
      this.reconnecting = false;
    }
  }

  /** Polls the connection and reconnects with backoff. */
  startWatchdog() {
    const tick = async () => {
      try {
        const dev = await this.refresh();
        if (!dev && (this.store.get('settings') || {}).autoReconnect !== false) {
          const r = await this.reconnect();
          this.failures = r ? 0 : Math.min(this.failures + 1, 6);
        } else {
          this.failures = 0;
        }
      } catch (_) { /* keep polling */ }
      const delay = this.state === 'connected' ? 5000 : 5000 * Math.min(2 ** this.failures, 12);
      this.watchTimer = setTimeout(tick, delay);
    };
    tick();
  }

  stopWatchdog() {
    if (this.watchTimer) clearTimeout(this.watchTimer);
  }

  /**
   * Installs or updates the pet app keeping its data (adb install -r).
   * Uninstalling deletes the pet, so a signature mismatch is only resolved that way when the user asked for a reset.
   */
  async installPet(apk, pkg, activity, { reset = false } = {}) {
    if (!this.device) throw new Error('Nenhum relógio conectado.');
    const serial = this.device.serial;
    const sh = (args, timeout = 30000) => this.exec(['-s', serial, 'shell', ...args], { timeout });
    this.log(`Instalando ${pkg} em ${this.device.model}...`);
    let r = await this.exec(['-s', serial, 'install', '-r', apk], { timeout: 300000 });
    let out = (r.stdout + r.stderr).trim();
    if (/INSTALL_FAILED_UPDATE_INCOMPATIBLE|INSTALL_FAILED_VERSION_DOWNGRADE/.test(out)) {
      if (!reset) {
        throw new Error('O bichinho que está no relógio foi assinado com outra chave (outro computador ou chave recriada). '
          + 'Marque "Recomeçar do ovo" para substituir. O bichinho atual será apagado.');
      }
      this.log('Assinatura diferente da versão instalada. Removendo a versão antiga...');
      await this.exec(['-s', serial, 'uninstall', pkg], { timeout: 60000 });
      r = await this.exec(['-s', serial, 'install', apk], { timeout: 300000 });
      out = (r.stdout + r.stderr).trim();
    }
    if (!/Success/.test(out)) throw new Error(`Falha na instalação: ${out}`);
    this.log('App instalado.');
    if (reset) {
      const c = await sh(['pm', 'clear', pkg]);
      if (/Success/.test(c.stdout)) this.log('Dados apagados: o bichinho recomeça do ovo.');
    }
    if (this.device.sdk >= 33) {
      const g = await sh(['pm', 'grant', pkg, 'android.permission.POST_NOTIFICATIONS']).catch(() => null);
      if (g && g.code === 0) this.log('Permissão de notificações concedida.');
    }
    const t = await sh(['date', '+%s']).catch(() => null);
    this.launchedAt = t ? t.stdout.trim() : null;
    const s = await sh(['am', 'start', '-n', `${pkg}/${activity}`]).catch(() => null);
    if (s && /Error/i.test(s.stdout + s.stderr)) this.log(`Não foi possível abrir o app: ${(s.stdout + s.stderr).trim()}`, 'warn');
    else this.log('App aberto no relógio.');
  }

  /** Crash lines of the given package since the last launch (empty when it started fine). */
  async crashLog(pkg) {
    if (!this.device) return '';
    const since = /^\d+$/.test(this.launchedAt || '') ? ['-t', `${this.launchedAt}.000`] : ['-t', '300'];
    const r = await this.exec(['-s', this.device.serial, 'logcat', '-d', ...since, 'AndroidRuntime:E', '*:S'], { timeout: 15000 })
      .catch(() => null);
    if (!r || !r.stdout.includes(pkg)) return '';
    return r.stdout.split(/\r?\n/).filter((l) => /AndroidRuntime/.test(l)).slice(0, 30).join('\n');
  }
}
module.exports = { AdbManager, validateEndpoint, wearOsFromSdk };
