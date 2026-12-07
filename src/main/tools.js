'use strict';
/**
 * Locates (or downloads) every external tool the app needs:
 *  - Android Platform Tools (adb)
 *  - Android build-tools (aapt2, zipalign, apksigner) + android.jar
 *  - Java runtime (apksigner, keytool)
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const { run, rmrf } = require('./util');

const LOCAL = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
// Same folder as Galaxy Watch Live Wallpaper, so both apps share the ~200 MB of downloaded tools.
const TOOLS_DIR = path.join(LOCAL, 'GalaxyWatchLiveWallpaper', 'tools');
const REPO = 'https://dl.google.com/android/repository/';

const cache = {};

function sdkRoots() {
  const roots = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    path.join(LOCAL, 'Android', 'Sdk'),
    path.join(TOOLS_DIR, 'android-sdk'),
  ].filter(Boolean);
  return [...new Set(roots)].filter((r) => fs.existsSync(r));
}

function whereSync(exe) {
  const dirs = (process.env.PATH || '').split(path.delimiter);
  for (const d of dirs) {
    const p = path.join(d.replace(/"/g, ''), exe);
    if (d && fs.existsSync(p)) return p;
  }
  return null;
}

const cmpVer = (a, b) => {
  const pa = a.split(/[.\-_]/).map((x) => parseInt(x, 10) || 0);
  const pb = b.split(/[.\-_]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
};

async function download(url, dest, { log, onProgress, sha1, sha256 } = {}) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  log && log(`Baixando ${url}`);
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`Falha no download (${res.status}) de ${url}`);
  const total = Number(res.headers.get('content-length')) || 0;
  let received = 0;
  const hash1 = crypto.createHash('sha1');
  const hash256 = crypto.createHash('sha256');
  const tmp = dest + '.part';
  const body = Readable.fromWeb(res.body);
  body.on('data', (chunk) => {
    received += chunk.length;
    hash1.update(chunk);
    hash256.update(chunk);
    if (onProgress && total) onProgress(received / total);
  });
  await pipeline(body, fs.createWriteStream(tmp));
  const h1 = hash1.digest('hex');
  const h256 = hash256.digest('hex');
  if (sha1 && sha1.toLowerCase() !== h1) { rmrf(tmp); throw new Error(`Checksum SHA-1 inválido para ${url}`); }
  if (sha256 && sha256.toLowerCase() !== h256) { rmrf(tmp); throw new Error(`Checksum SHA-256 inválido para ${url}`); }
  fs.renameSync(tmp, dest);
  return dest;
}

async function extractZip(zip, destDir, log) {
  fs.mkdirSync(destDir, { recursive: true });
  log && log(`Extraindo ${path.basename(zip)}...`);
  let r = await run('tar.exe', ['-xf', zip, '-C', destDir]).catch(() => ({ code: -1 }));
  if (r.code !== 0) {
    r = await run('powershell.exe', ['-NoProfile', '-Command',
      'Expand-Archive -LiteralPath $env:GW_ZIP -DestinationPath $env:GW_DEST -Force'], {
      env: { ...process.env, GW_ZIP: zip, GW_DEST: destDir },
    });
    if (r.code !== 0) throw new Error(`Falha ao extrair ${zip}: ${r.stderr}`);
  }
}

/* ------------------------------------------------------------------ */
/* Android SDK repository (official Google manifest)                   */
/* ------------------------------------------------------------------ */
let repoXml = null;
async function repoPackages() {
  if (!repoXml) {
    const res = await fetch(REPO + 'repository2-3.xml');
    if (!res.ok) throw new Error('Não foi possível ler o repositório do Android SDK.');
    repoXml = await res.text();
  }
  const pkgs = [];
  const re = /<remotePackage path="([^"]+)">([\s\S]*?)<\/remotePackage>/g;
  let m;
  while ((m = re.exec(repoXml))) {
    const body = m[2];
    const channel = (body.match(/<channelRef ref="([^"]+)"/) || [])[1] || 'channel-0';
    const archives = [];
    const ar = /<archive>([\s\S]*?)<\/archive>/g;
    let a;
    while ((a = ar.exec(body))) {
      const complete = (a[1].match(/<complete>([\s\S]*?)<\/complete>/) || [])[1] || '';
      archives.push({
        url: (complete.match(/<url>([^<]+)<\/url>/) || [])[1],
        sha1: (complete.match(/<checksum[^>]*>([^<]+)<\/checksum>/) || [])[1],
        hostOs: (a[1].match(/<host-os>([^<]+)<\/host-os>/) || [])[1] || null,
      });
    }
    pkgs.push({ path: m[1], channel, archives });
  }
  return pkgs;
}

