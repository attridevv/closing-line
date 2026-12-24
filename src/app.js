import { devigPower, margin } from './model.js';
import { implied } from './price.js';
import { analyse, sensible, sameGame } from './engine.js';

// ---------- storage / state ----------
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { localStorage.setItem(k, JSON.stringify(v)); },
};
const DEF_SET = { bank: 1000, curr: '$', kfrac: 0.25, cap: 0.03 };
const S = { D: null, set: { ...DEF_SET, ...LS.get('cl-set', {}) }, bets: LS.get('cl-bets2', []), slip: LS.get('cl-slip', []), comp: LS.get('cl-comp', 'all'), cat: 'Top', AN: {} };
const save = () => { LS.set('cl-set', S.set); LS.set('cl-bets2', S.bets); LS.set('cl-slip', S.slip); };

// ---------- helpers ----------
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (p, d = 0) => (p * 100).toFixed(d) + '%';
const odd = o => (!isFinite(o) || o > 999 ? '—' : o >= 100 ? o.toFixed(0) : o >= 10 ? o.toFixed(1) : o.toFixed(2));
const money = x => { const v = Math.abs(x); return (x < 0 ? '−' : '') + S.set.curr + (v >= 1000 ? v.toLocaleString(undefined, { maximumFractionDigits: 0 }) : v.toFixed(v < 100 ? 2 : 0)); };
const sgn = x => (x > 0 ? '+' : x < 0 ? '−' : '') + pct(Math.abs(x), 1);
const nm = t => S.D.display[t] || t;
const shortName = t => { const n = nm(t); return n.length > 14 ? n.replace(/^(Borussia |Real |Atlético |Athletic |Sporting |Paris |Manchester |Nottingham |Eintracht |Bayern )/, '').slice(0, 14) : n; };
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const longDay = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('on'), 2400); }
function hue(s) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
function initials(t) { const n = nm(t).replace(/[^A-Za-zÀ-ÿ0-9 ]/g, ''); const w = n.split(/\s+/).filter(x => x.length > 1 && !/^(FC|CF|AC|SC|de|of)$/i.test(x)); return (w.length > 1 ? w.slice(0, 2).map(x => x[0]).join('') : (w[0] || n).slice(0, 3)).toUpperCase(); }
const badge = (t, size = 'm') => `<span class="badge ${size}" style="--h:${hue(t)}">${esc(initials(t))}</span>`;
const compOf = id => S.D.comps.find(c => c.id === id);
const COMP_COL = { E0: '#a78bfa', SP1: '#f97362', D1: '#f2c14e', F1: '#5eb6ff', UCL: '#c4f25a' };

// ---------- analysis cache ----------
function fixtures(comp = S.comp) { return S.D.comps.filter(c => comp === 'all' || c.id === comp).flatMap(c => c.fixtures); }
function allFixtures() { return S.D.comps.flatMap(c => c.fixtures); }
function fxById(id) { return allFixtures().find(f => f.id === id); }
function an(fx) {
  if (S.AN[fx.id]) return S.AN[fx.id];
  let f = { ...fx, hs: shortName(fx.h), as: shortName(fx.a) };
  const sh = LS.get('cl-sharp:' + fx.id, null);
  if (sh?.x?.every(o => o > 1)) {
    const [lh, la] = implied(devigPower(sh.x), sh.ou?.every(o => o > 1) ? devigPower(sh.ou)[0] : null, fx.g.rho, fx.model.lh + fx.model.la);
    f = { ...f, g: { ...fx.g, lh, la }, src: 'sharp' };
  }
  const A = analyse(f, S.D.disp); A.fx = f;
  return (S.AN[fx.id] = A);
}

// ---------- bankroll ----------
function profit(b) { return b.res === 'won' ? b.stake * (b.odds - 1) : b.res === 'lost' ? -b.stake : 0; }
function bankroll() { const pl = S.bets.reduce((s, b) => s + profit(b), 0); return { now: S.set.bank + pl, pl, open: S.bets.filter(b => b.res === 'open').reduce((s, b) => s + b.stake, 0) }; }
function kellyStake(p, o) { const b = o - 1; if (b <= 0) return 0; const f = Math.max(0, (b * p - (1 - p)) / b) * S.set.kfrac; return bankroll().now * Math.min(f, S.set.cap); }
function renderBank() { $('#bankBtn').innerHTML = `<span>Bankroll</span><b>${money(bankroll().now)}</b>`; const n = $('#slipCount'); if (n) n.textContent = S.slip.length || ''; }

// ---------- SVG bits ----------
function ring(p, size = 54, col = 'var(--lime)') {
  const r = size / 2 - 5, c = 2 * Math.PI * r;
  return `<svg class="ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="trk"/><circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke="${col}" stroke-dasharray="${(p * c).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 ${size / 2} ${size / 2})"/><text x="50%" y="50%" dy=".35em">${Math.round(p * 100)}<tspan>%</tspan></text></svg>`;
}
function donut(x, size = 150) {
  const r = size / 2 - 12, c = 2 * Math.PI * r, cols = ['var(--h)', 'var(--d)', 'var(--a)'];
  let off = 0; const seg = x.map((p, i) => { const s = `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke="${cols[i]}" stroke-dasharray="${Math.max(0, p * c - 3).toFixed(1)} ${c}" stroke-dashoffset="${(-off).toFixed(1)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>`; off += p * c; return s; }).join('');
  const mi = x.indexOf(Math.max(...x));
  return `<svg class="donut" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${seg}<text x="50%" y="47%" class="big">${pct(x[mi])}</text><text x="50%" y="62%" class="lab">${['home win', 'draw', 'away win'][mi]}</text></svg>`;
}
function hist(dist, from, to, exp, cls) {
  const vals = dist.slice(from, to + 1), mx = Math.max(...vals);
  return `<div class="hist ${cls}">${vals.map((p, i) => { const v = from + i; return `<div class="hb" title="${v}: ${pct(p, 1)}"><i style="height:${(p / mx * 100).toFixed(1)}%" class="${Math.abs(v - exp) < 0.5 ? 'pk' : ''}"></i><span>${v}</span></div>`; }).join('')}</div>`;
}
function heat(P, h, a) {
  const n = 6; let mx = 0; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) mx = Math.max(mx, P[i][j]);
  let s = `<div class="heat"><span class="corner">${esc(shortName(h))} ↓ · ${esc(shortName(a))} →</span><span></span>`;
  for (let j = 0; j < n; j++) s += `<span class="hd">${j}</span>`;
  for (let i = 0; i < n; i++) { s += `<span class="hd">${i}</span>`; for (let j = 0; j < n; j++) s += `<span class="c" style="--a:${(P[i][j] / mx).toFixed(2)}" title="${i}-${j}: ${pct(P[i][j], 1)} · fair ${odd(1 / P[i][j])}">${pct(P[i][j], 1)}</span>`; }
  return s + '</div>';
}

