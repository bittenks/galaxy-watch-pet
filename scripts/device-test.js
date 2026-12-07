'use strict';
/**
 * Builds and installs the pet on the device already connected to adb (watch or emulator),
 * then installs again to check that an update keeps the pet's data.
 * Usage: node scripts/device-test.js [species]
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { AdbManager } = require('../src/main/adb');
const { Builder, PACKAGE } = require('../src/main/builder');
const P = require('../src/shared/pet');

const log = (m, level) => console.log(`${level && level !== 'info' ? `[${level}] ` : ''}${m}`);
const store = { data: {}, get(k) { return this.data[k]; }, set(k, v) { this.data[k] = v; } };

(async () => {
  const adb = new AdbManager(store, log);
  await adb.init();
  const dev = await adb.refresh();
  if (!dev) throw new Error('Nenhum dispositivo conectado ao adb.');
  const dir = path.join(os.tmpdir(), 'gwpet-device-test');
  fs.mkdirSync(dir, { recursive: true });
  const builder = new Builder({
    log, adb, keyDir: path.join(dir, 'keys'), getKeystorePassword: () => 'device-test-password', outputDir: path.join(dir, 'out'),
  });
  const sp = P.species(process.argv[2] || 'cat');
  const state = { ...P.DEFAULTS, name: 'Mimi', species: sp.id, bodyColor: sp.colors.body, bellyColor: sp.colors.belly, accentColor: sp.colors.accent, hatchSeconds: 30 };
  const progress = (e) => console.log(`  ${Math.round(e.percent)}% ${e.message}`);

  await builder.build({ state, install: true, reset: true }, progress);
  const sh = (args) => adb.exec(['-s', dev.serial, 'shell', ...args]);
  const before = (await sh(['dumpsys', 'package', PACKAGE])).stdout.match(/firstInstallTime=(.+)/);
  await new Promise((r) => setTimeout(r, 2000));
  await builder.build({ state: { ...state, background: '#1a1430' }, install: true, reset: false }, progress);
  const after = (await sh(['dumpsys', 'package', PACKAGE])).stdout.match(/firstInstallTime=(.+)/);
  if (!before || !after || before[1] !== after[1]) throw new Error('A atualização reinstalou o app do zero (dados perdidos).');
  console.log('Atualização manteve a instalação original (dados preservados).');
})().catch((e) => {
  console.error('FALHOU:', e.message);
  process.exit(1);
});
