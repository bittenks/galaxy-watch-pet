'use strict';
/**
 * Developer script: compiles watch-app/src (plain Java, Android framework only)
 * into assets/watch/classes.dex. The desktop app ships this prebuilt dex, so
 * end users never need a JDK; they only package resources around it.
 *
 * Requires a JDK 17+ (JAVA_HOME or Android Studio's bundled JBR) and the
 * Android build-tools (d8) + android.jar, found or downloaded by src/main/tools.js.
 * Usage: node scripts/build-watch.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const tools = require('../src/main/tools');
const { runChecked, rmrf } = require('../src/main/util');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'watch-app', 'src');
const OUT = path.join(ROOT, 'assets', 'watch');
const MIN_API = 30;

function listJava(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? listJava(p) : e.name.endsWith('.java') ? [p] : [];
  });
}

function sourcesHash() {
  const h = crypto.createHash('sha256');
  for (const f of listJava(SRC).sort()) {
    h.update(path.relative(SRC, f).replace(/\\/g, '/'));
    // Line endings are normalized so a CRLF checkout (git autocrlf) gives the same hash.
    h.update(fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  }
  return h.digest('hex');
}

function findJdk() {
  const pf = process.env.ProgramFiles || 'C:\\Program Files';
  const local = process.env.LOCALAPPDATA || '';
  const homes = [
    process.env.JAVA_HOME,
    path.join(pf, 'Android', 'Android Studio', 'jbr'),
    path.join(local, 'Programs', 'Android Studio', 'jbr'),
  ].filter(Boolean);
  for (const h of homes) {
    const javac = path.join(h, 'bin', 'javac.exe');
    // d8 needs Java 17+; skip JDK 8 installs that JAVA_HOME often points to.
    if (/jdk1\.8|1\.8\.0|jdk-?8([^\d]|$)/i.test(h)) continue;
    if (fs.existsSync(javac)) return { javac, java: path.join(h, 'bin', 'java.exe') };
  }
  return null;
}

async function main() {
  const log = (m) => console.log(m);
  const bt = await tools.ensureBuildTools({ log });
  const d8 = path.join(bt.dir, 'lib', 'd8.jar');
  if (!fs.existsSync(d8)) throw new Error(`d8.jar não encontrado em ${bt.dir}`);
  const jdk = findJdk();
  if (!jdk) throw new Error('JDK não encontrado. Instale o Android Studio ou defina JAVA_HOME para um JDK 17+.');

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'gwpet-dex-'));
  try {
    const classes = path.join(work, 'classes');
    fs.mkdirSync(classes);
    const files = listJava(SRC);
    log(`Compilando ${files.length} arquivos Java (${path.basename(path.dirname(path.dirname(jdk.javac)))})...`);
    await runChecked(jdk.javac, ['-encoding', 'UTF-8', '-source', '8', '-target', '8', '-Xlint:-options',
      '-bootclasspath', bt.androidJar, '-d', classes, ...files], { timeout: 180000 });

    const classFiles = [];
    (function walk(d) {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name.endsWith('.class')) classFiles.push(p);
      }
    })(classes);

    log('Convertendo para DEX (d8)...');
    const dexDir = path.join(work, 'dex');
    fs.mkdirSync(dexDir);
    await runChecked(jdk.java, ['-cp', d8, 'com.android.tools.r8.D8', '--release', '--min-api', String(MIN_API),
      '--lib', bt.androidJar, '--output', dexDir, ...classFiles], { timeout: 180000 });

    fs.mkdirSync(OUT, { recursive: true });
    fs.copyFileSync(path.join(dexDir, 'classes.dex'), path.join(OUT, 'classes.dex'));
    fs.writeFileSync(path.join(OUT, 'sources.sha256'), sourcesHash() + '\n');
    log(`OK: ${path.join(OUT, 'classes.dex')} (${fs.statSync(path.join(OUT, 'classes.dex')).size} bytes)`);
  } finally {
    rmrf(work);
  }
}

if (require.main === module) {
  main().catch((e) => {
    console.error('FALHOU:', e.message);
    process.exit(1);
  });
}

module.exports = { sourcesHash, MIN_API };
