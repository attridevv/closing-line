// Build: download -> goal/corner/card models -> walk-forward record -> UCL joint model -> fixtures, stats, tables.
// Usage: node scripts/build.mjs [--no-download] [--quick]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fit, matrix, oneX2, sumWhere, devigPower as devig, nbDist, over } from '../src/model.js';
import { implied } from '../src/price.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const RAW = path.join(ROOT, 'raw'), OUT = path.join(ROOT, 'data');
fs.mkdirSync(RAW, { recursive: true }); fs.mkdirSync(OUT, { recursive: true });
const args = new Set(process.argv.slice(2));
const QUICK = args.has('--quick');

const LEAGUES = [
  { id: 'E0', name: 'Premier League', short: 'PL', fd: 'epl', rel: 3, top: 4 },
  { id: 'SP1', name: 'La Liga', short: 'LL', fd: 'la-liga', rel: 3, top: 4 },
  { id: 'D1', name: 'Bundesliga', short: 'BL', fd: 'bundesliga', rel: 2, top: 4 },
  { id: 'F1', name: 'Ligue 1', short: 'L1', fd: 'ligue-1', rel: 2, top: 3 },
];
const EXTRA = ['I1', 'P1', 'N1', 'T1', 'B1', 'G1']; // only to rate Champions League opponents
const SEASONS = ['2223', '2324', '2425', '2526', '2627'];
const CUR = '2627', FD_YEAR = '2026';
const UA = { 'User-Agent': 'Mozilla/5.0 (Macintosh) closing-line-build' };
// Goal ratings learn from a mix of market-implied expected goals (from closing odds), xG and real goals.
// Chosen by walk-forward test (scripts/experiment.mjs): tuned on 24/25, confirmed on 25/26 + 26/27.
const GOALS = { xi: 0.01, wx: 1, l2: 0.5 };
const MIX = { g: 0.1, x: 0.15, m: 0.75 };
function goalRow(m, w = MIX) {
  const parts = [[w.g, m.hg, m.ag], [w.x, m.hx, m.ax], [w.m, m.ih, m.ia]].filter(([k, a]) => k > 0 && a != null);
  const W = parts.reduce((s, p) => s + p[0], 0);
  return { ...m, hx: parts.reduce((s, p) => s + p[0] * p[1], 0) / W, ax: parts.reduce((s, p) => s + p[0] * p[2], 0) / W };
}
function addImplied(rows) { for (const m of rows) if (m.mk && m.ih == null) { const [lh, la] = implied(devig(m.mk), m.ou ? devig(m.ou)[0] : null, -0.1, 2.7); m.ih = lh; m.ia = la; } return rows; }
const STATS = { xi: 0.004, wx: 0, l2: 50, noRho: true }; // corners / cards

const UCL_ALIAS = {
  'AEK Athens': 'AEK', 'Athletic Club': 'Ath Bilbao', 'Atleti': 'Ath Madrid', 'B. Dortmund': 'Dortmund', 'Bayern München': 'Bayern Munich',
  'Fenerbahçe': 'Fenerbahce', 'Frankfurt': 'Ein Frankfurt', 'Leipzig': 'RB Leipzig', 'Man Utd': 'Man United', 'Olympiacos': 'Olympiakos',
  'PSV': 'PSV Eindhoven', 'Paris': 'Paris SG', 'Real Betis': 'Betis', 'Sporting CP': 'Sp Lisbon', 'Union SG': 'St. Gilloise',
};
const DISPLAY = {
  'Ath Madrid': 'Atlético Madrid', 'Ath Bilbao': 'Athletic Club', 'Sociedad': 'Real Sociedad', 'Vallecano': 'Rayo Vallecano', 'Espanol': 'Espanyol',
  'Betis': 'Real Betis', 'La Coruna': 'Deportivo', 'Celta': 'Celta Vigo', 'Alaves': 'Alavés', "Nott'm Forest": 'Nottingham Forest', 'Man United': 'Manchester United',
  'Man City': 'Manchester City', 'Ein Frankfurt': 'Eintracht Frankfurt', "M'gladbach": 'Gladbach', 'FC Koln': 'Köln', 'Paris SG': 'PSG',
  'Sp Lisbon': 'Sporting CP', 'PSV Eindhoven': 'PSV', 'Olympiakos': 'Olympiacos', 'St. Gilloise': 'Union SG', 'Schalke 04': 'Schalke', 'Fenerbahce': 'Fenerbahçe',
};

