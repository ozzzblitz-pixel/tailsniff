# Tailsniff — AI due-diligence agent for Solana long-tail tokens

**51 million tokens onchain. Most of the tail bites.**

Paste a Solana mint address. Tailsniff pulls CoinGecko onchain data — pools,
trades, holders, mint/freeze authorities, hourly OHLCV — and scores **rug
risk 0–100** with named evidence for every factor, a clear verdict
(Avoid / Caution / Relatively clean), and a plain-language explanation.

Built for the **Long Tail hackathon** (Superteam Earn × CoinGecko API),
AI Agents track.

![Home (sample data)](screenshots/01-home.png)
![A clean report (sample data)](screenshots/02-report-clean.png)
![An avoid verdict (sample data)](screenshots/03-report-avoid.png)
![Mobile (sample data)](screenshots/04-mobile.png)
![Live report — BONK, real CoinGecko Analyst data](screenshots/05-report-live-bonk.png)

## Why this exists

The builder spent months running a memecoin screening bot on Solana and
backtesting 147 trades. The honest findings: **winners have no reliable
entry profile**, and no filter separates future winners from rugs cleanly.
What screening *can* do is flag the structural setups rugs need — thin
liquidity you cannot exit, a top-10 cluster that can dump through everyone,
a live mint authority, manufactured volume — so a human skips the worst of
the tail. Tailsniff is that lesson turned into an agent: it screens
structure, not destiny, and says so in the UI. It never predicts price.

## How it works

1. **Fetch** — for one mint, the agent calls CoinGecko's onchain endpoints
   (token, token info, pools, hourly OHLCV of the deepest pool) and
   normalizes them into one profile. Missing fields stay `null`.
2. **Score** — six deterministic factors, each 0–100 risk with evidence
   strings, weighted into the final score:

   | Factor | Weight | What it reads |
   |---|---|---|
   | Liquidity depth | 20% | Total pool reserve (USD) |
   | Pool age | 15% | Age of the deepest pool |
   | Holder concentration | 20% | Top-10 share of supply |
   | Mint / freeze authority | 20% | Authority status, honeypot flag |
   | Trading pattern | 15% | Buy/sell balance, trades per unique trader, volume ÷ reserve |
   | Price path | 10% | Drawdown from hourly high, largest 1h move |

   Unknown data scores a neutral 50 and is labeled unknown — absence of
   evidence is never treated as evidence of safety. A honeypot flag forces
   the score to at least 95.
3. **Explain** — a template narrative cites the two biggest concerns. If a
   Groq key is configured, an LLM rephrases the same evidence in plain
   language. **The score is always computed from data, never by the model**,
   and the product is fully functional without any LLM.

Verdicts: **≥65 Avoid · 38–64 Caution · <38 Relatively clean** ("relatively"
is doing real work in that sentence — clean scores have rugged before).

## How CoinGecko API is used

CoinGecko is the data core; there is no other market-data source. Verified
live against the Analyst plan on 11 Dec 2026 (pro host
`pro-api.coingecko.com/api/v3`, header `x-cg-pro-api-key`):

- `GET /onchain/networks/solana/tokens/{mint}` — price, FDV, market cap,
  total reserve, 24h volume
- `GET /onchain/networks/solana/tokens/{mint}/info` — holder count +
  distribution percentage (top 10 / 11–20 / 21–40 / rest), mint/freeze
  authority (`"no"` = revoked, `"yes"`/address = active), honeypot flag
  (true/false/`"unknown"`), GT score
- `GET /onchain/networks/solana/tokens/{mint}/pools?page=1` — top pools by
  reserve: reserve USD, pool creation time, DEX, 24h transactions
  (buys/sells, unique buyers/sellers), 24h volume and price change
- `GET /onchain/networks/solana/pools/{pool}/ohlcv/hour?aggregate=1&limit=72`
  — hourly OHLCV of the deepest pool (price-path factor + sparkline)
- `GET /onchain/search/pools?query=…&network=solana&include=base_token,dex`
  — name/symbol search resolved to base-token mints (the `include` is
  required; without it the response has no `included` array)

Honest gaps, scored as neutral-50 "unknown" rather than invented: for
brand-new tokens the info endpoint returns no holder distribution and no
GT score yet, and `is_honeypot` is `"unknown"` even for BONK — the report
says so in the evidence instead of treating absence as safety.

Data attribution ("Data by CoinGecko") is shown in the UI footer.
The API key is read from the environment only, never logged, never sent to
the browser, and never committed.

## How Solana is used

The subject is Solana's long tail itself: every report is about a Solana
mint, its Solana DEX pools (Raydium, Orca, pump.fun, …), its holder
distribution and its mint/freeze authorities — all read through CoinGecko's
onchain Solana data. No wallet connection is required to run a report,
which is deliberate: due diligence should happen *before* you connect
anything.

## Setup

Requires Node.js ≥ 20. Zero npm dependencies.

```bash
cp .env.example .env   # add your COINGECKO_API_KEY
npm start              # http://localhost:4173
```

Environment (see `.env.example`):

| Variable | Meaning |
|---|---|
| `COINGECKO_API_KEY` | CoinGecko key. **Without it the app runs in sample-data mode** (below). |
| `COINGECKO_PLAN` | `analyst` (default, pro host) or `demo` (free demo key, public host) |
| `GROQ_API_KEY` | Optional. Enables LLM narrative via Groq free tier. |
| `GROQ_MODEL` | Optional, default `openai/gpt-oss-120b` |
| `PORT` | Default `4173` |

### Sample-data mode

With no key configured, the agent serves clearly-labeled **sample data**:
three curated example profiles (BONK and WIF with representative rounded
figures, plus a fictional fresh memecoin, MOONCAT) and a deterministic
illustrative profile for any other mint. The UI badge and every report say
"SAMPLE DATA" — sample numbers are never presented as live. This exists so
anyone can run the full UI end to end before provisioning a key; set
`COINGECKO_API_KEY` and the same code path serves live data.

## Project layout

```
server.mjs          HTTP server + JSON API (no dependencies)
lib/coingecko.mjs   CoinGecko onchain client + normalization
lib/score.mjs       Deterministic rug-risk scoring with evidence
lib/narrative.mjs   Optional Groq LLM narrative (template fallback)
lib/sample.mjs      Labeled sample-data profiles
public/             UI (vanilla HTML/CSS/JS, mobile-friendly)
screenshots/        README screenshots
```

API: `GET /api/health` · `GET /api/analyze?mint=…` · `GET /api/search?q=…` ·
`GET /api/examples`. Deep links work: `/?mint=<address>` auto-runs a report.

## Honest limits

- A low score is **not** a buy signal; a high score is a reason to walk away.
- Holder/authority data depends on what the API returns for very fresh
  tokens; gaps are shown as unknown, not hidden.
- Scores are only as current as the last fetch; liquidity can vanish in one
  transaction.

Not financial advice. MIT licensed.
