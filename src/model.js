// Dixon-Coles bivariate Poisson with time decay + xG blending.
// Shared by the Node build (fit/backtest) and the browser (pricing).

export const MAXG = 10;

const lnFact = [0];
for (let i = 1; i <= 20; i++) lnFact[i] = lnFact[i - 1] + Math.log(i);

export function pois(k, l) { return Math.exp(k * Math.log(l) - l - lnFact[k]); }

function tau(x, y, lh, la, rho) {
  if (x === 0 && y === 0) return 1 - lh * la * rho;
  if (x === 0 && y === 1) return 1 + lh * rho;
  if (x === 1 && y === 0) return 1 + la * rho;
  if (x === 1 && y === 1) return 1 - rho;
  return 1;
}

// Score matrix P[h][a] for expected goals lh, la.
export function matrix(lh, la, rho = 0) {
  const P = [];
  let s = 0;
  for (let h = 0; h <= MAXG; h++) {
    P[h] = [];
    for (let a = 0; a <= MAXG; a++) {
      const p = pois(h, lh) * pois(a, la) * tau(h, a, lh, la, rho);
      P[h][a] = p; s += p;
    }
  }
  for (let h = 0; h <= MAXG; h++) for (let a = 0; a <= MAXG; a++) P[h][a] /= s;
  return P;
}

export function sumWhere(P, f) {
  let s = 0;
  for (let h = 0; h <= MAXG; h++) for (let a = 0; a <= MAXG; a++) if (f(h, a)) s += P[h][a];
  return s;
}

export function oneX2(P) {
  return [sumWhere(P, (h, a) => h > a), sumWhere(P, (h, a) => h === a), sumWhere(P, (h, a) => h < a)];
}

// Expected goals for a fixture from fitted league params.
export function lambdas(m, home, away) {
  const A = m.teams[home], B = m.teams[away];
  if (!A || !B) return null;
  return [Math.exp(m.mu + m.home + A.att - B.def), Math.exp(m.mu + B.att - A.def)];
}

/*
 * Fit on matches [{d (days), h, a, hg, ag, hx, ax}] at reference day `now`.
 * Target goals = (1-w)*goals + w*xG when xG present (quasi-Poisson likelihood).
 * Time-decay weight exp(-xi * age). L2 shrinkage toward priors (promoted teams
 * start below average). Adam on the weighted log-likelihood.
 */
export function fit(matches, now, opt = {}) {
  const xi = opt.xi ?? 0.0025, wx = opt.wx ?? 0.5, l2 = opt.l2 ?? 2.0, iters = opt.iters ?? 600;
  const prior = opt.prior || {};
  const names = [...new Set(matches.flatMap(m => [m.h, m.a]))].sort();
  const idx = Object.fromEntries(names.map((n, i) => [n, i]));
  const T = names.length;
  // params: mu, home, rho, att[T], def[T]
  const init = opt.init;
  const p = new Float64Array(3 + 2 * T);
  p[0] = init?.mu ?? 0.25; p[1] = init?.home ?? 0.2; p[2] = init?.rho ?? -0.05;
  names.forEach((n, i) => {
    const t = init?.teams?.[n] || prior[n];
    p[3 + i] = t?.att ?? 0; p[3 + T + i] = t?.def ?? 0;
  });
  const pa = names.map(n => prior[n]?.att ?? 0), pd = names.map(n => prior[n]?.def ?? 0);

  const rows = [];
  for (const m of matches) {
    if (m.d > now) continue;
    const w = Math.exp(-xi * (now - m.d));
    if (w < 0.02) continue;
    const useX = m.hx != null && m.ax != null && wx > 0;
    rows.push({
      i: idx[m.h], j: idx[m.a], w,
      th: useX ? (1 - wx) * m.hg + wx * m.hx : m.hg,
      ta: useX ? (1 - wx) * m.ag + wx * m.ax : m.ag,
      hg: m.hg, ag: m.ag,
    });
  }
  const W = rows.reduce((s, r) => s + r.w, 0) || 1;

  const g = new Float64Array(p.length), M1 = new Float64Array(p.length), M2 = new Float64Array(p.length);
  const lr = opt.lr ?? 0.03, b1 = 0.9, b2 = 0.999;
  for (let it = 1; it <= iters; it++) {
    g.fill(0);
    const mu = p[0], hm = p[1], rho = p[2];
    for (const r of rows) {
      const ai = p[3 + r.i], di = p[3 + T + r.i], aj = p[3 + r.j], dj = p[3 + T + r.j];
      const lh = Math.exp(mu + hm + ai - dj), la = Math.exp(mu + aj - di);
      // d/dlog(lambda) of th*log(l) - l
      const eh = r.w * (r.th - lh), ea = r.w * (r.ta - la);
      g[0] += eh + ea; g[1] += eh;
      g[3 + r.i] += eh; g[3 + T + r.j] -= eh;
      g[3 + r.j] += ea; g[3 + T + r.i] -= ea;
      // rho term on actual low scores
      const x = r.hg, y = r.ag;
      if (!opt.noRho && x <= 1 && y <= 1) {
        const t = tau(x, y, lh, la, rho);
        if (t > 1e-6) {
          let dr = 0, dlh = 0, dla = 0;
          if (x === 0 && y === 0) { dr = -lh * la; dlh = -lh * la * rho; dla = dlh; }
          else if (x === 0 && y === 1) { dr = lh; dlh = lh * rho; }
          else if (x === 1 && y === 0) { dr = la; dla = la * rho; }
          else { dr = -1; }
          g[2] += r.w * dr / t;
          const gh = r.w * dlh / t, ga = r.w * dla / t;
          g[0] += gh + ga; g[1] += gh;
          g[3 + r.i] += gh; g[3 + T + r.j] -= gh; g[3 + r.j] += ga; g[3 + T + r.i] -= ga;
        }
      }
    }
    for (let k = 0; k < p.length; k++) g[k] /= W;
    for (let i = 0; i < T; i++) {
      g[3 + i] -= l2 * (p[3 + i] - pa[i]) / W;
      g[3 + T + i] -= l2 * (p[3 + T + i] - pd[i]) / W;
    }
    for (let k = 0; k < p.length; k++) {
      M1[k] = b1 * M1[k] + (1 - b1) * g[k];
      M2[k] = b2 * M2[k] + (1 - b2) * g[k] * g[k];
      const mh = M1[k] / (1 - b1 ** it), vh = M2[k] / (1 - b2 ** it);
      p[k] += lr * mh / (Math.sqrt(vh) + 1e-8);
    }
    p[2] = opt.noRho ? 0 : Math.max(-0.2, Math.min(0.1, p[2]));
    // identifiability: mean attack = 0 (shift into mu)
    let sa = 0; for (let i = 0; i < T; i++) sa += p[3 + i]; sa /= T;
    for (let i = 0; i < T; i++) p[3 + i] -= sa; p[0] += sa;
    let sd = 0; for (let i = 0; i < T; i++) sd += p[3 + T + i]; sd /= T;
    for (let i = 0; i < T; i++) p[3 + T + i] -= sd; p[0] -= sd;
  }
  const teams = {};
  names.forEach((n, i) => { teams[n] = { att: +p[3 + i].toFixed(4), def: +p[3 + T + i].toFixed(4) }; });
  return { mu: +p[0].toFixed(4), home: +p[1].toFixed(4), rho: +p[2].toFixed(4), teams };
}