async function get(url, file) {
  const f = path.join(RAW, file);
  if (args.has('--no-download') && fs.existsSync(f)) return fs.readFileSync(f, 'utf8');
  try {
    const r = await fetch(url, { headers: UA, redirect: 'follow', signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error(String(r.status));
    const t = await r.text(); fs.writeFileSync(f, t); return t;
  } catch (e) { if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8'); throw new Error(`${url} ${e.message}`); }
}
function csv(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim());
  const head = lines[0].split(',');
  return lines.slice(1).map(l => { const v = l.split(','); const o = {}; head.forEach((h, i) => o[h] = v[i]); return o; });
}
const num = x => (x === undefined || x === '' ? null : +x);
const day = s => { const [d, m, y] = s.split('/').map(Number); return Math.floor(Date.UTC(y < 100 ? 2000 + y : y, m - 1, d) / 864e5); };
const dayIso = s => Math.floor(Date.parse(s.replace(' ', 'T')) / 864e5);
const iso = d => new Date(d * 864e5).toISOString().slice(0, 10);
const TODAY = Math.floor(Date.now() / 864e5);
const r3 = x => +x.toFixed(3);

function pick(r, sets) { for (const s of sets) { const o = s.map(k => num(r[k])); if (o.every(x => x > 1)) return o; } return null; }
const SHARP_1X2 = [['PSCH', 'PSCD', 'PSCA'], ['BFECH', 'BFECD', 'BFECA'], ['AvgCH', 'AvgCD', 'AvgCA']];
const SHARP_OU = [['PC>2.5', 'PC<2.5'], ['BFEC>2.5', 'BFEC<2.5'], ['AvgC>2.5', 'AvgC<2.5']];
const PRE_1X2 = [['PSH', 'PSD', 'PSA'], ['BFEH', 'BFED', 'BFEA'], ['AvgH', 'AvgD', 'AvgA']];
const PRE_OU = [['P>2.5', 'P<2.5'], ['BFE>2.5', 'BFE<2.5'], ['Avg>2.5', 'Avg<2.5']];

function parse(text, season, lg) {
  return csv(text).filter(r => r.HomeTeam && r.FTHG !== '' && r.FTHG !== undefined).map(r => ({
    lg, s: season, d: day(r.Date), h: r.HomeTeam.trim(), a: r.AwayTeam.trim(), hg: +r.FTHG, ag: +r.FTAG,
    hx: num(r.HxG), ax: num(r.AxG), hc: num(r.HC), ac: num(r.AC), hy: num(r.HY), ay: num(r.AY), hr: num(r.HR), ar: num(r.AR),
    hst: num(r.HST), ast: num(r.AST), ref: r.Referee?.trim() || null,
    mk: pick(r, SHARP_1X2), ou: pick(r, SHARP_OU),
  }));
}
const res = m => (m.hg > m.ag ? 0 : m.hg === m.ag ? 1 : 2);
const PROMO = { att: -0.18, def: -0.15 };
function priorsAt(all, season) {
  const i = SEASONS.indexOf(season); if (i <= 0) return {};
  const prev = new Set(all.filter(m => m.s === SEASONS[i - 1]).flatMap(m => [m.h, m.a]));
  const pr = {}; for (const m of all) if (m.s === season) for (const t of [m.h, m.a]) if (!prev.has(t)) pr[t] = PROMO;
  return pr;
}
// weekly walk-forward: refit with data strictly before each week, then predict that week
function walk(all, seasons, toRow, opt, predict) {
  const test = all.filter(m => seasons.includes(m.s)).sort((a, b) => a.d - b.d);
  let params = null, fitDay = -1, fitSeason = null; const out = [];
  for (const m of test) {
    if (m.d - fitDay >= 7 || m.s !== fitSeason) {
      fitDay = m.d - 1;
      const hist = all.filter(x => x.d <= fitDay && x.d > fitDay - 900).map(toRow).filter(Boolean);
      params = fit(hist, fitDay, { ...opt, prior: opt.noRho ? {} : priorsAt(all, m.s), init: m.s === fitSeason ? params : null, iters: params && m.s === fitSeason ? 150 : 500 });
      fitSeason = m.s;
    }
    out.push(predict(m, params));
  }
  return out.filter(Boolean);
}
function lamOf(params, h, a) {
  const t = n => params.teams[n] || { att: 0, def: 0 };
  return [Math.exp(params.mu + params.home + t(h).att - t(a).def), Math.exp(params.mu + t(a).att - t(h).def)];
}
function dispersion(pairs) { // method-of-moments NB dispersion from (observed, predicted mean)
  let a = 0, b = 0; for (const [x, m] of pairs) { a += m * m; b += (x - m) ** 2 - m; }
  return b <= 0 ? 1e6 : Math.max(2, a / b);
}
// tighter games (fewer expected goals) see more cards; coefficient fitted on 24/25 (scripts/exp-corners.mjs)
const cardAdj = tot => Math.exp(-0.1 * (tot - 2.7));
const bll = (p, y) => -Math.log(Math.max(1e-12, y ? p : 1 - p));

// ---------- load ----------
const t0 = Date.now();
const data = {};
for (const L of LEAGUES) {
  let all = [];
  for (const s of SEASONS) {
    try { all = all.concat(parse(await get(`https://football-data.co.uk/mmz4281/${s}/${L.id}.csv`, `${L.id}_${s}.csv`), s, L.id)); } catch (e) { console.warn('skip', L.id, s, e.message); }
  }
  data[L.id] = addImplied(all.sort((a, b) => a.d - b.d));
}
const extra = [];
for (const id of EXTRA) for (const s of ['2526', '2627']) {
  try { extra.push(...parse(await get(`https://football-data.co.uk/mmz4281/${s}/${id}.csv`, `${id}_${s}.csv`), s, id)); } catch (e) { console.warn('skip', id, s, e.message); }
}
addImplied(extra);
const fixturesCsv = csv(await get('https://football-data.co.uk/fixtures.csv', 'fixtures.csv'));
const uclFeeds = {};
for (const y of ['2025', FD_YEAR]) uclFeeds[y] = JSON.parse(await get(`https://fixturedownload.com/feed/json/champions-league-${y}`, `fd_UCL_${y}.json`));
console.log('loaded', Object.values(data).reduce((s, a) => s + a.length, 0) + extra.length, 'matches');

// ---------- record: goals (walk-forward on 25/26 + 26/27) ----------
const TEST = ['2526', '2627'];
const rec = { goals: { n: 0, model: 0, market: 0, accM: 0, accK: 0, ouM: 0, ouK: 0, bttsM: 0, bttsBase: 0, ouBase: 0 } };
const calG = Array.from({ length: 10 }, () => [0, 0, 0]);
for (const L of LEAGUES) {
  const rows = walk(data[L.id], TEST, m => goalRow(m), GOALS, (m, p) => {
    const [lh, la] = lamOf(p, m.h, m.a), P = matrix(lh, la, p.rho);
    return { m, x: oneX2(P), o: sumWhere(P, (h, a) => h + a > 2), b: sumWhere(P, (h, a) => h > 0 && a > 0) };
  });
  for (const { m, x, o, b } of rows) {
    const pk = devig(m.mk); if (!pk) continue;
    const k = res(m), G = rec.goals; G.n++;
    G.model += -Math.log(x[k]); G.market += -Math.log(pk[k]);
    G.accM += x.indexOf(Math.max(...x)) === k; G.accK += pk.indexOf(Math.max(...pk)) === k;
    const po = devig(m.ou), yo = m.hg + m.ag > 2;
    G.ouM += bll(o, yo); G.ouK += po ? bll(po[0], yo) : bll(o, yo); G.ouBase += bll(0.52, yo);
    const yb = m.hg > 0 && m.ag > 0; G.bttsM += bll(b, yb); G.bttsBase += bll(0.52, yb);
    x.forEach((p, i) => { const bi = Math.min(9, Math.floor(p * 10)); calG[bi][0] += p; calG[bi][1] += i === k; calG[bi][2]++; });
  }
}
{ const G = rec.goals; for (const k of ['model', 'market', 'accM', 'accK', 'ouM', 'ouK', 'ouBase', 'bttsM', 'bttsBase']) G[k] = r3(G[k] / G.n); }
rec.goals.cal = calG.filter(b => b[2] > 20).map(([p, y, n]) => ({ p: r3(p / n), y: r3(y / n), n }));
console.log('goals', JSON.stringify({ ...rec.goals, cal: undefined }));

// ---------- corners & cards ----------
const STAT_DEF = {
  corners: { row: m => (m.hc == null ? null : { ...m, hg: m.hc, ag: m.ac, hx: null, ax: null }), lines: [8.5, 9.5, 10.5], val: m => m.hc + m.ac },
  cards: { row: m => (m.hy == null ? null : { ...m, hg: m.hy, ag: m.ay, hx: null, ax: null }), lines: [3.5, 4.5, 5.5], val: m => m.hy + m.ay },
};
const disp = {};
for (const [key, D] of Object.entries(STAT_DEF)) {
  const pairsT = [], pairsTeam = [];
  for (const L of LEAGUES) walk(data[L.id], ['2425'], D.row, STATS, (m, p) => {
    const v = D.row(m); if (!v) return null;
    const [eh, ea] = lamOf(p, m.h, m.a);
    pairsT.push([v.hg + v.ag, eh + ea]); pairsTeam.push([v.hg, eh], [v.ag, ea]); return null;
  });
  disp[key] = { k: r3(dispersion(pairsT)), kt: r3(dispersion(pairsTeam)) };
  const R = { n: 0, model: {}, base: {}, mae: 0, maeBase: 0 };
  for (const l of D.lines) { R.model[l] = 0; R.base[l] = 0; }
  const cal = Array.from({ length: 10 }, () => [0, 0, 0]);
  for (const L of LEAGUES) {
    const all = data[L.id];
    walk(all, TEST, D.row, STATS, (m, p) => {
      if (!D.row(m)) return null;
      const [eh, ea] = lamOf(p, m.h, m.a), y = D.val(m);
      const mu = (eh + ea) * (key === 'cards' && m.ih != null ? cardAdj(m.ih + m.ia) : 1);
      const prev = all.filter(x => x.d < m.d && x.d > m.d - 365 && D.row(x));
      const base = prev.reduce((s, x) => s + D.val(x), 0) / (prev.length || 1);
      const dm = nbDist(mu, disp[key].k, 40), db = nbDist(base, disp[key].k, 40);
      R.n++; R.mae += Math.abs(y - mu); R.maeBase += Math.abs(y - base);
      for (const l of D.lines) {
        const po = over(dm, l); R.model[l] += bll(po, y > l); R.base[l] += bll(over(db, l), y > l);
        const bi = Math.min(9, Math.floor(po * 10)); cal[bi][0] += po; cal[bi][1] += y > l; cal[bi][2]++;
      }
      return null;
    });
  }
  for (const l of D.lines) { R.model[l] = r3(R.model[l] / R.n); R.base[l] = r3(R.base[l] / R.n); }
  R.mae = r3(R.mae / R.n); R.maeBase = r3(R.maeBase / R.n);
  R.cal = cal.filter(b => b[2] > 20).map(([p, y, n]) => ({ p: r3(p / n), y: r3(y / n), n }));
  rec[key] = R;
  console.log(key, JSON.stringify(disp[key]), JSON.stringify({ ...R, cal: undefined }));
}

// ---------- current fits ----------
const FIT = {};
for (const L of LEAGUES) {
  const all = data[L.id], recent = all.filter(m => m.d > TODAY - 900);
  FIT[L.id] = {
    g: fit(recent.map(m => goalRow(m)), TODAY, { ...GOALS, prior: priorsAt(all, CUR), iters: 800 }),
    c: fit(recent.map(STAT_DEF.corners.row).filter(Boolean), TODAY, { ...STATS, iters: 800 }),
    y: fit(recent.map(STAT_DEF.cards.row).filter(Boolean), TODAY, { ...STATS, iters: 800 }),
  };
}
for (const id of EXTRA) {
  const rows = extra.filter(m => m.lg === id); if (!rows.length) continue;
  FIT[id] = { c: fit(rows.map(STAT_DEF.corners.row).filter(Boolean), TODAY, { ...STATS, iters: 600 }), y: fit(rows.map(STAT_DEF.cards.row).filter(Boolean), TODAY, { ...STATS, iters: 600 }) };
}

// ---------- Champions League joint goal model ----------
const uclMatches = [];
for (const [y, feed] of Object.entries(uclFeeds)) for (const f of feed) {
  if (f.HomeTeamScore == null) continue;
  uclMatches.push({ lg: 'UCL', s: y === '2025' ? '2526' : '2627', d: dayIso(f.DateUtc), h: UCL_ALIAS[f.HomeTeam] || f.HomeTeam, a: UCL_ALIAS[f.AwayTeam] || f.AwayTeam, hg: f.HomeTeamScore, ag: f.AwayTeamScore, hx: null, ax: null });
}
const domesticTeams = new Set([...Object.values(data).flat(), ...extra].map(m => m.h));
const uclTeams = new Set(uclMatches.flatMap(m => [m.h, m.a]));
const uclPrior = {}; for (const t of uclTeams) if (!domesticTeams.has(t)) uclPrior[t] = { att: -0.3, def: -0.3 };
const jointRows = [...LEAGUES.flatMap(L => data[L.id].filter(m => m.s >= '2526')), ...extra].map(m => goalRow(m)).concat(uclMatches.map(m => goalRow(m)));
// slower decay than domestic: cross-league strength is only identified through UCL games, which are sparse
const UCLFIT = fit(jointRows, TODAY, { xi: 0.004, wx: 1, l2: 2, prior: uclPrior, iters: 900 });
console.log('UCL joint fit', Object.keys(UCLFIT.teams).length, 'teams; UCL-only teams:', Object.keys(uclPrior).join(', '));

// ---------- helpers ----------
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function norm(s) { return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\b(fc|cf|afc|sc|ac|as|ss|ssc|us|rc|cd|ud|sd|sv|vfb|vfl|tsg|fsv|1\.|bc|ogc|losc|stade|club|de|real|calcio|olympique)\b/g, '').replace(/[^a-z0-9]/g, ''); }
function nameMap(fdm, cur) {
  const votes = {};
  for (const f of fdm) {
    if (f.HomeTeamScore == null) continue;
    const d = dayIso(f.DateUtc);
    for (const m of cur) if (Math.abs(m.d - d) <= 1 && m.hg === f.HomeTeamScore && m.ag === f.AwayTeamScore) {
      (votes[f.HomeTeam] ||= {})[m.h] = (votes[f.HomeTeam][m.h] || 0) + 1;
      (votes[f.AwayTeam] ||= {})[m.a] = (votes[f.AwayTeam][m.a] || 0) + 1;
    }
  }
  const map = {}; for (const k in votes) map[k] = Object.entries(votes[k]).sort((a, b) => b[1] - a[1])[0][0];
  const teams = [...new Set(cur.flatMap(m => [m.h, m.a]))];
  for (const f of fdm) for (const n of [f.HomeTeam, f.AwayTeam]) if (!map[n]) { const t = teams.find(t => norm(t) === norm(n) || norm(n).includes(norm(t)) || norm(t).includes(norm(n))); if (t) map[n] = t; }
  return map;
}
function teamStats(rows, t) {
  const S = { p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, xgf: 0, xga: 0, xn: 0, sotf: 0, sota: 0, cf: 0, ca: 0, yc: 0, rc: 0, o25: 0, btts: 0, cs: 0, fts: 0, c95: 0, y45: 0, form: [], last: [] };
  for (const m of rows) {
    const home = m.h === t; if (!home && m.a !== t) continue;
    const gf = home ? m.hg : m.ag, ga = home ? m.ag : m.hg;
    S.p++; S.gf += gf; S.ga += ga;
    if (m.hx != null) { S.xgf += home ? m.hx : m.ax; S.xga += home ? m.ax : m.hx; S.xn++; }
    S.sotf += (home ? m.hst : m.ast) || 0; S.sota += (home ? m.ast : m.hst) || 0;
    S.cf += (home ? m.hc : m.ac) || 0; S.ca += (home ? m.ac : m.hc) || 0;
    S.yc += (home ? m.hy : m.ay) || 0; S.rc += (home ? m.hr : m.ar) || 0;
    S.o25 += m.hg + m.ag > 2; S.btts += m.hg > 0 && m.ag > 0; S.cs += ga === 0; S.fts += gf === 0;
    S.c95 += (m.hc + m.ac) > 9.5; S.y45 += (m.hy + m.ay) > 4.5;
    const r = gf > ga ? 'W' : gf === ga ? 'D' : 'L'; S[{ W: 'w', D: 'd', L: 'l' }[r]]++;
    S.form.push(r); S.last.push({ d: iso(m.d), o: home ? m.a : m.h, ha: home ? 'H' : 'A', gf, ga, c: (home ? m.hc : m.ac), y: (home ? m.hy : m.ay) });
  }
  const n = S.p || 1, f = (x, d = 2) => +(x / n).toFixed(d);
  return {
    p: S.p, w: S.w, d: S.d, l: S.l, pts: S.w * 3 + S.d, gf: S.gf, ga: S.ga,
    gpg: f(S.gf), gapg: f(S.ga), xg: S.xn ? +(S.xgf / S.xn).toFixed(2) : null, xga: S.xn ? +(S.xga / S.xn).toFixed(2) : null,
    sot: f(S.sotf, 1), sota: f(S.sota, 1), cor: f(S.cf, 1), cora: f(S.ca, 1), yc: f(S.yc, 1), rc: S.rc,
    o25: f(S.o25), btts: f(S.btts), cs: f(S.cs), fts: f(S.fts), c95: f(S.c95), y45: f(S.y45),
    form: S.form.slice(-6), last: S.last.slice(-6).reverse(),
  };
}
function cornerCardFor(h, a, hl, al) {
  if (hl && hl === al && FIT[hl]?.c) return { c: lamOf(FIT[hl].c, h, a), y: lamOf(FIT[hl].y, h, a) };
  // cross-league (Champions League): each side's rates relative to its own league
  const out = {};
  for (const fld of ['c', 'y']) {
    const side = (lg, t) => { const P = FIT[lg]?.[fld]; const tt = P?.teams[t]; return { att: tt?.att ?? 0, def: tt?.def ?? 0, mu: P?.mu ?? (fld === 'c' ? 1.55 : 0.7), home: P?.home ?? 0.08 }; };
    const H = side(hl, h), A = side(al, a), mu = (H.mu + A.mu) / 2, home = (H.home + A.home) / 2;
    out[fld] = [Math.exp(mu + home + H.att - A.def), Math.exp(mu + A.att - H.def)];
  }
  return out;
}
const leagueOf = {};
for (const L of LEAGUES) for (const m of data[L.id].filter(m => m.s === CUR)) { leagueOf[m.h] = L.id; leagueOf[m.a] = L.id; }
for (const m of extra.filter(m => m.s === CUR)) { leagueOf[m.h] ||= m.lg; leagueOf[m.a] ||= m.lg; }
const curRows = id => (data[id] || extra.filter(m => m.lg === id)).filter(m => m.s === CUR);

// referees (only the Premier League file has them)
const refs = {};
const e0r = data.E0.filter(m => m.s >= '2526' && m.ref);
for (const m of e0r) { const r = (refs[m.ref] ||= { n: 0, y: 0 }); r.n++; r.y += m.hy + m.ay; }
const refAvg = e0r.reduce((s, m) => s + m.hy + m.ay, 0) / e0r.length;

function simulate(teams, base, fixtures, N, seed) {
  const R = rng(seed), T = teams.length, ti = Object.fromEntries(teams.map((t, i) => [t, i]));
  const pos = teams.map(() => new Array(T).fill(0)), ptsSum = new Array(T).fill(0);
  const fx = fixtures.map(f => { const P = matrix(f.lh, f.la, f.rho); const cells = []; let c = 0; for (let h = 0; h <= 7; h++) for (let a = 0; a <= 7; a++) { c += P[h][a]; cells.push([c, h, a]); } return { i: ti[f.h], j: ti[f.a], cells, tot: c }; }).filter(f => f.i != null && f.j != null);
  for (let s = 0; s < N; s++) {
    const p = base.map(b => b.pts), gd = base.map(b => b.gd), gf = base.map(b => b.gf);
    for (const f of fx) {
      const u = R() * f.tot; let lo = 0, hi = f.cells.length - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (f.cells[mid][0] < u) lo = mid + 1; else hi = mid; }
      const [, hg, ag] = f.cells[lo];
      gd[f.i] += hg - ag; gd[f.j] += ag - hg; gf[f.i] += hg; gf[f.j] += ag;
      if (hg > ag) p[f.i] += 3; else if (hg < ag) p[f.j] += 3; else { p[f.i]++; p[f.j]++; }
    }
    const order = teams.map((_, i) => i).sort((x, y) => p[y] - p[x] || gd[y] - gd[x] || gf[y] - gf[x] || R() - 0.5);
    order.forEach((i, k) => pos[i][k]++); for (let i = 0; i < T; i++) ptsSum[i] += p[i];
  }
  return teams.map((t, i) => ({ t, xpts: +(ptsSum[i] / N).toFixed(1), pos: pos[i].map(x => +(x / N).toFixed(4)) }));
}
function fixtureOut(comp, f, g, h, a, hl, al, mkRow) {
  let [lh, la] = lamOf(g, h, a); const rho = g.rho;
  const model = { lh: r3(lh), la: r3(la), x: oneX2(matrix(lh, la, rho)).map(r3) };
  let src = 'model', mk = null;
  if (mkRow) {
    const x = pick(mkRow, PRE_1X2), ou = pick(mkRow, PRE_OU);
    if (x) {
      [lh, la] = implied(devig(x), ou ? devig(ou)[0] : null, rho, lh + la); src = 'market';
      mk = { x, ou, b365: pick(mkRow, [['B365H', 'B365D', 'B365A']]), best: pick(mkRow, [['MaxH', 'MaxD', 'MaxA']]) };
    }
  }
  const cc = cornerCardFor(h, a, hl, al);
  const ref = mkRow?.Referee?.trim() || null, rf = ref && refs[ref]?.n >= 5 ? refs[ref] : null;
  const yMul = (rf ? Math.max(0.8, Math.min(1.25, (rf.y / rf.n) / refAvg)) : 1) * cardAdj(lh + la);
  return {
    id: `${comp}-${f.MatchNumber ?? (h + a).replace(/\W/g, '')}`, comp, dt: f.DateUtc ? f.DateUtc.replace(' ', 'T') : null, r: f.RoundNumber ?? null,
    h, a, hl, al, src, g: { lh: r3(lh), la: r3(la), rho }, model, mk,
    c: { h: r3(cc.c[0]), a: r3(cc.c[1]) }, y: { h: r3(cc.y[0] * yMul), a: r3(cc.y[1] * yMul) },
    ref: ref ? { name: ref, avg: rf ? +(rf.y / rf.n).toFixed(2) : null, n: rf?.n || 0 } : null,
  };
}