async function installFromRepo(prefix, { log, onProgress, filter } = {}) {
  const pkgs = (await repoPackages())
    .filter((p) => p.path.startsWith(prefix) && p.channel === 'channel-0')
    .filter((p) => (filter ? filter(p) : true))
    .sort((a, b) => cmpVer(b.path.split(';')[1].replace(/\D+/g, '.'), a.path.split(';')[1].replace(/\D+/g, '.')));
  for (const p of pkgs) {
    const arch = p.archives.find((x) => x.hostOs === 'windows') || p.archives.find((x) => !x.hostOs);
    if (!arch || !arch.url) continue;
    const zip = path.join(TOOLS_DIR, 'downloads', arch.url);
    await download(REPO + arch.url, zip, { log, onProgress, sha1: arch.sha1 });
    const dest = path.join(TOOLS_DIR, 'android-sdk', p.path.split(';')[0], p.path.split(';')[1]);
    const tmp = dest + '.tmp';
    rmrf(tmp);
    await extractZip(zip, tmp, log);
    // Archives contain a single top-level folder; flatten it.
    const entries = fs.readdirSync(tmp);
    const inner = entries.length === 1 ? path.join(tmp, entries[0]) : tmp;
    rmrf(dest);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.renameSync(inner, dest);
    rmrf(tmp);
    rmrf(zip);
    return dest;
  }
  throw new Error(`Pacote ${prefix} não encontrado no repositório oficial.`);
}

/* ------------------------------------------------------------------ */
/* ADB                                                                  */
/* ------------------------------------------------------------------ */
function findAdb() {
  for (const r of sdkRoots()) {
    const p = path.join(r, 'platform-tools', 'adb.exe');
    if (fs.existsSync(p)) return p;
  }
  const own = path.join(TOOLS_DIR, 'platform-tools', 'adb.exe');
  if (fs.existsSync(own)) return own;
  return whereSync('adb.exe');
}

async function ensureAdb(opts = {}) {
  if (cache.adb && fs.existsSync(cache.adb)) return cache.adb;
  let adb = findAdb();
  if (!adb) {
    opts.log && opts.log('Android Platform Tools não encontrado. Instalando a versão oficial...');
    const zip = path.join(TOOLS_DIR, 'downloads', 'platform-tools-latest-windows.zip');
    await download(REPO + 'platform-tools-latest-windows.zip', zip, opts);
    await extractZip(zip, TOOLS_DIR, opts.log);
    rmrf(zip);
    adb = path.join(TOOLS_DIR, 'platform-tools', 'adb.exe');
    if (!fs.existsSync(adb)) throw new Error('Falha ao instalar o Android Platform Tools.');
  }
  cache.adb = adb;
  return adb;
}

/* ------------------------------------------------------------------ */
/* Build tools + android.jar                                           */
/* ------------------------------------------------------------------ */
function findBuildTools() {
  const found = [];
  for (const r of sdkRoots()) {
    const bt = path.join(r, 'build-tools');
    if (!fs.existsSync(bt)) continue;
    for (const v of fs.readdirSync(bt)) {
      const dir = path.join(bt, v);
      const aapt2 = path.join(dir, 'aapt2.exe');
      const zipalign = path.join(dir, 'zipalign.exe');
      const apksigner = path.join(dir, 'lib', 'apksigner.jar');
      if ([aapt2, zipalign, apksigner].every((f) => fs.existsSync(f)) && /^\d/.test(v)) {
        found.push({ version: v, dir, aapt2, zipalign, apksigner });
      }
    }
  }
  found.sort((a, b) => cmpVer(b.version, a.version));
  return found[0] || null;
}

function findAndroidJar() {
  const found = [];
  for (const r of sdkRoots()) {
    const pl = path.join(r, 'platforms');
    if (!fs.existsSync(pl)) continue;
    for (const v of fs.readdirSync(pl)) {
      const m = v.match(/^android-(\d+)(?:\.(\d+))?$/);
      const jar = path.join(pl, v, 'android.jar');
      if (m && fs.existsSync(jar)) found.push({ api: Number(m[1]) + (Number(m[2] || 0) / 10), jar });
    }
  }
  found.sort((a, b) => b.api - a.api);
  // API 33+ is required to link the <property> tag used by WFF.
  return found.find((f) => f.api >= 33) || null;
}

