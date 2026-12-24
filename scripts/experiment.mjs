// Walk-forward comparison of rating sources: goals, xG, market-implied expectations.
import fs from 'node:fs';
import { fit, matrix, oneX2, devigPower as devig } from '../src/model.js';
import { implied } from '../src/price.js';
const RAW = new URL('../raw/', import.meta.url).pathname;
const L = ['E0', 'SP1', 'D1', 'F1'], SEAS = ['2223', '2324', '2425', '2526', '2627'];
const num = x => (x === undefined || x === '' ? null : +x);
const day = s => { const [d, m, y] = s.split('/').map(Number); return Math.floor(Date.UTC(y < 100 ? 2000 + y : y, m - 1, d) / 864e5); };
function csv(t) { const l = t.replace(/^\uFEFF/, '').split(/\r?\n/).filter(x => x.trim()); const h = l[0].split(','); return l.slice(1).map(r => { const v = r.split(','); const o = {}; h.forEach((k, i) => o[k] = v[i]); return o; }); }
const pick = (r, sets) => { for (const s of sets) { const o = s.map(k => num(r[k])); if (o.every(x => x > 1)) return o; } return null; };
const C1 = [['PSCH', 'PSCD', 'PSCA'], ['BFECH', 'BFECD', 'BFECA'], ['AvgCH', 'AvgCD', 'AvgCA']], CO = [['PC>2.5', 'PC<2.5'], ['BFEC>2.5', 'BFEC<2.5'], ['AvgC>2.5', 'AvgC<2.5']];
const res = m => (m.hg > m.ag ? 0 : m.hg === m.ag ? 1 : 2);
const data = {};
const t0 = Date.now();
for (const id of L) {
  let all = [];
  for (const s of SEAS) { const f = `${RAW}${id}_${s}.csv`; if (!fs.existsSync(f)) continue;
    all = all.concat(csv(fs.readFileSync(f, 'utf8')).filter(r => r.HomeTeam && r.FTHG !== '' && r.FTHG !== undefined).map(r => ({ s, d: day(r.Date), h: r.HomeTeam.trim(), a: r.AwayTeam.trim(), hg: +r.FTHG, ag: +r.FTAG, hx: num(r.HxG), ax: num(r.AxG), mk: pick(r, C1), ou: pick(r, CO) }))); }
  all.sort((a, b) => a.d - b.d);
  for (const m of all) if (m.mk) { const [lh, la] = implied(devig(m.mk), m.ou ? devig(m.ou)[0] : null, -0.1, 2.7); m.ih = lh; m.ia = la; }
  data[id] = all;
}
console.log('implied computed in', ((Date.now() - t0) / 1000).toFixed(1), 's');
const PROMO = { att: -0.18, def: -0.15 };
function priors(all, season) { const i = SEAS.indexOf(season); if (i <= 0) return {}; const prev = new Set(all.filter(m => m.s === SEAS[i - 1]).flatMap(m => [m.h, m.a])); const pr = {}; for (const m of all) if (m.s === season) for (const t of [m.h, m.a]) if (!prev.has(t)) pr[t] = PROMO; return pr; }
// target = weighted mix of goals / xG / market-implied (weights renormalised over what's available)
function row(m, w) {
  const parts = [[w.g, m.hg, m.ag], [w.x, m.hx, m.ax], [w.m, m.ih, m.ia]].filter(([k, a]) => k > 0 && a != null);
  const W = parts.reduce((s, p) => s + p[0], 0); if (!W) return null;
  return { ...m, hx: parts.reduce((s, p) => s + p[0] * p[1], 0) / W, ax: parts.reduce((s, p) => s + p[0] * p[2], 0) / W };
}
function run(seasons, w, opt) {
  let n = 0, ll = 0, llk = 0, acc = 0;
  for (const id of L) {
    const all = data[id], rows = all.map(m => row(m, w));
    const test = all.map((m, i) => [m, i]).filter(([m]) => seasons.includes(m.s));
    let P = null, fd = -1, fs_ = null;
    for (const [m] of test) {
      if (m.d - fd >= 7 || m.s !== fs_) { fd = m.d - 1; const hist = rows.filter((r, i) => r && all[i].d <= fd && all[i].d > fd - 900); P = fit(hist, fd, { xi: opt.xi, wx: 1, l2: opt.l2, prior: priors(all, m.s), init: m.s === fs_ ? P : null, iters: P && m.s === fs_ ? 150 : 500 }); fs_ = m.s; }
      if (!m.mk) continue;
      const t = n_ => P.teams[n_] || priors(all, m.s)[n_] || PROMO;
      const lh = Math.exp(P.mu + P.home + t(m.h).att - t(m.a).def), la = Math.exp(P.mu + t(m.a).att - t(m.h).def);
      const x = oneX2(matrix(lh, la, P.rho)), k = res(m), pk = devig(m.mk);
      n++; ll -= Math.log(x[k]); llk -= Math.log(pk[k]); acc += x.indexOf(Math.max(...x)) === k;
    }
  }
  return { ll: +(ll / n).toFixed(4), market: +(llk / n).toFixed(4), acc: +(acc / n).toFixed(3), n };
}
const which = process.argv[2] || 'val';
const configs = [
  ['current: goals.3+xG.7 xi.0025 l2 3', { g: 0.3, x: 0.7, m: 0 }, { xi: 0.0025, l2: 3 }],
  ['NEW: mkt.8+g.2 xi.01 l2 .5', { g: 0.2, x: 0, m: 0.8 }, { xi: 0.01, l2: 0.5 }],
  ['NEW+xG: mkt.75+xG.15+g.1', { g: 0.1, x: 0.15, m: 0.75 }, { xi: 0.01, l2: 0.5 }],
];
for (const [name, w, opt] of configs) console.log(which, name.padEnd(36), JSON.stringify(run(which === 'val' ? ['2425'] : ['2526', '2627'], w, opt)));
