#!/usr/bin/env node
/* Refresh the snapshot files in data/ by re-running the exact endpoint
   chain recorded in data/FETCH_MANIFEST.json, against the CoinGecko
   Pro API.

   The API key is read ONLY from process.env.COINGECKO_API_KEY.
   If it is absent, this script prints a clear error and exits WITHOUT
   writing anything. The key is never contained in, printed by, or
   logged by this script. Keep it in .env (see .env.example) and never
   commit it.

   Node stdlib only. No npm dependencies.
*/

import { writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = join(ROOT, 'data');
const BASE = 'https://pro-api.coingecko.com/api/v3';
const SLEEP_MS = 300;

const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

async function getJSON(path, key) {
  const res = await fetch(BASE + path, {
    headers: {
      'x-cg-pro-api-key': key,
      accept: 'application/json',
      'user-agent': 'banked-or-paper-refresh/1.0'
    }
  });
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch { body = null; }
  return { http: res.status, body, text };
}

function mintOf(pool) {
  const id = pool?.relationships?.base_token?.data?.id;
  return typeof id === 'string' ? id.replace(/^solana_/, '') : null;
}

function assertTradersShape(entry, mint) {
  const traders = entry.body?.data?.attributes?.traders;
  if (!Array.isArray(traders)) {
    throw new Error(`top_traders for ${mint} returned HTTP ${entry.http} with a malformed body (no traders array). Nothing was written.`);
  }
  return traders;
}

function assertInfoShape(entry, mint) {
  const attrs = entry.body?.data?.attributes;
  if (!attrs || typeof attrs !== 'object') {
    throw new Error(`token info for ${mint} returned HTTP ${entry.http} with a malformed body. Nothing was written.`);
  }
}

async function main() {
  const key = process.env.COINGECKO_API_KEY;
  if (!key) {
    console.error(
      'ERROR: COINGECKO_API_KEY is not set.\n' +
      'Set it in a local .env file (see .env.example) or export it before running:\n' +
      '  COINGECKO_API_KEY=<your key> node scripts/fetch-data.mjs\n' +
      'Nothing was written.'
    );
    process.exit(1);
  }

  // 1. Trending pools, 24h window stated explicitly.
  const trending = await getJSON('/onchain/networks/solana/trending_pools?duration=24h', key);
  if (trending.http !== 200 || !trending.body || !Array.isArray(trending.body.data)) {
    console.error(`ERROR: trending_pools returned HTTP ${trending.http}. Nothing was written.`);
    process.exit(1);
  }
  const pools = trending.body.data;
  const mints = [];
  for (const pool of pools) {
    const m = mintOf(pool);
    if (m && !mints.includes(m)) mints.push(m);
  }
  if (mints.length === 0) {
    console.error('ERROR: no base-token mints found in trending pools. Nothing was written.');
    process.exit(1);
  }
  // First 6 mints in trending order are the featured deep dives.
  const featured = mints.slice(0, 6);

  // 2. Per-token info + top traders for ALL trending mints (same shape
  //    as the shipped snapshot: token_batch.json keyed by endpoint
  //    path, each entry {http, body}).
  //    A 404 for one token is recorded as-is (the endpoint has no data
  //    for it) and the page shows "not reported" — it must not break
  //    the refresh. Any other non-200, or a 200 with a malformed body,
  //    is critical and writes nothing.
  const batch = {};
  for (const mint of mints) {
    const infoPath = `/onchain/networks/solana/tokens/${mint}/info`;
    const trPath = `/onchain/networks/solana/tokens/${mint}/top_traders`;
    const info = await getJSON(infoPath, key);
    await sleep(SLEEP_MS);
    const traders = await getJSON(trPath, key);
    await sleep(SLEEP_MS);
    if (info.http === 200) {
      assertInfoShape(info, mint);
      batch[infoPath] = { http: info.http, body: info.body };
    } else if (info.http === 404) {
      batch[infoPath] = { http: info.http, error: info.text };
    } else {
      console.error(`ERROR: ${mint} info HTTP ${info.http}. Nothing was written.`);
      process.exit(1);
    }
    if (traders.http === 200) {
      assertTradersShape(traders, mint);
      batch[trPath] = { http: traders.http, body: traders.body };
    } else if (traders.http === 404) {
      batch[trPath] = { http: traders.http, error: traders.text };
    } else {
      console.error(`ERROR: ${mint} top_traders HTTP ${traders.http}. Nothing was written.`);
      process.exit(1);
    }
  }

  // 3. Wallets: first 2 traders of each of the first 3 FEATURED tokens,
  //    distinct addresses in encounter order (the same derivation rule
  //    that produced the shipped wallet_trades.json).
  const pairs = [];
  const wallets = [];
  for (const mint of featured.slice(0, 3)) {
    const trPath = `/onchain/networks/solana/tokens/${mint}/top_traders`;
    const traders = batch[trPath].body?.data?.attributes?.traders || [];
    for (const t of traders.slice(0, 2)) {
      if (!t.address) continue;
      pairs.push({ wallet: t.address, mint });
      if (!wallets.includes(t.address)) wallets.push(t.address);
    }
  }

  // 4. Wallet trades + wallet PnL per distinct wallet.
  const walletTrades = {};
  const walletPnl = {};
  for (const wallet of wallets) {
    const trPath = `/onchain/networks/solana/wallets/${wallet}/trades`;
    const pnlPath = `/onchain/wallets/${wallet}/pnl?networks=solana`;
    const trades = await getJSON(trPath, key);
    await sleep(SLEEP_MS);
    if (trades.http !== 200) {
      console.error(`ERROR: wallet trades for ${wallet} returned HTTP ${trades.http}. Nothing was written.`);
      process.exit(1);
    }
    walletTrades[trPath] = { http: trades.http, body: trades.body };
    // PnL is best-effort: recorded with its HTTP status even on failure.
    // The page displays lifetime wallet-PnL totals only when the entry
    // carries a well-formed body; a failed entry simply shows nothing.
    const pnl = await getJSON(pnlPath, key);
    await sleep(SLEEP_MS);
    walletPnl[pnlPath] = { http: pnl.http, body: pnl.body };
  }

  // 5. Write everything. Only reached after all critical fetches succeed.
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(join(DATA_DIR, 'trending_pools.json'), JSON.stringify(trending.body));
  await writeFile(join(DATA_DIR, 'token_batch.json'), JSON.stringify(batch));
  await writeFile(join(DATA_DIR, 'wallet_trades.json'), JSON.stringify(walletTrades));
  await writeFile(join(DATA_DIR, 'wallet_pnl.json'), JSON.stringify(walletPnl));
  const manifest = {
    fetched_at_utc: new Date().toISOString(),
    pools: pools.length,
    tokens: featured,
    featured_tokens: featured,
    all_mints_in_trending_order: mints,
    extra_tokens: mints.filter((m) => !featured.includes(m)),
    wallets: wallets,
    wallet_pnl_wallets: wallets,
    endpoints: [
      '/api/v3/onchain/networks/solana/trending_pools',
      '/api/v3/onchain/networks/solana/tokens/{mint}/info',
      '/api/v3/onchain/networks/solana/tokens/{mint}/top_traders',
      '/api/v3/onchain/wallets/{wallet}/pnl?networks=solana',
      '/api/v3/onchain/networks/solana/wallets/{wallet}/trades'
    ],
    wallet_trades: pairs
  };
  await writeFile(join(DATA_DIR, 'FETCH_MANIFEST.json'), JSON.stringify(manifest, null, 2) + '\n');

  console.log(`OK: refreshed ${mints.length} tokens (${featured.length} featured), ${wallets.length} wallets at ${manifest.fetched_at_utc}.`);
  console.log('Snapshots written to data/. No key was printed or stored in the repo.');
}

main().catch((err) => {
  console.error('ERROR: ' + (err && err.message ? err.message : String(err)) + '. Nothing was written.');
  process.exit(1);
});
