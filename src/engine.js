// Everything the assistant needs per fixture: probabilities for every market, picks, parlays.
import { matrix, oneX2, sumWhere, nbDist, over } from './model.js';

export function analyse(fx, disp) {
  const P = matrix(fx.g.lh, fx.g.la, fx.g.rho);
  const cT = nbDist(fx.c.h + fx.c.a, disp.corners.k, 30), cH = nbDist(fx.c.h, disp.corners.kt, 20), cA = nbDist(fx.c.a, disp.corners.kt, 20);
  const yT = nbDist(fx.y.h + fx.y.a, disp.cards.k, 16), yH = nbDist(fx.y.h, 1e6, 12), yA = nbDist(fx.y.a, 1e6, 12);
  const x = oneX2(P);
  const cand = [];
  const G = (id, cat, label, f, extra = {}) => cand.push({ id, cat, label, p: sumWhere(P, f), g: f, ...extra });
  const D = (id, cat, label, p, extra = {}) => cand.push({ id, cat, label, p, ...extra });
  const H = fx.hs || fx.h, A = fx.as || fx.a;

  G('1', 'Result', `${H} to win`, (h, a) => h > a, { short: `${H} win` });
  G('X', 'Result', 'Draw', (h, a) => h === a);
  G('2', 'Result', `${A} to win`, (h, a) => h < a, { short: `${A} win` });
  G('1X', 'Result', `${H} or draw`, (h, a) => h >= a, { short: `${H} or draw (double chance)` });
  G('X2', 'Result', `${A} or draw`, (h, a) => h <= a, { short: `${A} or draw (double chance)` });
  G('12', 'Result', 'Either team wins', (h, a) => h !== a);
  for (const t of [0.5, 1.5, 2.5, 3.5, 4.5]) {
    G(`O${t}`, 'Goals', `Over ${t} goals`, (h, a) => h + a > t);
    G(`U${t}`, 'Goals', `Under ${t} goals`, (h, a) => h + a < t);
  }
  G('BTTS', 'Goals', 'Both teams to score', (h, a) => h > 0 && a > 0);
  G('NBTTS', 'Goals', 'Both teams to score: No', (h, a) => !(h > 0 && a > 0));
  G('BTTSO25', 'Goals', 'BTTS & over 2.5', (h, a) => h > 0 && a > 0 && h + a > 2);
  G('1&O15', 'Result', `${H} win & over 1.5`, (h, a) => h > a && h + a > 1);
  G('2&O15', 'Result', `${A} win & over 1.5`, (h, a) => a > h && h + a > 1);
  G('1&BTTS', 'Result', `${H} win & BTTS`, (h, a) => h > a && a > 0);
  G('2&BTTS', 'Result', `${A} win & BTTS`, (h, a) => a > h && h > 0);
  for (const [k, who, idx] of [['H', H, 0], ['A', A, 1]]) {
    for (const t of [0.5, 1.5, 2.5]) {
      G(`${k}O${t}`, 'Team', `${who} over ${t} goals`, (h, a) => [h, a][idx] > t);
      G(`${k}U${t}`, 'Team', `${who} under ${t} goals`, (h, a) => [h, a][idx] < t);
    }
    G(`${k}CS`, 'Team', `${who} clean sheet`, (h, a) => [a, h][idx] === 0);
  }
  for (const t of [6.5, 7.5, 8.5, 9.5, 10.5, 11.5, 12.5]) { D(`CO${t}`, 'Corners', `Over ${t} corners`, over(cT, t), { stat: 'c' }); D(`CU${t}`, 'Corners', `Under ${t} corners`, 1 - over(cT, t), { stat: 'c' }); }
  for (const [k, who, dist, lines] of [['H', H, cH, [2.5, 3.5, 4.5, 5.5, 6.5]], ['A', A, cA, [1.5, 2.5, 3.5, 4.5, 5.5]]]) for (const t of lines) {
    D(`C${k}O${t}`, 'Corners', `${who} over ${t} corners`, over(dist, t), { stat: 'c' });
    D(`C${k}U${t}`, 'Corners', `${who} under ${t} corners`, 1 - over(dist, t), { stat: 'c' });
  }
  let mH = 0, mA = 0; for (let i = 0; i < cH.length; i++) for (let j = 0; j < cA.length; j++) { const p = cH[i] * cA[j]; if (i > j) mH += p; else if (j > i) mA += p; }
  D('CMH', 'Corners', `${H} more corners`, mH, { stat: 'c' }); D('CMA', 'Corners', `${A} more corners`, mA, { stat: 'c' });
  for (const t of [1.5, 2.5, 3.5, 4.5, 5.5, 6.5]) { D(`YO${t}`, 'Cards', `Over ${t} cards`, over(yT, t), { stat: 'y' }); D(`YU${t}`, 'Cards', `Under ${t} cards`, 1 - over(yT, t), { stat: 'y' }); }
  for (const [k, who, dist] of [['H', H, yH], ['A', A, yA]]) for (const t of [0.5, 1.5, 2.5]) {
    D(`Y${k}O${t}`, 'Cards', `${who} over ${t} cards`, over(dist, t), { stat: 'y' });
    D(`Y${k}U${t}`, 'Cards', `${who} under ${t} cards`, 1 - over(dist, t), { stat: 'y' });
  }
  let yh = 0, ya = 0; for (let i = 0; i < yH.length; i++) for (let j = 0; j < yA.length; j++) { const p = yH[i] * yA[j]; if (i > j) yh += p; else if (j > i) ya += p; }
  D('YMH', 'Cards', `${H} more cards`, yh, { stat: 'y' }); D('YMA', 'Cards', `${A} more cards`, ya, { stat: 'y' });
  for (const c of cand) c.fair = 1 / c.p;

  // most likely scorelines
  const scores = [];
  for (let h = 0; h <= 6; h++) for (let a = 0; a <= 6; a++) scores.push({ h, a, p: P[h][a] });
  scores.sort((u, v) => v.p - u.p);
  return { P, x, cand, cT, yT, cH, cA, scores, o25: sumWhere(P, (h, a) => h + a > 2), btts: sumWhere(P, (h, a) => h > 0 && a > 0), xc: fx.c.h + fx.c.a, xy: fx.y.h + fx.y.a, xg: fx.g.lh + fx.g.la };
}

// A "sensible" single: likely enough to win often, priced high enough to matter.
// Corners/cards models are weak (see Record), so they need a bigger margin to be suggested.
export const BAND = { min: 1.28, max: 2.2 };
export function sensible(an, opts = {}) {
  const lo = opts.min ?? BAND.min, hi = opts.max ?? BAND.max;
  return an.cand.filter(c => c.fair >= lo && c.fair <= hi && !['12', 'O0.5'].includes(c.id))
    .map(c => ({ ...c, score: c.p - (c.stat ? 0.06 : 0) - (c.cat === 'Team' ? 0.01 : 0) }))
    .sort((u, v) => v.score - u.score);
}

// Joint probability for several legs of the SAME match: goal legs are exact on the
// score grid; corner/card legs are treated as independent of goals and of each other's type.
export function sameGame(an, legs) {
  const g = legs.filter(l => l.g), other = legs.filter(l => !l.g);
  let p = g.length ? sumWhere(an.P, (h, a) => g.every(l => l.g(h, a))) : 1;
  for (const l of other) p *= l.p;
  return p;
}
