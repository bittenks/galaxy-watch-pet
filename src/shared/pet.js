/*
 * Shared pet model used by the renderer (preview) and the main process
 * (pet.json written into the APK). The watch app (watch-app/) has no species
 * logic of its own: it draws whatever sprites, palette and layout it receives
 * here, so the preview and the watch stay identical.
 *
 * Sprites are 16x16 pixel grids. Characters map to palette entries:
 *   .  transparent      o outline      b body       l belly      a accent
 *   k  eyes             m mouth        t tongue     c tear       w white
 *   y  halo             g ghost line   p poop       q poop line
 * Faces are 8x5 overlays drawn at the body's face anchor.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PetModel = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SPECIES = [
    {
      id: 'blob',
      label: 'Gotinha',
      colors: { body: '#7ee0b5', belly: '#dcfff0', accent: '#ff9fb2' },
      stages: {
        baby: {
          face: [4, 9],
          rows: [
            '................',
            '................',
            '................',
            '................',
            '................',
            '................',
            '......oooo......',
            '....oobbbboo....',
            '...obbbbbbbbo...',
            '..obbbbbbbbbbo..',
            '..obbbbbbbbbbo..',
            '..obbbbbbbbbbo..',
            '..obbbllllbbbo..',
            '..obbllllllbbo..',
            '...oobbbbbboo...',
            '.....oooooo.....',
          ],
        },
        child: {
          face: [4, 8],
          rows: [
            '................',
            '................',
            '.......oo.......',
            '......obbo......',
            '......obbo......',
            '.....obbbbo.....',
            '....obbbbbbo....',
            '...obbbbbbbbo...',
            '..obbbbbbbbbbo..',
            '..obbbbbbbbbbo..',
            '.obbbbbbbbbbbbo.',
            '.obbbbbbbbbbbbo.',
            '.obbbllllllbbbo.',
            '.obbllllllllbbo.',
            '..oobbbbbbbboo..',
            '....oooooooo....',
          ],
        },
        adult: {
          face: [4, 7],
          rows: [
            '.......oo.......',
            '......oaao......',
            '.......oo.......',
            '.....oooooo.....',
            '...oobbbbbboo...',
            '..obbbbbbbbbbo..',
            '.obbbbbbbbbbbbo.',
            '.obbbbbbbbbbbbo.',
            'obbbbbbbbbbbbbbo',
            'obbbbbbbbbbbbbbo',
            'obbbbbbbbbbbbbbo',
            'obbbbllllllbbbbo',
            'obbbllllllllbbbo',
            '.obbllllllllbbo.',
            '..oobbbbbbbboo..',
            '....oooooooo....',
          ],
        },
      },
    },
    {
      id: 'cat',
      label: 'Gatinho',
      colors: { body: '#ffb46b', belly: '#fff1de', accent: '#ff8fa3' },
      stages: {
        baby: {
          face: [4, 9],
          rows: [
            '................',
            '................',
            '................',
            '................',
            '................',
            '...o........o...',
            '...oo......oo...',
            '...oaooooooao...',
            '...obbbbbbbbo...',
            '..obbbbbbbbbbo..',
            '..obbbbbbbbbbo..',
            '..obbbbbbbbbbo..',
            '..obbbllllbbbo..',
            '..obbllllllbbo..',
            '...obbbbbbbbo...',
            '...oo.oooo.oo...',
          ],
        },
        child: {
          face: [4, 6],
          rows: [
            '................',
            '................',
            '..o..........o..',
            '..oo........oo..',
            '..oaooooooooao..',
            '..obbbbbbbbbbo..',
            '.obbbbbbbbbbbbo.',
            '.obbbbbbbbbbbbo.',
            '.obbbbbbbbbbbbo.',
            '.obbbbbbbbbbbbo.',
            '..obbbbbbbbbbo..',
            '...obbbllbbbo...',
            '..obbllllllbbo..',
            '..obbllllllbbo..',
            '..obbbbbbbbbbo..',
            '..ooo.oooo.ooo..',
          ],
        },
        adult: {
          face: [4, 5],
          rows: [
            '................',
            '.o............o.',
            '.oo..........oo.',
            '.oaooooooooooao.',
            '.obbbbbbbbbbbbo.',
            'obbbbbbbbbbbbbbo',
            'obbbbbbbbbbbbbbo',
            'obbbbbbbbbbbbbbo',
            'obbbbbbbbbbbbbbo',
            '.obbbbbbbbbbbbo.',
            '..oobbbbbbbboo..',
            '...obbllllbbo.oo',
            '..obbllllllbbobo',
            '..obbllllllbbobo',
            '..obbbbbbbbbbbo.',
            '..ooo.oooo.ooo..',
          ],
        },
      },
    },
    {
      id: 'dino',
      label: 'Dininho',
      colors: { body: '#8fd16a', belly: '#f3f7c6', accent: '#ff7a59' },
      stages: {
        baby: {
          face: [4, 8],
          rows: [
            '................',
            '................',
            '................',
            '................',
            '......a.a.......',
            '.....aaaaa......',
            '....oooooooo....',
            '...obbbbbbbbo...',
            '..obbbbbbbbbbo..',
            '..obbbbbbbbbbo..',
            '..obbbbbbbbbbo..',
            '..obbbbbbbbbbo..',
            '..obblllllbbbo..',
            '..obbllllllbbooo',
            '...obbbbbbbbbbo.',
            '...oo.oooo.ooo..',
          ],
        },
        child: {
          face: [4, 5],
          rows: [
            '................',
            '......a..a......',
            '.....aa..aa.....',
            '....oooooooo....',
            '...obbbbbbbbo...',
            '..obbbbbbbbbbo..',
            '..obbbbbbbbbbo..',
            '..obbbbbbbbbbo..',
            '..obbbbbbbbbbo..',
            '...obbbbbbbbo...',
            '..obbbllllbbbo..',
            '.obbbllllllbbbo.',
            '.obbbllllllbbboo',
            '.obbbllllllbbbbo',
            '..obbbbbbbbbbbo.',
            '..ooo.oooo.ooo..',
          ],
        },
        adult: {
          face: [4, 4],
          rows: [
            '....a..aa..a....',
            '...aa.aaaa.aa...',
            '..oooooooooooo..',
            '.obbbbbbbbbbbbo.',
            'obbbbbbbbbbbbbbo',
            'obbbbbbbbbbbbbbo',
            'obbbbbbbbbbbbbbo',
            'obbbbbbbbbbbbbbo',
            '.obbbbbbbbbbbbo.',
            '..obbbbbbbbbbo..',
            '.obbbllllllbbbo.',
            'obbbllllllllbbbo',
            'obbbllllllllbbbo',
            'obbbbllllllbbbbo',
            '.obbbbbbbbbbbbo.',
            '.oooo.oooo.oooo.',
          ],
        },
      },
    },
  ];

  const EGG = [
    '................',
    '................',
    '......oooo......',
    '.....ollllo.....',
    '....olllallo....',
    '....ollaaalo....',
    '...ollllalllo...',
    '...ollllllllo...',
    '..ollalllllllo..',
    '..olaaallllllo..',
    '..ollalllllalo..',
    '..olllllllaaao..',
    '..ollllllllalo..',
    '...ollllllllo...',
    '....oolllloo....',
    '......oooo......',
  ];

  const GHOST = [
    '.....yyyyyy.....',
    '....y......y....',
    '.....yyyyyy.....',
    '................',
    '......gggg......',
    '....ggwwwwgg....',
    '...gwwwwwwwwg...',
    '..gwwwwwwwwwwg..',
    '..gwkkwwwwkkwg..',
    '..gwwwwwwwwwwg..',
    '..gwwwwmmwwwwg..',
    '..gwwwwwwwwwwg..',
    '..gwwwwwwwwwwg..',
    '..gwwgwwwwgwwg..',
    '..gg.gg..gg.gg..',
    '................',
  ];

  const POOP = [
    '...q....',
    '..qpq...',
    '..qppq..',
    '.qppppq.',
    '.qppppq.',
    'qppppppq',
    'qppppppq',
    '.qqqqqq.',
  ];

  const FACES = {
    normal: ['.k....k.', '.k....k.', 'a......a', '...mm...', '........'],
    blink: ['........', 'kk....kk', 'a......a', '...mm...', '........'],
    happy: ['.k....k.', 'k.k..k.k', 'a......a', '..m..m..', '...mm...'],
    sad: ['.k....k.', '.k....k.', '.c......', '...mm...', '..m..m..'],
    sick: ['k.k..k.k', '.k....k.', 'k.k..k.k', '........', '..mmmm..'],
    sleep: ['........', 'kk....kk', 'a......a', '........', '...mm...'],
    eat1: ['.k....k.', '.k....k.', 'a......a', '..mmmm..', '..mttm..'],
    eat2: ['........', 'kk....kk', 'a......a', '........', '..mmmm..'],
    no: ['kk....kk', '.k....k.', '........', '..mmmm..', '........'],
  };

  /** Moods offered in the desktop preview (the watch picks them from the pet's state). */
  const MOODS = [
    { id: 'normal', label: 'Normal' },
    { id: 'happy', label: 'Feliz' },
    { id: 'sad', label: 'Triste' },
    { id: 'eat', label: 'Comendo' },
    { id: 'sleep', label: 'Dormindo' },
    { id: 'sick', label: 'Doente' },
  ];

  const STAGES = [
    { id: 'egg', label: 'Ovo' },
    { id: 'baby', label: 'Bebê' },
    { id: 'child', label: 'Jovem' },
    { id: 'adult', label: 'Adulto' },
    { id: 'ghost', label: 'Estrelinha' },
  ];

  const DIFFICULTY = [
    { id: 'easy', label: 'Tranquilo', mult: 0.6 },
    { id: 'normal', label: 'Normal', mult: 1 },
    { id: 'hard', label: 'Exigente', mult: 1.6 },
  ];

  /** Action buttons, in the order they appear on the bottom arc of the screen. */
  const ACTIONS = [
    { id: 'feed', icon: '🍙', label: 'Comida' },
    { id: 'snack', icon: '🍬', label: 'Doce' },
    { id: 'play', icon: '🎾', label: 'Brincar' },
    { id: 'clean', icon: '🧽', label: 'Limpar' },
    { id: 'medicine', icon: '💊', label: 'Remédio' },
    { id: 'sleep', icon: '💤', label: 'Dormir' },
  ];

  /** Screen geometry as fractions of the screen size S (read by the watch app too). */
  const LAYOUT = {
    timeY: 0.152, timeSize: 0.082,
    nameY: 0.212, nameSize: 0.044,
    petY: 0.47, petPx: 0.0225,
    bubbleY: 0.275, bubbleSize: 0.044,
    ring: 0.385, buttonRadius: 0.066, iconSize: 0.06,
    angles: [150, 126, 102, 78, 54, 30],
    poops: [[0.21, 0.53], [0.79, 0.53], [0.25, 0.41], [0.75, 0.41]],
    topTapLimit: 0.25,
  };

  const DEFAULTS = {
    name: 'Tama',
    species: 'blob',
    bodyColor: SPECIES[0].colors.body,
    bellyColor: SPECIES[0].colors.belly,
    accentColor: SPECIES[0].colors.accent,
    background: '#141824',
    uiAccent: '#ff6b3d',
    difficulty: 'normal',
    sleepStart: 22,
    sleepEnd: 7,
    allowDeath: true,
    notifications: true,
    hatchSeconds: 60,
  };

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  function hexToRgb(h) {
    const n = parseInt(String(h).slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgbToHex([r, g, b]) {
    return '#' + [r, g, b].map((x) => clamp(Math.round(x), 0, 255).toString(16).padStart(2, '0')).join('');
  }
  function mix(a, b, t) {
    const x = hexToRgb(a);
    const y = hexToRgb(b);
    return rgbToHex(x.map((v, i) => v + (y[i] - v) * t));
  }

  function species(id) {
    return SPECIES.find((s) => s.id === id) || SPECIES[0];
  }

  function palette(state) {
    return {
      o: mix(state.bodyColor, '#1a1022', 0.62),
      b: state.bodyColor,
      l: state.bellyColor,
      a: state.accentColor,
      k: '#1c1820',
      m: '#3a1d2a',
      t: '#ff6f91',
      c: '#7cc8ff',
      w: '#f4f6fb',
      y: '#ffd54a',
      g: '#9aa3b5',
      p: '#8b5a2b',
      q: '#4a2e12',
    };
  }

  /**
   * Body + face overlay. `look` shifts the face 1 px sideways (the pet looks
   * where it walks); `flip` mirrors the result. Returns 16 strings of 16 chars.
   * Same algorithm as PetView.compose() in the watch app.
   */
  function compose(body, faceRows, flip, look = 0) {
    const grid = body.rows.map((r) => r.split(''));
    if (faceRows) {
      const [fx, fy] = body.face;
      faceRows.forEach((row, y) => {
        for (let x = 0; x < row.length; x++) {
          const gx = fx + x + look;
          if (row[x] !== '.' && grid[fy + y] && gx >= 0 && gx < 16) grid[fy + y][gx] = row[x];
        }
      });
    }
    return grid.map((r) => (flip ? r.reverse() : r).join(''));
  }

  /** Content of assets/pet.json inside the APK. */
  function watchConfig(state) {
    const sp = species(state.species);
    const diff = DIFFICULTY.find((d) => d.id === state.difficulty) || DIFFICULTY[1];
    return {
      version: 1,
      name: state.name,
      species: sp.id,
      colors: { background: state.background, accent: state.uiAccent },
      palette: palette(state),
      sprites: {
        egg: EGG,
        ghost: GHOST,
        poop: POOP,
        baby: sp.stages.baby,
        child: sp.stages.child,
        adult: sp.stages.adult,
      },
      faces: FACES,
      actions: ACTIONS.map((a) => a.icon),
      layout: LAYOUT,
      rules: {
        difficulty: diff.mult,
        sleepStart: state.sleepStart,
        sleepEnd: state.sleepEnd,
        allowDeath: !!state.allowDeath,
        notifications: !!state.notifications,
        hatchSeconds: state.hatchSeconds,
        stageHours: [24, 72],
      },
    };
  }

  return {
    SPECIES, EGG, GHOST, POOP, FACES, MOODS, STAGES, DIFFICULTY, ACTIONS, LAYOUT, DEFAULTS,
    clamp, mix, species, palette, compose, watchConfig,
  };
});
