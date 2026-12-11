/* Banked or Paper? — renders snapshot JSON with exact decimal math.
   No external dependencies. No keys. Snapshot files under data/.
   Every number shown comes from the snapshot files, except the small
   live SOL ticker, which is clearly labeled and optional. */

'use strict';

/* ---------- text helpers ---------- */

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function shortAddr(a) {
  if (!a) return 'not reported';
  return a.length > 12 ? a.slice(0, 4) + '…' + a.slice(-4) : a;
}

/* ---------- exact decimal math ----------
   PnL arrives as decimal strings (sometimes 60+ fractional digits).
   Parse and add them exactly with BigInt; round to whole dollars only
   for display. Never float-guess a PnL figure. */

function parseDec(s) {
  if (s === null || s === undefined) return null;
  s = String(s).trim();
  if (s === '') return null;
  let neg = false;
  if (s[0] === '-') { neg = true; s = s.slice(1); }
  else if (s[0] === '+') { s = s.slice(1); }
  const parts = s.split('.');
  if (parts.length > 2) return null;
  const intRaw = parts[0] || '0';
  const fracRaw = parts[1] || '';
  if (!/^\d+$/.test(intRaw) || (fracRaw !== '' && !/^\d+$/.test(fracRaw))) return null;
  const intPart = intRaw.replace(/^0+(?=\d)/, '');
  return { neg: neg, int: BigInt(intPart === '' ? '0' : intPart), frac: fracRaw };
}

function roundWhole(d) {
  // Half up on magnitude.
  let whole = d.int;
  if (d.frac.charAt(0) >= '5') whole = whole + 1n;
  return { neg: d.neg && whole !== 0n, whole: whole };
}

