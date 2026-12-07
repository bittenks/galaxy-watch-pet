'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

/**
 * Runs a process without a shell (arguments are passed as an array, so
 * user-provided values such as IPs or file paths are never interpreted by a shell).
 */
function run(cmd, args = [], opts = {}) {
  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    let child;
    try {
      child = spawn(cmd, args, {
        cwd: opts.cwd,
        env: opts.env || process.env,
        windowsHide: true,
      });
    } catch (err) {
      reject(err);
      return;
    }
    let timer = null;
    if (opts.timeout) {
      timer = setTimeout(() => {
        try { child.kill(); } catch (_) { /* ignore */ }
      }, opts.timeout);
    }
    if (opts.input != null) {
      child.stdin.write(opts.input);
      child.stdin.end();
    }
    child.stdout.on('data', (d) => {
      const s = d.toString();
      stdout += s;
      if (opts.onStdout) opts.onStdout(s);
    });
    child.stderr.on('data', (d) => {
      const s = d.toString();
      stderr += s;
      if (opts.onStderr) opts.onStderr(s);
    });
    child.on('error', (err) => {
      if (timer) clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      if (timer) clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
    if (opts.onSpawn) opts.onSpawn(child);
  });
}

async function runChecked(cmd, args, opts = {}) {
  const r = await run(cmd, args, opts);
  if (r.code !== 0) {
    const name = path.basename(cmd);
    const msg = (r.stderr || r.stdout || '').trim().split(/\r?\n/).slice(-12).join('\n');
    const err = new Error(`${name} falhou (código ${r.code}): ${msg}`);
    err.result = r;
    throw err;
  }
  return r;
}

const isAscii = (p) => /^[\x20-\x7E]*$/.test(p);

/**
 * aapt2 cannot open paths with non-ASCII characters on Windows (e.g. a user
 * folder named "João"). Returns a writable ASCII-only work folder.
 */
function asciiWorkRoot() {
  const candidates = [];
  const tmp = os.tmpdir();
  if (isAscii(tmp)) candidates.push(path.join(tmp, 'gwpet'));
  if (process.env.ProgramData) candidates.push(path.join(process.env.ProgramData, 'GalaxyWatchPet'));
  if (process.env.PUBLIC) candidates.push(path.join(process.env.PUBLIC, 'GalaxyWatchPet'));
  candidates.push('C:\\gwpet-work');
  for (const c of candidates) {
    if (!isAscii(c)) continue;
    try {
      fs.mkdirSync(c, { recursive: true });
      const probe = path.join(c, '.probe');
      fs.writeFileSync(probe, 'ok');
      fs.unlinkSync(probe);
      return c;
    } catch (_) { /* try next */ }
  }
  throw new Error('Não foi possível criar uma pasta de trabalho com caminho ASCII.');
}

function rmrf(p) {
  try { fs.rmSync(p, { recursive: true, force: true }); } catch (_) { /* ignore */ }
}

function findFile(dir, name, depth = 4) {
  if (depth < 0 || !fs.existsSync(dir)) return null;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isFile() && e.name.toLowerCase() === name.toLowerCase()) return full;
  }
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) {
      const r = findFile(path.join(dir, e.name), name, depth - 1);
      if (r) return r;
    }
  }
  return null;
}

module.exports = { run, runChecked, isAscii, asciiWorkRoot, rmrf, findFile };
