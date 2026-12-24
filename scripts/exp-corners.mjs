// Does market-implied supremacy improve corner predictions on top of team corner ratings?
import fs from 'node:fs';
import { fit, devigPower as devig, nbDist, over } from '../src/model.js';
import { implied } from '../src/price.js';
const RAW = new URL('../raw/', import.meta.url).pathname;
const L = ['E0', 'SP1', 'D1', 'F1'], SEAS = ['2223', '2324', '2425', '2526', '2627'];
const num = x => (x === undefined || x === '' ? null : +x);
const day = s => { const [d, m, y] = s.split('/').map(Number); return Math.floor(Date.UTC(y < 100 ? 2000 + y : y, m - 1, d) / 864e5); };
function csv(t) { const l = t.replace(/^\uFEFF/, '').split(/\r?\n/).filter(x => x.trim()); const h = l[0].split(','); return l.slice(1).map(r => { const v = r.split(','); const o = {}; h.forEach((k, i) => o[k] = v[i]); return o; }); }
const pick = (r, sets) => { for (const s of sets) { const o = s.map(k => num(r[k])); if (o.every(x => x > 1)) return o; } return null; };
const C1 = [['PSCH', 'PSCD', 'PSCA'], ['BFECH', 'BFECD', 'BFECA'], ['AvgCH', 'AvgCD', 'AvgCA']], CO = [['PC>2.5', 'PC<2.5'], ['BFEC>2.5', 'BFEC<2.5'], ['AvgC>2.5', 'AvgC<2.5']];
const bll = (p, y) => -Math.log(Math.max(1e-12, y ? p : 1 - p));
const out = {};
for (const [key, H, A, line, k] of [['corners', 'HC', 'AC', 9.5, 71], ['cards', 'HY', 'AY', 4.5, 36]]) {
  const res = {};
  for (const id of L) {
    let all = [];
    for (const s of SEAS) { const f = `${RAW}${id}_${s}.csv`; if (!fs.existsSync(f)) continue;
      all = all.concat(csv(fs.readFileSync(f, 'utf8')).filter(r => r.HomeTeam && r[H] !== '' && r[H] !== undefined).map(r => ({ s, d: day(r.Date), h: r.HomeTeam.trim(), a: r.AwayTeam.trim(), hg: +r[H], ag: +r[A], mk: pick(r, C1), ou: pick(r, CO) }))); }
    all.sort((a, b) => a.d - b.d);
    for (const m of all) if (m.mk) { const [lh, la] = implied(devig(m.mk), m.ou ? devig(m.ou)[0] : null, -0.1, 2.7); m.sup = lh - la; m.tot = lh + la; }
    let P = null, fd = -1, fs_ = null; const preds = [];
    for (const m of all.filter(m => ['2425', '2526', '2627'].includes(m.s))) {
      if (m.d - fd >= 7 || m.s !== fs_) { fd = m.d - 1; P = fit(all.filter(x => x.d <= fd && x.d > fd - 900), fd, { xi: 0.004, wx: 0, l2: 50, noRho: true, init: m.s === fs_ ? P : null, iters: P && m.s === fs_ ? 150 : 500 }); fs_ = m.s; }
      if (m.sup == null) continue;
      const t = n => P.teams[n] || { att: 0, def: 0 };
      preds.push({ m, eh: Math.exp(P.mu + P.home + t(m.h).att - t(m.a).def), ea: Math.exp(P.mu + t(m.a).att - t(m.h).def) });
    }
    res[id] = preds;
  }
  const all = Object.values(res).flat();
  const score = (b1, b2, seasons) => { let n = 0, l = 0; for (const { m, eh, ea } of all) { if (!seasons.includes(m.s)) continue; const mh = eh * Math.exp(b1 * m.sup + b2 * (m.tot - 2.7)), ma = ea * Math.exp(-b1 * m.sup + b2 * (m.tot - 2.7)); l += bll(over(nbDist(mh + ma, k, 40), line), m.hg + m.ag > line); n++; } return l / n; };
  let best = { v: Infinity };
  for (const b1 of [-0.1, -0.05, 0, 0.05, 0.1, 0.15]) for (const b2 of [-0.3, -0.2, -0.15, -0.1, -0.05, 0]) { const v = score(b1, b2, ['2425']); if (v < best.v) best = { b1, b2, v }; }
  out[key] = { best, testBase: +score(0, 0, ['2526', '2627']).toFixed(4), testNew: +score(best.b1, best.b2, ['2526', '2627']).toFixed(4) };
  console.log(key, JSON.stringify(out[key]));
}