function groupInt(str) {
  return str.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function fmtUSD(decStr) {
  const d = parseDec(decStr);
  if (!d) return null;
  const r = roundWhole(d);
  return (r.neg ? '-$' : '$') + groupInt(r.whole.toString());
}

function fmtUSDOrNA(decStr) {
  const f = fmtUSD(decStr);
  return f === null ? '<span class="not-reported">not reported</span>' : esc(f);
}

function sumDec(list) {
  // Exact sum of decimal strings; returns a normalized decimal string.
  const parsed = [];
  let maxFrac = 0;
  for (const s of list) {
    const d = parseDec(s);
    if (d) { parsed.push(d); if (d.frac.length > maxFrac) maxFrac = d.frac.length; }
  }
  if (parsed.length === 0) return null;
  const scale = 10n ** BigInt(maxFrac);
  let total = 0n;
  for (const p of parsed) {
    const fracPadded = (p.frac + '0'.repeat(maxFrac)).slice(0, maxFrac);
    const scaled = p.int * scale + BigInt(fracPadded === '' ? '0' : fracPadded);
    total += p.neg ? -scaled : scaled;
  }
  const neg = total < 0n;
  if (neg) total = -total;
  const intPart = total / scale;
  const fracPart = (total % scale).toString().padStart(maxFrac, '0').replace(/0+$/, '');
  return (neg ? '-' : '') + intPart.toString() + (fracPart ? '.' + fracPart : '');
}

function toCents(decStr) {
  // Round half up to integer cents, as BigInt. For ratio math only.
  const d = parseDec(decStr);
  if (!d) return null;
  const frac3 = (d.frac + '000').slice(0, 3);
  let cents = d.int * 100n + BigInt(frac3.slice(0, 2) || '0');
  if (frac3.charAt(2) >= '5') cents += 1n;
  return d.neg ? -cents : cents;
}

function ratioPct(numStr, denStr) {
  const n = toCents(numStr);
  const d = toCents(denStr);
  if (n === null || d === null || d === 0n) return null;
  return (Number(n) / Number(d)) * 100;
}

/* ---------- display formatting for pool figures (Number-safe ranges) ---------- */

function fmtPrice(s) {
  const n = Number(s);
  if (s === null || s === undefined || !isFinite(n)) return 'not reported';
  if (n === 0) return '$0';
  if (n >= 1) return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return '$' + n.toPrecision(6).replace(/\.?0+$/, function (m) { return m === '' ? '' : m; });
}

function fmtPct(s) {
  const n = Number(s);
  if (s === null || s === undefined || !isFinite(n)) return 'not reported';
  const sign = n > 0 ? '+' : '';
  return sign + n.toFixed(2) + '%';
}

function fmtCompact(s) {
  const n = Number(s);
  if (s === null || s === undefined || !isFinite(n)) return 'not reported';
  const abs = Math.abs(n);
  if (abs >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (abs >= 1e6) return '$' + (n / 1e6).toFixed(2) + 'M';
  if (abs >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
  return '$' + n.toFixed(0);
}

function fmtMoneyFull(s) {
  // Whole dollars with grouping, from a numeric-string volume/reserve.
  const d = parseDec(s);
  if (!d) return 'not reported';
  const r = roundWhole(d);
  return (r.neg ? '-$' : '$') + groupInt(r.whole.toString());
}

function fmtAmount(s) {
  // Token balance: grouped integer part, up to 2 fractional digits.
  const d = parseDec(s);
  if (!d) return 'not reported';
  const intStr = groupInt(d.int.toString());
  const frac = d.frac.slice(0, 2);
  return (d.neg ? '-' : '') + intStr + (frac ? '.' + frac : '');
}

function fmtDate(iso) {
  if (!iso) return 'not reported';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return 'not reported';
  return d.toISOString().slice(0, 10) + ' ' + d.toISOString().slice(11, 19) + ' UTC';
}

function fmtSpan(seconds) {
  if (seconds === null || seconds === undefined || !isFinite(seconds) || seconds < 0) return 'not reported';
  const s = Math.round(seconds);
  if (s < 60) return s + (s === 1 ? ' second' : ' seconds');
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (r === 0) return m + (m === 1 ? ' minute' : ' minutes');
  return m + (m === 1 ? ' minute ' : ' minutes ') + r + (r === 1 ? ' second' : ' seconds');
}

function fmtAge(iso) {
  if (!iso) return '';
  const then = new Date(iso).getTime();
  if (isNaN(then)) return '';
  const diff = Math.max(0, Date.now() - then);
  const s = Math.floor(diff / 1000);
  if (s < 60) return 'less than a minute ago';
  const m = Math.floor(s / 60);
  if (m < 60) return m + (m === 1 ? ' minute ago' : ' minutes ago');
  const h = Math.floor(m / 60);
  if (h < 24) return h + (h === 1 ? ' hour ago' : ' hours ago');
  const d = Math.floor(h / 24);
  return d + (d === 1 ? ' day ago' : ' days ago');
}

function fmtFetchedAt(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toISOString().slice(0, 10) + ', ' + d.toISOString().slice(11, 16) + ' UTC';
}

/* ---------- data loading ---------- */

async function loadJSON(path) {
  const r = await fetch(path, { cache: 'no-store' });
  if (!r.ok) throw new Error('HTTP ' + r.status + ' for ' + path);
  return r.json();
}

function poolMint(pool) {
  const id = pool && pool.relationships && pool.relationships.base_token &&
    pool.relationships.base_token.data && pool.relationships.base_token.data.id;
  return id ? String(id).replace(/^solana_/, '') : null;
}

function dexOf(pool) {
  const d = pool && pool.relationships && pool.relationships.dex &&
    pool.relationships.dex.data && pool.relationships.dex.data.id;
  return d || 'not reported';
}

function tokenEntry(batch, mint) {
  const infoKey = '/api/v3/onchain/networks/solana/tokens/' + mint + '/info';
  const trKey = '/api/v3/onchain/networks/solana/tokens/' + mint + '/top_traders';
  const info = batch[infoKey];
  const traders = batch[trKey];
  return {
    info: info && info.body && info.body.data ? info.body.data.attributes : null,
    traders: traders && traders.body && traders.body.data &&
      traders.body.data.attributes && Array.isArray(traders.body.data.attributes.traders)
      ? traders.body.data.attributes.traders : null
  };
}

/* The known-status rule (single source of truth for every aggregate):
   unrealized is KNOWN when the endpoint reported a value, or when the
   trader's token balance parses to exactly 0 (fully exited: unrealized
   is $0, not unknown). Rows with a null balance and no reported
   unrealized figure are genuinely unknown and are excluded from every
   banked-share denominator. */
function knownUnrealized(t) {
  const u = parseDec(t.unrealized_pnl_usd);
  if (u !== null) return t.unrealized_pnl_usd;
  const bal = parseDec(t.token_balance);
  if (bal !== null && bal.int === 0n && bal.frac.replace(/0+$/, '') === '') return '0';
  return null;
}

function isZeroBalance(t) {
  const bal = parseDec(t.token_balance);
  return bal !== null && bal.int === 0n && bal.frac.replace(/0+$/, '') === '';
}

function tokenTotals(traders) {
  // Exact sums. Banked share covers ONLY rows with known holding status:
  // realized reported AND unrealized known (reported, or $0 when exited).
  const realizedList = [];
  const unrealizedReportedList = [];
  const knownRealizedList = [];
  const knownUnrealizedList = [];
  let holdingCount = 0;
  let exitedCount = 0;
  let unknownCount = 0;
  for (const t of traders || []) {
    if (parseDec(t.realized_pnl_usd)) realizedList.push(t.realized_pnl_usd);
    if (parseDec(t.unrealized_pnl_usd) !== null) {
      unrealizedReportedList.push(t.unrealized_pnl_usd);
      holdingCount++;
    } else if (isZeroBalance(t)) {
      exitedCount++;
    } else {
      unknownCount++;
    }
    const ku = knownUnrealized(t);
    if (parseDec(t.realized_pnl_usd) && ku !== null) {
      knownRealizedList.push(t.realized_pnl_usd);
      knownUnrealizedList.push(ku);
    }
  }
  const realizedTotal = sumDec(realizedList);
  const unrealizedTotal = sumDec(unrealizedReportedList);
  const knownRealized = sumDec(knownRealizedList);
  const knownUnrealizedSum = sumDec(knownUnrealizedList);
  const knownAll = (knownRealized !== null && knownUnrealizedSum !== null) ? sumDec([knownRealized, knownUnrealizedSum]) : null;
  const bankedShare = (knownRealized !== null && knownAll !== null) ? ratioPct(knownRealized, knownAll) : null;
  return {
    realizedTotal: realizedTotal,
    realizedCount: realizedList.length,
    unrealizedTotal: unrealizedTotal,
    unrealizedCount: unrealizedReportedList.length,
    knownRealized: knownRealized,
    knownUnrealized: knownUnrealizedSum,
    knownCount: knownRealizedList.length,
    holdingCount: holdingCount,
    exitedCount: exitedCount,
    unknownCount: unknownCount,
    bankedShare: bankedShare,
    traderCount: (traders || []).length
  };
}

function rowBankedShare(t) {
  // Per-row banked share over known-status rows only; null when unknown
  // or when the denominator is exactly zero.
  const r = parseDec(t.realized_pnl_usd);
  const ku = knownUnrealized(t);
  if (r === null || ku === null) return null;
  const u = parseDec(ku);
  const den = sumDec([t.realized_pnl_usd, ku]);
  const denCents = toCents(den);
  if (denCents === null || denCents === 0n) return null;
  return ratioPct(t.realized_pnl_usd, den);
}

/* ---------- hero ---------- */

function renderHero(manifest, pools, batch, featured) {
  const el = document.getElementById('hero-stats');
  const chartEl = document.getElementById('hero-chart');
  let allTraders = [];
  const perToken = [];
  for (const f of featured) {
    const e = tokenEntry(batch, f.mint);
    if (!e.traders) continue;
    allTraders = allTraders.concat(e.traders);
    const totals = tokenTotals(e.traders);
    perToken.push({ name: f.name, symbol: f.symbol, totals: totals });
  }
  const totals = tokenTotals(allTraders);
  const realized = fmtUSD(totals.realizedTotal);
  const unrealized = fmtUSD(totals.unrealizedTotal);
  const share = totals.bankedShare === null ? null : totals.bankedShare.toFixed(1) + '%';

  el.innerHTML =
    '<div class="stat teal"><div class="value">' + esc(realized || 'not reported') + '</div>' +
    '<div class="label">Total realized PnL, top traders by realized PnL<small>Sum of realized figures across ' + totals.traderCount + ' top-trader rows in the snapshot.</small></div></div>' +
    '<div class="stat amber"><div class="value">' + esc(unrealized || 'not reported') + '</div>' +
    '<div class="label">Total unrealized PnL reported<small>Only ' + totals.unrealizedCount + ' of ' + totals.traderCount + ' rows reported an unrealized figure; exited rows contribute $0.</small></div></div>' +
    '<div class="stat"><div class="value">' + totals.exitedCount + ' of ' + totals.traderCount + '</div>' +
    '<div class="label">Fully exited<small>Rows holding exactly zero of the token. ' + totals.holdingCount + ' still hold, ' + totals.unknownCount + ' have unknown holding status.</small></div></div>' +
    '<div class="stat"><div class="value">' + esc(share || 'not reported') + '</div>' +
    '<div class="label">Banked share of gains<small>Realized as a share of realized + unrealized, over the ' + totals.knownCount + ' of ' + totals.traderCount + ' rows with known holding status.</small></div></div>';

  // Paired-bar chart, one pair per token. HTML bars (not SVG) so labels stay
  // at readable size on narrow phones. Scale to the largest total.
  // Unrealized bar values are sums over known-status rows (reported
  // figures plus $0 for exited rows); the label is shown whenever the
  // total is known, including exactly 0 or negative.
  let maxVal = 0;
  const rows = perToken.map(function (p) {
    const r = toCents(p.totals.realizedTotal);
    const u = toCents(p.totals.knownUnrealized);
    const rv = r === null ? 0 : Number(r) / 100;
    const uv = u === null ? 0 : Number(u) / 100;
    if (rv > maxVal) maxVal = rv;
    if (uv > maxVal) maxVal = uv;
    return { label: p.symbol || p.name, realized: rv, unrealized: uv, realizedStr: p.totals.realizedTotal, unrealizedStr: p.totals.knownUnrealized, kCount: p.totals.knownCount, tCount: p.totals.traderCount };
  });
  if (maxVal <= 0) maxVal = 1;
  let bars = '<div class="bars">';
  rows.forEach(function (row) {
    const rw = Math.max(row.realized > 0 ? 2 : 0, (row.realized / maxVal) * 100);
    const uw = Math.max(row.unrealized > 0 ? 2 : 0, (row.unrealized / maxVal) * 100);
    const unrealLabel = row.unrealizedStr === null ? 'not reported' : esc(fmtUSD(row.unrealizedStr) || 'not reported');
    bars += '<div class="bar-row">' +
      '<div class="bar-head"><b>' + esc(row.label) + '</b><span class="bar-val teal-text">Realized ' + esc(fmtUSD(row.realizedStr) || 'not reported') + '</span></div>' +
      '<div class="bar-track"><div class="bar-fill teal" style="width:' + rw.toFixed(1) + '%"></div></div>' +
      '<div class="bar-head"><span class="bar-val amber-text">Unrealized ' + unrealLabel + ' (' + row.kCount + '/' + row.tCount + ' with known holding status)</span></div>' +
      '<div class="bar-track"><div class="bar-fill amber" style="width:' + uw.toFixed(1) + '%"></div></div>' +
      '</div>';
  });
  bars += '</div>';
  chartEl.innerHTML = '<div class="chart-card"><h3>Banked vs paper, per token</h3>' +
    '<p class="chart-note">Teal: realized (banked). Amber: unrealized (paper). Totals are exact sums of the reported decimal strings, rounded to whole dollars. Unrealized totals sum reported figures plus $0 for fully exited rows, over rows with known holding status only.</p>' +
    bars + '</div>';

  return { totals: totals, allTraders: allTraders };
}

/* ---------- distribution view ---------- */

function renderDistribution(allTraders) {
  const el = document.getElementById('distribution-bars');
  if (!el) return;
  const shares = [];
  let excludedZeroDenom = 0;
  for (const t of allTraders || []) {
    const s = rowBankedShare(t);
    if (s === null) {
      const r = parseDec(t.realized_pnl_usd);
      const ku = knownUnrealized(t);
      if (r !== null && ku !== null) excludedZeroDenom++;
      continue;
    }
    shares.push(s);
  }
  shares.sort(function (a, b) { return a - b; });
  const buckets = [
    { label: 'Under 25% banked', lo: -Infinity, hi: 25, exact: false },
    { label: '25% to under 50%', lo: 25, hi: 50, exact: false },
    { label: '50% to under 75%', lo: 50, hi: 75, exact: false },
    { label: '75% to under 100%', lo: 75, hi: 100, exact: false },
    { label: 'Exactly 100% (fully banked)', lo: 100, hi: 100, exact: true },
    { label: 'Over 100% (paper losses)', lo: 100, hi: Infinity, exact: false }
  ];
  const counts = buckets.map(function (b) {
    if (b.exact) return shares.filter(function (s) { return s === 100; }).length;
    if (b.lo === -Infinity) return shares.filter(function (s) { return s < b.hi; }).length;
    if (b.hi === Infinity) return shares.filter(function (s) { return s > b.lo; }).length;
    return shares.filter(function (s) { return s >= b.lo && s < b.hi; }).length;
  });
  const maxCount = Math.max.apply(null, counts.concat([1]));
  const holding = (allTraders || []).filter(function (t) { return parseDec(t.unrealized_pnl_usd) !== null; });
  const holdingShares = holding.map(function (t) { return rowBankedShare(t); }).filter(function (s) { return s !== null; }).sort(function (a, b) { return a - b; });
  function median(arr) {
    if (arr.length === 0) return null;
    const mid = Math.floor(arr.length / 2);
    return arr.length % 2 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2;
  }
  const medKnown = median(shares);
  const medHolding = median(holdingShares);
  const minS = shares.length ? shares[0] : null;
  const maxS = shares.length ? shares[shares.length - 1] : null;
  let overNote = '';
  const overRows = (allTraders || []).filter(function (t) { const s = rowBankedShare(t); return s !== null && s > 100; });
  if (overRows.length) {
    const overU = overRows.map(function (t) { return knownUnrealized(t); }).filter(function (s) { return s !== null; });
    const overSum = sumDec(overU);
    overNote = ' The ' + overRows.length + ' row' + (overRows.length === 1 ? '' : 's') + ' over 100% ' + (overRows.length === 1 ? 'has' : 'have') + ' a negative unrealized total of ' + esc(fmtUSD(overSum) || 'not reported') + ': paper losses alongside banked gains.';
  }
  let bars = '<div class="bars">';
  buckets.forEach(function (b, i) {
    const w = (counts[i] / maxCount) * 100;
    bars += '<div class="bar-row">' +
      '<div class="bar-head"><b>' + esc(b.label) + '</b><span class="bar-val">' + counts[i] + (counts[i] === 1 ? ' row' : ' rows') + '</span></div>' +
      '<div class="bar-track"><div class="bar-fill teal" style="width:' + w.toFixed(1) + '%"></div></div></div>';
  });
  bars += '</div>';
  el.innerHTML = '<div class="chart-card"><h3>Per-row banked share, ' + shares.length + ' rows with known holding status</h3>' +
    '<p class="chart-note">Each row is one top trader. Share = realized / (realized + unrealized), with unrealized $0 for fully exited rows.</p>' +
    bars +
    '<p class="share-note">Median per-row banked share: <b>' + (medHolding === null ? 'not reported' : medHolding.toFixed(1) + '%') + '</b> across the ' + holdingShares.length + ' still-holding rows; <b>' + (medKnown === null ? 'not reported' : medKnown.toFixed(1) + '%') + '</b> across all ' + shares.length + ' known-status rows (the ' + counts[4] + ' fully exited rows sit at exactly 100%). Range: ' + (minS === null ? 'not reported' : minS.toFixed(1) + '% to ' + maxS.toFixed(1) + '%') + '.' + overNote + (excludedZeroDenom ? ' ' + excludedZeroDenom + ' known-status row(s) with a zero denominator are excluded from this view.' : '') + '</p></div>';
}

/* ---------- token deep dives ---------- */

function authorityLabel(v) {
  if (v === null || v === undefined || v === '') return '<span class="not-reported">not reported</span>';
  if (v === 'unknown') return '<span class="not-reported">not reported</span>';
  if (v === 'no' || v === false) return 'No — renounced / disabled';
  return 'Yes — ' + esc(String(v));
}

function renderTokenCard(pool, batch, mint) {
  const a = pool.attributes;
  const e = tokenEntry(batch, mint);
  const info = e.info;
  const traders = e.traders;
  const symbol = info && info.symbol ? info.symbol : (a.name ? a.name.split(' / ')[0] : mint.slice(0, 6));
  const name = info && info.name ? info.name : a.name;
  const initials = (symbol || '?').replace(/[^A-Za-z0-9]/g, '').slice(0, 3).toUpperCase() || '?';

  let html = '<article class="token-card">';
  html += '<div class="token-head"><div class="token-disc" aria-hidden="true">' + esc(initials) + '</div><div>';
  html += '<h3>' + esc(symbol) + ' <span style="font-weight:400;color:#57534a">· ' + esc(name) + '</span></h3>';
  html += '<p class="sub">Pool <b>' + esc(a.name) + '</b> on ' + esc(dexOf(pool)) + ' · Mint <code>' + esc(mint) + '</code></p>';
  html += '</div></div>';

  const h24 = a.price_change_percentage ? a.price_change_percentage.h24 : null;
  const h24Cls = (h24 !== null && Number(h24) < 0) ? 'neg' : ((h24 !== null && Number(h24) > 0) ? 'pos' : '');
  const mc = a.market_cap_usd !== null && a.market_cap_usd !== undefined ? a.market_cap_usd : null;
  html += '<div class="fact-grid">';
  html += '<div class="fact"><div class="fact-value">' + esc(fmtPrice(a.base_token_price_usd)) + '</div><div class="fact-label">Price (USD, snapshot)</div></div>';
  html += '<div class="fact"><div class="fact-value ' + h24Cls + '">' + esc(fmtPct(h24)) + '</div><div class="fact-label">Price change, 24h</div></div>';
  html += '<div class="fact"><div class="fact-value">' + esc(fmtMoneyFull(a.volume_usd ? a.volume_usd.h24 : null)) + '</div><div class="fact-label">Volume, 24h</div></div>';
  html += '<div class="fact"><div class="fact-value">' + esc(fmtMoneyFull(a.reserve_in_usd)) + '</div><div class="fact-label">Liquidity reserve (USD)</div></div>';
  html += '<div class="fact"><div class="fact-value">' + (mc === null ? '<span class="not-reported">not reported</span>' : esc(fmtMoneyFull(mc))) + '</div><div class="fact-label">Market cap (USD)</div></div>';
  html += '<div class="fact"><div class="fact-value">' + (a.fdv_usd ? esc(fmtMoneyFull(a.fdv_usd)) : '<span class="not-reported">not reported</span>') + '</div><div class="fact-label">Fully diluted value (USD)</div></div>';
  html += '<div class="fact"><div class="fact-value">' + esc(fmtDate(a.pool_created_at)) + '</div><div class="fact-label">Pool created</div></div>';
  html += '<div class="fact"><div class="fact-value">' + esc(a.transactions && a.transactions.h24 ? String(a.transactions.h24.unique_traders) : 'not reported') + '</div><div class="fact-label">Unique traders, 24h</div></div>';
  html += '</div>';

  // Safety facts from token-info.
  if (info) {
    const holders = info.holders;
    const dist = holders && holders.distribution_percentage ? holders.distribution_percentage : null;
    html += '<div class="safety"><b>Token safety facts</b> (as reported by the token-info endpoint):<ul>';
    html += '<li>Holders: ' + (holders && holders.count !== null && holders.count !== undefined ? esc(String(holders.count)) : '<span class="not-reported">not reported</span>') +
      (dist && dist.top_10 ? ' · top 10 holders hold ' + esc(String(dist.top_10)) + '% of supply' : '') + '.</li>';
    html += '<li>Mint authority: ' + authorityLabel(info.mint_authority) + ' · Freeze authority: ' + authorityLabel(info.freeze_authority) + '.</li>';
    html += '<li>GT score (a CoinGecko field): ' + (info.gt_score === null || info.gt_score === undefined ? '<span class="not-reported">not reported</span>' : esc(Number(info.gt_score).toFixed(1) + ' / 100')) +
      (info.gt_verified ? ' · GT verified.' : '') + '</li>';
    html += '<li>Developer holding: ' + (info.developer_holding_percentage === null || info.developer_holding_percentage === undefined ? '<span class="not-reported">not reported</span>' : esc(String(info.developer_holding_percentage)) + '% of supply') + '.</li>';
    if (info.launchpad_details) {
      html += '<li>Launchpad graduation: ' + esc(String(info.launchpad_details.graduation_percentage)) + '% complete' +
        (info.launchpad_details.completed_at ? ', completed ' + esc(fmtDate(info.launchpad_details.completed_at)) : '') + '.</li>';
    }
    html += '</ul></div>';
  } else {
    html += '<p class="share-note">Token-info facts: <span class="not-reported">not reported</span> — no token-info snapshot was collected for this token.</p>';
  }

  // Banked share + trader table (known-status rule from tokenTotals).
  if (traders) {
    const totals = tokenTotals(traders);
    if (totals.bankedShare !== null) {
      const pct = Math.max(0, Math.min(100, totals.bankedShare));
      html += '<div class="share-bar" aria-label="Banked share of gains"><div class="share-track">' +
        '<div class="share-real" style="width:' + pct.toFixed(1) + '%"></div>' +
        '<div class="share-unreal" style="width:' + (100 - pct).toFixed(1) + '%"></div></div>' +
        '<div class="share-legend"><span><span class="swatch teal"></span>Realized, ' + totals.knownCount + ' with known holding status, ' + esc(fmtUSD(totals.knownRealized) || '') + '</span>' +
        '<span><span class="swatch amber"></span>Unrealized, same ' + totals.knownCount + ', ' + esc(fmtUSD(totals.knownUnrealized) || '') + '</span></div>' +
        '<p class="share-note">Banked share: <b>' + totals.bankedShare.toFixed(1) + '%</b> — realized as a share of realized + unrealized, over the ' + totals.knownCount + ' of ' + totals.traderCount + ' top traders with known holding status (' + totals.holdingCount + ' still holding, ' + totals.exitedCount + ' fully exited at $0 unrealized). ' + totals.unknownCount + ' reported no unrealized figure and hold an unknown balance, and are excluded from this bar.</p></div>';
    } else {
      html += '<p class="share-note">Banked share: <span class="not-reported">not reported</span> — no top trader for this token has known holding status (realized reported and unrealized known).</p>';
    }

    html += '<div class="table-scroll"><table class="traders-table"><thead><tr>' +
      '<th>Trader</th><th>Realized PnL</th><th>Unrealized PnL</th><th class="col-optional">Token balance</th><th class="col-optional">Total buys / sells</th>' +
      '</tr></thead><tbody>';
    traders.forEach(function (t, i) {
      const url = t.explorer_url || ('https://solscan.io/account/' + t.address);
      const ku = knownUnrealized(t);
      const unrealCell = ku === null
        ? '<span class="not-reported">not reported</span>'
        : esc(fmtUSD(ku) || '$0');
      html += '<tr><td><span class="addr"><a href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(shortAddr(t.address)) + '</a></span></td>' +
        '<td class="num">' + fmtUSDOrNA(t.realized_pnl_usd) + '</td>' +
        '<td class="num">' + unrealCell + '</td>' +
        '<td class="num col-optional">' + (t.token_balance === null || t.token_balance === undefined ? '<span class="not-reported">not reported</span>' : esc(fmtAmount(t.token_balance))) + '</td>' +
        '<td class="num col-optional">' + esc(String(t.total_buy_count)) + ' / ' + esc(String(t.total_sell_count)) + '</td></tr>';
    });
    html += '</tbody></table></div>';
    html += '<p class="fineprint">Trader order is realized-PnL descending (the top-traders endpoint default), 10 per token. PnL figures as reported; whole-dollar rounding only. Unrealized shows $0 for rows holding exactly zero of the token (fully exited); &ldquo;not reported&rdquo; means the endpoint returned no unrealized figure and the balance is unknown — never zero.</p>';
  } else {
    html += '<p class="share-note">Top traders: <span class="not-reported">not reported</span> — no top-traders snapshot was collected for this token.</p>';
  }

  html += '</article>';
  return html;
}

function renderTokens(pools, batch, featured) {
  const el = document.getElementById('token-list');
  const poolByMint = {};
  for (const p of pools) {
    const m = poolMint(p);
    if (m) poolByMint[m] = p;
  }
  let html = '';
  for (const f of featured) {
    const pool = poolByMint[f.mint];
    if (!pool) continue;
    html += renderTokenCard(pool, batch, f.mint);
  }
  el.innerHTML = html;
}

/* ---------- wallet activity ---------- */

function renderWallets(walletTrades, featuredMints, walletPnl) {
  const el = document.getElementById('wallet-list');
  const keys = Object.keys(walletTrades || {});
  if (keys.length === 0) {
    el.innerHTML = '<p class="share-note">Wallet trade histories: <span class="not-reported">not reported</span> — no wallet-trades snapshot was collected.</p>';
    return;
  }
  function pnlEntry(wallet) {
    if (!walletPnl) return null;
    for (const key of Object.keys(walletPnl)) {
      if (key.indexOf('/wallets/' + wallet + '/pnl') !== -1) {
        const e = walletPnl[key];
        const a = e && e.body && e.body.data && e.body.data.attributes;
        if (a && a.total_realized_pnl_usd !== undefined) return a;
      }
    }
    return null;
  }
  let html = '';
  for (const key of keys) {
    const entry = walletTrades[key];
    const wallet = key.split('/wallets/')[1].split('/')[0];
    const trades = entry && entry.body && Array.isArray(entry.body.data) ? entry.body.data : [];
    if (trades.length === 0) continue;
    let buys = 0, sells = 0, other = 0;
    const vols = [];
    let touching = 0;
    let earliest = null, latest = null;
    for (const tr of trades) {
      const at = tr.attributes || {};
      if (at.kind === 'buy') buys++;
      else if (at.kind === 'sell') sells++;
      else other++;
      if (parseDec(at.volume_in_usd)) vols.push(at.volume_in_usd);
      if (featuredMints.has(at.from_token_address) || featuredMints.has(at.to_token_address)) touching++;
      const ts = at.block_timestamp;
      if (ts) {
        if (!earliest || ts < earliest) earliest = ts;
        if (!latest || ts > latest) latest = ts;
      }
    }
    const totalVol = sumDec(vols);
    const spanSec = (earliest && latest) ? (new Date(latest).getTime() - new Date(earliest).getTime()) / 1000 : null;
    const sellShare = trades.length ? sells / trades.length : null;
    let skew = 'mixed buying and selling';
    if (sellShare !== null && sellShare >= 0.75) skew = 'distribution-heavy';
    else if (sellShare !== null && sellShare <= 0.25) skew = 'accumulation-heavy';
    html += '<div class="wallet-card"><h3>Wallet <code><a href="https://solscan.io/account/' + esc(wallet) + '" target="_blank" rel="noopener">' + esc(shortAddr(wallet)) + '</a></code></h3>';
    html += '<p><b>' + buys + ' buys</b> · <b>' + sells + ' sells</b>' + (other ? ' · ' + other + ' other' : '') +
      ' · total reported volume <b>' + esc(fmtUSD(totalVol) || 'not reported') + '</b> across ' + trades.length + ' most recent reported trades.</p>';
    html += '<p>' + touching + ' of those ' + trades.length + ' trades touched one of the six featured tokens. ' +
      'Trade window: ' + esc(fmtDate(earliest)) + ' to ' + esc(fmtDate(latest)) + ' — a span of <b>' + esc(fmtSpan(spanSec)) + '</b> for 100 trades.</p>';
    html += '<p>Skew: ' + sells + ' of ' + trades.length + ' trades were sells (' + (sellShare === null ? 'not reported' : Math.round(sellShare * 100) + '%') + ') — ' + skew + ' by this page&rsquo;s stated rule (75% or more sells = distribution-heavy, 25% or fewer = accumulation-heavy).</p>';
    const pnl = pnlEntry(wallet);
    if (pnl) {
      html += '<p>Lifetime wallet PnL, all tokens, as reported by the wallet-PnL endpoint: realized <b>' + esc(fmtUSD(pnl.total_realized_pnl_usd) || 'not reported') + '</b> · unrealized <b>' + esc(fmtUSD(pnl.total_unrealized_pnl_usd) || 'not reported') + '</b> across <b>' + esc(groupInt(String(pnl.total_tokens))) + '</b> tokens. Lifetime scope, not the snapshot window and not the featured tokens only.</p>';
    }
    html += '</div>';
  }
  el.innerHTML = html || '<p class="share-note">Wallet trade histories: <span class="not-reported">not reported</span>.</p>';
}

/* ---------- all-pools table ---------- */

function renderPoolsTable(pools, featuredMints) {
  const el = document.getElementById('pools-table');
  let html = '<thead><tr><th>Pool</th><th class="col-optional">DEX</th><th>Price</th><th>24h change</th><th class="col-optional">24h volume</th><th class="col-optional">Reserve</th></tr></thead><tbody>';
  for (const p of pools) {
    const a = p.attributes;
    const h24 = a.price_change_percentage ? a.price_change_percentage.h24 : null;
    const isFeatured = featuredMints.has(poolMint(p));
    html += '<tr><td>' + esc(a.name) + (isFeatured ? '<span class="tag">Deep dive</span>' : '') + '</td>' +
      '<td class="col-optional">' + esc(dexOf(p)) + '</td>' +
      '<td>' + esc(fmtPrice(a.base_token_price_usd)) + '</td>' +
      '<td>' + esc(fmtPct(h24)) + '</td>' +
      '<td class="col-optional">' + esc(fmtCompact(a.volume_usd ? a.volume_usd.h24 : null)) + '</td>' +
      '<td class="col-optional">' + esc(fmtCompact(a.reserve_in_usd)) + '</td></tr>';
  }
  html += '</tbody>';
  el.innerHTML = html;
}

/* ---------- fourteen-token trader summary ---------- */

function renderExtraTable(pools, batch, extraMints) {
  const el = document.getElementById('extra-table');
  if (!el) return;
  const poolByMint = {};
  for (const p of pools) {
    const m = poolMint(p);
    if (m) poolByMint[m] = p;
  }
  let html = '<thead><tr><th>Token</th><th>Realized total</th><th class="col-optional">Unrealized total (known)</th><th>Banked share</th><th class="col-optional">Known rows</th></tr></thead><tbody>';
  for (const mint of extraMints) {
    const e = tokenEntry(batch, mint);
    const pool = poolByMint[mint];
    const symbol = (e.info && e.info.symbol) || (pool ? pool.attributes.name.split(' / ')[0] : mint.slice(0, 6));
    const name = (e.info && e.info.name) || (pool ? pool.attributes.name : mint);
    if (!e.traders) {
      html += '<tr><td>' + esc(symbol) + ' <span style="color:#8a857a">· ' + esc(name) + '</span></td>' +
        '<td><span class="not-reported">Top traders not reported — the top-traders endpoint returned 404 for this token.</span></td>' +
        '<td class="col-optional"><span class="not-reported">not reported</span></td>' +
        '<td><span class="not-reported">not reported</span></td>' +
        '<td class="col-optional"><span class="not-reported">not reported</span></td></tr>';
      continue;
    }
    const totals = tokenTotals(e.traders);
    const shareCell = totals.bankedShare === null
      ? '<span class="not-reported">not reported</span>'
      : esc(totals.bankedShare.toFixed(1) + '%');
    html += '<tr><td>' + esc(symbol) + ' <span style="color:#8a857a">· ' + esc(name) + '</span></td>' +
      '<td>' + esc(fmtUSD(totals.realizedTotal) || 'not reported') + '</td>' +
      '<td class="col-optional">' + esc(fmtUSD(totals.knownUnrealized) || 'not reported') + '</td>' +
      '<td>' + shareCell + '</td>' +
      '<td class="col-optional">' + totals.knownCount + ' of ' + totals.traderCount + '</td></tr>';
  }
  html += '</tbody>';
  el.innerHTML = html;
}

/* ---------- live ticker (secondary, optional) ---------- */

async function renderTicker() {
  const el = document.getElementById('live-ticker');
  try {
    const ctl = new AbortController();
    const timer = setTimeout(function () { ctl.abort(); }, 6000);
    const r = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd', { signal: ctl.signal });
    clearTimeout(timer);
    if (!r.ok) return;
    const j = await r.json();
    const price = j && j.solana && j.solana.usd;
    if (price === undefined || price === null) return;
    el.hidden = false;
    el.textContent = 'Live: SOL $' + Number(price).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) +
      ' · keyless CoinGecko demo API · snapshot figures above are unchanged by this ticker.';
  } catch (e) {
    // Graceful degradation: the page works fully from snapshots.
  }
}

/* ---------- init ---------- */

async function init() {
  const snapEl = document.getElementById('snapshot-line');
  const methodSnap = document.getElementById('method-snapshot');
  const footerLine = document.getElementById('footer-line');
  try {
    const manifest = await loadJSON('data/FETCH_MANIFEST.json');
    const fetchedAt = manifest.fetched_at_utc || null;
    const fetchedLabel = fetchedAt ? fmtFetchedAt(fetchedAt) : 'unknown fetch time';
    const ageLabel = fetchedAt ? fmtAge(fetchedAt) : '';
    snapEl.textContent = 'Snapshot: ' + fetchedLabel + (ageLabel ? ' (' + ageLabel + ')' : '') + ' · Source: CoinGecko API (onchain endpoints) · Data from CoinGecko API.';
    methodSnap.textContent = 'Figures come from a single fetch of the CoinGecko API onchain endpoints listed below, taken ' + fetchedLabel + (ageLabel ? ' (' + ageLabel + ')' : '') + '.';
    footerLine.textContent = 'Snapshot taken ' + fetchedLabel + (ageLabel ? ' (' + ageLabel + ')' : '') + '. See Methodology for endpoints and refresh instructions.';

    const poolsData = await loadJSON('data/trending_pools.json');
    const batch = await loadJSON('data/token_batch.json');
    const walletTrades = await loadJSON('data/wallet_trades.json').catch(function () { return {}; });
    const walletPnl = await loadJSON('data/wallet_pnl.json').catch(function () { return {}; });

    const pools = (poolsData && Array.isArray(poolsData.data)) ? poolsData.data : [];
    const featuredMints = manifest.featured_tokens || manifest.tokens || [];
    const featured = [];
    const seen = {};
    for (const p of pools) {
      const m = poolMint(p);
      if (m && featuredMints.indexOf(m) !== -1 && !seen[m]) {
        seen[m] = true;
        const e = tokenEntry(batch, m);
        featured.push({ mint: m, name: p.attributes.name, symbol: e.info && e.info.symbol ? e.info.symbol : p.attributes.name.split(' / ')[0] });
      }
    }
    // Keep manifest order for the deep dives.
    featured.sort(function (x, y) { return featuredMints.indexOf(x.mint) - featuredMints.indexOf(y.mint); });

    const hero = renderHero(manifest, pools, batch, featured);
    renderDistribution(hero.allTraders);
    renderTokens(pools, batch, featured);
    renderWallets(walletTrades, new Set(featuredMints), walletPnl);
    renderPoolsTable(pools, new Set(featuredMints));
    const allMints = manifest.all_mints_in_trending_order || pools.map(poolMint).filter(Boolean);
    const extraMints = allMints.filter(function (m) { return featuredMints.indexOf(m) === -1; });
    renderExtraTable(pools, batch, extraMints);
  } catch (err) {
    const msg = 'Snapshot files could not be loaded (' + (err && err.message ? err.message : 'unknown error') + '). The page needs the JSON files in data/. No figures are shown rather than estimated ones.';
    snapEl.textContent = msg;
    document.getElementById('hero-stats').innerHTML = '<div class="section-error">' + esc(msg) + '</div>';
  }
  renderTicker();
}

document.addEventListener('DOMContentLoaded', init);
