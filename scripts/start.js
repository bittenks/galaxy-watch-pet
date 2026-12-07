'use strict';
// Starts Electron with ELECTRON_RUN_AS_NODE cleared (some hosts set it, which turns Electron into plain Node).
const { spawn } = require('child_process');
const path = require('path');

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const electron = require('electron'); // path to the binary when required from Node
const child = spawn(electron, [path.join(__dirname, '..')], { env, stdio: 'inherit', windowsHide: false });
child.on('close', (code) => process.exit(code || 0));
