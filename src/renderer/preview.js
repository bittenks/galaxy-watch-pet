/* global PetModel */
'use strict';

/**
 * Desktop preview of the watch screen. Mirrors PetView.java (same layout
 * fractions, sprites and animation timings) for a chosen stage and mood.
 */
class PetPreview {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.state = { ...PetModel.DEFAULTS };
    this.scene = { stage: 'baby', mood: 'normal', poops: 1 };
    this.W = canvas.width;
    this.t0 = performance.now();
    this.last = 0;
    const loop = (t) => {
      if (t - this.last >= 120) { this.last = t; this.draw(t - this.t0); }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  setState(s) { this.state = { ...this.state, ...s }; }
  setScene(s) { this.scene = { ...this.scene, ...s }; }
  setSize(W) {
    this.W = W;
    this.canvas.width = W;
    this.canvas.height = W;
  }

  text(s, x, y, size, color, align = 'center') {
    const c = this.ctx;
    c.font = `700 ${size}px "Segoe UI", system-ui, sans-serif`;
    c.textAlign = align;
    c.textBaseline = 'alphabetic';
    c.fillStyle = color;
    c.fillText(s, x, y + size * 0.36);
  }

  rows(rows, x0, y0, p, pal) {
    const c = this.ctx;
    rows.forEach((r, y) => {
      for (let x = 0; x < r.length; x++) {
        const ch = r[x];
        if (ch === '.') continue;
        c.fillStyle = pal[ch];
        c.fillRect(x0 + x * p, y0 + y * p, p, p);
      }
    });
  }

  shadow(cx, y, px) {
    const c = this.ctx;
    c.fillStyle = 'rgba(0,0,0,.28)';
    c.beginPath();
    c.ellipse(cx, y + 0.1 * px, 5.5 * px, 0.8 * px, 0, 0, Math.PI * 2);
    c.fill();
  }

  draw(up) {
    const P = PetModel;
    const L = P.LAYOUT;
    const S = this.W;
    const c = this.ctx;
    const st = this.state;
    const { stage, mood } = this.scene;
    const pal = P.palette(st);
    const px = Math.max(2, Math.floor(S * L.petPx));
    const X = (f) => f * S;
    const top = X(L.petY) - 8 * px;
    const asleep = mood === 'sleep';
    const sick = mood === 'sick';

    // background (radial, like the watch)
    const g = c.createRadialGradient(S / 2, S * 0.42, 0, S / 2, S * 0.42, S * 0.62);
    g.addColorStop(0, P.mix(st.background, '#ffffff', 0.1));
    g.addColorStop(1, st.background);
    c.fillStyle = g;
    c.fillRect(0, 0, S, S);
    if (asleep) { c.fillStyle = 'rgba(0,6,22,.45)'; c.fillRect(0, 0, S, S); }

    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    this.text(`${hh}:${mm}`, X(0.5), X(L.timeY), L.timeSize * S, 'rgba(255,255,255,.93)');
    const stageLabel = { egg: 'ovo', baby: 'bebê', child: 'jovem', adult: 'adulto' }[stage];
    const sub = stage === 'ghost' ? st.name : `${asleep ? '🌙 ' : ''}${st.name} · ${stageLabel}`;
    this.text(sub, X(0.5), X(L.nameY), L.nameSize * S, 'rgba(255,255,255,.65)');

    if (stage === 'ghost') {
      const dy = Math.sin(up / 700) * px * 1.5;
      this.rows(P.GHOST, X(0.5) - 8 * px, top + dy, px, pal);
      this.text(`${st.name} virou estrelinha`, X(0.5), X(0.76), L.nameSize * S, 'rgba(255,255,255,.87)');
      this.text('Toque para chocar outro ovo', X(0.5), X(0.83), L.nameSize * S * 0.85, st.uiAccent);
      return;
    }
    if (stage === 'egg') {
      const dx = Math.floor(up / 700) % 5 === 0 ? 1 : 0;
      this.shadow(X(0.5), top + 16 * px, px);
      this.rows(P.EGG, X(0.5) - 8 * px + dx * px, top, px, pal);
      const s = Math.max(0, st.hatchSeconds - Math.floor(up / 1000) % (st.hatchSeconds + 1));
      this.text(`Chocando… ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, X(0.5), top + 16 * px + S * 0.07, L.nameSize * S, 'rgba(255,255,255,.8)');
      return;
    }

    // poops
    const pp = Math.max(2, Math.round(px * 0.75));
    for (let i = 0; i < Math.min(this.scene.poops, L.poops.length); i++) {
      this.rows(P.POOP, X(L.poops[i][0]) - 4 * pp, X(L.poops[i][1]) - 4 * pp, pp, pal);
    }

    // pet
    const sp = P.species(st.species);
    let face = 'normal';
    let dx = 0;
    let dy = 0;
    let look = 0;
    let flip = false;
    if (asleep) face = 'sleep';
    else if (mood === 'eat') face = Math.floor(up / 350) % 2 === 0 ? 'eat1' : 'eat2';
    else if (sick) face = 'sick';
    else if (mood === 'sad') face = 'sad';
    else if (mood === 'happy') face = 'happy';
    else if (up % 3600 < 170) face = 'blink';
    if (!asleep && !sick && mood !== 'eat') {
      const ph = up / 2600;
      dx = Math.round(2.5 * Math.sin(ph));
      flip = Math.cos(ph) < 0;
      look = 1;
    }
    if (!asleep && !sick) dy = Math.floor(up / (mood === 'sad' ? 560 : 380)) % 2 === 0 ? 0 : -1;
    const grid = P.compose(sp.stages[stage], P.FACES[face], flip, look);
    this.shadow(X(0.5) + dx * px, top + 16 * px, px);
    this.rows(grid, X(0.5) - 8 * px + dx * px, top + dy * px, px, pal);

    if (asleep) {
      for (let k = 0; k < 3; k++) {
        const p = ((up / 1100) + k / 3) % 1;
        const size = S * 0.04 * (0.7 + p * 0.7);
        this.text('z', X(0.5) + 6 * px + p * 3 * px, top + 3 * px - p * 5 * px - size * 0.36, size, `rgba(255,255,255,${0.9 * (1 - p)})`);
      }
    }
    if (mood === 'eat') {
      const bite = Math.min(2, Math.floor((up % 2400) / 800));
      this.text(P.ACTIONS[0].icon, X(0.5) + 7.5 * px, top + 11 * px, L.iconSize * S * (1.35 - bite * 0.3), '#fff');
    }
    if (mood === 'happy') {
      const ta = up % 2200;
      for (let k = 0; k < 3; k++) {
        const p = (ta - k * 220) / 1100;
        if (p < 0 || p > 1) continue;
        this.text('❤', X(0.5) + (k - 1) * 4 * px, top + 2 * px - p * 4 * px, L.iconSize * S * 0.7, `rgba(255,92,122,${1 - p})`);
      }
    }

    // buttons
    const r = L.buttonRadius * S;
    const hl = { 0: mood === 'sad', 3: this.scene.poops > 0, 4: sick };
    L.angles.forEach((deg, i) => {
      const a = (deg * Math.PI) / 180;
      const bx = S / 2 + Math.cos(a) * L.ring * S;
      const by = S / 2 + Math.sin(a) * L.ring * S;
      c.beginPath();
      c.arc(bx, by, r, 0, Math.PI * 2);
      c.fillStyle = hl[i] ? st.uiAccent + 'd9' : 'rgba(255,255,255,.12)';
      c.fill();
      if (hl[i]) {
        const pulse = (Math.sin(up / 260) + 1) / 2;
        c.beginPath();
        c.arc(bx, by, r + S * 0.012 * (0.5 + pulse), 0, Math.PI * 2);
        c.strokeStyle = st.uiAccent;
        c.globalAlpha = (90 + 120 * pulse) / 255;
        c.lineWidth = Math.max(2, S * 0.006);
        c.stroke();
        c.globalAlpha = 1;
      }
      c.globalAlpha = asleep && i !== 5 && !hl[i] ? 0.44 : 1;
      this.text(P.ACTIONS[i].icon, bx, by, L.iconSize * S, '#fff');
      c.globalAlpha = 1;
    });
  }
}

/** Small static sprite used on the species cards. */
function drawSpeciesCard(canvas, species, state) {
  const P = PetModel;
  const c = canvas.getContext('2d');
  const pal = P.palette({ ...state, bodyColor: species.colors.body, bellyColor: species.colors.belly, accentColor: species.colors.accent });
  const grid = P.compose(species.stages.adult, P.FACES.happy, false, 0);
  const p = Math.floor(canvas.width / 16);
  c.clearRect(0, 0, canvas.width, canvas.height);
  grid.forEach((r, y) => {
    for (let x = 0; x < 16; x++) {
      if (r[x] === '.') continue;
      c.fillStyle = pal[r[x]];
      c.fillRect(x * p, y * p, p, p);
    }
  });
}

window.PetPreview = PetPreview;
window.drawSpeciesCard = drawSpeciesCard;
