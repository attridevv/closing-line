// Turn a score matrix into every market, and calibrate the matrix to a sharp price.
import { matrix, oneX2, sumWhere, lambdas, devigPower, MAXG } from './model.js';

// Find goal expectations whose matrix reproduces the sharp 1X2 (and O/U 2.5 if given).
// Without an O/U price we anchor total goals to the model's expectation.
export function implied(target, pOver, rho, anchor) {
  const loss = (x, y) => {
    const P = matrix(Math.exp(x), Math.exp(y), rho), q = oneX2(P);
    let e = (q[0] - target[0]) ** 2 + (q[1] - target[1]) ** 2 + (q[2] - target[2]) ** 2;
    if (pOver != null) e += (sumWhere(P, (h, a) => h + a > 2) - pOver) ** 2;
    else if (anchor) e += 0.02 * (Math.exp(x) + Math.exp(y) - anchor) ** 2 / anchor ** 2;
    return e;
  };
  let x = Math.log(anchor ? anchor * 0.55 : 1.45), y = Math.log(anchor ? anchor * 0.45 : 1.15), f = loss(x, y);
  for (let step = 0.3; step > 0.0005; step /= 2) {
    let moved = true;
    while (moved) {
      moved = false;
      for (const [dx, dy] of [[step, 0], [-step, 0], [0, step], [0, -step], [step, -step], [-step, step]]) {
        const g = loss(x + dx, y + dy);
        if (g < f) { f = g; x += dx; y += dy; moved = true; }
      }
    }
  }
  return [Math.exp(x), Math.exp(y)];
}

export function priceFixture(league, home, away, sharp) {
  const m = league.params;
  const L = lambdas(m, home, away);
  const modelP = matrix(L[0], L[1], m.rho);
  let lam = L, src = 'model', fair1x2 = null, pOver = null;
  if (sharp?.x && sharp.x.every(o => o > 1)) {
    fair1x2 = devigPower(sharp.x);
    if (sharp.ou && sharp.ou.every(o => o > 1)) pOver = devigPower(sharp.ou)[0];
    lam = implied(fair1x2, pOver, m.rho, L[0] + L[1]);
    src = 'market';
  }
  const P = src === 'market' ? matrix(lam[0], lam[1], m.rho) : modelP;
  return { P, lam, src, model: { lam: L, x: oneX2(modelP), o25: sumWhere(modelP, (h, a) => h + a > 2) }, fair1x2 };
}

const f1 = n => (n > 0 ? '+' : '') + n;
// Every market: rows have w (win prob) and l (lose prob); remainder is a push/refund.
export function markets(P, H, A) {
  const S = f => sumWhere(P, f);
  const one = (k, label, f) => { const w = S(f); return { k, label, w, l: 1 - w }; };
  const G = [];
  G.push({ id: 'x', title: 'Match result', rows: [one('1', H, (h, a) => h > a), one('X', 'Draw', (h, a) => h === a), one('2', A, (h, a) => h < a)] });
  G.push({ id: 'dc', title: 'Double chance', rows: [one('1X', `${H} or draw`, (h, a) => h >= a), one('12', `${H} or ${A}`, (h, a) => h !== a), one('X2', `${A} or draw`, (h, a) => h <= a)] });
  const dnb = (k, lab, s) => ({ k, label: lab, w: S((h, a) => s * (h - a) > 0), l: S((h, a) => s * (h - a) < 0) });
  G.push({ id: 'dnb', title: 'Draw no bet', rows: [dnb('DNB1', H, 1), dnb('DNB2', A, -1)] });
  const tot = [];
  for (const t of [0.5, 1.5, 2.5, 3.5, 4.5]) { tot.push(one(`O${t}`, `Over ${t}`, (h, a) => h + a > t), one(`U${t}`, `Under ${t}`, (h, a) => h + a < t)); }
  G.push({ id: 'ou', title: 'Total goals', rows: tot, pairs: true });
  G.push({ id: 'btts', title: 'Both teams to score', rows: [one('BTTSY', 'Yes', (h, a) => h > 0 && a > 0), one('BTTSN', 'No', (h, a) => !(h > 0 && a > 0))] });
  const ah = [];
  for (const line of [-2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5]) {
    const hw = S((h, a) => h - a + line > 0), hl = S((h, a) => h - a + line < 0);
    ah.push({ k: `AH1${line}`, label: `${H} ${line === 0 ? '0' : f1(line)}`, w: hw, l: hl });
    ah.push({ k: `AH2${-line}`, label: `${A} ${line === 0 ? '0' : f1(-line)}`, w: hl, l: hw });
  }
  G.push({ id: 'ah', title: 'Asian handicap', rows: ah, pairs: true });
  const tt = [];
  for (const [who, idx, name] of [['H', 0, H], ['A', 1, A]]) for (const t of [0.5, 1.5, 2.5]) {
    tt.push(one(`${who}O${t}`, `${name} over ${t}`, (h, a) => [h, a][idx] > t), one(`${who}U${t}`, `${name} under ${t}`, (h, a) => [h, a][idx] < t));
  }
  G.push({ id: 'tt', title: 'Team goals', rows: tt, pairs: true });
  G.push({ id: 'cs', title: 'Clean sheet / win to nil', rows: [
    one('CSH', `${H} clean sheet`, (h, a) => a === 0), one('CSA', `${A} clean sheet`, (h, a) => h === 0),
    one('WTN1', `${H} win to nil`, (h, a) => h > a && a === 0), one('WTN2', `${A} win to nil`, (h, a) => a > h && h === 0),
  ] });
  const wm = [];
  for (const [k, lab, f] of [['M1+3', `${H} by 3+`, (h, a) => h - a >= 3], ['M1+2', `${H} by 2`, (h, a) => h - a === 2], ['M1+1', `${H} by 1`, (h, a) => h - a === 1], ['M0', 'Draw', (h, a) => h === a], ['M2+1', `${A} by 1`, (h, a) => a - h === 1], ['M2+2', `${A} by 2`, (h, a) => a - h === 2], ['M2+3', `${A} by 3+`, (h, a) => a - h >= 3]]) wm.push(one(k, lab, f));
  G.push({ id: 'wm', title: 'Winning margin', rows: wm });
  return G;
}

