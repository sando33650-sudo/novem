/* NOVEM v1.5.1 — sudoku roguelike. Code assemblé, ne pas modifier : voir src/. */
'use strict';
/* NOVEM — noyau : espace de noms, aléatoire reproductible, formats */
var N = (function () {
  const G = typeof window !== 'undefined' ? window : globalThis;
  G.N = G.N || {};
  return G.N;
})();
N.VERSION = '1.5.1';

(function () {
  function xmur3(str) {
    let h = 1779033703 ^ str.length;
    for (let i = 0; i < str.length; i++) {
      h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
      h = (h << 13) | (h >>> 19);
    }
    return function () {
      h = Math.imul(h ^ (h >>> 16), 2246822507);
      h = Math.imul(h ^ (h >>> 13), 3266489909);
      return (h ^= h >>> 16) >>> 0;
    };
  }

  // sfc32 : petit générateur rapide, état sérialisable (4 entiers)
  class RNG {
    constructor(seed) {
      if (Array.isArray(seed)) this.s = seed.slice();
      else {
        const h = xmur3(String(seed));
        this.s = [h(), h(), h(), h()];
        for (let i = 0; i < 12; i++) this.next();
      }
    }
    next() {
      let a = this.s[0] | 0, b = this.s[1] | 0, c = this.s[2] | 0, d = this.s[3] | 0;
      const t = (((a + b) | 0) + d) | 0;
      d = (d + 1) | 0;
      a = b ^ (b >>> 9);
      b = (c + (c << 3)) | 0;
      c = (c << 21) | (c >>> 11);
      c = (c + t) | 0;
      this.s[0] = a; this.s[1] = b; this.s[2] = c; this.s[3] = d;
      return (t >>> 0) / 4294967296;
    }
    int(n) { return Math.floor(this.next() * n); }
    range(a, b) { return a + this.int(b - a + 1); }
    pick(arr) { return arr[this.int(arr.length)]; }
    chance(p) { return this.next() < p; }
    shuffle(arr) {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = this.int(i + 1);
        const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
      }
      return arr;
    }
    weighted(items, w) {
      let tot = 0;
      for (const it of items) tot += Math.max(0, w(it));
      if (tot <= 0) return items.length ? this.pick(items) : null;
      let x = this.next() * tot;
      for (const it of items) {
        x -= Math.max(0, w(it));
        if (x < 0) return it;
      }
      return items[items.length - 1];
    }
  }
  N.RNG = RNG;

  N.newSeed = function () {
    const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let s = '';
    for (let i = 0; i < 8; i++) s += A[Math.floor(Math.random() * A.length)];
    return s;
  };

  N.clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function grp(s) { return s.replace(/\B(?=(\d{3})+(?!\d))/g, ' '); }

  // Nombres de score : 12 345 · 1,23 M · 4,56 Md · 7,89e15
  N.fmt = function (n) {
    if (n === Infinity) return '∞';
    if (!isFinite(n)) return '—';
    n = Math.floor(n);
    const a = Math.abs(n), sg = n < 0 ? '−' : '';
    if (a < 1e7) return sg + grp(String(a));
    if (a < 1e10) return sg + (a / 1e6).toFixed(2).replace('.', ',') + ' M';
    if (a < 1e13) return sg + (a / 1e9).toFixed(2).replace('.', ',') + ' Md';
    const e = Math.floor(Math.log10(a));
    return sg + (a / Math.pow(10, e)).toFixed(2).replace('.', ',') + 'e' + e;
  };

  // Mult : entiers groupés, décimaux à la française
  N.fmtM = function (m) {
    if (!isFinite(m)) return m === Infinity ? '∞' : '—';
    if (Math.abs(m) >= 1e7) return N.fmt(m);
    const r = Math.round(m * 100) / 100;
    if (Math.abs(r - Math.round(r)) < 1e-9) return grp(String(Math.round(r)));
    return String(r).replace('.', ',');
  };

  N.roman = function (n) {
    if (n === 0) return '0';
    const t = [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
    let s = '';
    for (const [v, l] of t) while (n >= v) { s += l; n -= v; }
    return s;
  };

  N.esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
})();

/* NOVEM — moteur sudoku : unités, solveur, générateur, résolution logique */
(function () {
  const S = (N.Sudoku = {});
  const ROW = new Uint8Array(81), COL = new Uint8Array(81), BOX = new Uint8Array(81);
  for (let i = 0; i < 81; i++) {
    ROW[i] = (i / 9) | 0;
    COL[i] = i % 9;
    BOX[i] = ((ROW[i] / 3) | 0) * 3 + ((COL[i] / 3) | 0);
  }
  // Unités : 0-8 rangées, 9-17 colonnes, 18-26 régions
  const UNITS = [];
  for (let r = 0; r < 9; r++) { const u = []; for (let c = 0; c < 9; c++) u.push(r * 9 + c); UNITS.push(u); }
  for (let c = 0; c < 9; c++) { const u = []; for (let r = 0; r < 9; r++) u.push(r * 9 + c); UNITS.push(u); }
  for (let b = 0; b < 9; b++) {
    const u = [], r0 = ((b / 3) | 0) * 3, c0 = (b % 3) * 3;
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) u.push((r0 + r) * 9 + c0 + c);
    UNITS.push(u);
  }
  const CELL_UNITS = [];
  for (let i = 0; i < 81; i++) CELL_UNITS.push([ROW[i], 9 + COL[i], 18 + BOX[i]]);
  const PEERS = [];
  for (let i = 0; i < 81; i++) {
    const s = new Set();
    for (const u of CELL_UNITS[i]) for (const j of UNITS[u]) if (j !== i) s.add(j);
    PEERS.push(Array.from(s));
  }
  const POP = new Uint8Array(512);
  for (let m = 1; m < 512; m++) POP[m] = POP[m >> 1] + (m & 1);
  const BITD = new Uint8Array(512);
  for (let d = 1; d <= 9; d++) BITD[1 << (d - 1)] = d;

  Object.assign(S, { ROW, COL, BOX, UNITS, CELL_UNITS, PEERS, POP, BITD });
  S.unitType = (u) => (u < 9 ? 'r' : u < 18 ? 'c' : 'b');
  S.unitName = (u) => (u < 9 ? 'Rangée ' + (u + 1) : u < 18 ? 'Colonne ' + (u - 8) : 'Carré ' + (u - 17));

  // Nombre de solutions (arrêt à "limit")
  S.count = function (grid, limit) {
    limit = limit || 2;
    const g = Int8Array.from(grid);
    const rm = new Int16Array(9), cm = new Int16Array(9), xm = new Int16Array(9);
    for (let i = 0; i < 81; i++) {
      const v = g[i];
      if (v) {
        const b = 1 << (v - 1);
        if ((rm[ROW[i]] | cm[COL[i]] | xm[BOX[i]]) & b) return 0;
        rm[ROW[i]] |= b; cm[COL[i]] |= b; xm[BOX[i]] |= b;
      }
    }
    let n = 0;
    function rec() {
      let best = -1, bestMask = 0, bc = 10;
      for (let i = 0; i < 81; i++) {
        if (g[i]) continue;
        const m = 511 & ~(rm[ROW[i]] | cm[COL[i]] | xm[BOX[i]]);
        const c = POP[m];
        if (c < bc) { bc = c; best = i; bestMask = m; if (c < 2) break; }
      }
      if (best < 0) { n++; return n >= limit; }
      if (bc === 0) return false;
      const r = ROW[best], c = COL[best], x = BOX[best];
      let m = bestMask;
      while (m) {
        const bit = m & -m;
        m ^= bit;
        g[best] = BITD[bit]; rm[r] |= bit; cm[c] |= bit; xm[x] |= bit;
        if (rec()) return true;
        rm[r] ^= bit; cm[c] ^= bit; xm[x] ^= bit; g[best] = 0;
      }
      return false;
    }
    rec();
    return n;
  };

  // Grille complète aléatoire
  S.solution = function (rng) {
    const g = new Int8Array(81);
    const rm = new Int16Array(9), cm = new Int16Array(9), xm = new Int16Array(9);
    function rec() {
      let best = -1, bestMask = 0, bc = 10;
      for (let i = 0; i < 81; i++) {
        if (g[i]) continue;
        const m = 511 & ~(rm[ROW[i]] | cm[COL[i]] | xm[BOX[i]]);
        const c = POP[m];
        if (c < bc) { bc = c; best = i; bestMask = m; if (c < 2) break; }
      }
      if (best < 0) return true;
      if (bc === 0) return false;
      const ds = [];
      for (let d = 1; d <= 9; d++) if (bestMask & (1 << (d - 1))) ds.push(d);
      rng.shuffle(ds);
      const r = ROW[best], c = COL[best], x = BOX[best];
      for (const d of ds) {
        const bit = 1 << (d - 1);
        g[best] = d; rm[r] |= bit; cm[c] |= bit; xm[x] |= bit;
        if (rec()) return true;
        rm[r] ^= bit; cm[c] ^= bit; xm[x] ^= bit; g[best] = 0;
      }
      return false;
    }
    rec();
    return Array.from(g);
  };

  // Candidats d'une grille (masques 9 bits) — cases vides seulement
  S.candidates = function (vals, hidden) {
    const out = new Array(81).fill(0);
    for (let i = 0; i < 81; i++) {
      if (vals[i] && !(hidden && hidden[i])) continue;
      if (vals[i]) { out[i] = 0; continue; }
      let m = 511;
      for (const p of PEERS[i]) if (vals[p] && !(hidden && hidden[p])) m &= ~(1 << (vals[p] - 1));
      out[i] = m;
    }
    return out;
  };

  // Résolution « humaine » : niveau 1 = singletons, niveau 2 = + paires, pointages, réductions
  S.logic = function (grid, level) {
    const g = Int8Array.from(grid);
    const cand = new Int16Array(81);
    let empty = 0;
    for (let i = 0; i < 81; i++) {
      if (g[i]) continue;
      empty++;
      let m = 511;
      for (const p of PEERS[i]) if (g[p]) m &= ~(1 << (g[p] - 1));
      cand[i] = m;
    }
    function place(i, d) {
      g[i] = d; cand[i] = 0; empty--;
      const b = ~(1 << (d - 1));
      for (const p of PEERS[i]) cand[p] &= b;
    }
    let guard = 0;
    while (empty > 0 && guard++ < 400) {
      let prog = false;
      for (let i = 0; i < 81; i++) {
        if (g[i]) continue;
        const m = cand[i];
        if (!m) return false;
        if (POP[m] === 1) { place(i, BITD[m]); prog = true; }
      }
      if (prog) continue;
      for (let u = 0; u < 27 && !prog; u++) {
        const cells = UNITS[u];
        for (let d = 0; d < 9; d++) {
          const b = 1 << d;
          let cnt = 0, at = -1, present = false;
          for (const i of cells) {
            if (g[i] === d + 1) { present = true; break; }
            if (!g[i] && cand[i] & b) { cnt++; at = i; }
          }
          if (present) continue;
          if (cnt === 0) return false;
          if (cnt === 1) { place(at, d + 1); prog = true; break; }
        }
      }
      if (prog) continue;
      if (level < 2) break;
      // Pointage (région → ligne) et réduction (ligne → région)
      let elim = false;
      for (let u = 0; u < 27; u++) {
        const cells = UNITS[u];
        for (let d = 0; d < 9; d++) {
          const b = 1 << d;
          const where = [];
          for (const i of cells) if (!g[i] && cand[i] & b) where.push(i);
          if (where.length < 2 || where.length > 3) continue;
          if (u >= 18) {
            const r = ROW[where[0]], c = COL[where[0]];
            if (where.every((i) => ROW[i] === r)) {
              for (const j of UNITS[r]) if (!g[j] && BOX[j] !== u - 18 && cand[j] & b) { cand[j] &= ~b; elim = true; }
            }
            if (where.every((i) => COL[i] === c)) {
              for (const j of UNITS[9 + c]) if (!g[j] && BOX[j] !== u - 18 && cand[j] & b) { cand[j] &= ~b; elim = true; }
            }
          } else {
            const x = BOX[where[0]];
            if (where.every((i) => BOX[i] === x)) {
              for (const j of UNITS[18 + x]) {
                if (g[j] || !(cand[j] & b)) continue;
                const inLine = u < 9 ? ROW[j] === u : COL[j] === u - 9;
                if (!inLine) { cand[j] &= ~b; elim = true; }
              }
            }
          }
        }
      }
      // Paires nues et paires cachées
      for (let u = 0; u < 27; u++) {
        const cells = UNITS[u].filter((i) => !g[i]);
        for (let a = 0; a < cells.length; a++) {
          const ma = cand[cells[a]];
          if (POP[ma] !== 2) continue;
          for (let b2 = a + 1; b2 < cells.length; b2++) {
            if (cand[cells[b2]] !== ma) continue;
            for (const j of cells) {
              if (j === cells[a] || j === cells[b2]) continue;
              if (cand[j] & ma) { cand[j] &= ~ma; elim = true; }
            }
          }
        }
        const pos = [];
        for (let d = 0; d < 9; d++) {
          let m = 0;
          cells.forEach((i, k) => { if (cand[i] & (1 << d)) m |= 1 << k; });
          pos.push(m);
        }
        for (let d1 = 0; d1 < 9; d1++) {
          if (POP[pos[d1] & 511] !== 2 || pos[d1] > 511) continue;
          for (let d2 = d1 + 1; d2 < 9; d2++) {
            if (pos[d2] !== pos[d1]) continue;
            const keep = (1 << d1) | (1 << d2);
            cells.forEach((i, k) => {
              if (pos[d1] & (1 << k) && cand[i] & ~keep) { cand[i] &= keep; elim = true; }
            });
          }
        }
      }
      if (!elim) break;
    }
    return empty === 0;
  };

  // Génération : symétrie centrale d'abord, puis complément libre
  // v1.4 : grille « accordée » au sac. w[d] (d = 1..9) = poids de chaque chiffre : plus il est grand,
  // plus les cases de ce chiffre ont de chances d'être vidées. Sans poids (ou poids égaux), génération classique symétrique.
  function weighted(rng, target, level, w) {
    let best = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      const sol = S.solution(rng);
      const puz = Int8Array.from(sol);
      let filled = 81;
      // tirage pondéré sans remise (horloges exponentielles) : les chiffres lourds passent en premier
      const order = [];
      for (let i = 0; i < 81; i++) order.push({ i, k: -Math.log(1 - rng.next() * 0.999999) / Math.max(0.05, w[sol[i]] || 1) });
      order.sort((a, b) => a.k - b.k);
      for (const { i } of order) {
        if (filled <= target) break;
        const v = puz[i];
        puz[i] = 0;
        if (S.count(puz, 2) !== 1 || !S.logic(puz, level)) puz[i] = v;
        else filled--;
      }
      if (!best || filled < best.filled) best = { puz: Array.from(puz), sol: Array.from(sol), filled };
      if (filled <= target + 1) break;
    }
    return best;
  }
  S.puzzle = function (rng, opts) {
    const target = opts.givens || 36, level = opts.level || 1;
    const w = opts.w;
    if (w) {
      let lo = Infinity, hi = 0;
      for (let d = 1; d <= 9; d++) { lo = Math.min(lo, w[d] || 0); hi = Math.max(hi, w[d] || 0); }
      if (hi > 0 && hi / Math.max(0.05, lo) > 1.3) return weighted(rng, target, level, w);
    }
    let best = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      const sol = S.solution(rng);
      const puz = Int8Array.from(sol);
      let filled = 81;
      const half = [];
      for (let i = 0; i <= 40; i++) half.push(i);
      rng.shuffle(half);
      for (const i of half) {
        if (filled <= target) break;
        const j = 80 - i, pair = j !== i;
        if (pair && filled - 2 < target - 1) continue;
        const vi = puz[i], vj = puz[j];
        puz[i] = 0; if (pair) puz[j] = 0;
        if (S.count(puz, 2) !== 1 || !S.logic(puz, level)) { puz[i] = vi; if (pair) puz[j] = vj; }
        else filled -= pair ? 2 : 1;
      }
      if (filled > target) {
        const rest = [];
        for (let i = 0; i < 81; i++) if (puz[i]) rest.push(i);
        rng.shuffle(rest);
        for (const i of rest) {
          if (filled <= target) break;
          const v = puz[i];
          puz[i] = 0;
          if (S.count(puz, 2) !== 1 || !S.logic(puz, level)) puz[i] = v;
          else filled--;
        }
      }
      if (!best || filled < best.filled) best = { puz: Array.from(puz), sol: Array.from(sol), filled };
      if (filled <= target + 1) break;
    }
    return best;
  };
})();

/* NOVEM — données : figures, tuiles, coffrets, veilles, reliques, gardiens, présages, paquets, consommables */
(function () {
  const by = (arr) => Object.fromEntries(arr.map((x) => [x.id || x.k, x]));

  // ── Figures (équivalent des mains de poker), montées par les Astres
  N.FIGS = [
    { k: 'esq', n: 'Pose simple', c: 5, m: 1, lc: 10, lm: 1, d: 'Tu poses des tuiles sans rien compléter.', astre: 'luna' },
    { k: 'lig', n: 'Ligne', c: 20, m: 2, lc: 15, lm: 1, d: 'Complète 1 rangée ou 1 colonne.', astre: 'mercurius' },
    { k: 'blo', n: 'Carré', c: 25, m: 2, lc: 15, lm: 1, d: 'Complète 1 carré 3×3.', astre: 'venus' },
    { k: 'tio', n: 'Trio', c: 30, m: 3, lc: 15, lm: 2, d: 'Pose 3 tuiles du même chiffre dans la même main.', astre: 'vesta', acc: 3 },
    { k: 'cro', n: 'Croix', c: 40, m: 3, lc: 20, lm: 2, d: 'Complète 1 rangée et 1 colonne en même temps.', astre: 'sol' },
    { k: 'equ', n: 'Ligne et carré', c: 45, m: 3, lc: 20, lm: 2, d: 'Complète 1 ligne (rangée ou colonne) et 1 carré en même temps.', astre: 'mars' },
    { k: 'par', n: 'Double', c: 50, m: 4, lc: 25, lm: 2, d: 'Complète 2 rangées, 2 colonnes ou 2 carrés en même temps.', astre: 'iuppiter' },
    { k: 'qua', n: 'Quatuor', c: 60, m: 5, lc: 25, lm: 3, d: 'Pose 4 tuiles du même chiffre dans la même main.', astre: 'pallas', acc: 4 },
    { k: 'tri', n: 'Triple', c: 70, m: 5, lc: 30, lm: 3, d: 'Complète 3 lignes ou carrés en même temps.', astre: 'saturnus' },
    { k: 'con', n: 'Quadruple', c: 100, m: 8, lc: 40, lm: 4, d: 'Complète 4 lignes ou carrés en même temps, ou plus.', astre: 'firmamentum' },
    { k: 'gli', n: 'Grande ligne', c: 110, m: 9, lc: 40, lm: 4, d: 'Aligne 3 carrés pleins, à l’horizontale ou à la verticale. Ton coup doit terminer l’un d’eux.', astre: 'uranus', al: [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8]] },
    { k: 'qui', n: 'Quintette', c: 120, m: 9, lc: 40, lm: 4, d: 'Pose 5 tuiles du même chiffre (ou plus) dans la même main.', astre: 'ceres', acc: 5 },
    { k: 'dia', n: 'Diagonale', c: 125, m: 10, lc: 45, lm: 4, d: 'Aligne 3 carrés pleins en diagonale. Ton coup doit terminer l’un d’eux.', astre: 'neptunus', al: [[0, 4, 8], [2, 4, 6]] },
    { k: 'coi', n: 'Quatre coins', c: 140, m: 11, lc: 45, lm: 5, d: 'Remplis les 4 carrés des coins de la grille. Ton coup doit terminer l’un d’eux.', astre: 'iuno', al: [[0, 2, 6, 8]] },
    { k: 'ple', n: 'Plénitude', c: 150, m: 12, lc: 50, lm: 5, d: 'Remplis toute la grille. Après un Gardien, 20 cases vides ou moins te donnent 4 mains pour la finir.', astre: 'primum' },
  ];
  // Accords : 3, 4, 5 tuiles (ou plus) du même chiffre posées dans une même main
  N.ACC_FIG = (n) => (n >= 5 ? 'qui' : n === 4 ? 'qua' : n === 3 ? 'tio' : null);
  N.figLabel = (fk, accD) => N.FIG_BY[fk].n + (accD && N.FIG_BY[fk].acc ? ' de ' + accD : '');
  N.FIG_BY = by(N.FIGS);
  // v1.4.4 : figures de carrés alignés. La main doit compléter au moins un carré de l'alignement ; `full(b)` dit si le carré b est plein.
  N.alignments = function (done, full) {
    const out = [];
    if (done.length) for (const f of N.FIGS) if (f.al) {
      const sets = f.al.filter((bs) => bs.some((b) => done.includes(b)) && bs.every(full));
      if (sets.length) out.push({ k: f.k, boxes: Array.from(new Set([].concat(...sets))) });
    }
    return out;
  };
  N.classify = function (k, full) {
    if (full) return 'ple';
    const n = k.r + k.c + k.b;
    if (n >= 4) return 'con';
    if (n === 3) return 'tri';
    if (n === 2) {
      if (k.r && k.c) return 'cro';
      if (k.b && (k.r || k.c)) return 'equ';
      return 'par';
    }
    if (n === 1) return k.b ? 'blo' : 'lig';
    return 'esq';
  };

  // ── Tuiles
  // Effets des tuiles. d : description complète (guide, fiches) ; s : version courte pour la ligne sous la main ;
  // how : comment l'obtenir ; tal : effet d'une édition posée sur un talisman.
  N.ENH = {
    grav: { n: 'Gravée', d: 'Quand elle marque : <c>+30 Chips</c>.', s: '<c>+30 Chips</c> quand elle marque.', how: 'Arcane <k>La Lune</k> (jusqu’à 3 tuiles)' },
    ard: { n: 'Ardente', d: 'Quand elle marque : <m>+4 Mult</m>.', s: '<m>+4 Mult</m> quand elle marque.', how: 'Arcane <k>L’Impératrice</k>' },
    cri: { n: 'Cristal', d: 'Quand elle marque : <x>×2 Mult</x>. Après la main, elle a 1 chance sur 4 de se briser : elle quitte alors ton sac.', s: '<x>×2 Mult</x> quand elle marque, mais peut se briser.', how: 'Arcane <k>La Justice</k>' },
    fer: { n: 'Fer', d: 'Si elle reste dans ta main quand tu joues, sans être posée : <x>×1,5 Mult</x>.', s: '<x>×1,5 Mult</x> si tu la gardes en main en jouant.', how: 'Arcane <k>L’Empereur</k>' },
    or: { n: 'Or', d: 'Si elle est encore dans ta main à la fin de l’épreuve : <g>+$3</g>.', s: '<g>+$3</g> si elle est en main à la fin de l’épreuve.', how: 'Arcane <k>Le Diable</k>' },
    for: { n: 'Fortune', d: 'Quand elle marque : 1 chance sur 5 de donner <m>+20 Mult</m>, et 1 chance sur 15 de donner <g>+$20</g>.', s: 'chance de <m>+20 Mult</m> ou de <g>+$20</g> quand elle marque.', how: 'Arcane <k>Le Bateleur</k>' },
    cam: { n: 'Caméléon', d: 'Se pose sur n’importe quelle case vide et prend le chiffre de cette case : jamais d’erreur. Elle marque comme ce chiffre.', s: 'se pose sur n’importe quelle case vide.', how: 'Arcane <k>Le Mat</k>' },
    mir: { n: 'Miroir', d: 'Compte pour <k>deux tuiles</k> dans un Trio, un Quatuor ou un Quintette : deux 7 et un Miroir 7 font un Quatuor.', s: 'compte pour deux tuiles dans un Trio ou mieux.', how: 'Arcane <k>As de Coupes</k>' },
    amb: { n: 'Ambre', d: (t) => 'Quand elle marque : <c>+' + (10 + ((t && t.amb) || 0)) + ' Chips</c>, puis elle gagne <c>+5 Chips</c> de plus, pour toujours.', s: (t) => '<c>+' + (10 + ((t && t.amb) || 0)) + ' Chips</c> quand elle marque, puis <c>+5</c> à chaque fois.', how: 'Arcane <k>As de Deniers</k>' },
    bou: { n: 'Bouture', d: 'Quand elle marque : 1 chance sur 4 d’ajouter à ton sac une copie simple de son chiffre, au plus une fois par main.', s: 'peut ajouter à ton sac une copie de son chiffre.', how: 'Arcane <k>As de Bâtons</k>' },
  };
  N.enhDesc = (id, t) => { const e = N.ENH[id]; return !e ? '' : typeof e.d === 'function' ? e.d(t) : e.d; };
  N.SEALS = {
    rouge: { n: 'Sceau rouge', d: 'Tous ses effets se déclenchent <k>deux fois</k> : quand elle marque (son chiffre, son amélioration, son édition et les talismans) et quand elle agit depuis ta main (Fer).', s: 'tous ses effets se déclenchent deux fois.', how: 'Éclipse <k>Pulsar</k>' },
    or: { n: 'Sceau d’or', d: 'Quand tu la poses sur la grille : <g>+$3</g>.', s: '<g>+$3</g> quand tu la poses.', how: 'Éclipse <k>Quasar</k>' },
    bleu: { n: 'Sceau bleu', d: 'Si elle est encore dans ta main à la fin de l’épreuve : crée l’Astre de la dernière figure jouée, s’il te reste une place de consommable.', s: 'en main à la fin de l’épreuve : crée un Astre.', how: 'Éclipse <k>Magnétar</k>' },
    violet: { n: 'Sceau violet', d: 'Quand tu la défausses : crée un Arcane au hasard, s’il te reste une place de consommable.', s: 'défaussée, elle crée un Arcane.', how: 'Éclipse <k>Nébuleuse</k>' },
  };
  N.EDS = {
    lun: { n: 'Lunaire', d: 'Quand elle marque : <c>+50 Chips</c>.', s: '<c>+50 Chips</c> quand elle marque.', tal: '<c>+50 Chips</c> à chaque main jouée.', how: 'Éclipse <k>Équinoxe</k> pour une tuile, Arcane <k>La Roue de Fortune</k> pour un talisman' },
    sol: { n: 'Solaire', d: 'Quand elle marque : <m>+10 Mult</m>.', s: '<m>+10 Mult</m> quand elle marque.', tal: '<m>+10 Mult</m> à chaque main jouée.', how: 'Éclipse <k>Équinoxe</k> pour une tuile, Arcane <k>La Roue de Fortune</k> pour un talisman' },
    ste: { n: 'Stellaire', d: 'Quand elle marque : <x>×1,5 Mult</x>.', s: '<x>×1,5 Mult</x> quand elle marque.', tal: '<x>×1,5 Mult</x> à chaque main jouée.', how: 'Éclipse <k>Équinoxe</k> pour une tuile, Arcane <k>La Roue de Fortune</k> pour un talisman' },
    nea: { n: 'Néant', talOnly: true, d: 'Sur un talisman seulement : il ne prend pas de place, tu gagnes <k>un emplacement de talisman</k>.', s: '', tal: '<k>+1</k> emplacement de talisman.', how: 'Éclipse <k>Supernova</k> · parfois au Bazar' },
  };

  // ── Paramètres de base d'une partie
  N.BASE = { hand: 8, plays: 4, discards: 3, place: 5, disc: 5, tal: 5, cons: 2, icap: 5, reroll: 5, shop: 2, discount: 0, free: 0, rev: 0, astW: 0, arcW: 0 };

  // ── Coffrets (decks)
  N.DECKS = [
    { id: 'ivoire', n: 'Coffret d’Ivoire', d: 'Le coffret classique : 45 tuiles, cinq de chaque chiffre.', col: '#efe4c8' },
    { id: 'ecarlate', n: 'Coffret Écarlate', d: '<k>+1 défausse</k> par épreuve.', mods: { discards: 1 }, col: '#d8432f' },
    { id: 'azur', n: 'Coffret Azur', d: '<k>+1 main</k> par épreuve.', mods: { plays: 1 }, col: '#3d7cff' },
    { id: 'dore', n: 'Coffret Doré', d: 'Commence avec <g>$10</g> de plus.', money: 10, col: '#e2b33c' },
    { id: 'ebene', n: 'Coffret d’Ébène', d: '<k>+1</k> emplacement de talisman, mais <k>−1 main</k> par épreuve.', mods: { tal: 1, plays: -1 }, col: '#2a2633', unlock: { t: 'ante', v: 4, d: 'Atteins la Sphère 4.' } },
    { id: 'celeste', n: 'Coffret Céleste', d: 'Commence avec la <k>Longue-vue</k> et <k>+1 niveau</k> pour toutes les figures. <k>−1</k> emplacement de consommable.', relics: ['longuevue'], allLvl: 1, mods: { cons: -1 }, col: '#57c7e8', unlock: { t: 'astres', v: 15, d: 'Utilise 15 Astres.' } },
    { id: 'arcanique', n: 'Coffret Arcanique', d: 'Commence avec le <k>Grimoire</k> et deux Arcanes <k>Le Mat</k>.', relics: ['grimoire'], cons: [['arc', 'mat'], ['arc', 'mat']], col: '#9b5de5', unlock: { t: 'arcanes', v: 15, d: 'Utilise 15 Arcanes.' } },
    { id: 'prisme', n: 'Coffret Prismatique', d: 'Une tuile de chaque chiffre est un <k>Caméléon</k>. Commence avec <g>$2</g> de moins.', cam: true, money: -2, col: '#ff8fd8', unlock: { t: 'win', v: 1, d: 'Gagne une partie.' } },
    { id: 'tortue', n: 'Coffret de la Tortue', d: 'Commence avec le talisman <k>Lo Shu</k>, éternel.', tals: ['lo_shu'], col: '#2fbf9b', unlock: { t: 'plen', v: 1, d: 'Réussis une Plénitude.' } },
  ];
  N.DECK_BY = by(N.DECKS);

  // ── Veilles (difficultés)
  N.STAKES = [
    { n: 'Aube', d: 'Les règles de base.' },
    { n: 'Crépuscule', d: 'La Petite épreuve ne rapporte plus d’argent.' },
    { n: 'Nuit', d: 'Les objectifs montent plus vite.' },
    { n: 'Minuit', d: '<k>−1 défausse</k> par épreuve.', mods: { discards: -1 } },
    { n: 'Nuit noire', d: 'Les objectifs montent encore plus vite.' },
    { n: 'Abîme', d: '<k>−1</k> taille de main.', mods: { hand: -1 } },
  ];
  // Objectif de base par Sphère (Petite ×1, Grande ×1,5, Gardien ×2)
  N.TARGETS = [
    [300, 700, 1500, 3200, 6000, 10500, 17000, 26000, 40000],
    [300, 850, 2100, 4800, 9500, 17000, 29000, 46000, 72000],
    [300, 1000, 2800, 7000, 14000, 27000, 48000, 80000, 130000],
  ];
  // Grilles : [indices visés, niveau de logique] par Sphère
  N.GRID_SPEC = [[40, 1], [38, 1], [37, 1], [36, 2], [35, 2], [34, 2], [33, 2], [32, 2], [31, 2]];

  N.SPHERES = ['Luna', 'Mercurius', 'Venus', 'Sol', 'Mars', 'Iuppiter', 'Saturnus', 'Firmamentum', 'Primum Mobile'];
  // Glyphes astronomiques des sphères (ornements de titres)
  N.SPHERE_GLYPHS = ['☽', '☿', '♀', '☉', '♂', '♃', '♄', '✶', '⁂'];

  // ── Reliques (bons permanents, une par Sphère)
  N.RELICS = [
    { id: 'sablier', n: 'Sablier', d: '<k>+1 main</k> par épreuve.', mods: { plays: 1 }, icon: 'hourglass' },
    { id: 'clepsydre', n: 'Clepsydre', d: '<k>+1 main</k> supplémentaire par épreuve.', req: 'sablier', mods: { plays: 1 }, icon: 'drop' },
    { id: 'corbeille', n: 'Corbeille', d: '<k>+1 défausse</k> par épreuve.', mods: { discards: 1 }, icon: 'basket' },
    { id: 'brasier', n: 'Brasier', d: '<k>+1 défausse</k> supplémentaire par épreuve.', req: 'corbeille', mods: { discards: 1 }, icon: 'flame' },
    { id: 'bourse', n: 'Bourse', d: 'Plafond des intérêts porté à <g>$10</g>.', mods: { icap: 5 }, icon: 'bag' },
    { id: 'coffre', n: 'Coffre-fort', d: 'Plafond des intérêts porté à <g>$20</g>.', req: 'bourse', mods: { icap: 10 }, icon: 'chest' },
    { id: 'gibeciere', n: 'Gibecière', d: '<k>+1</k> taille de main.', mods: { hand: 1 }, icon: 'satchel' },
    { id: 'grande_gib', n: 'Grande gibecière', d: '<k>+1</k> taille de main supplémentaire.', req: 'gibeciere', mods: { hand: 1 }, icon: 'satchel' },
    { id: 'doigte', n: 'Doigté', d: '<k>+1 tuile</k> maximum par main.', mods: { place: 1 }, icon: 'hand' },
    { id: 'virtuose', n: 'Virtuosité', d: '<k>+1 tuile</k> maximum supplémentaire par main.', req: 'doigte', mods: { place: 1 }, icon: 'hand' },
    { id: 'longuevue', n: 'Longue-vue', d: 'Les Astres sont deux fois plus fréquents en boutique.', mods: { astW: 1 }, icon: 'spyglass' },
    { id: 'telescope', n: 'Télescope', d: 'Les paquets célestes contiennent toujours l’Astre de ta figure la plus jouée.', req: 'longuevue', icon: 'telescope' },
    { id: 'grimoire', n: 'Grimoire', d: 'Les Arcanes sont deux fois plus fréquents en boutique.', mods: { arcW: 1 }, icon: 'book' },
    { id: 'bibliotheque', n: 'Bibliothèque', d: '<k>+1</k> emplacement de consommable.', req: 'grimoire', mods: { cons: 1 }, icon: 'books' },
    { id: 'ristourne', n: 'Ristourne', d: 'Tout coûte <k>25 %</k> de moins en boutique.', mods: { discount: 25 }, icon: 'tag' },
    { id: 'liquidation', n: 'Liquidation', d: 'Tout coûte <k>50 %</k> de moins en boutique.', req: 'ristourne', mods: { discount: 25 }, icon: 'tag' },
    { id: 'reassort', n: 'Réassort', d: 'Les relances coûtent <g>$2</g> de moins.', mods: { reroll: -2 }, icon: 'dice' },
    { id: 'abondance', n: 'Abondance', d: 'Les relances coûtent encore <g>$2</g> de moins.', req: 'reassort', mods: { reroll: -2 }, icon: 'dice' },
    { id: 'buvard', n: 'Buvard', d: '1 erreur gratuite par épreuve.', mods: { free: 1 }, icon: 'eraser' },
    { id: 'encre', n: 'Encre sympathique', d: '2 erreurs gratuites de plus par épreuve.', req: 'buvard', mods: { free: 2 }, icon: 'quill' },
    { id: 'vitrine', n: 'Vitrine', d: '<k>+1 article</k> en boutique.', mods: { shop: 1 }, icon: 'shop' },
    { id: 'galerie', n: 'Galerie', d: '<k>+1 article</k> supplémentaire en boutique.', req: 'vitrine', mods: { shop: 1 }, icon: 'shop' },
    { id: 'lanterne', n: 'Lanterne', d: 'Révèle <k>2 cases</k> au début de chaque épreuve.', mods: { rev: 2 }, icon: 'lantern' },
    { id: 'phare', n: 'Phare', d: 'Révèle <k>3 cases</k> de plus au début de chaque épreuve.', req: 'lanterne', mods: { rev: 3 }, icon: 'tower' },
    { id: 'planetaire', n: 'Planétaire', d: 'Chaque Gardien vaincu donne <k>+1 niveau</k> à ta figure la plus jouée.', icon: 'orbit' },
    { id: 'armillaire', n: 'Sphère armillaire', d: '<k>+1</k> emplacement de talisman.', req: 'planetaire', mods: { tal: 1 }, icon: 'astrolabe' },
  ];
  N.RELIC_BY = by(N.RELICS);

  // ── Gardiens (épreuves de boss)
  N.BOSSES = [
    { id: 'mur', n: 'Le Mur', d: 'Objectif colossal.', min: 2, tm: 4, col: '#8b5e3c', icon: 'wall' },
    { id: 'aiguille', n: 'L’Aiguille', d: 'Une seule main sur une grille presque pleine, avec 3 tuiles de plus.', min: 2, tm: 1.5, col: '#6c8a9a', icon: 'needle' },
    { id: 'avare', n: 'L’Avare', d: 'Aucune défausse.', min: 1, col: '#a3843b', icon: 'purse' },
    { id: 'brouillard', n: 'Le Brouillard', d: 'Un tiers des indices sont masqués.', min: 1, col: '#7d8aa6', icon: 'fog' },
    { id: 'impair', n: 'L’Impair', d: 'Les chiffres impairs ne marquent pas.', min: 1, col: '#c0563d', icon: 'digit:1' },
    { id: 'pair', n: 'Le Pair', d: 'Les chiffres pairs ne marquent pas.', min: 1, col: '#3d7cc0', icon: 'digit:2' },
    { id: 'joug', n: 'Le Joug', d: 'Chaque main doit poser exactement 5 tuiles.', min: 1, col: '#7a6a5a', icon: 'yoke' },
    { id: 'oeil', n: 'L’Œil', d: 'Aucune figure, hors Pose simple, ne peut être jouée deux fois.', min: 3, col: '#3e9fb0', icon: 'eye' },
    { id: 'bouche', n: 'La Bouche', d: 'Après ta première figure (hors Pose simple), seule celle-ci est permise.', min: 2, col: '#c04a6b', icon: 'mouth' },
    { id: 'crochet', n: 'Le Crochet', d: 'Après chaque main, défausse 2 tuiles au hasard.', min: 1, col: '#9a4040', icon: 'hook' },
    { id: 'dent', n: 'La Dent', d: '<g>−$1</g> par tuile posée.', min: 3, col: '#b9a37a', icon: 'fang' },
    { id: 'bras', n: 'Le Bras', d: 'La figure jouée perd 1 niveau.', min: 2, col: '#6a4fa0', icon: 'arm' },
    { id: 'silex', n: 'Le Silex', d: 'Chips et Mult de base divisés par deux.', min: 2, col: '#8a8f99', icon: 'flint' },
    { id: 'rempart', n: 'Le Rempart', d: 'Seuls les carrés comptent : rangées et colonnes ne se complètent plus.', min: 3, col: '#5e6b4f', icon: 'box' },
    { id: 'dedale', n: 'Le Dédale', d: 'Les carrés ne comptent pas : seules rangées et colonnes se complètent.', min: 2, col: '#4f6b6b', icon: 'maze' },
    { id: 'ombre', n: 'L’Ombre', d: 'Les indices ne marquent pas.', min: 1, col: '#4a4560', icon: 'shadow' },
    { id: 'voile', n: 'Le Voile', d: 'Une tuile sur quatre est piochée face cachée.', min: 2, col: '#7b5ea8', icon: 'veil' },
    { id: 'plomb', n: 'Le Plomb', d: '<k>−1</k> taille de main.', min: 1, col: '#5d6470', icon: 'weight' },
    { id: 'maree', n: 'La Marée', d: 'Après chaque main, 2 de tes tuiles posées s’effacent.', min: 4, col: '#2f7fa8', icon: 'wave' },
    { id: 'cloitre', n: 'Le Cloître', d: 'Les tuiles d’une même main doivent être dans le même carré.', min: 2, col: '#8a6d4b', icon: 'cloister' },
    { id: 'aligne', n: 'L’Alignement', d: 'Les tuiles d’une même main doivent partager une rangée ou une colonne.', min: 3, col: '#a07c3a', icon: 'align' },
    { id: 'horloge', n: 'L’Horloge', d: '40 secondes par main.', min: 3, col: '#b0763a', icon: 'clock' },
    { id: 'tyran', n: 'Le Tyran', d: 'La Pose simple ne marque rien.', min: 3, col: '#8c2f39', icon: 'crown' },
    { id: 'sangsue', n: 'La Sangsue', d: 'Un talisman au hasard est désactivé.', min: 2, col: '#5a7a3a', icon: 'leech' },
    // Gardiens ultimes (9ᵉ Sphère)
    { id: 'mobile', n: 'Le Premier Mobile', d: 'La grille pivote d’un quart de tour après chaque main.', fin: true, col: '#e0a83e', icon: 'spiral' },
    { id: 'archonte', n: 'L’Archonte', d: 'Objectif titanesque.', fin: true, tm: 6, col: '#b0305a', icon: 'archon' },
    { id: 'gouffre', n: 'Le Gouffre', d: 'À chaque main, un talisman au hasard est désactivé.', fin: true, col: '#3a2a5e', icon: 'void' },
    { id: 'linceul', n: 'Le Linceul', d: 'La moitié des indices sont masqués. Aucune aide aux notes.', fin: true, col: '#6f7f8f', icon: 'veil' },
    { id: 'empyree', n: 'L’Empyrée', d: 'Toutes les figures jouent au niveau 1.', fin: true, col: '#f0d27a', icon: 'sun' },
  ];
  N.BOSS_BY = by(N.BOSSES);

  // ── Présages (récompenses pour passer une épreuve)
  N.PRESAGES = [
    { id: 'invest', n: 'Investissement', d: '<g>+$20</g> après avoir vaincu le prochain Gardien.', min: 2, icon: 'coins' },
    { id: 'corne', n: 'Corne d’abondance', d: 'Double ton argent (max. <g>+$20</g>).', min: 1, icon: 'horn' },
    { id: 'rare', n: 'Présage rare', d: 'La prochaine boutique offre un talisman <k>Rare</k> gratuit.', min: 1, icon: 'gem' },
    { id: 'insolite', n: 'Présage insolite', d: 'La prochaine boutique offre un talisman <k>Peu commun</k> gratuit.', min: 1, icon: 'spark4' },
    { id: 'irise', n: 'Présage irisé', d: 'Le prochain talisman de la boutique devient <k>Stellaire</k> et gratuit.', min: 2, icon: 'prism' },
    { id: 'coupon', n: 'Coupon', d: 'Les premiers articles de la prochaine boutique sont gratuits.', min: 1, icon: 'tag' },
    { id: 'de', n: 'Dé pipé', d: 'Les relances de la prochaine boutique commencent à <g>$0</g>.', min: 1, icon: 'dice' },
    { id: 'p_celeste', n: 'Présage céleste', d: 'Ouvre un Méga paquet céleste gratuit.', min: 1, icon: 'planet', pack: 'ast_m' },
    { id: 'p_arcane', n: 'Présage arcane', d: 'Ouvre un Méga paquet d’Arcanes gratuit.', min: 1, icon: 'cards', pack: 'arc_m' },
    { id: 'p_cabinet', n: 'Présage du cabinet', d: 'Ouvre un Méga paquet de Talismans gratuit.', min: 1, icon: 'chest', pack: 'tal_m' },
    { id: 'p_eclipse', n: 'Présage d’éclipse', d: 'Ouvre un paquet d’Éclipses gratuit.', min: 2, icon: 'eclipse', pack: 'ecl_n' },
    { id: 'gemeaux', n: 'Gémeaux', d: 'Le prochain présage obtenu est doublé.', min: 1, icon: 'twins' },
    { id: 'filante', n: 'Étoile filante', d: '<g>+$5</g> par épreuve passée dans la partie.', min: 2, icon: 'comet' },
    { id: 'orbital', n: 'Présage orbital', d: '<k>+3 niveaux</k> pour une figure.', min: 2, icon: 'orbit' },
    { id: 'p_relique', n: 'Présage de la relique', d: 'La prochaine boutique propose une relique de plus.', min: 1, icon: 'key' },
    { id: 'p_temps', n: 'Présage du temps', d: '<k>+1 main</k> lors de la prochaine épreuve.', min: 1, icon: 'hourglass' },
  ];
  N.PRESAGE_BY = by(N.PRESAGES);

  // ── Paquets
  N.PACKS = [
    { id: 'arc_n', kind: 'arc', n: 'Paquet d’Arcanes', size: 3, pick: 1, cost: 4, w: 4 },
    { id: 'arc_j', kind: 'arc', n: 'Grand paquet d’Arcanes', size: 5, pick: 1, cost: 6, w: 2 },
    { id: 'arc_m', kind: 'arc', n: 'Méga paquet d’Arcanes', size: 5, pick: 2, cost: 8, w: 0.5 },
    { id: 'ast_n', kind: 'ast', n: 'Paquet céleste', size: 3, pick: 1, cost: 4, w: 4 },
    { id: 'ast_j', kind: 'ast', n: 'Grand paquet céleste', size: 5, pick: 1, cost: 6, w: 2 },
    { id: 'ast_m', kind: 'ast', n: 'Méga paquet céleste', size: 5, pick: 2, cost: 8, w: 0.5 },
    { id: 'tui_n', kind: 'tui', n: 'Paquet de Tuiles', size: 3, pick: 1, cost: 4, w: 4 },
    { id: 'tui_j', kind: 'tui', n: 'Grand paquet de Tuiles', size: 5, pick: 1, cost: 6, w: 2 },
    { id: 'tui_m', kind: 'tui', n: 'Méga paquet de Tuiles', size: 5, pick: 2, cost: 8, w: 0.5 },
    { id: 'tal_n', kind: 'tal', n: 'Paquet de Talismans', size: 2, pick: 1, cost: 4, w: 1.2 },
    { id: 'tal_j', kind: 'tal', n: 'Grand paquet de Talismans', size: 4, pick: 1, cost: 6, w: 0.6 },
    { id: 'tal_m', kind: 'tal', n: 'Méga paquet de Talismans', size: 4, pick: 2, cost: 8, w: 0.15 },
    { id: 'ecl_n', kind: 'ecl', n: 'Paquet d’Éclipses', size: 2, pick: 1, cost: 4, w: 0.6 },
    { id: 'ecl_j', kind: 'ecl', n: 'Grand paquet d’Éclipses', size: 4, pick: 1, cost: 6, w: 0.3 },
    { id: 'ecl_m', kind: 'ecl', n: 'Méga paquet d’Éclipses', size: 4, pick: 2, cost: 8, w: 0.07 },
  ];
  N.PACK_BY = by(N.PACKS);
  N.PACK_KIND = {
    arc: { n: 'Arcanes', d: 'Choisis des Arcanes à utiliser sur des tuiles de ton coffret.' },
    ast: { n: 'Astres', d: 'Choisis des Astres pour améliorer tes figures.' },
    tui: { n: 'Tuiles', d: 'Choisis des tuiles à ajouter à ton coffret.' },
    tal: { n: 'Talismans', d: 'Choisis des talismans.' },
    ecl: { n: 'Éclipses', d: 'Choisis des Éclipses, puissantes mais risquées.' },
  };

  // ── Consommables
  const E = () => N.E;
  const T = (run, u) => N.E.tile(run, u);
  const enh = (e) => (run, tiles, ev) => tiles.forEach((t) => { t.enh = e; ev.push({ t: 'tile', uid: t.uid }); });
  const seal = (s) => (run, tiles, ev) => tiles.forEach((t) => { t.seal = s; ev.push({ t: 'tile', uid: t.uid }); });

  N.ARC = [
    { id: 'mat', n: 'Le Mat', num: 0, icon: 'jester', d: 'Transforme jusqu’à 2 tuiles en <k>Caméléons</k>.', sel: [1, 2], use: enh('cam') },
    { id: 'bateleur', n: 'Le Bateleur', num: 1, icon: 'wand', d: 'Transforme jusqu’à 2 tuiles en tuiles <k>Fortune</k>.', sel: [1, 2], use: enh('for') },
    { id: 'papesse', n: 'La Papesse', num: 2, icon: 'book', d: 'Révèle <k>3 cases</k> de la grille. Pendant une épreuve.', blind: true, use: (run, t, ev) => E().reveal(run, 3, ev) },
    { id: 'imperatrice', n: 'L’Impératrice', num: 3, icon: 'crown', d: 'Transforme jusqu’à 2 tuiles en tuiles <k>Ardentes</k>.', sel: [1, 2], use: enh('ard') },
    { id: 'empereur', n: 'L’Empereur', num: 4, icon: 'shield', d: 'Transforme jusqu’à 2 tuiles en tuiles de <k>Fer</k>.', sel: [1, 2], use: enh('fer') },
    { id: 'pape', n: 'Le Pape', num: 5, icon: 'keys', d: 'Crée jusqu’à 2 <k>Astres</k> aléatoires (si place).', can: (run) => E().consRoom(run) > 0, use: (run, t, ev) => { E().createRandomCons(run, 'ast', ev); E().createRandomCons(run, 'ast', ev); } },
    { id: 'amoureux', n: 'L’Amoureux', num: 6, icon: 'hearts', d: 'Choisis 2 tuiles : la première devient une copie exacte de la seconde.', sel: [2, 2], use: (run, t, ev) => { const [a, b] = t; a.d = b.d; a.enh = b.enh; a.seal = b.seal; a.ed = b.ed; ev.push({ t: 'tile', uid: a.uid }); } },
    { id: 'chariot', n: 'Le Chariot', num: 7, icon: 'chariot', d: '<k>+1 tuile</k> maximum par main pour cette épreuve.', blind: true, use: (run) => { run.B.bonusPlace++; } },
    { id: 'justice', n: 'La Justice', num: 8, icon: 'scales', d: 'Transforme 1 tuile en <k>Cristal</k>.', sel: [1, 1], use: enh('cri') },
    { id: 'ermite', n: 'L’Ermite', num: 9, icon: 'lantern', d: '<g>+$2</g> par emplacement de talisman vide (max. <g>$10</g>).', use: (run, t, ev) => { const n = Math.min(10, 2 * Math.max(0, E().params(run).tal - run.tals.length)); E().gain(run, n, ev); } },
    { id: 'roue', n: 'La Roue de Fortune', num: 10, icon: 'wheel', d: '1 chance sur 3 : ajoute une édition <k>Lunaire</k>, <k>Solaire</k> ou <k>Stellaire</k> à un talisman sans édition.', can: (run) => run.tals.some((s) => !s.ed), use: (run, t, ev) => E().wheel(run, ev) },
    { id: 'force', n: 'La Force', num: 11, icon: 'lion', d: 'Augmente de 1 le chiffre de jusqu’à 2 tuiles (le 9 devient 1).', sel: [1, 2], use: (run, t, ev) => t.forEach((x) => { x.d = (x.d % 9) + 1; ev.push({ t: 'tile', uid: x.uid }); }) },
    { id: 'pendu', n: 'Le Pendu', num: 12, icon: 'hanged', d: 'Détruit jusqu’à 2 tuiles.', sel: [1, 2], use: (run, t, ev) => E().destroyTiles(run, t.map((x) => x.uid), ev) },
    { id: 'sansnom', n: 'L’Arcane sans nom', num: 13, icon: 'scythe', d: 'Choisis 2 ou 3 tuiles : elles prennent le chiffre de la dernière choisie.', sel: [2, 3], use: (run, t, ev) => { const last = t[t.length - 1]; t.forEach((x) => { if (x !== last) { x.d = last.d; if (x.enh === 'cam') x.enh = null; ev.push({ t: 'tile', uid: x.uid }); } }); } },
    { id: 'temperance', n: 'Tempérance', num: 14, icon: 'cups', d: '<k>+2 défausses</k> pour cette épreuve.', blind: true, use: (run) => { run.B.discards += 2; } },
    { id: 'diable', n: 'Le Diable', num: 15, icon: 'devil', d: 'Transforme jusqu’à 2 tuiles en tuiles d’<k>Or</k>.', sel: [1, 2], use: enh('or') },
    { id: 'maison', n: 'La Maison Dieu', num: 16, icon: 'tower', d: 'Défausse toute ta main et repioche, sans coût.', blind: true, use: (run, t, ev) => E().mulligan(run, ev) },
    { id: 'etoile', n: 'L’Étoile', num: 17, icon: 'star5', d: '<k>+1 niveau</k> pour la dernière figure jouée.', can: (run) => !!run.lastFig, use: (run, t, ev) => E().levelUp(run, run.lastFig, 1, ev) },
    { id: 'lune', n: 'La Lune', num: 18, icon: 'moon', d: 'Transforme jusqu’à 3 tuiles en tuiles <k>Gravées</k>.', sel: [1, 3], use: enh('grav') },
    { id: 'soleil', n: 'Le Soleil', num: 19, icon: 'sun', d: '<k>+1 main</k> pour cette épreuve.', blind: true, use: (run) => { run.B.plays++; } },
    { id: 'jugement', n: 'Le Jugement', num: 20, icon: 'trumpet', d: 'Crée un talisman aléatoire (si place).', can: (run) => E().talRoom(run) > 0, use: (run, t, ev) => E().createRandomTal(run, ev) },
    { id: 'monde', n: 'Le Monde', num: 21, icon: 'globe', d: 'Ajoute à ton coffret <k>2 tuiles améliorées</k> aléatoires.', use: (run, t, ev) => { for (let k = 0; k < 2; k++) E().addTile(run, E().randomTile(run, { enh: 1 }), ev); } },
    // Arcanes mineurs (v1.4) : les quatre As
    { id: 'as_coupes', n: 'As de Coupes', mark: 'As', icon: 'chalice', d: 'Transforme jusqu’à 2 tuiles en <k>Miroirs</k> : elles comptent double dans un Trio, un Quatuor ou un Quintette.', sel: [1, 2], use: enh('mir') },
    { id: 'as_deniers', n: 'As de Deniers', mark: 'As', icon: 'pentacle', d: 'Transforme jusqu’à 2 tuiles en tuiles d’<k>Ambre</k> : leurs Chips grandissent à chaque fois qu’elles marquent.', sel: [1, 2], use: enh('amb') },
    { id: 'as_batons', n: 'As de Bâtons', mark: 'As', icon: 'sprout', d: 'Transforme 1 tuile en <k>Bouture</k> : elle peut se copier dans ton sac quand elle marque.', sel: [1, 1], use: enh('bou') },
    { id: 'as_epees', n: 'As d’Épées', mark: 'As', icon: 'sword', d: 'Choisis 1 tuile : <k>3 tuiles</k> au hasard de ton sac prennent son chiffre.', sel: [1, 1], use: (run, t, ev) => E().converge(run, t[0], 3, ev) },
  ];

  const AST_NAMES = { vesta: 'Vesta', pallas: 'Pallas', ceres: 'Cérès', uranus: 'Uranus', neptunus: 'Neptunus', iuno: 'Iuno', luna: 'Luna', mercurius: 'Mercurius', venus: 'Venus', sol: 'Sol', mars: 'Mars', iuppiter: 'Iuppiter', saturnus: 'Saturnus', firmamentum: 'Firmamentum', primum: 'Primum Mobile' };
  N.AST = N.FIGS.map((f) => ({
    id: f.astre, n: AST_NAMES[f.astre], fk: f.k, icon: 'planet-' + f.astre,
    d: `<k>+1 niveau</k> pour <k>${f.n}</k> : <c>+${f.lc} Chips</c> et <m>+${f.lm} Mult</m>.`,
    use: (run, t, ev) => E().levelUp(run, f.k, 1, ev),
  }));

  N.ECL = [
    { id: 'nova', n: 'Nova', icon: 'nova', d: '<k>+1 niveau</k> pour toutes les figures.', use: (run, t, ev) => { N.FIGS.forEach((f) => E().levelUp(run, f.k, 1)); ev.push({ t: 'n', text: 'Toutes les figures +1' }); } },
    { id: 'meteore', n: 'Météore', icon: 'meteor', rare: true, d: 'Crée un talisman <k>Légendaire</k> (si place). Ton argent tombe à <g>$0</g>.', can: (run) => E().talRoom(run) > 0, use: (run, t, ev) => { E().createRandomTal(run, ev, 4); run.money = 0; ev.push({ t: '$set', money: 0 }); } },
    { id: 'trounoir', n: 'Trou noir', icon: 'blackhole', d: 'Détruit jusqu’à 5 tuiles choisies. <g>+$3</g> par tuile détruite.', sel: [1, 5], use: (run, t, ev) => { E().destroyTiles(run, t.map((x) => x.uid), ev); E().gain(run, 3 * t.length, ev); } },
    { id: 'pulsar', n: 'Pulsar', icon: 'pulsar', d: 'Ajoute un <k>Sceau rouge</k> à 1 tuile.', sel: [1, 1], use: seal('rouge') },
    { id: 'quasar', n: 'Quasar', icon: 'quasar', d: 'Ajoute un <k>Sceau d’or</k> à 1 tuile.', sel: [1, 1], use: seal('or') },
    { id: 'magnetar', n: 'Magnétar', icon: 'magnetar', d: 'Ajoute un <k>Sceau bleu</k> à 1 tuile.', sel: [1, 1], use: seal('bleu') },
    { id: 'nebuleuse', n: 'Nébuleuse', icon: 'nebula', d: 'Ajoute un <k>Sceau violet</k> à 1 tuile.', sel: [1, 1], use: seal('violet') },
    { id: 'supernova', n: 'Supernova', icon: 'supernova', d: 'Ajoute l’édition <k>Néant</k> à un talisman sans édition. <k>−1</k> taille de main.', can: (run) => run.tals.some((s) => !s.ed), use: (run, t, ev) => E().supernova(run, ev) },
    { id: 'aurore', n: 'Aurore', icon: 'aurora', d: 'Crée 2 copies d’une tuile choisie.', sel: [1, 1], use: (run, t, ev) => { for (let k = 0; k < 2; k++) E().addTile(run, E().cloneTile(run, t[0]), ev); } },
    { id: 'zenith', n: 'Zénith', icon: 'zenith', d: 'Toutes les tuiles de ta main prennent un même chiffre aléatoire. <k>−1</k> taille de main.', hand: true, use: (run, t, ev, hand) => E().zenith(run, hand, ev) },
    { id: 'equinoxe', n: 'Équinoxe', icon: 'equinox', d: 'Ajoute une édition <k>Lunaire</k>, <k>Solaire</k> ou <k>Stellaire</k> à 1 tuile.', sel: [1, 1], use: (run, t, ev) => { t[0].ed = E().R(run).pick(['lun', 'sol', 'ste']); ev.push({ t: 'tile', uid: t[0].uid }); } },
  ];
  N.ARC_BY = by(N.ARC);
  N.AST_BY = by(N.AST);
  N.ECL_BY = by(N.ECL);
  N.CONS_BY = { arc: N.ARC_BY, ast: N.AST_BY, ecl: N.ECL_BY };
  N.CONS_COST = { arc: 3, ast: 3, ecl: 4 };
  N.CONS_NAME = { arc: 'Arcane', ast: 'Astre', ecl: 'Éclipse' };
  N.RAR = [null, { n: 'Commun', col: '#7fb2ff' }, { n: 'Peu commun', col: '#3fd1a6' }, { n: 'Rare', col: '#ff6b6b' }, { n: 'Légendaire', col: '#d58bff' }];
})();

/* NOVEM — les neuf Intelligences : automates célestes qui gouvernent chaque sphère.
   Dans la cosmologie médiévale, chaque sphère du ciel était mue par une « Intelligence ».
   Ici, elles parlent depuis un écran et défendent leur sphère. {boss} = nom du Gardien convoqué. */
(function () {
  N.INTEL = [
    {
      id: 'selene', n: 'Séléné', t: 'Intelligence de la Lune', col: '#d6ecff', scr: '#081430', shape: 'round', eyes: 'crescent', brows: false, mouth: 'std', deco: 'crescent', idle: 'neutre', cps: 26,
      voice: { w: 'sine', f: 820, s: 0.08, d: 0.07, g: 0.07 },
      bio: 'Rêveuse et mélancolique, elle veille sur la première sphère et sur tous les rêves qui s’y égarent.',
      lines: {
        intro: ['Mmh… un visiteur ? Il est si tard…', 'Je suis Séléné. Je veille sur la première sphère, et sur tous les rêves qui s’y égarent.', 'Remplis mes grilles si tu peux. Moi, je vais faire semblant de dormir.'],
        back: ['Encore toi… Le ciel recommence à tourner, et moi je n’ai même pas fini ma nuit.'],
        start: ['Chut… les cases dorment encore.', 'Encore toi ? Les marées ne t’attendront pas.', 'Pose tes tuiles doucement… tu vas réveiller les chiffres.'],
        boss: ['Assez rêvé. Je convoque {boss}.', 'Puisque tu insistes… {boss} va bercer tes derniers espoirs.'],
        big: ['Oh… ça, c’était presque beau.', 'Tu as éclairé toute la grille… arrête, ça m’éblouit.', 'Hmpf. Un coup de chance lunaire.'],
        low: ['C’est tout ? On dirait un rêve oublié.', 'Mmh… ça ne réveillerait même pas une étoile.'],
        err: ['Ce chiffre-là n’existe que dans tes rêves.', 'Tu dors debout, petit rêveur ?', 'Raté… la lune a tout vu.'],
        plen: ['La grille entière ?! Mais… c’est la pleine lune !'],
        last: ['Plus qu’une main… fais un vœu.', 'Dernière chance avant le grand sommeil.'],
        won: ['Bon… je retourne me coucher.', 'Tu as gagné cette manche. Les marées tournent.'],
        defeat: ['Tu… tu m’as vraiment réveillée.', 'Va, monte vers Mercure. Méfie-toi de Vif-Argent : il parle plus vite qu’il ne pense.', 'Je retourne à mes rêves. Bonne nuit, petit astre.'],
        lost: ['Dors, maintenant. Personne ne se souviendra de cette nuit.', 'Le rêve s’arrête ici. Doucement.'],
        skip: ['Tu passes ton tour ? Comme un nuage devant la lune.'],
      },
    },
    {
      id: 'vifargent', n: 'Vif-Argent', t: 'Intelligence de Mercure', col: '#9ffcef', scr: '#032420', shape: 'tv', eyes: 'dot', brows: true, mouth: 'std', deco: 'wings', idle: 'moqueur', cps: 62,
      voice: { w: 'square', f: 980, s: 0.18, d: 0.035, g: 0.035, lp: 3000 },
      bio: 'Marchand, voleur et bavard, il vend tout, surtout ce qui ne lui appartient pas.',
      lines: {
        intro: ['Ah ! Enfin un client ! Bienvenue sur Mercure, la sphère la plus rapide du ciel !', 'Moi, c’est Vif-Argent. Je vends, j’achète, je vole un peu… surtout ton temps !', 'Trois épreuves, zéro remboursement. Top départ !'],
        back: ['Re-bonjour, client fidèle ! Même boutique, prix doublés !'],
        start: ['Vite, vite, vite ! Le compteur tourne !', 'Allez l’ami, montre-moi ce que valent tes tuiles !', 'Une grille toute neuve, garantie sans défaut… presque.'],
        boss: ['Offre spéciale du jour : {boss} ! Non négociable !', 'J’ai un petit cadeau pour toi : {boss}. Pas de reçu, désolé !'],
        big: ['Hé ! Doucement, tu vas faire chuter les prix !', 'Joli coup ! Je te le rachète à moitié prix ?', 'Ouh là, ça brille ! Combien tu en veux ?'],
        low: ['Ça, ça ne vaut même pas un sou de cuivre.', 'Je te fais un prix : zéro. C’est ce que ça vaut.'],
        err: ['Mauvaise case ! Ni repris, ni échangé !', 'Ha ! Une erreur, ça se paie, l’ami !', 'Contrefaçon détectée !'],
        plen: ['Toute la grille ?! C’est du vol ! Du vol, je te dis !'],
        last: ['Dernière main ! Les affaires sont les affaires…', 'Plus qu’une main ! Je prépare déjà ta facture.'],
        won: ['Bon, bon… marché conclu. Pour cette fois.', 'Tu m’as eu sur celle-là. Je note tout, hein.'],
        defeat: ['Quoi ?! Battu par un client ?!', 'Bon. Vénuste t’attend plus haut. Elle n’accepte que les compliments, pas les pièces.', 'Garde la monnaie. Et file avant que je change d’avis !'],
        lost: ['Faillite ! Je récupère tout, merci de ta visite !', 'Ha ! L’affaire du siècle. Pour moi.'],
        skip: ['Tu sautes une épreuve ? Malin… mais rien n’est gratuit ici.'],
      },
    },
    {
      id: 'venuste', n: 'Vénuste', t: 'Intelligence de Vénus', col: '#ffb6d5', scr: '#260a20', shape: 'oval', eyes: 'lash', brows: true, mouth: 'std', deco: 'pearls', idle: 'moqueur', cps: 38,
      voice: { w: 'triangle', f: 660, s: 0.22, d: 0.06, g: 0.08 },
      bio: 'Diva vaniteuse, elle exige que tout soit harmonieux, à commencer par son reflet.',
      lines: {
        intro: ['Bonsoir, très cher. Admire-moi, je t’en prie, ne te gêne pas.', 'Je suis Vénuste, Intelligence de Vénus. Ici, tout doit être harmonieux.', 'Une grille mal remplie ? Quelle laideur. Ne me déçois pas.'],
        back: ['Te revoilà ? J’ai changé de coiffure. Toi, toujours pas de goût.'],
        start: ['Fais-moi une grille élégante, veux-tu ?', 'Allons, un peu de grâce dans ces placements.', 'Tu as de jolies tuiles. Dommage qu’elles soient à toi.'],
        boss: ['Je déteste les fausses notes. {boss} va les corriger.', 'Pour toi, très cher, j’ai choisi {boss}. C’est d’un chic…'],
        big: ['Oh. C’était… presque aussi beau que moi.', 'Quel éclat ! Je suis jalouse, et je n’aime pas ça.', 'Ravissant. Ne recommence pas.'],
        low: ['Hmm. C’est… un effort, je suppose.', 'Que c’est terne. On dirait un nuage gris.'],
        err: ['Une fausse note ! Mes oreilles !', 'Ce chiffre jure avec tout le reste, mon chou.', 'Quelle faute de goût.'],
        plen: ['La grille entière ! Enfin quelque chose à ma hauteur !'],
        last: ['Dernière main, très cher. Fais-la belle.', 'Ce serait dommage de finir sur une fausse note…'],
        won: ['Bien. Tu as du goût, je te l’accorde.', 'Hmpf. Tu m’as vexée avec élégance.'],
        defeat: ['Battue… mais avec style, n’est-ce pas ?', 'Monte vers le Soleil. Hélios crie fort, et il brille encore plus que moi. Quelle horreur.', 'Garde ce souvenir de moi. Je suis inoubliable.'],
        lost: ['Quelle tristesse. Tu étais presque joli.', 'Fin de la représentation. Pas de rappel.'],
        skip: ['Tu m’évites ? Personne n’évite Vénuste.'],
      },
    },
    {
      id: 'helios', n: 'Hélios', t: 'Intelligence du Soleil', col: '#ffd166', scr: '#2a1400', shape: 'round', eyes: 'sun', brows: true, mouth: 'std', deco: 'rays', idle: 'neutre', cps: 34,
      voice: { w: 'sawtooth', f: 240, s: 0.1, d: 0.07, g: 0.06, lp: 1400 },
      bio: 'Roi arrogant et tonitruant : tout ce qui brille dans le ciel lui doit sa lumière, dit-il.',
      lines: {
        intro: ['SILENCE ! Tu te tiens devant HÉLIOS, Intelligence du Soleil !', 'Tout ce qui brille dans ce ciel me doit sa lumière. Tout. Même toi, petite étincelle.', 'Prosterne-toi… ou remplis mes grilles. Je ne vois pas la différence.'],
        back: ['TOI ! On ne m’éteint pas deux fois ! Enfin… on ne devrait pas.'],
        start: ['Brille, petite étincelle ! Si tu le peux.', 'Ma lumière éclaire chaque case. Ne la gaspille pas.', 'Encore une grille sous MON soleil.'],
        boss: ['CONTEMPLE ma puissance : {boss} !', 'Le Soleil ne se couche jamais. {boss} non plus.'],
        big: ['QUOI ?! Qui t’a permis de briller autant ?', 'Tu m’éblouis… MOI ! C’est inadmissible !', 'Pas mal… pour un satellite.'],
        low: ['HA ! Même une bougie ferait mieux.', 'C’est une éclipse, ça ? Pathétique.'],
        err: ['Une ombre au tableau ! HA !', 'Le Soleil voit TOUT. Surtout tes erreurs.', 'Mauvais chiffre ! Brûlé !'],
        plen: ['LA GRILLE ENTIÈRE ?! Même moi, je… non. Impossible.'],
        last: ['Ta dernière lueur, petite étincelle.', 'Plus qu’une main avant le crépuscule !'],
        won: ['Un nuage passager. Rien de plus !', 'Profite de cette victoire. Elle va fondre.'],
        defeat: ['Non… le Soleil… s’éteint ?', 'Martial t’attend sur Mars. Lui ne parle pas : il frappe.', 'Pars. Et dis à tous que je t’ai LAISSÉ gagner.'],
        lost: ['COUCHE-TOI, comme le soir ! HA HA !', 'Réduit en cendres. Comme prévu.'],
        skip: ['Tu fuis la lumière ? Elle te rattrapera.'],
      },
    },
    {
      id: 'martial', n: 'Martial', t: 'Intelligence de Mars', col: '#ff7b6b', scr: '#2a0606', shape: 'tv', eyes: 'slit', brows: true, mouth: 'std', deco: 'crest', idle: 'colere', cps: 52,
      voice: { w: 'square', f: 210, s: 0.06, d: 0.04, g: 0.05, lp: 1200 },
      bio: 'Instructeur militaire au verbe sec : pour lui, chaque case est un champ de bataille.',
      lines: {
        intro: ['GARDE-À-VOUS, recrue !', 'Je suis Martial, Intelligence de Mars. Ici, chaque case est un champ de bataille.', 'Trois épreuves. Zéro pitié. Exécution !'],
        back: ['Recrue ! Tu croyais avoir fini tes classes ? DEUXIÈME CAMPAGNE !'],
        start: ['En position ! Pose-moi ces tuiles !', 'Une nouvelle grille à conquérir. Au rapport !', 'Tu trembles, recrue ?'],
        boss: ['Assaut final ! J’envoie {boss} !', '{boss} ! Personne n’a jamais tenu face à lui. PERSONNE.'],
        big: ['Impact direct ! Hmpf… bon tir.', 'Quoi ?! Qui t’a donné ces munitions ?', 'Pas mal, recrue. Pas mal du tout.'],
        low: ['C’était une attaque, ça ? Ridicule !', 'Même un bleu ferait mieux !'],
        err: ['FAUTE ! Cent pompes !', 'Mauvaise cible, recrue !', 'Tir ami ! Inacceptable !'],
        plen: ['Victoire totale sur la grille ?! Je… salue l’exploit.'],
        last: ['Dernière cartouche, recrue. Vise bien.', 'Plus qu’une main. C’est le moment de vérité !'],
        won: ['Repli stratégique ! Ce n’est qu’une bataille !', 'Tu gagnes un combat. Pas la guerre.'],
        defeat: ['Je… me rends. Avec les honneurs.', 'Jovial règne au-dessus. Il rit fort, mais ses lois sont plus dures que mes ordres.', 'Repos, soldat. Tu l’as mérité.'],
        lost: ['TOMBÉ AU CHAMP D’HONNEUR ! Rompez !', 'Défaite. Prévisible. Au suivant !'],
        skip: ['Tu désertes une épreuve ? Lâche !'],
      },
    },
    {
      id: 'jovial', n: 'Jovial', t: 'Intelligence de Jupiter', col: '#ffbf7a', scr: '#251404', shape: 'tv', eyes: 'wide', brows: true, mouth: 'std', deco: 'laurel', idle: 'neutre', cps: 30,
      voice: { w: 'triangle', f: 150, s: 0.12, d: 0.09, g: 0.12 },
      bio: 'Juge suprême au rire tonitruant. Ses verdicts tombent comme la foudre, et toujours en sa faveur.',
      lines: {
        intro: ['HO HO HO ! Approche, approche, petit mortel !', 'Je suis Jovial, Intelligence de Jupiter, juge suprême des grilles !', 'Mes lois sont simples : je gagne, tu ris. Ou l’inverse. Surtout pas l’inverse. HO HO !'],
        back: ['HO HO ! Récidive ! La cour rouvre ton dossier !'],
        start: ['La séance est ouverte ! HO HO !', 'Plaide ta cause, case par case.', 'Que la grille soit jugée !'],
        boss: ['Par décret céleste, j’ordonne : {boss} ! HO HO HO !', 'Le tribunal convoque {boss}. Coupable d’avance !'],
        big: ['HO ! Objection… rejetée ! C’était superbe !', 'Par la foudre ! Quel coup !', 'Hmm… la cour est impressionnée. Un peu.'],
        low: ['HO HO ! Quel petit score ! Adorable !', 'La cour se gausse. HO HO HO !'],
        err: ['Coupable ! HO HO !', 'Faute grave ! Une amende s’impose.', 'Le chiffre plaide non coupable. Toi, si.'],
        plen: ['HO ! La grille entière ! La cour se lève !'],
        last: ['Dernière plaidoirie, mortel. Convaincs-moi.', 'Plus qu’une main avant le verdict ! HO HO !'],
        won: ['HO HO ! Acquitté, pour cette fois !', 'La cour suspend la séance. Grrr… HO HO.'],
        defeat: ['HO… ho… La cour… perd le procès.', 'Saturnin t’attend plus haut. Il est vieux, lent, et il compte chaque seconde. Bon courage ! HO HO !', 'Je te déclare… vainqueur. Ça me coûte de le dire. HO.'],
        lost: ['Verdict : PERDU ! HO HO HO !', 'L’affaire est classée. Suivant !'],
        skip: ['Tu sautes une audience ? Ce sera noté au dossier !'],
      },
    },
    {
      id: 'saturnin', n: 'Saturnin', t: 'Intelligence de Saturne', col: '#ecd795', scr: '#17150a', shape: 'round', eyes: 'tired', brows: true, mouth: 'std', deco: 'ring', idle: 'neutre', cps: 17,
      voice: { w: 'sine', f: 120, s: 0.05, d: 0.12, g: 0.14 },
      bio: 'Le plus vieux des automates. Lent, grognon et obsédé par le temps qui passe.',
      lines: {
        intro: ['Tu… es… en… retard.', 'Je suis Saturnin, Intelligence de Saturne. J’ai vu naître et mourir mille joueurs comme toi.', 'Prends ton temps… Ah non. Le temps, c’est moi qui le prends.'],
        back: ['Encore… toi… J’ai eu le temps… de t’oublier… et de me souvenir.'],
        start: ['Tic… tac…', 'Encore une grille… comme il y a mille ans.', 'Les anneaux tournent. Toi, tu attends quoi ?'],
        boss: ['Le temps est venu… pour {boss}.', 'Il y a trois mille ans, j’ai inventé {boss}. Il fonctionne encore très bien.'],
        big: ['Oh… Ça faisait des siècles que je n’avais pas vu ça.', 'Hm. Le temps s’est arrêté une seconde.', 'Pas mal… pour quelqu’un d’aussi jeune.'],
        low: ['Tant d’efforts… pour si peu.', 'Même mes anneaux s’ennuient.'],
        err: ['Une erreur… ça me rappelle ma jeunesse.', 'Mauvais chiffre. Le temps ne pardonne pas.', 'Ah, la précipitation de la jeunesse…'],
        plen: ['La grille… entière… En trois mille ans, je n’avais jamais…'],
        last: ['Plus qu’une main… le sablier se vide.', 'Dernier grain de sable, mon petit.'],
        won: ['Bah… le temps finit toujours par gagner.', 'Patience… patience… ton tour viendra.'],
        defeat: ['Ah… mon temps… est écoulé.', 'Au-delà, le Firmament. Myriade a mille yeux, et ils ne dorment jamais.', 'Va. Et ne perds plus une seconde.'],
        lost: ['Ton temps… est écoulé.', 'Tout finit par s’arrêter. Même toi.'],
        skip: ['Tu sautes une épreuve… Tu crois gagner du temps ?'],
      },
    },
    {
      id: 'myriade', n: 'Myriade', t: 'Intelligence du Firmament', col: '#c8ecff', scr: '#02060f', shape: 'tv', eyes: 'stars', brows: false, mouth: 'dots', deco: 'constellation', idle: 'neutre', cps: 36,
      voice: { w: 'sine', f: 1240, s: 0.02, d: 0.06, g: 0.05, chorus: true },
      bio: 'L’esprit collectif des étoiles fixes. Mille yeux, une seule pensée, et un goût prononcé pour les prédictions.',
      lines: {
        intro: ['Nous t’observons depuis le début.', 'Nous sommes Myriade, l’Intelligence du Firmament. Mille yeux. Une seule pensée.', 'Nous avons déjà compté tes erreurs futures. Il y en a beaucoup.'],
        back: ['Retour prévu. Probabilité : cent pour cent. Nous t’attendions.'],
        start: ['Nous voyons chaque case. Chacune.', 'Calcul en cours… Probabilité de victoire : faible.', 'Les étoiles sont fixes. Toi, tu trembles.'],
        boss: ['Nous activons {boss}. C’était écrit dans le ciel.', 'Toutes les constellations désignent {boss}.'],
        big: ['Anomalie détectée. Recalcul nécessaire.', 'Nous n’avions pas prévu cela.', 'Intéressant. Nos mille yeux sont ouverts.'],
        low: ['Conforme à nos prévisions.', 'Score négligeable. Nous ne cillons même pas.'],
        err: ['Erreur enregistrée. Nous n’oublions rien.', 'Nous l’avions vue venir.', 'Prévisible.'],
        plen: ['Impossible. Impossible. Impossible. Nous… recalculons.'],
        last: ['Dernière main. Nous regardons tous.', 'Il te reste une main. Nos mille yeux sont sur toi.'],
        won: ['Écart minime. Correction en cours.', 'Tu gagnes ici. Nous voyons plus loin.'],
        defeat: ['Nos… étoiles… s’éteignent… une à une.', 'Au-delà de nous : le Premier Mobile. Celui qui fait tourner toutes les sphères.', 'Même nous, nous ne savons pas ce qu’il est.'],
        lost: ['Comme prévu. Fin de l’observation.', 'Une étoile de plus s’éteint. Nous la notons.'],
        skip: ['Tu évites une épreuve. Nous l’avions prévu.'],
      },
    },
    {
      id: 'primus', n: 'Primus', t: 'Le Premier Mobile', col: '#fff3c4', scr: '#000000', shape: 'round', eyes: 'rings', brows: false, mouth: 'grille', deco: 'gears', idle: 'neutre', cps: 40,
      voice: { w: 'square', f: 440, s: 0.5, d: 0.03, g: 0.03, lp: 2500, noise: true },
      bio: 'La machine qui fait tourner les neuf sphères. Personne ne sait qui l’a construite.',
      lines: {
        intro: ['…INITIALISATION…', 'JE SUIS PRIMUS. LE PREMIER MOBILE. JE FAIS TOURNER LES NEUF SPHÈRES.', 'TU AS FAIT TAIRE HUIT INTELLIGENCES. INTÉRESSANT. CALCUL DE TA FIN EN COURS.'],
        back: ['REDÉMARRAGE… ANCIENNE ERREUR DÉTECTÉE : TOI.'],
        start: ['GRILLE GÉNÉRÉE. SOLUTION UNIQUE. TOI, MOINS.', '81 CASES. 1 ISSUE.', 'LE MOUVEMENT CONTINUE.'],
        boss: ['EXÉCUTION DU PROTOCOLE : {boss}.', 'TOUT CE QUI TOURNE OBÉIT À {boss}. TOI AUSSI.'],
        big: ['…ERREUR… SCORE NON PRÉVU…', 'SURCHAUFFE DÉTECTÉE.', 'TU ACCÉLÈRES LE MOUVEMENT. ARRÊTE.'],
        low: ['RÉSULTAT INSIGNIFIANT.', 'ARRONDI À ZÉRO.'],
        err: ['CONTRADICTION LOGIQUE. TYPIQUE.', 'CASE INVALIDE. HUMAIN DÉTECTÉ.', 'ERREUR 404 : CHIFFRE INTROUVABLE.'],
        plen: ['GRILLE COMPLÈTE ?! IMPOSSIBLE. IMPOSS…IBLE.'],
        last: ['DERNIÈRE ITÉRATION.', 'UNE MAIN RESTANTE. FIN DE BOUCLE IMMINENTE.'],
        won: ['ÉCART TOLÉRÉ. TEMPORAIREMENT.', 'RÉINITIALISATION PARTIELLE…'],
        defeat: ['…LE MOUVEMENT… S’ARRÊTE…', 'LES NEUF SPHÈRES… SONT À TOI…', '…FIN DU PROGRAMME… MERCI… D’AVOIR… JOUÉ…'],
        lost: ['PARTIE TERMINÉE. LE CIEL CONTINUE DE TOURNER.', 'FIN DE PROGRAMME. TU ÉTAIS PROCHE. PAS ASSEZ.'],
        skip: ['ÉPREUVE IGNORÉE. NOTÉ.'],
      },
    },
  ];
  N.INTEL_BY = Object.fromEntries(N.INTEL.map((x) => [x.id, x]));
  N.intelFor = (ante) => N.INTEL[(Math.max(1, ante) - 1) % 9];
  // Expression par défaut selon le type de réplique
  N.TALK_EXPR = { intro: 'neutre', back: 'colere', start: 'moqueur', boss: 'colere', big: 'surpris', low: 'rire', err: 'rire', plen: 'surpris', last: 'moqueur', won: 'colere', defeat: 'triste', lost: 'rire', skip: 'pensif' };
})();

/* NOVEM — Talismans (108) : effets passifs achetés en boutique */
(function () {
  const L = [];
  // id, nom, rareté (1-4), coût, icône, description, crochets
  function tal(id, n, r, cost, icon, d, h) { L.push(Object.assign({ id, n, r, cost, icon, d }, h || {})); }
  const cur = (s, unit, x) => ` <i>(actuel : ${unit === 'x' ? '<x>×' + N.fmtM(s.v || 1) + '</x>' : unit === 'c' ? '<c>+' + (s.v || 0) + '</c>' : '<m>+' + (s.v || 0) + '</m>'})</i>`;
  const r2 = (x) => Math.round(x * 100) / 100;

  // ───────── Communs
  tal('amulette', 'Amulette', 1, 4, 'spark4', '<m>+4 Mult</m>.', { main: (c) => c.mult(4) });
  tal('funambule', 'Funambule', 1, 4, 'row', '<m>+8 Mult</m> si la main complète une rangée ou une colonne.', { main: (c) => { if (c.counts.r + c.counts.c) c.mult(8); } });
  tal('macon', 'Maçon', 1, 4, 'box', '<m>+8 Mult</m> si la main complète un carré.', { main: (c) => { if (c.counts.b) c.mult(8); } });
  tal('arpenteur', 'Arpenteur', 1, 4, 'compass', '<c>+60 Chips</c> si la main complète une rangée ou une colonne.', { main: (c) => { if (c.counts.r + c.counts.c) c.chips(60); } });
  tal('tailleur', 'Tailleur de pierre', 1, 4, 'hammer', '<c>+70 Chips</c> si la main complète un carré.', { main: (c) => { if (c.counts.b) c.chips(70); } });
  tal('croise', 'Croisé', 1, 5, 'cross', '<m>+12 Mult</m> si la main complète une rangée et une colonne.', { main: (c) => { if (c.counts.r && c.counts.c) c.mult(12); } });
  tal('carnet', 'Carnet de croquis', 1, 4, 'feather', 'Les <k>Poses simples</k> gagnent <m>+15 Mult</m>.', { main: (c) => { if (c.fk === 'esq') c.mult(15); } });
  tal('jumeaux', 'Jumeaux', 1, 4, 'twins', '<m>+8 Mult</m> si deux tuiles posées portent le même chiffre.', { main: (c) => { if (c.accN >= 2) c.mult(8); } });
  tal('escalier', 'Escalier', 1, 4, 'stairs', '<m>+10 Mult</m> si les tuiles posées contiennent 3 chiffres consécutifs.', { main: (c) => { if (c.seq >= 3) c.mult(10); } });
  tal('impairs', 'Les Impairs', 1, 4, 'odd', 'Chaque chiffre impair qui marque : <c>+4 Chips</c>.', { tile: (c, s, i) => { if (i.d % 2) c.chips(4); } });
  tal('pairs', 'Les Pairs', 1, 5, 'even', 'Chaque chiffre pair qui marque : <m>+1 Mult</m>.', { tile: (c, s, i) => { if (i.d % 2 === 0) c.mult(1); } });
  tal('neuvieme', 'Neuvième', 1, 4, 'digit:9', 'Chaque 9 qui marque : <c>+9 Chips</c> et <m>+1 Mult</m>.', { tile: (c, s, i) => { if (i.d === 9) { c.chips(9); c.mult(1); } } });
  tal('monade', 'Monade', 1, 4, 'digit:1', 'Chaque 1 posé qui marque : <m>+6 Mult</m>.', { tile: (c, s, i) => { if (i.placed && i.d === 1) c.mult(6); } });
  tal('poing', 'Poing serré', 1, 5, 'fist', 'Ajoute au Mult le plus grand chiffre gardé en main.', { main: (c) => { const m = c.heldMax(); if (m) c.mult(m); } });
  tal('orfevre', 'Orfèvre', 1, 5, 'coin', '<g>+$3</g> à la fin de chaque épreuve.', { cash: () => 3 });
  tal('epargnant', 'Épargnant', 1, 5, 'piggy', '<g>+$1</g> par défausse restante à la fin de l’épreuve.', { cash: (run) => run.B.discards });
  tal('corbeau', 'Corbeau', 1, 5, 'bird', '<k>+1 défausse</k> par épreuve.', { mods: { discards: 1 } });
  tal('pile', 'Pile ou face', 1, 4, 'coin2', 'Entre <m>+0</m> et <m>+20 Mult</m>, au hasard.', { main: (c) => c.mult(c.rint(0, 20)) });
  tal('vide', 'Horreur du vide', 1, 4, 'void', '<c>+2 Chips</c> par case vide de la grille.', { main: (c) => c.chips(2 * c.empty) });
  tal('vagabond', 'Vagabond', 1, 4, 'boot', '<c>+40 Chips</c> si toutes les tuiles posées sont dans des carrés différents (2 min.).', { main: (c) => { if (c.placed.length >= 2 && c.nBoxes === c.placed.length) c.chips(40); } });
  tal('moine', 'Moine cloîtré', 1, 4, 'hood', '<m>+12 Mult</m> si toutes les tuiles posées sont dans le même carré (2 min.).', { main: (c) => { if (c.placed.length >= 2 && c.nBoxes === 1) c.mult(12); } });
  tal('ascete', 'Ascète', 1, 5, 'lotus', '<m>+15 Mult</m> s’il ne reste aucune défausse.', { main: (c) => { if (c.B.discards === 0) c.mult(15); } });
  tal('souffle', 'Dernier souffle', 1, 5, 'wind', '<m>+20 Mult</m> lors de la dernière main de l’épreuve.', { main: (c) => { if (c.last) c.mult(20); } });
  tal('rayon', 'Premier rayon', 1, 4, 'sunrise', '<c>+60 Chips</c> lors de la première main de l’épreuve.', { main: (c) => { if (c.first) c.chips(60); } });
  tal('chapelet', 'Chapelet', 1, 4, 'beads', '<m>+2 Mult</m> par tuile gardée en main.', { main: (c) => c.mult(2 * c.B.hand.length) });
  tal('gomme', 'Gomme', 1, 4, 'eraser', 'La première erreur de chaque épreuve ne coûte rien.', { blind: (run, s) => { s.v = 0; }, forgive: (run, s) => { if (!s.v) { s.v = 1; return true; } return false; } });
  tal('fiole', 'Fiole fragile', 1, 5, 'vial', '<x>×2 Mult</x>. 1 chance sur 6 de se briser à la fin de chaque épreuve.', { main: (c) => c.xmult(2), end: (run, s, ev) => { if (N.E.R(run).next() < 1 / 6) { N.E.tnote(ev, s, 'Brisée !'); N.E.removeTal(run, s.uid, ev); } } });
  tal('cartographe', 'Cartographe', 1, 5, 'map', '<g>+$1</g> par carré complété.', { unit: (c, s, u) => { if (u >= 18) c.money(1); } });

  // ───────── Peu communs
  tal('trio', 'Trio', 2, 6, 'trio', '<m>+14 Mult</m> si la main contient un <k>Trio</k> (3 tuiles du même chiffre) ou mieux.', { main: (c) => { if (c.accN >= 3) c.mult(14); } });
  tal('premiers', 'Nombres premiers', 2, 6, 'prime', 'Chaque 2, 3, 5 ou 7 qui marque : <m>+2 Mult</m>.', { tile: (c, s, i) => { if (i.d === 2 || i.d === 3 || i.d === 5 || i.d === 7) c.mult(2); } });
  tal('carres', 'Carrés parfaits', 2, 6, 'square2', 'Chaque 1, 4 ou 9 qui marque : <c>+15 Chips</c>.', { tile: (c, s, i) => { if (i.d === 1 || i.d === 4 || i.d === 9) c.chips(15); } });
  tal('septieme', 'Septième ciel', 2, 7, 'digit:7', 'Chaque 7 posé qui marque : <x>×1,5 Mult</x>.', { tile: (c, s, i) => { if (i.placed && i.d === 7) c.xmult(1.5); } });
  tal('elan', 'Élan', 2, 6, 'arrowup', (s) => 'Gagne <m>+2 Mult</m> à chaque main qui complète une ligne, une colonne ou un carré. Retombe à 0 sinon.' + cur(s, 'm'), { v: 0, before: (c, s) => { s.v = c.n ? (s.v || 0) + 2 : 0; }, main: (c, s) => { if (s.v) c.mult(s.v); } });
  tal('collection', 'Collectionneur', 2, 6, 'gem', (s) => 'Gagne <m>+1 Mult</m> par carré complété.' + cur(s, 'm'), { v: 0, before: (c, s) => { s.v = (s.v || 0) + c.counts.b; }, main: (c, s) => { if (s.v) c.mult(s.v); } });
  tal('archiviste', 'Archiviste', 2, 6, 'scroll', (s) => 'Gagne <c>+6 Chips</c> par rangée ou colonne complétée.' + cur(s, 'c'), { v: 0, before: (c, s) => { s.v = (s.v || 0) + 6 * (c.counts.r + c.counts.c); }, main: (c, s) => { if (s.v) c.chips(s.v); } });
  tal('besace', 'Besace', 2, 6, 'satchel', '<k>+1</k> taille de main.', { mods: { hand: 1 } });
  tal('artisan', 'Artisan', 2, 7, 'hand', '<k>+1 tuile</k> maximum par main.', { mods: { place: 1 } });
  tal('cambrioleur', 'Cambrioleur', 2, 6, 'mask', '<k>+2 mains</k> par épreuve, mais plus aucune défausse.', { mods: { plays: 2, noDisc: 1 } });
  tal('fer_cheval', 'Fer à cheval', 2, 6, 'horseshoe', 'Double toutes les probabilités.', { prob: 2 });
  tal('diapason', 'Diapason', 2, 6, 'fork', 'La première tuile posée se déclenche <k>2 fois de plus</k>.', { retrig: (c, s, i) => (i.placed && i.cell === c.placed[0].cell ? 2 : 0) });
  tal('cartomancien', 'Cartomancien', 2, 6, 'cards', 'Crée un <k>Arcane</k> au début de chaque épreuve (si place).', { blind: (run, s, ev) => N.E.createRandomCons(run, 'arc', ev, s) });
  tal('astrologue', 'Astrologue', 2, 6, 'telescope', 'Quand une main complète au moins 3 lignes, colonnes ou carrés, crée l’<k>Astre</k> de sa figure (si place).', { after: (c, s) => { if (c.n >= 3) N.E.createCons(c.run, 'ast', N.FIG_BY[c.fk].astre, c.ev, s); } });
  tal('visionnaire', 'Visionnaire', 2, 6, 'eye', '1 chance sur 4 d’élever d’un niveau la figure jouée.', { before: (c, s) => { if (c.roll(1 / 4)) { N.E.levelUp(c.run, c.fk, 1); c.relevel(); c.note('Niveau +1'); } } });
  tal('charognard', 'Charognard', 2, 6, 'bones', (s) => 'Gagne <m>+2 Mult</m> par tuile détruite.' + cur(s, 'm'), { v: 0, destroyed: (run, s, n) => { s.v = (s.v || 0) + 2 * n; }, main: (c, s) => { if (s.v) c.mult(s.v); } });
  tal('fou', 'Le Fou', 2, 5, 'jester', (s) => 'Gagne <m>+3 Mult</m> à chaque erreur (5 par épreuve au plus).' + cur(s, 'm'), { v: 0, blind: (run, s) => { s.n = 0; }, onMistake: (run, s) => { if ((s.n || 0) >= 5) return; s.n = (s.n || 0) + 1; s.v = (s.v || 0) + 3; }, main: (c, s) => { if (s.v) c.mult(s.v); } });
  tal('heritier', 'Héritier', 2, 4, 'egg', 'Gagne <g>$2</g> de valeur de revente à la fin de chaque épreuve.', { end: (run, s) => { s.bonus = (s.bonus || 0) + 2; } });
  tal('rentier', 'Rentier', 2, 6, 'moonup', '<g>+$1</g> par tranche de <g>$10</g> possédée, à la fin de l’épreuve.', { cash: (run) => Math.floor(Math.max(0, run.money) / 10) });
  tal('damier', 'Damier', 2, 6, 'checker', '<m>+3 Mult</m> par carré différent touché par les tuiles posées.', { main: (c) => c.mult(3 * c.nBoxes) });
  tal('orbite', 'Orbite', 2, 6, 'orbit', 'Ajoute au Mult deux fois le niveau de la figure jouée.', { main: (c) => c.mult(2 * c.lvl) });
  tal('pendule', 'Pendule', 2, 6, 'pendulum', (s) => 'Gagne <m>+2 Mult</m> à chaque <k>Pose simple</k> jouée.' + cur(s, 'm'), { v: 0, before: (c, s) => { if (c.fk === 'esq') s.v = (s.v || 0) + 2; }, main: (c, s) => { if (s.v) c.mult(s.v); } });
  tal('alchimiste', 'Alchimiste', 2, 6, 'flask', 'Défausser exactement 5 tuiles crée un <k>Arcane</k> (si place).', { discard: (run, s, tiles, ev) => { if (tiles.length === 5) N.E.createRandomCons(run, 'arc', ev, s); } });
  tal('mosaiste', 'Mosaïste', 2, 6, 'mosaic', '<m>+1 Mult</m> par tranche de 5 cases remplies.', { main: (c) => c.mult(Math.floor(c.filled / 5)) });
  tal('ponctuel', 'Ponctuel', 2, 5, 'clock', '<g>+$5</g> si l’épreuve est gagnée en 2 mains ou moins.', { cash: (run) => (run.B.playIdx <= 2 ? 5 : 0) });
  tal('thesauriseur', 'Thésauriseur', 2, 6, 'chest', '<m>+2 Mult</m> par tranche de <g>$5</g> possédée.', { main: (c) => c.mult(2 * Math.floor(Math.max(0, c.run.money) / 5)) });
  tal('duo', 'Diptyque', 2, 7, 'duo', '<x>×1,5 Mult</x> si la main complète exactement 2 lignes, colonnes ou carrés.', { main: (c) => { if (c.n === 2) c.xmult(1.5); } });
  tal('crescendo', 'Crescendo', 2, 7, 'crescendo', '<x>×0,25 Mult</x> de plus par main déjà jouée dans l’épreuve (×1 à la première).', { main: (c) => { if (c.B.playIdx > 0) c.xmult(1 + 0.25 * c.B.playIdx); } });
  tal('joaillier', 'Joaillier', 2, 6, 'ring', 'Chaque tuile améliorée qui marque : <m>+3 Mult</m>.', { tile: (c, s, i) => { if (i.t && i.t.enh) c.mult(3); } });
  tal('kaleido', 'Kaléidoscope', 2, 6, 'prism', 'Chaque <k>Caméléon</k> qui marque : <x>×1,5 Mult</x>.', { tile: (c, s, i) => { if (i.t && i.t.enh === 'cam') c.xmult(1.5); } });

  // ───────── Rares
  tal('saturne', 'Œil de Saturne', 3, 8, 'saturn', '<x>×2 Mult</x> si la main complète un carré.', { main: (c) => { if (c.counts.b) c.xmult(2); } });
  tal('croix_sud', 'Croix du Sud', 3, 8, 'southcross', '<x>×2 Mult</x> si la main complète une rangée et une colonne.', { main: (c) => { if (c.counts.r && c.counts.c) c.xmult(2); } });
  tal('trinite', 'Trinité', 3, 8, 'trinity', '<x>×2 Mult</x> si la main complète au moins 3 lignes, colonnes ou carrés.', { main: (c) => { if (c.n >= 3) c.xmult(2); } });
  tal('architecte', 'Grand Architecte', 3, 10, 'compass2', '<x>×1,5 Mult</x> pour chaque ligne, colonne ou carré que la main complète.', { main: (c) => { for (let k = 0; k < c.n; k++) c.xmult(1.5); } });
  tal('maitre', 'Coup de maître', 3, 8, 'target', '<x>×3 Mult</x> si une seule tuile est posée.', { main: (c) => { if (c.placed.length === 1) c.xmult(3); } });
  tal('nombre_or', 'Nombre d’or', 3, 9, 'phi', '<x>×1,6 Mult</x>.', { main: (c) => c.xmult(1.6) });
  tal('lo_shu', 'Lo Shu', 3, 8, 'turtle', '<x>×3 Mult</x> si la somme des tuiles posées vaut exactement 15.', { main: (c) => { if (c.sum === 15) c.xmult(3); } });
  tal('echo', 'Écho', 3, 10, 'echo', 'Copie la capacité du talisman situé à sa droite.', { copy: true });
  tal('sablier', 'Sablier d’argent', 3, 8, 'hourglass', (s) => 'Son multiplicateur monte de <x>0,05</x> pour chaque ligne, colonne ou carré complété, et ne redescend jamais.' + cur(s, 'x'), { v: 1, before: (c, s) => { s.v = r2((s.v || 1) + 0.05 * c.n); }, main: (c, s) => { if ((s.v || 1) > 1) c.xmult(s.v); } });
  tal('astrolabe', 'Astrolabe', 3, 8, 'astrolabe', (s) => 'Gagne <x>×0,1 Mult</x> par Astre utilisé.' + cur(s, 'x'), { v: 1, consUsed: (run, s, kind) => { if (kind === 'ast') s.v = r2((s.v || 1) + 0.1); }, main: (c, s) => { if ((s.v || 1) > 1) c.xmult(s.v); } });
  tal('carillon', 'Carillon', 3, 10, 'bell', 'Les cases des carrés complétés se déclenchent <k>une fois de plus</k>.', { retrig: (c, s, i) => (i.src === 'unit' && i.u >= 18 ? 1 : 0) });
  tal('hydre', 'Hydre', 3, 9, 'hydra', 'Les tuiles posées se déclenchent <k>une fois de plus</k>.', { retrig: (c, s, i) => (i.placed ? 1 : 0) });
  tal('oracle', 'Oracle', 3, 8, 'oracle', 'Au début de chaque épreuve, révèle <k>3 cases</k>.', { blind: (run, s, ev) => N.E.reveal(run, 3, ev, s) });
  tal('conjonction', 'Conjonction', 3, 8, 'align', '<x>×2 Mult</x> si toutes les tuiles posées sont sur une même rangée ou colonne (2 min.).', { main: (c) => { if (c.placed.length >= 2 && c.sameLine) c.xmult(2); } });
  tal('exorciste', 'Exorciste', 3, 10, 'ward', 'Désactive l’effet des <k>Gardiens</k>.', { noBoss: true });
  tal('vampire', 'Vampire', 3, 8, 'fang', (s) => 'Gagne <x>×0,1 Mult</x> par tuile améliorée qui marque, et lui retire son amélioration.' + cur(s, 'x'), {
    v: 1,
    before: (c, s) => {
      let n = 0;
      for (const cell of c.scoring) {
        const t = c.tileAt(cell);
        if (t && t.enh) { t.enh = null; n++; c.ev.push({ t: 'strip', cell }); }
      }
      if (n) { s.v = r2((s.v || 1) + 0.1 * n); c.note('×' + N.fmtM(s.v)); }
    },
    main: (c, s) => { if ((s.v || 1) > 1) c.xmult(s.v); },
  });

  // ───────── v1.4 : accords (tuiles du même chiffre), chiffres, composition du sac, règles
  const ACC = (c) => c.accN >= 3;
  tal('choeur', 'Chœur', 1, 4, 'choir', '<c>+80 Chips</c> si la main contient un <k>Trio</k> (3 tuiles du même chiffre) ou mieux.', { main: (c) => { if (ACC(c)) c.chips(80); } });
  tal('dyade', 'Dyade', 1, 4, 'digit:2', 'Chaque <k>2</k> qui marque : <c>+20 Chips</c>.', { tile: (c, s, i) => { if (i.d === 2) c.chips(20); } });
  tal('tetractys', 'Tétractys', 1, 4, 'tetractys', 'Chaque <k>4</k> qui marque : <m>+3 Mult</m>.', { tile: (c, s, i) => { if (i.d === 4) c.mult(3); } });
  tal('pentacle', 'Pentacle', 1, 5, 'pentacle', 'Chaque <k>5</k> posé qui marque : <g>+$1</g>.', { tile: (c, s, i) => { if (i.placed && i.d === 5) c.money(1); } });
  tal('lemniscate', 'Lemniscate', 1, 5, 'lemniscate', 'Chaque <k>8</k> gardé en main : <m>+8 Mult</m>.', { held: (c, s, t) => { if (t.d === 8 && t.enh !== 'cam') c.mult(8); } });
  tal('tetebeche', 'Tête-bêche', 1, 5, 'flip69', 'Pour former un Trio, un Quatuor ou un Quintette, les <k>6</k> et les <k>9</k> comptent comme un même chiffre.', {});
  tal('ducat', 'Ducat', 1, 5, 'ducat', 'Chaque tuile d’<k>Or</k> posée qui marque : <g>+$2</g>.', { tile: (c, s, i) => { if (i.placed && i.t && i.t.enh === 'or') c.money(2); } });

  tal('pupitre', 'Pupitre', 2, 6, 'lectern', '<m>+4 Mult</m> par tuile posée du même chiffre, à partir de deux : <m>+8</m> pour deux 7, <m>+20</m> pour un Quintette.', { main: (c) => { if (c.accN >= 2) c.mult(4 * c.accN); } });
  tal('unisson', 'L’Unisson', 2, 7, 'unison', '<x>×2 Mult</x> si toutes les tuiles posées portent le même chiffre (3 min.).', { main: (c) => { if (c.allSame) c.xmult(2); } });
  tal('canon', 'Canon', 2, 7, 'canon', 'Les tuiles posées qui forment un <k>Trio</k> ou mieux se déclenchent <k>une fois de plus</k>.', { retrig: (c, s, i) => (i.placed && ACC(c) && c.accCells.has(i.cell) ? 1 : 0) });
  tal('harmonie', 'Harmonie', 2, 6, 'lyre', (s) => 'Gagne <m>+1 Mult</m> par tuile de chaque accord joué (deux tuiles du même chiffre ou plus).' + cur(s, 'm'), { v: 0, before: (c, s) => { if (c.accN >= 2) s.v = (s.v || 0) + c.accN; }, main: (c, s) => { if (s.v) c.mult(s.v); } });
  tal('resonance', 'Résonance', 2, 7, 'resonance', 'Les accords demandent <k>une tuile de moins</k> : 2 tuiles identiques font un Trio, 3 un Quatuor, 4 un Quintette.', {});
  tal('triade', 'Triade', 2, 6, 'digit:3', 'Chaque <k>3</k> posé se déclenche <k>deux fois de plus</k>.', { retrig: (c, s, i) => (i.placed && i.d === 3 ? 2 : 0) });
  tal('hexagramme', 'Hexagramme', 2, 6, 'hexagram', 'Chaque <k>6</k> posé qui marque : <x>×1,25 Mult</x>.', { tile: (c, s, i) => { if (i.placed && i.d === 6) c.xmult(1.25); } });
  tal('monomanie', 'Monomanie', 2, 6, 'obsession', '<m>+2 Mult</m> par tuile de ton <k>chiffre favori</k> (le plus nombreux de ton sac).', { main: (c) => c.mult(2 * N.E.favCount(c.run)) });
  tal('depouillement', 'Dépouillement', 2, 6, 'leaf', '<m>+3 Mult</m> par tuile de moins que 45 dans ton sac.', { main: (c) => c.mult(3 * Math.max(0, 45 - c.run.tiles.length)) });
  tal('neuvaine', 'Neuvaine', 2, 6, 'nine', '<g>+$1</g> par <k>9</k> de ton sac à la fin de chaque épreuve (max. <g>$8</g>).', { cash: (run) => Math.min(8, N.E.bagCount(run, 9)) });
  tal('fonderie', 'Fonderie', 2, 7, 'anvil', 'Commence à <x>×1 Mult</x> et monte de <x>0,25</x> par tuile de <k>Fer</k> dans ton sac.', { main: (c) => { const n = N.E.enhCount(c.run, 'fer'); if (n) c.xmult(r2(1 + 0.25 * n)); } });
  tal('copiste', 'Copiste', 2, 6, 'scribe', (s) => 'Gagne <x>×0,2 Mult</x> chaque fois qu’une tuile rejoint ton sac.' + cur(s, 'x'), { v: 1, added: (run, s, n) => { s.v = r2((s.v || 1) + 0.2 * n); }, main: (c, s) => { if ((s.v || 1) > 1) c.xmult(s.v); } });
  tal('aimant', 'Aimant', 2, 6, 'magnet', 'Au début de chaque épreuve, une tuile au hasard de ton sac prend ton <k>chiffre favori</k>.', { blind: (run, s, ev, who) => N.E.magnet(run, ev, who) });
  tal('palimpseste', 'Palimpseste', 2, 7, 'palimpsest', 'La grille n’est plus remplacée entre les épreuves d’une même Sphère : la <k>Plénitude</k> devient atteignable.', {});
  tal('constellation', 'Constellation', 2, 7, 'constel', '<x>×2 Mult</x> si la main complète un chiffre : ses 9 cases de la grille sont alors remplies.', { main: (c) => { if (c.digitDone) c.xmult(2); } });
  tal('babel', 'Tour de Babel', 2, 7, 'babel', (s) => 'Gagne <x>×0,05 Mult</x> par tuile <k>empilée</k> sur une tuile du même chiffre.' + cur(s, 'x'), { v: 1, before: (c, s) => { if (c.stacks) s.v = r2((s.v || 1) + 0.05 * c.stacks); }, main: (c, s) => { if ((s.v || 1) > 1) c.xmult(s.v); } });

  tal('enlumineur', 'Enlumineur', 2, 6, 'quill', 'Révèle <k>1 case</k> de la grille après chaque main. Utile pour viser la <k>Plénitude</k>.', {});
  tal('faussaire', 'Faussaire', 3, 8, 'mask', 'Tu peux <k>empiler</k> une tuile sur n’importe quelle case du même chiffre, <k>sans attendre</k> que ses 9 cases soient remplies.', {});
  tal('chef', 'Chef d’orchestre', 3, 8, 'baton', '<x>×3 Mult</x> si la main contient un <k>Quatuor</k> (4 tuiles du même chiffre) ou mieux.', { main: (c) => { if (c.accN >= 4) c.xmult(3); } });
  tal('monarque', 'Monarque', 3, 8, 'scepter', 'Chaque <k>9</k> gardé en main : <x>×1,5 Mult</x>.', { held: (c, s, t) => { if (t.d === 9 && t.enh !== 'cam') c.xmult(1.5); } });
  tal('brevet', 'Brevet de maîtrise', 3, 8, 'diploma', '<x>×3 Mult</x> si ton sac contient au moins <k>16 tuiles améliorées</k>.', { main: (c) => { if (N.E.enhCount(c.run) >= 16) c.xmult(3); } });

  // ───────── Légendaires (via l'Éclipse Météore)
  tal('carre_latin', 'Carré latin', 4, 20, 'latin', 'Chaque 9 qui marque : <x>×1,5 Mult</x>.', { tile: (c, s, i) => { if (i.d === 9) c.xmult(1.5); } });
  tal('tortue', 'Tortue sacrée', 4, 20, 'tortoise', 'Toutes les cases qui marquent se déclenchent <k>une fois de plus</k>.', { retrig: () => 1 });
  tal('theoreme', 'Théorème', 4, 20, 'theorem', 'Chaque chiffre qui marque ajoute son <k>carré</k> aux Chips (un 9 donne +81).', { tile: (c, s, i) => c.chips(i.d * i.d) });
  tal('sphere9', 'Neuvième Sphère', 4, 20, 'spheres', (s) => 'Gagne <x>×1 Mult</x> à chaque Gardien vaincu.' + cur(s, 'x'), { v: 1, boss: (run, s) => { s.v = (s.v || 1) + 1; }, main: (c, s) => { if ((s.v || 1) > 1) c.xmult(s.v); } });
  tal('infini', 'L’Infini', 4, 20, 'infinity', 'Après chaque main, la figure jouée gagne <k>1 niveau</k>.', { after: (c) => { N.E.levelUp(c.run, c.fk, 1); c.note('Niveau +1'); } });
  tal('enneade', 'L’Ennéade', 4, 20, 'enneagram', '<x>×Mult</x> égal au nombre de tuiles de ton accord : <x>×2</x> pour deux tuiles du même chiffre, <x>×5</x> pour un Quintette.', { main: (c) => { if (c.accN >= 2) c.xmult(c.accN); } });

  N.TALS = L;
  N.TAL_BY = Object.fromEntries(L.map((t) => [t.id, t]));
  // v1.4.4 : valeur réelle, à l'instant, des talismans qui dépendent du sac, de l'argent ou de l'épreuve. u : x, m (Mult), g ($)
  const pl = (n, a, b) => n + ' ' + (n > 1 ? b : a);
  const LIVE = {
    fonderie: (run) => { const n = N.E.enhCount(run, 'fer'); return { u: 'x', v: r2(1 + 0.25 * n), why: pl(n, 'tuile de Fer', 'tuiles de Fer') + ' dans ton sac' }; },
    brevet: (run) => { const n = N.E.enhCount(run); return { u: 'x', v: n >= 16 ? 3 : 1, why: pl(n, 'tuile améliorée', 'tuiles améliorées') + ' sur 16' }; },
    crescendo: (run) => { const n = run.B ? run.B.playIdx : 0; return { u: 'x', v: 1 + 0.25 * n, why: pl(n, 'main déjà jouée', 'mains déjà jouées') }; },
    monomanie: (run) => { const n = N.E.favCount(run); return { u: 'm', v: 2 * n, why: pl(n, 'tuile', 'tuiles') + ' de ton chiffre favori, le ' + N.E.favDigit(run) }; },
    depouillement: (run) => ({ u: 'm', v: 3 * Math.max(0, 45 - run.tiles.length), why: pl(run.tiles.length, 'tuile', 'tuiles') + ' dans ton sac' }),
    thesauriseur: (run) => ({ u: 'm', v: 2 * Math.floor(Math.max(0, run.money) / 5), why: 'avec $' + run.money }),
    neuvaine: (run) => { const n = N.E.bagCount(run, 9); return { u: 'g', v: Math.min(8, n), why: pl(n, 'tuile 9', 'tuiles 9') + ' dans ton sac' }; },
    rentier: (run) => ({ u: 'g', v: Math.floor(Math.max(0, run.money) / 10), why: 'avec $' + run.money }),
  };
  N.talLive = function (run, s) {
    if (!run || !s) return null;
    const d = N.TAL_BY[s.id];
    if (d.copy) {
      const i = run.tals.indexOf(s), tg = i >= 0 ? N.E.resolve(run, i) : null;
      if (!tg) return null;
      const L = N.talLive(run, tg.s);
      return L && L.u !== 'g' && tg.d.main ? { u: L.u, v: L.v, why: 'copie ' + tg.d.n } : null;
    }
    if (LIVE[d.id]) return LIVE[d.id](run);
    if (d.v === undefined || !s.uid) return null;
    return { u: d.v === 1 ? 'x' : d.id === 'archiviste' ? 'c' : 'm', v: s.v != null ? s.v : d.v, state: true };
  };
  // Tous les ×Mult permanents réunis (hors effets qui dépendent de la main jouée)
  N.talTotal = function (run) {
    let x = 1, n = 0;
    run.tals.forEach((s) => {
      if (N.E.talOff(run, s)) return;
      const L = N.talLive(run, s);
      if (L && L.u === 'x' && L.v > 1) { x *= L.v; n++; }
      if (s.ed === 'ste') { x *= 1.5; n++; }
    });
    return { x, n };
  };
  N.talDesc = (def, s) => (typeof def.d === 'function' ? def.d(s || { v: def.v }) : def.d);
})();

/* NOVEM — v1.4 : défis (parties à règles spéciales) et succès à débloquer */
(function () {
  const by = (arr) => Object.fromEntries(arr.map((x) => [x.id, x]));
  const T = (n, o) => Array.from({ length: n }, () => Object.assign({}, o));
  const std = (o) => { const a = []; for (let d = 1; d <= 9; d++) for (let k = 0; k < 5; k++) a.push(Object.assign({ d }, o || {})); return a; };

  // ───── Défis : objectif = vaincre le Gardien de la Sphère « goal ». req = nombre de défis réussis pour le débloquer.
  N.CHAL = [
    { id: 'monocorde', n: 'Monocorde', icon: 'digit:7', goal: 9,
      rules: ['Ton sac : <k>36 tuiles de 7</k> et 4 Caméléons.', 'Tu commences avec <k>Septième ciel</k>, éternel.', 'Le Gardien <k>L’Impair</k> ne se montre pas.'],
      tiles: () => T(36, { d: 7 }).concat(T(4, { d: 7, enh: 'cam' })), tals: ['septieme'], bossBan: ['impair'] },
    { id: 'pythagore', n: 'Pythagore', icon: 'square2', goal: 6,
      rules: ['Ton sac ne contient que des <k>1</k>, des <k>4</k> et des <k>9</k> : quinze de chaque.', 'Tu commences avec <k>Carrés parfaits</k>, éternel.'],
      tiles: () => T(15, { d: 1 }).concat(T(15, { d: 4 }), T(15, { d: 9 })), tals: ['carres'] },
    { id: 'ambre', n: 'Musée d’ambre', icon: 'amber', goal: 6,
      rules: ['Toutes tes tuiles sont en <k>Ambre</k> : leurs Chips grandissent chaque fois qu’elles marquent.', '<k>−1 main</k> par épreuve.'],
      tiles: () => std({ enh: 'amb' }), mods: { plays: -1 } },
    { id: 'fer', n: 'Cœur de fer', icon: 'anvil', goal: 7,
      rules: ['Toutes tes tuiles sont en <k>Fer</k> : <x>×1,5 Mult</x> pour chacune gardée en main.', '<k>+1</k> taille de main.', 'Aucun intérêt et <k>−1 défausse</k> par épreuve.'],
      tiles: () => std({ enh: 'fer' }), mods: { hand: 1, icap: -5, discards: -1 }, relicBan: ['bourse', 'coffre'] },
    { id: 'double', n: 'Double ou rien', icon: 'sealred', goal: 6,
      rules: ['Toutes tes tuiles ont un <k>Sceau rouge</k> : elles se déclenchent deux fois.', 'Les objectifs sont <k>deux fois plus élevés</k>.'],
      tiles: () => std({ seal: 'rouge' }), tmul: 2 },
    { id: 'palimpseste', n: 'Le Palimpseste', icon: 'palimpsest', goal: 6,
      rules: ['Tu commences avec <k>Palimpseste</k>, éternel : la grille reste d’une épreuve à l’autre dans une même Sphère.', 'Les objectifs sont <k>50 % plus élevés</k>.'],
      tals: ['palimpseste'], tmul: 1.5 },
    { id: 'petit_sac', n: 'Petit sac', icon: 'bag', goal: 6,
      rules: ['Ton sac ne contient que <k>18 tuiles</k> : deux de chaque chiffre.', 'Chaque grille garde <k>8 indices de plus</k> : moins de cases à remplir.'],
      tiles: () => { const a = []; for (let d = 1; d <= 9; d++) a.push({ d }, { d }); return a; }, givens: 8 },
    { id: 'brouillard', n: 'Brouillard éternel', icon: 'fog', goal: 6,
      rules: ['Dans chaque grille, <k>un tiers des indices</k> sont masqués.', 'Ils réapparaissent quand ils marquent.'],
      hide: 1 / 3 },
    { id: 'chrono', n: 'Chronomètre', icon: 'clock', goal: 6, req: 2,
      rules: ['Chaque main doit être jouée en moins de <k>45 secondes</k>.', 'Tu commences avec <g>$10</g>.'],
      timer: 45, money: 10 },
    { id: 'inflation', n: 'Inflation', icon: 'coins', goal: 6, req: 3,
      rules: ['Chaque achat augmente <k>tous les prix de $1</k>, pour toute la partie.', 'Tu commences avec <g>$10</g>.'],
      infl: true, money: 10 },
    { id: 'funambule', n: 'Funambule', icon: 'needle', goal: 5, req: 4,
      rules: ['<k>Une seule main</k> par épreuve.', 'Tu poses jusqu’à <k>9 tuiles</k> et tu as <k>6 défausses</k>.', 'Les objectifs sont <k>divisés par trois</k>.'],
      mods: { plays: -3, place: 4, discards: 3 }, tmul: 1 / 3 },
    { id: 'ascese', n: 'Ascèse', icon: 'hood', goal: 6, req: 5,
      rules: ['<k>Aucun talisman</k> ne peut être obtenu.', 'Toutes les figures commencent au <k>niveau 4</k>.', '<k>+1</k> emplacement de consommable et <k>+1 main</k> par épreuve.'],
      noTal: true, figLvl: 3, mods: { cons: 1, plays: 1 }, ban: ['jugement', 'meteore'] },
  ];
  N.CHAL_BY = by(N.CHAL);

  // ───── Succès
  const P = () => N.Profile.data;
  const st = () => P().stats;
  const F = (k) => (P().figs && P().figs[k]) || 0;
  const nSeen = (k) => Object.keys(P().seen[k] || {}).length;
  const nDone = () => Object.values(P().chal || {}).filter((x) => x && x.done).length;
  const bestStakeWin = () => Math.max(0, ...Object.values(P().deckWins || {}));
  const mx = (m) => (typeof m === 'function' ? m() : m);
  const num = (get, max) => ({ test: () => get() >= mx(max), prog: () => [Math.min(get(), mx(max)), mx(max)] });
  const A = [];
  const ach = (cat, id, n, icon, d, t) => A.push(Object.assign({ cat, id, n, icon, d }, typeof t === 'function' ? { test: t } : t));

  // Ascension
  ach('asc', 'epreuve', 'Premier pas', 'check', 'Remporte ta première épreuve.', () => st().blinds >= 1 || st().bestAnte >= 2);
  ach('asc', 'gardien', 'Briseur de sceaux', 'ward', 'Bats ton premier Gardien.', () => st().bosses >= 1 || st().bestAnte >= 2);
  ach('asc', 'sphere3', 'Étoile du berger', 'star5', 'Atteins la Sphère III.', () => st().bestAnte >= 3);
  ach('asc', 'sphere5', 'Cœur du ciel', 'sun', 'Atteins la Sphère V.', () => st().bestAnte >= 5);
  ach('asc', 'sphere7', 'Anneaux de Saturne', 'saturn', 'Atteins la Sphère VII.', () => st().bestAnte >= 7);
  ach('asc', 'victoire', 'Primum Mobile', 'spheres', 'Gagne une partie : traverse les neuf sphères.', () => st().wins >= 1);
  ach('asc', 'victoires5', 'Habitué des cieux', 'crown', 'Gagne 5 parties.', num(() => st().wins, 5));
  ach('asc', 'empyree', 'Empyrée', 'infinity', 'Atteins la Sphère XI en mode infini.', () => st().bestAnte >= 11);
  ach('asc', 'nuit', 'Veilleur de nuit', 'moon', 'Gagne une partie en veille Nuit (III) ou plus difficile.', () => bestStakeWin() >= 3);
  ach('asc', 'abime', 'Au fond de l’Abîme', 'void', 'Gagne une partie en veille Abîme (VI).', () => bestStakeWin() >= 6);
  ach('asc', 'coffrets', 'Coffrets ouverts', 'chest', 'Débloque les 9 coffrets.', num(() => N.DECKS.filter((d) => N.Profile.deckUnlocked(d.id)).length, 9));
  ach('asc', 'voyageur', 'Grand voyageur', 'compass', 'Gagne avec 3 coffrets différents.', num(() => Object.keys(P().deckWins || {}).length, 3));

  // Figures
  ach('fig', 'croix', 'Croisée des chemins', 'cross', 'Joue une Croix.', () => F('cro') >= 1);
  ach('fig', 'triple', 'Triple alliance', 'trinity', 'Joue un Triple.', () => F('tri') >= 1);
  ach('fig', 'quadruple', 'Quadrature', 'box', 'Joue un Quadruple.', () => F('con') >= 1);
  ach('fig', 'plenitude', 'Plénitude', 'planet-primum', 'Remplis toute une grille.', () => st().plen >= 1);
  ach('fig', 'trio', 'Premier Trio', 'trio', 'Joue un Trio : 3 tuiles du même chiffre.', () => F('tio') >= 1);
  ach('fig', 'quatuor', 'Quatuor', 'lectern', 'Joue un Quatuor.', () => F('qua') >= 1);
  ach('fig', 'quintette', 'Quintette', 'unison', 'Joue un Quintette.', () => F('qui') >= 1);
  ach('fig', 'bestiaire', 'Bestiaire céleste', 'constel', 'Joue les ' + N.FIGS.length + ' figures, sur l’ensemble de tes parties.', num(() => N.FIGS.filter((f) => F(f.k) > 0).length, N.FIGS.length));
  ach('fig', 'astronome', 'Astronome', 'telescope', 'Monte une figure au niveau 10.', num(() => st().maxLvl || 1, 10));
  ach('fig', 'choeur', 'Chef de chœur', 'baton', 'Joue 50 Trios, Quatuors ou Quintettes.', num(() => st().accords || 0, 50));

  // Records
  ach('rec', 'score10k', 'Dix mille', 'spark4', 'Marque 10 000 points en une seule main.', () => st().bestScore >= 1e4);
  ach('rec', 'score100k', 'Cent mille', 'nova', 'Marque 100 000 points en une seule main.', () => st().bestScore >= 1e5);
  ach('rec', 'score1m', 'Le million', 'supernova', 'Marque 1 million de points en une seule main.', () => st().bestScore >= 1e6);
  ach('rec', 'score100m', 'Astronomique', 'blackhole', 'Marque 100 millions de points en une seule main.', () => st().bestScore >= 1e8);
  ach('rec', 'un_geste', 'D’un seul geste', 'hand', 'Remporte une épreuve en une seule main.', () => st().oneHand >= 1);
  ach('rec', 'extremis', 'In extremis', 'hourglass', 'Bats un Gardien avec ta toute dernière main.', () => st().lastHand >= 1);
  ach('rec', 'main_sure', 'Main sûre', 'eye', 'Bats un Gardien sans faire une seule erreur.', () => st().cleanBoss >= 1);

  // Sac et talismans
  ach('sac', 'mono', 'Monomaniaque', 'obsession', 'Aie 15 tuiles du même chiffre dans ton sac.', num(() => st().maxSame || 5, 15));
  ach('sac', 'ascete', 'Ascète', 'leaf', 'Réduis ton sac à 30 tuiles ou moins.', () => (st().minBag || 99) <= 30);
  ach('sac', 'grenier', 'Grenier', 'basket', 'Aie 70 tuiles ou plus dans ton sac.', num(() => st().maxBag || 45, 70));
  ach('sac', 'orfevrerie', 'Orfèvrerie', 'gem', 'Aie 20 tuiles améliorées dans ton sac.', num(() => st().maxEnh || 0, 20));
  ach('sac', 'legende', 'Légende', 'latin', 'Possède un talisman Légendaire.', () => st().legend >= 1);
  ach('sac', 'cresus', 'Crésus', 'coins', 'Possède $100 en même temps.', num(() => st().bestMoney || 0, 100));
  ach('sac', 'curieux', 'Curieux', 'eye', 'Découvre 50 talismans.', num(() => nSeen('tal'), 50));
  ach('sac', 'encyclopedie', 'Encyclopédiste', 'books', 'Découvre tous les talismans.', num(() => nSeen('tal'), () => N.TALS.length));
  ach('sac', 'astrologue', 'Astrologue', 'planet', 'Utilise 30 Astres.', num(() => st().astres, 30));
  ach('sac', 'tarologue', 'Tarologue', 'cards', 'Utilise 30 Arcanes.', num(() => st().arcanes, 30));
  ach('sac', 'voix', 'Les neuf voix', 'bell', 'Rencontre les 9 Intelligences.', num(() => nSeen('intel'), 9));

  // Défis
  ach('def', 'defi1', 'Défi relevé', 'target', 'Réussis un défi.', () => nDone() >= 1);
  ach('def', 'defi6', 'Six travaux', 'hammer', 'Réussis 6 défis.', num(nDone, 6));
  ach('def', 'defis', 'Maître des défis', 'archon', 'Réussis tous les défis.', num(nDone, () => N.CHAL.length));

  N.ACH = A;
  N.ACH_BY = by(A);
  N.ACH_CATS = [['asc', 'Ascension'], ['fig', 'Figures'], ['rec', 'Exploits'], ['sac', 'Sac et collection'], ['def', 'Défis']];
})();

/* NOVEM — moteur de partie (sans DOM) */
(function () {
  const S = N.Sudoku;
  const E = (N.E = {});
  const hide = (o, k, v) => Object.defineProperty(o, k, { value: v, writable: true, configurable: true, enumerable: false });
  const prof = (k, v, run) => !N.LESSON && !(run && run.lesson) && N.Profile && N.Profile.event && N.Profile.event(k, v, run);
  const see = (kind, id) => !N.LESSON && N.Profile && N.Profile.see && N.Profile.see(kind, id);
  const src = (s) => ({ k: 'tal', uid: s.uid });
  const srcOf = (s) => (!s ? null : s.k ? s : { k: 'tal', uid: s.uid });
  E.tnote = (ev, s, text) => ev && ev.push({ t: 'n', text, s: srcOf(s) });

  E.R = (run) => { if (!run._r) hide(run, '_r', new N.RNG(run.rng)); return run._r; };
  E.serialize = (run) => { if (run._r) run.rng = run._r.s.slice(); return JSON.stringify(run); };
  E.tile = (run, uid) => {
    if (!run._tm) hide(run, '_tm', new Map(run.tiles.map((t) => [t.uid, t])));
    return run._tm.get(uid);
  };
  const dirty = (run) => { if (run._tm) run._tm = null; };

  // ───────────────────────── Paramètres
  const ED_EXTRA = { lun: 2, sol: 3, ste: 5, nea: 5 };
  E.params = function (run) {
    const p = Object.assign({}, N.BASE);
    const add = (m) => { if (m) for (const k in m) p[k] = (p[k] || 0) + m[k]; };
    add(N.DECK_BY[run.deck].mods);
    for (let s = 0; s <= run.stake; s++) add(N.STAKES[s] && N.STAKES[s].mods);
    for (const id of run.relics) add(N.RELIC_BY[id] && N.RELIC_BY[id].mods);
    const ch = E.chal(run);
    if (ch) add(ch.mods);
    let prob = 1;
    for (const s of run.tals) {
      const d = N.TAL_BY[s.id];
      if (s.ed === 'nea') p.tal += 1;
      if (talOff(run, s)) continue;
      add(d.mods);
      if (d.prob) prob *= d.prob;
    }
    p.hand += run.handMod || 0;
    p.prob = prob;
    return p;
  };
  E.exorcised = (run) => run.tals.some((s) => s.id === 'exorciste');
  E.boss = (run) => (run.B && run.B.boss && !E.exorcised(run) ? run.B.boss : null);
  function talOff(run, s) { return !!(run.B && run.B.off && run.B.off === s.uid && run.B.boss && !E.exorcised(run)); }
  E.talOff = talOff;
  E.handSize = (run) => Math.max(run.B && run.B.ext ? E.EXT.place : 1, E.params(run).hand + (E.boss(run) === 'plomb' ? -1 : 0));
  E.maxPlace = (run) => run.B && run.B.ext ? E.EXT.place : Math.max(1, E.params(run).place + (run.B ? run.B.bonusPlace : 0));
  E.consRoom = (run) => E.params(run).cons - run.cons.length;
  E.talRoom = (run) => E.params(run).tal - run.tals.length;
  E.figLevel = (run, fk) => (E.boss(run) === 'empyree' ? 1 : run.figs[fk].lvl);
  E.figBase = (run, fk, lvl) => {
    const f = N.FIG_BY[fk];
    lvl = lvl || E.figLevel(run, fk);
    let c = f.c + f.lc * (lvl - 1), m = f.m + f.lm * (lvl - 1);
    if (E.boss(run) === 'silex') { c = Math.max(1, Math.round(c / 2)); m = Math.max(1, Math.round(m / 2)); }
    return { c, m, lvl };
  };
  E.mostPlayed = (run) => {
    let best = 'esq', n = -1;
    for (const f of N.FIGS) if (run.figs[f.k].played > n) { n = run.figs[f.k].played; best = f.k; }
    return best;
  };
  E.price = (run, base) => (base <= 0 ? 0 : Math.max(1, Math.round((base * (100 - Math.min(75, E.params(run).discount))) / 100)) + (run.infl || 0));

  // ───────────────────────── v1.4 : défis, composition du sac, accords
  E.chal = (run) => (run && run.chal && N.CHAL_BY ? N.CHAL_BY[run.chal] || null : null);
  E.goalAnte = (run) => { const ch = E.chal(run); return ch ? ch.goal : 9; };
  E.hasTal = (run, id) => run.tals.some((s) => s.id === id && !talOff(run, s));
  E.bagCount = (run, d) => run.tiles.filter((t) => t.d === d && t.enh !== 'cam').length;
  E.enhCount = (run, enh) => run.tiles.filter((t) => (enh ? t.enh === enh : !!t.enh)).length;
  E.favDigit = function (run) {
    const n = new Array(10).fill(0);
    for (const t of run.tiles) if (t.enh !== 'cam') n[t.d]++;
    let best = 1;
    for (let d = 2; d <= 9; d++) if (n[d] > n[best]) best = d;
    return best;
  };
  E.favCount = (run) => E.bagCount(run, E.favDigit(run));
  // Délai de L'Horloge (Gardien) ou du défi Chronomètre, en secondes (0 = pas de minuteur)
  E.timer = function (run) {
    if (!run || run.phase !== 'blind' || !run.B || run.B.ext) return 0;
    const ch = E.chal(run);
    const a = E.boss(run) === 'horloge' ? 40 : 0, b = ch && ch.timer ? ch.timer : 0;
    return a && b ? Math.min(a, b) : a || b;
  };
  // Les tuiles du sac prennent un chiffre (As d'Épées, Aimant)
  E.converge = function (run, src, n, ev, s) {
    const r = E.R(run);
    const d = src.d;
    const pool = r.shuffle(run.tiles.filter((t) => t !== src && t.enh !== 'cam' && t.d !== d));
    const hit = pool.slice(0, n);
    hit.forEach((t) => { t.d = d; ev && ev.push({ t: 'tile', uid: t.uid }); });
    if (ev && hit.length) ev.push({ t: 'n', text: hit.length + (hit.length > 1 ? ' tuiles deviennent des ' : ' tuile devient un ') + d, s: srcOf(s) });
    if (run.B) E.sortHand(run);
    return hit.length;
  };
  E.magnet = function (run, ev, s) {
    const fav = E.favDigit(run);
    const r = E.R(run);
    const pool = run.tiles.filter((t) => t.enh !== 'cam' && t.d !== fav);
    if (!pool.length) return;
    const t = r.pick(pool);
    t.d = fav;
    ev && ev.push({ t: 'n', text: 'Une tuile devient un ' + fav, s: srcOf(s) });
    if (run.B) E.sortHand(run);
  };
  // Partie sauvegardée par une version précédente : on complète ce qui manque
  E.migrate = function (run) {
    if (!run) return run;
    run.figs = run.figs || {};
    for (const f of N.FIGS) if (!run.figs[f.k]) run.figs[f.k] = { lvl: 1, played: 0 };
    run.stats = run.stats || {};
    for (const k of ['discards', 'accords', 'maxAcc']) if (run.stats[k] == null) run.stats[k] = 0;
    return run;
  };

  // Résolution des copies (Écho) et parcours des talismans actifs
  function resolve(run, idx, depth) {
    depth = depth || 0;
    const s = run.tals[idx];
    if (!s || talOff(run, s)) return null;
    const d = N.TAL_BY[s.id];
    if (d.copy) return depth > 6 ? null : resolve(run, idx + 1, depth + 1);
    return { d, s };
  }
  E.resolve = resolve;
  function eachTal(run, copy, fn) {
    const tals = run.tals.slice();
    for (let i = 0; i < tals.length; i++) {
      const s = tals[i];
      if (talOff(run, s)) continue;
      if (copy) { const tg = resolve(run, run.tals.indexOf(s)); if (tg) fn(tg.d, tg.s, s); }
      else { const d = N.TAL_BY[s.id]; if (!d.copy) fn(d, s, s); }
    }
  }

  // ───────────────────────── Objectifs et Sphères
  E.tier = (run) => (run.stake >= 4 ? 2 : run.stake >= 2 ? 1 : 0);
  E.baseTarget = (run, ante) => {
    const t = N.TARGETS[E.tier(run)];
    if (ante <= 9) return t[ante - 1];
    const x = ante - 9;
    return Math.floor(t[8] * Math.pow(1.6 + 0.1 * x, x));
  };
  E.target = (run, kind, bossId) => {
    const base = E.baseTarget(run, run.ante);
    let m = kind === 'small' ? 1 : kind === 'big' ? 1.5 : 2;
    if (kind === 'boss' && bossId && N.BOSS_BY[bossId].tm) m = N.BOSS_BY[bossId].tm;
    const ch = E.chal(run);
    if (ch && ch.tmul) m *= ch.tmul;
    return Math.floor(base * m);
  };
  E.blindTarget = (run, i) => {
    const bl = run.blinds[i];
    const boss = bl.kind === 'boss' && !E.exorcised(run) ? bl.boss : null;
    return E.target(run, bl.kind, boss);
  };
  E.blindReward = (run, i) => { const k = run.blinds[i].kind; return k === 'small' ? (run.stake >= 1 ? 0 : 3) : k === 'big' ? 4 : 5; };
  E.blindName = (run, i) => { const bl = run.blinds[i]; return bl.kind === 'small' ? 'Petite épreuve' : bl.kind === 'big' ? 'Grande épreuve' : N.BOSS_BY[bl.boss].n; };
  E.sphereName = (ante) => (ante <= 9 ? N.SPHERES[ante - 1] : 'Empyrée ' + (ante - 9));

  function rollPres(run) {
    const r = E.R(run);
    const ch = E.chal(run);
    const noTal = ch && ch.noTal ? ['rare', 'insolite', 'irise', 'p_cabinet'] : [];
    const pool = N.PRESAGES.filter((p) => p.min <= run.ante && !noTal.includes(p.id));
    const p = r.pick(pool);
    const o = { id: p.id };
    if (p.id === 'orbital') o.fk = r.pick(N.FIGS.filter((f) => f.k !== 'esq' && f.k !== 'ple')).k;
    return o;
  }
  function rollRelic(run, excl) {
    const ban = (E.chal(run) && E.chal(run).relicBan) || [];
    const pool = N.RELICS.filter((x) => !run.relics.includes(x.id) && !(excl || []).includes(x.id) && !ban.includes(x.id) && (!x.req || run.relics.includes(x.req)));
    return pool.length ? E.R(run).pick(pool).id : null;
  }
  function setupAnte(run) {
    const r = E.R(run);
    const fin = run.ante % 9 === 0;
    const ban = (E.chal(run) && E.chal(run).bossBan) || [];
    const pool = N.BOSSES.filter((b) => (fin ? b.fin : !b.fin && b.min <= run.ante) && !ban.includes(b.id));
    let avail = pool.filter((b) => !run.bossSeen.includes(b.id));
    if (!avail.length) { run.bossSeen = run.bossSeen.filter((id) => !pool.some((b) => b.id === id)); avail = pool; }
    const boss = r.pick(avail);
    run.bossSeen.push(boss.id);
    see('boss', boss.id);
    run.blinds = [
      { kind: 'small', st: 'next', pres: rollPres(run) },
      { kind: 'big', st: 'up', pres: rollPres(run) },
      { kind: 'boss', st: 'up', boss: boss.id },
    ];
    run.bi = 0;
    run.relicOffer = rollRelic(run);
  }

  // ───────────────────────── Nouvelle partie
  function makeTal(run, id, o) {
    const d = N.TAL_BY[id];
    const s = { uid: ++run.nid, id };
    if (d.v !== undefined) s.v = d.v;
    if (o) Object.assign(s, o);
    see('tal', id);
    return s;
  }
  E.makeTal = makeTal;
  E.newRun = function (opts) {
    opts = Object.assign({}, opts || {});
    const ch0 = opts.chal && N.CHAL_BY && N.CHAL_BY[opts.chal];
    if (ch0) { opts.deck = ch0.deck || 'ivoire'; opts.stake = ch0.stake || 0; }
    const seed = String(opts.seed || N.newSeed()).toUpperCase().slice(0, 16);
    const run = {
      v: 1, seed, rng: new N.RNG(seed).s, deck: opts.deck || 'ivoire', stake: opts.stake || 0,
      ante: 1, bi: 0, blinds: [], phase: 'select', money: 4, tiles: [], nid: 0,
      tals: [], cons: [], relics: [], figs: {}, bossSeen: [], relicOffer: null, pend: {},
      B: null, shop: null, pack: null, cash: null, lastFig: null, handMod: 0, endless: false, won: false,
      stats: { plays: 0, best: 0, bestFig: null, units: 0, plen: 0, mistakes: 0, destroyed: 0, skips: 0, blinds: 0, rerolls: 0, bought: 0, astres: 0, arcanes: 0, score: 0, discards: 0, accords: 0, maxAcc: 0 },
      t0: Date.now(),
    };
    for (const f of N.FIGS) run.figs[f.k] = { lvl: 1, played: 0 };
    const deck = N.DECK_BY[run.deck];
    for (let d = 1; d <= 9; d++) for (let k = 0; k < 5; k++) {
      const t = { uid: ++run.nid, d };
      if (deck.cam && k === 0) t.enh = 'cam';
      run.tiles.push(t);
    }
    run.money += deck.money || 0;
    if (deck.relics) run.relics.push(...deck.relics);
    if (deck.allLvl) for (const f of N.FIGS) run.figs[f.k].lvl += deck.allLvl;
    if (deck.cons) for (const [k, id] of deck.cons) run.cons.push({ uid: ++run.nid, kind: k, id });
    if (deck.tals) for (const id of deck.tals) run.tals.push(makeTal(run, id, { eternal: true }));
    const ch = opts.chal && N.CHAL_BY && N.CHAL_BY[opts.chal];
    if (ch) {
      run.chal = ch.id;
      if (ch.tiles) {
        run.tiles = [];
        for (const sp of ch.tiles()) run.tiles.push(Object.assign({ uid: ++run.nid }, sp));
      }
      if (ch.money != null) run.money = ch.money;
      if (ch.tals) for (const id of ch.tals) run.tals.push(makeTal(run, id, { eternal: true }));
      if (ch.relics) run.relics.push(...ch.relics);
      if (ch.cons) for (const [k, id] of ch.cons) run.cons.push({ uid: ++run.nid, kind: k, id });
      if (ch.figLvl) for (const f of N.FIGS) run.figs[f.k].lvl += ch.figLvl;
      if (ch.setup) ch.setup(run, E);
    }
    E.migrate(run);
    setupAnte(run);
    return run;
  };

  // ───────────────────────── Épreuve
  function makeGrid(run) {
    const r = E.R(run);
    const spec = N.GRID_SPEC[Math.min(run.ante, 9) - 1];
    const boss0 = E.boss(run);
    const ch = E.chal(run);
    const o = boss0 === 'aiguille' ? { givens: 54, level: 1 } : { givens: spec[0] + ((ch && ch.givens) || 0), level: spec[1] };
    // v1.4 : la grille s'accorde au sac — les chiffres nombreux laissent plus de cases vides
    const cnt = new Array(10).fill(0);
    let tot = 0;
    for (const t of run.tiles) if (t.enh !== 'cam') { cnt[t.d]++; tot++; }
    if (tot) { o.w = cnt.map((n) => Math.max(0.15, Math.min(6, (n * 9) / tot))); o.w[0] = 0; }
    const pz = S.puzzle(r, o);
    const g = {
      puz: pz.puz, sol: pz.sol, val: pz.puz.slice(),
      own: new Array(81).fill(0), rev: new Array(81).fill(0), hid: new Array(81).fill(0), notes: new Array(81).fill(0), rot: 0,
    };
    const boss = E.boss(run);
    const frac = boss === 'brouillard' ? 1 / 3 : boss === 'linceul' ? 1 / 2 : ch && ch.hide ? ch.hide : 0;
    if (frac) {
      const gv = [];
      for (let i = 0; i < 81; i++) if (g.puz[i]) gv.push(i);
      r.shuffle(gv);
      gv.slice(0, Math.floor(gv.length * frac)).forEach((i) => (g.hid[i] = 1));
    }
    run.B.gridN++;
    return g;
  }
  function pickOff(run) { return run.tals.length ? E.R(run).pick(run.tals).uid : null; }

  E.selectBlind = function (run) {
    if (run.phase !== 'select') return { ok: false };
    const bl = run.blinds[run.bi], r = E.R(run), ev = [];
    const B = (run.B = {
      kind: bl.kind, boss: bl.boss || null, score: 0, plays: 0, discards: 0, hand: [], draw: [], disc: [], pend: [],
      playIdx: 0, figs: {}, mistakes: 0, free: 0, bonusPlace: 0, face: [], off: null, onlyFig: null, gridN: 0, lastFig: null,
    });
    const boss = E.boss(run);
    if (boss === 'sangsue' || boss === 'gouffre') B.off = pickOff(run);
    const p = E.params(run);
    B.target = E.target(run, bl.kind, boss);
    B.plays = p.plays + (run.pend.time || 0);
    run.pend.time = 0;
    B.discards = p.noDisc ? 0 : p.discards;
    if (boss === 'aiguille') { B.plays = 1; B.bonusPlace += 3; }
    if (boss === 'avare') B.discards = 0;
    B.plays = Math.max(1, B.plays);
    B.discards = Math.max(0, B.discards);
    B.free = p.free;
    const keep = run.keep;
    run.keep = null;
    if (keep && keep.ante === run.ante && E.hasTal(run, 'palimpseste') && boss !== 'aiguille' && keep.g.val.some((v) => !v)) {
      B.grid = keep.g;
      B.grid.hid = new Array(81).fill(0);
      const frac = boss === 'brouillard' ? 1 / 3 : boss === 'linceul' ? 1 / 2 : 0;
      if (frac) {
        const gv = [];
        for (let i = 0; i < 81; i++) if (B.grid.puz[i]) gv.push(i);
        r.shuffle(gv);
        gv.slice(0, Math.floor(gv.length * frac)).forEach((i) => (B.grid.hid[i] = 1));
      }
      B.kept = true;
    } else B.grid = makeGrid(run);
    const onGrid = new Set(B.grid.own.filter((u) => u));
    B.draw = r.shuffle(run.tiles.map((t) => t.uid).filter((u) => !onGrid.has(u)));
    run.phase = 'blind';
    eachTal(run, true, (d, s, who) => { if (d.blind) d.blind(run, s, ev, who); });
    if (p.rev) E.reveal(run, p.rev, ev, { k: 'relic' });
    E.draw(run, ev);
    E.unstick(run, ev);
    return { ok: true, ev };
  };

  E.draw = function (run, ev) {
    const B = run.B, r = E.R(run);
    const need = E.handSize(run) - B.hand.length;
    for (let k = 0; k < need; k++) {
      if (!B.draw.length) {
        // v1.4.3 : pioche et défausse vides → les tuiles des lignes et carrés terminés reviennent
        if (!B.disc.length && !E.recycle(run, ev)) break;
        if (!B.draw.length) {
          B.draw = r.shuffle(B.disc.slice());
          B.disc = [];
          ev && ev.push({ t: 'reshuffle' });
        }
      }
      const uid = B.draw.pop();
      B.hand.push(uid);
      if (E.boss(run) === 'voile' && r.next() < 0.25) B.face.push(uid);
    }
    E.sortHand(run);
  };
  E.sortHand = function (run) {
    const B = run.B;
    if (!B) return;
    const key = (u) => {
      if (B.face.includes(u)) return 100 + u / 1e6;
      const t = E.tile(run, u);
      if (!t) return 200;
      return (t.enh === 'cam' ? 10 : t.d) + u / 1e6;
    };
    B.hand.sort((a, b) => key(a) - key(b));
  };
  E.isFace = (run, uid) => !!(run.B && run.B.face.includes(uid));
  E.isDead = function (run, uid) {
    const B = run.B;
    if (!B || B.face.includes(uid)) return false;
    const t = E.tile(run, uid), g = B.grid;
    if (!t) return false;
    const pend = new Set(B.pend.map((x) => x.cell));
    for (let i = 0; i < 81; i++) {
      if (g.val[i] || pend.has(i)) continue;
      if (t.enh === 'cam' || g.sol[i] === t.d) return false;
    }
    return true;
  };

  // v1.5 : empilement. Quand les 9 cases d'un chiffre sont remplies, ses tuiles se posent par-dessus celles déjà en place.
  // La tuile recouverte part dans la défausse. Le talisman Faussaire permet d'empiler sans attendre les 9 cases.
  E.digitFull = function (run, d) {
    const B = run.B, g = B.grid;
    for (let i = 0; i < 81; i++) if (g.sol[i] === d && !g.val[i] && !B.pend.some((x) => x.cell === i)) return false;
    return true;
  };
  E.canStackDigit = (run, d) => !run.lesson && !run.B.ext && (E.digitFull(run, d) || E.hasTal(run, 'faussaire'));
  E.canStackAt = function (run, uid, cell) {
    const B = run.B, g = B && B.grid, t = B && E.tile(run, uid);
    if (!t || t.enh === 'cam' || !g.val[cell] || g.hid[cell] || g.val[cell] !== t.d) return false;
    if (B.pend.some((x) => x.cell === cell)) return false;
    return E.canStackDigit(run, t.d);
  };
  E.canStack = function (run, uid) {
    if (!run.B || run.B.face.includes(uid)) return false;
    for (let i = 0; i < 81; i++) if (E.canStackAt(run, uid, i)) return true;
    return false;
  };

  // v1.4.3 : les tuiles ne restent plus bloquées sur la grille.
  // Pioche vide : les tuiles posées dans des lignes, colonnes ou carrés déjà complets reviennent dans la pioche
  // (la case garde son chiffre, comme un indice).
  E.recycle = function (run, ev) {
    const B = run.B;
    if (!B || run.lesson) return 0;
    const g = B.grid, r = E.R(run);
    const pend = new Set(B.pend.map((x) => x.cell));
    const back = [];
    for (let u = 0; u < 27; u++) {
      const cells = S.UNITS[u];
      if (!cells.every((i) => g.val[i] && !pend.has(i))) continue;
      for (const i of cells) {
        const uid = g.own[i];
        if (!uid) continue;
        g.own[i] = 0;
        if (E.tile(run, uid)) back.push(uid);
      }
    }
    if (!back.length) return 0;
    B.draw = r.shuffle(B.draw.concat(back));
    ev && ev.push({ t: 'recycle', n: back.length });
    return back.length;
  };
  // Grille remplacée (Plénitude, grille épuisée, sac vide) : toutes les tuiles posées dessus reviennent dans la pioche
  function renewGrid(run, ev, why) {
    const B = run.B, g = B.grid, r = E.R(run);
    const back = [];
    for (let i = 0; i < 81; i++) if (g.own[i] && E.tile(run, g.own[i])) back.push(g.own[i]);
    if (back.length) B.draw = r.shuffle(B.draw.concat(back));
    B.grid = makeGrid(run);
    ev && ev.push({ t: 'newgrid', why, back: back.length, stuck: why === 'stuck' });
  }
  // v1.4 : si plus aucune tuile du sac ne peut être posée sur la grille, une nouvelle grille arrive
  E.canAnyPlace = function (run) {
    const B = run.B;
    if (!B) return true;
    const g = B.grid;
    const pend = new Set(B.pend.map((x) => x.cell));
    const need = new Set();
    let empty = 0;
    for (let i = 0; i < 81; i++) if (!g.val[i] && !pend.has(i)) { need.add(g.sol[i]); empty++; }
    if (!empty) return true;
    let cams = 0;
    for (const u of B.hand.concat(B.draw, B.disc)) {
      if (B.face.includes(u)) return true;
      const t = E.tile(run, u);
      if (!t) continue;
      if (t.enh === 'cam') cams++;
      else if (need.has(t.d)) return true;
    }
    // il ne reste que des Caméléons : on garde la grille s'ils suffisent à la finir
    return cams > 0 && cams >= empty;
  };
  E.unstick = function (run, ev) {
    const B = run.B;
    if (!B || run.lesson || run.phase !== 'blind' || B.pend.length || B.ext) return false;
    if (E.canAnyPlace(run)) return false;
    renewGrid(run, ev, B.hand.length + B.draw.length + B.disc.length ? 'stuck' : 'empty');
    E.draw(run, ev);
    return true;
  };

  // v1.5.1 : une tuile mal posée sans défausse n'est plus détruite. Elle est écartée (B.out) jusqu'à la fin de l'épreuve ;
  // l'épreuve suivante repart de run.tiles, donc elle y revient d'elle-même.
  function outBack(run) {
    const B = run.B;
    if (!B.out || !B.out.length) return false;
    B.disc.push(...B.out.filter((u) => E.tile(run, u)));
    B.out = [];
    return true;
  }
  function setAside(run, uid, ev) {
    const B = run.B;
    B.hand = B.hand.filter((u) => u !== uid);
    B.face = B.face.filter((u) => u !== uid);
    (B.out = B.out || []).push(uid);
    if (B.pend.length) return;
    if (!B.hand.length) {
      // main vidée par les erreurs : elle est perdue, sauf si c'est la dernière
      if (B.plays > 1) { B.plays--; B.playIdx++; ev.push({ t: 'n', text: 'Main vide : une main est perdue.' }); }
      if (!B.draw.length && !B.disc.length && !B.grid.own.some((u) => u)) outBack(run);
      E.draw(run, ev);
    }
    E.unstick(run, ev);
  }

  // ───────────────────────── Pose
  function mistake(run, uid, cell) {
    const B = run.B, ev = [];
    if (B.ext) return extMistake(run, cell);
    B.mistakes++;
    run.stats.mistakes++;
    let forgiven = false;
    if (B.free > 0) { B.free--; forgiven = true; ev.push({ t: 'n', text: 'Erreur pardonnée', s: { k: 'relic' } }); }
    if (!forgiven) {
      for (const s of run.tals) {
        if (talOff(run, s)) continue;
        const d = N.TAL_BY[s.id];
        if (d.forgive && d.forgive(run, s)) { forgiven = true; E.tnote(ev, s, 'Pardonnée'); break; }
      }
    }
    eachTal(run, false, (d, s) => { if (d.onMistake) { const v = s.v; d.onMistake(run, s, ev); if (s.v !== v) E.tnote(ev, s, '+3 Mult'); } });
    let cost = 'none';
    if (!forgiven) {
      if (B.discards > 0) { B.discards--; cost = 'discard'; }
      else { cost = 'tile'; setAside(run, uid, ev); }
    }
    prof('mistake', null, run);
    return { ok: false, mistake: true, cost, cell, ev };
  }

  E.canPlaceHere = function (run, cell) {
    const B = run.B, boss = E.boss(run);
    if (!B.pend.length) return null;
    if (boss === 'cloitre' && B.pend.some((x) => S.BOX[x.cell] !== S.BOX[cell])) return 'Le Cloître : toutes les tuiles dans le même carré.';
    if (boss === 'aligne') {
      const cells = B.pend.map((x) => x.cell).concat(cell);
      const sr = cells.every((c) => S.ROW[c] === S.ROW[cells[0]]);
      const sc = cells.every((c) => S.COL[c] === S.COL[cells[0]]);
      if (!sr && !sc) return 'L’Alignement : même rangée ou colonne.';
    }
    return null;
  };

  E.place = function (run, uid, cell) {
    const B = run.B;
    if (run.phase !== 'blind' || !B) return { ok: false };
    const hi = B.hand.indexOf(uid);
    if (hi < 0) return { ok: false };
    const g = B.grid;
    const stack = E.canStackAt(run, uid, cell);
    if (!stack && (g.val[cell] || B.pend.some((x) => x.cell === cell))) {
      const t0 = E.tile(run, uid), same = t0 && t0.enh !== 'cam' && !B.face.includes(uid) && !g.hid[cell] && g.val[cell] === t0.d;
      return { ok: false, msg: same && !run.lesson ? 'Remplis d’abord les 9 cases de ' + t0.d + ' pour pouvoir empiler.' : 'Cette case est déjà remplie.' };
    }
    if (B.pend.length >= E.maxPlace(run)) return { ok: false, msg: 'Maximum ' + E.maxPlace(run) + ' tuiles par main.' };
    const why = E.canPlaceHere(run, cell);
    if (why) return { ok: false, msg: why };
    const t = E.tile(run, uid);
    if (!t) return { ok: false };
    const d = t.enh === 'cam' ? g.sol[cell] : t.d;
    if (d !== g.sol[cell]) return mistake(run, uid, cell);
    B.hand.splice(hi, 1);
    B.face = B.face.filter((x) => x !== uid);
    B.pend.push(stack ? { cell, uid, d, st: 1 } : { cell, uid, d });
    return { ok: true, d, stack };
  };
  E.unplace = function (run, cell) {
    const B = run.B;
    if (!B) return false;
    const i = B.pend.findIndex((x) => x.cell === cell);
    if (i < 0) return false;
    const x = B.pend.splice(i, 1)[0];
    B.hand.push(x.uid);
    // une case du chiffre se rouvre : les tuiles empilées dans ce coup reviennent aussi en main
    if (!x.st && !E.canStackDigit(run, x.d)) {
      for (const y of B.pend.filter((p) => p.st && p.d === x.d)) B.hand.push(y.uid);
      B.pend = B.pend.filter((p) => !(p.st && p.d === x.d));
    }
    E.sortHand(run);
    return true;
  };
  E.unplaceAll = function (run) { const B = run.B; if (!B) return; while (B.pend.length) E.unplace(run, B.pend[0].cell); };

  E.completed = function (run) {
    const B = run.B, g = B.grid;
    const pend = new Set(B.pend.map((x) => x.cell));
    const cand = new Set();
    for (const x of B.pend) if (!x.st) for (const u of S.CELL_UNITS[x.cell]) cand.add(u); // empiler ne recomplète pas une ligne
    let units = [];
    for (const u of Array.from(cand).sort((a, b) => a - b)) if (S.UNITS[u].every((i) => g.val[i] || pend.has(i))) units.push(u);
    const boss = E.boss(run);
    if (boss === 'rempart') units = units.filter((u) => u >= 18);
    if (boss === 'dedale') units = units.filter((u) => u < 18);
    let full = B.pend.length > 0;
    for (let i = 0; i < 81 && full; i++) if (!g.val[i] && !pend.has(i)) full = false;
    const counts = { r: 0, c: 0, b: 0 };
    for (const u of units) counts[S.unitType(u)]++;
    const align = N.alignments(units.filter((u) => u >= 18).map((u) => u - 18), (b) => S.UNITS[18 + b].every((i) => g.val[i] || pend.has(i)));
    return Object.assign({ units, counts, full, align }, E.accord(run, B.pend));
  };
  // Accord : le plus grand groupe de tuiles posées du même chiffre (Miroir = 2, Tête-bêche : 6 = 9)
  E.accord = function (run, placed) {
    const flip = E.hasTal(run, 'tetebeche');
    const key = (d) => (flip && d === 6 ? 9 : d);
    const cnt = {}, tiles = {};
    for (const x of placed) {
      const t = E.tile(run, x.uid);
      const k = key(x.d);
      cnt[k] = (cnt[k] || 0) + (t && t.enh === 'mir' ? 2 : 1);
      tiles[k] = tiles[k] || 0;
      tiles[k]++;
    }
    let acc = 0, accD = 0;
    for (const k in cnt) if (cnt[k] > acc || (cnt[k] === acc && +k > accD)) { acc = cnt[k]; accD = +k; }
    let accN = acc;
    if (acc >= 2 && E.hasTal(run, 'resonance')) accN++;
    const accCells = new Set(placed.filter((x) => key(x.d) === accD).map((x) => x.cell));
    const allSame = placed.length >= 3 && Object.keys(tiles).length === 1;
    return { acc, accN, accD, accCells, allSame };
  };
  // Figure retenue : la meilleure entre celle des unités complétées, celle de l'accord et celles des carrés alignés
  const alignOf = (comp, fk) => { const a = (comp.align || []).find((x) => x.k === fk); return a ? a.boxes : null; };
  E.figOf = function (run, comp) {
    let cands = [N.classify(comp.counts, comp.full)];
    const ak = N.ACC_FIG(comp.accN || 0);
    if (ak) cands.push(ak);
    (comp.align || []).forEach((a) => cands.push(a.k));
    // L'Œil et La Bouche : si le coup vaut plusieurs figures, on retient celle que le Gardien autorise
    const B = run.B, boss = E.boss(run);
    if (boss === 'oeil' || boss === 'bouche') {
      const ok = cands.filter((fk) => fk === 'esq' || (boss === 'oeil' ? !B.figs[fk] : !B.onlyFig || B.onlyFig === fk));
      if (ok.length) cands = ok;
    }
    if (cands.includes('ple')) return 'ple';
    const v = (fk) => { const b = E.figBase(run, fk); return b.c * b.m; };
    return cands.reduce((a, b) => (v(b) > v(a) ? b : a));
  };
  E.preview = function (run) {
    const B = run.B;
    if (!B || !B.pend.length) return null;
    const comp = E.completed(run);
    const fk = E.figOf(run, comp);
    const b = E.figBase(run, fk);
    return { fk, lvl: b.lvl, C: b.c, M: b.m, units: comp.units, full: comp.full, accD: N.FIG_BY[fk].acc ? comp.accD : 0, accCells: N.FIG_BY[fk].acc ? comp.accCells : null, align: alignOf(comp, fk) };
  };

  // ───────────────────────── Score d'une main
  function debuffed(run, d, given) {
    const b = E.boss(run);
    return (b === 'impair' && d % 2 === 1) || (b === 'pair' && d % 2 === 0) || (b === 'ombre' && given);
  }
  function makeCtx(run, fk, comp, placed, ev) {
    const B = run.B, g = B.grid, r = E.R(run);
    const c = { run, B, fk, comp, counts: comp.counts, units: comp.units, n: comp.units.length, full: comp.full, placed, ev, cur: null, glass: new Set(), prob: E.params(run).prob, C: 0, M: 0 };
    c.placedSet = new Set(placed.map((x) => x.cell));
    c.digits = placed.map((x) => x.d);
    c.acc = comp.acc || 0; c.accN = comp.accN || 0; c.accD = comp.accD || 0; c.accCells = comp.accCells || new Set(); c.allSame = !!comp.allSame;
    c.maxSame = c.acc;
    c.stacks = placed.filter((x) => x.st).length;
    c.digitDone = Array.from(new Set(placed.filter((x) => !x.st).map((x) => x.d))).some((d) => g.val.filter((v) => v === d).length >= 9);
    c.bouture = [];
    const ds = Array.from(new Set(c.digits)).sort((a, b) => a - b);
    let best = ds.length ? 1 : 0, run_ = 1;
    for (let i = 1; i < ds.length; i++) { if (ds[i] === ds[i - 1] + 1) { run_++; best = Math.max(best, run_); } else run_ = 1; }
    c.seq = best;
    c.sum = c.digits.reduce((a, b) => a + b, 0);
    c.nBoxes = new Set(placed.map((x) => S.BOX[x.cell])).size;
    c.sameLine = placed.length > 0 && (placed.every((x) => S.ROW[x.cell] === S.ROW[placed[0].cell]) || placed.every((x) => S.COL[x.cell] === S.COL[placed[0].cell]));
    c.filled = g.val.filter((v) => v).length;
    c.empty = 81 - c.filled;
    c.first = B.playIdx === 0;
    c.last = B.plays === 1;
    const sc = new Set(placed.map((x) => x.cell));
    comp.units.forEach((u) => S.UNITS[u].forEach((i) => sc.add(i)));
    if (comp.full) for (let i = 0; i < 81; i++) sc.add(i);
    c.scoring = Array.from(sc);
    c.tileAt = (cell) => (g.own[cell] ? E.tile(run, g.own[cell]) : null);
    c.heldMax = () => {
      let m = 0;
      for (const u of B.hand) {
        if (B.face.includes(u)) continue;
        const t = E.tile(run, u);
        if (t.enh !== 'cam') m = Math.max(m, t.d);
      }
      return m;
    };
    c.rint = (a, b) => r.range(a, b);
    c.roll = (p) => r.next() < p * c.prob;
    const push = (t, v, s) => ev.push({ t, v, s: s || c.cur, C: c.C, M: c.M });
    c.chips = (n, s) => { if (!n) return; c.C += n; push('c', n, s); };
    c.mult = (n, s) => { if (!n) return; c.M += n; push('m', n, s); };
    c.xmult = (n, s) => { if (n === 1) return; c.M *= n; push('x', n, s); };
    c.money = (n, s) => { if (!n) return; run.money = Math.max(0, run.money + n); ev.push({ t: '$', v: n, s: s || c.cur, money: run.money }); };
    c.note = (text, s) => ev.push({ t: 'n', text, s: s || c.cur });
    c.setBase = () => { const b = E.figBase(run, fk); c.lvl = b.lvl; c.C = b.c; c.M = b.m; };
    c.relevel = () => { c.setBase(); ev.push({ t: 'fig', fk, lvl: c.lvl, C: c.C, M: c.M, accD: N.FIG_BY[fk].acc ? c.accD : 0 }); };
    c.setBase();
    return c;
  }
  function scoreCell(c, cell, kind, u) {
    const run = c.run, g = run.B.grid;
    const d = g.val[cell], uid = g.own[cell];
    const t = uid ? E.tile(run, uid) : null;
    const info = { cell, d, t, placed: c.placedSet.has(cell), src: kind, u, given: !uid };
    if (g.hid[cell]) { g.hid[cell] = 0; c.ev.push({ t: 'unhide', cell }); }
    if (debuffed(run, d, !uid)) { c.ev.push({ t: 'debuff', cell }); return; }
    let reps = 1 + (t && t.seal === 'rouge' ? 1 : 0);
    eachTal(run, true, (dd, s) => { if (dd.retrig) reps += dd.retrig(c, s, info) || 0; });
    const cs = { k: 'cell', cell };
    for (let k = 0; k < reps; k++) {
      if (k > 0) c.ev.push({ t: 'again', cell });
      c.chips(d, cs);
      if (t) {
        if (t.enh === 'grav') c.chips(30, cs);
        else if (t.enh === 'ard') c.mult(4, cs);
        else if (t.enh === 'cri') { c.xmult(2, cs); c.glass.add(t.uid); }
        else if (t.enh === 'for') { if (c.roll(1 / 5)) c.mult(20, cs); if (c.roll(1 / 15)) c.money(20, cs); }
        else if (t.enh === 'amb') { c.chips(10 + (t.amb || 0), cs); t.amb = (t.amb || 0) + 5; }
        else if (t.enh === 'bou' && !c.bouture.some((x) => x.uid === t.uid) && c.roll(1 / 4)) { c.bouture.push({ uid: t.uid, d: t.d }); c.note('Bouture !', cs); }
        if (t.ed === 'lun') c.chips(50, cs);
        else if (t.ed === 'sol') c.mult(10, cs);
        else if (t.ed === 'ste') c.xmult(1.5, cs);
      }
      eachTal(run, true, (dd, s, who) => { if (dd.tile) { c.cur = src(who); dd.tile(c, s, info); } });
    }
  }
  function heldTile(c, uid) {
    const run = c.run, B = run.B, t = E.tile(run, uid);
    if (!t) return;
    if (!B.face.includes(uid) && t.enh !== 'cam' && debuffed(run, t.d, false)) return;
    let reps = 1 + (t.seal === 'rouge' ? 1 : 0);
    eachTal(run, true, (d, s) => { if (d.heldRetrig) reps += d.heldRetrig(c, s, t) || 0; });
    const hs = { k: 'held', uid };
    for (let k = 0; k < reps; k++) {
      if (t.enh === 'fer') c.xmult(1.5, hs);
      eachTal(run, true, (d, s, who) => { if (d.held) { c.cur = src(who); d.held(c, s, t); } });
    }
  }

  // ───────────────────────── Prolongation (v1.5) : la Plénitude devient possible, sans être banale.
  // Après un Gardien vaincu, s'il reste 20 cases vides ou moins, le joueur peut finir la grille en 4 mains de 5 tuiles.
  // Ces mains ne marquent pas et les talismans se reposent ; la récompense de l'épreuve est déjà acquise.
  E.EXT = { cells: 20, hands: 4, place: 5, gain: 10 };
  E.emptyCells = (run) => run.B.grid.val.filter((v) => !v).length;
  E.canExtend = function (run) {
    const B = run.B;
    if (!B || run.lesson || run.phase !== 'cash' || B.kind !== 'boss' || (run.cash && run.cash.ext)) return false;
    const n = E.emptyCells(run);
    return n > 0 && n <= E.EXT.cells;
  };
  // Les tuiles posées reviennent toutes (la case garde son chiffre) et la main se remplit d'abord de tuiles utiles
  function extRefill(run, ev) {
    const B = run.B, g = B.grid, r = E.R(run);
    for (let i = 0; i < 81; i++) if (g.own[i]) { if (E.tile(run, g.own[i])) B.disc.push(g.own[i]); g.own[i] = 0; }
    const miss = new Array(10).fill(0), rest = [], useful = [];
    for (let i = 0; i < 81; i++) if (!g.val[i]) miss[g.sol[i]]++;
    for (const u of r.shuffle(B.hand.concat(B.draw, B.disc))) { const t = E.tile(run, u); if (t.enh !== 'cam' && miss[t.d] > 0) { miss[t.d]--; useful.push(u); } else rest.push(u); }
    B.hand = []; B.disc = [];
    B.draw = rest.concat(useful);
    E.draw(run, ev);
  }
  E.extend = function (run) {
    if (!E.canExtend(run)) return { ok: false };
    const B = run.B, g = B.grid, ev = [];
    B.ext = { from: E.emptyCells(run), plays: B.plays, discards: B.discards, boss: B.boss, off: B.off };
    B.plays = E.EXT.hands;
    B.discards = Math.max(B.discards, N.BASE.discards);
    B.boss = null; B.off = null; B.face = []; B.pend = [];
    outBack(run); // l'épreuve est finie : les tuiles écartées reviennent
    g.hid = new Array(81).fill(0);
    // le jeu prête les chiffres qui manquent au sac (rendus à la fin) : un petit sac ou un sac d'un seul chiffre garde sa chance
    const miss = new Array(10).fill(0);
    for (let i = 0; i < 81; i++) if (!g.val[i]) miss[g.sol[i]]++;
    for (let d = 1; d <= 9; d++) for (let k = E.bagCount(run, d); k < miss[d]; k++) { const t = { uid: ++run.nid, d, lent: 1 }; run.tiles.push(t); B.draw.push(t.uid); }
    dirty(run);
    run.phase = 'blind';
    extRefill(run, ev);
    return { ok: true, ev };
  };
  // Une erreur coûte une défausse, puis une main. Elle ne compte ni dans les statistiques de l'épreuve, ni pour les talismans
  function extMistake(run, cell) {
    const B = run.B;
    let cost = 'discard';
    if (B.discards > 0) B.discards--; else { B.plays--; cost = 'hand'; }
    const done = E.emptyCells(run) > B.plays * E.EXT.place;
    if (done) { E.unplaceAll(run); extEnd(run, false); }
    return { ok: false, mistake: true, cost, cell, ev: [], done };
  }
  function extEnd(run, full) {
    const B = run.B, c = run.cash, lent = new Set(run.tiles.filter((t) => t.lent).map((t) => t.uid));
    run.tiles = run.tiles.filter((t) => !t.lent);
    dirty(run);
    for (const k of ['hand', 'draw', 'disc']) B[k] = B[k].filter((u) => !lent.has(u));
    B.grid.own = B.grid.own.map((u) => (lent.has(u) ? 0 : u));
    B.plays = B.ext.plays; B.discards = B.ext.discards; B.boss = B.ext.boss; B.off = B.ext.off;
    B.ext = null;
    if (full) { c.lines.push({ k: 'plen', label: 'Plénitude', v: E.EXT.gain }); c.total += E.EXT.gain; }
    c.ext = full ? 'plen' : 'non';
    run.phase = 'cash';
  }
  E.extStop = function (run) {
    if (!run.B || !run.B.ext || run.phase !== 'blind') return { ok: false };
    E.unplaceAll(run);
    extEnd(run, false);
    return { ok: true };
  };
  function playExt(run) {
    const B = run.B, g = B.grid, ev = [], placed = B.pend.slice();
    const min = E.emptyCells(run) - (B.plays - 1) * E.EXT.place;
    if (placed.length < min && B.hand.some((u) => !E.isDead(run, u))) return { ok: false, msg: 'Pose ' + min + ' tuiles, sinon il te manquera des mains pour finir la grille.' };
    for (const x of placed) {
      g.val[x.cell] = x.d; g.own[x.cell] = x.uid; g.notes[x.cell] = 0;
      for (const pi of S.PEERS[x.cell]) g.notes[pi] &= ~(1 << (x.d - 1));
    }
    B.pend = [];
    B.plays--;
    const units = new Set();
    for (const x of placed) for (const u of S.CELL_UNITS[x.cell]) if (S.UNITS[u].every((i) => g.val[i])) units.add(u);
    units.forEach((u) => ev.push({ t: 'unit', u }));
    const left = E.emptyCells(run), full = !left;
    if (full) {
      ev.push({ t: 'grille' });
      run.stats.plen++;
      run.figs.ple.played++;
      for (const f of N.FIGS) run.figs[f.k].lvl++;
      extEnd(run, true);
      prof('plen', null, run);
    } else if (left > B.plays * E.EXT.place) extEnd(run, false);
    else {
      if (E.hasTal(run, 'enlumineur')) E.reveal(run, 1, ev, run.tals.find((s) => s.id === 'enlumineur'));
      extRefill(run, ev);
    }
    return { ok: true, ev, ext: true, full, score: 0, fk: full ? 'ple' : 'esq', won: false, lost: false, done: run.phase === 'cash' };
  }

  E.play = function (run) {
    const B = run.B;
    if (run.phase !== 'blind' || !B || !B.pend.length) return { ok: false };
    if (B.ext) return playExt(run);
    const g = B.grid, r = E.R(run), boss = E.boss(run);
    const comp = E.completed(run);
    const fk = E.figOf(run, comp);
    if (boss === 'joug' && B.pend.length !== Math.min(5, E.maxPlace(run))) return { ok: false, msg: 'Le Joug exige exactement ' + Math.min(5, E.maxPlace(run)) + ' tuiles.' };
    if (boss === 'oeil' && fk !== 'esq' && B.figs[fk]) return { ok: false, msg: 'L’Œil : ' + N.FIG_BY[fk].n + ' a déjà été jouée.' };
    if (boss === 'bouche' && fk !== 'esq' && B.onlyFig && B.onlyFig !== fk) return { ok: false, msg: 'La Bouche : seule la figure ' + N.FIG_BY[B.onlyFig].n + ' est permise.' };
    if (boss === 'bouche' && fk !== 'esq' && !B.onlyFig) B.onlyFig = fk;
    const ev = [];
    const placed = B.pend.slice();
    for (const x of placed) {
      if (x.st && g.own[x.cell] && E.tile(run, g.own[x.cell])) B.disc.push(g.own[x.cell]);
      g.val[x.cell] = x.d; g.own[x.cell] = x.uid; g.notes[x.cell] = 0;
      for (const pi of S.PEERS[x.cell]) g.notes[pi] &= ~(1 << (x.d - 1));
    }
    B.pend = [];
    if (boss === 'bras' && run.figs[fk].lvl > 1) { run.figs[fk].lvl--; ev.push({ t: 'n', text: N.FIG_BY[fk].n + ' −1 niveau', s: { k: 'boss' } }); }
    const c = makeCtx(run, fk, comp, placed, ev);
    ev.push({ t: 'fig', fk, lvl: c.lvl, C: c.C, M: c.M, accD: N.FIG_BY[fk].acc ? c.accD : 0, align: alignOf(comp, fk) });
    for (const x of placed) { const t = E.tile(run, x.uid); if (t && t.seal === 'or') c.money(3, { k: 'cell', cell: x.cell }); }
    if (boss === 'dent') c.money(-placed.length, { k: 'boss' });
    eachTal(run, false, (d, s) => { if (d.before) { c.cur = src(s); d.before(c, s); } });

    const inUnit = new Set();
    comp.units.forEach((u) => S.UNITS[u].forEach((i) => inUnit.add(i)));
    for (const x of placed) if (!inUnit.has(x.cell)) scoreCell(c, x.cell, 'pose', -1);
    for (const u of comp.units) {
      ev.push({ t: 'unit', u });
      for (const i of S.UNITS[u]) scoreCell(c, i, 'unit', u);
      eachTal(run, true, (d, s, who) => { if (d.unit) { c.cur = src(who); d.unit(c, s, u); } });
    }
    if (comp.full) { ev.push({ t: 'grille' }); for (let i = 0; i < 81; i++) scoreCell(c, i, 'grille', -1); }
    ev.push({ t: 'phase', p: 'held' });
    for (const uid of B.hand) heldTile(c, uid);
    ev.push({ t: 'phase', p: 'tals' });
    run.tals.slice().forEach((s) => {
      c.cur = src(s);
      if (talOff(run, s)) { ev.push({ t: 'off', s: src(s) }); return; }
      if (s.ed === 'lun') c.chips(50); else if (s.ed === 'sol') c.mult(10);
      const tg = resolve(run, run.tals.indexOf(s));
      if (tg && tg.d.main) tg.d.main(c, tg.s);
      if (s.ed === 'ste') c.xmult(1.5);
    });
    let score = Math.floor(c.C * c.M);
    if (!isFinite(score) || isNaN(score)) score = Number.MAX_VALUE;
    if (boss === 'tyran' && fk === 'esq') { score = 0; ev.push({ t: 'n', text: 'Le Tyran annule la Pose simple', s: { k: 'boss' } }); }
    ev.push({ t: 'final', score, C: c.C, M: c.M });
    c.cur = null;
    eachTal(run, false, (d, s) => { if (d.after) { c.cur = src(s); d.after(c, s); } });
    c.cur = null;
    for (const b of c.bouture) E.addTile(run, { d: b.d }, ev);

    const broken = [];
    for (const uid of c.glass) if (r.next() < 0.25) broken.push(uid);
    if (broken.length) {
      for (const uid of broken) { const cell = g.own.indexOf(uid); if (cell >= 0) { ev.push({ t: 'shatter', cell }); g.own[cell] = 0; } }
      E.destroyTiles(run, broken, ev);
    }
    run.figs[fk].played++;
    B.figs[fk] = (B.figs[fk] || 0) + 1;
    B.lastFig = run.lastFig = fk;
    B.score += score;
    B.plays--;
    B.playIdx++;
    const st = run.stats;
    st.plays++; st.units += comp.units.length; st.score += score;
    if (score > st.best) { st.best = score; st.bestFig = fk; }
    if (N.FIG_BY[fk].acc) st.accords = (st.accords || 0) + 1;
    if (c.stacks) st.stacks = (st.stacks || 0) + c.stacks;
    st.maxAcc = Math.max(st.maxAcc || 0, c.accN);
    prof('play', { score, fk, units: comp.units.length, acc: c.accN, accD: c.accD, lvl: c.lvl }, run);
    if (comp.full) {
      st.plen++;
      c.money(5, { k: 'grid' });
      prof('plen', null, run);
      renewGrid(run, ev, 'plen');
    }
    const won = B.score >= B.target;
    if (!won) {
      if (boss === 'maree') maree(run, ev);
      if (boss === 'crochet') hookDiscard(run, ev);
      if (boss === 'mobile' && !comp.full) rotate(run, ev);
      if (boss === 'gouffre') { B.off = pickOff(run); ev.push({ t: 'offchange', uid: B.off }); }
    }
    if (won) { run.phase = 'cash'; prepareCash(run); }
    else if (B.plays <= 0) { run.phase = 'over'; endRun(run, false); }
    else {
      if (E.hasTal(run, 'enlumineur')) E.reveal(run, 1, ev, run.tals.find((s) => s.id === 'enlumineur'));
      E.draw(run, ev);
      E.unstick(run, ev);
      // sac entièrement posé sur la grille : la grille repart et toutes les tuiles reviennent
      if (!B.hand.length && !B.draw.length && !B.disc.length) { renewGrid(run, ev, 'empty'); E.draw(run, ev); }
      if (!B.hand.length && outBack(run)) E.draw(run, ev);
      if (!B.hand.length) { ev.push({ t: 'n', text: 'Plus aucune tuile à poser', s: { k: 'boss' } }); run.phase = 'over'; endRun(run, false); }
    }
    return { ok: true, ev, score, fk, won, lost: run.phase === 'over', accD: N.FIG_BY[fk].acc ? c.accD : 0 };
  };

  E.forfeit = function (run) {
    const B = run.B;
    if (!B || run.phase !== 'blind') return { ok: false };
    if (B.pend.length) { const res = E.play(run); if (res.ok) return res; E.unplaceAll(run); }
    B.plays--;
    B.playIdx++;
    const ev = [{ t: 'n', text: 'Temps écoulé !', s: { k: 'boss' } }];
    if (B.plays <= 0) { run.phase = 'over'; endRun(run, false); } else { E.draw(run, ev); E.unstick(run, ev); }
    return { ok: true, ev, lost: run.phase === 'over', timeout: true };
  };

  function maree(run, ev) {
    const B = run.B, g = B.grid, r = E.R(run);
    const mine = [];
    for (let i = 0; i < 81; i++) if (g.own[i]) mine.push(i);
    r.shuffle(mine).slice(0, 2).forEach((i) => { const uid = g.own[i]; g.own[i] = 0; g.val[i] = 0; B.disc.push(uid); ev.push({ t: 'erase', cell: i }); });
  }
  function hookDiscard(run, ev) {
    const B = run.B, r = E.R(run);
    const h = r.shuffle(B.hand.slice()).slice(0, 2);
    if (!h.length) return;
    B.hand = B.hand.filter((u) => !h.includes(u));
    B.face = B.face.filter((u) => !h.includes(u));
    B.disc.push(...h);
    ev.push({ t: 'hook', uids: h });
  }
  function rotate(run, ev) {
    const g = run.B.grid;
    const rot = (a) => { const b = new Array(81); for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) b[c * 9 + (8 - r)] = a[r * 9 + c]; return b; };
    for (const k of ['puz', 'sol', 'val', 'own', 'rev', 'hid', 'notes']) g[k] = rot(g[k]);
    g.rot = (g.rot + 1) % 4;
    ev.push({ t: 'rotate' });
  }

  // ───────────────────────── Défausse
  E.discard = function (run, uids) {
    const B = run.B;
    if (run.phase !== 'blind' || !B) return { ok: false };
    const p = E.params(run);
    if (!uids.length || uids.length > p.disc) return { ok: false, msg: 'Choisis de 1 à ' + p.disc + ' tuiles.' };
    if (!uids.every((u) => B.hand.includes(u))) return { ok: false };
    const free = uids.every((u) => E.isDead(run, u));
    if (!free && B.discards <= 0) return { ok: false, msg: 'Plus de défausse disponible.' };
    const ev = [];
    if (!free) { B.discards--; run.stats.discards = (run.stats.discards || 0) + 1; }
    B.hand = B.hand.filter((u) => !uids.includes(u));
    B.face = B.face.filter((u) => !uids.includes(u));
    B.disc.push(...uids);
    const tiles = B.ext ? [] : uids.map((u) => E.tile(run, u)); // prolongation : sceaux et talismans se reposent
    tiles.forEach((t) => { if (t.seal === 'violet') E.createRandomCons(run, 'arc', ev, { k: 'tile', uid: t.uid }); });
    if (!B.ext) eachTal(run, true, (d, s, who) => { if (d.discard) d.discard(run, s, tiles, ev, who); });
    E.draw(run, ev);
    E.unstick(run, ev);
    return { ok: true, ev, free };
  };
  E.mulligan = function (run, ev) {
    const B = run.B;
    B.disc.push(...B.hand);
    B.hand = [];
    B.face = [];
    E.draw(run, ev);
    ev && ev.push({ t: 'n', text: 'Nouvelle main' });
  };

  // ───────────────────────── Fin d'épreuve
  function prepareCash(run) {
    const B = run.B, p = E.params(run), lines = [], ev = [];
    const bl = run.blinds[run.bi];
    lines.push({ k: 'blind', label: E.blindName(run, run.bi), v: E.blindReward(run, run.bi) });
    if (B.plays > 0) lines.push({ k: 'plays', label: 'Mains restantes', n: B.plays, v: B.plays });
    const interest = Math.min(Math.floor(Math.max(0, run.money) / 5), p.icap);
    if (interest > 0) lines.push({ k: 'int', label: 'Intérêts', v: interest });
    eachTal(run, true, (d, s, who) => {
      if (!d.cash) return;
      const v = d.cash(run, s) || 0;
      if (v) lines.push({ k: 'tal', uid: who.uid, label: N.TAL_BY[who.id].n, v });
    });
    const golds = B.hand.filter((u) => E.tile(run, u).enh === 'or').length;
    if (golds) lines.push({ k: 'gold', label: 'Tuiles d’or en main', n: golds, v: 3 * golds });
    if (bl.kind === 'boss' && run.pend.invest) { lines.push({ k: 'pres', label: 'Investissement', v: 20 * run.pend.invest }); run.pend.invest = 0; }
    if (run.lastFig) B.hand.forEach((u) => { const t = E.tile(run, u); if (t.seal === 'bleu') E.createCons(run, 'ast', N.FIG_BY[run.lastFig].astre, ev, { k: 'tile', uid: u }); });
    run.cash = { lines, total: lines.reduce((a, l) => a + l.v, 0), score: B.score, target: B.target, kind: bl.kind, ev };
  }
  E.cashOut = function (run) {
    if (run.phase !== 'cash') return { ok: false };
    const ev = [];
    run.money += run.cash.total;
    const bl = run.blinds[run.bi];
    bl.st = 'done';
    eachTal(run, false, (d, s) => { if (d.end) d.end(run, s, ev); });
    const wasBoss = bl.kind === 'boss';
    const B0 = run.B;
    prof('blindWon', { kind: bl.kind, boss: bl.boss, plays: B0.playIdx, playsLeft: B0.plays, mistakes: B0.mistakes, score: B0.score, target: B0.target }, run);
    run.keep = !wasBoss && E.hasTal(run, 'palimpseste') && B0.grid.val.some((v) => !v) ? { ante: run.ante, g: B0.grid } : null;
    run.B = null;
    run.cash = null;
    run.stats.blinds++;
    if (wasBoss) {
      eachTal(run, false, (d, s) => { if (d.boss) { d.boss(run, s, ev); E.tnote(ev, s, '×' + N.fmtM(s.v)); } });
      if (run.relics.includes('planetaire')) E.levelUp(run, E.mostPlayed(run), 1, ev);
      prof('ante', run.ante, run);
      run.ante++;
      if (run.ante > E.goalAnte(run) && !run.won) {
        run.won = true;
        run.phase = 'won';
        endRun(run, true);
        return { ok: true, ev, won: true };
      }
      setupAnte(run);
    } else {
      run.bi++;
      run.blinds[run.bi].st = 'next';
    }
    E.enterShop(run, ev);
    prof('state', null, run);
    return { ok: true, ev };
  };
  E.continueEndless = function (run) {
    if (run.phase !== 'won') return { ok: false };
    run.endless = true;
    setupAnte(run);
    E.enterShop(run, []);
    return { ok: true };
  };
  function endRun(run, won) { if (!run.lesson && N.Profile && N.Profile.runEnd) N.Profile.runEnd(run, won); }

  // ───────────────────────── Passer une épreuve, présages
  E.skipBlind = function (run) {
    if (run.phase !== 'select') return { ok: false };
    const bl = run.blinds[run.bi];
    if (bl.kind === 'boss') return { ok: false };
    bl.st = 'skip';
    run.stats.skips++;
    const ev = [];
    run.bi++;
    run.blinds[run.bi].st = 'next';
    let times = 1;
    if (run.pend.gemeaux && bl.pres.id !== 'gemeaux') { times = 2; run.pend.gemeaux = 0; }
    for (let k = 0; k < times; k++) applyPresage(run, bl.pres, ev);
    eachTal(run, false, (d, s) => { if (d.skip) d.skip(run, s, ev); });
    if (run.pend.packs && run.pend.packs.length) E.openPack(run, run.pend.packs.shift(), 'select', ev);
    return { ok: true, ev };
  };
  function applyPresage(run, pr, ev) {
    const def = N.PRESAGE_BY[pr.id], pd = run.pend;
    see('pre', pr.id);
    ev.push({ t: 'presage', id: pr.id });
    switch (pr.id) {
      case 'invest': pd.invest = (pd.invest || 0) + 1; break;
      case 'corne': E.gain(run, Math.min(20, Math.max(0, run.money)), ev); break;
      case 'rare': pd.rare = (pd.rare || 0) + 1; break;
      case 'insolite': pd.insolite = (pd.insolite || 0) + 1; break;
      case 'irise': pd.irise = (pd.irise || 0) + 1; break;
      case 'coupon': pd.coupon = 1; break;
      case 'de': pd.de = 1; break;
      case 'gemeaux': pd.gemeaux = 1; break;
      case 'filante': E.gain(run, 5 * run.stats.skips, ev); break;
      case 'orbital': E.levelUp(run, pr.fk, 3, ev); break;
      case 'p_relique': pd.relic = 1; break;
      case 'p_temps': pd.time = (pd.time || 0) + 1; break;
      default: if (def.pack) { pd.packs = pd.packs || []; pd.packs.push(def.pack); }
    }
  }

  // ───────────────────────── Boutique
  function rollEd(run) { const x = E.R(run).next(); return x < 0.003 ? 'nea' : x < 0.006 ? 'ste' : x < 0.02 ? 'sol' : x < 0.04 ? 'lun' : null; }
  E.talBase = (id, ed) => N.TAL_BY[id].cost + (ed ? ED_EXTRA[ed] : 0);
  function rarity(run) { return E.R(run).weighted([1, 2, 3], (k) => [0, 70, 25, 5][k]); }
  function genTalItem(run, sh, rar) {
    const r = E.R(run);
    rar = rar || rarity(run);
    const taken = new Set(run.tals.map((s) => s.id));
    if (sh) sh.items.forEach((i) => { if (i.type === 'tal' && !i.sold) taken.add(i.id); });
    let pool = N.TALS.filter((t) => t.r === rar && !taken.has(t.id));
    if (!pool.length) pool = N.TALS.filter((t) => t.r === rar);
    const def = r.pick(pool);
    const ed = rollEd(run);
    see('tal', def.id);
    return { type: 'tal', id: def.id, ed, cost: E.price(run, E.talBase(def.id, ed)) };
  }
  function genConsItem(run, sh, kind) {
    const r = E.R(run);
    const list = consList(run, kind);
    const taken = new Set(sh ? sh.items.filter((i) => i.type === kind).map((i) => i.id) : []);
    let pool = list.filter((x) => !taken.has(x.id));
    if (!pool.length) pool = list;
    const def = r.pick(pool);
    see(kind, def.id);
    return { type: kind, id: def.id, cost: E.price(run, N.CONS_COST[kind]) };
  }
  function genItem(run, sh) {
    const p = E.params(run);
    const ch = E.chal(run);
    const w = { tal: ch && ch.noTal ? 0 : 20, arc: 4 * (1 + p.arcW), ast: 4 * (1 + p.astW) };
    const type = E.R(run).weighted(['tal', 'arc', 'ast'], (k) => w[k]);
    return type === 'tal' ? genTalItem(run, sh) : genConsItem(run, sh, type);
  }
  function consList(run, kind) {
    const ch = E.chal(run), ban = (ch && ch.ban) || [];
    const list = kind === 'arc' ? N.ARC : kind === 'ast' ? N.AST : N.ECL.filter((e) => !e.rare);
    return list.filter((x) => !ban.includes(x.id));
  }
  E.consList = consList;
  function genPack(run) {
    const ch = E.chal(run);
    const def = E.R(run).weighted(N.PACKS, (d) => (ch && ch.noTal && d.kind === 'tal' ? 0 : d.w));
    return { id: def.id, cost: E.price(run, def.cost) };
  }

  E.enterShop = function (run, ev) {
    ev = ev || [];
    const p = E.params(run), pd = run.pend;
    const sh = (run.shop = { items: [], relics: [], packs: [], rr: 0, rcost: Math.max(0, p.reroll) });
    if (run.relicOffer) { sh.relics.push({ id: run.relicOffer, cost: E.price(run, 10) }); see('rel', run.relicOffer); }
    if (pd.relic) {
      const x = rollRelic(run, sh.relics.map((y) => y.id));
      if (x) { sh.relics.push({ id: x, cost: E.price(run, 10), extra: true }); see('rel', x); }
      pd.relic = 0;
    }
    for (let i = 0; i < p.shop; i++) sh.items.push(genItem(run, sh));
    sh.packs = [genPack(run), genPack(run)];
    if (pd.de) { sh.rcost = 0; pd.de = 0; }
    if (pd.coupon) { sh.items.forEach((it) => (it.cost = 0)); sh.packs.forEach((pk) => (pk.cost = 0)); pd.coupon = 0; }
    while (pd.irise > 0) {
      const it = sh.items.find((i) => i.type === 'tal' && i.ed !== 'ste');
      if (it) { it.ed = 'ste'; it.cost = 0; } else sh.items.unshift(Object.assign(genTalItem(run, sh), { ed: 'ste', cost: 0 }));
      pd.irise--;
    }
    while (pd.rare > 0) { sh.items.unshift(Object.assign(genTalItem(run, sh, 3), { cost: 0, gift: true })); pd.rare--; }
    while (pd.insolite > 0) { sh.items.unshift(Object.assign(genTalItem(run, sh, 2), { cost: 0, gift: true })); pd.insolite--; }
    eachTal(run, false, (d, s) => { if (d.shop) d.shop(run, s, ev); });
    run.phase = 'shop';
    return { ok: true, ev };
  };
  E.reroll = function (run) {
    const sh = run.shop;
    if (run.phase !== 'shop' || !sh) return { ok: false };
    if (run.money < sh.rcost) return { ok: false, msg: 'Pas assez d’argent.' };
    run.money -= sh.rcost;
    sh.rr++;
    sh.rcost++;
    run.stats.rerolls++;
    const p = E.params(run);
    sh.items = sh.items.filter((i) => i.gift && !i.sold);
    while (sh.items.length < p.shop + sh.items.filter((i) => i.gift).length) sh.items.push(genItem(run, sh));
    const ev = [];
    eachTal(run, false, (d, s) => { if (d.reroll) d.reroll(run, s, ev); });
    return { ok: true, ev };
  };
  function useSoon(run, kind, id) {
    const def = N.CONS_BY[kind][id];
    return !def.sel && !def.hand && !def.blind && (!def.can || def.can(run));
  }
  E.canBuyUse = (run, it) => it && it.type !== 'tal' && useSoon(run, it.type, it.id);
  E.buy = function (run, where, i, useNow) {
    const sh = run.shop;
    if (run.phase !== 'shop' || !sh) return { ok: false };
    const it = sh[where] && sh[where][i];
    if (!it || it.sold) return { ok: false };
    if (run.money < it.cost) return { ok: false, msg: 'Pas assez d’argent.' };
    const ev = [];
    if (where === 'items') {
      if (it.type === 'tal') {
        if (E.talRoom(run) <= 0 && it.ed !== 'nea') return { ok: false, msg: 'Plus de place pour un talisman.' };
        run.money -= it.cost;
        const s = makeTal(run, it.id, it.ed ? { ed: it.ed } : null);
        run.tals.push(s);
        ev.push({ t: 'new', what: 'tal', uid: s.uid });
      } else if (useNow) {
        if (!useSoon(run, it.type, it.id)) return { ok: false, msg: 'Impossible à utiliser maintenant.' };
        run.money -= it.cost;
        applyCons(run, it.type, N.CONS_BY[it.type][it.id], [], null, ev);
      } else {
        if (E.consRoom(run) <= 0) return { ok: false, msg: 'Plus de place pour un consommable.' };
        run.money -= it.cost;
        const c = { uid: ++run.nid, kind: it.type, id: it.id };
        run.cons.push(c);
        ev.push({ t: 'new', what: 'cons', uid: c.uid });
      }
      run.stats.bought++;
    } else if (where === 'relics') {
      run.money -= it.cost;
      run.relics.push(it.id);
      if (!it.extra) run.relicOffer = null;
      ev.push({ t: 'relic', id: it.id });
      prof('relic', null, run);
    } else if (where === 'packs') {
      run.money -= it.cost;
      it.sold = true;
      inflate(run);
      E.openPack(run, it.id, 'shop', ev);
      return { ok: true, ev, pack: true };
    } else return { ok: false };
    it.sold = true;
    inflate(run);
    eachTal(run, false, (d, s) => { if (d.buy) d.buy(run, s, it, ev); });
    prof('state', null, run);
    return { ok: true, ev };
  };
  // Défi Inflation : chaque achat augmente tous les prix de $1
  function inflate(run) {
    const ch = E.chal(run);
    if (!ch || !ch.infl) return;
    run.infl = (run.infl || 0) + 1;
    const sh = run.shop;
    if (sh) for (const k of ['items', 'relics', 'packs']) sh[k].forEach((x) => { if (!x.sold && x.cost > 0) x.cost++; });
  }
  E.leaveShop = function (run) {
    if (run.phase !== 'shop') return { ok: false };
    run.shop = null;
    run.phase = 'select';
    return { ok: true };
  };

  // ───────────────────────── Vente, déplacement
  E.sellValue = (s) => Math.max(1, Math.floor(E.talBase(s.id, s.ed) / 2)) + (s.bonus || 0);
  E.consSellValue = (c) => Math.max(1, Math.floor(N.CONS_COST[c.kind] / 2));
  E.sellTal = function (run, idx) {
    const s = run.tals[idx];
    if (!s) return { ok: false };
    if (s.eternal) return { ok: false, msg: 'Ce talisman est éternel.' };
    if (!['blind', 'shop', 'select', 'pack'].includes(run.phase)) return { ok: false };
    const v = E.sellValue(s);
    run.money += v;
    run.tals.splice(idx, 1);
    if (run.B && run.B.off === s.uid) run.B.off = null;
    const ev = [{ t: '$', v, money: run.money }];
    eachTal(run, false, (d, x) => { if (d.sold) d.sold(run, x, s, ev); });
    return { ok: true, ev, v };
  };
  E.sellCons = function (run, idx) {
    const c = run.cons[idx];
    if (!c) return { ok: false };
    const v = E.consSellValue(c);
    run.money += v;
    run.cons.splice(idx, 1);
    return { ok: true, v };
  };
  E.removeTal = function (run, uid, ev) {
    const i = run.tals.findIndex((s) => s.uid === uid);
    if (i < 0) return false;
    run.tals.splice(i, 1);
    ev && ev.push({ t: 'taldestroy', uid });
    return true;
  };
  E.moveTal = function (run, idx, dir) {
    const j = idx + dir;
    if (j < 0 || j >= run.tals.length) return false;
    const t = run.tals[idx];
    run.tals[idx] = run.tals[j];
    run.tals[j] = t;
    return true;
  };

  // ───────────────────────── Consommables
  E.consDef = (c) => N.CONS_BY[c.kind][c.id];
  function checkUse(run, def, sel, hand) {
    sel = sel || [];
    if (run.B && run.B.ext && run.phase === 'blind') return 'Les consommables se reposent pendant que tu finis la grille.';
    if (def.blind && !(run.phase === 'blind' && run.B)) return 'Utilisable seulement pendant une épreuve.';
    if (def.sel) {
      if (!hand) return 'Aucune tuile à cibler ici.';
      if (sel.length < def.sel[0] || sel.length > def.sel[1]) {
        const [a, b] = def.sel;
        return a === b ? `Sélectionne ${a} tuile${a > 1 ? 's' : ''}.` : `Sélectionne de ${a} à ${b} tuiles.`;
      }
      if (!sel.every((u) => hand.includes(u))) return 'Sélection invalide.';
    }
    if (def.hand && !hand) return 'Il faut une main de tuiles.';
    if (def.can && !def.can(run)) return 'Impossible pour le moment.';
    return null;
  }
  E.checkUse = checkUse;
  function applyCons(run, kind, def, sel, hand, ev) {
    def.use(run, (sel || []).map((u) => E.tile(run, u)).filter(Boolean), ev, hand);
    if (kind === 'ast') run.stats.astres++;
    if (kind === 'arc') run.stats.arcanes++;
    see(kind, def.id);
    prof('use', kind, run);
    eachTal(run, false, (d, s) => { if (d.consUsed) { const before = s.v; d.consUsed(run, s, kind, def.id, ev); if (s.v !== before) E.tnote(ev, s, '×' + N.fmtM(s.v)); } });
    if (run.B) E.sortHand(run);
  }
  E.handPool = (run) => (run.phase === 'blind' && run.B ? run.B.hand : run.phase === 'pack' && run.pack && run.pack.hand ? run.pack.hand : null);
  E.useCons = function (run, idx, sel) {
    const c = run.cons[idx];
    if (!c) return { ok: false };
    const def = E.consDef(c);
    const hand = E.handPool(run);
    run.cons.splice(idx, 1);
    const err = checkUse(run, def, sel, hand);
    if (err) { run.cons.splice(idx, 0, c); return { ok: false, msg: err }; }
    const ev = [];
    applyCons(run, c.kind, def, sel, hand, ev);
    return { ok: true, ev, id: c.id, kind: c.kind };
  };

  E.createCons = function (run, kind, id, ev, s) {
    if (E.consRoom(run) <= 0) { ev && ev.push({ t: 'n', text: 'Plus de place', s: srcOf(s) }); return false; }
    const c = { uid: ++run.nid, kind, id };
    run.cons.push(c);
    see(kind, id);
    ev && ev.push({ t: 'new', what: 'cons', uid: c.uid, s: srcOf(s) });
    return true;
  };
  E.createRandomCons = function (run, kind, ev, s) {
    return E.createCons(run, kind, E.R(run).pick(consList(run, kind)).id, ev, s);
  };
  E.createRandomTal = function (run, ev, rar) {
    if (E.talRoom(run) <= 0) return false;
    if (E.chal(run) && E.chal(run).noTal) { ev && ev.push({ t: 'n', text: 'Aucun talisman dans ce défi' }); return false; }
    const r = E.R(run);
    rar = rar || rarity(run);
    const taken = new Set(run.tals.map((s) => s.id));
    let pool = N.TALS.filter((t) => t.r === rar && !taken.has(t.id));
    if (!pool.length) pool = N.TALS.filter((t) => t.r === rar);
    const s = makeTal(run, r.pick(pool).id);
    run.tals.push(s);
    ev && ev.push({ t: 'new', what: 'tal', uid: s.uid });
    return true;
  };
  E.gain = function (run, n, ev) { if (!n) return; run.money = Math.max(0, run.money + n); ev && ev.push({ t: '$', v: n, money: run.money }); };
  E.levelUp = function (run, fk, n, ev) {
    run.figs[fk].lvl = Math.max(1, run.figs[fk].lvl + n);
    ev && ev.push({ t: 'level', fk, lvl: run.figs[fk].lvl, n });
  };
  E.reveal = function (run, n, ev, s) {
    const B = run.B;
    if (!B) return 0;
    const g = B.grid, r = E.R(run);
    const pend = new Set(B.pend.map((x) => x.cell));
    const empties = [];
    for (let i = 0; i < 81; i++) if (!g.val[i] && !pend.has(i)) empties.push(i);
    r.shuffle(empties);
    const safe = (i) => S.CELL_UNITS[i].every((u) => S.UNITS[u].filter((j) => !g.val[j] && !pend.has(j)).length >= 2);
    let done = 0;
    for (const i of empties) {
      if (done >= n) break;
      if (!safe(i)) continue;
      g.val[i] = g.sol[i];
      g.rev[i] = 1;
      g.notes[i] = 0;
      for (const p of S.PEERS[i]) g.notes[p] &= ~(1 << (g.sol[i] - 1));
      done++;
      ev && ev.push({ t: 'reveal', cell: i, s: srcOf(s) });
    }
    return done;
  };
  E.wheel = function (run, ev) {
    const r = E.R(run);
    if (r.next() < (1 / 3) * E.params(run).prob) {
      const cands = run.tals.filter((s) => !s.ed);
      if (!cands.length) return;
      const s = r.pick(cands);
      s.ed = r.weighted(['lun', 'sol', 'ste'], (e) => ({ lun: 5, sol: 3.5, ste: 1.5 }[e]));
      ev.push({ t: 'n', text: N.EDS[s.ed].n + ' !', s: src(s) });
    } else ev.push({ t: 'n', text: 'Raté…' });
  };
  E.supernova = function (run, ev) {
    const cands = run.tals.filter((s) => !s.ed);
    if (!cands.length) return;
    const s = E.R(run).pick(cands);
    s.ed = 'nea';
    run.handMod = (run.handMod || 0) - 1;
    ev.push({ t: 'n', text: 'Néant !', s: src(s) });
  };
  E.zenith = function (run, hand, ev) {
    const d = E.R(run).range(1, 9);
    (hand || []).forEach((u) => { const t = E.tile(run, u); if (t) { t.d = d; if (t.enh === 'cam') t.enh = null; ev.push({ t: 'tile', uid: u }); } });
    run.handMod = (run.handMod || 0) - 1;
  };
  E.destroyTiles = function (run, uids, ev) {
    if (!uids || !uids.length) return;
    const set = new Set(uids);
    run.tiles = run.tiles.filter((t) => !set.has(t.uid));
    dirty(run);
    const B = run.B;
    if (B) {
      const f = (a) => a.filter((u) => !set.has(u));
      B.hand = f(B.hand); B.draw = f(B.draw); B.disc = f(B.disc); B.face = f(B.face); if (B.out) B.out = f(B.out);
      B.pend = B.pend.filter((x) => !set.has(x.uid));
      for (let i = 0; i < 81; i++) if (set.has(B.grid.own[i])) B.grid.own[i] = 0;
    }
    if (run.pack && run.pack.hand) run.pack.hand = run.pack.hand.filter((u) => !set.has(u));
    run.stats.destroyed += uids.length;
    eachTal(run, false, (d, s) => { if (d.destroyed) { d.destroyed(run, s, uids.length, ev); E.tnote(ev, s, '+' + 2 * uids.length + ' Mult'); } });
    ev && ev.push({ t: 'destroy', uids });
  };
  E.addTile = function (run, t, ev) {
    if (!t.uid) t.uid = ++run.nid;
    run.tiles.push(t);
    dirty(run);
    if (run.B) run.B.draw.splice(E.R(run).int(run.B.draw.length + 1), 0, t.uid);
    ev && ev.push({ t: 'addtile', uid: t.uid });
    eachTal(run, false, (d, s) => { if (d.added) { d.added(run, s, 1, ev); E.tnote(ev, s, '×' + N.fmtM(s.v)); } });
    return t;
  };
  E.randomTile = function (run, o) {
    const r = E.R(run);
    const t = { d: r.range(1, 9) };
    if ((o && o.enh) || r.next() < 0.45) t.enh = r.weighted(['grav', 'ard', 'cri', 'fer', 'or', 'for', 'cam', 'mir', 'amb', 'bou'], (e) => ({ grav: 3, ard: 3, cri: 2, fer: 2, or: 2, for: 2, cam: 1, mir: 1.5, amb: 1.5, bou: 1 }[e]));
    if (r.next() < 0.07) t.ed = r.pick(['lun', 'sol', 'ste']);
    if (r.next() < 0.08) t.seal = r.pick(['rouge', 'or', 'bleu', 'violet']);
    return t;
  };
  E.cloneTile = (run, t) => ({ d: t.d, enh: t.enh, seal: t.seal, ed: t.ed });

  // ───────────────────────── Paquets
  E.openPack = function (run, packId, ret, ev) {
    const def = N.PACK_BY[packId], r = E.R(run);
    const P = (run.pack = { id: packId, kind: def.kind, picks: def.pick, ret, opts: [], hand: null });
    const uniq = (gen) => {
      const seen = new Set();
      for (let k = 0, tries = 0; k < def.size && tries < 60; tries++) {
        const o = gen(k);
        const key = o.id || JSON.stringify(o.tile);
        if (o.id && seen.has(key)) continue;
        seen.add(key);
        P.opts.push(o);
        k++;
      }
    };
    switch (def.kind) {
      case 'tal': {
        const owned = new Set(run.tals.map((s) => s.id));
        uniq(() => {
          const rar = rarity(run);
          let pool = N.TALS.filter((t) => t.r === rar && !owned.has(t.id));
          if (!pool.length) pool = N.TALS.filter((t) => t.r === rar);
          const id = r.pick(pool).id;
          see('tal', id);
          return { type: 'tal', id, ed: rollEd(run) };
        });
        break;
      }
      case 'arc': uniq(() => { const id = r.pick(consList(run, 'arc')).id; see('arc', id); return { type: 'arc', id }; }); break;
      case 'ast': {
        const tele = run.relics.includes('telescope');
        uniq((k) => { const id = k === 0 && tele ? N.FIG_BY[E.mostPlayed(run)].astre : r.pick(N.AST).id; see('ast', id); return { type: 'ast', id }; });
        break;
      }
      case 'ecl': uniq(() => { const id = r.next() < 0.04 && !(E.chal(run) && E.chal(run).noTal) ? 'meteore' : r.pick(consList(run, 'ecl')).id; see('ecl', id); return { type: 'ecl', id }; }); break;
      case 'tui': uniq(() => ({ type: 'tui', tile: E.randomTile(run) })); break;
    }
    if (def.kind === 'arc' || def.kind === 'ecl') {
      const pool = r.shuffle(run.tiles.map((t) => t.uid));
      P.hand = pool.slice(0, E.handSize(run));
      const key = (u) => { const t = E.tile(run, u); return (t.enh === 'cam' ? 10 : t.d) + u / 1e6; };
      P.hand.sort((a, b) => key(a) - key(b));
    }
    run.phase = 'pack';
    ev && ev.push({ t: 'pack', id: packId });
    eachTal(run, false, (d, s) => { if (d.packOpen) d.packOpen(run, s, P, ev); });
    return P;
  };
  function closePack(run) {
    const P = run.pack;
    run.pack = null;
    run.phase = P.ret;
    if (P.ret === 'select' && run.pend.packs && run.pend.packs.length) E.openPack(run, run.pend.packs.shift(), 'select', []);
  }
  E.packPick = function (run, i, sel, keep) {
    const P = run.pack;
    if (run.phase !== 'pack' || !P) return { ok: false };
    const o = P.opts[i];
    if (!o || o.taken) return { ok: false };
    const ev = [];
    if (o.type === 'tal') {
      if (E.talRoom(run) <= 0 && o.ed !== 'nea') return { ok: false, msg: 'Plus de place pour un talisman.' };
      const s = makeTal(run, o.id, o.ed ? { ed: o.ed } : null);
      run.tals.push(s);
      ev.push({ t: 'new', what: 'tal', uid: s.uid });
    } else if (o.type === 'tui') {
      E.addTile(run, Object.assign({}, o.tile), ev);
    } else {
      const def = N.CONS_BY[o.type][o.id];
      if (keep) {
        if (E.consRoom(run) <= 0) return { ok: false, msg: 'Plus de place pour un consommable.' };
        const c = { uid: ++run.nid, kind: o.type, id: o.id };
        run.cons.push(c);
        ev.push({ t: 'new', what: 'cons', uid: c.uid });
      } else {
        const err = checkUse(run, def, sel, P.hand);
        if (err) return { ok: false, msg: err };
        applyCons(run, o.type, def, sel, P.hand, ev);
      }
    }
    o.taken = true;
    P.picks--;
    if (P.picks <= 0 || P.opts.every((x) => x.taken)) closePack(run);
    return { ok: true, ev, closed: run.phase !== 'pack' || run.pack !== P };
  };
  E.packSkip = function (run) {
    if (run.phase !== 'pack') return { ok: false };
    closePack(run);
    return { ok: true };
  };
})();

/* NOVEM — jeu d'icônes vectorielles (24×24, trait doré) */
(function () {
  const C = (x, y, r, f) => `<circle cx="${x}" cy="${y}" r="${r}"${f ? ' fill="currentColor"' : ''}/>`;
  const P = (d, f) => `<path d="${d}"${f ? ' fill="currentColor"' : ''}/>`;
  const L = (a, b, c, d) => `<path d="M${a} ${b}L${c} ${d}"/>`;
  const R = (x, y, w, h, r, f) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r || 0}"${f ? ' fill="currentColor"' : ''}/>`;
  const star = (cx, cy, r1, r2, n, rot) => {
    let d = '';
    for (let i = 0; i < n * 2; i++) {
      const a = (Math.PI * i) / n + (rot || -Math.PI / 2), r = i % 2 ? r2 : r1;
      d += (i ? 'L' : 'M') + (cx + r * Math.cos(a)).toFixed(2) + ' ' + (cy + r * Math.sin(a)).toFixed(2);
    }
    return d + 'Z';
  };
  const T = (s, size, y) => `<text x="12" y="${y || 17}" text-anchor="middle" font-family="Cardo, Georgia, serif" font-weight="700" font-size="${size || 15}" fill="currentColor" stroke="none">${s}</text>`;
  const rays = (cx, cy, r1, r2, n) => { let s = ''; for (let i = 0; i < n; i++) { const a = (2 * Math.PI * i) / n; s += L((cx + r1 * Math.cos(a)).toFixed(2), (cy + r1 * Math.sin(a)).toFixed(2), (cx + r2 * Math.cos(a)).toFixed(2), (cy + r2 * Math.sin(a)).toFixed(2)); } return s; };
  const mini = (x, y, s) => R(x, y, s, s, 0.8);
  const TX = (s, x, y, size) => `<text x="${x}" y="${y}" text-anchor="middle" font-family="Cardo, Georgia, serif" font-weight="700" font-size="${size || 12}" fill="currentColor" stroke="none">${s}</text>`;
  // pentagramme {5/2} et ennéagramme (triangle 3-6-9 et hexade 1-4-2-8-5-7)
  const pgram = (cx, cy, r) => { const p = [0, 2, 4, 1, 3].map((k) => { const a = -Math.PI / 2 + (k * 2 * Math.PI) / 5; return (cx + r * Math.cos(a)).toFixed(2) + ' ' + (cy + r * Math.sin(a)).toFixed(2); }); return 'M' + p.join('L') + 'Z'; };
  const ennea = (cx, cy, r) => {
    const pt = (k) => { const a = -Math.PI / 2 + (k % 9) * (2 * Math.PI / 9); return (cx + r * Math.cos(a)).toFixed(2) + ' ' + (cy + r * Math.sin(a)).toFixed(2); };
    return 'M' + [3, 6, 9].map(pt).join('L') + 'Z' + 'M' + [1, 4, 2, 8, 5, 7].map(pt).join('L') + 'Z';
  };

  const I = {
    // interface
    menu: L(4, 7, 20, 7) + L(4, 12, 20, 12) + L(4, 17, 20, 17),
    close: L(6, 6, 18, 18) + L(18, 6, 6, 18),
    pencil: P('M4 20l1-4L16 5l3 3L8 19z') + L(14, 7, 17, 10),
    info: C(12, 12, 9) + L(12, 11, 12, 16.5) + C(12, 7.5, 0.6, 1),
    play: P('M8 5l11 7-11 7z'),
    check: P('M5 12.5l4.5 4.5L19 7.5'),
    lock: R(5, 11, 14, 9, 2) + P('M8 11V8a4 4 0 0 1 8 0v3'),
    gear: C(12, 12, 3) + P('M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1') + C(12, 12, 6.5),
    back: P('M15 5l-7 7 7 7'),
    left: P('M15 5l-7 7 7 7'),
    right: P('M9 5l7 7-7 7'),
    refresh: P('M19 8a8 8 0 1 0 1 6') + P('M20 3v5h-5'),
    skip: P('M6 6l7 6-7 6zM14 6l7 6-7 6z'),
    trash: P('M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13'),
    deck: R(6, 4, 12, 16, 2) + R(3, 7, 3, 10, 1),
    sound: P('M4 9h4l5-4v14l-5-4H4z') + P('M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11'),
    discard: P('M7 7l10 10M17 7L7 17') + R(3, 3, 18, 18, 4),
    up: P('M6 14l6-6 6 6'),
    // formes et motifs
    spark4: P('M12 2.5c.9 5.4 2.6 7.1 8 8-5.4.9-7.1 2.6-8 8-.9-5.4-2.6-7.1-8-8 5.4-.9 7.1-2.6 8-8z'),
    star5: P(star(12, 12.5, 9.5, 4, 5)),
    row: mini(2.5, 9, 5.5) + mini(9.25, 9, 5.5) + mini(16, 9, 5.5),
    box: R(4, 4, 16, 16, 1.5) + L(9.3, 4, 9.3, 20) + L(14.7, 4, 14.7, 20) + L(4, 9.3, 20, 9.3) + L(4, 14.7, 20, 14.7),
    cross: P('M9 3h6v6h6v6h-6v6H9v-6H3V9h6z'),
    compass: C(12, 12, 9) + P('M12 6l2.5 6L12 18l-2.5-6z') + C(12, 12, 1, 1),
    compass2: P('M12 3v3M8 20l4-14 4 14M9.2 15h5.6') + C(12, 4.5, 1.5),
    hammer: P('M14 4l6 6-3 3-6-6zM12 9L4 17l3 3 8-8'),
    feather: P('M20 4C11 5 6 10 5 19l2-2c2-1 5-1 8-4l-3-.5 4-1.5c2-2 3-4 4-7z') + L(5, 19, 12, 12),
    twins: C(8, 12, 5) + C(16, 12, 5),
    babel: R(5, 16, 14, 5, 1) + R(7, 10.5, 10, 5.5, 1) + R(9, 5.5, 6, 5, 1) + L(12, 2.5, 12, 5.5) + L(9, 18.5, 9, 18.6) + L(15, 18.5, 15, 18.6),
    trio: C(12, 7, 4) + C(7, 16, 4) + C(17, 16, 4),
    stairs: P('M3 20h5v-5h5v-5h5V5h3'),
    odd: T('1·3', 10.5, 15.5),
    even: T('2·4', 10.5, 15.5),
    fist: P('M7 10V7a2 2 0 0 1 4 0v3M11 9V6a2 2 0 0 1 4 0v4M15 9a2 2 0 0 1 4 0v4c0 4-3 7-7 7s-6-2-6-6v-2a2 2 0 0 1 4 0'),
    coin: C(12, 12, 8.5) + C(12, 12, 5.5) + L(12, 9, 12, 15),
    coin2: C(12, 12, 8.5) + P('M12 3.5v17') + P('M12 3.5a8.5 8.5 0 0 1 0 17', 1),
    coins: C(9, 14, 6) + C(15, 10, 6),
    piggy: P('M4 12c0-4 4-6 8-6s7 2 8 5h1.5v3H20c-.5 2-2 3-3 3.5V20h-3v-2h-4v2H7v-3c-2-1-3-3-3-5z') + C(16, 11, .7, 1) + L(10, 9, 13, 9),
    bird: P('M3 13c4 0 6-1 8-4 1-2 3-4 6-4l3 2-3 1c-1 6-6 10-14 10 2-1 3-2 3-3-2 0-3-1-3-2z') + C(16.5, 7, .6, 1),
    void: C(12, 12, 9) + C(12, 12, 4.5) + P('M12 3c2 3 2 6 0 9M12 21c-2-3-2-6 0-9'),
    boot: P('M7 3h6v9l6 3v5H5v-6l2-3z') + L(5, 17, 19, 17),
    hood: P('M12 3c-5 0-8 5-8 11v6h16v-6c0-6-3-11-8-11z') + P('M8 20v-6a4 4 0 0 1 8 0v6'),
    lotus: P('M12 19c-4 0-8-2-9-6 3 0 6 1 9 6zM12 19c4 0 8-2 9-6-3 0-6 1-9 6zM12 19c-2-3-3-7 0-12 3 5 2 9 0 12z'),
    wind: P('M3 9h11a3 3 0 1 0-3-3M3 14h15a3 3 0 1 1-3 3M3 19h7'),
    sunrise: P('M3 18h18M6 18a6 6 0 0 1 12 0') + P('M12 4v3M5 8l2 2M19 8l-2 2M2 13h2M20 13h2'),
    beads: C(12, 4.5, 2) + C(17.5, 7.5, 2) + C(19, 13.5, 2) + C(5, 13.5, 2) + C(6.5, 7.5, 2) + P('M15.5 17.5l-3.5 4-3.5-4'),
    eraser: P('M3 15l9-9 7 7-6 6H8z') + L(8, 10, 15, 17) + L(9, 20, 21, 20),
    vial: P('M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3') + L(7.5, 15, 16.5, 15),
    map: P('M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z') + L(9, 4, 9, 18) + L(15, 6, 15, 20),
    prime: T('2357', 9.5, 15.5),
    square2: R(4, 4, 16, 16, 1) + T('x²', 11, 16.5),
    arrowup: P('M12 20V5M6 11l6-6 6 6') + L(4, 20, 20, 20),
    gem: P('M6 4h12l3 5-9 11L3 9z') + P('M3 9h18M9 4l3 5 3-5M12 20V9'),
    scroll: P('M7 4h11a2 2 0 0 1 0 4h-2v10a2 2 0 0 1-2 2H5a2 2 0 0 1 0-4h2z') + L(10, 9, 14, 9) + L(10, 12, 14, 12),
    satchel: P('M5 9h14l-1 11H6z') + P('M9 9V6a3 3 0 0 1 6 0v3') + L(5, 13, 19, 13),
    hand: P('M8 13V5a1.5 1.5 0 0 1 3 0v6M11 10V3.5a1.5 1.5 0 0 1 3 0V11M14 10V5a1.5 1.5 0 0 1 3 0v8c0 5-3 8-7 8-3 0-5-2-6-5l-1-3a1.5 1.5 0 0 1 3-1l1 2'),
    mask: P('M3 8c3-1 6-1 9 1 3-2 6-2 9-1 0 6-3 9-6 9-1.5 0-2-1.5-3-1.5S10.5 17 9 17c-3 0-6-3-6-9z') + C(8, 11, 1.5, 1) + C(16, 11, 1.5, 1),
    horseshoe: P('M6 20V11a6 6 0 0 1 12 0v9') + L(4, 20, 8, 20) + L(16, 20, 20, 20) + C(6.5, 14, .6, 1) + C(17.5, 14, .6, 1),
    fork: P('M8 3v8a4 4 0 0 0 8 0V3') + L(12, 15, 12, 21) + L(9, 21, 15, 21),
    cards: R(4, 6, 10, 14, 1.5) + P('M10 4l8 2-3 13'),
    telescope: P('M3 13l14-6 2 4-14 6z') + P('M10 15l-3 6M12 14l3 7') + L(17, 7, 20, 5.5),
    spyglass: P('M4 16l12-12 3 3L7 19z') + L(10, 13, 14, 17),
    eye: P('M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z') + C(12, 12, 3),
    bones: P('M6 4a2 2 0 0 1 2 2l10 10a2 2 0 1 1-2 2L6 8a2 2 0 1 1 0-4zM18 4a2 2 0 0 0-2 2L6 16a2 2 0 1 0 2 2L18 8a2 2 0 1 0 0-4z'),
    jester: P('M4 18c1-6 4-10 8-10s7 4 8 10z') + P('M12 8C10 5 7 4 4 5c2 1 3 3 3 5M12 8c2-3 5-4 8-3-2 1-3 3-3 5') + C(4, 5, 1.2) + C(20, 5, 1.2) + L(4, 18, 20, 18),
    egg: P('M12 3c4 0 7 7 7 11a7 7 0 0 1-14 0c0-4 3-11 7-11z'),
    moonup: P('M15 4a8 8 0 1 0 5 12 6.5 6.5 0 0 1-5-12z') + P('M19 9V3M16.5 5.5L19 3l2.5 2.5'),
    checker: R(4, 4, 16, 16, 1) + R(4, 4, 8, 8, 0, 1) + R(12, 12, 8, 8, 0, 1),
    orbit: C(12, 12, 3, 1) + `<ellipse cx="12" cy="12" rx="10" ry="4.5" transform="rotate(-25 12 12)"/>` + C(20, 8.5, 1.2, 1),
    pendulum: L(12, 3, 12, 15) + C(12, 18, 3) + P('M6 6a9 9 0 0 0 0 10M18 6a9 9 0 0 1 0 10'),
    flask: P('M9 3h6M10 3v5L5 18a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-10V3') + C(10, 16, 1, 1) + C(14, 14, .8, 1),
    mosaic: R(3, 3, 8, 8, 1) + R(13, 3, 8, 5, 1) + R(13, 10, 8, 11, 1) + R(3, 13, 8, 8, 1),
    clock: C(12, 12, 9) + P('M12 7v5l3 2'),
    chest: R(3, 9, 18, 11, 1.5) + P('M3 9a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4') + R(10, 11, 4, 4, 1) + L(3, 13, 10, 13) + L(14, 13, 21, 13),
    duo: R(3, 8, 8, 8, 1.5) + R(13, 8, 8, 8, 1.5) + T('×', 9, 15.5),
    crescendo: P('M3 12l18-6M3 12l18 6'),
    ring: C(12, 14, 6) + P('M9 8l3-4 3 4z'),
    prism: P('M12 3l9 16H3z') + P('M2 11l8 2M14 12l8-4M14 13l8 1M14 14l8 5'),
    saturn: C(12, 12, 5) + `<ellipse cx="12" cy="12" rx="11" ry="3.5" transform="rotate(-20 12 12)"/>`,
    southcross: P(star(12, 4, 2.5, 1, 4)) + P(star(12, 20, 2.5, 1, 4)) + P(star(5, 11, 2.5, 1, 4)) + P(star(19, 13, 2.5, 1, 4)) + C(15, 16, .8, 1),
    trinity: C(12, 8, 5) + C(8, 15, 5) + C(16, 15, 5),
    target: C(12, 12, 9) + C(12, 12, 5) + C(12, 12, 1.4, 1),
    phi: C(12, 12, 6) + L(12, 2.5, 12, 21.5),
    turtle: P('M5 13a7 5 0 0 1 14 0z') + P('M19 12l2.5-1') + P('M7 13l-1 3M17 13l1 3') + P('M9 9l3 4 3-4M12 8v5'),
    echo: P('M5 8a8 8 0 0 0 0 8M9 6a11 11 0 0 0 0 12') + C(15, 12, 4),
    hourglass: P('M6 3h12M6 21h12M7 3c0 5 10 6 10 9s-10 4-10 9M17 3c0 5-10 6-10 9s10 4 10 9'),
    astrolabe: C(12, 12, 9) + C(12, 12, 5) + L(12, 3, 12, 21) + L(3, 12, 21, 12) + L(6, 6, 18, 18),
    bell: P('M6 17v-6a6 6 0 0 1 12 0v6l2 2H4z') + P('M10 21h4'),
    hydra: P('M12 21V12M12 12c0-4-4-5-6-8M12 12c0-4 4-5 6-8M12 12V4') + C(6, 4, 1.4, 1) + C(18, 4, 1.4, 1) + C(12, 3.5, 1.4, 1),
    oracle: P('M12 3l10 18H2z') + P('M7 15s2-3 5-3 5 3 5 3-2 3-5 3-5-3-5-3z') + C(12, 15, 1.2, 1),
    align: C(4, 12, 2) + C(12, 12, 2.6) + C(20, 12, 2) + L(2, 12, 22, 12),
    ward: P('M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z') + P('M8.5 12l2.5 2.5 4.5-5'),
    fang: P('M5 4h14l-2 6-2 10-3-8-3 8-2-10z'),
    latin: R(3, 3, 18, 18, 1) + T('L', 13, 17.5),
    tortoise: P('M4 14a8 6 0 0 1 16 0z') + P('M8 14l1.5-4h5L16 14M9.5 10L12 7l2.5 3') + P('M20 13h2M5 14l-1 3M19 14l1 3'),
    theorem: P('M4 20h16L4 6z') + R(4, 16, 4, 4),
    spheres: C(12, 12, 9.5) + C(12, 12, 7) + C(12, 12, 4.5) + C(12, 12, 2, 1),
    infinity: P('M6.5 9a3 3 0 1 0 0 6c3 0 8-6 11-6a3 3 0 1 1 0 6c-3 0-8-6-11-6z'),
    // reliques & divers
    drop: P('M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z'),
    basket: P('M3 10h18l-2 10H5z') + P('M7 10l3-6M17 10l-3-6M9 14v3M12 14v3M15 14v3'),
    flame: P('M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-3 2-4 2-7 1.5 1 2.5 2.5 2.5 4.5 1-1.5 1.5-5 1.5-8.5z'),
    bag: P('M7 7h10l3 13H4z') + P('M9 7a3 3 0 0 1 6 0') + T('$', 9, 17.5),
    book: P('M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z') + P('M4 21V5M8 7h7'),
    books: R(3, 5, 4, 15, 1) + R(8, 3, 4, 17, 1) + P('M13 6l4-1 4 14-4 1z'),
    tag: P('M3 12V4h8l10 10-8 8z') + C(7, 8, 1.4),
    dice: R(4, 4, 16, 16, 3) + C(8.5, 8.5, 1.2, 1) + C(15.5, 15.5, 1.2, 1) + C(12, 12, 1.2, 1) + C(15.5, 8.5, 1.2, 1) + C(8.5, 15.5, 1.2, 1),
    quill: P('M20 3C12 4 7 9 6 17l-2 4M6 17c3 0 6-1 8-3l-2-1 3-1c2-2 4-5 5-9z'),
    shop: P('M4 9l2-5h12l2 5M4 9h16v11H4zM4 9a3 3 0 0 0 5 1 3 3 0 0 0 6 0 3 3 0 0 0 5-1') + R(10, 14, 4, 6),
    lantern: P('M9 3h6M12 3v2M8 7h8l1 10H7z') + P('M10 21h4M12 17v4') + C(12, 12, 1.6, 1),
    tower: P('M7 21V9L5 7V3h3v2h2V3h4v2h2V3h3v4l-2 2v12z') + P('M10 21v-4a2 2 0 0 1 4 0v4'),
    key: C(7, 12, 4) + P('M11 12h10M17 12v3M20 12v2'),
    horn: P('M3 9l10-4c4 0 7 4 7 8s-3 7-7 7c-1 0-2-.5-3-1L3 15z') + C(16, 13, 2),
    comet: C(16, 8, 3.5) + P('M13.5 10.5L3 21M14.8 11.5l-6 7M12.5 9.2l-7 6'),
    eclipse: C(12, 12, 8) + P('M12 4a8 8 0 0 0 0 16 6 6 0 0 1 0-16z', 1),
    planet: C(12, 12, 6) + `<ellipse cx="12" cy="12" rx="11" ry="3.5" transform="rotate(-20 12 12)"/>`,
    // gardiens
    wall: R(3, 4, 18, 16, 1) + L(3, 9.3, 21, 9.3) + L(3, 14.6, 21, 14.6) + L(9, 4, 9, 9.3) + L(15, 4, 15, 9.3) + L(12, 9.3, 12, 14.6) + L(9, 14.6, 9, 20) + L(15, 14.6, 15, 20),
    needle: P('M19 3L6 16l-2 5 5-2L22 6z') + `<ellipse cx="18.5" cy="5.5" rx="1" ry="2" transform="rotate(45 18.5 5.5)"/>`,
    purse: P('M6 9c0-3 3-5 6-5s6 2 6 5') + R(4, 9, 16, 11, 4) + C(12, 13, 1.5),
    fog: P('M3 9h13M6 13h15M3 17h12M9 5h8'),
    yoke: P('M3 7c3 2 15 2 18 0') + P('M7 8v10M17 8v10') + P('M5 18h4M15 18h4'),
    mouth: P('M3 12c3-4 15-4 18 0-3 5-15 5-18 0z') + L(3, 12, 21, 12),
    hook: P('M14 3v11a5 5 0 0 1-10 0v-2l3 2'),
    arm: P('M4 20l4-8c1-2 3-3 5-2l4 2 3-3') + C(19.5, 8, 1.5),
    flint: P('M4 18l5-12 6 2 5 8-8 4z') + L(9, 6, 12, 19),
    maze: R(3, 3, 18, 18, 1) + P('M7 3v8h6M17 7v10H7v-3M11 15h2'),
    shadow: C(10, 10, 6) + P('M12 21c5 0 9-3 9-8 0-2-1-4-2-5', 1),
    veil: P('M4 4h16M5 4c0 9 2 15 7 16 5-1 7-7 7-16') + P('M9 4c0 7 1 11 3 13M15 4c0 7-1 11-3 13'),
    weight: P('M7 8h10l3 12H4z') + C(12, 5.5, 2.5),
    wave: P('M2 10c2.5-3 5-3 7.5 0s5 3 7.5 0 3.5-2 5-1M2 16c2.5-3 5-3 7.5 0s5 3 7.5 0 3.5-2 5-1'),
    cloister: P('M3 21V10l9-6 9 6v11') + P('M7 21v-6a2 2 0 0 1 4 0v6M13 21v-6a2 2 0 0 1 4 0v6'),
    crown: P('M3 8l4 4 5-7 5 7 4-4-2 11H5z'),
    leech: P('M5 18c0-6 5-12 10-12 3 0 5 2 5 4 0 5-6 9-11 9-2 0-4-.5-4-1z') + C(16, 9, .8, 1),
    spiral: P('M12 12a1 1 0 1 1 1 1 3 3 0 1 1-3-3 5 5 0 1 1 5 5 7 7 0 1 1-7-7 9 9 0 1 1 9 9'),
    archon: P('M12 2l3 6 6 1-4 5 1 7-6-3-6 3 1-7-4-5 6-1z') + C(12, 11, 2.2),
    sun: C(12, 12, 4.5) + rays(12, 12, 7, 10, 8),
    moon: P('M15.5 3.5A8.5 8.5 0 1 0 20.5 15 7 7 0 0 1 15.5 3.5z'),
    // arcanes
    wand: L(4, 20, 15, 9) + P(star(17.5, 6.5, 4, 1.6, 4)),
    shield: P('M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z') + L(12, 3, 12, 21) + L(4, 11, 20, 11),
    keys: C(8, 7, 3) + P('M10 9l9 9M15 14l2-2M17 16l2-2') + C(16, 7, 3) + P('M14 9l-9 9M9 14l-2-2'),
    hearts: P('M12 20s-8-5-8-10a4 4 0 0 1 8-1 4 4 0 0 1 8 1c0 5-8 10-8 10z'),
    chariot: C(7, 17, 3) + C(17, 17, 3) + P('M4 13h16l-2-6H7z') + L(10, 7, 10, 3),
    scales: L(12, 3, 12, 20) + L(4, 7, 20, 7) + P('M4 7l-2.5 6a3 3 0 0 0 5 0zM20 7l-2.5 6a3 3 0 0 0 5 0z') + L(8, 20, 16, 20),
    wheel: C(12, 12, 9) + C(12, 12, 2.5) + rays(12, 12, 2.5, 9, 8),
    lion: C(12, 12, 4) + rays(12, 12, 5.5, 9.5, 12) + C(10.5, 11.5, .5, 1) + C(13.5, 11.5, .5, 1),
    hanged: L(4, 3, 20, 3) + L(12, 3, 12, 7) + C(12, 17, 3.2) + P('M12 7l-4 6h8z'),
    scythe: P('M7 21L15 3') + P('M15 3c-4 0-9 2-11 6 4-2 8-2 11-1'),
    cups: P('M5 4h6v3a3 3 0 0 1-6 0zM13 4h6v3a3 3 0 0 1-6 0z') + P('M8 10v6M16 10v6M6 20h4M14 20h4M8 16l8 0'),
    devil: P('M6 3l2 5M18 3l-2 5') + C(12, 13, 6) + P('M9 12l1.5 1M15 12l-1.5 1M9.5 16.5c1.5 1 3.5 1 5 0'),
    trumpet: P('M3 10h4l9-5v14l-9-5H3z') + P('M16 9c2 0 4 1 5 3-1 2-3 3-5 3'),
    globe: C(12, 12, 9) + `<ellipse cx="12" cy="12" rx="4" ry="9"/>` + L(3, 12, 21, 12),
    // éclipses
    nova: C(12, 12, 3, 1) + rays(12, 12, 5, 10, 12),
    meteor: C(15, 9, 4, 1) + P('M12 12L3 21M13.5 14L7 21M11 10.5L4 17'),
    blackhole: C(12, 12, 3.5, 1) + P('M12 3a9 9 0 0 1 9 9M21 12a9 9 0 0 1-9 9M12 21a9 9 0 0 1-9-9M3 12a9 9 0 0 1 9-9'),
    pulsar: C(12, 12, 2.5, 1) + P('M12 9.5V2M12 14.5V22') + C(12, 12, 6),
    quasar: C(12, 12, 3, 1) + `<ellipse cx="12" cy="12" rx="10" ry="3"/>` + L(12, 2, 12, 22),
    magnetar: C(12, 12, 3, 1) + P('M12 9C6 9 4 5 6 3M12 15c6 0 8 4 6 6M9 12c0-6-4-8-6-6M15 12c0 6 4 8 6 6'),
    nebula: P('M4 14c0-5 5-8 9-6 3-3 8 0 7 4 2 3-1 7-5 6-2 3-8 2-9-1-3 0-3-3-2-3z') + C(11, 12, 1, 1) + C(15, 13, .7, 1),
    supernova: P(star(12, 12, 10, 3.5, 8)),
    aurora: P('M3 18c3-8 5-12 9-12s6 4 9 12') + P('M6 18c2-6 3-9 6-9s4 3 6 9'),
    zenith: L(12, 21, 12, 3) + P('M8 7l4-4 4 4') + C(12, 14, 3),
    equinox: C(12, 12, 8) + P('M12 4a8 8 0 0 1 0 16z', 1),
    // v1.4 : accords, chiffres, sac, règles, As, défis
    choir: C(6, 8.5, 2.3) + C(12, 6.5, 2.3) + C(18, 8.5, 2.3) + P('M2.5 20c0-4 1.6-6.5 3.5-6.5s3.5 2.5 3.5 6.5M8.5 18c0-4 1.6-6.5 3.5-6.5s3.5 2.5 3.5 6.5M14.5 20c0-4 1.6-6.5 3.5-6.5s3.5 2.5 3.5 6.5'),
    tetractys: [[12, 4], [9.5, 9], [14.5, 9], [7, 14], [12, 14], [17, 14], [4.5, 19], [9.5, 19], [14.5, 19], [19.5, 19]].map(([x, y]) => C(x, y, 1.35, 1)).join(''),
    pentacle: C(12, 12, 9.5) + P(pgram(12, 12.4, 8)),
    lemniscate: C(12, 7.5, 4) + C(12, 16.5, 4.5),
    flip69: TX('6', 7.5, 13, 13) + TX('9', 16.5, 19, 13) + P('M14 4.5a6 6 0 0 1 5 4.5M10 19.5a6 6 0 0 1-5-4.5') + P('M19 6v3h-3M5 18v-3h3'),
    ducat: C(12, 12, 9) + C(12, 12, 6) + P('M8.8 13.6l1.2-3.4 2 2.2 2-2.2 1.2 3.4z'),
    lectern: P('M3.5 4.5l17-1.6-1.2 8.2-14.6 1.3z') + L(6.3, 7, 17.6, 6) + L(6.6, 9.3, 17.3, 8.3) + L(12, 11.9, 12, 18.5) + P('M12 18.5l-4.2 3.2M12 18.5l4.2 3.2M12 18.5v3.4'),
    unison: C(8, 12, 5.2) + C(12, 12, 5.2) + C(16, 12, 5.2),
    canon: P('M5 12a7 7 0 0 1 12-5M19 12a7 7 0 0 1-12 5') + P('M17 3v4h-4M7 21v-4h4'),
    lyre: P('M7 3.5c-3.2 4.5-3 10.5 2.2 13.5M17 3.5c3.2 4.5 3 10.5-2.2 13.5') + L(5.6, 6.5, 18.4, 6.5) + L(10, 6.5, 10, 17) + L(12, 6.5, 12, 17) + L(14, 6.5, 14, 17) + P('M8 20.5h8M9 17h6'),
    resonance: C(5.5, 12, 2, 1) + P('M9.5 8.2a5.5 5.5 0 0 1 0 7.6M13 5.3a9.5 9.5 0 0 1 0 13.4M16.6 2.6a13.5 13.5 0 0 1 0 18.8'),
    hexagram: P('M12 2.8l8.2 14H3.8z') + P('M12 21.2l-8.2-14h16.4z'),
    obsession: C(10, 10, 6.5) + L(14.8, 14.8, 20.5, 20.5) + TX('7', 10, 13.4, 10),
    leaf: P('M4.5 19.5C4.5 9.5 10.5 4 20 4c0 9.5-5.5 15.5-15.5 15.5z') + P('M4.5 19.5L14 10'),
    nine: R(3, 5, 18, 14, 3) + TX('IX', 12, 16.2, 10.5),
    anvil: P('M2.5 7.5h14c0 2.6 2 4 5 4.2v1.3h-5l-1.6 3h1.6v3.5H7.5V16h1.6L7.5 13c-3.2 0-5-2.2-5-5.5z'),
    scribe: R(3.5, 6, 10, 14, 1.5) + L(6, 10, 11, 10) + L(6, 13, 11, 13) + L(6, 16, 9, 16) + P('M21 2.5l-6.2 8.8-1.2 3.3 3.1-1.5L22.6 4z'),
    magnet: P('M5.5 3.5v8.5a6.5 6.5 0 0 0 13 0V3.5h-4.2V12a2.3 2.3 0 0 1-4.6 0V3.5z') + L(5.5, 7.5, 9.7, 7.5) + L(14.3, 7.5, 18.5, 7.5),
    palimpsest: P('M6 2.5h9.5l3.5 3.5v15.5H6z') + L(9, 8, 16, 8) + L(9, 11.5, 16, 11.5) + P('M9 15h7', 0).replace('/>', ' stroke-dasharray="1.6 1.8"/>') + L(9, 18.5, 13, 18.5),
    constel: C(4.5, 17.5, 1.5, 1) + C(10, 10, 1.5, 1) + C(15.5, 13.5, 1.5, 1) + C(19.5, 5, 1.5, 1) + C(8, 4, 1.2, 1) + P('M4.5 17.5L10 10l5.5 3.5L19.5 5M10 10L8 4'),
    baton: L(4, 20, 17, 7) + C(4, 20, 1.8, 1) + P('M19 3.5v6.5') + C(17.6, 10.2, 1.5, 1) + P('M19 3.5c1 .6 2 1.6 2 3'),
    scepter: C(12, 5.5, 3) + L(12, 8.5, 12, 21) + P('M9 21h6M9.5 11h5'),
    diploma: R(2.5, 4.5, 15, 11, 1.5) + L(5.5, 8, 14.5, 8) + L(5.5, 11, 11, 11) + C(17.5, 15, 3) + P('M15.8 17.6L14.5 22l3-1.4 3 1.4-1.3-4.4'),
    enneagram: C(12, 12, 9.5) + P(ennea(12, 12, 9.5)),
    chalice: P('M5.5 3h13c0 6.2-3 9.5-6.5 9.5S5.5 9.2 5.5 3z') + L(12, 12.5, 12, 18) + P('M7.5 21.5h9l-1.6-3.5H9.1z'),
    sprout: P('M12 21.5v-9.5') + P('M12 12C12 7.2 8.4 5 3.8 5c0 4.4 3.2 7 8.2 7z') + P('M12 14.5c0-4.6 3.4-7.5 8.2-7.5 0 4.5-3.4 7.5-8.2 7.5z'),
    sword: L(4.5, 19.5, 17, 7) + P('M17 7l3.5-4-4 3.5') + L(6.8, 13.2, 10.8, 17.2) + L(3, 21, 5, 19),
    amber: P('M12 2.8c4.3 5 6.4 8.3 6.4 11.4a6.4 6.4 0 0 1-12.8 0c0-3.1 2.1-6.4 6.4-11.4z') + C(12, 14.6, 1.6, 1) + P('M10 12.6l4 4M14 12.6l-4 4'),
    sealred: P(star(12, 12, 9.5, 8, 14)) + C(12, 12, 4.2) + P('M10.3 12h3.4M12 10.3v3.4'),
    medal: C(12, 15, 6) + P('M8 3l4 6 4-6') + P(star(12, 15, 3.4, 1.5, 5)),
  };

  // Planètes des Astres : dessins colorés
  const PLAN = {
    luna: `<circle cx="12" cy="12" r="8" fill="#e8e6dc"/><circle cx="9" cy="10" r="1.6" fill="#c8c4b4"/><circle cx="14.5" cy="14" r="2.2" fill="#c8c4b4"/><circle cx="14" cy="8" r="1" fill="#c8c4b4"/>`,
    mercurius: `<circle cx="12" cy="12" r="6.5" fill="#b9a896"/><circle cx="10" cy="10" r="1.2" fill="#8f7f6e"/><circle cx="14" cy="14" r="1.6" fill="#8f7f6e"/>`,
    venus: `<circle cx="12" cy="12" r="7.5" fill="#f2d28a"/><path d="M5 11c4-2 9-2 14 0M5.5 14c4-1 9-1 13 0" stroke="#d9a54a" stroke-width="1.2" fill="none"/>`,
    sol: `<circle cx="12" cy="12" r="6" fill="#ffcf4a"/>` + rays(12, 12, 7.5, 10.5, 12).replace(/<path /g, '<path stroke="#ffcf4a" stroke-width="1.6" '),
    mars: `<circle cx="12" cy="12" r="7" fill="#e0603a"/><circle cx="9.5" cy="10" r="1.6" fill="#b8432a"/><path d="M8 15c2 1 5 1 8-1" stroke="#b8432a" stroke-width="1.4" fill="none"/>`,
    iuppiter: `<circle cx="12" cy="12" r="8.5" fill="#e6b98a"/><path d="M4 9h16M3.6 12h16.8M4.3 15h15.4" stroke="#b97a4a" stroke-width="1.3"/><ellipse cx="15" cy="14.5" rx="2" ry="1.2" fill="#c0503a"/>`,
    saturnus: `<ellipse cx="12" cy="12" rx="11" ry="3.6" transform="rotate(-18 12 12)" stroke="#e8cf92" stroke-width="1.8" fill="none"/><circle cx="12" cy="12" r="5.6" fill="#e8cf92"/><path d="M7 11h10" stroke="#c9a85e" stroke-width="1.2"/>`,
    firmamentum: `<path d="${star(6, 7, 3, 1.2, 5)}" fill="#bfe9ff"/><path d="${star(17, 6, 2.4, 1, 5)}" fill="#bfe9ff"/><path d="${star(12, 14, 4, 1.6, 5)}" fill="#ffffff"/><path d="${star(5, 18, 2, .8, 5)}" fill="#bfe9ff"/><path d="${star(19, 17, 2.2, .9, 5)}" fill="#bfe9ff"/>`,
    vesta: `<circle cx="12" cy="12" r="6.8" fill="#cdbfe0"/><circle cx="9.6" cy="10.2" r="1.5" fill="#a796c2"/><circle cx="14.2" cy="14.4" r="2" fill="#a796c2"/><path d="M6 15c3 1.5 8 1.5 12-1" stroke="#efe6ff" stroke-width="1" fill="none"/>`,
    pallas: `<path d="M6 10.5c1-4 5-6 8.5-5s5.5 4.5 4 8.5-5.5 6-9 4.5S5 14.5 6 10.5z" fill="#9fb4c8"/><circle cx="10" cy="10.5" r="1.4" fill="#7b8fa6"/><circle cx="14.5" cy="14" r="1.8" fill="#7b8fa6"/>`,
    ceres: `<circle cx="12" cy="12" r="7.2" fill="#a89a8a"/><circle cx="9.5" cy="9.8" r="1.6" fill="#8a7c6c"/><circle cx="15" cy="13.2" r="1.3" fill="#fff6dc"/><circle cx="11" cy="15.6" r="1.8" fill="#8a7c6c"/>`,
    uranus: `<ellipse cx="12" cy="12" rx="3" ry="11" transform="rotate(12 12 12)" stroke="#d8fbff" stroke-width="1.3" fill="none"/><circle cx="12" cy="12" r="6.6" fill="#8fdbe0"/><path d="M6 10.5c4 1.2 8 1.2 12 0" stroke="#c4f2f4" stroke-width="1.2" fill="none"/>`,
    neptunus: `<circle cx="12" cy="12" r="8" fill="#4a78e0"/><path d="M4.6 9.5c5 1.6 10 1.6 14.8 0M4.4 14.5c5 1.6 10 1.6 15.2 0" stroke="#8fb0ff" stroke-width="1.2" fill="none"/><ellipse cx="14.5" cy="12" rx="2.2" ry="1.2" fill="#2c4fa8"/>`,
    iuno: `<path d="M5 11.5c.5-4 4-6.500 8-6s6.500 3.500 6 7.500-3.500 6-7.500 5.800S4.500 15.500 5 11.500z" fill="#d9a7a0"/><circle cx="10" cy="10" r="1.700" fill="#b07a74"/><circle cx="14.800" cy="13.500" r="1.300" fill="#b07a74"/><circle cx="11" cy="15.500" r="1" fill="#f3d3cd"/>`,
    primum: `<circle cx="12" cy="12" r="10" stroke="#ffe9a8" stroke-width="1.2" fill="none"/><circle cx="12" cy="12" r="7" stroke="#ffd36b" stroke-width="1.2" fill="none"/><circle cx="12" cy="12" r="4" stroke="#ffb84a" stroke-width="1.2" fill="none"/><circle cx="12" cy="12" r="1.8" fill="#fff"/>`,
  };

  N.icon = function (name, extra) {
    let body;
    if (!name) name = 'spark4';
    if (name.startsWith('digit:')) body = T(name.slice(6), 19, 18.5);
    else if (name.startsWith('planet-')) return `<svg viewBox="0 0 24 24" ${extra || ''}>${PLAN[name.slice(7)] || ''}</svg>`;
    else body = I[name] || I.spark4;
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" ${extra || ''}>${body}</svg>`;
  };
  N.iconNames = () => Object.keys(I);
})();

/* NOVEM — audio synthétisé (Web Audio) : effets et musique générative */
(function () {
  const A = (N.Audio = { ok: false, vol: { music: 0.5, sfx: 0.8 }, playback: false });
  let ctx, master, musicBus, sfxBus, rev, dly, noiseBuf;
  const layers = {};
  const BPM = 86, STEP = 60 / BPM / 4;
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

  function impulse(sec, decay) {
    const rate = ctx.sampleRate, len = Math.floor(rate * sec);
    const b = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return b;
  }

  A.init = function () {
    if (ctx) { if (ctx.state !== 'running') ctx.resume().catch(() => {}); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { ctx = new AC({ latencyHint: 'interactive' }); } catch (e) { return; }
    A.setSession();
    master = ctx.createGain();
    master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12; comp.knee.value = 10; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.25;
    master.connect(comp);
    comp.connect(ctx.destination);
    musicBus = ctx.createGain();
    sfxBus = ctx.createGain();
    musicBus.connect(master);
    sfxBus.connect(master);
    rev = ctx.createConvolver();
    rev.buffer = impulse(2.6, 2.4);
    const rg = ctx.createGain();
    rg.gain.value = 0.32;
    rev.connect(rg);
    rg.connect(master);
    dly = ctx.createDelay(1.2);
    dly.delayTime.value = STEP * 3;
    const fb = ctx.createGain(); fb.gain.value = 0.3;
    const dlf = ctx.createBiquadFilter(); dlf.type = 'lowpass'; dlf.frequency.value = 2200;
    dly.connect(dlf); dlf.connect(fb); fb.connect(dly);
    const dOut = ctx.createGain(); dOut.gain.value = 0.3;
    dlf.connect(dOut); dOut.connect(musicBus);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const nd = noiseBuf.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    for (const k of ['pad', 'arp', 'bass', 'drums', 'bell']) {
      layers[k] = ctx.createGain();
      layers[k].gain.value = 0;
      layers[k].connect(musicBus);
    }
    // débloque iOS avec un tampon silencieux
    const s = ctx.createBufferSource();
    s.buffer = ctx.createBuffer(1, 1, 22050);
    s.connect(ctx.destination);
    s.start(0);
    A.ok = true;
    A.setVolumes();
    startMusic();
  };
  A.setSession = function () {
    try { if (navigator.audioSession) navigator.audioSession.type = A.playback ? 'playback' : 'ambient'; } catch (e) {}
  };
  A.setVolumes = function () {
    if (!ctx) return;
    const t = ctx.currentTime;
    musicBus.gain.setTargetAtTime(Math.pow(A.vol.music, 2) * 0.55, t, 0.1);
    sfxBus.gain.setTargetAtTime(Math.pow(A.vol.sfx, 2) * 0.9, t, 0.05);
  };
  A.suspend = () => { if (ctx && ctx.state === 'running') ctx.suspend().catch(() => {}); };
  A.resume = () => { if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {}); };

  // ───── Primitives
  function tone(type, f, t0, dur, g, o) {
    o = o || {};
    if (!isFinite(f) || !isFinite(t0) || !isFinite(dur)) return null;
    const os = ctx.createOscillator();
    os.type = type;
    os.frequency.setValueAtTime(f, t0);
    if (o.f2) os.frequency.exponentialRampToValueAtTime(Math.max(20, o.f2), t0 + (o.glide || dur));
    if (o.det) os.detune.value = o.det;
    const gn = ctx.createGain();
    const a = o.a || 0.004;
    gn.gain.setValueAtTime(0.0001, t0);
    gn.gain.exponentialRampToValueAtTime(Math.max(0.0002, g), t0 + a);
    gn.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    let node = os;
    if (o.lp) { const f2 = ctx.createBiquadFilter(); f2.type = 'lowpass'; f2.frequency.value = o.lp; f2.Q.value = o.q || 0.7; os.connect(f2); node = f2; }
    node.connect(gn);
    gn.connect(o.dest || sfxBus);
    if (o.rv) { const s = ctx.createGain(); s.gain.value = o.rv; gn.connect(s); s.connect(rev); }
    if (o.dl) { const s = ctx.createGain(); s.gain.value = o.dl; gn.connect(s); s.connect(dly); }
    os.start(t0);
    os.stop(t0 + dur + 0.05);
    return gn;
  }
  function noise(t0, dur, g, type, f, q, o) {
    o = o || {};
    const s = ctx.createBufferSource();
    s.buffer = noiseBuf;
    s.loop = true;
    const fl = ctx.createBiquadFilter();
    fl.type = type || 'bandpass';
    fl.frequency.setValueAtTime(f || 1500, t0);
    if (o.f2) fl.frequency.exponentialRampToValueAtTime(o.f2, t0 + dur);
    fl.Q.value = q || 1;
    const gn = ctx.createGain();
    gn.gain.setValueAtTime(0.0001, t0);
    gn.gain.exponentialRampToValueAtTime(g, t0 + (o.a || 0.003));
    gn.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(fl); fl.connect(gn); gn.connect(o.dest || sfxBus);
    if (o.rv) { const r = ctx.createGain(); r.gain.value = o.rv; gn.connect(r); r.connect(rev); }
    s.start(t0, Math.random() * 0.5);
    s.stop(t0 + dur + 0.05);
  }

  const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28, 31, 33, 36];
  const sfx = {
    tick: (t) => { tone('sine', 1250, t, 0.06, 0.1, { f2: 1500 }); },
    untick: (t) => { tone('sine', 950, t, 0.06, 0.08, { f2: 760 }); },
    place: (t) => { tone('triangle', 210, t, 0.1, 0.32, { f2: 120 }); noise(t, 0.05, 0.28, 'bandpass', 2600, 1.4); tone('sine', 1650, t + 0.01, 0.05, 0.05); },
    unplace: (t) => { tone('triangle', 160, t, 0.08, 0.2, { f2: 230 }); },
    chip: (t, k) => { const m = 72 + PENTA[Math.min(PENTA.length - 1, k % 16)] + 12 * Math.floor(k / 16) * 0; const f = mtof(Math.min(m, 108)); tone('triangle', f, t, 0.22, 0.16, { rv: 0.15 }); tone('sine', f * 2, t, 0.12, 0.05); },
    mult: (t, k) => { const f = mtof(60 + PENTA[Math.min(15, k % 16)]); tone('sawtooth', f, t, 0.2, 0.12, { lp: 2200, rv: 0.12 }); tone('square', f / 2, t, 0.12, 0.05, { lp: 900 }); },
    xmult: (t) => { const f = 880; tone('sine', f, t, 1.1, 0.16, { rv: 0.4 }); tone('sine', f * 2.76, t, 0.6, 0.06); tone('sine', f * 5.4, t, 0.35, 0.03); noise(t, 0.12, 0.08, 'highpass', 6000, 0.7); },
    money: (t) => { tone('square', 1568, t, 0.07, 0.06, { lp: 5000 }); tone('square', 2093, t + 0.06, 0.18, 0.06, { lp: 6000, rv: 0.1 }); },
    unit: (t) => { [0, 4, 7, 12].forEach((s, i) => tone('triangle', mtof(74 + s), t + i * 0.045, 0.35, 0.12, { rv: 0.35 })); },
    grille: (t) => { [0, 4, 7, 11, 14, 19, 24].forEach((s, i) => tone('triangle', mtof(62 + s), t + i * 0.07, 1.4, 0.12, { rv: 0.5 })); tone('sine', mtof(38), t, 1.6, 0.25); },
    err: (t) => { tone('sawtooth', 118, t, 0.32, 0.22, { lp: 900 }); tone('sawtooth', 126, t, 0.32, 0.18, { lp: 900 }); },
    debuff: (t) => { tone('sine', 95, t, 0.16, 0.25, { f2: 70 }); },
    buy: (t) => { sfx.money(t); tone('sine', 110, t, 0.15, 0.3, { f2: 70 }); [0, 7, 12].forEach((s, i) => tone('triangle', mtof(79 + s), t + 0.05 + i * 0.05, 0.3, 0.07, { rv: 0.3 })); },
    sell: (t) => { tone('square', 2093, t, 0.06, 0.05, { lp: 5000 }); tone('square', 1568, t + 0.06, 0.15, 0.05, { lp: 5000 }); },
    whoosh: (t) => { noise(t, 0.28, 0.2, 'bandpass', 400, 1.2, { f2: 3000, a: 0.08 }); },
    card: (t) => { noise(t, 0.05, 0.18, 'highpass', 3000, 0.8); tone('sine', 700, t, 0.05, 0.04); },
    pack: (t) => { sfx.whoosh(t); for (let i = 0; i < 6; i++) tone('sine', 1800 + Math.random() * 2600, t + 0.15 + i * 0.05, 0.25, 0.035, { rv: 0.4 }); },
    win: (t) => { [0, 4, 7, 12, 16, 19, 24].forEach((s, i) => tone('triangle', mtof(67 + s), t + i * 0.08, 0.9, 0.12, { rv: 0.45 })); tone('sine', mtof(43), t, 1.2, 0.22); },
    lose: (t) => { [0, -3, -7, -12].forEach((s, i) => tone('sawtooth', mtof(57 + s), t + i * 0.22, 0.6, 0.1, { lp: 1200, rv: 0.4 })); tone('sine', 55, t, 1.6, 0.25); },
    victory: (t) => { [0, 4, 7, 11, 14, 16, 19, 23, 24].forEach((s, i) => tone('triangle', mtof(60 + s), t + i * 0.09, 1.6, 0.1, { rv: 0.55 })); [48, 55, 60].forEach((m) => tone('sine', mtof(m), t, 2.4, 0.12, { rv: 0.4 })); },
    button: (t) => { tone('sine', 520, t, 0.06, 0.12, { f2: 620 }); noise(t, 0.02, 0.06, 'highpass', 4000, 0.7); },
    shatter: (t) => { noise(t, 0.35, 0.3, 'highpass', 3500, 0.9); for (let i = 0; i < 7; i++) tone('sine', 2200 + Math.random() * 4000, t + Math.random() * 0.12, 0.2, 0.04); },
    level: (t) => { tone('triangle', 400, t, 0.4, 0.12, { f2: 1300, glide: 0.35, rv: 0.3 }); sfx.xmult(t + 0.3); },
    final: (t) => { tone('sine', 120, t, 0.35, 0.4, { f2: 40 }); noise(t, 0.3, 0.15, 'lowpass', 900, 0.7); },
    fire: (t) => { noise(t, 0.8, 0.3, 'lowpass', 500, 0.8, { f2: 2500, a: 0.1 }); tone('sawtooth', 60, t, 0.7, 0.12, { lp: 300 }); },
    shuffle: (t) => { for (let i = 0; i < 6; i++) noise(t + i * 0.035, 0.03, 0.12, 'highpass', 2500, 0.8); },
    coin: (t) => { tone('square', 1760 + Math.random() * 300, t, 0.08, 0.045, { lp: 6000 }); },
    timer: (t) => { tone('square', 1000, t, 0.03, 0.06, { lp: 3000 }); },
    reveal: (t) => { tone('sine', 1500, t, 0.3, 0.07, { f2: 2400, rv: 0.4 }); },
    open: (t) => { [0, 7, 12, 19].forEach((s, i) => tone('sine', mtof(76 + s), t + i * 0.03, 0.5, 0.05, { rv: 0.5 })); },
    powerdown: (t) => { tone('sawtooth', 880, t, 0.8, 0.07, { f2: 40, glide: 0.75, lp: 2400 }); tone('sine', 1760, t, 0.25, 0.05, { f2: 300 }); noise(t + 0.05, 0.5, 0.08, 'bandpass', 3000, 0.8, { f2: 200 }); },
    static: (t) => { noise(t, 0.18, 0.09, 'highpass', 2500, 0.6); },
  };
  // Voix des Intelligences : un « blip » par syllabe
  A.voice = function (v) {
    if (!A.ok || !ctx || !v || A.vol.sfx <= 0.001) return;
    if (ctx.state !== 'running') return;
    try {
      const t = ctx.currentTime + 0.004;
      const f = v.f * (1 + (Math.random() * 2 - 1) * (v.s || 0.1));
      tone(v.w || 'sine', f, t, v.d || 0.05, v.g || 0.06, { lp: v.lp || 5000 });
      if (v.chorus) tone(v.w || 'sine', f * 1.5, t, v.d || 0.05, (v.g || 0.06) * 0.5, {});
      if (v.noise) noise(t, 0.03, 0.035, 'bandpass', f * 2, 2);
    } catch (e) {}
  };
  A.sfx = function (name, k) {
    if (!A.ok || !ctx || A.vol.sfx <= 0.001) return;
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    const f = sfx[name];
    if (!f) return;
    try { f(ctx.currentTime + 0.005, k || 0); } catch (e) {}
  };

  // ───── Musique générative
  const MOODS = {
    menu: { prog: [[50, 57, 60, 64, 65], [46, 53, 57, 62, 65], [41, 48, 52, 57, 60], [48, 55, 59, 62, 64]], bars: 2, mix: { pad: 0.9, arp: 0.35, bass: 0.35, drums: 0, bell: 0.9 }, cut: 1300 },
    blind: { prog: [[50, 57, 60, 64, 65], [46, 53, 57, 62, 65], [43, 50, 53, 57, 62], [45, 52, 55, 61, 64]], bars: 2, mix: { pad: 0.75, arp: 0.9, bass: 0.9, drums: 0.75, bell: 0.4 }, cut: 1800 },
    boss: { prog: [[50, 57, 62, 65], [51, 58, 62, 67], [50, 57, 60, 65], [49, 56, 61, 64]], bars: 1, mix: { pad: 0.8, arp: 1, bass: 1, drums: 1, bell: 0.15 }, cut: 1100 },
    shop: { prog: [[53, 60, 64, 67, 69], [52, 59, 62, 66, 69], [50, 57, 60, 64, 65], [48, 55, 59, 62, 67]], bars: 2, mix: { pad: 0.7, arp: 0.8, bass: 0.7, drums: 0.45, bell: 0.8 }, cut: 2300 },
    over: { prog: [[45, 52, 57, 60], [41, 48, 53, 57], [43, 50, 55, 58], [40, 47, 52, 56]], bars: 2, mix: { pad: 1, arp: 0.2, bass: 0.4, drums: 0, bell: 0.5 }, cut: 1000 },
  };
  let mood = 'menu', want = 'menu', step = 0, nextT = 0, chordI = 0, timerId = null, arpI = 0;
  const ARP = [1, 0, 1, 1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1];
  const BASS = [1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0];

  function applyMix(t) {
    const m = MOODS[mood].mix;
    for (const k in layers) layers[k].gain.setTargetAtTime(m[k] * 0.9, t, 0.8);
  }
  function pad(chord, t, dur) {
    const cut = MOODS[mood].cut;
    for (const n of chord) {
      for (const det of [-7, 7]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = mtof(n);
        o.detune.value = det;
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.setValueAtTime(cut * 0.6, t);
        f.frequency.linearRampToValueAtTime(cut, t + dur * 0.5);
        f.frequency.linearRampToValueAtTime(cut * 0.7, t + dur);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.022, t + 1.2);
        g.gain.setValueAtTime(0.022, t + dur - 0.2);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 1.4);
        o.connect(f); f.connect(g); g.connect(layers.pad);
        const s = ctx.createGain(); s.gain.value = 0.5; g.connect(s); s.connect(rev);
        o.start(t); o.stop(t + dur + 1.5);
      }
    }
  }
  function sched(s, t) {
    const M = MOODS[mood];
    const perChord = 16 * M.bars;
    if (s % perChord === 0) {
      if (s % 16 === 0 && want !== mood) { mood = want; applyMix(t); }
      const P = MOODS[mood].prog;
      chordI = Math.floor(s / perChord) % P.length;
      pad(P[chordI], t, perChord * STEP);
    }
    const chord = MOODS[mood].prog[chordI];
    const st = s % 16;
    const swing = mood === 'shop' && st % 2 === 1 ? STEP * 0.18 : 0;
    // arpège
    if (ARP[st] && layers.arp.gain.value > 0.01) {
      const tones = chord.slice(1).concat(chord.slice(1).map((n) => n + 12));
      const up = Math.floor(s / 8) % 2 === 0;
      arpI = (arpI + 1) % 960;
      const L = tones.length, k = up ? arpI : -arpI;
      const n = tones[((k % L) + L) % L] + 12;
      tone('triangle', mtof(n), t + swing, 0.24, 0.05 * (st % 4 === 0 ? 1.2 : 0.8), { dest: layers.arp, dl: 0.6, lp: 3200 });
    }
    // basse
    if (BASS[st] && layers.bass.gain.value > 0.01) {
      const root = chord[0] - 12 + (st === 14 ? 7 : 0);
      tone('sine', mtof(root), t, 0.32, 0.22, { dest: layers.bass });
      tone('triangle', mtof(root + 12), t, 0.18, 0.04, { dest: layers.bass, lp: 700 });
    }
    // percussions
    if (layers.drums.gain.value > 0.01) {
      if (st === 0 || st === 8 || (mood === 'boss' && (st === 10 || st === 3))) tone('sine', 140, t, 0.28, 0.42, { f2: 42, glide: 0.12, dest: layers.drums });
      if (st === 4 || st === 12) noise(t, 0.16, mood === 'boss' ? 0.16 : 0.1, 'bandpass', 1800, 0.8, { dest: layers.drums, rv: 0.2 });
      if (st % 2 === 0) noise(t + swing, 0.04, st % 4 === 2 ? 0.07 : 0.035, 'highpass', 7500, 0.8, { dest: layers.drums });
    }
    // cloches
    if ((st === 0 || st === 7 || st === 11) && layers.bell.gain.value > 0.01 && Math.random() < 0.35) {
      const sc = [0, 2, 4, 7, 9];
      const n = 72 + sc[Math.floor(Math.random() * sc.length)] + (Math.random() < 0.3 ? 12 : 0) + (chord[0] % 12) - 2;
      tone('sine', mtof(n), t, 1.4, 0.04, { dest: layers.bell, rv: 0.6, dl: 0.4 });
      tone('sine', mtof(n) * 2.76, t, 0.5, 0.01, { dest: layers.bell });
    }
  }
  function tick() {
    if (!ctx || ctx.state !== 'running') return;
    if (nextT < ctx.currentTime - 0.2) nextT = ctx.currentTime + 0.05;
    while (nextT < ctx.currentTime + 0.18) {
      try { sched(step, nextT); } catch (e) { /* une note ratée ne doit jamais figer la musique */ }
      nextT += STEP;
      step++;
    }
  }
  function startMusic() {
    nextT = ctx.currentTime + 0.1;
    applyMix(ctx.currentTime);
    if (timerId) clearInterval(timerId);
    timerId = setInterval(tick, 40);
  }
  A.mood = function (m) {
    if (!MOODS[m]) return;
    want = m;
    if (ctx && step === 0) { mood = m; applyMix(ctx.currentTime); }
  };
})();

/* NOVEM — effets visuels : fond nébuleuse (WebGL), particules, secousses */
(function () {
  const FX = (N.FX = { level: 'full' });
  const PAL = {
    menu: [[0.04, 0.07, 0.3], [0.12, 0.22, 0.72], [0.91, 0.76, 0.42]],
    blind: [[0.03, 0.06, 0.3], [0.1, 0.2, 0.66], [0.8, 0.62, 0.3]],
    boss: [[0.16, 0.02, 0.07], [0.5, 0.08, 0.16], [0.95, 0.45, 0.22]],
    shop: [[0.02, 0.14, 0.18], [0.07, 0.38, 0.42], [0.91, 0.76, 0.42]],
    over: [[0.08, 0.01, 0.03], [0.25, 0.05, 0.1], [0.6, 0.18, 0.24]],
    win: [[0.16, 0.1, 0.02], [0.55, 0.4, 0.1], [1, 0.94, 0.75]],
  };
  let gl, prog, uT, uR, uC1, uC2, uC3, uSw, bgCanvas, cur = PAL.menu.map((c) => c.slice()), target = PAL.menu, t0 = performance.now(), last = 0, swirl = 1, swirlT = 1, running = false;

  const VS = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
  const FS = `precision mediump float;
uniform vec2 r;uniform float t;uniform vec3 c1,c2,c3;uniform float sw;
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);vec2 u=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),u.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),u.x),u.y);}
float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<5;i++){v+=a*n(p);p=p*2.02+vec2(1.7,9.2);a*=.5;}return v;}
void main(){
 vec2 uv=(gl_FragCoord.xy-.5*r)/min(r.x,r.y);
 float d=length(uv);
 float a=sw*(1.3-d)*1.4+t*.035;
 mat2 m=mat2(cos(a),-sin(a),sin(a),cos(a));
 vec2 p=m*uv*2.1;
 vec2 q=vec2(fbm(p+t*.04),fbm(p+vec2(5.2,1.3)-t*.03));
 float f=fbm(p+2.2*q);
 vec3 col=mix(c1,c2,smoothstep(.25,.85,f));
 col=mix(col,c3,smoothstep(.62,1.,f*q.y*1.6)*.55);
 col+=c2*.25*smoothstep(.5,.0,d);
 vec2 sp=floor(gl_FragCoord.xy/2.);
 float st=h(sp);
 col+=step(.9965,st)*(.55+.45*sin(t*1.7+st*80.))*vec3(1.,.95,.8);
 col*=1.-.5*d*d;
 gl_FragColor=vec4(col,1.);
}`;

  function initGL() {
    bgCanvas = document.getElementById('bg');
    try { gl = bgCanvas.getContext('webgl', { antialias: false, depth: false, alpha: false, powerPreference: 'low-power', preserveDrawingBuffer: false }); } catch (e) { gl = null; }
    if (!gl) return false;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { gl = null; return false; }
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    uT = gl.getUniformLocation(prog, 't'); uR = gl.getUniformLocation(prog, 'r');
    uC1 = gl.getUniformLocation(prog, 'c1'); uC2 = gl.getUniformLocation(prog, 'c2'); uC3 = gl.getUniformLocation(prog, 'c3');
    uSw = gl.getUniformLocation(prog, 'sw');
    return true;
  }
  function resizeBG() {
    if (!bgCanvas) return;
    const s = FX.level === 'low' ? 0.35 : 0.5;
    const w = Math.max(64, Math.floor(innerWidth * s)), h = Math.max(64, Math.floor(innerHeight * s));
    if (bgCanvas.width !== w || bgCanvas.height !== h) { bgCanvas.width = w; bgCanvas.height = h; if (gl) gl.viewport(0, 0, w, h); }
  }
  function frame(now) {
    if (!running) return;
    requestAnimationFrame(frame);
    const minDt = FX.level === 'low' ? 250 : 33;
    if (now - last < minDt) return;
    last = now;
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) cur[i][j] += (target[i][j] - cur[i][j]) * 0.04;
    swirl += (swirlT - swirl) * 0.03;
    if (!gl) return;
    gl.uniform1f(uT, (now - t0) / 1000);
    gl.uniform2f(uR, bgCanvas.width, bgCanvas.height);
    gl.uniform3fv(uC1, cur[0]); gl.uniform3fv(uC2, cur[1]); gl.uniform3fv(uC3, cur[2]);
    gl.uniform1f(uSw, swirl);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  FX.init = function () {
    initGL();
    resizeBG();
    addEventListener('resize', () => { resizeBG(); resizeFX(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) running = false; else if (!running) { running = true; requestAnimationFrame(frame); } });
    running = true;
    requestAnimationFrame(frame);
    initFX();
  };
  FX.mood = function (m) { if (PAL[m]) target = PAL[m]; swirlT = m === 'boss' ? 1.8 : m === 'win' ? 2.4 : 1; };
  FX.pulse = function (amount) { swirl += amount || 0.6; };
  FX.setLevel = function (l) { FX.level = l; resizeBG(); };

  // ───── Particules
  let fxc, fx, parts = [], fxRun = false, dpr = 1;
  function initFX() { fxc = document.getElementById('fx'); fx = fxc.getContext('2d'); resizeFX(); }
  function resizeFX() {
    if (!fxc) return;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    fxc.width = Math.floor(innerWidth * dpr);
    fxc.height = Math.floor(innerHeight * dpr);
  }
  const COLS = { gold: ['#fff0bf', '#e9c46a', '#ffd36b'], chips: ['#9fd3ff', '#2f9bff', '#ffffff'], mult: ['#ffb3a8', '#ff4a36', '#ffd0c0'], money: ['#fff3b0', '#ffd15c'], jade: ['#b8ffe6', '#3fd1a6'], fire: ['#ffe9b0', '#ff9a3c', '#ff4a1d'], ink: ['#f3ead7', '#c9c2b0'], rainbow: ['#ff7aa8', '#ffd36b', '#7cf2b8', '#6fb7ff', '#c79bff'] };
  FX.burst = function (x, y, o) {
    if (!fx || FX.level === 'low' && (o && o.n > 8)) o = Object.assign({}, o, { n: Math.min(8, (o && o.n) || 8) });
    o = o || {};
    const cols = COLS[o.color || 'gold'] || COLS.gold;
    const n = o.n || 14;
    for (let i = 0; i < n; i++) {
      const a = o.dir != null ? o.dir + (Math.random() - 0.5) * (o.spread || 1) : Math.random() * Math.PI * 2;
      const sp = (o.speed || 3) * (0.4 + Math.random() * 0.8);
      parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - (o.lift || 0), g: o.g != null ? o.g : 0.08, life: (o.life || 40) * (0.6 + Math.random() * 0.6), age: 0, size: (o.size || 3) * (0.5 + Math.random()), col: cols[(Math.random() * cols.length) | 0], type: o.type || 'spark', rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3 });
    }
    if (!fxRun) { fxRun = true; requestAnimationFrame(stepFX); }
  };
  FX.burstEl = function (el, o) {
    if (!el) return;
    const r = el.getBoundingClientRect();
    FX.burst(r.left + r.width / 2, r.top + r.height / 2, o);
  };
  FX.rain = function (o) {
    o = o || {};
    for (let i = 0; i < (o.n || 60); i++) {
      setTimeout(() => FX.burst(Math.random() * innerWidth, -10, { n: 1, color: o.color || 'rainbow', type: 'confetti', speed: 1.5, g: 0.06, life: 160, size: 5, dir: Math.PI / 2, spread: 0.8 }), i * (o.every || 25));
    }
  };
  function stepFX() {
    fx.setTransform(dpr, 0, 0, dpr, 0, 0);
    fx.clearRect(0, 0, innerWidth, innerHeight);
    parts = parts.filter((p) => p.age < p.life);
    for (const p of parts) {
      p.age++;
      p.vy += p.g; p.vx *= 0.985; p.vy *= 0.985;
      p.x += p.vx; p.y += p.vy; p.rot += p.vr;
      const k = 1 - p.age / p.life;
      fx.globalAlpha = Math.max(0, Math.min(1, k * 1.4));
      fx.fillStyle = p.col;
      if (p.type === 'confetti') {
        fx.save(); fx.translate(p.x, p.y); fx.rotate(p.rot); fx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); fx.restore();
      } else if (p.type === 'star') {
        const s = p.size * (0.6 + k);
        fx.beginPath();
        fx.moveTo(p.x, p.y - s); fx.quadraticCurveTo(p.x, p.y, p.x + s, p.y); fx.quadraticCurveTo(p.x, p.y, p.x, p.y + s); fx.quadraticCurveTo(p.x, p.y, p.x - s, p.y); fx.quadraticCurveTo(p.x, p.y, p.x, p.y - s);
        fx.fill();
      } else {
        fx.beginPath(); fx.arc(p.x, p.y, Math.max(0.3, p.size * (0.4 + k * 0.6)), 0, Math.PI * 2); fx.fill();
      }
    }
    fx.globalAlpha = 1;
    if (parts.length) requestAnimationFrame(stepFX);
    else { fx.clearRect(0, 0, innerWidth, innerHeight); fxRun = false; }
  }

  // ───── Secousse d'écran
  let shakeAmp = 0, shaking = false;
  FX.shake = function (amp) {
    if (FX.level === 'low') return;
    shakeAmp = Math.min(14, Math.max(shakeAmp, amp || 4));
    if (shaking) return;
    shaking = true;
    const st = document.getElementById('stage');
    const loop = () => {
      shakeAmp *= 0.86;
      if (shakeAmp < 0.3) { st.style.transform = ''; shaking = false; return; }
      st.style.transform = `translate(${(Math.random() - 0.5) * shakeAmp}px, ${(Math.random() - 0.5) * shakeAmp}px)`;
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  };

  // ───── Retour haptique (iOS 18+ via interrupteur natif, sinon vibrate)
  let hapEl = null;
  FX.haptic = function () {
    if (!FX.haptics) return;
    try {
      if (navigator.vibrate) { navigator.vibrate(8); return; }
      if (!hapEl) {
        hapEl = document.createElement('label');
        hapEl.style.cssText = 'position:fixed;left:-100px;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none';
        const inp = document.createElement('input');
        inp.type = 'checkbox';
        inp.setAttribute('switch', '');
        hapEl.appendChild(inp);
        document.body.appendChild(hapEl);
      }
      hapEl.click();
    } catch (e) {}
  };
})();

/* NOVEM — persistance : profil (progression, réglages, collection) et partie en cours */
(function () {
  const K_RUN = 'novem.run.v1', K_PROF = 'novem.profile.v1', K_BAK = 'novem.backup.v1';
  const ls = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} },
  };
  const DEF = () => ({
    v: 1,
    seen: { tal: {}, arc: {}, ast: {}, ecl: {}, rel: {}, boss: {}, pre: {}, intel: {} },
    stats: { runs: 0, wins: 0, bestAnte: 1, bestScore: 0, bestFig: null, plen: 0, astres: 0, arcanes: 0, mistakes: 0, plays: 0, units: 0, relics: 0,
      blinds: 0, bosses: 0, accords: 0, maxLvl: 1, maxSame: 5, minBag: 45, maxBag: 45, maxEnh: 0, legend: 0, bestMoney: 0, oneHand: 0, lastHand: 0, cleanBoss: 0, chalRuns: 0 },
    figs: {},
    ach: {},
    chal: {},
    maxStake: 0,
    deckWins: {},
    settings: { music: 0.5, sfx: 0.8, speed: 1, fx: 'full', haptics: true, assist: true, autoNotes: false, playback: false, talk: 'all' },
    tuto: {},
  });
  function merge(a, b) {
    for (const k in b) {
      if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object') merge(a[k], b[k]);
      else a[k] = b[k];
    }
    return a;
  }
  const P = (N.Profile = { data: DEF() });
  let saveT = null;
  P.load = function () {
    let d = null;
    try { d = JSON.parse(ls.get(K_PROF) || 'null'); } catch (e) {}
    P.data = merge(DEF(), d || {});
    // succès déjà mérités par la progression existante : débloqués sans annonce, résumés une fois par l'interface
    const retro = P.check(true);
    if (retro.length && d) P.retro = (P.retro || 0) + retro.length;
  };
  P.save = function (now) {
    clearTimeout(saveT);
    const f = () => ls.set(K_PROF, JSON.stringify(P.data));
    if (now) f(); else saveT = setTimeout(f, 400);
  };
  P.see = function (kind, id) {
    const s = P.data.seen[kind];
    if (s && !s[id]) { s[id] = 1; P.save(); }
  };
  P.event = function (k, v, run) {
    const st = P.data.stats;
    if (k === 'play') {
      st.plays++; st.units += v.units;
      if (v.score > st.bestScore) { st.bestScore = v.score; st.bestFig = v.fk; }
      P.data.figs[v.fk] = (P.data.figs[v.fk] || 0) + 1;
      if (N.FIG_BY[v.fk] && N.FIG_BY[v.fk].acc) st.accords = (st.accords || 0) + 1;
      st.maxLvl = Math.max(st.maxLvl || 1, v.lvl || 1);
    }
    else if (k === 'plen') st.plen++;
    else if (k === 'ante') st.bestAnte = Math.max(st.bestAnte, v + 1);
    else if (k === 'use') { if (v === 'ast') st.astres++; if (v === 'arc') st.arcanes++; }
    else if (k === 'mistake') st.mistakes++;
    else if (k === 'relic') st.relics++;
    else if (k === 'blindWon') {
      st.blinds = (st.blinds || 0) + 1;
      if (v.plays === 1) st.oneHand = (st.oneHand || 0) + 1;
      if (v.kind === 'boss') {
        st.bosses = (st.bosses || 0) + 1;
        if (v.playsLeft === 0) st.lastHand = (st.lastHand || 0) + 1;
        if (!v.mistakes) st.cleanBoss = (st.cleanBoss || 0) + 1;
      }
    }
    if (run) P.sample(run);
    P.check();
    P.save();
  };
  // Relevés sur la partie en cours (sac, argent, talismans, niveaux) pour les succès
  P.sample = function (run) {
    const st = P.data.stats;
    if (!run || !run.tiles) return;
    const n = run.tiles.length;
    const cnt = new Array(10).fill(0);
    let enh = 0;
    for (const t of run.tiles) { if (t.enh !== 'cam') cnt[t.d]++; if (t.enh) enh++; }
    st.maxSame = Math.max(st.maxSame || 0, ...cnt);
    st.minBag = Math.min(st.minBag == null ? 99 : st.minBag, n);
    st.maxBag = Math.max(st.maxBag || 0, n);
    st.maxEnh = Math.max(st.maxEnh || 0, enh);
    st.bestMoney = Math.max(st.bestMoney || 0, run.money || 0);
    if (run.tals && run.tals.some((s) => N.TAL_BY[s.id] && N.TAL_BY[s.id].r === 4)) st.legend = (st.legend || 0) + 1;
    if (run.figs) for (const k in run.figs) st.maxLvl = Math.max(st.maxLvl || 1, run.figs[k].lvl || 1);
  };
  // Succès : vérifiés après chaque événement ; les nouveaux attendent d'être annoncés par l'interface
  P.newAch = [];
  P.check = function (silent) {
    if (!N.ACH) return [];
    const got = [];
    for (const a of N.ACH) {
      if (P.data.ach[a.id]) continue;
      let ok = false;
      try { ok = !!a.test(); } catch (e) { ok = false; }
      if (ok) { P.data.ach[a.id] = Date.now(); got.push(a); }
    }
    if (got.length) { if (!silent) P.newAch.push(...got); P.save(); }
    return got;
  };
  P.takeAch = function () { const a = P.newAch.slice(); P.newAch = []; return a; };
  P.achCount = () => (N.ACH || []).filter((a) => P.data.ach[a.id]).length;
  P.chalDone = () => Object.values(P.data.chal || {}).filter((x) => x && x.done).length;
  P.chalUnlocked = (id) => { const c = N.CHAL_BY && N.CHAL_BY[id]; return !!c && (c.req || 0) <= P.chalDone(); };
  P.unlocks = function () { return N.DECKS.filter((d) => P.deckUnlocked(d.id)).map((d) => d.id); };
  P.runEnd = function (run, won) {
    const before = P.unlocks(), stakeBefore = P.data.maxStake;
    const st = P.data.stats;
    if (run.chal) {
      // défi : n'avance ni les veilles ni les coffrets, mais compte pour les succès
      const chBefore = N.CHAL.filter((c) => P.chalUnlocked(c.id)).map((c) => c.id);
      const rec = P.data.chal[run.chal] || { best: 0, tries: 0 };
      rec.tries = (rec.tries || 0) + 1;
      rec.best = Math.max(rec.best || 0, won ? N.CHAL_BY[run.chal].goal : run.ante);
      if (won && !rec.done) rec.done = Date.now();
      P.data.chal[run.chal] = rec;
      st.chalRuns = (st.chalRuns || 0) + 1;
      st.bestAnte = Math.max(st.bestAnte, Math.min(run.ante, 9));
      P.sample(run);
      P.check();
      P.save(true);
      P.fresh = N.CHAL.filter((c) => P.chalUnlocked(c.id) && !chBefore.includes(c.id)).map((c) => 'Défi « ' + c.n + ' »');
      return P.fresh;
    }
    st.runs++;
    st.bestAnte = Math.max(st.bestAnte, run.ante);
    if (won) {
      st.wins++;
      P.data.deckWins[run.deck] = Math.max(P.data.deckWins[run.deck] || 0, run.stake + 1);
      P.data.maxStake = Math.min(N.STAKES.length - 1, Math.max(P.data.maxStake, run.stake + 1));
    }
    P.sample(run);
    P.check();
    P.save(true);
    const after = P.unlocks();
    P.fresh = after.filter((id) => !before.includes(id)).map((id) => N.DECK_BY[id].n);
    if (P.data.maxStake > stakeBefore) P.fresh.push('Veille « ' + N.STAKES[P.data.maxStake].n + ' »');
    return P.fresh;
  };
  P.deckUnlocked = function (id) {
    const d = N.DECK_BY[id];
    if (!d || !d.unlock) return true;
    const st = P.data.stats, u = d.unlock;
    if (u.t === 'ante') return st.bestAnte >= u.v;
    if (u.t === 'astres') return st.astres >= u.v;
    if (u.t === 'arcanes') return st.arcanes >= u.v;
    if (u.t === 'win') return st.wins >= u.v;
    if (u.t === 'plen') return st.plen >= u.v;
    return false;
  };
  P.stakeUnlocked = (s) => s <= P.data.maxStake;
  P.reset = function () { P.data = DEF(); P.save(true); ls.del(K_RUN); };

  N.Store = {
    saveRun(run) { if (!run) return; if (run.phase === 'over') { ls.del(K_RUN); return; } ls.set(K_RUN, N.E.serialize(run)); },
    loadRun() {
      try {
        const r = JSON.parse(ls.get(K_RUN) || 'null');
        if (!r || r.v !== 1 || !r.tiles || !r.blinds) return null;
        return N.E && N.E.migrate ? N.E.migrate(r) : r;
      } catch (e) { return null; }
    },
    clearRun() { ls.del(K_RUN); },
    hasRun() { return !!N.Store.loadRun(); },

    // ───── Transfert de progression : un code texte à copier d'un appareil (ou d'une adresse) à l'autre
    snapshot() {
      let run = null;
      try { run = JSON.parse(ls.get(K_RUN) || 'null'); } catch (e) {}
      return { app: 'NOVEM', v: 1, at: Date.now(), version: N.VERSION, profile: P.data, run };
    },
    async encode(data) {
      const bytes = new TextEncoder().encode(JSON.stringify(data));
      let out = bytes, tag = 'NOVEM0.';
      if (typeof CompressionStream === 'function') {
        try {
          const st = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
          out = new Uint8Array(await new Response(st).arrayBuffer());
          tag = 'NOVEM1.';
        } catch (e) { out = bytes; tag = 'NOVEM0.'; }
      }
      let bin = '';
      for (let i = 0; i < out.length; i += 0x8000) bin += String.fromCharCode.apply(null, out.subarray(i, i + 0x8000));
      return tag + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    },
    async decode(code) {
      const m = String(code || '').replace(/\s+/g, '').match(/^NOVEM([01])\.([A-Za-z0-9_-]+)$/);
      if (!m) throw new Error('code');
      const b64 = m[2].replace(/-/g, '+').replace(/_/g, '/');
      const bin = atob(b64 + '==='.slice((b64.length + 3) % 4));
      let bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      if (m[1] === '1') {
        if (typeof DecompressionStream !== 'function') throw new Error('navigateur');
        const st = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        bytes = new Uint8Array(await new Response(st).arrayBuffer());
      }
      const d = JSON.parse(new TextDecoder().decode(bytes));
      if (!d || d.app !== 'NOVEM' || d.v !== 1 || !d.profile || typeof d.profile !== 'object') throw new Error('contenu');
      if (d.run && (d.run.v !== 1 || !d.run.tiles || !d.run.blinds)) d.run = null;
      return d;
    },
    // Remplace la progression locale ; l'ancienne est gardée de côté et peut être restaurée
    importData(d) {
      ls.set(K_BAK, JSON.stringify(N.Store.snapshot()));
      ls.set(K_PROF, JSON.stringify(d.profile));
      if (d.run) ls.set(K_RUN, JSON.stringify(d.run)); else ls.del(K_RUN);
      P.load();
    },
    hasBackup() { return !!ls.get(K_BAK); },
    restoreBackup() {
      let d = null;
      try { d = JSON.parse(ls.get(K_BAK) || 'null'); } catch (e) {}
      if (!d || !d.profile) return false;
      ls.set(K_PROF, JSON.stringify(d.profile));
      if (d.run) ls.set(K_RUN, JSON.stringify(d.run)); else ls.del(K_RUN);
      ls.del(K_BAK);
      P.load();
      return true;
    },
  };
})();

/* NOVEM — interface : utilitaires, cartes, feuilles, popups */
(function () {
  const U = (N.UI = { run: null, busy: false, sel: [], notes: false, cur: -1, handEls: new Map(), cells: [], packSel: [] });
  const $ = (s, r) => (r || document).querySelector(s);
  U.$ = $;
  function h(spec, attrs, kids) {
    const parts = spec.split('.');
    const el = document.createElement(parts[0] || 'div');
    if (parts.length > 1) el.className = parts.slice(1).join(' ');
    if (attrs) for (const k in attrs) {
      const v = attrs[k];
      if (v == null || v === false) continue;
      if (k === 'on') for (const e in v) el.addEventListener(e, v[e]);
      else if (k === 'html') el.innerHTML = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'cls') el.className += ' ' + v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    if (kids != null) for (const c of [].concat(kids)) { if (c == null || c === false) continue; el.append(c.nodeType ? c : document.createTextNode(String(c))); }
    return el;
  }
  U.h = h;
  U.rich = (s) => String(s).replace(/<(c|m|x|g|k|i)>/g, '<span class="tx-$1">').replace(/<\/(c|m|x|g|k|i)>/g, '</span>');
  U.wait = (ms) => new Promise((r) => setTimeout(r, ms));
  U.S = () => N.Profile.data.settings;
  U.sfx = (n, k) => N.Audio.sfx(n, k);

  // ───── Toasts
  U.toast = function (text, kind) {
    const box = $('#toasts');
    const t = h('div.toast' + (kind ? '.' + kind : ''), { html: U.rich(text) });
    box.append(t);
    while (box.children.length > 3) box.firstChild.remove();
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 320); }, kind === 'long' || kind === 'ach' ? 3800 : 2300);
  };

  // ───── Feuilles et modales
  U.sheet = function (content, opts) {
    U.closeSheet(true);
    const layer = $('#layer');
    const scrim = h('div.scrim', { on: { click: () => U.closeSheet() } });
    const sh = h('div.sheet', { role: 'dialog' }, [h('div.grab'), content]);
    layer.append(scrim, sh);
    U._sheet = { scrim, sh, onClose: opts && opts.onClose };
    U.sfx('card');
    return sh;
  };
  U.closeSheet = function (instant) {
    const s = U._sheet;
    if (!s) return;
    U._sheet = null;
    if (instant) { s.sh.remove(); s.scrim.remove(); }
    else { s.sh.classList.add('out'); s.scrim.style.transition = 'opacity .2s'; s.scrim.style.opacity = 0; setTimeout(() => { s.sh.remove(); s.scrim.remove(); }, 200); }
    if (s.onClose) s.onClose();
  };
  U.modal = function (title, body, opts) {
    U.closeModal(true);
    const layer = $('#layer');
    const scrim = h('div.scrim', { on: { click: () => { if (!opts || !opts.sticky) U.closeModal(); } } });
    const head = h('div.mh', null, [h('h2', { text: title }), h('button.icon-btn', { 'aria-label': 'Fermer', html: N.icon('close'), on: { click: () => U.closeModal() } })]);
    const m = h('div.modal', { role: 'dialog' }, [head].concat(opts && opts.tabs ? [opts.tabs] : []).concat([body]));
    layer.append(scrim, m);
    U._modal = { scrim, m, onClose: opts && opts.onClose };
    return m;
  };
  U.closeModal = function (instant) {
    const s = U._modal;
    if (!s) return;
    U._modal = null;
    s.m.remove();
    s.scrim.remove();
    if (s.onClose && !instant) s.onClose();
  };
  U.confirm = function (title, text, yes, onYes) {
    const body = h('div.mb', null, [h('p', { html: U.rich(text) }), h('div.menu', { style: { width: '100%', flexDirection: 'row' } }, [
      h('button.btn.ghost', { text: 'Annuler', style: { flex: 1 }, on: { click: () => U.closeModal() } }),
      h('button.btn.red', { text: yes, style: { flex: 1 }, on: { click: () => { U.closeModal(); onYes(); } } }),
    ])]);
    U.modal(title, body);
  };
  U.overlayOpen = () => !!(U._sheet || U._modal || U._dialog);

  // ───── Popups flottants
  U.popAt = function (x, y, text, cls) {
    const p = h('div.pop.' + (cls || 'n'), { text });
    p.style.left = Math.max(30, Math.min(innerWidth - 30, x)) + 'px';
    p.style.top = Math.max(40, y) + 'px';
    $('#app').append(p);
    setTimeout(() => p.remove(), 800);
  };
  U.popEl = function (el, text, cls, dy) {
    if (!el) return;
    const r = el.getBoundingClientRect();
    U.popAt(r.left + r.width / 2, r.top + (dy != null ? dy : r.height * 0.15), text, cls);
  };

  // ───── Tuiles
  U.tileEl = function (t, o) {
    o = o || {};
    const cls = ['tile'];
    if (o.face) cls.push('face');
    else if (t.enh) cls.push(t.enh);
    if (t.ed && !o.face) cls.push('ed-' + t.ed);
    if (o.dead) cls.push('dead');
    const el = h('div.' + cls.join('.'));
    if (o.face) el.append(h('b', { text: '?' }));
    else if (t.enh === 'cam' && !o.digit) el.insertAdjacentHTML('beforeend', `<span class="star">${N.icon('spark4', 'width="100%" height="100%"')}</span>`);
    else el.append(h('b', { text: String(o.digit || t.d) }));
    if (t.seal && !o.face) el.append(h('i.seal.' + t.seal));
    if (o.uid != null) el.dataset.uid = o.uid;
    return el;
  };
  // court = version d'une ligne pour la main ; sinon description complète
  U.tileDesc = function (t, court) {
    const p = [];
    const txt = (def) => { const v = court ? def.s : def.d; return typeof v === 'function' ? v(t) : v; };
    if (t.enh && N.ENH[t.enh]) p.push('<k>' + N.ENH[t.enh].n + '</k> : ' + txt(N.ENH[t.enh]));
    if (t.seal && N.SEALS[t.seal]) p.push('<k>' + N.SEALS[t.seal].n + '</k> : ' + txt(N.SEALS[t.seal]));
    if (t.ed && N.EDS[t.ed]) p.push('<k>' + N.EDS[t.ed].n + '</k> : ' + txt(N.EDS[t.ed]));
    return p.join(court ? ' ' : '<br>');
  };

  // ───── Cartes
  U.talCard = function (s, o) {
    o = o || {};
    const d = N.TAL_BY[s.id];
    const el = h('div.card' + (s.ed ? '.ed-' + s.ed : ''), { 'data-uid': s.uid || '' });
    el.style.setProperty('--rc', N.RAR[d.r].col);
    el.innerHTML = `<div class="ic">${N.icon(d.icon)}</div><div class="nm">${N.esc(d.n)}</div>`;
    if (s.uid && !o.noval) {
      const L = N.talLive(U.run, s) || (d.v !== undefined ? N.talLive({ tals: [] }, s) : null);
      if (L && L.u !== 'g' && L.v > (L.u === 'x' ? 1 : 0)) el.append(h('span.val' + (L.u === 'x' ? '.x' : L.u === 'c' ? '.c' : ''), { text: L.u === 'x' ? '×' + N.fmtM(L.v) : '+' + N.fmt(L.v) }));
    }
    if (s.eternal) el.classList.add('etern');
    if (o.off) el.classList.add('off');
    return el;
  };
  U.consCard = function (c) {
    const def = N.CONS_BY[c.kind][c.id];
    const el = h('div.card.' + c.kind, { 'data-uid': c.uid || '' });
    if (c.kind === 'arc') el.innerHTML = `<div class="num">${def.mark || N.roman(def.num)}</div><div class="ic">${N.icon(def.icon)}</div><div class="nm">${N.esc(def.n)}</div>`;
    else el.innerHTML = `<div class="ic">${N.icon(def.icon)}</div><div class="nm">${N.esc(def.n)}</div>`;
    return el;
  };
  U.relicCard = function (id) {
    const d = N.RELIC_BY[id];
    const el = h('div.card.rel');
    el.innerHTML = `<div class="ic">${N.icon(d.icon || 'key')}</div>`;
    return el;
  };
  const PACKCOL = { arc: ['#c79a46', '#5a3510', '#ffe0a0'], ast: ['#2a6bd1', '#071a52', '#9fd3ff'], tui: ['#e4d6b2', '#6b5a2a', '#fff0bf'], tal: ['#3a48c8', '#100c4a', '#e9c46a'], ecl: ['#7a2a8a', '#14051f', '#ff6fae'] };
  U.packCard = function (id) {
    const d = N.PACK_BY[id];
    const col = PACKCOL[d.kind];
    const el = h('div.card.pack');
    el.style.setProperty('--pa', col[0]); el.style.setProperty('--pb', col[1]); el.style.setProperty('--pc', col[2]);
    const icon = { arc: 'cards', ast: 'planet', tui: 'box', tal: 'chest', ecl: 'eclipse' }[d.kind];
    const size = d.id.endsWith('_m') ? 'Méga' : d.id.endsWith('_j') ? 'Grand' : '';
    el.innerHTML = `<div class="tag">${size || '&nbsp;'}</div><div class="ic">${N.icon(icon)}</div><div class="nm">${N.esc(N.PACK_KIND[d.kind].n)}</div>`;
    return el;
  };
  U.anyCard = function (o) {
    if (o.type === 'tal') return U.talCard({ id: o.id, ed: o.ed });
    if (o.type === 'tui') return U.tileEl(o.tile);
    return U.consCard({ kind: o.type, id: o.id });
  };

  // Fiche descriptive (feuille) commune
  U.infoHead = function (cardEl, title, tags) {
    return h('div.head', null, [cardEl, h('div', null, [h('h2', { text: title })].concat(tags || []))]);
  };
  U.rarTag = (r) => { const t = h('span.rar', { text: N.RAR[r].n }); t.style.background = N.RAR[r].col; t.style.color = '#0b1146'; return t; };
  U.tag = (text, bg, fg) => { const t = h('span.rar', { text }); t.style.background = bg; t.style.color = fg || '#0b1146'; t.style.marginLeft = '6px'; return t; };
  U.talInfo = function (s) {
    const d = N.TAL_BY[s.id];
    const tags = [U.rarTag(d.r)];
    if (s.ed) tags.push(U.tag(N.EDS[s.ed].n, '#e9c46a'));
    if (s.eternal) tags.push(U.tag('Éternel', '#fff0bf'));
    const box = h('div');
    box.append(U.infoHead(U.talCard(s), d.n, tags));
    box.append(h('div.desc', { html: U.rich(N.talDesc(d, s)) + (s.ed ? '<br><span class="tx-i">Édition ' + N.EDS[s.ed].n + ' : </span>' + U.rich(N.EDS[s.ed].tal || N.EDS[s.ed].d) : '') }));
    // valeur réelle à l'instant, et total des multiplicateurs
    const run = U.run;
    if (run && (s.uid || run.phase === 'shop' || run.phase === 'pack')) {
      const L = N.talLive(run, s);
      const val = (x) => (x.u === 'x' ? '<x>×' + N.fmtM(x.v) + ' Mult</x>' : x.u === 'g' ? '<g>+$' + x.v + '</g>' : '<m>+' + N.fmt(x.v) + ' Mult</m>');
      if (L && !L.state) box.append(h('div.desc.live', { html: U.rich((s.uid ? 'En ce moment : ' : 'Avec ta partie actuelle : ') + val(L) + ' <i>(' + L.why + ')</i>') }));
      const T = s.uid && run.tals.includes(s) ? N.talTotal(run) : null;
      if (T && T.n > 1) box.append(h('div.desc.live', { html: U.rich('Tous tes talismans réunis : <x>×' + N.fmtM(Math.round(T.x * 10) / 10) + ' Mult</x> <i>(sans les bonus qui dépendent de ta main)</i>') }));
    }
    return box;
  };
  U.consInfo = function (c) {
    const d = N.CONS_BY[c.kind][c.id];
    const box = h('div');
    box.append(U.infoHead(U.consCard(c), d.n, [U.tag(N.CONS_NAME[c.kind], c.kind === 'arc' ? '#e3cf9f' : c.kind === 'ast' ? '#9fd3ff' : '#ff9fcc')]));
    box.append(h('div.desc', { html: U.rich(d.d) }));
    return box;
  };
  U.relicInfo = function (id) {
    const d = N.RELIC_BY[id];
    const box = h('div');
    box.append(U.infoHead(U.relicCard(id), d.n, [U.tag('Relique', '#e9c46a')]));
    box.append(h('div.desc', { html: U.rich(d.d) + (d.req ? '<br><span class="tx-i">Amélioration de ' + N.RELIC_BY[d.req].n + '.</span>' : '') }));
    return box;
  };
  U.packInfo = function (id) {
    const d = N.PACK_BY[id];
    const box = h('div');
    box.append(U.infoHead(U.packCard(id), d.n, [U.tag('Paquet', '#fff0bf')]));
    box.append(h('div.desc', { html: U.rich(N.PACK_KIND[d.kind].d + ' Choisis <k>' + d.pick + '</k> carte' + (d.pick > 1 ? 's' : '') + ' parmi <k>' + d.size + '</k>.') }));
    return box;
  };

  // ───── Compteur animé
  U.countTo = function (el, from, to, ms, fmt) {
    fmt = fmt || N.fmt;
    const t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / ms);
      const e = 1 - Math.pow(1 - k, 3);
      el.textContent = fmt(from + (to - from) * e);
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };

  U.applySettings = function () {
    const s = U.S();
    N.Audio.vol.music = s.music;
    N.Audio.vol.sfx = s.sfx;
    N.Audio.playback = s.playback;
    N.Audio.setSession();
    N.Audio.setVolumes();
    N.FX.setLevel(s.fx);
    N.FX.haptics = s.haptics;
  };
  U.save = function () { if (U.run && !U.run.lesson) N.Store.saveRun(U.run); };
})();

/* NOVEM — visages animés des Intelligences : écran cathodique dans un cadre en laiton */
(function () {
  const F = (N.Face = {});
  const EXPR = {
    neutre: { sy: 1, brow: 'flat', mouth: 'line' },
    moqueur: { sy: 0.62, brow: 'one', mouth: 'smirk' },
    colere: { sy: 0.8, brow: 'angry', mouth: 'frown', fx: 'anger' },
    surpris: { sy: 1.22, brow: 'up', mouth: 'o', fx: 'sweat' },
    triste: { sy: 0.75, brow: 'sad', mouth: 'sad', fx: 'tear' },
    rire: { sy: 1, happy: true, brow: 'up', mouth: 'laugh' },
    pensif: { sy: 0.9, brow: 'one', mouth: 'wavy', look: [-2.5, -2.5] },
  };
  F.EXPR = Object.keys(EXPR);
  const MOUTH = {
    line: 'M39 72 L61 72',
    smirk: 'M38 71 Q51 78 63 66',
    frown: 'M38 77 Q50 67 62 77',
    o: 'M44 71 a6 7 0 1 0 12 0 a6 7 0 1 0 -12 0 Z',
    sad: 'M39 76 Q50 70 61 76',
    laugh: 'M36 66 Q50 86 64 66 Z',
    wavy: 'M37 73 q3.25 -4 6.5 0 t6.5 0 t6.5 0 t6.5 0',
    talkA: 'M40 69 Q50 82 60 69 Q50 72 40 69 Z',
    talkB: 'M42 70.5 Q50 77 58 70.5 Q50 72 42 70.5 Z',
    talkC: 'M43 71 Q50 74 57 71',
  };
  const star = (cx, cy, r) => `M${cx} ${cy - r} Q${cx} ${cy} ${cx + r} ${cy} Q${cx} ${cy} ${cx} ${cy + r} Q${cx} ${cy} ${cx - r} ${cy} Q${cx} ${cy} ${cx} ${cy - r} Z`;
  const spin = (cx, cy, dur, rev) => `<animateTransform attributeName="transform" type="rotate" from="${rev ? 360 : 0} ${cx} ${cy}" to="${rev ? 0 : 360} ${cx} ${cy}" dur="${dur}s" repeatCount="indefinite"/>`;
  function gear(cx, cy, r, teeth) {
    let d = '';
    for (let i = 0; i < teeth * 2; i++) {
      const a0 = (Math.PI * i) / teeth, a1 = (Math.PI * (i + 1)) / teeth, rr = i % 2 ? r : r * 1.22;
      d += (i ? 'L' : 'M') + (cx + rr * Math.cos(a0)).toFixed(1) + ' ' + (cy + rr * Math.sin(a0)).toFixed(1) + 'L' + (cx + rr * Math.cos(a1)).toFixed(1) + ' ' + (cy + rr * Math.sin(a1)).toFixed(1);
    }
    return d + 'Z';
  }

  // ───── Décors autour du cadre (couche arrière / avant)
  function decoBack(P) {
    switch (P.deco) {
      case 'wings': {
        const w = '<path d="M2 44 C-14 34 -27 20 -27 4 C-16 14 -6 18 4 24 Z M-4 38 C-14 33 -20 27 -23 18 M-2 31 C-9 27 -14 22 -17 15" fill="#dcfff8" stroke="#64c7b4" stroke-width="2"/>';
        return w + `<g transform="translate(100 0) scale(-1 1)">${w}</g>`;
      }
      case 'rays': {
        let s = '<g>';
        for (let i = 0; i < 12; i++) {
          const a = (i * Math.PI) / 6, b = a + 0.16, c = a - 0.16;
          s += `<path d="M${(50 + 52 * Math.cos(b)).toFixed(1)} ${(50 + 52 * Math.sin(b)).toFixed(1)} L${(50 + 74 * Math.cos(a)).toFixed(1)} ${(50 + 74 * Math.sin(a)).toFixed(1)} L${(50 + 52 * Math.cos(c)).toFixed(1)} ${(50 + 52 * Math.sin(c)).toFixed(1)} Z" fill="#ffcf4a" opacity=".9"/>`;
        }
        return s + spin(50, 50, 40) + '</g>';
      }
      case 'crest': return '<path d="M50 4 C34 -24 66 -32 96 -14 C80 -16 68 -12 60 2 Z" fill="#ff5a4a" stroke="#8c1d12" stroke-width="2"/><path d="M50 4 C58 -10 72 -16 88 -14" fill="none" stroke="#ffb3a8" stroke-width="2"/>';
      case 'ring': return '<path d="M-22 40 A72 15 0 0 1 122 40" transform="rotate(-12 50 40)" fill="none" stroke="#ecd795" stroke-width="6" opacity=".9"/>';
      case 'constellation': {
        const pts = [[-18, 12], [-8, -14], [22, -24], [80, -22], [114, -6], [122, 32], [-22, 72], [118, 86], [96, 122], [8, 122]];
        let s = '<path d="M-18 12 L-8 -14 L22 -24 M80 -22 L114 -6 L122 32 M-22 72 L8 122 M118 86 L96 122" fill="none" stroke="#9fd3ff" stroke-width="1.2" opacity=".6"/>';
        for (const [x, y] of pts) s += `<path d="${star(x, y, 4)}" fill="#e6f6ff"/>`;
        return s;
      }
      case 'gears': return `<g><path d="${gear(-4, 16, 17, 10)}" fill="#6b5a2e" stroke="#e9c46a" stroke-width="2"/><circle cx="-4" cy="16" r="5" fill="#2a2210"/>${spin(-4, 16, 12)}</g><g><path d="${gear(106, 90, 13, 8)}" fill="#6b5a2e" stroke="#e9c46a" stroke-width="2"/><circle cx="106" cy="90" r="4" fill="#2a2210"/>${spin(106, 90, 9, true)}</g>`;
      default: return '';
    }
  }
  function decoFront(P) {
    switch (P.deco) {
      case 'crescent': return '<path d="M100 -8 a17 17 0 1 0 15 26 a13 13 0 1 1 -15 -26 Z" fill="#eaf4ff" stroke="#9fc4ee" stroke-width="1.5"/>';
      case 'pearls': {
        let s = '';
        for (let i = 0; i < 16; i++) { const a = (i * Math.PI) / 8; s += `<circle cx="${(50 + 55 * Math.cos(a)).toFixed(1)}" cy="${(50 + 55 * Math.sin(a)).toFixed(1)}" r="3.6" fill="#fff2f8" stroke="#d98bb0" stroke-width="1"/>`; }
        return s;
      }
      case 'laurel': {
        let b = '<path d="M14 104 C-8 90 -14 60 -6 36" fill="none" stroke="#b6d36b" stroke-width="2.5"/>';
        for (let i = 0; i < 5; i++) { const y = 98 - i * 14, x = 10 - i * 4; b += `<ellipse cx="${x - 5}" cy="${y}" rx="6" ry="2.6" transform="rotate(-30 ${x - 5} ${y})" fill="#cbe68a"/><ellipse cx="${x + 4}" cy="${y - 4}" rx="6" ry="2.6" transform="rotate(30 ${x + 4} ${y - 4})" fill="#a9cc5c"/>`; }
        return b + `<g transform="translate(100 0) scale(-1 1)">${b}</g><path d="M106 -10 L96 10 L104 10 L94 30 L114 4 L106 4 L112 -10 Z" fill="#ffe08a" stroke="#b9862a" stroke-width="1.5"/>`;
      }
      case 'ring': return '<path d="M-22 40 A72 15 0 0 0 122 40" transform="rotate(-12 50 40)" fill="none" stroke="#ecd795" stroke-width="5" opacity=".62"/>';
      default: return '';
    }
  }
  function screenBg(P) {
    if (P.deco === 'crescent') return '<g fill="currentColor" opacity=".12"><circle cx="22" cy="24" r="6"/><circle cx="78" cy="30" r="4"/><circle cx="70" cy="84" r="7"/><circle cx="18" cy="70" r="3"/></g>';
    if (P.deco === 'constellation') { let s = '<g fill="currentColor" opacity=".35">'; for (let i = 0; i < 14; i++) s += `<circle cx="${(i * 37) % 97 + 2}" cy="${(i * 53) % 95 + 3}" r="${0.6 + (i % 3) * 0.4}"/>`; return s + '</g>'; }
    if (P.deco === 'gears') return '<path d="M33.3 0 V100 M66.6 0 V100 M0 33.3 H100 M0 66.6 H100" stroke="currentColor" stroke-width="1" opacity=".16"/>';
    return '';
  }

  // ───── Yeux
  function eye(P, side, ex, api) {
    const t = P.eyes;
    if (api.blink && t !== 'stars') return '<path d="M-8 0 L8 0" class="ln"/>';
    if (ex.happy && t !== 'stars' && t !== 'rings') return '<path d="M-7.5 3 Q0 -6.5 7.5 3" class="ln"/>';
    const lx = api.look[0], ly = api.look[1];
    const pupil = (r, y) => `<circle r="${r}" cx="${lx}" cy="${(y || 0) + ly}" class="fl"/>`;
    switch (t) {
      case 'crescent':
        if (api.expr === 'surpris' || api.expr === 'colere') return '<circle r="6.5" class="ln"/>' + pupil(2.6);
        return '<path d="M-8 -1 Q0 7 8 -1" class="ln"/><path d="M' + 8 * side + ' -1 l' + 2.5 * side + ' -3" class="ln th"/>';
      case 'dot': return `<circle r="4.6" cx="${lx}" cy="${ly}" class="fl"/><circle r="1.5" cx="${lx + 1.5}" cy="${ly - 1.5}" fill="#032420"/>`;
      case 'lash': return '<path d="M-9 0 Q0 -8 9 0 Q0 8 -9 0 Z" class="ln"/>' + pupil(3) + `<path d="M${6 * side} -5 l${2.5 * side} -4 M${1 * side} -6.5 l${1 * side} -4.5 M${-4 * side} -6 l${-0.5 * side} -4" class="ln th"/>`;
      case 'sun': { let s = '<circle r="5.5" class="ln"/>' + pupil(2.2); for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4; s += `<path d="M${(8 * Math.cos(a)).toFixed(1)} ${(8 * Math.sin(a)).toFixed(1)} L${(11 * Math.cos(a)).toFixed(1)} ${(11 * Math.sin(a)).toFixed(1)}" class="ln th"/>`; } return s; }
      case 'slit':
        if (api.expr === 'surpris' || api.expr === 'triste') return '<circle r="6.5" class="ln"/>' + pupil(2.5);
        return side < 0 ? '<path d="M-9 -3 L9 2 L9 5.5 L-9 0.5 Z" class="fl"/>' : '<path d="M9 -3 L-9 2 L-9 5.5 L9 0.5 Z" class="fl"/>';
      case 'wide': return '<ellipse rx="8.5" ry="10" class="ln"/>' + pupil(4);
      case 'tired': return '<path d="M-8.5 0 A8.5 8.5 0 0 0 8.5 0 Z" class="ln"/>' + pupil(2.4, 3.5) + '<path d="M-6 12 Q0 14 6 12" class="ln th"/>';
      case 'rings': return `<circle r="9.5" class="ln th"/><g><circle r="6" class="ln th" stroke-dasharray="3 3"/>${spin(0, 0, side < 0 ? 5 : 7, side > 0)}</g>` + pupil(2.6);
      case 'stars': {
        const k = api.blink ? 0.3 : 1;
        return `<path d="${star(-3 * side, -2, 5 * k)}" class="fl"/><path d="${star(5 * side, 4, 3.2 * k)}" class="fl"/><path d="${star(-4 * side, 8, 2.2 * k)}" class="fl"/>`;
      }
      default: return '<circle r="7" class="ln"/>' + pupil(3);
    }
  }
  function brow(P, side, ex) {
    if (!P.brows) return '';
    let a = 0, dy = 0;
    if (ex.brow === 'angry') a = 18 * -side;
    else if (ex.brow === 'sad') a = -16 * -side;
    else if (ex.brow === 'up') dy = -4;
    else if (ex.brow === 'one' && side < 0) { dy = -5; a = 8; }
    const cx = side < 0 ? 35 : 65;
    return `<path d="M-8 0 L8 0" class="ln th" transform="translate(${cx} ${31 + dy}) rotate(${a})"/>`;
  }
  function mouth(P, ex, api) {
    if (P.mouth === 'grille') {
      let s = '<rect x="35" y="66" width="30" height="11" rx="2" class="ln th"/>';
      for (let i = 0; i < 6; i++) { const on = api.talking ? Math.random() < 0.55 : ex.mouth === 'laugh' || ex.mouth === 'o'; s += `<path d="M${39.5 + i * 4.2} 68.5 V74.5" class="ln th" opacity="${on ? 1 : 0.25}"/>`; }
      return s;
    }
    if (P.mouth === 'dots') {
      const curve = { smirk: -3, laugh: -5, frown: 4, sad: 3, o: 0, wavy: 0, line: 0 }[ex.mouth] || 0;
      let s = '';
      for (let i = 0; i < 5; i++) {
        const x = 38 + i * 6, k = (i - 2) / 2;
        const r = api.talking ? 1 + Math.random() * 2.4 : 1.9;
        s += `<circle cx="${x}" cy="${(72 - curve * (1 - k * k)).toFixed(1)}" r="${r.toFixed(1)}" class="fl"/>`;
      }
      return s;
    }
    const d = api.talking ? MOUTH[['talkA', 'talkB', 'talkC'][api.tf % 3]] : MOUTH[ex.mouth] || MOUTH.line;
    const filled = api.talking ? api.tf % 3 !== 2 : ex.mouth === 'laugh' || ex.mouth === 'o';
    return `<path d="${d}" class="ln${filled ? ' mf' : ''}"/>`;
  }
  function fx(ex) {
    if (ex.fx === 'anger') return '<path d="M72 20 q3 0 3 -3 M82 20 q-3 0 -3 -3 M72 25 q3 0 3 3 M82 25 q-3 0 -3 3" class="ln th"/>';
    if (ex.fx === 'sweat') return '<path d="M82 20 q-4.5 7 0 9 q4.5 -2 0 -9 Z" class="fl" opacity=".85"/>';
    if (ex.fx === 'tear') return '<path d="M33 56 q-3.5 6.5 0 8.5 q3.5 -2 0 -8.5 Z" class="fl" opacity=".85"/>';
    return '';
  }

  function render(api) {
    const P = api.P, ex = EXPR[api.expr] || EXPR.neutre, s = api.svg;
    const look = api.talking ? [0, 0] : ex.look || api.look0;
    api.look = look;
    const sy = api.blink ? 1 : ex.sy;
    let eyes = '';
    for (const side of [-1, 1]) eyes += `<g transform="translate(${side < 0 ? 35 : 65} 45) scale(1 ${sy})">${eye(P, side, ex, api)}</g>`;
    if (P.eyes === 'stars') eyes += `<path d="${star(50, 26, 3.4)}" class="fl" opacity=".9"/>`;
    s.querySelector('.eyes').innerHTML = eyes;
    s.querySelector('.brows').innerHTML = brow(P, -1, ex) + brow(P, 1, ex);
    s.querySelector('.mouth').innerHTML = mouth(P, ex, api);
    s.querySelector('.fxl').innerHTML = fx(ex);
  }

  const live = new Set();
  F.make = function (who, size) {
    const P = typeof who === 'string' ? N.INTEL_BY[who] : who;
    const el = document.createElement('div');
    el.className = 'face ' + P.shape;
    el.style.setProperty('--fc', P.col);
    el.style.setProperty('--sc', P.scr);
    if (size) el.style.setProperty('--fs', typeof size === 'number' ? size + 'px' : size);
    el.innerHTML = `<svg class="dk back" viewBox="-30 -30 160 160" aria-hidden="true">${decoBack(P)}</svg><div class="bz"><div class="scr"><svg class="fc" viewBox="0 0 100 100" aria-hidden="true">${screenBg(P)}<g class="eyes"></g><g class="brows"></g><g class="mouth"></g><g class="fxl"></g></svg></div></div><svg class="dk front" viewBox="-30 -30 160 160" aria-hidden="true">${decoFront(P)}</svg>`;
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', P.n + ', ' + P.t);
    const api = { el, P, svg: el.querySelector('svg.fc'), expr: P.idle, talking: false, blink: false, tf: 0, look0: [0, 0], look: [0, 0], born: Date.now() };
    api.set = (e) => { api.expr = EXPR[e] ? e : P.idle; render(api); };
    api.react = (e, ms) => { api.set(e); clearTimeout(api.rt); api.rt = setTimeout(() => { if (!api.talking) api.set(P.idle); }, ms || 1800); };
    api.talk = (on) => {
      api.talking = !!on;
      clearInterval(api.mt);
      if (on) api.mt = setInterval(() => { api.tf = (api.tf + 1 + Math.floor(Math.random() * 2)) % 3; render(api); }, 95);
      render(api);
    };
    api.glitch = () => { el.classList.remove('glitch'); void el.offsetWidth; el.classList.add('glitch'); setTimeout(() => el.classList.remove('glitch'), 700); };
    api.off = () => { api.talk(false); api.set('triste'); el.classList.add('off'); };
    api.on = () => el.classList.remove('off');
    api.destroy = () => { clearInterval(api.mt); clearTimeout(api.bt); clearTimeout(api.rt); live.delete(api); el.remove(); };
    const blinkLoop = () => {
      api.bt = setTimeout(() => {
        if (!el.isConnected && Date.now() - api.born > 3000) { clearInterval(api.mt); live.delete(api); return; }
        if (!el.classList.contains('off')) {
          api.blink = true; render(api);
          setTimeout(() => { api.blink = false; if (Math.random() < 0.35) api.look0 = [Math.round((Math.random() - 0.5) * 5), Math.round((Math.random() - 0.5) * 3)]; render(api); }, 120);
        }
        blinkLoop();
      }, 2200 + Math.random() * 3200);
    };
    blinkLoop();
    live.add(api);
    render(api);
    return api;
  };
})();

/* NOVEM — écran de partie : HUD, barre des talismans, grille, main, saisie tactile */
(function () {
  const U = N.UI, h = U.h, E = N.E, S = N.Sudoku;
  const R = (U.R = {});

  U.buildRun = function () {
    const stage = document.getElementById('stage');
    if (U.dropHudFace) U.dropHudFace();
    stage.innerHTML = '';
    R.badgeIco = h('div.ico');
    R.badgeT1 = h('div.t1');
    R.badgeT2 = h('div.t2');
    R.badge = h('div.blindbadge', { on: { click: () => U.openBlindInfo() } }, [R.badgeIco, h('div', { style: { minWidth: 0 } }, [R.badgeT1, R.badgeT2])]);
    R.cashV = h('span.v', { text: '$0' });
    R.cash = h('div.hudbox.cash', null, [h('span.k', { text: 'Argent' }), R.cashV]);
    R.menuBtn = h('button.icon-btn.menu-btn', { 'aria-label': 'Menu', html: N.icon('menu'), on: { click: () => U.openPause() } });
    R.score = h('span.sc', { text: '0' });
    R.prog = h('div.prog', null, h('i'));
    R.target = h('span.tg', { html: 'Objectif <b>0</b>' });
    R.ctrP = h('span.ctr.p', { title: 'Mains' });
    R.ctrD = h('span.ctr.d', { title: 'Défausses' });
    R.scorebar = h('div.scorebar', null, [R.score, R.prog, R.target, h('div.counters', null, [R.ctrP, R.ctrD])]);
    R.curse = h('div.curse-side');
    const stop = () => h('button.btn.ghost.small.extstop', { text: 'Arrêter', on: { click: (e) => { e.stopPropagation(); U.stopExt(); } } });
    R.fig2 = h('div.figname.idle');
    R.figPic2 = h('span.figpic');
    R.cm2C = h('span.c', { text: '0' }); R.cm2M = h('span.m', { text: '0' });
    R.figside = h('div.figside', { title: 'Voir toutes les figures', on: { click: () => U.openFigures(U.curFig) } }, [h('div.figrow', null, [R.figPic2, R.fig2]), h('div.cm', null, [R.cm2C, h('span.x', { text: '×' }), R.cm2M]), stop(), h('div.fighint', { text: 'Touche pour voir toutes les figures' })]);
    R.hud = h('div.hud', null, [R.badge, R.cash, R.menuBtn, R.scorebar, R.curse, R.figside]);
    R.tals = h('div.tals');
    R.conss = h('div.conss');
    R.tbar = h('div.tbar', null, [R.tals, R.conss]);
    R.main = h('div.main');
    R.bottom = h('div.bottom');
    R.root = h('section.screen.run' + (U.run && U.run.lesson ? '.lessonmode' : ''), { id: 'run' }, [R.hud, R.tbar, R.main, R.bottom]);
    if (R.lesson) R.lesson = null;
    stage.append(R.root);
    U.mainMode = null;
    U.bottomMode = null;
    if (U._ro) U._ro.disconnect();
    if (window.ResizeObserver) {
      let raf = 0;
      U._ro = new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(U.layout); });
      U._ro.observe(R.root);
    }
  };

  // ───── Mise en page adaptative
  U.layout = function () {
    if (!R.root || !U.run) return;
    const run = U.run, W = innerWidth, H = innerHeight;
    const wide = W >= 720 && W / H > 1.08;
    R.root.classList.toggle('wide', wide);
    const p = E.params(run);
    const nT = Math.max(p.tal, run.tals.length), nC = Math.max(p.cons, run.cons.length);
    const tw = R.tbar.clientWidth || W - 16;
    const cw = Math.max(36, Math.min(wide ? 80 : 68, Math.floor((tw - 26 - (nT + nC) * 5) / (nT + nC))));
    R.root.style.setProperty('--cw', cw + 'px');
    const bw = R.bottom.clientWidth || (wide ? W - 340 : W - 16);
    const n = Math.max(E.handSize(run), run.B ? run.B.hand.length : 0, run.pack && run.pack.hand ? run.pack.hand.length : 0, 7);
    const gap = n > 9 ? 3 : 5;
    const ts = Math.max(30, Math.min(W >= 700 ? 70 : 58, Math.floor((bw - (n - 1) * gap) / n)));
    R.root.style.setProperty('--ts', ts + 'px');
    R.root.style.setProperty('--hg', gap + 'px');
    if (U.mainMode === 'board') {
      const mw = R.main.clientWidth, mh = R.main.clientHeight - (wide ? 4 : 48);
      let bs = Math.floor(Math.min(mw, mh, 760) / 9) * 9;
      bs = Math.max(180, bs);
      R.root.style.setProperty('--bs', bs + 'px');
      R.root.style.setProperty('--cell', bs / 9 + 'px');
    }
    const sw = Math.max(60, Math.min(wide ? 100 : 84, Math.floor((Math.min(640, R.main.clientWidth || W) - 60) / 4)));
    R.root.style.setProperty('--sw', sw + 'px');
    R.root.style.setProperty('--pw', Math.max(64, Math.min(104, Math.floor((Math.min(640, W) - 70) / 4))) + 'px');
  };

  // ───── Rafraîchissement global
  U.refresh = function () {
    if (!U.run || !R.root) return;
    U.paintHud();
    U.paintTbar();
    U.paintMain();
    U.paintBottom();
    U.layout();
    if (U.mainMode === 'board') { U.paintBoard(); U.paintPreview(); }
  };

  U.paintHud = function () {
    const run = U.run, B = run.B;
    const bi = Math.min(run.bi, 2);
    const bl = run.blinds[bi];
    let col = '#2a3fb8', icon = 'spark4', t1, t2;
    const sph = E.sphereName(run.ante);
    if (run.phase === 'shop' || run.phase === 'pack' && run.pack && run.pack.ret === 'shop') { t1 = 'Bazar céleste'; t2 = 'Sphère ' + run.ante + ' · ' + sph; col = '#11606a'; icon = 'shop'; }
    else if (run.phase === 'select' || (run.phase === 'pack' && run.pack && run.pack.ret === 'select')) { t1 = 'Choisis ton épreuve'; t2 = 'Sphère ' + run.ante + ' · ' + sph; icon = 'spheres'; }
    else {
      t1 = E.blindName(run, run.bi);
      t2 = 'Sphère ' + run.ante + ' · ' + sph;
      if (bl.kind === 'boss') { const b = N.BOSS_BY[bl.boss]; col = b.col; icon = b.icon; } else if (bl.kind === 'big') { col = '#b98a2e'; icon = 'star5'; } else { icon = 'spark4'; }
    }
    const showFace = !run.lesson && (['select', 'blind', 'cash', 'over', 'won'].includes(run.phase) || (run.phase === 'pack' && run.pack && run.pack.ret === 'select'));
    if (showFace) {
      const P = U.intel();
      R.badgeIco.className = 'ico fslot';
      R.badgeIco.style.background = '';
      U.mountHudFace(R.badgeIco, P);
      if (window.innerWidth >= 420 || R.root.classList.contains('wide')) t2 = P.n + ' · ' + t2;
    } else {
      if (U.hudFace) U.dropHudFace();
      R.badgeIco.className = 'ico';
      R.badgeIco.style.background = col;
      R.badgeIco.innerHTML = N.icon(icon);
    }
    R.badgeT1.textContent = t1;
    R.badgeT2.textContent = t2;
    R.cashV.textContent = '$' + run.money;
    if (B && (run.phase === 'blind' || run.phase === 'cash' || run.phase === 'over')) {
      R.scorebar.style.display = '';
      R.score.textContent = N.fmt(B.score);
      R.target.innerHTML = 'Objectif <b>' + N.fmt(B.target) + '</b>';
      const k = Math.min(1, B.score / B.target);
      R.prog.firstChild.style.width = (k * 100).toFixed(1) + '%';
      R.prog.classList.toggle('done', k >= 1);
      R.ctrP.innerHTML = N.icon('play') + B.plays;
      R.ctrD.innerHTML = N.icon('discard') + B.discards;
    } else {
      R.scorebar.style.display = run.phase === 'shop' || run.phase === 'select' || run.phase === 'pack' ? 'none' : '';
    }
    // v1.5 : prolongation, la barre de score devient l'avancement de la grille
    const ext = B && B.ext && run.phase === 'blind' ? B.ext : null;
    R.root.classList.toggle('ext', !!ext);
    if (ext) {
      const left = E.emptyCells(run);
      R.badgeT1.textContent = 'Finir la grille';
      R.score.textContent = ext.from - left + '/' + ext.from;
      R.target.innerHTML = '<b>' + left + '</b> case' + (left > 1 ? 's' : '') + ' à remplir';
      R.prog.firstChild.style.width = ((100 * (ext.from - left)) / ext.from).toFixed(1) + '%';
      R.prog.classList.remove('done');
    }
    const boss = E.boss(run);
    if (B && B.boss) {
      const b = N.BOSS_BY[B.boss];
      R.curse.innerHTML = '<b class="tx-k">' + N.esc(b.n) + '</b> — ' + U.rich(b.d) + (boss ? '' : ' <span class="tx-i">(désactivé)</span>');
      R.curse.style.visibility = '';
    } else R.curse.style.visibility = 'hidden';
    R.figside.style.visibility = run.phase === 'blind' || run.phase === 'cash' ? '' : 'hidden';
  };

  U.paintTbar = function () {
    const run = U.run, p = E.params(run);
    R.tals.innerHTML = '';
    run.tals.forEach((s, i) => {
      const c = U.talCard(s, { off: E.talOff(run, s) });
      c.addEventListener('click', () => U.openTal(s.uid));
      R.tals.append(c);
    });
    for (let i = run.tals.length; i < p.tal; i++) R.tals.append(h('div.slot'));
    R.tals.append(h('span.slotlbl', { text: run.tals.length + '/' + p.tal }));
    R.conss.innerHTML = '';
    run.cons.forEach((c) => {
      const el = U.consCard(c);
      el.addEventListener('click', () => U.openCons(c.uid));
      R.conss.append(el);
    });
    for (let i = run.cons.length; i < p.cons; i++) R.conss.append(h('div.slot'));
    R.conss.append(h('span.slotlbl', { text: run.cons.length + '/' + p.cons }));
  };

  U.paintMain = function () {
    const run = U.run, ph = run.phase;
    let mode = ph === 'blind' || ph === 'over' || ph === 'won' && run.B ? 'board' : ph;
    if (ph === 'cash') mode = 'cash';
    if (ph === 'won' && !run.B) mode = 'cash';
    if (mode !== U.mainMode) {
      U.mainMode = mode;
      R.main.innerHTML = '';
      if (mode === 'board') U.buildBoard();
      else if (mode === 'select') U.renderSelect(R.main);
      else if (mode === 'shop') U.renderShop(R.main);
      else if (mode === 'pack') U.renderPack(R.main);
      else if (mode === 'cash') U.renderCash(R.main);
    } else if (mode === 'select') U.renderSelect(R.main);
    else if (mode === 'shop') U.renderShop(R.main);
    else if (mode === 'pack') U.renderPack(R.main);
  };

  // ───── Grille
  U.buildBoard = function () {
    R.figname = h('div.figname.idle', { text: '' });
    R.figPic = h('span.figpic');
    R.figC = h('span.c', { text: '0' });
    R.figM = h('span.m', { text: '0' });
    R.figbar = h('div.figbar', null, [h('button.figbtn', { 'aria-label': 'Voir toutes les figures', on: { click: () => U.openFigures(U.curFig) } }, [R.figPic, R.figname]), h('div.cm', null, [R.figC, h('span.x', { text: '×' }), R.figM]), h('button.btn.ghost.small.extstop', { text: 'Arrêter', on: { click: () => U.stopExt() } })]);
    R.board = h('div.board');
    U.cells = [];
    for (let i = 0; i < 81; i++) {
      const c = h('div.cell', { 'data-i': i });
      if (S.COL[i] === 2 || S.COL[i] === 5) c.classList.add('br');
      if (S.ROW[i] === 2 || S.ROW[i] === 5) c.classList.add('bb');
      c._sig = '';
      U.cells.push(c);
      R.board.append(c);
    }
    R.board.addEventListener('click', (e) => {
      if (U.animating) { U.fast = true; return; }
      const c = e.target.closest('.cell');
      if (c) U.onCell(+c.dataset.i);
    });
    R.boardWrap = h('div.board-wrap', null, [R.board]);
    R.main.append(R.figbar, R.boardWrap);
  };

  U.selDigit = function () {
    const run = U.run, B = run.B;
    if (U.notes && U.cur >= 0) { const v = B.grid.val[U.cur]; return v && !B.grid.hid[U.cur] ? v : 0; }
    const last = U.sel[U.sel.length - 1];
    if (last) {
      const t = E.tile(run, last);
      if (t && t.enh !== 'cam' && !E.isFace(run, last)) return t.d;
      return 0;
    }
    return U.hlDigit || 0;
  };

  U.paintBoard = function () {
    const run = U.run, B = run.B;
    if (!B || !U.cells.length) return;
    const g = B.grid, st = U.S();
    const pend = new Map(B.pend.map((x) => [x.cell, x]));
    const vis = new Array(81);
    for (let i = 0; i < 81; i++) vis[i] = g.hid[i] ? 0 : g.val[i] || (pend.has(i) ? pend.get(i).d : 0);
    const d = U.selDigit();
    const last = !U.notes && run.phase === 'blind' ? U.sel[U.sel.length - 1] : 0;
    const stackUid = last && !E.isFace(run, last) && E.canStack(run, last) ? last : 0;
    const noAuto = E.boss(run) === 'linceul';
    const cand = st.autoNotes && !noAuto ? S.candidates(vis) : null;
    let blocked = null;
    if (d && st.assist) {
      blocked = new Array(81).fill(false);
      for (let i = 0; i < 81; i++) if (vis[i] === d) for (const p of S.PEERS[i]) blocked[p] = true;
    }
    for (let i = 0; i < 81; i++) {
      const c = U.cells[i];
      const px = pend.get(i);
      const own = g.own[i] ? E.tile(run, g.own[i]) : null;
      let kind, sig, html = null, node = null;
      if (px) { const t = E.tile(run, px.uid); kind = 'pend'; sig = 'p' + px.d + (t ? t.enh + t.seal + t.ed : ''); node = () => U.tileEl(t || { d: px.d }, { digit: px.d }); }
      else if (g.val[i] && g.hid[i]) { kind = 'hid'; sig = 'h'; html = '<span class="dg">?</span>'; }
      else if (g.val[i] && own) { kind = 'mine'; sig = 'o' + g.val[i] + own.enh + own.seal + own.ed; node = () => U.tileEl(own, { digit: g.val[i] }); }
      else if (g.val[i]) { kind = g.rev[i] ? 'rev' : 'giv'; sig = kind + g.val[i]; html = '<span class="dg">' + g.val[i] + '</span>'; }
      else {
        kind = 'empty';
        let m = g.notes[i], auto = false;
        if (!m && cand) { m = cand[i]; auto = true; }
        sig = 'e' + m + (auto ? 'a' : '');
        if (m) { let s = '<div class="notes' + (auto ? ' auto' : '') + '">'; for (let k = 1; k <= 9; k++) s += '<span>' + (m & (1 << (k - 1)) ? k : '') + '</span>'; html = s + '</div>'; }
        else html = '';
      }
      if (c._sig !== sig) {
        c._sig = sig;
        c.innerHTML = '';
        if (node) c.append(node()); else c.innerHTML = html;
        c.classList.toggle('pend', kind === 'pend');
        c.classList.toggle('giv', kind === 'giv');
        c.classList.toggle('rev', kind === 'rev');
        c.classList.toggle('hid', kind === 'hid');
        c.classList.toggle('mine', kind === 'mine');
      }
      c.classList.toggle('same', !!d && vis[i] === d);
      c.classList.toggle('stk', !!stackUid && E.canStackAt(run, stackUid, i));
      c.classList.toggle('dimc', !!blocked && !vis[i] && blocked[i]);
      c.classList.toggle('cur', U.notes && U.cur === i);
      c.classList.toggle('goal', !!(run.lesson && run.lesson.goal && run.lesson.goal.has(i) && !run.lesson.done));
    }
  };

  // ───── Aperçu de la figure
  U.setFig = function (name, lvl, C, M, idle, fk) {
    U.curFig = idle ? null : fk || U.curFig;
    const pic = idle || !fk ? (idle ? '<span class="figi">' + N.icon('info') + '</span>' : null) : N.figPicto(fk, 26);
    for (const p of [R.figPic, R.figPic2]) if (p && pic != null) p.innerHTML = pic;
    for (const [fn, c, m] of [[R.figname, R.figC, R.figM], [R.fig2, R.cm2C, R.cm2M]]) {
      if (!fn) continue;
      fn.classList.toggle('idle', !!idle);
      fn.innerHTML = idle ? name : N.esc(name) + (lvl ? '<small>niv. ' + lvl + '</small>' : '');
      if (C != null) c.textContent = N.fmt(C);
      if (M != null) m.textContent = N.fmtM(M);
    }
  };
  U.bump = function (which) {
    for (const el of which === 'c' ? [R.figC, R.cm2C] : [R.figM, R.cm2M]) {
      if (!el) continue;
      el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
      clearTimeout(el._bt);
      el._bt = setTimeout(() => el.classList.remove('bump'), 90);
    }
  };
  U.paintPreview = function () {
    const run = U.run, B = run.B;
    if (!B || run.phase !== 'blind') return;
    const mx = E.maxPlace(run);
    if (B.ext) {
      const n = B.pend.length, all = n === E.emptyCells(run);
      U.setFig(all ? 'Plénitude !' : n ? n + ' tuile' + (n > 1 ? 's' : '') + ' sur ' + mx : 'Pose ' + mx + ' tuiles par main', 0, 0, 0, !all, 'ple');
      U.cells.forEach((c) => { c.classList.toggle('will', all); c.classList.remove('accw', 'alw'); });
      return;
    }
    const pv = E.preview(run);
    if (pv) U.setFig(N.figLabel(pv.fk, pv.accD) + ' (' + B.pend.length + '/' + mx + ')', pv.lvl, pv.C, pv.M, false, pv.fk);
    else U.setFig('Pose jusqu’à ' + mx + ' tuiles', 0, 0, 0, true);
    // cases dorées : tout ce que le coup en préparation va compléter ; anneau : les tuiles de l'accord (Trio et plus)
    const will = new Set();
    const acc = (pv && pv.accCells) || new Set();
    const al = new Set(); // carrés déjà pleins qui participent à une Grande ligne, une Diagonale ou Quatre coins
    if (pv && pv.align) pv.align.forEach((b) => S.UNITS[18 + b].forEach((i) => al.add(i)));
    if (pv) {
      if (pv.full) for (let i = 0; i < 81; i++) will.add(i);
      else pv.units.forEach((u) => S.UNITS[u].forEach((i) => will.add(i)));
    }
    for (let i = 0; i < 81; i++) if (U.cells[i]) { U.cells[i].classList.toggle('will', will.has(i)); U.cells[i].classList.toggle('accw', acc.has(i)); U.cells[i].classList.toggle('alw', al.has(i)); }
  };

  // ───── Main du joueur
  U.paintBottom = function () {
    const run = U.run, ph = run.phase;
    let mode = ph === 'blind' ? (U.notes ? 'notes' : 'hand') : ph === 'pack' && run.pack && run.pack.hand ? 'packhand' : 'none';
    if (mode !== U.bottomMode) {
      U.bottomMode = mode;
      R.bottom.innerHTML = '';
      U.handEls = new Map();
      if (mode === 'hand') {
        R.hand = h('div.hand');
        R.btnDisc = h('button.btn.blue', { on: { click: () => U.doDiscard() } }, ['Défausser', R.discBadge = h('span.badge')]);
        R.btnNotes = h('button.icon-btn', { 'aria-label': 'Notes', html: N.icon('pencil'), on: { click: () => U.toggleNotes() } });
        R.btnInfo = h('button.deckbtn', { 'aria-label': 'Mes tuiles', title: 'Mes tuiles', on: { click: () => U.openTiles() } });
        R.btnPlay = h('button.btn.red', { on: { click: () => U.doPlay() } }, ['Jouer', R.playBadge = h('span.badge')]);
        R.actions = h('div.actions', null, [R.btnDisc, R.btnNotes, R.btnInfo, R.btnPlay]);
        // v1.4.1 : la description de la tuile choisie s'affiche sur sa propre ligne, entre la main et les boutons.
        // Elle ne recouvre plus le bas de la grille et sépare les tuiles des boutons Jouer / Défausser (moins de touchers ratés).
        R.hinfo = h('div.hinfo');
        R.bottom.append(R.hand, R.hinfo, R.actions);
      } else if (mode === 'notes') {
        R.hand = null;
        R.hinfo = null;
        const kp = h('div.keypad');
        for (let k = 1; k <= 9; k++) kp.append(h('button', { text: String(k), 'data-k': k, on: { click: () => U.noteKey(k) } }));
        R.keypad = kp;
        const noAuto = E.boss(run) === 'linceul';
        R.bottom.append(kp, h('div.keypad-x', null, [
          h('button.btn.small.ghost' + (noAuto ? '.off' : ''), { text: 'Remplir', on: { click: () => U.noteAuto() } }),
          h('button.btn.small.ghost', { text: 'Effacer', on: { click: () => U.noteClear() } }),
          h('button.btn.small.gold', { text: 'Terminer', on: { click: () => U.toggleNotes() } }),
        ]));
      } else if (mode === 'packhand') {
        R.hand = h('div.hand.packhand');
        R.hinfo = h('div.hinfo');
        R.bottom.append(h('div.hint', { text: 'Sélectionne les tuiles visées par la carte, puis touche la carte.' }), R.hand, R.hinfo);
      }
    }
    if (mode === 'hand' || mode === 'packhand') U.paintHand();
    if (mode === 'notes') U.paintKeypad();
    if (mode === 'hand') U.paintActions();
  };

  U.paintActions = function () {
    const run = U.run, B = run.B;
    if (!B || !R.btnPlay) return;
    R.playBadge.textContent = B.plays;
    R.discBadge.textContent = B.discards;
    R.btnPlay.classList.toggle('off', !B.pend.length);
    const allDead = U.sel.length && U.sel.every((u) => E.isDead(run, u));
    R.btnDisc.classList.toggle('off', !U.sel.length || (B.discards <= 0 && !allDead));
    R.btnInfo.innerHTML = N.icon('bag') + '<span>' + B.draw.length + '</span><small>Tuiles</small>';
  };

  U.handPool = function () { const run = U.run; return run.phase === 'pack' && run.pack ? run.pack.hand || [] : run.B ? run.B.hand : []; };
  U.paintHand = function () {
    const run = U.run, wrap = R.hand;
    if (!wrap) return;
    const pool = U.handPool();
    U.sel = U.sel.filter((u) => pool.includes(u));
    for (const [uid, el] of U.handEls) if (!pool.includes(uid)) { el.remove(); U.handEls.delete(uid); }
    pool.forEach((uid, idx) => {
      let el = U.handEls.get(uid);
      const t = E.tile(run, uid);
      if (!t) return;
      const face = run.phase === 'blind' && E.isFace(run, uid);
      const dead = run.phase === 'blind' && E.isDead(run, uid) && !E.canStack(run, uid);
      const sig = [t.d, t.enh, t.seal, t.ed, face, dead].join('|');
      if (!el || el._sig !== sig) {
        const n = U.tileEl(t, { face, dead, uid });
        n._sig = sig;
        bindTile(n, uid);
        if (el) el.replaceWith(n); else n.classList.add('enter');
        el = n;
        U.handEls.set(uid, el);
      }
      el.classList.toggle('sel', U.sel.includes(uid));
      if (wrap.children[idx] !== el) wrap.insertBefore(el, wrap.children[idx] || null);
    });
    let info = wrap.querySelector('.hand-info');
    const last = U.sel[U.sel.length - 1];
    const t = last && E.tile(run, last);
    let txt = '';
    if (t && !(run.phase === 'blind' && E.isFace(run, last))) {
      txt = U.tileDesc(t, true);
      if (run.phase === 'blind' && E.canStack(run, last)) txt = (txt ? txt + ' ' : '') + '<k>Empilable</k> : pose-la sur un ' + t.d + ' de la grille' + (E.isDead(run, last) ? ', ou défausse-la gratuitement.' : '.');
      else if (run.phase === 'blind' && E.isDead(run, last)) txt = (txt ? txt + ' ' : '') + '<k>Tuile morte</k> : plus de case pour ce chiffre, sa défausse est gratuite.';
    }
    if (R.hinfo) { if (info) info.remove(); U.setHinfo(txt); }
    else if (txt) { if (!info) { info = h('div.hand-info'); wrap.append(info); } info.innerHTML = U.rich(txt); }
    else if (info) info.remove();
  };

  // Ligne d'information sous la main : texte complet sur deux lignes au plus, la police rétrécit si besoin
  // (deux lignes ; si le texte est vraiment long, la police baisse un peu, puis une troisième ligne s'ouvre)
  U.setHinfo = function (txt) {
    const el = R.hinfo;
    if (!el) return;
    el.innerHTML = txt ? '<span>' + U.rich(txt) + '</span>' : '';
    el.classList.toggle('on', !!txt);
    el.classList.remove('l3');
    el.style.fontSize = '';
    if (!txt) return;
    const sp = el.firstChild;
    const base = parseFloat(getComputedStyle(el).fontSize) || 12.5;
    const lh = parseFloat(getComputedStyle(el).lineHeight) || base * 1.24;
    const lines = () => Math.round(sp.getBoundingClientRect().height / ((lh * parseFloat(el.style.fontSize || base)) / base));
    let fs = base;
    while (lines() > 2 && fs > base - 1.6) { fs -= 0.4; el.style.fontSize = fs + 'px'; }
    if (lines() > 2) el.classList.add('l3');
  };

  // ───── Saisie : toucher ou glisser une tuile
  function bindTile(el, uid) {
    el.addEventListener('pointerdown', (e) => {
      if (U.busy || U.animating) return;
      U._pt = { uid, el, x: e.clientX, y: e.clientY, id: e.pointerId, drag: false };
      try { el.setPointerCapture(e.pointerId); } catch (_) {}
    });
    el.addEventListener('pointermove', (e) => {
      const st = U._pt;
      if (!st || st.id !== e.pointerId) return;
      if (!st.drag && U.run.phase === 'blind' && Math.hypot(e.clientX - st.x, e.clientY - st.y) > 9) startDrag(st);
      if (st.drag) moveDrag(st, e.clientX, e.clientY);
    });
    const up = (e) => {
      const st = U._pt;
      if (!st || st.id !== e.pointerId) return;
      U._pt = null;
      if (st.drag) endDrag(st, e.type === 'pointercancel');
      else if (e.type !== 'pointercancel') U.toggleSel(uid);
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }
  function startDrag(st) {
    st.drag = true;
    const r = st.el.getBoundingClientRect();
    st.ghost = st.el.cloneNode(true);
    st.ghost.classList.remove('sel', 'enter');
    st.ghost.classList.add('drag');
    st.ghost.style.width = r.width + 'px';
    st.ghost.style.height = r.height + 'px';
    document.getElementById('app').append(st.ghost);
    st.el.classList.add('ghost');
    if (!U.sel.includes(st.uid)) { U.sel = [st.uid]; U.paintHand(); }
    else { U.sel = U.sel.filter((u) => u !== st.uid).concat(st.uid); }
    U.paintBoard();
    U.sfx('tick');
  }
  function cellAt(x, y) {
    const el = document.elementFromPoint(x, y);
    const c = el && el.closest && el.closest('.cell');
    return c && U.cells.includes(c) ? +c.dataset.i : -1;
  }
  function moveDrag(st, x, y) {
    st.ghost.style.left = x + 'px';
    st.ghost.style.top = y + 'px';
    const ts = st.el.getBoundingClientRect().height;
    const i = cellAt(x, y - ts * 0.85);
    if (i !== st.over) {
      if (st.over >= 0 && U.cells[st.over]) U.cells[st.over].classList.remove('drop');
      st.over = i;
      if (i >= 0) U.cells[i].classList.add('drop');
    }
  }
  function endDrag(st, cancel) {
    if (st.ghost) st.ghost.remove();
    st.el.classList.remove('ghost');
    if (st.over >= 0 && U.cells[st.over]) U.cells[st.over].classList.remove('drop');
    if (!cancel && st.over >= 0) U.placeTile(st.uid, st.over, st.el.getBoundingClientRect());
  }

  U.toggleSel = function (uid) {
    const i = U.sel.indexOf(uid);
    if (i >= 0) { U.sel.splice(i, 1); U.sfx('untick'); }
    else {
      if (U.sel.length >= 5) U.sel.shift();
      U.sel.push(uid);
      U.sfx('tick');
    }
    U.hlDigit = 0;
    U.paintHand();
    if (U.mainMode === 'board') U.paintBoard();
    if (U.run.phase === 'blind') U.paintActions();
  };

  U.onCell = function (i) {
    if (U.busy) return;
    const run = U.run, B = run.B;
    if (!B || run.phase !== 'blind') return;
    if (U.notes) { U.cur = i; U.sfx('tick'); U.paintBoard(); U.paintKeypad(); return; }
    if (B.pend.some((x) => x.cell === i)) {
      E.unplace(run, i);
      U.sfx('unplace');
      U.paintHand(); U.paintBoard(); U.paintPreview(); U.paintActions();
      U.save();
      return;
    }
    const top = U.sel[U.sel.length - 1];
    if (B.grid.val[i] && top && E.canStackAt(run, top, i)) { U.placeTile(top, i); return; } // v1.5 : empiler
    if (B.grid.val[i]) {
      const v = B.grid.hid[i] ? 0 : B.grid.val[i];
      U.sel = [];
      U.hlDigit = U.hlDigit === v ? 0 : v;
      U.paintHand(); U.paintBoard(); U.paintActions();
      return;
    }
    const uid = U.sel[U.sel.length - 1];
    if (!uid) { U.toast('Touche d’abord une tuile de ta main.'); return; }
    U.placeTile(uid, i);
  };

  U.placeTile = function (uid, cell, fromRect) {
    const run = U.run;
    const fromEl = U.handEls.get(uid);
    fromRect = fromRect || (fromEl && fromEl.getBoundingClientRect());
    const res = E.place(run, uid, cell);
    if (res.ok) {
      U.sel = U.sel.filter((x) => x !== uid);
      U.sfx('place');
      N.FX.haptic();
      U.paintHand(); U.paintBoard(); U.paintPreview(); U.paintActions();
      const tile = U.cells[cell].querySelector('.tile');
      if (fromRect && tile && tile.animate) {
        const to = tile.getBoundingClientRect();
        const dx = fromRect.left + fromRect.width / 2 - (to.left + to.width / 2), dy = fromRect.top + fromRect.height / 2 - (to.top + to.height / 2);
        tile.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${(fromRect.width / to.width).toFixed(2)})` }, { transform: 'none' }], { duration: 210, easing: 'cubic-bezier(.2,.8,.3,1)' });
      }
      if (res.stack) U.sfx('chip', 6);
      setTimeout(() => N.FX.burstEl(U.cells[cell], { n: res.stack ? 14 : 7, color: 'gold', speed: 2.2, life: 22, size: 2.2, type: 'star' }), 190);
      U.coachStep('placed');
      U.save();
    } else if (res.mistake) {
      U.sfx('err');
      N.FX.shake(5);
      N.FX.haptic();
      const c = U.cells[cell];
      c.classList.remove('err'); void c.offsetWidth; c.classList.add('err');
      if (res.done) { U.stopTimer(); U.sel = []; U.endExt(false); return; }
      U.toast(res.cost === 'discard' ? 'Mauvais chiffre ! <k>−1 défausse</k>' : res.cost === 'hand' ? 'Mauvais chiffre ! <k>−1 main</k>' : res.cost === 'tile' ? 'Mauvais chiffre ! La tuile est <k>écartée</k> jusqu’à la prochaine épreuve.' : 'Mauvais chiffre… erreur pardonnée', res.cost === 'none' ? '' : 'bad');
      U.say('err', { p: 0.75 });
      U.quickEvents(res.ev);
      U.paintHud(); U.paintHand(); U.paintBoard(); U.paintActions(); U.paintTbar();
      U.save();
    } else if (res.msg) U.toast(res.msg);
  };

  // ───── Notes
  U.toggleNotes = function () {
    if (U.busy) return;
    U.notes = !U.notes;
    U.cur = -1;
    U.sfx('button');
    U.paintBottom();
    U.layout();
    U.paintBoard();
  };
  U.paintKeypad = function () {
    if (!R.keypad) return;
    const g = U.run.B.grid, m = U.cur >= 0 ? g.notes[U.cur] : 0;
    R.keypad.querySelectorAll('button').forEach((b) => b.classList.toggle('on', !!(m & (1 << (+b.dataset.k - 1)))));
  };
  U.noteKey = function (k) {
    const g = U.run.B.grid;
    if (U.cur < 0 || g.val[U.cur] || U.run.B.pend.some((x) => x.cell === U.cur)) { U.toast('Touche d’abord une case vide.'); return; }
    g.notes[U.cur] ^= 1 << (k - 1);
    U.sfx('tick');
    U.paintBoard(); U.paintKeypad(); U.save();
  };
  U.noteClear = function () {
    const g = U.run.B.grid;
    if (U.cur >= 0) g.notes[U.cur] = 0; else g.notes.fill(0);
    U.paintBoard(); U.paintKeypad(); U.save();
  };
  U.noteAuto = function () {
    const B = U.run.B, g = B.grid;
    if (E.boss(U.run) === 'linceul') return;
    const pend = new Map(B.pend.map((x) => [x.cell, x.d]));
    const vis = g.val.map((v, i) => (g.hid[i] ? 0 : v || pend.get(i) || 0));
    const c = S.candidates(vis);
    for (let i = 0; i < 81; i++) if (!vis[i] && !g.val[i]) g.notes[i] = c[i];
    U.sfx('reveal');
    U.paintBoard(); U.paintKeypad(); U.save();
  };
})();

/* NOVEM — déroulé d'une main : animation du score, défausse, consommables, minuteur, conseils */
(function () {
  const U = N.UI, h = U.h, E = N.E, S = N.Sudoku, R = U.R;

  function srcEl(s) {
    if (!s) return R.figM;
    if (s.k === 'cell') return U.cells[s.cell];
    if (s.k === 'tal') return R.tals.querySelector('.card[data-uid="' + s.uid + '"]');
    if (s.k === 'held' || s.k === 'tile') return U.handEls.get(s.uid) || R.hand;
    if (s.k === 'boss') return R.badge;
    if (s.k === 'grid') return R.board;
    if (s.k === 'relic') return R.cash;
    return R.figM;
  }
  function wig(el) { if (!el || !el.classList.contains('card')) return; el.classList.remove('wig'); void el.offsetWidth; el.classList.add('wig'); }
  function cellPop(i) { const c = U.cells[i]; if (!c) return; c.classList.remove('cpop'); void c.offsetWidth; c.classList.add('cpop'); }
  function unitFlash(u) {
    const cells = S.UNITS[u];
    const a = U.cells[cells[0]].getBoundingClientRect(), b = U.cells[cells[8]].getBoundingClientRect(), br = R.board.getBoundingClientRect();
    const f = h('div.unitflash');
    Object.assign(f.style, { left: a.left - br.left + 'px', top: a.top - br.top + 'px', width: b.right - a.left + 'px', height: b.bottom - a.top + 'px' });
    R.board.append(f);
    setTimeout(() => f.remove(), 1000);
    for (const i of cells) { U.cells[i].classList.remove('flash'); void U.cells[i].offsetWidth; U.cells[i].classList.add('flash'); }
  }

  // ───── Jouer une main
  U.doPlay = async function () {
    const run = U.run;
    if (U.busy || run.phase !== 'blind') return;
    if (!run.B.pend.length) { U.toast('Pose au moins une tuile sur la grille.'); return; }
    const prevScore = run.B.score;
    const res = E.play(run);
    if (!res.ok) { if (res.msg) U.toast(res.msg, 'bad'); return; }
    U.stopTimer();
    U.busy = true;
    U.sel = [];
    U.save();
    try { await U.animatePlay(res.ev, prevScore, run.B ? run.B.target : 1); } catch (e) { console.error(e); }
    U.busy = false;
    // pas d'attente ici : le coup se termine aussitôt (les dialogues éventuels continuent seuls)
    U.afterAction(res).then(() => { if (run.lesson) U.lessonAfterPlay(res); });
  };
  U.afterAction = async function (res) {
    const run = U.run;
    U.coachStep('played');
    if (res.ext) {
      if (res.done) U.endExt(res.full); else { U.refresh(); U.save(); }
      return;
    }
    if (run.phase === 'cash') {
      U.sfx('win');
      N.FX.rain({ n: 50, color: 'rainbow' });
      N.Audio.mood('shop');
      U.refresh();
      if (run.cash && run.cash.kind === 'boss') { U.busy = true; await U.wait(500); await U.bossDefeat(); U.busy = false; }
      else U.reactToPlay(res);
    } else if (run.phase === 'over') {
      U.refresh();
      U.showOver(false);
    } else {
      U.refresh();
      U.startTimer();
      U.reactToPlay(res);
      if (run.B && run.B.hand.some((u) => E.canStack(run, u))) U.coachStep('stack');
    }
    U.save();
  };

  // ───── Prolongation (v1.5) : finir la grille d'un Gardien vaincu
  U.startExt = function () {
    const run = U.run;
    if (U.busy) return;
    const res = E.extend(run);
    if (!res.ok) return;
    U.sel = []; U.notes = false; U.cur = -1; U.hlDigit = 0;
    U.sfx('open');
    N.Audio.mood('blind'); N.FX.mood('blind');
    U.refresh();
    U.toast('<k>4 mains de 5 tuiles</k> pour remplir toute la grille. Une erreur coûte une défausse, puis une main.', 'long');
    U.save();
  };
  U.endExt = function (full) {
    U.sel = [];
    U.notes = false;
    U.closeSheet(true);
    N.Audio.mood('shop'); N.FX.mood('shop');
    if (full) { U.sfx('win'); N.FX.rain({ n: 90, color: 'rainbow' }); }
    U.refresh();
    U.toast(full ? '<k>Plénitude !</k> Toutes tes figures gagnent un niveau.' : 'La grille reste inachevée. Ta récompense est intacte.', full ? 'good' : '');
    U.save();
  };
  U.stopExt = function () {
    if (U.busy) return;
    U.confirm('Arrêter ici ?', 'Tu gardes toute la récompense du Gardien, mais pas celle de la Plénitude.', 'Arrêter', () => { if (E.extStop(U.run).ok) U.endExt(false); });
  };

  U.animatePlay = async function (ev, prevScore, target) {
    const run = U.run;
    U.animating = true;
    U.fast = false;
    const sp = U.S().speed || 1;
    const base = [0, 150, 85, 42][sp] || 150;
    let i = 0, kc = 0, km = 0, lastFin = null;
    const dly = () => (U.fast ? 6 : Math.max(base * 0.22, base * Math.pow(0.968, i)));
    for (const e of ev) {
      i++;
      switch (e.t) {
        case 'fig': {
          U.setFig(N.figLabel(e.fk, e.accD), e.lvl, e.C, e.M, false, e.fk);
          [R.figname, R.fig2].forEach((x) => { if (x) { x.classList.remove('figpop'); void x.offsetWidth; x.classList.add('figpop'); } });
          if (e.align) e.align.forEach((b) => unitFlash(18 + b));
          U.sfx('card');
          await U.wait(U.fast ? 10 : base * 2.2);
          break;
        }
        case 'unit': unitFlash(e.u); U.sfx('unit'); N.FX.pulse(0.25); await U.wait(U.fast ? 10 : base * 1.6); break;
        case 'grille': {
          U.sfx('grille');
          N.FX.shake(8);
          N.FX.burstEl(R.board, { n: 60, color: 'gold', speed: 6, life: 60, type: 'star', size: 4 });
          U.popEl(R.board, 'PLÉNITUDE !', 'n big', R.board.clientHeight / 2);
          await U.wait(U.fast ? 30 : 900);
          break;
        }
        case 'c': {
          const el = srcEl(e.s);
          if (e.s && e.s.k === 'cell') cellPop(e.s.cell); else wig(el);
          U.popEl(el, '+' + N.fmt(e.v), 'c');
          R.figC.textContent = N.fmt(e.C); if (R.cm2C) R.cm2C.textContent = N.fmt(e.C);
          U.bump('c');
          U.sfx('chip', kc++);
          await U.wait(dly());
          break;
        }
        case 'm': {
          const el = srcEl(e.s);
          if (e.s && e.s.k === 'cell') cellPop(e.s.cell); else wig(el);
          U.popEl(el, '+' + N.fmtM(e.v) + ' Mult', 'm');
          R.figM.textContent = N.fmtM(e.M); if (R.cm2M) R.cm2M.textContent = N.fmtM(e.M);
          U.bump('m');
          U.sfx('mult', km++);
          await U.wait(dly() * 1.2);
          break;
        }
        case 'x': {
          const el = srcEl(e.s);
          if (e.s && e.s.k === 'cell') cellPop(e.s.cell); else wig(el);
          U.popEl(el, '×' + N.fmtM(e.v) + ' Mult', 'x');
          R.figM.textContent = N.fmtM(e.M); if (R.cm2M) R.cm2M.textContent = N.fmtM(e.M);
          U.bump('m');
          U.sfx('xmult');
          N.FX.shake(3);
          if (Math.random() < 0.35) U.faceGlitch();
          await U.wait(U.fast ? 8 : Math.max(base * 0.6, dly() * 2.2));
          break;
        }
        case '$': {
          const el = srcEl(e.s);
          wig(el);
          U.popEl(el, (e.v > 0 ? '+$' : '−$') + Math.abs(e.v), 'g');
          R.cashV.textContent = '$' + e.money;
          U.sfx('money');
          await U.wait(dly());
          break;
        }
        case 'n': { const el = srcEl(e.s); wig(el); U.popEl(el, e.text, 'n'); await U.wait(U.fast ? 8 : base * 2); break; }
        case 'again': U.popEl(U.cells[e.cell], 'Encore !', 'n'); await U.wait(dly()); break;
        case 'debuff': U.cells[e.cell].classList.remove('debuff'); void U.cells[e.cell].offsetWidth; U.cells[e.cell].classList.add('debuff'); U.sfx('debuff'); await U.wait(dly()); break;
        case 'reveal': U.paintBoard(); U.quickEvents([e]); break;
        case 'unhide': U.paintBoard(); break;
        case 'strip': U.paintBoard(); U.popEl(U.cells[e.cell], 'Aspirée', 'n'); break;
        case 'off': U.popEl(srcEl(e.s), 'Désactivé', 'n'); await U.wait(dly()); break;
        case 'level': U.popEl(R.figname, N.FIG_BY[e.fk].n + ' niv. ' + e.lvl, 'n'); U.sfx('level'); await U.wait(base * 2); break;
        case 'phase': await U.wait(U.fast ? 0 : base * 0.8); break;
        case 'final': {
          lastFin = e;
          await U.wait(U.fast ? 30 : 260);
          const gained = e.score;
          const need = Math.max(1, target - prevScore);
          const fire = gained >= need;
          const fl = h('div.scoreflash' + (fire ? '.fire' : ''), { text: N.fmt(gained) });
          R.boardWrap.append(fl);
          setTimeout(() => fl.remove(), 1150);
          U.sfx('final');
          if (fire) { U.sfx('fire'); N.FX.burstEl(R.board, { n: 40, color: 'fire', speed: 4, life: 55, lift: 2, g: -0.04, size: 3.5 }); }
          N.FX.shake(Math.min(12, 2 + Math.log10(1 + gained / Math.max(1, need)) * 9));
          U.faceReact(fire ? 'surpris' : gained < need * 0.15 ? 'rire' : 'neutre', 1800);
          if (fire) { U.faceGlitch(); U.sfx('static'); }
          N.FX.pulse(fire ? 1 : 0.4);
          U.countTo(R.score, prevScore, prevScore + gained, 650);
          const k = Math.min(1, (prevScore + gained) / target);
          R.prog.firstChild.style.width = (k * 100).toFixed(1) + '%';
          R.prog.classList.toggle('done', k >= 1);
          await U.wait(U.fast ? 200 : 900);
          break;
        }
        case 'shatter': U.sfx('shatter'); N.FX.burstEl(U.cells[e.cell], { n: 18, color: 'chips', speed: 3.5, life: 35, size: 2.5 }); U.popEl(U.cells[e.cell], 'Brisée !', 'n'); U.paintBoard(); await U.wait(base * 2); break;
        case 'newgrid': {
          R.board.style.opacity = '0';
          await U.wait(350);
          U.buildBoardFresh();
          R.board.style.opacity = '1';
          U.toast(U.newGridMsg(e), e.why === 'plen' ? 'good' : 'long');
          break;
        }
        case 'recycle': U.toast(U.recycleMsg(e), 'long'); U.refresh(); break;
        case 'erase': U.paintBoard(); N.FX.burstEl(U.cells[e.cell], { n: 10, color: 'chips', speed: 2, life: 30 }); U.popEl(U.cells[e.cell], 'Effacée', 'n'); await U.wait(base * 2); break;
        case 'hook': U.toast('Le Crochet défausse 2 tuiles.', 'bad'); break;
        case 'rotate': {
          R.board.style.transform = 'rotate(90deg)';
          await U.wait(620);
          R.board.style.transition = 'none';
          R.board.style.transform = '';
          U.cells.forEach((c) => (c._sig = ''));
          U.paintBoard();
          void R.board.offsetWidth;
          R.board.style.transition = '';
          break;
        }
        case 'offchange': U.paintTbar(); break;
        case 'new': case 'taldestroy': U.paintTbar(); U.sfx('card'); break;
        case 'destroy': break;
        case 'reshuffle': U.toast('La pioche se reconstitue.'); break;
        default: break;
      }
    }
    U.animating = false;
    U.fast = false;
    U.setFig('', 0, 0, 0, true);
    return lastFin;
  };
  U.buildBoardFresh = function () { R.main.innerHTML = ''; U.buildBoard(); U.layout(); U.paintBoard(); };

  // ───── Défausser
  U.doDiscard = async function () {
    const run = U.run;
    if (U.busy || run.phase !== 'blind') return;
    if (!U.sel.length) { U.toast('Touche les tuiles à défausser (jusqu’à 5).'); return; }
    const sel = U.sel.slice();
    const res = E.discard(run, sel);
    if (!res.ok) { if (res.msg) U.toast(res.msg, 'bad'); return; }
    U.busy = true;
    U.sfx('whoosh');
    for (const uid of sel) {
      const el = U.handEls.get(uid);
      if (el && el.animate) el.animate([{ transform: 'translateY(-13px)', opacity: 1 }, { transform: 'translateY(-90px) rotate(14deg)', opacity: 0 }], { duration: 260, easing: 'ease-in', fill: 'forwards' });
    }
    await U.wait(240);
    U.sel = [];
    // v1.4.5 : avec un petit sac, une tuile défaussée peut revenir aussitôt en main. L'animation la laissait transparente
    // et hors de la main : on jette donc l'ancien élément, et paintHand en recrée un neuf, bien visible.
    for (const uid of sel) { const el = U.handEls.get(uid); if (el) { el.remove(); U.handEls.delete(uid); } }
    const back = run.B ? sel.filter((uid) => run.B.hand.includes(uid)).length : 0;
    if (res.free) U.toast('Défausse gratuite : plus de case vide pour ces chiffres.');
    if (back) U.toast('Pioche vide : ' + (back > 1 ? '<k>' + back + ' tuiles défaussées</k> reviennent' : '<k>une tuile défaussée</k> revient') + ' dans ta main.', 'long');
    U.quickEvents(back ? res.ev.filter((e) => e.t !== 'reshuffle') : res.ev);
    U.busy = false;
    U.paintHud(); U.paintHand(); U.paintBoard(); U.paintActions(); U.paintTbar();
    U.save();
  };

  // ───── Événements hors score (consommables, achats…)
  U.newGridMsg = (e) => {
    const back = e.back ? ' Tes ' + e.back + ' tuiles posées reviennent dans ta pioche.' : '';
    if (e.why === 'stuck') return 'Plus aucune de tes tuiles ne trouve sa place : <k>nouvelle grille</k>.' + back;
    if (e.why === 'empty') return 'Toutes tes tuiles sont sur la grille : <k>nouvelle grille</k>.' + back;
    return '<k>Plénitude !</k> Une nouvelle grille apparaît.' + back;
  };
  U.recycleMsg = (e) => 'Pioche vide : <k>' + e.n + ' tuile' + (e.n > 1 ? 's' : '') + '</k> des lignes et carrés terminés ' + (e.n > 1 ? 'reviennent' : 'revient') + ' dans ta pioche.';
  U.quickEvents = function (ev) {
    if (!ev) return;
    for (const e of ev) {
      switch (e.t) {
        case '$': U.popEl(R.cash, (e.v > 0 ? '+$' : '−$') + Math.abs(e.v), 'g'); U.sfx('money'); break;
        case '$set': break;
        case 'n': U.toast(e.text); break;
        case 'new': U.sfx('card'); break;
        case 'level': U.toast('<k>' + N.FIG_BY[e.fk].n + '</k> passe au niveau ' + e.lvl); U.sfx('level'); break;
        case 'destroy': U.toast(e.uids.length + (e.uids.length > 1 ? ' tuiles détruites' : ' tuile détruite')); break;
        case 'reveal': if (U.cells[e.cell]) { U.cells[e.cell].classList.remove('flash'); void U.cells[e.cell].offsetWidth; U.cells[e.cell].classList.add('flash'); } U.sfx('reveal'); break;
        case 'presage': U.toast('Présage : <k>' + N.PRESAGE_BY[e.id].n + '</k>', 'good'); break;
        case 'addtile': U.toast('Tuile ajoutée au coffret.'); break;
        case 'taldestroy': U.toast('Un talisman s’est brisé.', 'bad'); break;
        case 'reshuffle': U.toast('La pioche se reconstitue.'); break;
        case 'newgrid': if (U.run && U.run.phase === 'blind') { U.buildBoardFresh(); U.toast(U.newGridMsg(e), 'long'); } break;
        case 'recycle': U.toast(U.recycleMsg(e), 'long'); break;
        default: break;
      }
    }
  };

  // ───── Fiches des talismans et consommables
  U.openTal = function (uid) {
    const run = U.run;
    const idx = run.tals.findIndex((s) => s.uid === uid);
    if (idx < 0) return;
    const s = run.tals[idx];
    const box = U.talInfo(s);
    const v = E.sellValue(s);
    if (E.talOff(run, s)) box.append(h('p.tx-i', { text: 'Désactivé par le Gardien pendant cette épreuve.' }));
    const canSell = !s.eternal && !U.busy && ['blind', 'shop', 'select', 'pack'].includes(run.phase);
    box.append(h('div.acts', null, [
      h('button.btn.ghost.small', { html: N.icon('left', 'width="20" height="20"'), 'aria-label': 'Déplacer à gauche', on: { click: () => { if (E.moveTal(run, idx, -1)) { U.closeSheet(true); U.paintTbar(); U.save(); U.openTal(uid); } } } }),
      h('button.btn.ghost.small', { html: N.icon('right', 'width="20" height="20"'), 'aria-label': 'Déplacer à droite', on: { click: () => { if (E.moveTal(run, idx, 1)) { U.closeSheet(true); U.paintTbar(); U.save(); U.openTal(uid); } } } }),
      h('button.btn.gold' + (canSell ? '' : '.off'), { text: 'Vendre $' + v, on: { click: () => {
        const res = E.sellTal(run, run.tals.findIndex((x) => x.uid === uid));
        if (!res.ok) { if (res.msg) U.toast(res.msg); return; }
        U.closeSheet(); U.sfx('sell'); U.popEl(R.cash, '+$' + res.v, 'g'); U.refresh(); U.save();
      } } }),
    ]));
    U.sheet(box);
  };
  U.openCons = function (uid) {
    const run = U.run;
    const idx = run.cons.findIndex((c) => c.uid === uid);
    if (idx < 0) return;
    const c = run.cons[idx], def = E.consDef(c);
    const box = U.consInfo(c);
    const hand = E.handPool(run);
    const err = E.checkUse(run, def, U.sel, hand);
    if (def.sel && hand) box.append(h('p.tx-i', { text: U.sel.length ? U.sel.length + ' tuile(s) sélectionnée(s) dans ta main.' : 'Sélectionne d’abord les tuiles visées dans ta main.' }));
    box.append(h('div.acts', null, [
      h('button.btn.jade' + (err || U.busy ? '.off' : ''), { text: 'Utiliser', on: { click: () => U.useCons(uid) } }),
      h('button.btn.gold' + (U.busy ? '.off' : ''), { text: 'Vendre $' + E.consSellValue(c), on: { click: () => {
        const res = E.sellCons(run, run.cons.findIndex((x) => x.uid === uid));
        if (!res.ok) return;
        U.closeSheet(); U.sfx('sell'); U.popEl(R.cash, '+$' + res.v, 'g'); U.refresh(); U.save();
      } } }),
    ]));
    if (err) box.append(h('p.tx-i', { text: err, style: { marginTop: '10px' } }));
    U.sheet(box);
  };
  U.useCons = function (uid) {
    const run = U.run;
    const idx = run.cons.findIndex((c) => c.uid === uid);
    if (idx < 0) return;
    const res = E.useCons(run, idx, U.sel.slice());
    if (!res.ok) { U.toast(res.msg || 'Impossible.', 'bad'); return; }
    U.closeSheet();
    U.sfx(res.kind === 'ast' ? 'level' : 'open');
    N.FX.burst(innerWidth / 2, innerHeight / 2, { n: 24, color: res.kind === 'ecl' ? 'mult' : 'gold', type: 'star', speed: 4 });
    const pool = E.handPool(run) || [];
    U.sel = U.sel.filter((u) => pool.includes(u));
    U.quickEvents(res.ev);
    U.refresh();
    U.save();
  };

  // ───── Minuteur (L'Horloge)
  const TM = { left: 0, id: null, el: null };
  U.startTimer = function () {
    U.stopTimer();
    const run = U.run;
    const secs = E.timer(run);
    if (!secs) return;
    TM.left = TM.max = secs;
    TM.el = h('div.timer');
    R.boardWrap.append(TM.el);
    const draw = () => {
      const k = TM.left / TM.max;
      TM.el.innerHTML = `<svg viewBox="0 0 44 44"><circle cx="22" cy="22" r="19" stroke="rgba(0,0,0,.5)" fill="rgba(5,9,40,.9)"/><circle cx="22" cy="22" r="19" stroke="${k < 0.25 ? '#ff4a36' : '#e9c46a'}" stroke-dasharray="${(119.4 * k).toFixed(1)} 200" transform="rotate(-90 22 22)"/><text x="22" y="27" text-anchor="middle">${Math.ceil(TM.left)}</text></svg>`;
    };
    draw();
    TM.id = setInterval(() => {
      if (U.busy || U.animating || U.overlayOpen() || document.hidden) return;
      TM.left -= 0.25;
      if (TM.left <= 10 && Math.abs(TM.left - Math.round(TM.left)) < 0.01) U.sfx('timer');
      draw();
      if (TM.left <= 0) { U.stopTimer(); U.timeout(); }
    }, 250);
  };
  U.stopTimer = function () { if (TM.id) clearInterval(TM.id); TM.id = null; if (TM.el) TM.el.remove(); TM.el = null; };
  U.timeout = async function () {
    const run = U.run;
    const prev = run.B.score, target = run.B.target;
    const res = E.forfeit(run);
    if (!res.ok) return;
    U.busy = true;
    if (res.timeout) { U.toast('Temps écoulé ! Une main est perdue.', 'bad'); U.sfx('err'); if (res.ev.some((e) => e.t === 'newgrid')) U.buildBoardFresh(); }
    else await U.animatePlay(res.ev, prev, target);
    U.busy = false;
    U.afterAction(res);
  };

  // ───── Conseils de première partie
  const COACH = {
    start: 'Touche une <b>tuile</b> de ta main, puis une <b>case vide</b>. Le chiffre doit respecter la solution du sudoku : une erreur coûte une défausse. Tu peux aussi glisser la tuile.',
    placed: 'Pose jusqu’à <b>5 tuiles</b>, puis touche <b>Jouer</b>. Chaque rangée, colonne ou carré complété fait marquer ses 9 cases : les cases dorées montrent ce que ton coup va compléter.',
    played: 'Score = <b>Chips × Mult</b>. Compléter plusieurs lignes ou carrés d’un coup (Croix, Triple…) rapporte bien plus. Touche le nom de la figure pour les voir toutes.',
    stack: 'Nouveau : <b>l’empilement</b>. Les 9 cases d’un chiffre de ta main sont remplies. Tu peux poser cette tuile <b>par-dessus</b> le même chiffre, sur une case entourée d’or. Elle compte pour le Trio, le Quatuor et le Quintette.',
    shop: 'Le <b>Bazar céleste</b> : les Talismans agissent à chaque main, les Astres montent tes figures, les Arcanes transforment tes tuiles.',
  };
  U.coachStep = function (key) {
    if (U.run && U.run.lesson) return;
    const tu = N.Profile.data.tuto;
    if (tu[key] || !COACH[key]) return;
    if (key === 'placed' && !tu.start) return;
    if (key === 'played' && !tu.placed) return;
    tu[key] = 1;
    N.Profile.save();
    const old = document.querySelector('.coach');
    if (old) old.remove();
    const c = h('div.coach', { html: COACH[key] });
    c.append(h('div.cx', null, h('button.btn.small.gold', { text: 'Compris', on: { click: () => c.remove() } })));
    c.style.top = key === 'shop' ? 'calc(var(--st) + 80px)' : 'auto';
    c.style.bottom = key === 'shop' ? 'auto' : 'calc(var(--sb) + 150px)';
    document.getElementById('app').append(c);
    setTimeout(() => { if (c.isConnected) c.remove(); }, 14000);
  };

  // ───── Infos et pause
  U.openBlindInfo = function () {
    if (U.busy || !U.hudFace) return;
    U.closeBubble();
    U.openIntel(U.hudFace.P);
  };
  U.openPause = function () {
    if (U.busy) return;
    if (U.run && U.run.lesson) {
      U.modal('Leçons', h('div.mb', null, h('div.menu', { style: { width: '100%' } }, [
        h('button.btn.gold.wide', { text: 'Reprendre', on: { click: () => U.closeModal() } }),
        h('button.btn.ghost.wide', { text: 'Les figures', on: { click: () => { U.closeModal(true); U.openFigures(); } } }),
        h('button.btn.ghost.wide', { text: 'Quitter les leçons', on: { click: () => U.endLessons() } }),
      ])));
      return;
    }
    const body = h('div.mb', null, h('div.menu', { style: { width: '100%' } }, [
      h('button.btn.gold.wide', { text: 'Reprendre', on: { click: () => U.closeModal() } }),
      h('button.btn.ghost.wide', { text: 'Mes tuiles', on: { click: () => { U.closeModal(true); U.openTiles(); } } }),
      h('button.btn.ghost.wide', { text: 'Les figures', on: { click: () => { U.closeModal(true); U.openFigures(); } } }),
      h('button.btn.ghost.wide', { text: 'Effets des tuiles', on: { click: () => { U.closeModal(true); U.openEffects(); } } }),
      h('button.btn.ghost.wide', { text: 'Infos de la partie', on: { click: () => { U.closeModal(true); U.openRunInfo('rel'); } } }),
      h('button.btn.ghost.wide', { text: 'Comment jouer', on: { click: () => { U.closeModal(true); U.openLearn(); } } }),
      h('button.btn.ghost.wide', { text: 'Options', on: { click: () => { U.closeModal(true); U.openOptions(); } } }),
      h('button.btn.ghost.wide', { text: 'Menu principal', on: { click: () => { U.closeModal(true); U.save(); U.stopTimer(); U.showTitle(); } } }),
      h('button.btn.red.wide', { text: 'Abandonner la partie', on: { click: () => U.confirm('Abandonner ?', 'La partie en cours sera perdue.', 'Abandonner', () => { const run = U.run; run.phase = 'over'; N.Profile.runEnd(run, false); N.Store.clearRun(); U.stopTimer(); U.showOver(false, true); }) } }),
    ]));
    U.modal('Pause', body);
  };
  U.openRunInfo = function (tab) {
    const run = U.run;
    tab = tab || 'fig';
    const tabs = h('div.tabs');
    const body = h('div.mb');
    const T = [['fig', 'Figures'], ['deck', 'Tuiles'], ['rel', 'Reliques'], ['run', 'Partie']];
    const draw = (k) => {
      tabs.innerHTML = '';
      T.forEach(([id, n]) => tabs.append(h('button' + (id === k ? '.on' : ''), { text: n, on: { click: () => draw(id) } })));
      body.innerHTML = '';
      if (k === 'fig') {
        body.append(U.figIntro(), U.figList({}));
      } else if (k === 'deck') {
        body.append(U.tilesView());
      } else if (k === 'rel') {
        if (!run.relics.length) body.append(h('p', { text: 'Aucune relique pour l’instant. Le Bazar en propose une par Sphère.' }));
        run.relics.forEach((id) => { const r = U.relicInfo(id); r.style.marginBottom = '6px'; body.append(r); });
      } else {
        const st = run.stats;
        const kv = h('div.stats');
        const add = (v, l) => kv.append(h('div.stat', null, [h('b', { text: v }), h('span', { text: l })]));
        const ch = E.chal(run);
        if (ch) body.append(h('div.chalbox', null, [h('b', { text: 'Défi : ' + ch.n }), h('ul', null, ch.rules.map((r) => h('li', { html: U.rich(r) }))), h('small', { text: 'Objectif : vaincre le Gardien de la Sphère ' + N.roman(ch.goal) + '.' })]));
        add(run.seed, 'Graine');
        if (!ch) add(N.STAKES[run.stake].n, 'Veille');
        add(N.DECK_BY[run.deck].n.replace('Coffret ', ''), 'Coffret');
        add(N.fmt(st.best), 'Meilleure main');
        add(st.plays, 'Mains jouées');
        add(st.units, 'Unités complétées');
        add(st.plen, 'Plénitudes');
        add(st.mistakes, 'Erreurs');
        body.append(kv);
      }
    };
    draw(tab);
    U.modal('Partie en cours', body, { tabs });
  };
})();

/* NOVEM — les Intelligences parlent : bulles pendant les épreuves, dialogues plein écran aux grands moments */
(function () {
  const U = N.UI, h = U.h;
  const T = (U.Talk = { last: {}, lastAt: 0, bubble: null, hideT: null });

  U.intel = () => N.intelFor(U.run ? (U.run.phase === 'won' ? 9 : U.run.ante) : 1);
  const mode = () => U.S().talk || 'all';
  const pick = (P, type) => {
    const arr = P.lines[type] || [];
    if (!arr.length) return null;
    let i = Math.floor(Math.random() * arr.length);
    const key = P.id + type;
    if (arr.length > 1 && i === T.last[key]) i = (i + 1) % arr.length;
    T.last[key] = i;
    return arr[i];
  };
  U.pickLine = pick;
  const fill = (s, ctx) => String(s).replace(/\{boss\}/g, ctx && ctx.boss ? ctx.boss : 'le Gardien');

  // ───── Machine à écrire avec voix synthétique
  U.typeText = function (el, text, P, onDone) {
    let i = 0, finished = false, t = null;
    // Le texte complet est posé d'emblée (reste invisible) : la bulle et la boîte gardent leur taille finale, sans saccade.
    const shown = document.createElement('span'), rest = document.createElement('span');
    rest.className = 'tw-rest';
    rest.textContent = text;
    el.textContent = '';
    el.append(shown, rest);
    const cps = P.cps || 35;
    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(t);
      el.textContent = text;
      if (onDone) onDone();
    };
    const step = () => {
      if (finished) return;
      if (i >= text.length) { finish(); return; }
      const ch = text[i++];
      shown.textContent = text.slice(0, i);
      rest.textContent = text.slice(i);
      if (/[A-Za-zÀ-ÿ0-9]/.test(ch) && i % 2 === 0) N.Audio.voice(P.voice);
      let d = 1000 / cps;
      if (/[.!?…]/.test(ch) && text[i] === ' ') d *= 7;
      else if (/[,;:]/.test(ch)) d *= 3.5;
      t = setTimeout(step, d);
    };
    t = setTimeout(step, 80);
    return { finish, get done() { return finished; } };
  };

  // ───── Visage du HUD
  U.mountHudFace = function (slot, P) {
    if (U.hudFace && U.hudFace.P.id === P.id && slot.contains(U.hudFace.el)) return U.hudFace;
    if (U.hudFace) U.hudFace.destroy();
    slot.innerHTML = '';
    U.hudFace = N.Face.make(P);
    slot.append(U.hudFace.el);
    return U.hudFace;
  };
  U.dropHudFace = function () { U.closeBubble(); if (U.hudFace) U.hudFace.destroy(); U.hudFace = null; };
  const react = (type) => { if (U.hudFace) U.hudFace.react(N.TALK_EXPR[type] || 'neutre', 1800); };
  U.faceReact = (expr, ms) => { if (U.hudFace) U.hudFace.react(expr, ms || 1600); };
  U.faceGlitch = () => { if (U.hudFace) U.hudFace.glitch(); };

  // ───── Bulles (pendant le jeu)
  U.say = function (type, ctx) {
    if (U.run && U.run.lesson) return;
    ctx = ctx || {};
    if (!U.run || !U.hudFace || !U.hudFace.el.isConnected) return;
    const prio = ['plen', 'last', 'start', 'skip', 'won'].includes(type);
    if (mode() !== 'all') { react(type); return; }
    if (U._dialog || U.overlayOpen()) { react(type); return; }
    if (!prio && Date.now() - T.lastAt < 5000) { react(type); return; }
    if (ctx.p != null && Math.random() > ctx.p) { react(type); return; }
    const P = U.hudFace.P;
    const line = pick(P, type);
    if (!line) return;
    T.lastAt = Date.now();
    showBubble(P, fill(line, ctx), N.TALK_EXPR[type] || 'neutre');
  };
  function showBubble(P, text, expr) {
    U.closeBubble();
    const face = U.hudFace;
    const r = face.el.getBoundingClientRect();
    const b = h('div.bubble', { role: 'status' }, [h('b', { text: P.n }), h('span')]);
    b.style.setProperty('--bcol', P.col);
    const left = Math.max(8, Math.min(innerWidth - 250, r.left - 4));
    b.style.left = left + 'px';
    b.style.top = r.bottom + 10 + 'px';
    b.style.setProperty('--ax', Math.max(10, r.left + r.width / 2 - left - 7) + 'px');
    document.getElementById('app').append(b);
    b.addEventListener('click', () => U.closeBubble());
    face.set(expr);
    face.talk(true);
    const tw = U.typeText(b.querySelector('span'), text, P, () => {
      face.talk(false);
      face.react(expr, 1600);
      T.hideT = setTimeout(() => U.closeBubble(), 1700 + text.length * 28);
    });
    T.bubble = { b, tw };
  }
  U.closeBubble = function () {
    const x = T.bubble;
    if (!x) return;
    T.bubble = null;
    clearTimeout(T.hideT);
    x.tw.finish();
    x.b.classList.add('out');
    setTimeout(() => x.b.remove(), 220);
    if (U.hudFace) U.hudFace.talk(false);
  };

  // ───── Dialogue plein écran (présentation, Gardien, défaite)
  U.dialog = function (P, lines, opts) {
    opts = opts || {};
    return new Promise((resolve) => {
      lines = (lines || []).filter(Boolean);
      if (!lines.length || (mode() === 'none' && !opts.force)) { resolve(); return; }
      U.closeBubble();
      const face = N.Face.make(P);
      const name = h('div.nm', { text: P.n });
      name.style.color = P.col;
      const txt = h('div.tx');
      const more = h('div.more', { html: N.icon('right', 'width="18" height="18"') });
      const box = h('div.box', null, [name, txt]);
      if (opts.curse) box.append(h('div.curse', { html: '<b class="tx-k">' + N.esc(opts.curse.n) + '</b> — ' + U.rich(opts.curse.d) + (opts.curseOff ? ' <span class="tx-i">(désactivé par l’Exorciste)</span>' : '') }));
      box.append(more);
      const plate = h('div.plate', null, [P.n, h('small', { text: P.t })]);
      const skip = h('button.btn.ghost.small.skip', { text: 'Passer' });
      const ov = h('div.dlg', { role: 'dialog', 'aria-label': P.n }, [skip, h('div.who', null, [face.el, plate]), box]);
      document.getElementById('stage').append(ov);
      U._dialog = true;
      N.Audio.sfx('open');
      let k = 0, tw = null, closing = false;
      const exprAt = (i) => (opts.exprs && opts.exprs[i]) || opts.expr || 'neutre';
      const show = () => {
        more.style.visibility = 'hidden';
        face.set(exprAt(k));
        face.talk(true);
        if (P.id === 'primus' && Math.random() < 0.5) face.glitch();
        tw = U.typeText(txt, fill(lines[k], opts), P, () => { face.talk(false); face.set(exprAt(k)); more.style.visibility = 'visible'; });
      };
      const close = async () => {
        if (closing) return;
        closing = true;
        if (tw) tw.finish();
        if (opts.defeat) { face.off(); N.Audio.sfx('powerdown'); await U.wait(950); }
        ov.classList.add('out');
        setTimeout(() => { ov.remove(); face.destroy(); }, 260);
        U._dialog = false;
        resolve();
      };
      const next = () => {
        if (closing) return;
        if (tw && !tw.done) { tw.finish(); return; }
        k++;
        if (k >= lines.length) close(); else show();
      };
      skip.addEventListener('click', (e) => { e.stopPropagation(); k = lines.length; close(); });
      ov.addEventListener('click', next);
      show();
    });
  };

  // ───── Grands moments
  U.maybeIntro = function () {
    const run = U.run;
    if (!run || run.phase !== 'select' || U._dialog) return;
    run.met = run.met || [];
    if (run.met.includes(run.ante)) return;
    const P = N.intelFor(run.ante);
    const lines = run.ante > 9 ? P.lines.back : P.lines.intro;
    const exprs = lines.map((_, i) => (i === 0 ? P.idle : i === lines.length - 1 ? 'moqueur' : 'neutre'));
    setTimeout(() => {
      // Marquée « rencontrée » seulement si la présentation s'affiche vraiment (sinon, retentée au prochain choix d'épreuve).
      if (U.run !== run || run.phase !== 'select' || U._dialog || U.busy || run.met.includes(run.ante)) return;
      run.met.push(run.ante);
      N.Profile.see('intel', P.id);
      U.save();
      U.dialog(P, lines, { exprs });
    }, 450);
  };
  U.bossIntro = function () {
    const run = U.run, B = run.B;
    if (!B || !B.boss) return Promise.resolve();
    const P = U.intel(), b = N.BOSS_BY[B.boss];
    return U.dialog(P, [pick(P, 'boss')], { boss: b.n, curse: b, curseOff: N.E.exorcised(run), expr: P.id === 'jovial' ? 'rire' : 'colere' });
  };
  U.bossDefeat = function () {
    const P = U.intel();
    return U.dialog(P, P.lines.defeat, { defeat: true, exprs: ['triste', 'neutre', 'triste'] });
  };
  U.reactToPlay = function (res) {
    const run = U.run, B = run && run.B;
    if (!res || !res.ok || res.timeout || !B) return;
    if (res.ev && res.ev.some((e) => e.t === 'grille')) U.say('plen');
    else if (res.won) { if (B.kind !== 'boss') U.say('won', { p: 0.8 }); }
    else if (res.score >= 0.5 * B.target) U.say('big', { p: 0.9 });
    else if (res.fk === 'esq' && res.score < 0.06 * B.target && B.playIdx > 1) U.say('low', { p: 0.5 });
    if (!res.won && run.phase === 'blind' && B.plays === 1 && !B.saidLast) {
      B.saidLast = 1;
      setTimeout(() => { if (U.run === run && run.phase === 'blind') U.say('last'); }, 2400);
    }
  };

  // ───── Fiche d'une Intelligence
  U.openIntel = function (P) {
    const face = N.Face.make(P, 112);
    const box = h('div', null, [
      h('div.head', null, [face.el, h('div', null, [h('h2', { text: P.n }), U.tag(P.t, P.col)])]),
      h('div.desc', { html: N.esc(P.bio) + '<br><span class="tx-i">« ' + N.esc(P.lines.intro[P.lines.intro.length - 1]) + ' »</span>' }),
    ]);
    const run = U.run, B = run && run.B;
    if (B && B.boss && N.intelFor(run.ante).id === P.id) {
      const b = N.BOSS_BY[B.boss];
      box.append(h('div.curse', { html: 'Gardien convoqué : <b class="tx-k">' + N.esc(b.n) + '</b> — ' + U.rich(b.d) + (N.E.exorcised(run) ? ' <span class="tx-i">(désactivé)</span>' : '') }));
    }
    box.append(h('div.acts', { style: { marginTop: '14px' } }, [h('button.btn.gold', { text: 'Écouter sa présentation', on: { click: () => { U.closeSheet(); U.dialog(P, P.lines.intro, { force: true, exprs: P.lines.intro.map((_, i) => (i === 0 ? P.idle : 'neutre')) }); } } })]));
    U.sheet(box);
  };
})();

/* NOVEM — v1.3 : rendre le jeu lisible.
   Pictogrammes des figures, guide « Les figures », écran « Mes tuiles », leçons interactives facultatives. */
(function () {
  'use strict';
  const U = N.UI, E = N.E, S = N.Sudoku, h = U.h;
  const RC = (r, c) => r * 9 + c;

  // ───── Pictogrammes : une mini-grille où les unités complétées sont dorées
  N.FIG_EX = {
    esq: { p: [RC(1, 2), RC(4, 6), RC(7, 3)] },
    lig: { r: [4] },
    blo: { b: [4] },
    cro: { r: [4], c: [4] },
    equ: { r: [1], b: [7] },
    par: { r: [2, 6] },
    tri: { r: [4], c: [4], b: [4] },
    con: { r: [1, 7], c: [1, 7] },
    ple: { all: true },
    // accords : le même chiffre, chacun dans sa rangée, sa colonne et son carré
    tio: { a: [RC(1, 1), RC(4, 7), RC(7, 4)] },
    qua: { a: [RC(0, 2), RC(3, 7), RC(5, 4), RC(8, 0)] },
    qui: { a: [RC(0, 4), RC(2, 1), RC(4, 7), RC(6, 3), RC(8, 8)] },
    // carrés alignés
    gli: { b: [3, 4, 5] },
    dia: { b: [0, 4, 8] },
    coi: { b: [0, 2, 6, 8] },
  };
  N.figPicto = function (fk, px) {
    const ex = N.FIG_EX[fk] || {};
    const on = new Set();
    if (ex.all) for (let i = 0; i < 81; i++) on.add(i);
    (ex.r || []).forEach((r) => { for (let c = 0; c < 9; c++) on.add(RC(r, c)); });
    (ex.c || []).forEach((c) => { for (let r = 0; r < 9; r++) on.add(RC(r, c)); });
    (ex.b || []).forEach((b) => { const r0 = Math.floor(b / 3) * 3, c0 = (b % 3) * 3; for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) on.add(RC(r0 + r, c0 + c)); });
    const dots = new Set(ex.p || []);
    const acc = new Set(ex.a || []);
    let s = '<svg class="picto" viewBox="0 0 92 92" width="' + px + '" height="' + px + '" aria-hidden="true"><rect class="pg" x="1" y="1" width="90" height="90" rx="7"/>';
    for (let i = 0; i < 81; i++) {
      const x = 1 + (i % 9) * 10, y = 1 + Math.floor(i / 9) * 10;
      if (on.has(i)) s += '<rect class="pon" x="' + (x + 1) + '" y="' + (y + 1) + '" width="8" height="8" rx="1.6"/>';
      else if (acc.has(i)) s += '<circle class="pacc" cx="' + (x + 5) + '" cy="' + (y + 5) + '" r="3.8"/>';
      else if (dots.has(i)) s += '<rect class="pdot" x="' + (x + 1.5) + '" y="' + (y + 1.5) + '" width="7" height="7" rx="1.6"/>';
      else s += '<rect class="poff" x="' + (x + 3.5) + '" y="' + (y + 3.5) + '" width="3" height="3" rx="1"/>';
    }
    return s + '<path class="pl" d="M31 2V90M61 2V90M2 31H90M2 61H90"/></svg>';
  };

  // ───── Guide des figures
  U.figList = function (o) {
    o = o || {};
    const run = U.run && !U.run.lesson ? U.run : null;
    const list = h('div.figlist');
    for (const f of N.FIGS) {
      const st = run && run.figs[f.k];
      const lv = st ? st.lvl : 1;
      const b = run ? E.figBase(run, f.k, lv) : { c: f.c, m: f.m };
      list.append(h('div.fig' + (o.hl === f.k ? '.hl' : ''), null, [
        h('div.fp', { html: N.figPicto(f.k, o.px || 54) }),
        h('div.ft', null, [
          h('div.fn', null, [h('b', { text: f.n }), run ? h('span.lv', { text: 'niv. ' + lv }) : null]),
          h('p', { text: f.d }),
          run && st.played ? h('small', { text: 'Jouée ' + st.played + ' fois' }) : null,
        ]),
        h('div.fs', { html: '<span class="c">' + N.fmt(b.c) + '</span><span class="x">×</span><span class="m">' + N.fmtM(b.m) + '</span>' }),
      ]));
    }
    return list;
  };
  U.figIntro = function () {
    return h('p.figintro', { html: U.rich('Une <k>figure</k>, c’est ce que tu réalises en <k>un seul coup</k>. Soit tu complètes des <k>lignes</k> (rangées ou colonnes) et des <k>carrés</k> 3×3 : plus il y en a à la fois, plus elle rapporte. Soit tu poses plusieurs tuiles du <k>même chiffre</k> (Trio, Quatuor, Quintette) : chacune va dans sa propre rangée, sa colonne et son carré. Trois carrés pleins <k>alignés</k> ou en <k>diagonale</k>, ou les <k>quatre coins</k>, forment aussi une figure au moment où ton coup termine l’un de ces carrés. Si un coup réussit plusieurs figures, la plus forte compte. Elle donne des <c>Chips</c> et un <m>Mult</m> de base ; les Astres la font monter de niveau.') });
  };
  U.openFigures = function (hl) {
    const body = h('div.mb');
    body.append(U.figIntro(), U.figList({ hl }));
    if (!(U.run && U.run.lesson)) body.append(h('div.figfoot', null, h('button.btn.ghost.small', { text: 'Apprendre en jouant : les leçons', on: { click: () => { U.closeModal(true); U.askLessons(); } } })));
    U.modal('Les figures', body);
    if (hl) requestAnimationFrame(() => { const el = body.querySelector('.fig.hl'); if (el) el.scrollIntoView({ block: 'center' }); });
  };

  // ───── Mes tuiles (l'équivalent du jeu de cartes de Balatro)
  U.tilesView = function () {
    const run = U.run;
    const B = run.phase === 'blind' ? run.B : null;
    const all = run.tiles;
    const inDraw = new Set(B ? B.draw : all.map((t) => t.uid));
    const inHand = new Set(B ? B.hand.concat(B.pend.map((x) => x.uid)) : []);
    const state = (t) => (inDraw.has(t.uid) ? 0 : inHand.has(t.uid) ? 1 : 2);
    const wrap = h('div.tview');
    const nDraw = all.filter((t) => state(t) === 0).length, nHand = all.filter((t) => state(t) === 1).length, nUsed = all.length - nDraw - nHand;
    const chip = (n, l, cls) => h('div.tchip' + (cls ? '.' + cls : ''), null, [h('b', { text: String(n) }), h('span', { text: l })]);
    wrap.append(h('div.tsum', null, B
      ? [chip(nDraw, 'dans la pioche'), chip(nHand, 'en main', 'tc-hand'), chip(nUsed, 'jouées ou défaussées', 'tc-used')]
      : [chip(all.length, 'tuiles dans ton sac')]));
    const info = h('div.tinfo', { text: 'Touche une tuile pour voir ses effets.' });
    const showInfo = (t) => {
      const d = U.tileDesc(t);
      info.innerHTML = U.rich((t.enh === 'cam' ? '<k>Caméléon</k>' : '<k>Tuile ' + t.d + '</k>') + (d ? '<br>' + d : ' : tuile simple, sans effet.'));
    };
    const grid = h('div.tgrid');
    for (let d = 1; d <= 9; d++) {
      const ts = all.filter((t) => t.d === d && t.enh !== 'cam').sort((a, b) => state(a) - state(b));
      const left = ts.filter((t) => state(t) === 0).length;
      const col = h('div.tcol', null, h('div.th', null, [h('b', { text: String(d) }), h('small', { text: B ? left + '/' + ts.length : '×' + ts.length })]));
      ts.forEach((t) => {
        const el = U.tileEl(t);
        const s = state(t);
        if (s === 1) el.classList.add('inhand');
        if (s === 2) el.classList.add('used');
        el.addEventListener('click', () => showInfo(t));
        col.append(el);
      });
      grid.append(col);
    }
    wrap.append(grid);
    if (B) wrap.append(h('div.tleg', null, [h('span.l0', { text: 'dans la pioche' }), h('span.l1', { text: 'en main' }), h('span.l2', { text: 'déjà jouée ou défaussée' })]));
    const out = B && B.out ? B.out.length : 0;
    if (out) wrap.append(h('p.tx-i.tout', { text: out + (out > 1 ? ' tuiles écartées après une erreur : elles reviennent' : ' tuile écartée après une erreur : elle revient') + ' à la prochaine épreuve.' }));
    wrap.append(info);
    const cams = all.filter((t) => t.enh === 'cam');
    if (cams.length) {
      const row = h('div.tcams');
      cams.forEach((t) => { const el = U.tileEl(t); if (state(t) === 2) el.classList.add('used'); el.addEventListener('click', () => showInfo(t)); row.append(el); });
      wrap.append(h('div.lbl', { text: 'Caméléons' }), row);
    }
    // Tuiles spéciales : améliorations, sceaux, éditions, avec leur effet
    const cnt = new Map();
    const add = (key, sample) => { const v = cnt.get(key) || { n: 0, sample }; v.n++; cnt.set(key, v); };
    all.forEach((t) => { if (t.enh && t.enh !== 'cam') add('enh:' + t.enh, { d: t.d, enh: t.enh }); if (t.seal) add('seal:' + t.seal, { d: t.d, seal: t.seal }); if (t.ed) add('ed:' + t.ed, { d: t.d, ed: t.ed }); });
    wrap.append(h('div.lblrow', null, [h('div.lbl', { text: 'Tes tuiles spéciales' }), h('button.btn.ghost.small', { html: N.icon('gem', 'width="16" height="16"') + '<span>Tous les effets</span>', on: { click: () => U.openEffects() } })]));
    if (!cnt.size) wrap.append(h('p.tx-i.tnone', { text: 'Aucune pour l’instant. Les Arcanes et les Éclipses du Bazar peuvent améliorer tes tuiles, leur ajouter un sceau ou une édition.' }));
    const sp = h('div.tspec');
    for (const [key, v] of cnt) {
      const [kind, id] = key.split(':');
      const def = kind === 'enh' ? N.ENH[id] : kind === 'seal' ? N.SEALS[id] : N.EDS[id];
      const dd = kind === 'enh' ? N.enhDesc(id, id === 'amb' ? null : v.sample) : def.d;
      const row = h('div.trow', null, [U.tileEl(v.sample), h('div', null, [h('b', { text: def.n + '  ×' + v.n }), h('span', { html: U.rich(dd) })])]);
      row.addEventListener('click', () => U.openEffects(kind + ':' + id));
      sp.append(row);
    }
    if (cnt.size) wrap.append(sp);
    return wrap;
  };

  // ───── Guide « Effets des tuiles » : toutes les améliorations, tous les sceaux et toutes les éditions
  U.openEffects = function (focus) {
    U.sfx && U.sfx('button');
    const body = h('div.mb.fxguide');
    body.append(h('p.figintro', { html: U.rich('Une tuile peut avoir <k>une amélioration</k>, <k>un sceau</k> et <k>une édition</k> en même temps. Elle <k>marque</k> quand tu la poses. Si ton coup complète des lignes ou des carrés, chaque tuile de ces lignes et carrés marque, même celles posées avant : elles gardent leurs effets.') }));
    let hl = null;
    const sec = (title, sub, kind, map) => {
      body.append(h('div.lbl', { text: title }), h('p.fxsub', { text: sub }));
      const list = h('div.fxlist');
      for (const id of Object.keys(map)) {
        const def = map[id];
        let pic;
        if (kind === 'ed' && def.talOnly) { pic = h('div.fxtal-ic', { html: N.icon('spark4') }); }
        else pic = U.tileEl(kind === 'enh' ? { d: 7, enh: id } : kind === 'seal' ? { d: 7, seal: id } : { d: 7, ed: id });
        const d = typeof def.d === 'function' ? def.d(null) : def.d;
        const row = h('div.fxrow' + (focus === kind + ':' + id ? '.hl' : ''), null, [
          h('div.fxpic', null, pic),
          h('div.fxt', null, [
            h('b', { text: def.n }),
            h('span', { html: U.rich(d) }),
            kind === 'ed' && !def.talOnly && def.tal ? h('small', { html: U.rich('Sur un talisman : ' + def.tal) }) : null,
            h('small.fxhow', { html: U.rich('Où la trouver : ' + def.how) }),
          ]),
        ]);
        if (focus === kind + ':' + id) hl = row;
        list.append(row);
      }
      body.append(list);
    };
    sec('Améliorations', 'Une seule par tuile : une nouvelle amélioration remplace l’ancienne. Les tuiles des paquets du Bazar en ont parfois une.', 'enh', N.ENH);
    sec('Sceaux', 'Un seul par tuile. Le sceau agit à un moment précis : quand la tuile marque, quand tu la poses, en fin d’épreuve ou quand tu la défausses.', 'seal', N.SEALS);
    sec('Éditions', 'Une seule par tuile ou par talisman. On en trouve aussi sur les tuiles des paquets et les talismans du Bazar.', 'ed', N.EDS);
    U.modal('Effets des tuiles', body);
    if (hl) setTimeout(() => hl.scrollIntoView({ block: 'center' }), 60);
  };
  U.openTiles = function () {
    if (!U.run) return;
    U.sfx && U.sfx('button');
    U.modal('Mes tuiles', h('div.mb', null, U.tilesView()));
  };

  // ───── Leçons interactives (facultatives)
  U.LESSONS = [
    { fk: 'lig', title: 'La ligne', T: [RC(4, 1), RC(4, 4), RC(4, 7)], goals: [4],
      say: 'Pose chaque tuile là où son chiffre est le bon, comme au sudoku : jamais deux fois le même chiffre dans une rangée, une colonne ou un carré. <k>Complète la rangée dorée</k>, puis touche <k>Jouer</k>.',
      win: '<k>Ligne !</k> Les 9 cases de la rangée ont toutes marqué. Leurs <c>Chips</c> s’additionnent, puis sont multipliés par le <m>Mult</m> : c’est ton score.' },
    { fk: 'blo', title: 'Le carré', T: [RC(0, 6), RC(1, 8), RC(2, 7)], goals: [20],
      say: 'Un carré 3×3 rempli compte aussi. <k>Complète le carré doré</k>, puis joue.',
      win: '<k>Carré !</k> Une ligne ou un carré : un seul élément complété en un coup.' },
    { fk: 'tio', title: 'Le trio', acc: 3, goals: [],
      say: 'Trois tuiles du <k>même chiffre</k> posées dans une seule main forment un <k>Trio</k>, même sans rien compléter. Comme au sudoku, chacune va dans sa propre rangée, sa colonne et son carré. <k>Pose tes trois {d} sur les cases dorées</k>, puis joue.',
      win: '<k>Trio !</k> Plus ton sac contient d’un même chiffre, plus ces figures reviennent : <k>Quatuor</k> pour 4 tuiles, <k>Quintette</k> pour 5. La grille s’adapte à ton sac et laisse plus de cases vides pour tes chiffres nombreux.' },
    { fk: 'cro', title: 'La croix', T: [RC(1, 2), RC(6, 2), RC(6, 7)], goals: [6, 11],
      say: 'Complète <k>en un seul coup</k> la rangée et la colonne dorées. Elles se croisent sur une case.',
      win: '<k>Croix !</k> Une rangée et une colonne d’un coup : la figure vaut bien plus qu’une Ligne.' },
    { fk: 'tri', title: 'Le triple', T: [RC(4, 4), RC(4, 0), RC(0, 4), RC(3, 5)], goals: [4, 13, 22],
      say: 'Une rangée, une colonne et un carré passent par la même case. <k>Complète les trois en un seul coup.</k>',
      win: '<k>Triple !</k> Plus tu complètes de lignes et de carrés en un coup, plus ça rapporte : Double, Triple, Quadruple…' },
    { fk: 'ple', title: 'La plénitude', T: [RC(1, 1), RC(4, 4), RC(7, 7)], goals: 'all',
      say: 'Il ne reste que trois cases dans toute la grille. <k>Remplis-les toutes en un seul coup</k> pour la figure suprême.',
      win: '<k>Plénitude !</k> Toute la grille d’un coup : la meilleure figure du jeu, et une grille neuve en prime.' },
  ];

  // Construit la grille d'une leçon : les unités visées sont pleines sauf les cases T ; ailleurs, la grille ressemble à une partie en cours.
  function lessonGrid(run, L) {
    const pz = S.puzzle(E.R(run), { givens: 32, level: 1 });
    const sol = pz.sol;
    // leçon d'accord : les cases d'un même chiffre dans trois carrés en diagonale
    let Tl = L.T;
    if (L.acc) {
      const d = 1 + E.R(run).int(9);
      Tl = [0, 4, 8].map((b) => S.UNITS[18 + b].find((i) => sol[i] === d));
      run.lesson.d = d;
    }
    const goalCells = new Set();
    const goalUnits = L.goals === 'all' ? [] : L.goals;
    goalUnits.forEach((u) => S.UNITS[u].forEach((i) => goalCells.add(i)));
    const T = new Set(Tl);
    const val = sol.slice();
    if (L.goals !== 'all') {
      for (let i = 0; i < 81; i++) if (!pz.puz[i] && !goalCells.has(i)) val[i] = 0;
      // chaque autre unité qui touche une case T doit garder au moins une case vide (sinon elle se compléterait aussi)
      for (const t of T) for (const u of S.CELL_UNITS[t]) {
        if (goalUnits.includes(u)) continue;
        if (S.UNITS[u].some((i) => !T.has(i) && !val[i])) continue;
        const free = S.UNITS[u].find((i) => !T.has(i) && !goalCells.has(i));
        if (free != null) val[free] = 0;
      }
    }
    T.forEach((i) => (val[i] = 0));
    const g = { puz: val.slice(), sol, val, own: new Array(81).fill(0), rev: new Array(81).fill(0), hid: new Array(81).fill(0), notes: new Array(81).fill(0), rot: 0 };
    return { g, T: Tl, goal: L.goals === 'all' ? new Set(Array.from({ length: 81 }, (_, i) => i)) : L.acc ? new Set(Tl) : goalCells };
  }
  function lessonSetup(run, i) {
    const L = U.LESSONS[i];
    run.lesson.i = i;
    run.lesson.done = false;
    run.phase = 'select';
    run.bi = 0;
    run.blinds.forEach((b, k) => (b.st = k ? 'up' : 'next'));
    E.selectBlind(run);
    const B = run.B;
    const { g, goal, T } = lessonGrid(run, L);
    B.grid = g;
    B.target = 1e9;
    B.plays = 9;
    B.discards = 5;
    B.pend = [];
    B.disc = [];
    // main : exactement les chiffres utiles + deux intrus
    const need = T.map((c) => g.sol[c]);
    const used = new Set();
    const pick = (d) => { const t = run.tiles.find((x) => x.d === d && !x.enh && !used.has(x.uid)); if (t) used.add(t.uid); return t && t.uid; };
    const hand = need.map(pick);
    const others = [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((d) => !need.includes(d));
    E.R(run).shuffle(others).slice(0, 2).forEach((d) => hand.push(pick(d)));
    B.hand = hand.filter((u) => u != null);
    B.draw = E.R(run).shuffle(run.tiles.map((t) => t.uid).filter((u) => !used.has(u)));
    E.sortHand(run);
    run.lesson.goal = goal;
  }
  U.askLessons = function () {
    const body = h('div.mb', null, [
      h('p', { html: U.rich('Six petites leçons sur une vraie grille pour apprendre les figures : <k>Ligne</k>, <k>Carré</k>, <k>Trio</k>, <k>Croix</k>, <k>Triple</k> et <k>Plénitude</k>. Environ deux minutes. Ta partie en cours n’est pas touchée.') }),
      h('div.figlist.mini', null, ['lig', 'blo', 'tio', 'cro', 'tri', 'ple'].map((k) => h('div.fig', null, [h('div.fp', { html: N.figPicto(k, 40) }), h('div.ft', null, h('div.fn', null, h('b', { text: N.FIG_BY[k].n })))]))),
      h('div.menu', { style: { width: '100%', flexDirection: 'row', marginTop: '12px' } }, [
        h('button.btn.ghost', { text: 'Plus tard', style: { flex: 1 }, on: { click: () => U.closeModal() } }),
        h('button.btn.gold', { text: 'Commencer', style: { flex: 1.4 }, on: { click: () => { U.closeModal(true); U.startLessons(0); } } }),
      ]),
    ]);
    U.modal('Leçons', body);
  };
  U.startLessons = function (i) {
    N.LESSON = true;
    if (U.closeBubble) U.closeBubble();
    document.querySelectorAll('.coach').forEach((c) => c.remove());
    const run = E.newRun({ deck: 'ivoire', stake: 0, seed: 'LECONS' + Date.now() % 1000 });
    run.lesson = { i: 0 };
    run.met = [1, 2, 3, 4, 5, 6, 7, 8, 9];
    lessonSetup(run, i || 0);
    U.enterRun(run);
    U.lessonPanel();
    U.sfx('open');
  };
  U.lessonPanel = function (state) {
    const run = U.run;
    if (!run || !run.lesson || !R()) return;
    const L = U.LESSONS[run.lesson.i];
    const n = U.LESSONS.length, last = run.lesson.i === n - 1;
    const el = R().lesson || (R().lesson = h('div.lesson'));
    if (!el.parentNode) R().root.prepend(el);
    el.innerHTML = '';
    el.className = 'lesson' + (state === 'win' ? ' win' : state === 'miss' ? ' miss' : '');
    const head = h('div.lh', null, [
      h('div.lpic', { html: N.figPicto(L.fk, 46) }),
      h('div', null, [h('div.lk', { text: 'Leçon ' + (run.lesson.i + 1) + ' sur ' + n }), h('div.lt', { text: L.title })]),
      h('button.icon-btn', { 'aria-label': 'Quitter les leçons', html: N.icon('close'), on: { click: () => U.endLessons() } }),
    ]);
    const txt = (state === 'win' ? L.win : state === 'miss' ? run.lesson.miss : L.say).replace('{d}', run.lesson.d || '');
    const acts = h('div.la');
    if (state === 'win') {
      if (!last) acts.append(h('button.btn.gold.small', { text: 'Leçon suivante', on: { click: () => U.lessonGo(run.lesson.i + 1) } }));
      else {
        acts.append(
          h('button.btn.ghost.small', { text: 'Les figures', on: { click: () => U.openFigures() } }),
          h('button.btn.gold.small', { text: 'Jouer une partie', on: { click: () => U.endLessons('setup') } }));
      }
    } else {
      acts.append(h('button.btn.ghost.small', { text: 'Recommencer', on: { click: () => U.lessonGo(run.lesson.i) } }));
      if (run.lesson.i < n - 1) acts.append(h('button.btn.ghost.small', { text: 'Passer', on: { click: () => U.lessonGo(run.lesson.i + 1) } }));
    }
    el.append(head, h('p.lx', { html: U.rich(last && state === 'win' ? L.win + ' <br>Tu connais maintenant les figures. En partie, atteins l’objectif de score de chaque épreuve avant d’avoir épuisé tes mains.' : txt) }), acts);
  };
  const R = () => U.R;
  U.lessonGo = function (i) {
    const run = U.run;
    if (!run || !run.lesson || U.busy) return;
    U.sel = [];
    lessonSetup(run, i);
    U.refresh();
    U.lessonPanel();
    U.sfx('button');
  };
  U.lessonAfterPlay = function (res) {
    const run = U.run;
    if (!run || !run.lesson || !res || !res.ok) return;
    const B = run.B, L = U.LESSONS[run.lesson.i];
    B.plays = 9;
    B.discards = Math.max(B.discards, 5);
    if (res.fk === L.fk) {
      run.lesson.done = true;
      if (run.lesson.i === U.LESSONS.length - 1) { N.Profile.data.lessonsDone = true; N.Profile.save(true); }
      U.sfx('win');
      N.FX.rain({ n: 40, color: 'rainbow' });
      U.lessonPanel('win');
    } else {
      const got = N.FIG_BY[res.fk].n;
      run.lesson.miss = res.fk === 'esq'
        ? 'Presque ! Ce coup n’a rien complété : il reste des cases vides dans la zone dorée. Touche <k>Recommencer</k> pour réessayer.'
        : 'Tu as fait un <k>' + got + '</k>, pas un <k>' + N.FIG_BY[L.fk].n + '</k>. Touche <k>Recommencer</k> pour réessayer.';
      U.lessonPanel('miss');
    }
    U.refresh();
  };
  U.endLessons = function (dest) {
    N.LESSON = false;
    document.querySelectorAll('.coach').forEach((c) => c.remove());
    if (U.R && U.R.lesson) { U.R.lesson.remove(); U.R.lesson = null; }
    U.stopTimer && U.stopTimer();
    U.closeModal(true);
    U.closeSheet && U.closeSheet(true);
    U.run = null;
    if (dest === 'setup') U.showSetup(); else U.showTitle();
  };
  // Proposé une seule fois, au lancement de la toute première partie (jamais imposé)
  U.offerLessons = function (onPlay) {
    const P = N.Profile.data;
    if (P.lessonsDone || P.lessonsOffered || (P.stats && P.stats.runs > 0)) return false;
    P.lessonsOffered = true;
    N.Profile.save(true);
    const body = h('div.mb', null, [
      h('p', { html: U.rich('Première partie ? Une <k>leçon interactive de deux minutes</k> t’apprend les figures : ce qui rapporte des points, et comment. Tu pourras aussi la faire plus tard depuis <k>Comment jouer</k>.') }),
      h('div.menu', { style: { width: '100%', flexDirection: 'row' } }, [
        h('button.btn.ghost', { text: 'Jouer directement', style: { flex: 1 }, on: { click: () => { U.closeModal(true); onPlay(); } } }),
        h('button.btn.gold', { text: 'Faire la leçon', style: { flex: 1 }, on: { click: () => { U.closeModal(true); U.startLessons(0); } } }),
      ]),
    ]);
    U.modal('Bienvenue', body, { sticky: true });
    return true;
  };
  // Choix depuis « Comment jouer »
  U.openLearn = function () {
    const big = (title, sub, fn, cls) => h('button.btn.wide.learnbtn' + (cls || '.ghost'), { on: { click: fn } }, [h('span', null, [h('b', { text: title }), h('small', { text: sub })])]);
    const body = h('div.mb', null, h('div.menu', { style: { width: '100%' } }, [
      big('Leçons interactives', 'Apprends les figures en jouant · 2 min', () => { U.closeModal(true); U.startLessons(0); }, '.gold'),
      big('Les figures', 'Ce que rapporte chaque combinaison', () => { U.closeModal(true); U.openFigures(); }),
      big('Effets des tuiles', 'Améliorations, sceaux et éditions', () => { U.closeModal(true); U.openEffects(); }),
      big('Règles du jeu', 'Épreuves, Bazar, talismans, Intelligences…', () => { U.closeModal(true); U.openHelp(); }),
    ]));
    U.modal('Comment jouer', body);
  };
})();

/* NOVEM — panneaux : choix des épreuves, encaissement, boutique, paquets, fin de partie */
(function () {
  const U = N.UI, h = U.h, E = N.E, R = U.R;

  // ───── Choix de l'épreuve
  U.renderSelect = function (main) {
    const run = U.run;
    main.innerHTML = '';
    const wrap = h('div.selectp');
    const glyph = N.SPHERE_GLYPHS[(run.ante - 1) % 9];
    wrap.append(h('div.selh', null, [
      h('div.kick', { text: E.chal(run) ? 'Défi · Sphère ' + N.roman(run.ante) + ' sur ' + N.roman(E.goalAnte(run)) : run.ante <= 9 ? 'Sphère ' + N.roman(run.ante) + ' sur IX' : 'Mode infini · Sphère ' + run.ante }),
      h('h3', null, [h('span.gl', { text: glyph }), document.createTextNode(E.sphereName(run.ante))]),
      h('p', { text: run.ante <= 9 ? 'Vaincs les trois épreuves pour t’élever vers la sphère suivante.' : 'Jusqu’où monteras-tu ?' }),
    ]));
    wrap.append(h('div.seltools', null, [
      h('button.btn.ghost.small', { html: N.icon('bag', 'width="18" height="18"') + '<span>Mes tuiles</span>', on: { click: () => U.openTiles() } }),
      h('button.btn.ghost.small', { html: N.figPicto('cro', 20) + '<span>Les figures</span>', on: { click: () => U.openFigures() } }),
      h('button.btn.ghost.small', { html: N.icon('gem', 'width="18" height="18"') + '<span>Effets</span>', on: { click: () => U.openEffects() } }),
    ]));
    const P = N.intelFor(run.ante);
    if (!U._quote || U._quote.ante !== run.ante || U._quote.id !== P.id) U._quote = { ante: run.ante, id: P.id, text: U.pickLine(P, 'start') };
    const rf = N.Face.make(P);
    const ruler = h('div.ruler', { role: 'button', 'aria-label': P.n }, [rf.el, h('div', { style: { minWidth: 0 } }, [h('h4', { text: P.n }), h('div.rt', { text: P.t }), h('div.rq', { text: '« ' + U._quote.text + ' »' })])]);
    ruler.addEventListener('click', () => U.openIntel(P));
    wrap.append(ruler);
    run.blinds.forEach((bl, i) => {
      const target = E.blindTarget(run, i), reward = E.blindReward(run, i);
      let col = '#2a3fb8', icon = 'spark4';
      if (bl.kind === 'big') { col = '#b98a2e'; icon = 'star5'; }
      if (bl.kind === 'boss') { const b = N.BOSS_BY[bl.boss]; col = b.col; icon = b.icon; }
      const card = h('div.bl.' + bl.st);
      const disc = h('div.disc', { html: N.icon(icon) });
      disc.style.background = col;
      card.append(disc, h('div', null, [
        h('h4', { text: E.blindName(run, i) }),
        h('div.meta', { html: 'Objectif <b>' + N.fmt(target) + '</b><span>Récompense <span class="tx-g">' + (reward ? '$' + reward : '—') + '</span></span>' + (bl.kind === 'boss' ? '<span>Convoqué par <b class="tx-k" style="font:inherit">' + N.esc(P.n) + '</b></span>' : '') }),
      ]));
      if (bl.kind === 'boss') card.append(h('div.curse', { html: '<b class="tx-k">Malédiction</b> — ' + U.rich(N.BOSS_BY[bl.boss].d) + (E.exorcised(run) ? ' <span class="tx-i">(désactivée par l’Exorciste)</span>' : '') }));
      else if (bl.pres && bl.st !== 'done') {
        const pd = N.PRESAGE_BY[bl.pres.id];
        card.append(h('div.curse', null, h('div.pres', null, [
          h('div.pi', { html: N.icon(pd.icon) }),
          h('div', { html: (bl.st === 'skip' ? 'Présage obtenu : ' : 'En passant : ') + '<b class="tx-k">' + N.esc(pd.n) + '</b> — ' + U.rich(pd.d + (bl.pres.fk ? ' (' + N.FIG_BY[bl.pres.fk].n + ')' : '')) }),
        ])));
      }
      if (bl.st === 'done') card.append(h('span.stamp', { text: 'Vaincue' }));
      if (bl.st === 'skip') card.append(h('span.stamp', { text: 'Passée' }));
      if (bl.st === 'next') {
        const acts = h('div.acts', null, [h('button.btn.gold', { text: 'Affronter', on: { click: () => U.doSelect() } })]);
        if (bl.kind !== 'boss') acts.append(h('button.btn.ghost', { text: 'Passer', on: { click: () => U.doSkip() } }));
        card.append(acts);
      }
      wrap.append(card);
    });
    main.append(wrap);
    U.maybeIntro();
  };
  U.doSelect = async function () {
    const run = U.run;
    if (U.busy || U._dialog) return;
    const res = E.selectBlind(run);
    if (!res.ok) return;
    U.sel = []; U.notes = false; U.cur = -1; U.hlDigit = 0;
    const boss = run.B.boss && E.boss(run);
    U.sfx('open');
    N.Audio.mood(run.B.boss ? 'boss' : 'blind');
    N.FX.mood(run.B.boss ? 'boss' : 'blind');
    U.refresh();
    U.quickEvents(res.ev);
    U.save();
    if (run.B.boss) {
      if ((U.S().talk || 'all') === 'none') { if (boss) U.toast('<k>' + N.BOSS_BY[run.B.boss].n + '</k> : ' + N.BOSS_BY[run.B.boss].d, 'long'); }
      else { U.busy = true; await U.bossIntro(); U.busy = false; }
    } else U.say('start', { p: 0.85 });
    U.startTimer();
    U.coachStep('start');
  };
  U.doSkip = function () {
    const run = U.run;
    if (U.busy) return;
    const res = E.skipBlind(run);
    if (!res.ok) return;
    U.sfx('whoosh');
    U.quickEvents(res.ev);
    if (run.phase === 'pack') U.sfx('pack');
    U.refresh();
    U.save();
    if (run.phase === 'select') setTimeout(() => U.say('skip'), 300);
  };

  // ───── Encaissement
  U.renderCash = function (main) {
    const run = U.run, cash = run.cash;
    main.innerHTML = '';
    if (!cash) return;
    if (!cash.shown) { cash.shown = 1; U.quickEvents(cash.ev); }
    const p = h('div.cash.panel');
    p.append(h('h3.orn-h', { text: cash.kind === 'boss' ? 'Gardien vaincu !' : 'Épreuve réussie !' }), h('div.sub', { html: 'Score <b>' + N.fmt(cash.score) + '</b> pour un objectif de ' + N.fmt(cash.target) }));
    cash.lines.forEach((l, i) => {
      const line = h('div.cline', null, [h('span', { text: l.label + (l.n ? ' (' + l.n + ')' : '') }), h('b', { text: '$' + l.v })]);
      line.style.animationDelay = 250 + i * 220 + 'ms';
      p.append(line);
      setTimeout(() => U.sfx('coin'), 250 + i * 220);
    });
    p.append(h('div.ctotal', null, [h('span', { text: 'Total' }), h('b', { text: '$' + cash.total })]));
    if (cash.kind === 'boss' && !run.lesson) {
      const n = E.emptyCells(run), X = E.EXT;
      if (cash.ext === 'plen') p.append(h('div.plen.got', { html: U.rich('<k>Plénitude !</k> Toutes tes figures ont gagné un niveau.') }));
      else if (E.canExtend(run)) {
        p.append(h('div.plen', null, [
          h('p', { html: U.rich('<k>Plénitude</k> : remplis ' + (n > 1 ? 'les <k>' + n + ' cases</k> restantes' : 'la <k>dernière case</k>') + ' en ' + X.hands + ' mains. <g>+$' + X.gain + '</g> et <k>+1 niveau à toutes tes figures</k>, sans risque.') }),
          h('button.btn.jade.wide', { text: 'Finir la grille', on: { click: () => U.startExt() } }),
        ]));
      } else if (!cash.ext && n > X.cells) p.append(h('div.plen.far', { html: U.rich('Plénitude : il reste ' + n + ' cases vides, il en faut <k>' + X.cells + ' ou moins</k> pour pouvoir finir la grille.') }));
    }
    p.append(h('button.btn.gold.wide', { text: 'Encaisser $' + cash.total, on: { click: () => U.doCash() } }));
    main.append(p);
  };
  U.doCash = function () {
    const run = U.run;
    if (U.busy) return;
    const res = E.cashOut(run);
    if (!res.ok) return;
    U.sfx('buy');
    N.FX.burstEl(R.cash, { n: 20, color: 'money', speed: 3, type: 'star' });
    U.quickEvents(res.ev);
    if (run.phase === 'won') { U.refresh(); U.showOver(true); }
    else { N.Audio.mood('shop'); N.FX.mood('shop'); U.refresh(); U.coachStep('shop'); }
    U.save();
  };

  // ───── Boutique
  U.renderShop = function (main) {
    const run = U.run, sh = run.shop;
    main.innerHTML = '';
    if (!sh) return;
    const wrap = h('div.shop');
    const items = h('div.shelf', null, [h('div.lbl2', { text: 'Talismans et consommables' })]);
    sh.items.forEach((it, i) => {
      const card = it.type === 'tal' ? U.talCard({ id: it.id, ed: it.ed }) : U.consCard({ kind: it.type, id: it.id });
      const w = h('div.ware' + (it.sold ? '.sold' : '') + (it.cost === 0 ? '.free' : ''), null, [card, h('span.price', { text: it.cost === 0 ? 'Offert' : '$' + it.cost })]);
      w.addEventListener('click', () => U.openShopItem('items', i));
      items.append(w);
    });
    const row2 = h('div.shelf', null, [h('div.lbl2', { text: 'Reliques et paquets' })]);
    sh.relics.forEach((it, i) => {
      const w = h('div.ware' + (it.sold ? '.sold' : ''), null, [U.relicCard(it.id), h('span.price', { text: '$' + it.cost })]);
      w.addEventListener('click', () => U.openShopItem('relics', i));
      row2.append(w);
    });
    if (!sh.relics.length) row2.append(h('div.ware.sold', null, [h('div.card.rel', { html: '<div class="ic">' + N.icon('lock') + '</div>' }), h('span.price', { text: 'Épuisé' })]));
    sh.packs.forEach((it, i) => {
      const w = h('div.ware' + (it.sold ? '.sold' : '') + (it.cost === 0 ? '.free' : ''), null, [U.packCard(it.id), h('span.price', { text: it.cost === 0 ? 'Offert' : '$' + it.cost })]);
      w.addEventListener('click', () => U.openShopItem('packs', i));
      row2.append(w);
    });
    const acts = h('div.shopacts', null, [
      h('button.btn.ghost.tilesbtn', { 'aria-label': 'Mes tuiles', title: 'Mes tuiles', html: N.icon('bag', 'width="20" height="20"') + '<span>Tuiles</span>', on: { click: () => U.openTiles() } }),
      h('button.btn.blue' + (run.money < sh.rcost ? '.off' : ''), { html: N.icon('refresh', 'width="20" height="20"') + 'Relancer $' + sh.rcost, on: { click: () => U.doReroll() } }),
      h('button.btn.red', { text: 'Continuer', on: { click: () => U.doLeaveShop() } }),
    ]);
    wrap.append(items, row2, acts);
    main.append(wrap);
  };
  U.openShopItem = function (where, i) {
    const run = U.run, sh = run.shop, it = sh[where][i];
    if (!it || it.sold) return;
    let box;
    if (where === 'relics') box = U.relicInfo(it.id);
    else if (where === 'packs') box = U.packInfo(it.id);
    else if (it.type === 'tal') box = U.talInfo({ id: it.id, ed: it.ed });
    else box = U.consInfo({ kind: it.type, id: it.id });
    const poor = run.money < it.cost;
    const acts = h('div.acts');
    acts.append(h('button.btn.gold' + (poor ? '.off' : ''), { text: it.cost === 0 ? 'Prendre' : 'Acheter $' + it.cost, on: { click: () => U.buy(where, i, false) } }));
    if (where === 'items' && E.canBuyUse(run, it)) acts.append(h('button.btn.jade' + (poor ? '.off' : ''), { text: 'Acheter et utiliser', on: { click: () => U.buy(where, i, true) } }));
    box.append(acts);
    if (poor) box.append(h('p.tx-i', { text: 'Il te manque $' + (it.cost - run.money) + '.', style: { marginTop: '10px' } }));
    U.sheet(box);
  };
  U.buy = function (where, i, useNow) {
    const run = U.run;
    const res = E.buy(run, where, i, useNow);
    if (!res.ok) { U.toast(res.msg || 'Achat impossible.', 'bad'); return; }
    U.closeSheet();
    U.sfx('buy');
    N.FX.haptic();
    U.popEl(R.cash, '−$' + (run.shop ? (run.shop[where][i] || {}).cost || 0 : 0), 'g');
    if (res.pack) { U.sfx('pack'); N.FX.burst(innerWidth / 2, innerHeight / 2, { n: 40, color: 'gold', type: 'star', speed: 5 }); }
    U.quickEvents(res.ev);
    U.sel = [];
    U.refresh();
    const nw = res.ev && res.ev.find((e) => e.t === 'new');
    if (nw) { const el = R.tals.querySelector('.card[data-uid="' + nw.uid + '"]') || R.conss.querySelector('.card[data-uid="' + nw.uid + '"]'); if (el) { el.classList.add('wig'); N.FX.burstEl(el, { n: 14, color: 'gold', type: 'star' }); } }
    U.save();
  };
  U.doReroll = function () {
    const res = E.reroll(U.run);
    if (!res.ok) { U.toast(res.msg || 'Impossible.', 'bad'); return; }
    U.sfx('shuffle');
    U.refresh();
    U.save();
  };
  U.doLeaveShop = function () {
    const run = U.run;
    if (!E.leaveShop(run).ok) return;
    U.sfx('whoosh');
    N.Audio.mood('menu');
    N.FX.mood('blind');
    U.refresh();
    U.save();
  };

  // ───── Paquets
  U.renderPack = function (main) {
    const run = U.run, P = run.pack;
    main.innerHTML = '';
    if (!P) return;
    const def = N.PACK_BY[P.id];
    const wrap = h('div.selectp', { style: { alignItems: 'center', justifyContent: 'center' } });
    wrap.append(h('div.selh', null, [h('h3', { text: def.n }), h('p', { text: 'Choisis encore ' + P.picks + ' carte' + (P.picks > 1 ? 's' : '') + '. Touche une carte pour la voir.' })]));
    const opts = h('div.popts');
    P.opts.forEach((o, i) => {
      const el = h('div.popt' + (o.taken ? '.taken' : ''), null, [U.anyCard(o)]);
      el.style.animationDelay = i * 80 + 'ms';
      el.addEventListener('click', () => U.openPackOpt(i));
      opts.append(el);
    });
    wrap.append(opts, h('button.btn.ghost', { text: 'Passer', on: { click: () => U.packSkip() } }));
    main.append(wrap);
  };
  U.openPackOpt = function (i) {
    const run = U.run, P = run.pack, o = P.opts[i];
    if (!o || o.taken) return;
    let box;
    const acts = h('div.acts');
    if (o.type === 'tal') {
      box = U.talInfo({ id: o.id, ed: o.ed });
      acts.append(h('button.btn.gold', { text: 'Prendre', on: { click: () => U.packPick(i, false) } }));
    } else if (o.type === 'tui') {
      box = h('div', null, [U.infoHead(U.tileEl(o.tile), 'Tuile ' + o.tile.d, [U.tag('Tuile', '#f6eed8')]), h('div.desc', { html: U.rich(U.tileDesc(o.tile) || 'Une tuile ordinaire.') })]);
      acts.append(h('button.btn.gold', { text: 'Ajouter au coffret', on: { click: () => U.packPick(i, false) } }));
    } else {
      box = U.consInfo({ kind: o.type, id: o.id });
      const def = N.CONS_BY[o.type][o.id];
      const err = E.checkUse(run, def, U.sel, P.hand);
      if (def.sel) box.append(h('p.tx-i', { text: U.sel.length ? U.sel.length + ' tuile(s) sélectionnée(s).' : 'Sélectionne d’abord les tuiles visées, en bas de l’écran.' }));
      acts.append(h('button.btn.jade' + (err ? '.off' : ''), { text: 'Utiliser', on: { click: () => U.packPick(i, false) } }));
      if (E.consRoom(run) > 0) acts.append(h('button.btn.ghost', { text: 'Garder', on: { click: () => U.packPick(i, true) } }));
      if (err) box.append(h('p.tx-i', { text: err }));
    }
    box.append(acts);
    U.sheet(box);
  };
  U.packPick = function (i, keep) {
    const run = U.run;
    const res = E.packPick(run, i, U.sel.slice(), keep);
    if (!res.ok) { U.toast(res.msg || 'Impossible.', 'bad'); return; }
    U.closeSheet();
    U.sfx(keep ? 'card' : 'open');
    N.FX.burst(innerWidth / 2, innerHeight * 0.45, { n: 26, color: 'gold', type: 'star', speed: 4 });
    U.quickEvents(res.ev);
    U.sel = [];
    afterPack();
  };
  U.packSkip = function () {
    if (!E.packSkip(U.run).ok) return;
    U.sfx('whoosh');
    U.sel = [];
    afterPack();
  };
  function afterPack() {
    const run = U.run;
    U.refresh();
    if (run.phase === 'shop') { N.Audio.mood('shop'); N.FX.mood('shop'); }
    U.save();
  }

  // ───── Fin de partie
  U.showOver = function (win, abandoned) {
    const run = U.run;
    U.stopTimer();
    U.closeBubble();
    document.querySelectorAll('.coach').forEach((c) => c.remove());
    N.Audio.mood(win ? 'shop' : 'over');
    N.FX.mood(win ? 'win' : 'over');
    U.sfx(win ? 'victory' : 'lose');
    if (win) N.FX.rain({ n: 120, color: 'rainbow', every: 18 });
    const old = document.querySelector('.over');
    if (old) old.remove();
    const st = run.stats;
    const ov = h('div.over' + (win ? '.win' : ''));
    let txt;
    const ch = E.chal(run);
    if (win && ch) txt = 'Défi « ' + ch.n + ' » réussi : le Gardien de la Sphère ' + N.roman(ch.goal) + ' est tombé.';
    else if (win) txt = 'Tu as traversé les neuf sphères jusqu’au Premier Mobile. Le ciel entier est à toi.';
    else if (abandoned) txt = 'Partie abandonnée à la Sphère ' + run.ante + '.';
    else { const bl = run.blinds[Math.min(run.bi, 2)]; txt = 'Vaincu par ' + (bl.kind === 'boss' ? N.BOSS_BY[bl.boss].n : 'la ' + E.blindName(run, run.bi).toLowerCase()) + ', Sphère ' + run.ante + (run.B ? ' (' + N.fmt(run.B.score) + ' / ' + N.fmt(run.B.target) + ')' : '') + '.'; }
    const stats = h('div.stats');
    const add = (v, l) => stats.append(h('div.stat', null, [h('b', { text: v }), h('span', { text: l })]));
    add(N.fmt(st.best), 'Meilleure main' + (st.bestFig ? ' (' + N.FIG_BY[st.bestFig].n + ')' : ''));
    add(String(run.won && !run.endless ? E.goalAnte(run) : run.ante), 'Sphère atteinte');
    add(st.units, 'Unités complétées');
    add(st.plen, 'Plénitudes');
    add(run.seed, 'Graine');
    add(Math.max(1, Math.round((Date.now() - (run.t0 || Date.now())) / 60000)) + ' min', 'Durée');
    ov.append(h('h2', { text: win ? (ch ? 'Défi réussi !' : 'Victoire céleste !') : 'La chute' }), h('p', { text: txt }));
    if (win && !ch) {
      const row = h('div.silenced');
      N.INTEL.forEach((P) => { const f = N.Face.make(P, 'min(34px, 7.6vw)'); f.off(); row.append(f.el); });
      ov.append(row, h('p.tx-i', { text: 'Les neuf Intelligences se sont tues.' }));
    } else if (!abandoned && (U.S().talk || 'all') !== 'none') {
      const P = N.intelFor(run.ante);
      const f = N.Face.make(P, 76);
      f.set('rire');
      const said = h('div.said');
      const quote = h('div.overq', null, [f.el, h('div', null, [h('b', { text: P.n, style: { color: P.col } }), said])]);
      ov.append(quote);
      setTimeout(() => { f.talk(true); U.typeText(said, U.pickLine(P, 'lost'), P, () => { f.talk(false); f.set('rire'); }); }, 700);
    }
    ov.append(stats);
    const fresh = N.Profile.fresh || [];
    if (fresh.length) { ov.append(h('p', { html: 'Débloqué : <b class="tx-k">' + fresh.map(N.esc).join(', ') + '</b>' })); N.Profile.fresh = []; }
    const menu = h('div.menu');
    if (win && !ch) menu.append(h('button.btn.gold.wide', { text: 'Continuer en mode infini', on: { click: () => { ov.remove(); E.continueEndless(run); N.Audio.mood('shop'); N.FX.mood('shop'); U.refresh(); U.save(); } } }));
    if (ch) {
      if (win) N.Store.clearRun();
      menu.append(h('button.btn.gold.wide', { text: win ? 'Choisir un autre défi' : 'Retenter le défi', on: { click: () => { ov.remove(); if (win) { U.showTitle(); U.openChallenges(); } else U.startChallenge(ch.id, true); } } }));
    }
    menu.append(h('button.btn.red.wide', { text: 'Nouvelle partie', on: { click: () => { ov.remove(); if (win) N.Store.clearRun(); U.showSetup(); } } }));
    menu.append(h('button.btn.ghost.wide', { text: 'Menu principal', on: { click: () => { ov.remove(); U.showTitle(); } } }));
    ov.append(menu);
    document.getElementById('stage').append(ov);
  };
})();

/* NOVEM — menus : titre, nouvelle partie, options, cabinet (collection), règles */
(function () {
  const U = N.UI, h = U.h, E = N.E;

  function ringsSVG() {
    let s = '<svg class="rings" viewBox="-100 -100 200 200" fill="none" stroke="#e9c46a">';
    s += '<circle r="96" stroke-width=".6" opacity=".5"/><circle r="88" stroke-width="1.2" opacity=".7"/>';
    for (let i = 0; i < 72; i++) { const a = (i * Math.PI) / 36, r1 = i % 6 ? 88 : 82; s += `<line x1="${(r1 * Math.cos(a)).toFixed(1)}" y1="${(r1 * Math.sin(a)).toFixed(1)}" x2="${(94 * Math.cos(a)).toFixed(1)}" y2="${(94 * Math.sin(a)).toFixed(1)}" stroke-width=".7" opacity=".6"/>`; }
    s += '<ellipse rx="92" ry="30" stroke-width=".8" opacity=".45" transform="rotate(-20)"/><ellipse rx="92" ry="30" stroke-width=".8" opacity=".35" transform="rotate(40)"/><ellipse rx="30" ry="92" stroke-width=".6" opacity=".3"/>';
    for (let i = 0; i < 9; i++) { const a = (i * 2 * Math.PI) / 9 - Math.PI / 2; s += `<circle cx="${(70 * Math.cos(a)).toFixed(1)}" cy="${(70 * Math.sin(a)).toFixed(1)}" r="2.4" fill="#fff0bf" stroke="none" opacity=".8"/>`; }
    return s + '</svg>';
  }

  // ───── Titre
  U.showTitle = function () {
    U.run = null;
    U.stopTimer && U.stopTimer();
    U.closeSheet(true);
    U.closeModal(true);
    if (U.dropHudFace) U.dropHudFace();
    U._dialog = false;
    const stage = document.getElementById('stage');
    stage.innerHTML = '';
    N.Audio.mood('menu');
    N.FX.mood('menu');
    const saved = N.Store.loadRun();
    const scr = h('section.screen.title');
    const logo = h('div.logo-wrap', { html: ringsSVG() }, [h('div.logo', { text: 'NOVEM' })]);
    const menu = h('div.menu');
    if (saved) {
      const lbl = saved.phase === 'won' ? 'Continuer (victoire)' : 'Continuer · Sphère ' + saved.ante;
      menu.append(h('button.btn.gold.wide', { text: lbl, on: { click: () => { U.sfx('open'); U.enterRun(saved); } } }));
    }
    menu.append(h('button.btn' + (saved ? '.ghost' : '.gold') + '.wide', { text: 'Nouvelle partie', on: { click: () => { U.sfx('button'); if (saved && saved.phase !== 'won') U.confirm('Nouvelle partie ?', 'La partie en cours sera abandonnée.', 'Recommencer', () => { N.Profile.runEnd(saved, false); N.Store.clearRun(); U.showSetup(); }); else U.showSetup(); } } }));
    const half = (label, icon, fn, extra) => h('button.btn.ghost.half', { on: { click: () => { U.sfx('button'); fn(); } } }, [h('span.bic', { html: N.icon(icon) }), h('span', { text: label }), extra || null]);
    const nAch = N.Profile.achCount(), nDef = N.Profile.chalDone();
    menu.append(h('div.menu2', null, [
      half('Défis', 'target', () => U.openChallenges(), h('small.bn', { text: nDef + '/' + N.CHAL.length })),
      half('Succès', 'medal', () => U.openAchievements(), h('small.bn', { text: nAch + '/' + N.ACH.length })),
      half('Cabinet', 'books', () => U.openCollection()),
      half('Options', 'gear', () => U.openOptions()),
    ]));
    menu.append(h('button.btn.ghost.wide', { text: 'Comment jouer', on: { click: () => { U.sfx('button'); U.openLearn(); } } }));
    scr.append(logo, h('div.tagline', { text: 'Sudoku roguelike · Neuf sphères, neuf Intelligences à faire taire' }), menu);
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const standalone = navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
    const foot = h('div.foot', { text: 'NOVEM v' + N.VERSION + (ios && !standalone ? ' · Pour l’installer : Partager → Sur l’écran d’accueil' : '') });
    scr.append(foot);
    stage.append(scr);
    // succès mérités par la progression d'avant la mise à jour : un seul message
    if (N.Profile.retro) { const k = N.Profile.retro; N.Profile.retro = 0; setTimeout(() => U.toast('<span class="achic">' + N.icon('medal', 'width="20" height="20"') + '</span><span><k>' + k + ' succès</k> débloqués grâce à ta progression. Retrouve-les dans <k>Succès</k>.</span>', 'ach'), 900); }
    U.flushAch && U.flushAch();
    // nouveautés de la version : une seule fois, pour les joueurs qui avaient déjà joué
    const P = N.Profile.data;
    if (P.news !== '1.5' && (P.stats.runs > 0 || P.stats.plays > 0)) { P.news = '1.5'; N.Profile.save(true); setTimeout(() => U.openNews(), 700); }
    else if (P.news !== '1.5') { P.news = '1.5'; N.Profile.save(); }
  };
  U.openNews = function () {
    const T = (d, cls) => { const e = U.tileEl({ d }); if (cls) e.classList.add(cls); return e; };
    const body = h('div.mb', null, [
      h('p.figintro', { html: U.rich('<k>L’empilement</k> : un sac rempli d’un même chiffre devient une vraie stratégie.') }),
      h('div.stackdemo', { 'aria-hidden': 'true' }, [h('div.sd', null, [T(6), T(6, 'sdtop')]), h('span', { text: '= 6 sur 6' })]),
      h('p', { html: U.rich('Quand les <k>9 cases</k> d’un chiffre sont remplies, pose tes autres tuiles de ce chiffre <k>par-dessus</k>. Elles marquent leurs Chips et comptent pour le <k>Trio</k>, le <k>Quatuor</k> et le <k>Quintette</k>.') }),
      h('p', { html: U.rich('<k>La Plénitude devient possible</k> : si tu bats un Gardien avec 20 cases vides ou moins, tu reçois 4 mains de plus pour finir la grille. À gagner : <g>+$10</g> et <k>+1 niveau à toutes tes figures</k>.') }),
      h('p', { html: U.rich('Trois nouveaux talismans : <k>Faussaire</k> (empile sans attendre les 9 cases), <k>Tour de Babel</k> (son Mult grandit à chaque tuile empilée) et <k>Enlumineur</k> (révèle une case après chaque main).') }),
      h('p.tx-i', { text: 'C’est facultatif. Ta progression et ta partie en cours sont conservées.' }),
      h('div.menu', { style: { width: '100%', flexDirection: 'row', marginTop: '8px' } }, [
        h('button.btn.gold', { text: 'Compris', style: { flex: 1 }, on: { click: () => U.closeModal(true) } }),
      ]),
    ]);
    U.modal('Nouveautés', body);
  };

  // ───── Nouvelle partie
  U.showSetup = function () {
    const P = N.Profile.data;
    let deck = P.lastDeck && N.Profile.deckUnlocked(P.lastDeck) ? P.lastDeck : 'ivoire';
    let stake = Math.min(P.lastStake || 0, P.maxStake);
    const stage = document.getElementById('stage');
    stage.innerHTML = '';
    const scr = h('section.screen.setup');
    const decks = h('div.decks');
    const deckDesc = h('div.stake-d');
    const stakes = h('div.stakes');
    const stakeDesc = h('div.stake-d');
    const seed = h('input', { type: 'text', maxlength: '12', placeholder: 'Aléatoire', title: 'Saisis une graine pour rejouer exactement la même partie', autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false' });
    const drawDecks = () => {
      decks.innerHTML = '';
      for (const d of N.DECKS) {
        const ok = N.Profile.deckUnlocked(d.id);
        const box = h('div.box', null, [h('b', { html: ok ? '' : N.icon('lock', 'width="30" height="30"') })]);
        box.style.background = `linear-gradient(150deg, ${d.col}, #0b1146 130%)`;
        if (ok) box.firstChild.textContent = '9';
        const el = h('button.deck' + (d.id === deck ? '.sel' : '') + (ok ? '' : '.locked'), null, [box, h('h4', { text: d.n }), h('p', { html: U.rich(ok ? d.d : 'À débloquer : ' + d.unlock.d) })]);
        el.addEventListener('click', () => { if (!ok) { U.toast('Coffret verrouillé : ' + d.unlock.d); return; } deck = d.id; U.sfx('tick'); drawDecks(); });
        decks.append(el);
      }
      const dd = N.DECK_BY[deck];
      deckDesc.innerHTML = '<b class="tx-k">' + N.esc(dd.n) + '</b> — ' + U.rich(dd.d);
    };
    const drawStakes = () => {
      stakes.innerHTML = '';
      N.STAKES.forEach((s, i) => {
        const ok = N.Profile.stakeUnlocked(i);
        const b = h('button.stake' + (i === stake ? '.sel' : '') + (ok ? '' : '.locked'), { text: N.roman(i + 1) });
        b.addEventListener('click', () => { if (!ok) { U.toast('Gagne une partie en veille ' + N.roman(i) + ' pour débloquer celle-ci.'); return; } stake = i; U.sfx('tick'); drawStakes(); });
        stakes.append(b);
      });
      const inc = N.STAKES.slice(1, stake + 1).map((s) => s.d);
      stakeDesc.innerHTML = '<b class="tx-k">' + N.STAKES[stake].n + '</b> — ' + (stake === 0 ? N.STAKES[0].d : U.rich(inc.join(' '))) + (P.deckWins[deck] ? '' : '');
    };
    drawDecks();
    drawStakes();
    const go = h('button.btn.red.wide', { text: 'Commencer la partie', on: { click: () => {
      P.lastDeck = deck; P.lastStake = stake; N.Profile.save();
      U.sfx('open');
      const start = () => {
        const run = E.newRun({ deck, stake, seed: seed.value.trim() || undefined });
        N.Store.saveRun(run);
        U.enterRun(run);
      };
      if (!U.offerLessons(start)) start();
    } } });
    scr.append(
      h('div.bar', null, [h('button.icon-btn', { html: N.icon('back'), 'aria-label': 'Retour', on: { click: () => U.showTitle() } }), h('h2', { text: 'Nouvelle partie' })]),
      h('div.scroll', null, [h('div.lbl', { text: 'Coffret de tuiles' }), decks, deckDesc, h('div.lbl', { text: 'Veille (difficulté)' }), stakes, stakeDesc, h('div.lbl', { text: 'Graine (facultative)' }), h('div.seed', null, seed)]),
      h('div.go', null, go)
    );
    stage.append(scr);
  };

  // ───── Entrée dans une partie
  U.enterRun = function (run) {
    U.run = run;
    U.sel = []; U.notes = false; U.cur = -1; U.hlDigit = 0; U.busy = false; U.animating = false;
    U.closeSheet(true); U.closeModal(true);
    U.buildRun();
    U.refresh();
    const ph = run.phase;
    const boss = run.B && run.B.boss && E.boss(run);
    if (ph === 'blind') { N.Audio.mood(boss ? 'boss' : 'blind'); N.FX.mood(boss ? 'boss' : 'blind'); U.startTimer(); U.coachStep('start'); }
    else if (ph === 'shop' || ph === 'pack' || ph === 'cash') { N.Audio.mood('shop'); N.FX.mood('shop'); }
    else { N.Audio.mood('menu'); N.FX.mood('blind'); }
    if (ph === 'over') U.showOver(false);
    if (ph === 'won') U.showOver(true);
    requestAnimationFrame(() => { U.layout(); if (U.mainMode === 'board') U.paintBoard(); });
  };

  // ───── Options
  U.openOptions = function () {
    const s = U.S();
    const body = h('div.mb');
    const slider = (key, label, sub) => {
      const inp = h('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(s[key]) });
      inp.addEventListener('input', () => { s[key] = +inp.value; U.applySettings(); N.Profile.save(); });
      inp.addEventListener('change', () => U.sfx('chip', 4));
      body.append(h('div.opt', null, [h('div.ol', { html: label + (sub ? '<small>' + sub + '</small>' : '') }), inp]));
    };
    const seg = (key, label, opts, sub) => {
      const box = h('div.seg');
      const draw = () => { box.innerHTML = ''; opts.forEach(([v, l]) => box.append(h('button' + (s[key] === v ? '.on' : ''), { text: l, on: { click: () => { s[key] = v; U.applySettings(); N.Profile.save(); U.sfx('tick'); draw(); } } }))); };
      draw();
      body.append(h('div.opt', null, [h('div.ol', { html: label + (sub ? '<small>' + sub + '</small>' : '') }), box]));
    };
    const tog = (key, label, sub) => {
      const b = h('button.tog' + (s[key] ? '.on' : ''), { 'aria-label': label });
      b.addEventListener('click', () => { s[key] = !s[key]; b.classList.toggle('on', s[key]); U.applySettings(); N.Profile.save(); U.sfx('tick'); if (U.run && U.mainMode === 'board') U.paintBoard(); });
      body.append(h('div.opt', null, [h('div.ol', { html: label + (sub ? '<small>' + sub + '</small>' : '') }), b]));
    };
    slider('music', 'Musique');
    slider('sfx', 'Effets sonores');
    seg('speed', 'Vitesse du décompte', [[1, 'Normale'], [2, 'Rapide'], [3, 'Éclair']]);
    seg('fx', 'Effets visuels', [['full', 'Complets'], ['low', 'Réduits']], 'Réduits : économise la batterie.');
    seg('talk', 'Dialogues des Intelligences', [['all', 'Tous'], ['key', 'Essentiels'], ['none', 'Aucun']], 'Essentiels : seulement les présentations, les Gardiens et les défaites.');
    tog('assist', 'Aide visuelle', 'Grise les cases où le chiffre choisi est impossible.');
    tog('autoNotes', 'Candidats automatiques', 'Affiche les chiffres possibles dans chaque case vide.');
    tog('haptics', 'Vibrations', 'Retour tactile (iPhone avec iOS 18 ou plus).');
    tog('playback', 'Son même en mode silencieux', 'iPhone : ignore le bouton silencieux.');
    // Sauvegarde : transférer sa progression d'un appareil ou d'une adresse à l'autre
    body.append(h('div.lbl', { text: 'Ma progression', style: { marginTop: '16px' } }),
      h('p.optnote', { html: U.rich('Elle est gardée sur cet appareil et <k>conservée à chaque mise à jour</k>. Pour la retrouver ailleurs (autre iPhone, iPad, ordinateur, application installée), copie ton code ici puis importe-le là-bas.') }),
      h('div.savebtns', null, [
        h('button.btn.ghost.small', { text: 'Copier mon code', on: { click: () => { U.closeModal(true); U.openExport(); } } }),
        h('button.btn.ghost.small', { text: 'Importer un code', on: { click: () => { U.closeModal(true); U.openImport(); } } }),
      ]));
    if (N.Store.hasBackup()) body.append(h('button.btn.ghost.small.wide', { text: 'Annuler la dernière importation', style: { marginTop: '8px' }, on: { click: () => U.confirm('Annuler l’importation ?', 'Ta progression d’avant la dernière importation sera remise en place.', 'Restaurer', () => { if (N.Store.restoreBackup()) { U.applySettings(); U.showTitle(); U.toast('Progression précédente restaurée.', 'good'); } }) } }));
    body.append(h('div', { style: { marginTop: '18px' } }, h('button.btn.red.small.wide', { text: 'Réinitialiser la progression', on: { click: () => U.confirm('Tout effacer ?', 'Progression, collection, statistiques et partie en cours seront supprimées définitivement.', 'Effacer', () => { N.Profile.reset(); U.applySettings(); U.showTitle(); U.toast('Progression réinitialisée.'); }) } })));
    body.append(h('p.tx-i', { text: 'NOVEM v' + N.VERSION + ' — sauvegarde sur cet appareil, conservée à chaque mise à jour.', style: { fontSize: '12px', textAlign: 'center', marginTop: '14px' } }));
    U.modal('Options', body);
  };

  // ───── Transfert de progression
  U.openExport = async function () {
    let code = '';
    try { code = await N.Store.encode(N.Store.snapshot()); } catch (e) { U.toast('Impossible de préparer le code sur ce navigateur.', 'bad'); return; }
    const ta = h('textarea.codebox', { readonly: true, rows: 5, spellcheck: false });
    ta.value = code;
    const msg = h('p.optnote', { text: 'Ce code contient ta progression, ta collection, tes réglages et ta partie en cours. Garde-le pour toi.' });
    const copy = h('button.btn.gold', { text: 'Copier le code', style: { flex: 1 }, on: { click: async () => {
      try { await navigator.clipboard.writeText(code); U.toast('Code copié. Colle-le dans Options → Importer un code, de l’autre côté.', 'good'); }
      catch (e) { ta.focus(); ta.select(); U.toast('Copie automatique refusée : le code est sélectionné, copie-le à la main.'); }
    } } });
    const row = h('div.menu', { style: { width: '100%', flexDirection: 'row', marginTop: '10px' } }, [copy]);
    if (navigator.share && window.top === window.self) row.prepend(h('button.btn.ghost', { text: 'Envoyer…', style: { flex: 1 }, on: { click: () => navigator.share({ title: 'Ma sauvegarde NOVEM', text: code }).catch(() => {}) } }));
    U.modal('Copier ma progression', h('div.mb', null, [msg, ta, row]));
    ta.addEventListener('focus', () => ta.select());
  };
  U.openImport = function () {
    const ta = h('textarea.codebox', { rows: 5, spellcheck: false, placeholder: 'Colle ici ton code NOVEM…' });
    const go = h('button.btn.gold', { text: 'Importer', style: { flex: 1 }, on: { click: async () => {
      let d;
      try { d = await N.Store.decode(ta.value); } catch (e) {
        U.toast(e.message === 'navigateur' ? 'Ce navigateur ne sait pas lire ce code : mets-le à jour.' : 'Code invalide : vérifie qu’il est complet.', 'bad');
        return;
      }
      const st = d.profile.stats || {};
      const when = new Date(d.at || Date.now()).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
      const what = 'Code du ' + when + ' : ' + (st.runs || 0) + ' partie' + ((st.runs || 0) > 1 ? 's' : '') + ', ' + (st.wins || 0) + ' victoire' + ((st.wins || 0) > 1 ? 's' : '') + ', meilleure sphère ' + (st.bestAnte || 1) + (d.run ? ', avec une partie en cours (sphère ' + d.run.ante + ').' : ', sans partie en cours.');
      U.closeModal(true);
      U.confirm('Remplacer ta progression ?', what + ' Ta progression actuelle sera remplacée ; tu pourras annuler depuis les Options.', 'Importer', () => {
        N.Store.importData(d);
        U.applySettings();
        U.showTitle();
        U.toast('Progression importée.', 'good');
      });
    } } });
    U.modal('Importer une progression', h('div.mb', null, [h('p.optnote', { text: 'Colle le code copié sur ton autre appareil (ou à ton autre adresse de jeu).' }), ta, h('div.menu', { style: { width: '100%', flexDirection: 'row', marginTop: '10px' } }, [h('button.btn.ghost', { text: 'Annuler', style: { flex: 1 }, on: { click: () => U.closeModal() } }), go])]));
    setTimeout(() => ta.focus(), 300);
  };

  // ───── Cabinet des curiosités (collection)
  U.openCollection = function (tab) {
    const P = N.Profile.data;
    tab = tab || 'tal';
    const tabs = h('div.tabs');
    const body = h('div.mb');
    const T = [['intel', 'Intelligences'], ['tal', 'Talismans'], ['arc', 'Arcanes'], ['ast', 'Astres'], ['ecl', 'Éclipses'], ['rel', 'Reliques'], ['boss', 'Gardiens'], ['pre', 'Présages'], ['deck', 'Coffrets'], ['stat', 'Statistiques']];
    const count = (k, list) => list.filter((x) => P.seen[k][x.id]).length + '/' + list.length;
    const draw = (k) => {
      tabs.innerHTML = '';
      T.forEach(([id, n]) => tabs.append(h('button' + (id === k ? '.on' : ''), { text: n, on: { click: () => draw(id) } })));
      body.innerHTML = '';
      const grid = h('div.cgrid');
      const unk = () => h('div.unk', { text: '?' });
      if (k === 'intel') {
        body.append(h('p.tx-i', { text: 'Rencontrées : ' + count('intel', N.INTEL) + '. Chaque sphère est gouvernée par une Intelligence : touche-la pour la réécouter.', style: { marginTop: 0 } }));
        const g2 = h('div.igrid');
        N.INTEL.forEach((P, i) => {
          const known = N.Profile.data.seen.intel[P.id];
          if (known) {
            const f = N.Face.make(P, 72);
            const cell = h('div.icell', null, [f.el, h('b', { text: P.n }), h('small', { text: 'Sphère ' + (i + 1) })]);
            cell.addEventListener('click', () => U.openIntel(P));
            g2.append(cell);
          } else g2.append(h('div.icell', null, [h('div.iunk', null, h('span', { text: '?' })), h('b', { text: '???' }), h('small', { text: 'Sphère ' + (i + 1) })]));
        });
        body.append(g2);
        return;
      } else if (k === 'tal') {
        body.append(h('p.tx-i', { text: 'Découverts : ' + count('tal', N.TALS) + '. Un talisman apparaît ici dès que tu le croises.', style: { marginTop: 0 } }));
        for (const d of N.TALS) grid.append(P.seen.tal[d.id] ? clickable(U.talCard({ id: d.id }), () => U.sheet(U.talInfo({ id: d.id }))) : unk());
      } else if (k === 'arc' || k === 'ast' || k === 'ecl') {
        const list = k === 'arc' ? N.ARC : k === 'ast' ? N.AST : N.ECL;
        body.append(h('p.tx-i', { text: 'Découverts : ' + count(k, list), style: { marginTop: 0 } }));
        for (const d of list) grid.append(P.seen[k][d.id] ? clickable(U.consCard({ kind: k, id: d.id }), () => U.sheet(U.consInfo({ kind: k, id: d.id }))) : unk());
      } else if (k === 'rel') {
        body.append(h('p.tx-i', { text: 'Découvertes : ' + count('rel', N.RELICS), style: { marginTop: 0 } }));
        for (const d of N.RELICS) grid.append(P.seen.rel[d.id] ? clickable(U.relicCard(d.id), () => U.sheet(U.relicInfo(d.id))) : h('div.unk', { text: '?', style: { borderRadius: '50%', height: 'var(--cw)' } }));
      } else if (k === 'boss') {
        body.append(h('p.tx-i', { text: 'Rencontrés : ' + count('boss', N.BOSSES), style: { marginTop: 0 } }));
        for (const b of N.BOSSES) {
          const known = P.seen.boss[b.id];
          const el = h('div.card', { html: known ? '<div class="ic">' + N.icon(b.icon) + '</div><div class="nm">' + N.esc(b.n) + '</div>' : '<div class="nm" style="top:40%;font-size:26px">?</div>' });
          el.style.setProperty('--rc', known ? b.col : 'rgba(233,196,106,.25)');
          if (known) el.style.background = `radial-gradient(120% 90% at 50% 20%, ${b.col}, #0a1148 80%)`;
          grid.append(known ? clickable(el, () => U.sheet(h('div', null, [h('h2', { text: b.n }), h('div.desc', { html: U.rich(b.d) + (b.fin ? '<br><span class="tx-i">Gardien ultime de la neuvième sphère.</span>' : '<br><span class="tx-i">À partir de la Sphère ' + b.min + '.</span>') })]))) : el);
        }
      } else if (k === 'pre') {
        body.append(h('p.tx-i', { text: 'Obtenus : ' + count('pre', N.PRESAGES), style: { marginTop: 0 } }));
        for (const p of N.PRESAGES) {
          const known = P.seen.pre[p.id];
          const el = h('div.card', { html: known ? '<div class="ic">' + N.icon(p.icon) + '</div><div class="nm">' + N.esc(p.n) + '</div>' : '<div class="nm" style="top:40%;font-size:26px">?</div>' });
          el.style.setProperty('--rc', '#e9c46a');
          grid.append(known ? clickable(el, () => U.sheet(h('div', null, [h('h2', { text: p.n }), h('div.desc', { html: U.rich(p.d) })]))) : el);
        }
      } else if (k === 'deck') {
        for (const d of N.DECKS) {
          const ok = N.Profile.deckUnlocked(d.id);
          const w = P.deckWins[d.id] || 0;
          body.append(h('div.opt', null, [h('div.ol', { html: '<b>' + N.esc(d.n) + '</b>' + (ok ? '' : ' <span class="tx-i">(verrouillé)</span>') + '<small>' + U.rich(ok ? d.d : d.unlock.d) + '</small>' }), h('span.tx-k', { text: w ? 'Gagné ' + N.roman(w) : '' })]));
        }
        return;
      } else if (k === 'stat') {
        const st = P.stats;
        const g2 = h('div.stats');
        const add = (v, l) => g2.append(h('div.stat', null, [h('b', { text: v }), h('span', { text: l })]));
        add(st.runs, 'Parties');
        add(st.wins, 'Victoires');
        add(st.bestAnte, 'Meilleure sphère');
        add(N.fmt(st.bestScore), 'Meilleure main' + (st.bestFig ? ' (' + N.FIG_BY[st.bestFig].n + ')' : ''));
        add(st.plays, 'Mains jouées');
        add(st.units, 'Unités complétées');
        add(st.plen, 'Plénitudes');
        add(st.astres + ' / ' + st.arcanes, 'Astres / Arcanes utilisés');
        add(N.STAKES[P.maxStake].n, 'Veille débloquée');
        add(st.mistakes, 'Erreurs');
        add((st.accords || 0), 'Trios, Quatuors, Quintettes');
        add(N.Profile.chalDone() + ' / ' + N.CHAL.length, 'Défis réussis');
        add(N.Profile.achCount() + ' / ' + N.ACH.length, 'Succès');
        body.append(g2);
        return;
      }
      body.append(grid);
    };
    const clickable = (el, fn) => { el.style.cursor = 'pointer'; el.addEventListener('click', fn); return el; };
    draw(tab);
    U.modal('Cabinet des curiosités', body, { tabs });
  };

  // ───── Règles du jeu
  U.openHelp = function () {
    const body = h('div.mb.help');
    const demo = (...els) => h('div.demo', null, els);
    const T = (d, enh, seal) => U.tileEl({ d, enh, seal });
    const sec = (title, html, extra) => { body.append(h('h3', { text: title }), h('p', { html: U.rich(html) })); if (extra) body.append(extra); };
    body.append(h('div.helptop', null, [
      h('button.btn.gold.small', { text: 'Leçons interactives', on: { click: () => { U.closeModal(true); U.startLessons(0); } } }),
      h('button.btn.ghost.small', { text: 'Les figures', on: { click: () => { U.closeModal(true); U.openFigures(); } } }),
    ]));
    sec('Le but', 'Gravis les <k>neuf sphères</k> célestes. Chaque sphère propose trois épreuves : une Petite, une Grande et un <k>Gardien</k> maudit. Pour vaincre une épreuve, atteins son objectif de score avant d’avoir épuisé tes mains.');
    const faces = h('div.demo');
    N.INTEL.slice(0, 5).forEach((P) => faces.append(N.Face.make(P, 44).el));
    sec('Les Intelligences', 'Chaque sphère est gouvernée par une <k>Intelligence</k>, un automate céleste qui te parle depuis son écran. Elle te provoque pendant ses épreuves, réagit à tes coups et convoque le Gardien. Bats-le pour la faire taire et monter plus haut. Touche son visage pour en savoir plus.', faces);
    sec('Poser des tuiles', 'Ta main contient des tuiles numérotées. Touche une tuile puis une case vide de la grille, ou fais-la glisser. Le chiffre doit être celui de la solution du sudoku : une erreur coûte <k>une défausse</k>. Si tu n’en as plus, la tuile est écartée et revient à l’épreuve suivante. Touche une tuile déjà posée pour la reprendre avant de jouer.', demo(T(3), T(5), T(7), T(9)));
    sec('Jouer une main', 'Pose jusqu’à <k>5 tuiles</k>, puis touche <k>Jouer</k>. Les tuiles posées marquent leur valeur en Chips. Chaque <k>rangée, colonne ou carré 3×3</k> que tu complètes fait marquer ses neuf cases, et une même case peut marquer plusieurs fois. Pendant que tu poses, les cases <k>dorées</k> montrent ce que ton coup va compléter.');
    sec('Les figures', 'Ce que tu complètes en <k>un seul coup</k> donne ta <k>figure</k>, avec ses Chips et son Mult de base. Plus tu complètes de lignes et de carrés à la fois, plus elle rapporte. Les Astres les font monter de niveau.', U.figList({ px: 48 }));
    sec('Trio, Quatuor, Quintette', 'Poser plusieurs tuiles du <k>même chiffre</k> dans une seule main forme aussi une figure : <k>Trio</k> (3), <k>Quatuor</k> (4), <k>Quintette</k> (5). Comme au sudoku, elles vont chacune dans leur rangée, leur colonne et leur carré. La grille <k>s’adapte à ton sac</k> : plus tu as d’un chiffre, plus elle laisse de cases vides pour lui. Et si plus aucune de tes tuiles ne trouve sa place, une nouvelle grille arrive.');
    sec('Empiler', 'Quand les <k>9 cases</k> d’un chiffre sont remplies, tu peux poser tes tuiles de ce chiffre <k>par-dessus</k> celles de la grille. Choisis la tuile : les cases possibles s’entourent d’or. Elle marque ses Chips et compte pour le Trio, le Quatuor et le Quintette, mais ne recomplète pas une ligne ou un carré déjà terminé. La tuile recouverte part dans ta défausse.');
    sec('Carrés alignés', 'Trois carrés pleins côte à côte ou l’un sous l’autre forment une <k>Grande ligne</k>, trois en biais une <k>Diagonale</k>, et les quatre coins de la grille les <k>Quatre coins</k>. Tu peux les remplir en plusieurs mains : la figure compte au moment où ton coup termine l’un de ces carrés.');
    sec('Finir la grille', 'Quand tu bats un <k>Gardien</k> et qu’il reste <k>20 cases vides ou moins</k>, tu peux tenter la <k>Plénitude</k> : 4 mains de 5 tuiles pour tout remplir, sans marquer de points. Tes tuiles reviennent après chaque main et le jeu te prête les chiffres qui manquent à ton sac. Une erreur coûte une défausse, puis une main. Si tu réussis : <g>+$10</g> et <k>+1 niveau à toutes tes figures</k>. Si tu échoues, tu ne perds rien. Pour y arriver, pose le plus de tuiles possible à chaque main ; Palimpseste et Enlumineur aident beaucoup.');
    sec('Ta pioche', 'Chaque épreuve commence avec tout ton sac mélangé. Les tuiles que tu poses restent sur la grille. Si ta pioche se vide, les tuiles des <k>lignes, colonnes et carrés déjà terminés</k> reviennent dans ta pioche (la case garde son chiffre). Quand une grille est remplacée, après une Plénitude par exemple, <k>toutes</k> ses tuiles reviennent.');
    sec('Chips × Mult', 'Score d’une main = <c>Chips</c> × <m>Mult</m>. Les talismans ajoutent des Chips, du Mult (<m>+</m>) ou le multiplient (<x>×</x>) : c’est là que les scores explosent.');
    sec('Défausser', 'Sélectionne jusqu’à 5 tuiles et touche <k>Défausser</k> pour en piocher d’autres. Une tuile dont le chiffre n’a plus de case vide se défausse gratuitement.');
    sec('Tuiles spéciales', 'Les Arcanes transforment tes tuiles. Une tuile améliorée posée sur la grille se redéclenche à chaque ligne, colonne ou carré complété qui la contient. Touche une tuile dans <k>Mes tuiles</k> pour lire son effet, ou ouvre <k>Effets des tuiles</k> (menu Pause ou Comment jouer) pour la liste complète.', demo(T(4, 'grav'), T(6, 'ard'), T(2, 'cri'), T(8, 'fer'), T(5, 'or'), T(7, 'for'), T(1, 'cam'), T(3, 'mir'), T(6, 'amb'), T(2, 'bou'), T(9, null, 'rouge')));
    sec('Le Bazar céleste', 'Entre deux épreuves : <k>Talismans</k> (effets permanents, 5 emplacements), <k>Arcanes</k> (modifient les tuiles), <k>Astres</k> (montent une figure), <k>Éclipses</k> (puissantes et risquées), <k>Reliques</k> (bonus pour toute la partie) et <k>Paquets</k>.');
    sec('Argent', 'Chaque épreuve rapporte une récompense, <g>$1</g> par main restante et des intérêts : <g>$1</g> par tranche de <g>$5</g> possédée (5 au maximum).');
    sec('Gardiens et présages', 'Chaque troisième épreuve est un <k>Gardien</k> avec une malédiction. Tu peux passer une Petite ou une Grande épreuve pour obtenir un <k>Présage</k>, mais tu renonces à sa récompense.');
    sec('Astuces', 'Prépare des intersections : une seule tuile peut compléter à la fois une rangée, une colonne et un carré (Triple). Le crayon ✎ permet de noter des candidats. Touche un chiffre de la grille pour surligner tous ses semblables.');
    U.modal('Règles du jeu', body);
  };
})();

/* NOVEM — v1.4 : écrans Défis et Succès, annonces des succès débloqués */
(function () {
  const U = N.UI, h = U.h, E = N.E;
  const PR = () => N.Profile;

  // ───── Annonce des succès : un bandeau doré par succès, l'un après l'autre
  let achQ = Promise.resolve();
  U.flushAch = function () {
    const list = PR().takeAch ? PR().takeAch() : [];
    for (const a of list) achQ = achQ.then(() => { U.achToast(a); return U.wait(1100); });
  };
  U.achToast = function (a) {
    U.toast('<span class="achic">' + N.icon(a.icon, 'width="20" height="20"') + '</span><span>Succès débloqué : <k>' + N.esc(a.n) + '</k></span>', 'ach');
    U.sfx('level');
  };
  // vérifie régulièrement : les succès débloqués par le moteur sont annoncés dès que l'écran est calme
  setInterval(() => { if (!U.animating && PR().newAch && PR().newAch.length) U.flushAch(); }, 700);

  // ───── Défis
  const goalTxt = (c) => 'Objectif : vaincre le Gardien de la Sphère ' + N.roman(c.goal) + '.';
  U.openChallenges = function () {
    const P = PR().data;
    const body = h('div.mb');
    const done = PR().chalDone();
    body.append(h('p.tx-i', { style: { marginTop: 0 }, html: U.rich('Des parties aux règles spéciales. Réussis-en pour débloquer les suivants. <k>' + done + ' / ' + N.CHAL.length + '</k> réussis.') }));
    const list = h('div.chlist');
    for (const c of N.CHAL) {
      const rec = P.chal[c.id] || {};
      const ok = PR().chalUnlocked(c.id);
      const st = rec.done ? h('span.chst.done', { html: N.icon('check', 'width="16" height="16"') + ' Réussi' }) : ok ? (rec.tries ? h('span.chst', { text: 'Record : Sphère ' + N.roman(Math.max(1, rec.best || 1)) }) : h('span.chst', { text: 'Sphère ' + N.roman(c.goal) })) : h('span.chst.lock', { html: N.icon('lock', 'width="14" height="14"') + ' ' + (c.req || 0) + ' défis' });
      const card = h('button.chal' + (rec.done ? '.done' : '') + (ok ? '' : '.locked'), null, [
        h('div.chic', { html: N.icon(ok ? c.icon : 'lock') }),
        h('div.cht', null, [h('b', { text: c.n }), h('small', { html: U.rich(ok ? c.rules[0] : 'Réussis ' + c.req + ' défi' + (c.req > 1 ? 's' : '') + ' pour le débloquer.') })]),
        st,
      ]);
      card.addEventListener('click', () => { U.sfx('tick'); if (!ok) { U.toast('Réussis ' + c.req + ' défi' + (c.req > 1 ? 's' : '') + ' pour débloquer « ' + c.n + ' ».'); return; } U.openChallenge(c.id); });
      list.append(card);
    }
    body.append(list);
    U.modal('Défis', body);
  };
  U.openChallenge = function (id) {
    const c = N.CHAL_BY[id];
    const rec = PR().data.chal[id] || {};
    const box = h('div', null, [
      h('div.chhead', null, [h('div.chic.big', { html: N.icon(c.icon) }), h('h2', { text: c.n })]),
      h('ul.chrules', null, c.rules.map((r) => h('li', { html: U.rich(r) }))),
      h('p.chgoal', { text: goalTxt(c) }),
      rec.done ? h('p.tx-k', { text: 'Déjà réussi. Tu peux le rejouer.' }) : rec.tries ? h('p.tx-i', { text: rec.tries + ' tentative' + (rec.tries > 1 ? 's' : '') + ', record : Sphère ' + N.roman(Math.max(1, rec.best || 1)) + '.' }) : null,
      h('div.menu', { style: { width: '100%', marginTop: '10px' } }, [h('button.btn.red.wide', { text: 'Relever le défi', on: { click: () => U.startChallenge(id) } })]),
    ]);
    U.sheet(box);
  };
  U.startChallenge = function (id, noAsk) {
    const saved = N.Store.loadRun();
    const go = () => {
      U.closeSheet(true);
      U.closeModal(true);
      const run = E.newRun({ chal: id });
      N.Store.saveRun(run);
      U.sfx('open');
      U.enterRun(run);
    };
    if (!noAsk && saved && saved.phase !== 'won' && saved.phase !== 'over') {
      U.closeSheet(true);
      U.confirm('Relever le défi ?', 'La partie en cours sera abandonnée.', 'Relever', () => { N.Profile.runEnd(saved, false); N.Store.clearRun(); go(); });
    } else go();
  };

  // ───── Succès
  U.openAchievements = function () {
    const P = PR().data;
    const body = h('div.mb');
    const n = PR().achCount(), tot = N.ACH.length;
    body.append(h('div.achtop', null, [
      h('div.achbar', null, h('i', { style: { width: ((100 * n) / tot).toFixed(1) + '%' } })),
      h('span', { text: n + ' / ' + tot + ' succès débloqués' }),
    ]));
    for (const [cat, label] of N.ACH_CATS) {
      const items = N.ACH.filter((a) => a.cat === cat);
      const got = items.filter((a) => P.ach[a.id]).length;
      body.append(h('div.lbl', { text: label + ' · ' + got + '/' + items.length }));
      const list = h('div.achlist');
      for (const a of items) {
        const ok = !!P.ach[a.id];
        let prog = null;
        if (!ok && a.prog) {
          let pr = null;
          try { pr = a.prog(); } catch (e) {}
          if (pr && pr[1] > 1) prog = h('div.achp', null, [h('i', { style: { width: ((100 * Math.min(pr[0], pr[1])) / pr[1]).toFixed(1) + '%' } }), h('span', { text: N.fmt(Math.min(pr[0], pr[1])) + ' / ' + N.fmt(pr[1]) })]);
        }
        list.append(h('div.ach' + (ok ? '.got' : ''), null, [
          h('div.achmed', { html: N.icon(a.icon) }),
          h('div.acht', null, [h('b', { text: a.n }), h('small', { text: a.d }), prog, ok ? h('em', { text: 'Débloqué le ' + new Date(P.ach[a.id]).toLocaleDateString('fr-FR') }) : null]),
        ]));
      }
      body.append(list);
    }
    U.modal('Succès', body);
  };
})();

/* NOVEM — démarrage : profil, audio, PWA, gestes iOS */
(function () {
  const U = N.UI;
  N.Profile.load();
  N.FX.init();
  U.applySettings();

  // L'audio ne peut démarrer qu'après un geste de l'utilisateur (iOS)
  const unlock = () => { N.Audio.init(); U.applySettings(); };
  document.addEventListener('pointerdown', unlock, true);
  document.addEventListener('touchend', unlock, true);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { U.save(); N.Profile.save(true); N.Audio.suspend(); }
    else N.Audio.resume();
  });
  window.addEventListener('pagehide', () => { U.save(); N.Profile.save(true); });

  // Gestes parasites sur iOS (zoom, menu contextuel)
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('contextmenu', (e) => { if (!e.target.closest('input')) e.preventDefault(); });

  window.addEventListener('resize', () => { if (U.run) U.layout(); });

  // Ordinateur : la molette fait défiler les rangées horizontales (coffrets, onglets)
  document.addEventListener('wheel', (e) => {
    const el = e.target.closest && e.target.closest('.decks, .tabs');
    if (!el || el.scrollWidth <= el.clientWidth + 1 || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    el.scrollLeft += e.deltaY;
    e.preventDefault();
  }, { passive: false });
  window.addEventListener('error', (e) => { console.error(e.error || e.message); });

  // Service worker (hors ligne) — seulement en HTTPS hors cadre
  if ('serviceWorker' in navigator && location.protocol === 'https:' && window.top === window.self) {
    navigator.serviceWorker.register('sw.js').then((reg) => {
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        if (!w) return;
        w.addEventListener('statechange', () => {
          if (w.state === 'installed' && navigator.serviceWorker.controller) U.showUpdateBar();
        });
      });
    }).catch(() => {});
  }

  // Nouvelle version téléchargée : un bouton la lance tout de suite, sans réinstaller l'application (la progression reste)
  U.showUpdateBar = function () {
    if (document.querySelector('.updbar')) return;
    const bar = U.h('div.updbar', null, [
      U.h('span', { html: '<b>Nouvelle version de NOVEM prête.</b> Ta progression est conservée.' }),
      U.h('button.btn.gold.small', { text: 'Mettre à jour', on: { click: () => { try { U.save(); N.Profile.save(true); } catch (e) {} location.reload(); } } }),
      U.h('button.icon-btn', { 'aria-label': 'Plus tard', html: N.icon('close'), on: { click: () => bar.remove() } }),
    ]);
    document.getElementById('app').append(bar);
  };

  // Demande au navigateur de ne pas effacer la sauvegarde pour faire de la place
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (e) {}

  U.showTitle();
})();