// Remove bookmaker margin (proportional / "basic" method; power method optional).
export function devig(odds) {
  if (!odds || odds.some(o => !(o > 1))) return null;
  const inv = odds.map(o => 1 / o), s = inv.reduce((a, b) => a + b, 0);
  return inv.map(x => x / s);
}
export function devigPower(odds) {
  if (!odds || odds.some(o => !(o > 1))) return null;
  const inv = odds.map(o => 1 / o);
  let lo = 0.5, hi = 2;
  for (let i = 0; i < 60; i++) {
    const k = (lo + hi) / 2, s = inv.reduce((a, x) => a + x ** k, 0);
    if (s > 1) lo = k; else hi = k;
  }
  const k = (lo + hi) / 2;
  return inv.map(x => x ** k);
}
export function margin(odds) { return odds.reduce((a, o) => a + 1 / o, 0) - 1; }

// Blend model and market probabilities in log space (weight from backtest).
export function blend(pm, pk, w) {
  if (!pk) return pm;
  const l = pm.map((x, i) => (1 - w) * Math.log(Math.max(x, 1e-9)) + w * Math.log(Math.max(pk[i], 1e-9)));
  const e = l.map(Math.exp), s = e.reduce((a, b) => a + b, 0);
  return e.map(x => x / s);
}

export function kelly(p, odds, frac = 0.25) {
  const b = odds - 1, f = (p * b - (1 - p)) / b;
  return Math.max(0, f * frac);
}

// Negative binomial (mean m, dispersion k; var = m + m^2/k). k = Infinity -> Poisson.
function lgamma(z) {
  const g = 7, c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - lgamma(1 - z);
  z -= 1; let x = c[0]; for (let i = 1; i < g + 2; i++) x += c[i] / (z + i);
  const t = z + g + 0.5; return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
}
export function nbPmf(x, m, k) {
  if (!isFinite(k) || k > 1e4) return Math.exp(x * Math.log(m) - m - lgamma(x + 1));
  return Math.exp(lgamma(x + k) - lgamma(k) - lgamma(x + 1) + k * Math.log(k / (k + m)) + x * Math.log(m / (k + m)));
}
export function nbDist(m, k, max = 30) { const d = []; let s = 0; for (let x = 0; x <= max; x++) { d[x] = nbPmf(x, m, k); s += d[x]; } return d.map(v => v / s); }
export const over = (dist, line) => dist.reduce((s, p, x) => s + (x > line ? p : 0), 0);