export function correctScores(P, n = 6) {
  const rows = [];
  for (let h = 0; h < n; h++) for (let a = 0; a < n; a++) rows.push({ h, a, p: P[h][a] });
  return rows;
}

// Bet builder legs (all scoreline-decidable so their joint probability is exact).
export const LEGS = [
  { k: 'R1', g: 'Result', label: 'Home win', f: (h, a) => h > a },
  { k: 'RX', g: 'Result', label: 'Draw', f: (h, a) => h === a },
  { k: 'R2', g: 'Result', label: 'Away win', f: (h, a) => h < a },
  { k: '1X', g: 'Result', label: 'Home or draw', f: (h, a) => h >= a },
  { k: 'X2', g: 'Result', label: 'Away or draw', f: (h, a) => h <= a },
  { k: 'BY', g: 'Goals', label: 'Both teams score', f: (h, a) => h > 0 && a > 0 },
  { k: 'BN', g: 'Goals', label: 'Not both score', f: (h, a) => !(h > 0 && a > 0) },
  { k: 'O15', g: 'Goals', label: 'Over 1.5', f: (h, a) => h + a > 1.5 },
  { k: 'O25', g: 'Goals', label: 'Over 2.5', f: (h, a) => h + a > 2.5 },
  { k: 'O35', g: 'Goals', label: 'Over 3.5', f: (h, a) => h + a > 3.5 },
  { k: 'U25', g: 'Goals', label: 'Under 2.5', f: (h, a) => h + a < 2.5 },
  { k: 'U35', g: 'Goals', label: 'Under 3.5', f: (h, a) => h + a < 3.5 },
  { k: 'H05', g: 'Team', label: 'Home scores', f: (h) => h > 0 },
  { k: 'H15', g: 'Team', label: 'Home 2+ goals', f: (h) => h > 1 },
  { k: 'A05', g: 'Team', label: 'Away scores', f: (h, a) => a > 0 },
  { k: 'A15', g: 'Team', label: 'Away 2+ goals', f: (h, a) => a > 1 },
  { k: 'CSH', g: 'Team', label: 'Home clean sheet', f: (h, a) => a === 0 },
  { k: 'CSA', g: 'Team', label: 'Away clean sheet', f: (h) => h === 0 },
];
export function joint(P, keys) {
  const fs = LEGS.filter(l => keys.includes(l.k));
  const pj = sumWhere(P, (h, a) => fs.every(l => l.f(h, a)));
  const pi = fs.reduce((s, l) => s * sumWhere(P, l.f), 1);
  return { pj, pi, legs: fs };
}

// Expected value per 1 unit staked, and fractional Kelly for push-able bets.
export function ev(w, l, o) { return w * (o - 1) - l; }
export function kellyPush(w, l, o, frac) {
  const b = o - 1; if (b <= 0 || w + l <= 0) return 0;
  const f = (b * w - l) / (b * (w + l));
  return Math.max(0, f * frac);
}
export const fair = (w, l) => (w > 0 ? 1 + l / w : Infinity);
