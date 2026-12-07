'use strict';
/**
 * Pet APK pipeline:
 *   pet.json + icon + strings -> aapt2 compile/link -> add prebuilt classes.dex
 *   -> zipalign -> apksigner -> adb install -r (keeps the pet's data) -> launch
 */
const fs = require('fs');
const path = require('path');
const tools = require('./tools');
const P = require('../shared/pet');
const { launcherIcon } = require('./icon');
const { addFile } = require('./zip');
const { runChecked, asciiWorkRoot, rmrf } = require('./util');

const PACKAGE = 'com.bittenks.watchpet';
const ACTIVITY = 'com.bittenks.watchpet.MainActivity';
const MIN_SDK = 30; // Wear OS 3 (Galaxy Watch4 and newer)
const TARGET_SDK = 35;
const DEX = path.join(__dirname, '..', '..', 'assets', 'watch', 'classes.dex');

const esc = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '\\"').replace(/'/g, "\\'").replace(/@/g, '\\@').replace(/\?/g, '\\?');

function manifestXml() {
  return `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="${PACKAGE}">
  <uses-feature android:name="android.hardware.type.watch" />
  <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
  <uses-permission android:name="android.permission.VIBRATE" />
  <uses-permission android:name="android.permission.RECEIVE_BOOT_COMPLETED" />
  <application android:label="@string/app_name" android:icon="@mipmap/ic_launcher"
      android:theme="@android:style/Theme.DeviceDefault.NoActionBar">
    <meta-data android:name="com.google.android.wearable.standalone" android:value="true" />
    <activity android:name="${ACTIVITY}" android:exported="true" android:launchMode="singleTask">
      <intent-filter>
        <action android:name="android.intent.action.MAIN" />
        <category android:name="android.intent.category.LAUNCHER" />
      </intent-filter>
    </activity>
    <receiver android:name="com.bittenks.watchpet.PetReceiver" android:exported="true">
      <intent-filter>
        <action android:name="android.intent.action.BOOT_COMPLETED" />
        <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />
      </intent-filter>
    </receiver>
  </application>
</manifest>
`;
}

function stringsXml(name) {
  return `<?xml version="1.0" encoding="utf-8"?>
<resources>
  <string name="app_name">${esc(name)}</string>
</resources>
`;
}

async function ensureKeystore(java, keyDir, password, log) {
  const ks = path.join(keyDir, 'pet-signing.p12');
  if (fs.existsSync(ks)) return ks;
  if (!java.keytool) throw new Error('keytool não encontrado na instalação Java.');
  fs.mkdirSync(keyDir, { recursive: true });
  log('Criando chave de assinatura local para o app do bichinho...');
  await runChecked(java.keytool, ['-genkeypair', '-noprompt', '-storetype', 'PKCS12', '-keystore', ks,
    '-alias', 'gwpet', '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000',
    '-dname', 'CN=Galaxy Watch Pet, O=Local', '-storepass:env', 'GWPET_KS_PASS', '-keypass:env', 'GWPET_KS_PASS'], {
    env: { ...process.env, GWPET_KS_PASS: password },
  });
  return ks;
}

class Builder {
  constructor({ log, adb, keyDir, getKeystorePassword, outputDir }) {
    this.log = log;
    this.adb = adb;
    this.keyDir = keyDir;
    this.getKeystorePassword = getKeystorePassword;
    this.outputDir = outputDir;
    this.busy = false;
  }

  /**
   * @param {object} p { state, install, reset }
   * @param {(e:{percent:number,message:string})=>void} progress
   */
  async build(p, progress) {
    if (this.busy) throw new Error('Já existe uma geração em andamento.');
    this.busy = true;
    const log = this.log;
    const started = Date.now();
    const work = path.join(asciiWorkRoot(), `build-${Date.now()}`);
    try {
      const { state } = p;
      if (!fs.existsSync(DEX)) throw new Error('assets/watch/classes.dex ausente. Rode "npm run build:watch".');

      progress({ percent: 3, message: 'Verificando ferramentas...' });
      const bt = await tools.ensureBuildTools({ log });
      const java = await tools.ensureJava({ log });

      progress({ percent: 20, message: 'Gerando recursos...' });
      const res = path.join(work, 'res');
      const assets = path.join(work, 'assets');
      for (const d of ['values', 'mipmap-xxxhdpi']) fs.mkdirSync(path.join(res, d), { recursive: true });
      fs.mkdirSync(assets, { recursive: true });
      fs.writeFileSync(path.join(res, 'values', 'strings.xml'), stringsXml(state.name));
      fs.writeFileSync(path.join(res, 'mipmap-xxxhdpi', 'ic_launcher.png'), launcherIcon(state, 192));
      fs.writeFileSync(path.join(assets, 'pet.json'), JSON.stringify(P.watchConfig(state)));
      fs.writeFileSync(path.join(work, 'AndroidManifest.xml'), manifestXml());

      progress({ percent: 35, message: 'Empacotando APK (aapt2)...' });
      const compiled = path.join(work, 'compiled.zip');
      await runChecked(bt.aapt2, ['compile', '--dir', res, '-o', compiled], { timeout: 120000 });
      const versionCode = Math.floor((Date.now() - Date.UTC(2024, 0, 1)) / 1000);
      const linked = path.join(work, 'linked.apk');
      await runChecked(bt.aapt2, ['link', '-I', bt.androidJar, '--manifest', path.join(work, 'AndroidManifest.xml'),
        '-A', assets, '--min-sdk-version', String(MIN_SDK), '--target-sdk-version', String(TARGET_SDK),
        '--version-code', String(versionCode), '--version-name', new Date().toISOString().slice(0, 16).replace('T', ' '),
        '-o', linked, compiled], { timeout: 120000 });

      progress({ percent: 50, message: 'Adicionando o código do app...' });
      const unsigned = path.join(work, 'unsigned.apk');
      addFile(linked, unsigned, 'classes.dex', fs.readFileSync(DEX));
      const aligned = path.join(work, 'aligned.apk');
      await runChecked(bt.zipalign, ['-p', '-f', '4', unsigned, aligned], { timeout: 60000 });

      progress({ percent: 60, message: 'Assinando APK...' });
      const pass = await this.getKeystorePassword();
      const ks = await ensureKeystore(java, this.keyDir, pass, log);
      const signed = path.join(work, 'pet.apk');
      await runChecked(java.java, ['-jar', bt.apksigner, 'sign', '--ks', ks, '--ks-type', 'PKCS12', '--ks-key-alias', 'gwpet',
        '--ks-pass', 'env:GWPET_KS_PASS', '--key-pass', 'env:GWPET_KS_PASS', '--out', signed, aligned], {
        timeout: 120000,
        env: { ...process.env, GWPET_KS_PASS: pass },
      });
      await runChecked(java.java, ['-jar', bt.apksigner, 'verify', signed], { timeout: 60000 });

      fs.mkdirSync(this.outputDir, { recursive: true });
      const finalApk = path.join(this.outputDir, 'bichinho.apk');
      fs.copyFileSync(signed, finalApk);
      const size = fs.statSync(finalApk).size;
      log(`APK gerado: ${finalApk} (${(size / 1024).toFixed(0)} KB)`);

      let installed = false;
      if (p.install) {
        progress({ percent: 70, message: 'Instalando no relógio...' });
        if (!this.adb.device) {
          log('Relógio não conectado: tentando reconectar...');
          await this.adb.reconnect();
        }
        if (!this.adb.device) throw new Error('Relógio não conectado. O APK foi salvo e pode ser instalado depois.');
        await this.adb.installPet(signed, PACKAGE, ACTIVITY, { reset: !!p.reset });
        installed = true;
        progress({ percent: 94, message: 'Conferindo se o app abriu...' });
        await new Promise((r) => setTimeout(r, 2500));
        const crash = await this.adb.crashLog(PACKAGE);
        if (crash) log(`O app fechou com erro no relógio:\n${crash}`, 'error');
      }
      progress({ percent: 100, message: installed ? 'Bichinho instalado!' : 'APK gerado!' });
      log(`Concluído em ${((Date.now() - started) / 1000).toFixed(1)} s.`);
      return { apk: finalApk, pkg: PACKAGE, installed, size };
    } finally {
      this.busy = false;
      if (!process.env.GWPET_KEEP_BUILD) rmrf(work);
    }
  }
}

module.exports = { Builder, PACKAGE, ACTIVITY, MIN_SDK, manifestXml };