// ---------- domestic competitions ----------
const comps = [], allTeamsStats = {};
for (const L of LEAGUES) {
  const cur = data[L.id].filter(m => m.s === CUR), F = FIT[L.id];
  const teams = [...new Set(cur.flatMap(m => [m.h, m.a]))].sort();
  for (const t of teams) { if (!F.g.teams[t]) F.g.teams[t] = { ...PROMO }; allTeamsStats[t] = { ...teamStats(cur, t), lg: L.id }; }
  const fdm = JSON.parse(await get(`https://fixturedownload.com/feed/json/${L.fd}-${FD_YEAR}`, `fd_${L.id}.json`).catch(() => '[]'));
  const map = nameMap(fdm, cur), played = new Set(cur.map(m => m.h + '|' + m.a));
  const remaining = [];
  for (const f of fdm) { const h = map[f.HomeTeam], a = map[f.AwayTeam]; if (h && a && !played.has(h + '|' + a)) remaining.push({ f, h, a }); }
  const listed = new Set(remaining.map(x => x.h + '|' + x.a));
  for (const h of teams) for (const a of teams) if (h !== a && !played.has(h + '|' + a) && !listed.has(h + '|' + a)) remaining.push({ f: {}, h, a });
  const fxRows = fixturesCsv.filter(r => r.Div === L.id), now = Date.now();
  const when = x => Date.parse(x.f.DateUtc.replace(' ', 'T'));
  let up = remaining.filter(x => x.f.DateUtc && when(x) > now - 2 * 3600e3 && when(x) < now + 16 * 864e5);
  if (!up.length) up = remaining.filter(x => x.f.DateUtc && when(x) > now).sort((x, y) => when(x) - when(y)).slice(0, teams.length);
  const fixtures = up.map(x => fixtureOut(L.id, x.f, F.g, x.h, x.a, L.id, L.id, fxRows.find(r => r.HomeTeam?.trim() === x.h && r.AwayTeam?.trim() === x.a))).sort((p, q) => (p.dt || '').localeCompare(q.dt || ''));
  const sim = simulate(teams, teams.map(t => { const s = allTeamsStats[t]; return { pts: s.pts, gd: s.gf - s.ga, gf: s.gf }; }),
    remaining.map(x => { const [lh, la] = lamOf(F.g, x.h, x.a); return { h: x.h, a: x.a, lh, la, rho: F.g.rho }; }), QUICK ? 2000 : 10000, 7 + L.id.length);
  const T = teams.length;
  const table = teams.map((t, i) => {
    const s = allTeamsStats[t], sm = sim[i];
    return { t, p: s.p, w: s.w, d: s.d, l: s.l, gf: s.gf, ga: s.ga, pts: s.pts, xg: s.xg, xga: s.xga, form: s.form.slice(-5), xpts: sm.xpts,
      title: r3(sm.pos[0]), top: r3(sm.pos.slice(0, L.top).reduce((a, b) => a + b, 0)), rel: r3(sm.pos.slice(T - L.rel).reduce((a, b) => a + b, 0)) };
  }).sort((a, b) => b.pts - a.pts || (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf);
  const n = cur.length;
  const avg = { g: r3(cur.reduce((s, m) => s + m.hg + m.ag, 0) / n), c: r3(cur.reduce((s, m) => s + m.hc + m.ac, 0) / n), y: r3(cur.reduce((s, m) => s + m.hy + m.ay, 0) / n), btts: r3(cur.filter(m => m.hg && m.ag).length / n), o25: r3(cur.filter(m => m.hg + m.ag > 2).length / n) };
  comps.push({ id: L.id, name: L.name, short: L.short, kind: 'league', top: L.top, rel: L.rel, played: n, remaining: remaining.length, fixtures, table, avg });
  console.log(L.id, 'fixtures', fixtures.length, 'with odds', fixtures.filter(f => f.mk).length, 'unmapped', fdm.filter(f => !map[f.HomeTeam] || !map[f.AwayTeam]).length);
}

// ---------- Champions League ----------
{
  const feed = uclFeeds[FD_YEAR], nm = n => UCL_ALIAS[n] || n;
  const teams = [...new Set(feed.flatMap(f => [nm(f.HomeTeam), nm(f.AwayTeam)]))].sort();
  for (const t of teams) if (!allTeamsStats[t]) { const lg = leagueOf[t]; allTeamsStats[t] = lg ? { ...teamStats(curRows(lg), t), lg } : { lg: null }; }
  const played = feed.filter(f => f.HomeTeamScore != null), left = feed.filter(f => f.HomeTeamScore == null);
  const tab = Object.fromEntries(teams.map(t => [t, { t, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0, form: [] }]));
  for (const f of played) {
    const H = tab[nm(f.HomeTeam)], A = tab[nm(f.AwayTeam)], hg = f.HomeTeamScore, ag = f.AwayTeamScore;
    H.p++; A.p++; H.gf += hg; H.ga += ag; A.gf += ag; A.ga += hg;
    if (hg > ag) { H.w++; A.l++; H.pts += 3; H.form.push('W'); A.form.push('L'); } else if (hg < ag) { A.w++; H.l++; A.pts += 3; H.form.push('L'); A.form.push('W'); } else { H.d++; A.d++; H.pts++; A.pts++; H.form.push('D'); A.form.push('D'); }
  }
  const sim = simulate(teams, teams.map(t => ({ pts: tab[t].pts, gd: tab[t].gf - tab[t].ga, gf: tab[t].gf })),
    left.map(f => { const h = nm(f.HomeTeam), a = nm(f.AwayTeam), [lh, la] = lamOf(UCLFIT, h, a); return { h, a, lh, la, rho: UCLFIT.rho }; }), QUICK ? 2000 : 10000, 99);
  const table = teams.map((t, i) => ({ ...tab[t], form: tab[t].form.slice(-5), xpts: sim[i].xpts, title: r3(sim[i].pos.slice(0, 8).reduce((a, b) => a + b, 0)), top: r3(sim[i].pos.slice(0, 24).reduce((a, b) => a + b, 0)), rel: r3(sim[i].pos.slice(24).reduce((a, b) => a + b, 0)), lg: leagueOf[t] || null }))
    .sort((a, b) => b.pts - a.pts || (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf);
  const now = Date.now();
  let up = left.filter(f => Date.parse(f.DateUtc.replace(' ', 'T')) > now - 2 * 3600e3).sort((x, y) => x.DateUtc.localeCompare(y.DateUtc));
  const nextRound = up[0]?.RoundNumber; up = up.filter(f => f.RoundNumber <= nextRound + 1);
  const fixtures = up.map(f => fixtureOut('UCL', f, UCLFIT, nm(f.HomeTeam), nm(f.AwayTeam), leagueOf[nm(f.HomeTeam)] || null, leagueOf[nm(f.AwayTeam)] || null, null));
  const n = played.length;
  const avg = { g: r3(played.reduce((s, f) => s + f.HomeTeamScore + f.AwayTeamScore, 0) / n), btts: r3(played.filter(f => f.HomeTeamScore && f.AwayTeamScore).length / n), o25: r3(played.filter(f => f.HomeTeamScore + f.AwayTeamScore > 2).length / n), c: null, y: null };
  comps.push({ id: 'UCL', name: 'Champions League', short: 'UCL', kind: 'cup', top: 8, mid: 24, played: n, remaining: left.length, fixtures, table, avg, minor: Object.keys(uclPrior) });
  console.log('UCL fixtures', fixtures.length, 'played', n, 'teams', teams.length);
}

// ---------- write ----------
const used = new Set(comps.flatMap(c => [...c.fixtures.flatMap(f => [f.h, f.a]), ...c.table.map(t => t.t)]));
const teamsOut = {}; for (const t of used) teamsOut[t] = allTeamsStats[t] || { lg: leagueOf[t] || null };
fs.writeFileSync(path.join(OUT, 'app.json'), JSON.stringify({ built: new Date().toISOString(), comps, teams: teamsOut, display: DISPLAY, disp, record: { ...rec, test: TEST, opt: GOALS, mix: MIX, old: { model: 0.995, acc: 0.518 } } }));
for (const f of fs.readdirSync(OUT)) if (/^(E0|E1|SP1|D1|I1|F1|N1|P1|leagues|track)\.json$/.test(f)) fs.unlinkSync(path.join(OUT, f));
console.log('wrote data/app.json', (fs.statSync(path.join(OUT, 'app.json')).size / 1024).toFixed(0), 'KB in', ((Date.now() - t0) / 1000).toFixed(1), 's');