async function ensureBuildTools(opts = {}) {
  if (!cache.bt) {
    let bt = findBuildTools();
    if (!bt) {
      opts.log && opts.log('Android build-tools não encontrado. Instalando...');
      await installFromRepo('build-tools;', opts);
      bt = findBuildTools();
      if (!bt) throw new Error('Falha ao instalar o Android build-tools.');
    }
    cache.bt = bt;
  }
  if (!cache.androidJar) {
    let pj = findAndroidJar();
    if (!pj) {
      opts.log && opts.log('Plataforma Android (android.jar) não encontrada. Instalando...');
      await installFromRepo('platforms;android-', {
        ...opts,
        filter: (p) => /^platforms;android-\d+$/.test(p.path),
      });
      pj = findAndroidJar();
      if (!pj) throw new Error('Falha ao instalar a plataforma Android.');
    }
    cache.androidJar = pj.jar;
  }
  return { ...cache.bt, androidJar: cache.androidJar };
}

/* ------------------------------------------------------------------ */
/* Java                                                                */
/* ------------------------------------------------------------------ */
async function javaVersion(javaExe) {
  try {
    const r = await run(javaExe, ['-version'], { timeout: 15000 });
    const out = r.stderr + r.stdout;
    const m = out.match(/version "([^"]+)"/);
    if (!m) return 0;
    const v = m[1];
    return v.startsWith('1.') ? Number(v.split('.')[1]) : parseInt(v, 10);
  } catch (_) {
    return 0;
  }
}

async function ensureJava(opts = {}) {
  if (cache.java) return cache.java;
  const pf = process.env.ProgramFiles || 'C:\\Program Files';
  const candidates = [
    process.env.JAVA_HOME && path.join(process.env.JAVA_HOME, 'bin', 'java.exe'),
    path.join(pf, 'Android', 'Android Studio', 'jbr', 'bin', 'java.exe'),
    path.join(LOCAL, 'Programs', 'Android Studio', 'jbr', 'bin', 'java.exe'),
    path.join(TOOLS_DIR, 'jre', 'bin', 'java.exe'),
    whereSync('java.exe'),
  ].filter((p) => p && fs.existsSync(p));
  let best = null;
  for (const c of [...new Set(candidates)]) {
    const v = await javaVersion(c);
    if (v && (!best || v > best.version)) best = { java: c, version: v };
  }
  // The WFF validator requires Java 17+; apksigner works with Java 8+.
  if (!best || best.version < 17) {
    try {
      opts.log && opts.log('Java 17+ não encontrado. Instalando Eclipse Temurin JRE 21...');
      const info = await (await fetch('https://api.adoptium.net/v3/assets/latest/21/hotspot?os=windows&architecture=x64&image_type=jre&vendor=eclipse')).json();
      const pkg = info[0].binary.package;
      const zip = path.join(TOOLS_DIR, 'downloads', pkg.name);
      await download(pkg.link, zip, { ...opts, sha256: pkg.checksum });
      const tmp = path.join(TOOLS_DIR, 'jre.tmp');
      rmrf(tmp);
      await extractZip(zip, tmp, opts.log);
      const inner = path.join(tmp, fs.readdirSync(tmp)[0]);
      rmrf(path.join(TOOLS_DIR, 'jre'));
      fs.renameSync(inner, path.join(TOOLS_DIR, 'jre'));
      rmrf(tmp);
      rmrf(zip);
      const j = path.join(TOOLS_DIR, 'jre', 'bin', 'java.exe');
      best = { java: j, version: await javaVersion(j) };
    } catch (err) {
      if (!best) throw new Error(`Java não encontrado e a instalação automática falhou: ${err.message}`);
      opts.log && opts.log(`Aviso: não foi possível instalar Java 17+ (${err.message}). Usando Java ${best.version}.`);
    }
  }
  const keytool = path.join(path.dirname(best.java), 'keytool.exe');
  cache.java = { ...best, keytool: fs.existsSync(keytool) ? keytool : null };
  return cache.java;
}

async function status() {
  const bt = findBuildTools();
  const jar = findAndroidJar();
  return {
    adb: findAdb(),
    buildTools: bt ? `${bt.version} (${bt.dir})` : null,
    androidJar: jar ? jar.jar : null,
    toolsDir: TOOLS_DIR,
  };
}

module.exports = {
  TOOLS_DIR,
  ensureAdb,
  ensureBuildTools,
  ensureJava,
  findBuildTools,
  findAndroidJar,
  status,
  download,
};
