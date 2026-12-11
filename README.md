# Banked or Paper? — Did the early wallets actually sell?

A snapshot data story about Solana's trending pools: for each of six
trending tokens, the top traders' **realized PnL** (banked) is shown
side by side with their **unrealized PnL** (still paper), plus the
token safety facts behind the numbers. A distribution view shows how
banked each trader row is, and a summary table covers the other
fourteen trending tokens with the same trader data. The question it
answers: how much of the early wallets' gains are banked, and how
much is still paper?

Built during the CoinGecko × Superteam **Long Tail** hackathon
(1–15 December 2026) for the **Analytics, Data &amp; Media** track.
Submissions close 15 December 2026, 23:59 UTC.

Live demo: <https://dhcnsaaa-cloud.github.io/dhcnsaaa-cloud-solana-early-wallets/>

## What it is

- A single static page (`index.html` + `app.js` + `styles.css`). No
  build step, no frameworks, no CDNs. Open `index.html` from any
  static server and it renders from the snapshot files in `data/`.
- All figures come from one snapshot fetch of CoinGecko API onchain
  endpoints (see `data/FETCH_MANIFEST.json` for the endpoints and the
  fetch time). A small live SOL-price ticker uses the keyless demo API
  and is clearly labeled; if it fails, the page works fully from the
  snapshots.
- Read-only. No wallet connection, no transaction, no signature.

## Setup

No dependencies. Any static file server works:

```sh
python3 -m http.server 8000
# open http://localhost:8000/
```

Or open `index.html` through any static host (for example GitHub
Pages, from the repository root).

## Refreshing the data with your own key

Snapshots are refreshed with the Node script `scripts/fetch-data.mjs`
(Node 18+, stdlib only, no npm install needed). It re-runs the exact
endpoint chain recorded in `data/FETCH_MANIFEST.json` against the
CoinGecko Pro API.

1. Copy `.env.example` to `.env` and put your key in it — or export
   `COINGECKO_API_KEY` in your shell. The key is read **only** from
   the environment. It is never written into the repo, never printed,
   and never logged. `.env` is git-ignored.
2. Run:

```sh
node scripts/fetch-data.mjs
```

3. The script writes fresh `data/*.json` files and a new
   `data/FETCH_MANIFEST.json` timestamp. If the key is missing, it
   prints an error and exits without writing anything. If any critical
   fetch fails, it also writes nothing, so a partial snapshot can never
   replace a complete one.

`.env.example` contains exactly one line:

```
COINGECKO_API_KEY=
```

## How CoinGecko API is used

Every figure on the page traces to one of these endpoints. No other
data source feeds any number.

| Feature on the page | Endpoint |
|---|---|
| Trending pool list, prices, price changes, 24h volumes, reserves, pool creation dates, DEX names (24h window, `duration=24h`) | `GET /api/v3/onchain/networks/solana/trending_pools?duration=24h` |
| Token name, symbol, holder count, holder distribution, mint / freeze authority, GT score, developer holding, launchpad graduation | `GET /api/v3/onchain/networks/solana/tokens/{mint}/info` |
| Top traders per token: realized PnL, unrealized PnL, token balance, total buy / sell counts (ranked by realized PnL descending, 10 per token; Beta per CoinGecko docs) | `GET /api/v3/onchain/networks/solana/tokens/{mint}/top_traders` |
| Recent trades per wallet: buy / sell counts, trade volumes, timestamps | `GET /api/v3/onchain/networks/solana/wallets/{wallet}/trades` |
| Wallet lifetime PnL totals, all tokens (realized, unrealized, token count), shown in the wallet cards | `GET /api/v3/onchain/wallets/{wallet}/pnl?networks=solana` |
| Live SOL ticker only (secondary, keyless demo API, no key) | `GET https://api.coingecko.com/api/v3/simple/price` |

PnL figures arrive as decimal strings. They are added exactly as
decimals (BigInt arithmetic in `app.js`) and rounded to whole dollars
only for display. Holding status is known when the endpoint reported
an unrealized figure, or when the trader's token balance is exactly
zero (fully exited: unrealized is $0, not unknown). Rows with no
reported unrealized figure and an unknown balance are excluded from
every banked share; each aggregate states its denominator. Where the
endpoint returned no value for a genuinely unknown field, the page
shows "not reported" — never 0, and never averaged in.

Beta disclosure: per the CoinGecko docs, the top-traders data is
Beta (data quality, coverage, and update frequency still improving),
and holders data from the token-info endpoint is Beta too. The
trending-pools docs note that market cap returns null for unverified
tokens, which is why some tokens show "not reported" for market cap.

## How Solana is used

All data is Solana onchain data, read through the CoinGecko onchain
endpoints: Solana pools (trending pools across pumpswap, Raydium,
Orca, Meteora and others), Solana tokens (mint addresses, holders,
authorities), Solana traders (top traders per token) and Solana
wallets (recent trade histories). The project reads this data only.
It does not connect a wallet, submit a transaction, or interact with
any Solana program.

## Screenshots

- `screenshots/shot-1.png` — Hero: the four headline numbers, the per-token banked-vs-paper chart, and the distribution view.
- `screenshots/shot-2.png` — One token deep dive: safety facts, banked-share bar, and trader table.
- `screenshots/shot-3.png` — Machine-speed wallets section: last-100-trade windows and lifetime PnL for the three featured wallets.
- `screenshots/shot-4.png` — Phone-width viewport: headline numbers and the per-token chart.

(Screenshots show the deployed build — the same commit served by
GitHub Pages; they are not generated by this repository.)

## Attribution

[Powered by CoinGecko](https://www.coingecko.com) — data from the
CoinGecko API. CoinGecko API data is attributed wherever it is shown
on the page, per the CoinGecko attribution guide.

Computed labels, groupings, and charts on this page — including
"banked share" and the ordering and selection of traders — are this
project's own presentation of the reported figures, not CoinGecko
fields. Token safety facts and PnL figures are reported exactly as
returned by the endpoints.

## Validity notes

- No figure is invented, interpolated, or estimated. If an endpoint
  returned no data for a panel, the panel is omitted or labeled "not
  reported". One token's top-traders endpoint returned 404 in this
  snapshot; its summary row says so instead of showing figures.
- A trader holding exactly zero of the token counts as fully exited:
  unrealized PnL $0, known — not unknown. Banked shares cover only
  rows with known holding status, and every aggregate states its
  denominator.
- The snapshot is a single point in time. Prices and PnL move; the
  page states its fetch time and how long ago it was taken, and does
  not claim live figures except for the labeled ticker.
- This is a data story, not investment advice.
