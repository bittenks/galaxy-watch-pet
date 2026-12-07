/* global PetModel, PetPreview, drawSpeciesCard, api */
'use strict';

(async function main() {
  const P = PetModel;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];

  const preview = new PetPreview($('#preview'));
  let state = { ...P.DEFAULTS };
  let device = null;
  let building = false;
  let saveTimer = null;

  /* ================= logs ================= */
  const logsEl = $('#logs');
  const logLines = [];
  function addLog(e) {
    logLines.push(e);
    const li = document.createElement('li');
    li.className = e.level;
    const t = document.createElement('time');
    t.textContent = new Date(e.time).toLocaleTimeString('pt-BR');
    const m = document.createElement('span');
    m.textContent = e.message;
    li.append(t, m);
    const stick = logsEl.scrollTop + logsEl.clientHeight >= logsEl.scrollHeight - 30;
    logsEl.append(li);
    while (logsEl.children.length > 600) logsEl.firstChild.remove();
    if (stick) logsEl.scrollTop = logsEl.scrollHeight;
  }
  const uiLog = (message, level = 'info') => addLog({ time: new Date().toISOString(), level, message });
  api.onLog(addLog);
  $('#logFilter').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    $$('#logFilter button').forEach((x) => x.classList.toggle('on', x === b));
    logsEl.classList.toggle('only-errors', b.dataset.v === 'error');
  });
  $('#btnCopyLogs').addEventListener('click', async () => {
    const text = logLines.map((l) => `${l.time} [${l.level}] ${l.message}`).join('\n');
    try { await navigator.clipboard.writeText(text); uiLog('Registro copiado para a área de transferência.'); } catch (_) { uiLog('Não foi possível copiar o registro.', 'warn'); }
  });

  async function busy(btn, fn) {
    btn.classList.add('busy');
    btn.disabled = true;
    try { return await fn(); } finally { btn.classList.remove('busy'); btn.disabled = false; }
  }

  /* ================= controls ================= */
  const hours = Array.from({ length: 24 }, (_, h) => `<option value="${h}">${String(h).padStart(2, '0')}:00</option>`).join('');
  $('#selSleepStart').innerHTML = hours;
  $('#selSleepEnd').innerHTML = hours;
  $('#segDifficulty').innerHTML = P.DIFFICULTY.map((d) => `<button type="button" data-v="${d.id}">${d.label}</button>`).join('');
  const DIFF_HINTS = {
    easy: 'Necessidades mais lentas: algumas visitas por dia bastam.',
    normal: 'Fome a cada poucas horas e cocô a cada ~3 h, como um Tamagotchi.',
    hard: 'Precisa de atenção frequente. Para quem olha o relógio o tempo todo.',
  };

  // Species cards
  const speciesEl = $('#species');
  for (const sp of P.SPECIES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'species-card';
    b.dataset.v = sp.id;
    const cv = document.createElement('canvas');
    cv.width = 64;
    cv.height = 64;
    const label = document.createElement('span');
    label.textContent = sp.label;
    b.append(cv, label);
    b.addEventListener('click', () => update({
      species: sp.id, bodyColor: sp.colors.body, bellyColor: sp.colors.belly, accentColor: sp.colors.accent,
    }));
    speciesEl.append(b);
  }

  // Preview scene
  $('#segStage').innerHTML = P.STAGES.map((s) => `<button type="button" data-v="${s.id}">${s.label}</button>`).join('');
  $('#segMood').innerHTML = P.MOODS.map((m) => `<button type="button" data-v="${m.id}">${m.label}</button>`).join('');
  let scene = { stage: 'baby', mood: 'normal', poops: 1 };
  function setScene(patch) {
    scene = { ...scene, ...patch };
    preview.setScene(scene);
    $$('#segStage button').forEach((b) => b.classList.toggle('on', b.dataset.v === scene.stage));
    $$('#segMood button').forEach((b) => b.classList.toggle('on', b.dataset.v === scene.mood));
    $('#segMood').classList.toggle('disabled', scene.stage === 'egg' || scene.stage === 'ghost');
  }
  $('#segStage').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setScene({ stage: b.dataset.v }); });
  $('#segMood').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setScene({ mood: b.dataset.v }); });

  for (const seg of $$('.seg[data-key]')) {
    seg.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (b) update({ [seg.dataset.key]: b.dataset.v });
    });
  }
  for (const el of $$('input[type="checkbox"][data-key]')) {
    el.addEventListener('change', () => update({ [el.dataset.key]: el.checked }));
  }
  for (const el of $$('select[data-key], input[type="color"][data-key]')) {
    el.addEventListener('input', () => update({ [el.dataset.key]: el.dataset.num ? Number(el.value) : el.value }));
  }
  $('#inName').addEventListener('input', (e) => update({ name: e.target.value }, { silent: true }));
  $('#btnResetColors').addEventListener('click', () => {
    const sp = P.species(state.species);
    update({ bodyColor: sp.colors.body, bellyColor: sp.colors.belly, accentColor: sp.colors.accent });
  });

  function syncControls() {
    for (const seg of $$('.seg[data-key]')) {
      for (const b of seg.querySelectorAll('button')) b.classList.toggle('on', String(state[seg.dataset.key]) === b.dataset.v);
    }
    for (const el of $$('input[type="checkbox"][data-key]')) el.checked = !!state[el.dataset.key];
    for (const el of $$('select[data-key], input[type="color"][data-key]')) el.value = String(state[el.dataset.key]);
    if (document.activeElement !== $('#inName')) $('#inName').value = state.name;
    for (const b of $$('.species-card')) {
      b.classList.toggle('on', b.dataset.v === state.species);
      drawSpeciesCard(b.querySelector('canvas'), P.species(b.dataset.v), state);
    }
    $('#diffHint').textContent = DIFF_HINTS[state.difficulty] || '';
    updateButtons();
  }

  function update(patch, { silent = false } = {}) {
    state = { ...state, ...patch };
    const shown = { ...state, name: state.name.trim() || P.DEFAULTS.name };
    preview.setState(shown);
    if (!silent) syncControls();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => api.saveState(state).catch(() => {}), 400);
  }

  for (const tab of $$('.tab')) {
    tab.addEventListener('click', () => {
      $$('.tab').forEach((t) => { t.classList.toggle('on', t === tab); t.setAttribute('aria-selected', String(t === tab)); });
      $$('.tab-page').forEach((p) => p.classList.toggle('on', p.dataset.page === tab.dataset.tab));
    });
  }

  /* ================= connection ================= */
  const pill = $('#connPill');
  function renderStatus(s) {
    device = s.device || null;
    pill.dataset.state = s.state;
    const card = $('#deviceCard');
    if (s.state === 'connected' && device) {
      $('#connPillText').textContent = `${device.model || 'Relógio'} conectado`;
      card.hidden = false;
      $('#connForm').hidden = true;
      const man = device.manufacturer ? device.manufacturer.charAt(0).toUpperCase() + device.manufacturer.slice(1) : '';
      $('#devTitle').textContent = `${man} ${device.model || ''}`.trim();
      $('#devWear').textContent = `${device.wearOs}${device.oneUi ? ` · One UI ${device.oneUi} Watch` : ''}`;
      $('#devAndroid').textContent = `${device.android} (API ${device.sdk})`;
      $('#devScreen').textContent = `${device.width}×${device.height} px${device.density ? ` · ${device.density} dpi` : ''}`;
      $('#devSerial').textContent = device.serial;
      if (device.width) preview.setSize(device.width);
    } else {
      $('#connPillText').textContent = s.state === 'connecting' ? 'Conectando…' : 'Relógio desconectado';
      card.hidden = true;
      $('#connForm').hidden = false;
      preview.setSize(480);
    }
    updateButtons();
  }
  api.onStatus(renderStatus);
  pill.addEventListener('click', () => $('#inHost').focus());

  const host = () => $('#inHost').value.trim();
  $('#btnPair').addEventListener('click', (e) => busy(e.currentTarget, async () => {
    const code = $('#inCode').value.replace(/\D/g, '');
    try {
      await api.pair({ host: host(), port: $('#inPairPort').value, code });
      $('#inCode').value = '';
      if ($('#inPort').value) {
        await api.connect({ host: host(), port: $('#inPort').value });
      } else {
        uiLog('Procurando a porta de conexão do relógio na rede...');
        await new Promise((r) => setTimeout(r, 1500));
        const list = await api.discover();
        renderDiscover(list);
        const svc = list.find((x) => x.type === 'connect' && x.host === host());
        if (svc) {
          $('#inPort').value = svc.port;
          await api.connect({ host: svc.host, port: svc.port });
        } else {
          uiLog('Informe a “Porta de conexão” mostrada na tela Depuração sem fio do relógio e clique em Conectar.', 'warn');
          $('#inPort').focus();
        }
      }
    } catch (_) { /* logged by main */ }
  }));
  $('#btnConnect').addEventListener('click', (e) => busy(e.currentTarget, () => api.connect({ host: host(), port: $('#inPort').value }).catch(() => {})));
  $('#btnDisconnect').addEventListener('click', (e) => busy(e.currentTarget, () => api.disconnect().catch(() => {})));
  $('#btnReconnect').addEventListener('click', (e) => busy(e.currentTarget, async () => {
    const d = await api.reconnect().catch(() => null);
    if (!d) uiLog('Não foi possível reconectar automaticamente. Verifique se a Depuração sem fio está ativa no relógio.', 'warn');
  }));
  $('#chkAutoReconnect').addEventListener('change', (e) => api.saveSettings({ autoReconnect: e.target.checked }));

  function renderDiscover(list) {
    const ul = $('#discoverList');
    ul.innerHTML = '';
    if (!list.length) {
      const li = document.createElement('li');
      li.className = 'muted';
      li.textContent = 'Nada encontrado. Abra Depuração sem fio no relógio (mesma rede Wi-Fi) e tente de novo.';
      ul.append(li);
      return;
    }
    for (const s of list) {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      const tag = document.createElement('span');
      tag.className = `tag ${s.type === 'pairing' ? 'pair' : 'connect'}`;
      tag.textContent = s.type === 'pairing' ? 'Parear' : 'Conectar';
      const ep = document.createElement('span');
      ep.className = 'ep';
      ep.textContent = `${s.host}:${s.port}`;
      const nm = document.createElement('span');
      nm.className = 'nm';
      nm.textContent = s.name;
      b.append(tag, ep, nm);
      b.addEventListener('click', () => {
        $('#inHost').value = s.host;
        if (s.type === 'pairing') {
          $('#inPairPort').value = s.port;
          $('#inCode').focus();
        } else {
          $('#inPort').value = s.port;
          busy($('#btnConnect'), () => api.connect({ host: s.host, port: s.port }).catch(() => {}));
        }
      });
      li.append(b);
      ul.append(li);
    }
  }
  $('#btnDiscover').addEventListener('click', (e) => busy(e.currentTarget, async () => {
    renderDiscover(await api.discover().catch(() => []));
  }));

  /* ================= build ================= */
  function updateButtons() {
    $('#btnBuildOnly').disabled = building;
    const inst = $('#btnBuildInstall');
    inst.disabled = building || !device;
    inst.title = device ? '' : 'Conecte o relógio para instalar';
  }

  api.onProgress((p) => {
    $('#progBar').style.transform = `scaleX(${Math.max(2, p.percent) / 100})`;
    $('#progText').textContent = p.message;
  });

  async function build(install) {
    if (building) return;
    const reset = $('#chkReset').checked;
    if (install && reset && !window.confirm(`Apagar o bichinho que está no relógio e começar com um ovo novo de “${state.name}”?`)) return;
    building = true;
    updateButtons();
    const res = $('#result');
    res.hidden = true;
    $('#progress').hidden = false;
    $('#progBar').style.transform = 'scaleX(0.02)';
    $('#progText').textContent = 'Preparando…';
    try {
      const r = await api.build({ state, install, reset });
      res.className = 'result';
      res.innerHTML = '';
      const p1 = document.createElement('div');
      p1.textContent = r.installed
        ? `“${state.name}” foi instalado e aberto no relógio. Ele também aparece na lista de apps.`
        : `APK pronto (${Math.round(r.size / 1024)} KB).`;
      const a = document.createElement('a');
      a.textContent = 'Mostrar APK na pasta';
      a.addEventListener('click', () => api.showApk(r.apk));
      res.append(p1, a);
      res.hidden = false;
      if (r.installed) $('#chkReset').checked = false;
    } catch (err) {
      res.className = 'result error';
      res.textContent = err.message;
      res.hidden = false;
    } finally {
      building = false;
      setTimeout(() => { $('#progress').hidden = true; }, 1200);
      updateButtons();
    }
  }
  $('#btnBuildInstall').addEventListener('click', () => build(true));
  $('#btnBuildOnly').addEventListener('click', () => build(false));

  /* ================= boot ================= */
  const init = await api.init();
  init.logs.forEach(addLog);
  state = { ...P.DEFAULTS, ...init.state };
  $('#chkAutoReconnect').checked = init.settings.autoReconnect !== false;
  if (init.connection.host) $('#inHost').value = init.connection.host;
  if (init.connection.port) $('#inPort').value = init.connection.port;
  preview.setState(state);
  setScene({});
  syncControls();
  renderStatus(init.status);
})();
