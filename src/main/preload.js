'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const invoke = async (channel, ...args) => {
  const r = await ipcRenderer.invoke(channel, ...args);
  if (!r.ok) throw new Error(r.error);
  return r.data;
};

const on = (channel) => (cb) => {
  const listener = (_e, payload) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};

contextBridge.exposeInMainWorld('api', {
  init: () => invoke('app:init'),
  saveState: (s) => invoke('state:save', s),
  saveSettings: (s) => invoke('settings:save', s),
  discover: () => invoke('adb:discover'),
  pair: (o) => invoke('adb:pair', o),
  connect: (o) => invoke('adb:connect', o),
  disconnect: () => invoke('adb:disconnect'),
  reconnect: () => invoke('adb:reconnect'),
  build: (o) => invoke('build:start', o),
  showApk: (p) => invoke('shell:showApk', p),
  onLog: on('log'),
  onStatus: on('adb:status'),
  onProgress: on('build:progress'),
});
