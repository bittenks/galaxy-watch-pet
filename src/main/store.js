'use strict';
/**
 * Tiny JSON settings store. Only non-sensitive data is kept here
 * (IP, port, mDNS service name, model, UI preferences). Pairing codes are never saved.
 */
const fs = require('fs');
const path = require('path');

class Store {
  constructor(dir) {
    this.file = path.join(dir, 'config.json');
    try {
      this.data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch (_) {
      this.data = {};
    }
  }

  get(key) {
    return this.data[key];
  }

  set(key, value) {
    this.data[key] = value;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }
}

module.exports = { Store };