// ---------- router ----------
function route() { const h = location.hash.replace(/^#\/?/, ''); const [p, q] = h.split('?'); return { r: ['m', 'slip', 'tables', 'record'].includes(p) ? p : 'brief', q: Object.fromEntries(new URLSearchParams(q || '')) }; }
function render() {
  const { r, q } = route();
  $$('#nav a').forEach(a => a.classList.toggle('on', a.dataset.r === r));
  renderBank();
  const app = $('#app');
  try {
    app.innerHTML = r === 'brief' ? viewBrief() : r === 'm' ? viewMatch(q.id) : r === 'slip' ? viewSlip() : r === 'tables' ? viewTables(q.c) : viewRecord();
  } catch (e) { console.error(e); app.innerHTML = `<div class="empty">Something broke: ${esc(e.message)}</div>`; }
  if (r === 'm') wireMatch(q.id);
  window.__cl = { ready: true, route: r };
}

// ---------- Brief (home) ----------
function chips(cur, attr = 'data-comp', all = true) {
  return `<div class="chips">${all ? `<button class="chip ${cur === 'all' ? 'on' : ''}" ${attr}="all">All</button>` : ''}${S.D.comps.map(c => `<button class="chip ${cur === c.id ? 'on' : ''}" ${attr}="${c.id}"><i style="background:${COMP_COL[c.id]}"></i>${esc(c.name)}${attr === 'data-comp' ? `<small>${c.fixtures.length}</small>` : ''}</button>`).join('')}</div>`;
}
function window3(list) { // the next 3 days that actually have games
  const days = [...new Set(list.filter(f => f.dt).map(f => f.dt.slice(0, 10)))].sort().slice(0, 3);
  return list.filter(f => f.dt && days.includes(f.dt.slice(0, 10)));
}
function buildParlays(list) {
  const near = window3(list);
  const pool = near.map(f => { const A = an(f); const best = sensible(A, { min: 1.2, max: 1.75 }).find(c => !c.stat); return best && { f, A, c: best }; })
    .filter(Boolean).sort((u, v) => v.c.p - u.c.p);
  const seen = {}; const div = []; // variety: at most 2 legs of the same market
  for (const x of pool) { const k = x.c.id.replace(/^[HA](?=[OU])/, 'T'); if ((seen[k] = (seen[k] || 0) + 1) <= 2) div.push(x); }
  pool.length = 0; pool.push(...div);
  const P = [];
  const mk = (name, desc, legs) => { if (legs.length < 2) return; P.push({ name, desc, legs, p: legs.reduce((s, l) => s * l.c.p, 1) }); };
  mk('Safe double', 'The two most likely sensible picks in the next few days.', pool.slice(0, 2));
  mk('Treble', 'Three strong legs from different games.', pool.slice(0, 3));
  if (pool.length >= 5) mk('Five-fold', 'Bigger payout. Lose any leg and it is gone.', pool.slice(0, 5));
  const fav = near.map(f => ({ f, A: an(f) })).sort((u, v) => Math.max(v.A.x[0], v.A.x[2]) - Math.max(u.A.x[0], u.A.x[2]))[0];
  if (fav) {
    const A = fav.A, side = A.x[0] >= A.x[2] ? '1' : '2', find = id => A.cand.find(c => c.id === id);
    const res = A.x[side === '1' ? 0 : 2] > 0.6 ? find(side) : find(side === '1' ? '1X' : 'X2');
    const corner = A.cand.filter(c => c.id.startsWith('CO')).sort((u, v) => Math.abs(u.p - 0.78) - Math.abs(v.p - 0.78))[0];
    const legs = [res, find('O1.5'), corner].filter(Boolean).map(c => ({ f: fav.f, A, c }));
    P.push({ name: 'Bet builder', desc: `Same game: ${nm(fav.f.h)} v ${nm(fav.f.a)}. The legs are linked, so they're priced together.`, legs, p: sameGame(A, legs.map(l => l.c)), sg: true });
  }
  return P;
}
const link = f => `#/m?id=${encodeURIComponent(f.id)}`;
const vs = f => `${esc(shortName(f.h))} v ${esc(shortName(f.a))}`;
function viewBrief() {
  const list = fixtures().filter(f => f.dt).sort((a, b) => a.dt.localeCompare(b.dt));
  if (!list.length) return `${chips(S.comp)}<div class="empty">No fixtures in the window for this competition.</div>`;
  const As = list.map(f => ({ f, A: an(f) }));
  const nearIds = new Set(window3(list).map(f => f.id));
  const by = fn => As.filter(o => nearIds.has(o.f.id)).slice().sort((u, v) => fn(v) - fn(u))[0];
  const fav = by(o => Math.max(o.A.x[0], o.A.x[2])), goals = by(o => o.A.xg), corners = by(o => o.A.xc), cards = by(o => o.A.xy), flip = by(o => -Math.max(...o.A.x));
  const favSide = fav.A.x[0] >= fav.A.x[2] ? fav.f.h : fav.f.a;
  const near = window3(list);
  const picks = near.map(f => { const A = an(f); const c = sensible(A)[0]; return c && { f, A, c }; }).filter(Boolean).sort((u, v) => v.c.score - u.c.score).slice(0, 8);
  const parlays = buildParlays(list);
  const cut = Date.parse(list[0].dt) + 7 * 864e5, shown = S.showAll ? As : As.filter(o => Date.parse(o.f.dt) < cut), hidden = As.length - shown.length;
  const groups = {}; for (const o of shown) (groups[longDay.format(new Date(o.f.dt))] ||= []).push(o);
  const cp = (A, id) => pct(A.cand.find(c => c.id === id).p);
  return `
  <section class="brief">
    <p class="eyebrow">Your analyst · ${longDay.format(new Date())}</p>
    <h1>${near.length} matches in the next ${new Set(near.map(f => f.dt.slice(0, 10))).size} match days.<br><em>Here's what the numbers say.</em></h1>
    ${chips(S.comp)}
    <div class="spot">
      <a href="${link(fav.f)}" class="sp s1"><span>Strongest favourite</span><b>${esc(shortName(favSide))}</b><em>${pct(Math.max(fav.A.x[0], fav.A.x[2]))} to win</em><small>${vs(fav.f)}</small></a>
      <a href="${link(goals.f)}" class="sp s2"><span>Goal fest</span><b>${goals.A.xg.toFixed(1)} goals</b><em>Over 2.5 · ${pct(goals.A.o25)}</em><small>${vs(goals.f)}</small></a>
      <a href="${link(corners.f)}" class="sp s3"><span>Corner magnet</span><b>${corners.A.xc.toFixed(1)} corners</b><em>Over 9.5 · ${cp(corners.A, 'CO9.5')}</em><small>${vs(corners.f)}</small></a>
      <a href="${link(cards.f)}" class="sp s4"><span>Card heavy</span><b>${cards.A.xy.toFixed(1)} cards</b><em>Over 4.5 · ${cp(cards.A, 'YO4.5')}</em><small>${vs(cards.f)}${cards.f.ref?.avg ? ` · ref ${esc(cards.f.ref.name)}` : ''}</small></a>
      <a href="${link(flip.f)}" class="sp s5"><span>Coin flip</span><b>${flip.A.x.map(p => pct(p)).join(' · ')}</b><em>Draw ${pct(flip.A.x[1])}</em><small>${vs(flip.f)}</small></a>
    </div>

    <div class="sec-h"><h2>Sensible picks</h2><p>The most likely outcome per match over the next 3 match days, priced between 1.28 and 2.20. Take it only if Stake pays <b>at least</b> the price shown.</p></div>
    <div class="picks">${picks.map(({ f, c }) => `
      <div class="pick">
        <a href="${link(f)}" class="pk-top"><span class="pk-m">${badge(f.h, 's')}${badge(f.a, 's')}<span>${vs(f)}</span></span><span class="pk-t">${dayFmt.format(new Date(f.dt)).split(',')[0]} ${timeFmt.format(new Date(f.dt))}</span></a>
        <div class="pk-body">${ring(c.p, 58, c.stat ? 'var(--amber)' : 'var(--lime)')}<div><b>${esc(c.short || c.label)}</b><span class="cat ${c.cat}">${c.cat}</span></div></div>
        <div class="pk-foot"><span>Take at <b>${odd(c.fair * 1.02)}+</b></span><button class="addleg" data-f="${esc(f.id)}" data-c="${esc(c.id)}">+ Slip</button></div>
      </div>`).join('')}</div>

    <div class="sec-h"><h2>Parlays</h2><p>Built from the picks above. Every leg adds risk, and on Stake every leg also adds margin. Keep them short.</p></div>
    <div class="parlays">${parlays.map((P, i) => `
      <div class="parlay ${i === 0 ? 'hl' : ''}">
        <div class="pl-h"><div><b>${P.name}</b><p>${esc(P.desc)}</p></div>${ring(P.p, 64, P.p > 0.4 ? 'var(--lime)' : P.p > 0.2 ? 'var(--amber)' : 'var(--red)')}</div>
        <ol>${P.legs.map(l => `<li><span>${esc(l.c.short || l.c.label)}</span><small>${P.sg ? '' : vs(l.f) + ' · '}${pct(l.c.p)}</small></li>`).join('')}</ol>
        <div class="pl-f"><span>Wins <b>${pct(P.p)}</b> of the time · needs odds of <b>${odd(1 / P.p)}+</b></span><button class="addparlay" data-i="${i}">Add to slip</button></div>
      </div>`).join('')}</div>

    <div class="sec-h"><h2>All matches</h2><p>Tap any match for the full picture: every market, corners, cards, form and the teams side by side.</p></div>
    ${Object.entries(groups).map(([d, arr]) => `<h3 class="day">${esc(d)}</h3><div class="cards">${arr.map(({ f, A }) => matchCard(f, A)).join('')}</div>`).join('') || '<p class="hint">Nothing in the next 7 days.</p>'}
    ${hidden ? `<button class="ghost more" id="showAll">Show ${hidden} later matches (to ${dayFmt.format(new Date(list[list.length - 1].dt))})</button>` : ''}
  </section>`;
}
function matchCard(f, A) {
  const best = sensible(A)[0];
  return `<a class="mc" href="${link(f)}">
    <div class="mc-top"><span class="comp" style="--c:${COMP_COL[f.comp]}">${esc(compOf(f.comp).short)}</span><span>${timeFmt.format(new Date(f.dt))}</span></div>
    <div class="mc-teams"><div>${badge(f.h)}<b>${esc(shortName(f.h))}</b><em>${pct(A.x[0])}</em></div><div>${badge(f.a)}<b>${esc(shortName(f.a))}</b><em>${pct(A.x[2])}</em></div></div>
    <div class="bar3"><i style="flex:${A.x[0]}"></i><i style="flex:${A.x[1]}"></i><i style="flex:${A.x[2]}"></i></div>
    <div class="mc-stats"><span><i>Goals</i>${A.xg.toFixed(1)}</span><span><i>O2.5</i>${pct(A.o25)}</span><span><i>BTTS</i>${pct(A.btts)}</span><span><i>Corners</i>${A.xc.toFixed(1)}</span><span><i>Cards</i>${A.xy.toFixed(1)}</span></div>
    ${best ? `<div class="mc-pick"><span>Best pick</span><b>${esc(best.short || best.label)}</b><em>${pct(best.p)}</em></div>` : ''}
  </a>`;
}

// ---------- Match ----------
function readNotes(f, A) {
  const T = S.D.teams, h = T[f.h] || {}, a = T[f.a] || {}, H = shortName(f.h), Aw = shortName(f.a), out = [];
  const fav = A.x[0] > A.x[2] ? [H, A.x[0]] : [Aw, A.x[2]];
  out.push(fav[1] > 0.6 ? `${fav[0]} are clear favourites (${pct(fav[1])}). The draw is ${pct(A.x[1])}.` : fav[1] > 0.45 ? `${fav[0]} edge it at ${pct(fav[1])}, but this is far from a lock.` : `A genuinely open game: ${pct(A.x[0])} / ${pct(A.x[1])} / ${pct(A.x[2])}.`);
  out.push(`Expected score ${f.g.lh.toFixed(1)}–${f.g.la.toFixed(1)}. The most likely exact score is ${A.scores[0].h}-${A.scores[0].a} (${pct(A.scores[0].p, 1)}). Over 2.5 goals ${pct(A.o25)}, both teams score ${pct(A.btts)}.`);
  if (h.p && a.p) {
    const trend = [h.o25 >= 0.6 && `${H} games went over 2.5 in ${Math.round(h.o25 * h.p)} of ${h.p}`, a.o25 >= 0.6 && `${Aw} in ${Math.round(a.o25 * a.p)} of ${a.p}`].filter(Boolean);
    if (trend.length) out.push(`Goals trend: ${trend.join(', ')}.`);
    const cs = [h.cs >= 0.35 && `${H} kept ${Math.round(h.cs * h.p)} clean sheets in ${h.p}`, a.cs >= 0.35 && `${Aw} kept ${Math.round(a.cs * a.p)} clean sheets in ${a.p}`].filter(Boolean);
    if (cs.length) out.push(`Defence: ${cs.join(', ')}.`);
    out.push(`Corners: ${H} win ${h.cor} a game and concede ${h.cora}. ${Aw} win ${a.cor} and concede ${a.cora}. Expected total ${A.xc.toFixed(1)}.`);
    out.push(`Cards: ${H} get ${h.yc} yellows a game, ${Aw} ${a.yc}. Expected total ${A.xy.toFixed(1)}${f.ref?.avg ? `. Referee ${f.ref.name} averages ${f.ref.avg} a game (${f.ref.n} matches)` : ''}.`);
  } else if (f.comp === 'UCL') out.push('Corner and card numbers here come from each club\'s domestic league, or from averages where we have no data. Treat them as rough.');
  if (f.src === 'market') out.push('These prices are calibrated to the current bookmaker market, the most accurate source available.');
  if (f.src === 'sharp') out.push('These prices are calibrated to the sharp line you entered.');
  return out;
}
function viewMatch(id) {
  const fx = fxById(id); if (!fx) return '<div class="empty">Match not found. It may have been played already.</div>';
  const A = an(fx), f = A.fx, T = S.D.teams, h = T[f.h] || {}, a = T[f.a] || {}, comp = compOf(f.comp);
  const cats = ['Top', 'Result', 'Goals', 'Team', 'Corners', 'Cards'];
  const list = S.cat === 'Top' ? sensible(A, { min: 1.2, max: 3.5 }).slice(0, 14) : A.cand.filter(c => c.cat === S.cat && c.p > 0.03).sort((u, v) => v.p - u.p);
  const inSlip = cid => S.slip.some(l => l.f === f.id && l.c === cid);
  const cmp = (label, x, y, fmt, invert = false) => {
    if (x == null || y == null) return '';
    const mx = Math.max(x, y) || 1, better = invert ? (x < y ? 'l' : x > y ? 'r' : '') : (x > y ? 'l' : x < y ? 'r' : '');
    return `<div class="cmp"><span class="v ${better === 'l' ? 'win' : ''}">${fmt(x)}</span><div class="bl"><i style="width:${(x / mx * 100).toFixed(0)}%"></i></div><span class="lab">${label}</span><div class="br"><i style="width:${(y / mx * 100).toFixed(0)}%"></i></div><span class="v ${better === 'r' ? 'win' : ''}">${fmt(y)}</span></div>`;
  };
  const f2 = v => v.toFixed(2), f1 = v => v.toFixed(1);
  const lastList = s => s.last?.length ? s.last.map(m => `<div class="lr"><span class="res ${m.gf > m.ga ? 'W' : m.gf === m.ga ? 'D' : 'L'}">${m.gf}-${m.ga}</span><span>${m.ha === 'H' ? 'vs' : '@'} ${esc(shortName(m.o))}</span><small>${m.c ?? '–'} corners · ${m.y ?? '–'} cards</small></div>`).join('') : '<p class="hint">No domestic data for this club.</p>';
  const sh = LS.get('cl-sharp:' + f.id, null);
  const cv = id => pct(A.cand.find(c => c.id === id).p);
  return `
  <section class="match">
    <a class="back" href="#/">← All matches</a>
    <div class="mhero">
      <div class="mh-side">${badge(f.h, 'l')}<h2>${esc(nm(f.h))}</h2><span>${h.p ? `${h.w}W ${h.d}D ${h.l}L · ${h.pts} pts` : ''}</span><div class="form">${(h.form || []).map(r => `<i class="f${r}">${r}</i>`).join('')}</div></div>
      <div class="mh-mid">
        <span class="comp" style="--c:${COMP_COL[f.comp]}">${esc(comp.name)}${f.r ? ' · Round ' + f.r : ''}</span>
        <b class="kick">${f.dt ? `${longDay.format(new Date(f.dt))} · ${timeFmt.format(new Date(f.dt))}` : 'Date TBC'}</b>
        ${donut(A.x)}
        <div class="legend3"><span><i class="lh"></i>${esc(shortName(f.h))} ${pct(A.x[0])}</span><span><i class="ld"></i>Draw ${pct(A.x[1])}</span><span><i class="la"></i>${esc(shortName(f.a))} ${pct(A.x[2])}</span></div>
      </div>
      <div class="mh-side r">${badge(f.a, 'l')}<h2>${esc(nm(f.a))}</h2><span>${a.p ? `${a.w}W ${a.d}D ${a.l}L · ${a.pts} pts` : ''}</span><div class="form">${(a.form || []).map(r => `<i class="f${r}">${r}</i>`).join('')}</div></div>
    </div>
    <div class="tiles">
      <div class="tile"><span>Expected goals</span><b>${f.g.lh.toFixed(2)}<em>–</em>${f.g.la.toFixed(2)}</b><small>most likely ${A.scores[0].h}-${A.scores[0].a}</small></div>
      <div class="tile"><span>Over 2.5 goals</span><b>${pct(A.o25)}</b><small>fair ${odd(1 / A.o25)}</small></div>
      <div class="tile"><span>Both teams score</span><b>${pct(A.btts)}</b><small>fair ${odd(1 / A.btts)}</small></div>
      <div class="tile amber"><span>Expected corners</span><b>${f.c.h.toFixed(1)}<em>–</em>${f.c.a.toFixed(1)}</b><small>total ${A.xc.toFixed(1)}</small></div>
      <div class="tile amber"><span>Expected cards</span><b>${f.y.h.toFixed(1)}<em>–</em>${f.y.a.toFixed(1)}</b><small>${f.ref?.avg ? `ref ${esc(f.ref.name)} ${f.ref.avg}/g` : 'total ' + A.xy.toFixed(1)}</small></div>
    </div>

    <div class="grid-m">
      <div class="card board">
        <div class="ch"><h3>Most probable</h3><span class="tag ${f.src}">${f.src === 'model' ? 'model' : f.src === 'sharp' ? 'your sharp line' : 'market-calibrated'}</span></div>
        <div class="cats">${cats.map(c => `<button class="cat-b ${S.cat === c ? 'on' : ''}" data-cat="${c}">${c === 'Top' ? 'Best picks' : c}</button>`).join('')}</div>
        <div class="rows">${list.map(c => `
          <div class="prow ${c.stat ? 'weak' : ''}">
            <div class="pl"><b>${esc(c.label)}</b><div class="pbar"><i style="width:${(c.p * 100).toFixed(1)}%"></i></div></div>
            <span class="pp">${pct(c.p)}</span><span class="pf">${odd(c.fair)}</span>
            <button class="addleg ${inSlip(c.id) ? 'on' : ''}" data-f="${esc(f.id)}" data-c="${esc(c.id)}">${inSlip(c.id) ? '✓' : '+'}</button>
          </div>`).join('')}</div>
        <p class="hint">The bar is the chance it happens; the right-hand number is the fair odds. Stake has to pay more than that for the bet to be worth taking. Corners and cards (amber) are harder to predict, so be careful with them.</p>
      </div>
      <div class="side">
        <div class="card"><div class="ch"><h3>Analyst read</h3></div><ul class="notes">${readNotes(f, A).map(n => `<li>${esc(n)}</li>`).join('')}</ul></div>
        <div class="card"><div class="ch"><h3>Likely scores</h3></div>${heat(A.P, f.h, f.a)}</div>
      </div>
    </div>

    <div class="grid2">
      <div class="card"><div class="ch"><h3>Total corners</h3><span class="hint">expected ${A.xc.toFixed(1)}</span></div>${hist(A.cT, 3, 17, A.xc, 'c')}
        <div class="lines"><span>O8.5 <b>${cv('CO8.5')}</b></span><span>O9.5 <b>${cv('CO9.5')}</b></span><span>O10.5 <b>${cv('CO10.5')}</b></span><span>${esc(shortName(f.h))} more <b>${cv('CMH')}</b></span></div></div>
      <div class="card"><div class="ch"><h3>Total cards</h3><span class="hint">expected ${A.xy.toFixed(1)}</span></div>${hist(A.yT, 0, 10, A.xy, 'y')}
        <div class="lines"><span>O3.5 <b>${cv('YO3.5')}</b></span><span>O4.5 <b>${cv('YO4.5')}</b></span><span>O5.5 <b>${cv('YO5.5')}</b></span><span>${esc(shortName(f.h))} more <b>${cv('YMH')}</b></span></div></div>
    </div>

    <div class="card">
      <div class="ch"><h3>Side by side <small>this season, per game${f.comp === 'UCL' ? ', domestic league' : ''}</small></h3></div>
      <div class="cmph"><span>${badge(f.h, 's')} ${esc(shortName(f.h))}</span><span>${esc(shortName(f.a))} ${badge(f.a, 's')}</span></div>
      ${h.p && a.p ? [
        cmp('Goals scored', h.gpg, a.gpg, f2), cmp('Goals conceded', h.gapg, a.gapg, f2, true), cmp('xG for', h.xg, a.xg, f2), cmp('xG against', h.xga, a.xga, f2, true),
        cmp('Shots on target', h.sot, a.sot, f1), cmp('Corners won', h.cor, a.cor, f1), cmp('Corners conceded', h.cora, a.cora, f1, true), cmp('Yellow cards', h.yc, a.yc, f1, true),
        cmp('Over 2.5 games', h.o25, a.o25, pct), cmp('BTTS games', h.btts, a.btts, pct), cmp('Clean sheets', h.cs, a.cs, pct),
      ].join('') : '<p class="hint">One of these clubs plays outside the leagues we track, so there are no domestic stats to compare.</p>'}
    </div>

    <div class="grid2">
      <div class="card"><div class="ch"><h3>${esc(shortName(f.h))} last 6</h3></div><div class="last">${lastList(h)}</div></div>
      <div class="card"><div class="ch"><h3>${esc(shortName(f.a))} last 6</h3></div><div class="last">${lastList(a)}</div></div>
    </div>

    <details class="card sharp" ${sh ? 'open' : ''}>
      <summary><b>Have the Pinnacle or Betfair price?</b> Paste it and every number on this page re-calibrates to the sharp market, the most accurate source there is.</summary>
      <div class="sharpin">
        <label>1<input inputmode="decimal" id="s0" value="${sh?.x?.[0] || ''}" placeholder="2.10"></label>
        <label>X<input inputmode="decimal" id="s1" value="${sh?.x?.[1] || ''}" placeholder="3.40"></label>
        <label>2<input inputmode="decimal" id="s2" value="${sh?.x?.[2] || ''}" placeholder="3.60"></label>
        <label>Over 2.5<input inputmode="decimal" id="s3" value="${sh?.ou?.[0] || ''}" placeholder="1.95"></label>
        <label>Under 2.5<input inputmode="decimal" id="s4" value="${sh?.ou?.[1] || ''}" placeholder="1.90"></label>
        <button id="sharpGo" class="primary">Re-calibrate</button>${sh ? '<button id="sharpClr" class="ghost">Clear</button>' : ''}
      </div>
      ${sh ? `<p class="hint">Margin ${pct(margin(sh.x), 2)} removed.</p>` : ''}
    </details>
  </section>`;
}
function wireMatch(id) {
  const go = $('#sharpGo'); if (!go) return;
  go.onclick = () => {
    const v = [0, 1, 2, 3, 4].map(i => parseFloat($('#s' + i).value));
    if (!v.slice(0, 3).every(x => x > 1)) return toast('Enter all three 1X2 odds');
    LS.set('cl-sharp:' + id, { x: v.slice(0, 3), ou: v[3] > 1 && v[4] > 1 ? v.slice(3) : null });
    delete S.AN[id]; render(); toast('Re-calibrated to the sharp line');
  };
  const c = $('#sharpClr'); if (c) c.onclick = () => { localStorage.removeItem('cl-sharp:' + id); delete S.AN[id]; render(); };
}

// ---------- Slip ----------
function legInfo(l) { const fx = fxById(l.f); if (!fx) return null; const A = an(fx); const c = A.cand.find(x => x.id === l.c); return c && { fx, A, c }; }
function slipProb() {
  const by = {}; for (const l of S.slip) { const i = legInfo(l); if (i) (by[l.f] ||= []).push(i); }
  let p = 1; for (const arr of Object.values(by)) p *= sameGame(arr[0].A, arr.map(i => i.c));
  return { p, games: Object.keys(by).length };
}
function addLeg(fid, cid) {
  if (S.slip.some(l => l.f === fid && l.c === cid)) { S.slip = S.slip.filter(l => !(l.f === fid && l.c === cid)); save(); return 'removed'; }
  const i = legInfo({ f: fid, c: cid }); if (!i) return;
  const same = S.slip.map(legInfo).filter(x => x && x.fx.id === fid);
  if (i.c.stat && same.some(x => x.c.stat === i.c.stat)) { toast(`One ${i.c.stat === 'c' ? 'corner' : 'card'} leg per match. Two would be too linked to price.`); return; }
  if (same.length && sameGame(i.A, [...same.map(x => x.c), i.c]) < 1e-4) { toast('Those legs cannot all win together'); return; }
  S.slip.push({ f: fid, c: cid }); save(); return 'added';
}
function viewSlip() {
  const legs = S.slip.map(l => ({ l, i: legInfo(l) })).filter(x => x.i);
  const { p, games } = slipProb();
  const o = parseFloat(LS.get('cl-slip-odds', '')) || null;
  const ev = o ? p * o - 1 : null, st = o && ev > 0 ? kellyStake(p, o) : 0;
  const bk = bankroll(), settled = S.bets.filter(b => b.res !== 'open' && b.res !== 'void'), staked = settled.reduce((s, b) => s + b.stake, 0);
  const xp = settled.reduce((s, b) => s + b.stake * (b.p * b.odds - 1), 0);
  return `
  <section class="slipv">
    <div class="grid-m">
      <div class="card">
        <div class="ch"><h3>Bet slip <small>${legs.length} leg${legs.length === 1 ? '' : 's'} · ${games} match${games === 1 ? '' : 'es'}</small></h3>${legs.length ? '<button class="ghost sm" id="clearSlip">Clear</button>' : ''}</div>
        ${legs.length ? legs.map(({ l, i }) => `<div class="sl"><div class="sl-b">${badge(i.fx.h, 's')}${badge(i.fx.a, 's')}</div><div class="sl-m"><b>${esc(i.c.label)}</b><span>${esc(nm(i.fx.h))} v ${esc(nm(i.fx.a))} · ${i.fx.dt ? dayFmt.format(new Date(i.fx.dt)) : ''}</span></div><span class="pp">${pct(i.c.p)}</span><button class="rm" data-f="${esc(l.f)}" data-c="${esc(l.c)}">✕</button></div>`).join('') : '<p class="hint pad">The slip is empty. Add picks with the + buttons on the brief or on any match page.</p>'}
        ${legs.length ? `
        <div class="slipsum">
          ${ring(p, 96, p > 0.4 ? 'var(--lime)' : p > 0.2 ? 'var(--amber)' : 'var(--red)')}
          <div class="ss">
            <div class="ss2"><div><span>Chance it all wins</span><b>${pct(p, 1)}</b></div><div><span>Fair odds</span><b>${odd(1 / p)}</b></div></div>
            <label>Stake's odds for this slip<input id="slipOdds" inputmode="decimal" value="${o || ''}" placeholder="type the price Stake shows"></label>
            ${ev != null ? `<div class="vs-box ${ev > 0.02 ? 'go' : ev > 0 ? 'meh' : 'no'}"><b>${ev > 0.02 ? 'Worth it' : ev > 0 ? 'Marginal' : 'Skip it'}</b><span>${ev > 0 ? `Edge ${sgn(ev)}. Suggested stake ${money(st)}.` : `Stake pays ${odd(o)}, but this needs ${odd(1 / p)}. On average you'd lose ${pct(-ev, 1)} of every bet.`}</span></div>` : ''}
            <button class="primary" id="logBet" ${o ? '' : 'disabled'}>Log this bet</button>
          </div>
        </div>
        <p class="hint">Legs from the same match are priced together from the score grid, so "win + over 2.5" is linked correctly. Legs from different matches are multiplied.</p>` : ''}
      </div>
      <div class="side">
        <div class="kpis">
          <div><span>Bankroll</span><b>${money(bk.now)}</b><small>start ${money(S.set.bank)}</small></div>
          <div><span>Profit</span><b class="${bk.pl >= 0 ? 'up' : 'dn'}">${bk.pl >= 0 ? '+' : ''}${money(bk.pl)}</b><small>${staked ? 'ROI ' + sgn(bk.pl / staked) : 'nothing settled'}</small></div>
          <div><span>Expected</span><b>${xp >= 0 ? '+' : ''}${money(xp)}</b><small>what your edges should earn</small></div>
          <div><span>Open</span><b>${S.bets.filter(b => b.res === 'open').length}</b><small>${money(bk.open)} at risk</small></div>
        </div>
        <div class="card rules"><h3>House rules</h3><ul>
          <li>Stake 1–3% of your bankroll per bet. Never chase a loss.</li>
          <li>Bet only when Stake pays more than the fair odds.</li>
          <li>Keep parlays to 2–3 legs. Every extra leg stacks Stake's margin.</li>
          <li>Judge yourself after 100+ bets, not 10.</li>
        </ul></div>
      </div>
    </div>
    <div class="card">
      <div class="ch"><h3>Bet history</h3>${S.bets.length ? '<button class="ghost sm" id="csv">Export CSV</button>' : ''}</div>
      ${S.bets.length ? S.bets.map(b => `<div class="bet" data-id="${b.id}">
        <div class="bm"><b>${esc(b.legs.map(l => l.label).join(' + '))}</b><span>${esc(b.games)} · ${new Date(b.at).toLocaleDateString()}</span></div>
        <div class="bn">@ ${odd(b.odds)}<span>needed ${odd(1 / b.p)}</span></div>
        <div class="bn">${money(b.stake)}<span>${b.res === 'open' ? 'to win ' + money(b.stake * (b.odds - 1)) : (profit(b) >= 0 ? '+' : '') + money(profit(b))}</span></div>
        <div class="bs">${b.res === 'open' ? ['won', 'lost', 'void'].map(r => `<button class="sb" data-res="${r}">${r}</button>`).join('') : `<span class="resb ${b.res}">${b.res}</span><button class="sb" data-res="open" title="Re-open">↺</button>`}<button class="sb del" data-del title="Delete">✕</button></div>
      </div>`).join('') : '<p class="hint pad">No bets logged yet.</p>'}
    </div>
  </section>`;
}

// ---------- Tables ----------
function viewTables(c) {
  const comp = compOf(c) || compOf(S.comp) || S.D.comps[0];
  const cup = comp.kind === 'cup', T = comp.table.length;
  const heatc = (p, bad) => p < 0.0005 ? '<span class="ht z">–</span>' : `<span class="ht ${bad ? 'bad' : ''}" style="--a:${Math.min(1, p * 1.1).toFixed(2)}">${p > 0.995 ? '>99%' : pct(p, p < 0.1 ? 1 : 0)}</span>`;
  const rows = comp.table.map((t, i) => {
    const zone = cup ? (i < 8 ? 'z-top' : i < 24 ? 'z-mid' : 'z-rel') : (i < comp.top ? 'z-top' : i >= T - comp.rel ? 'z-rel' : '');
    return `<tr class="${zone}"><td class="mono">${i + 1}</td><td><div class="tm">${badge(t.t, 's')}<span>${esc(nm(t.t))}</span><span class="form hide-s">${t.form.map(f => `<i class="f${f}">${f}</i>`).join('')}</span></div></td>
      <td class="mono">${t.p}</td><td class="mono hide-s">${t.w}-${t.d}-${t.l}</td><td class="mono">${t.gf - t.ga > 0 ? '+' : ''}${t.gf - t.ga}</td>
      ${cup ? '' : `<td class="mono hide-s">${t.xg != null ? t.xg.toFixed(2) + ' / ' + t.xga.toFixed(2) : ''}</td>`}
      <td class="mono b">${t.pts}</td><td class="mono b">${t.xpts.toFixed(0)}</td>
      <td class="mono">${heatc(t.title)}</td><td class="mono">${heatc(t.top)}</td><td class="mono">${heatc(t.rel, true)}</td></tr>`;
  }).join('');
  return `${chips(comp.id, 'data-tab', false)}
  <div class="card">
    <div class="ch"><h3>${esc(comp.name)} <small>${comp.played} played · ${comp.remaining} left · 10,000 simulated ${cup ? 'league phases' : 'seasons'}</small></h3></div>
    <div class="scroll"><table class="tbl"><thead><tr><th>#</th><th>Team</th><th>P</th><th class="hide-s">W-D-L</th><th>GD</th>${cup ? '' : '<th class="hide-s">xG / xGA</th>'}<th>Pts</th><th>Proj</th>
      <th>${cup ? 'Top 8' : 'Title'}</th><th>${cup ? 'Top 24' : 'Top ' + comp.top}</th><th>${cup ? 'Out' : 'Down'}</th></tr></thead><tbody>${rows}</tbody></table></div>
  </div>
  <p class="note">${cup ? 'Top 8 go straight to the round of 16, 9th to 24th go to the play-offs, and 25th to 36th are out. ' : ''}Proj is projected final points. The chances come from simulating every remaining match 10,000 times with the same model that prices each match.</p>`;
}

// ---------- Record ----------
function bars(rows) { const vals = rows.map(r => r[1]); const mx = Math.max(...vals), mn = Math.min(...vals) * 0.99; return rows.map(([l, v, cls]) => `<div class="rb"><span>${l}</span><div><i class="${cls || ''}" style="width:${((v - mn) / (mx - mn || 1) * 80 + 20).toFixed(0)}%"></i></div><b>${v.toFixed(3)}</b></div>`).join(''); }
function calChart(c) {
  const W = 300, H = 210, p = 26, X = v => p + v * (W - p - 8), Y = v => H - p - v * (H - p - 8);
  return `<svg class="cal" viewBox="0 0 ${W} ${H}"><line x1="${X(0)}" y1="${Y(0)}" x2="${X(1)}" y2="${Y(1)}" class="diag"/>${[0, .5, 1].map(v => `<text x="${X(v) - 6}" y="${H - 8}">${v * 100}%</text>`).join('')}<path d="${c.map((b, i) => `${i ? 'L' : 'M'}${X(b.p)},${Y(b.y)}`).join('')}"/>${c.map(b => `<circle cx="${X(b.p)}" cy="${Y(b.y)}" r="${Math.max(3, Math.min(8, Math.sqrt(b.n) / 7))}"><title>said ${pct(b.p)} · happened ${pct(b.y)} · n=${b.n}</title></circle>`).join('')}</svg>`;
}
function viewRecord() {
  const R = S.D.record, G = R.goals, C = R.corners, Y = R.cards;
  return `<section class="record">
    <h1 class="pg">How much to trust it</h1>
    <p class="lede">Every number comes from a walk-forward test. Before each matchweek the models were refitted on the past only, then predicted games they hadn't seen: <b>${G.n.toLocaleString()} matches</b> across the four leagues in 2025/26 and 2026/27 so far. The score is log-loss, where lower is better.</p>
    <div class="grid3">
      <div class="card"><h3>Match result</h3>${bars([['Bookmakers (sharp close)', G.market, 'mk'], ['Our model', G.model, 'md'], ['Old model (goals + xG only)', R.old?.model ?? G.model, 'bs']])}<p class="hint">Picks the winner ${pct(G.accM, 1)} of the time (bookmakers ${pct(G.accK, 1)}). The model now learns team strength mostly from <b>past closing odds</b>, plus xG and goals. That more than halved the gap to the market. For games where odds are already out, prices are calibrated straight to the market.</p></div>
      <div class="card"><h3>Over/Under 2.5 · BTTS</h3>${bars([['O/U: bookmakers', G.ouK, 'mk'], ['O/U: our model', G.ouM, 'md'], ['O/U: coin flip', G.ouBase, 'bs'], ['BTTS: our model', G.bttsM, 'md'], ['BTTS: coin flip', G.bttsBase, 'bs']])}<p class="hint">On totals the model clearly beats a coin flip. On BTTS it's only a little better.</p></div>
      <div class="card"><h3>Corners & cards</h3>${bars([['Corners O9.5: model', C.model['9.5'], 'md'], ['Corners O9.5: league avg', C.base['9.5'], 'bs'], ['Cards O4.5: model', Y.model['4.5'], 'md'], ['Cards O4.5: league avg', Y.base['4.5'], 'bs']])}<p class="hint">Corners are close to random, and the model only just beats the league average. Cards are a little better, helped by referee data in the Premier League. That's why these picks show in amber.</p></div>
    </div>
    <div class="grid2">
      <div class="card"><div class="ch"><h3>Calibration: match results</h3><span class="hint">when it says 60%, does it happen about 60% of the time?</span></div>${calChart(G.cal)}</div>
      <div class="card verdict"><h3>How to make this pay</h3>
        <p><b>No model beats the sharp bookmakers at predicting football</b>, this one included. Betting profit comes from <b>price</b>: finding a book that pays more than the fair odds.</p>
        <p>Stake is a soft book. Its prices often lag when news breaks or lines move, and its bet builders and props carry big margins that are sometimes wrong. Use the fair odds here as your floor, take only bets above it, keep stakes small and steady, and log every bet.</p>
        <p class="hint">A pick that wins 70% of the time still loses money at odds of 1.35. Probability alone doesn't make money; probability plus price does.</p>
      </div>
    </div>
  </section>`;
}

// ---------- dialogs ----------
function openBank() {
  const d = $('#dlg'), s = S.set;
  d.innerHTML = `<form method="dialog" class="dform"><h3>Bankroll & staking</h3>
    <div class="row2"><label>Bankroll<input id="bBank" inputmode="decimal" value="${s.bank}"></label>
    <label>Currency<select id="bCurr">${['$', '₹', '€', '£', 'USDT ', '₿ '].map(c => `<option ${c === s.curr ? 'selected' : ''}>${c}</option>`).join('')}</select></label></div>
    <label>Kelly fraction<select id="bK">${[[0.125, '1/8 Kelly (cautious)'], [0.25, '1/4 Kelly (recommended)'], [0.5, '1/2 Kelly (aggressive)']].map(([v, l]) => `<option value="${v}" ${v === s.kfrac ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label>Max stake per bet (% of bankroll)<input id="bCap" inputmode="decimal" value="${s.cap * 100}"></label>
    <div class="dact"><button value="cancel" class="ghost">Cancel</button><button value="ok" class="primary">Save</button></div></form>`;
  d.showModal();
  d.onclose = () => {
    if (d.returnValue !== 'ok') return;
    const n = (id, def) => { const v = parseFloat($(id).value); return isFinite(v) ? v : def; };
    S.set = { ...S.set, bank: Math.max(0, n('#bBank', s.bank)), curr: $('#bCurr').value, kfrac: n('#bK', 0.25), cap: Math.min(0.2, Math.max(0.001, n('#bCap', 3) / 100)) };
    save(); render();
  };
}
function logBet() {
  const o = parseFloat($('#slipOdds').value); const { p } = slipProb();
  const legs = S.slip.map(legInfo).filter(Boolean);
  const d = $('#dlg'), st = kellyStake(p, o);
  d.innerHTML = `<form method="dialog" class="dform"><h3>Log bet</h3><p class="hint">${esc(legs.map(i => i.c.label).join(' + '))}</p>
    <div class="row2"><label>Odds taken<input id="dO" inputmode="decimal" value="${o}"></label><label>Stake (${esc(S.set.curr)})<input id="dS" inputmode="decimal" value="${st ? st.toFixed(2) : ''}"></label></div>
    <div class="dact"><button value="cancel" class="ghost">Cancel</button><button value="ok" class="primary" id="dOk">Save</button></div></form>`;
  d.showModal();
  d.onclose = () => {
    if (d.returnValue !== 'ok') return;
    const odds = parseFloat($('#dO').value), stake = parseFloat($('#dS').value);
    if (!(odds > 1 && stake > 0)) return toast('Odds and stake needed');
    S.bets.unshift({ id: Date.now().toString(36), at: Date.now(), legs: legs.map(i => ({ f: i.fx.id, c: i.c.id, label: i.c.label })), games: [...new Set(legs.map(i => `${shortName(i.fx.h)} v ${shortName(i.fx.a)}`))].join(', '), odds, stake, p, res: 'open' });
    S.slip = []; LS.set('cl-slip-odds', ''); save(); render(); toast('Bet logged');
  };
}

// ---------- events ----------
document.addEventListener('click', e => {
  const t = e.target;
  const c = t.closest('[data-comp]'); if (c) { S.comp = c.dataset.comp; LS.set('cl-comp', S.comp); render(); return; }
  const tb = t.closest('[data-tab]'); if (tb) { location.hash = '#/tables?c=' + tb.dataset.tab; return; }
  const cat = t.closest('[data-cat]'); if (cat) { S.cat = cat.dataset.cat; render(); return; }
  const al = t.closest('.addleg'); if (al) { e.preventDefault(); const r = addLeg(al.dataset.f, al.dataset.c); if (r) { toast(r === 'added' ? 'Added to slip' : 'Removed from slip'); render(); } return; }
  const ap = t.closest('.addparlay'); if (ap) {
    const P = buildParlays(fixtures().filter(f => f.dt).sort((a, b) => a.dt.localeCompare(b.dt)))[+ap.dataset.i];
    S.slip = P.legs.map(l => ({ f: l.f.id, c: l.c.id })); save(); location.hash = '#/slip'; return;
  }
  const rm = t.closest('.rm'); if (rm) { S.slip = S.slip.filter(l => !(l.f === rm.dataset.f && l.c === rm.dataset.c)); save(); render(); return; }
  if (t.id === 'showAll') { S.showAll = true; render(); return; }
  if (t.id === 'clearSlip') { S.slip = []; save(); render(); return; }
  if (t.id === 'logBet') { logBet(); return; }
  const sb = t.closest('.bet .sb'); if (sb) {
    const id = sb.closest('.bet').dataset.id;
    if (sb.hasAttribute('data-del')) { if (confirm('Delete this bet?')) S.bets = S.bets.filter(b => b.id !== id); }
    else S.bets.find(b => b.id === id).res = sb.dataset.res;
    save(); render(); return;
  }
  if (t.id === 'csv') {
    const head = 'placed,legs,games,odds,stake,fair_prob,needed_odds,result,profit';
    const lines = S.bets.map(b => [new Date(b.at).toISOString(), b.legs.map(l => l.label).join(' + '), b.games, b.odds, b.stake, b.p.toFixed(4), (1 / b.p).toFixed(2), b.res, profit(b).toFixed(2)].map(v => `"${String(v).replace(/"/g, '""')}"`).join(','));
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([head + '\n' + lines.join('\n')], { type: 'text/csv' })); a.download = 'closing-line-bets.csv'; a.click();
  }
});
document.addEventListener('change', e => { if (e.target.id === 'slipOdds') { LS.set('cl-slip-odds', e.target.value); setTimeout(render); } });
$('#bankBtn').onclick = openBank;
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });

(async () => {
  const r = await fetch('data/app.json', { cache: 'no-cache' });
  S.D = await r.json();
  if (S.comp !== 'all' && !compOf(S.comp)) S.comp = 'all';
  S.slip = S.slip.filter(l => fxById(l.f));
  $('#built').textContent = new Date(S.D.built).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  render();
})();
