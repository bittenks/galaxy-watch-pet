'use strict';
/**
 * Build test without a watch: checks the sprite data, confirms the prebuilt
 * classes.dex matches watch-app/src, builds one APK per species and inspects it.
 * Usage: node scripts/smoke-build.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const tools = require('../src/main/tools');
const { Builder, PACKAGE } = require('../src/main/builder');
const P = require('../src/shared/pet');
const { sourcesHash } = require('./build-watch');
const { runChecked } = require('../src/main/util');

const log = (m, level) => console.log(`${level === 'warn' ? '[aviso] ' : ''}${m}`);

function checkSprites() {
  const check = (name, rows, w, h) => {
    if (rows.length !== h) throw new Error(`${name}: ${rows.length} linhas (esperado ${h})`);
    rows.forEach((r, i) => {
      if (r.length !== w) throw new Error(`${name} linha ${i}: ${r.length} colunas (esperado ${w})`);
      for (const ch of r) if (ch !== '.' && !(ch in P.palette(P.DEFAULTS))) throw new Error(`${name}: cor desconhecida "${ch}"`);
    });
  };
  for (const s of P.SPECIES) {
    for (const [k, b] of Object.entries(s.stages)) {
      check(`${s.id}.${k}`, b.rows, 16, 16);
      const [fx, fy] = b.face;
      if (fx < 0 || fx + 9 > 16 || fy < 0 || fy + 5 > 16) throw new Error(`${s.id}.${k}: rosto fora da grade`);
    }
  }
  check('egg', P.EGG, 16, 16);
  check('ghost', P.GHOST, 16, 16);
  check('poop', P.POOP, 8, 8);
  for (const [k, f] of Object.entries(P.FACES)) check(`face.${k}`, f, 8, 5);
  console.log('Sprites OK.');
}

(async () => {
  checkSprites();
  const hashFile = path.join(__dirname, '..', 'assets', 'watch', 'sources.sha256');
  const saved = fs.existsSync(hashFile) ? fs.readFileSync(hashFile, 'utf8').trim() : '';
  if (saved !== sourcesHash()) throw new Error('classes.dex desatualizado em relação a watch-app/src. Rode "npm run build:watch".');
  console.log('classes.dex corresponde ao código-fonte.');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gwpet-smoke-'));
  const builder = new Builder({
    log,
    adb: { device: null },
    keyDir: path.join(tmp, 'keys'),
    getKeystorePassword: () => 'smoke-test-password',
    outputDir: path.join(tmp, 'out'),
  });
  const bt = await tools.ensureBuildTools({ log });
  for (const sp of P.SPECIES) {
    const state = {
      ...P.DEFAULTS, species: sp.id, name: `Teste "${sp.label}" & <ç>`,
      bodyColor: sp.colors.body, bellyColor: sp.colors.belly, accentColor: sp.colors.accent,
    };
    const r = await builder.build({ state, install: false }, (e) => process.stdout.write(`\r${Math.round(e.percent)}% ${e.message}`.padEnd(60)));
    console.log(`\n${sp.id}: ${r.apk} (${r.size} bytes)`);
    const badging = (await runChecked(bt.aapt2, ['dump', 'badging', r.apk])).stdout;
    if (!badging.includes(`package: name='${PACKAGE}'`)) throw new Error('Pacote errado no APK.');
    if (!/launchable-activity: name='com\.bittenks\.watchpet\.MainActivity'/.test(badging)) throw new Error('Activity principal ausente.');
    const list = (await runChecked(bt.aapt2, ['dump', 'resources', r.apk])).stdout;
    if (!/mipmap\/ic_launcher/.test(list)) throw new Error('Ícone ausente.');
    const files = (await runChecked('tar.exe', ['-tf', r.apk])).stdout.split(/\r?\n/);
    for (const f of ['classes.dex', 'assets/pet.json', 'AndroidManifest.xml', 'resources.arsc']) {
      if (!files.includes(f)) throw new Error(`${f} ausente no APK.`);
    }
  }
  console.log(`\nOK. Arquivos em ${tmp}`);
})().catch((e) => {
  console.error('\nFALHOU:', e.message);
  process.exit(1);
});
