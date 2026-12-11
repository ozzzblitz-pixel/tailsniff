// CoinGecko API client — onchain (GeckoTerminal-powered) endpoints for Solana.
// The API key is read from the environment only and never logged or returned.
const KEY = process.env.COINGECKO_API_KEY || '';
// Analyst / paid plans use the pro host; the free demo key uses the public host.
const PLAN = (process.env.COINGECKO_PLAN || 'analyst').toLowerCase();
const HOST = PLAN === 'demo' ? 'https://api.coingecko.com/api/v3' : 'https://pro-api.coingecko.com/api/v3';
const KEY_HEADER = PLAN === 'demo' ? 'x-cg-demo-api-key' : 'x-cg-pro-api-key';

export const hasKey = () => KEY.length > 0;

async function cg(path, attempt = 0) {
  const res = await fetch(HOST + path, {
    headers: { [KEY_HEADER]: KEY, accept: 'application/json' },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    // One retry on rate-limit / upstream blips: a profile fans out to three
    // parallel calls, and a single 429 must not blank pools + holders.
    if ((res.status === 429 || res.status >= 500) && attempt === 0) {
      await new Promise((r) => setTimeout(r, 1200));
      return cg(path, 1);
    }
    const body = await res.text().catch(() => '');
    throw new Error(`CoinGecko ${res.status} on ${path.split('?')[0]}: ${body.slice(0, 160)}`);
  }
  return res.json();
}

const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

// The token-info endpoint reports authorities as strings, not addresses:
// "no" = revoked/none, "yes" = still active, sometimes the authority
// address itself. is_honeypot is true/false/"unknown". Both "no" and
// "unknown" are truthy strings — passing them through raw made the scorer
// flag BONK as an active-authority honeypot. Normalize to the internal
// shape: authority = address/"yes" string when active, null when revoked
// or unknown; isHoneypot = true/false, null when the API does not know.
const authority = (v) => {
  if (v === null || v === undefined || v === false) return null;
  const s = String(v).trim().toLowerCase();
  return s === '' || s === 'no' || s === 'false' || s === 'unknown' ? null : String(v);
};
const honeypot = (v) => {
  if (v === true || v === 'yes' || v === 'true') return true;
  if (v === false || v === 'no' || v === 'false') return false;
  return null; // "unknown" — absence of evidence, scored as such
};

function normalizePool(p) {
  const a = p.attributes || {};
  const tx = a.transactions?.h24 || {};
  return {
    address: a.address,
    name: a.name || '',
    dex: p.relationships?.dex?.data?.id || null,
    reserveUsd: num(a.reserve_in_usd),
    volume24hUsd: num(a.volume_usd?.h24),
    createdAt: a.pool_created_at || null,
    priceChange24hPct: num(a.price_change_percentage?.h24),
    tx24h: {
      buys: tx.buys ?? null, sells: tx.sells ?? null,
      buyers: tx.buyers ?? null, sellers: tx.sellers ?? null,
    },
  };
}

/**
 * Fetch everything the agent needs for one Solana mint and normalize it into
 * the internal profile shape that lib/score.mjs consumes. Fields the API does
 * not return stay null — the scorer treats null as "unknown", never as safe.
 */
export async function fetchTokenProfile(mint) {
  const base = `/onchain/networks/solana/tokens/${encodeURIComponent(mint)}`;
  const soft = (label) => (err) => {
    console.error(`coingecko ${label} failed: ${err.message}`); // no key in message
    return null;
  };
  const [token, info, pools] = await Promise.all([
    cg(base),
    cg(`${base}/info`).catch(soft('token info')), // richer, may 404 on fresh tokens
    cg(`${base}/pools?page=1`).catch(soft('token pools')),
  ]);
  const t = token?.data?.attributes || {};
  const i = info?.data?.attributes || {};
  const poolList = (pools?.data || []).map(normalizePool)
    .sort((a, b) => (b.reserveUsd || 0) - (a.reserveUsd || 0))
    .slice(0, 5);

  // Hourly OHLCV for the deepest pool: price path + volatility evidence.
  let ohlcv = [];
  if (poolList[0]?.address) {
    const raw = await cg(
      `/onchain/networks/solana/pools/${poolList[0].address}/ohlcv/hour?aggregate=1&limit=72`,
    ).catch(() => null);
    ohlcv = (raw?.data?.attributes?.ohlcv_list || [])
      .map(([ts, o, h, l, c, v]) => ({ t: ts * 1000, o, h, l, c, v }))
      .sort((a, b) => a.t - b.t);
  }

  const dist = i.holders?.distribution_percentage || {};
  return {
    mint,
    name: i.name || t.name || 'Unknown token',
    symbol: i.symbol || t.symbol || '?',
    image: i.image_url || null,
    priceUsd: num(i.price_usd ?? t.price_usd),
    fdvUsd: num(i.fdv_usd ?? t.fdv_usd),
    marketCapUsd: num(i.market_cap_usd ?? t.market_cap_usd),
    totalSupply: num(i.total_supply ?? t.total_supply),
    volume24hUsd: num(i.volume_usd?.h24 ?? t.volume_usd?.h24),
    holdersCount: i.holders?.count ?? null,
    top10Pct: num(dist.top_10),
    mintAuthority: authority(i.mint_authority),
    freezeAuthority: authority(i.freeze_authority),
    // True only when the info endpoint actually answered, so the scorer can
    // tell "revoked" apart from "API never told us".
    authorityKnown: info !== null && ('mint_authority' in i || 'freeze_authority' in i),
    isHoneypot: honeypot(i.is_honeypot),
    gtScore: num(i.gt_score),
    pools: poolList,
    ohlcv,
    source: 'live',
    fetchedAt: new Date().toISOString(),
  };
}

/** Search onchain pools by name/symbol; returns candidate base-token mints. */
export async function searchTokens(query) {
  // Without include=base_token the response carries no `included` array and
  // pool -> mint resolution silently yields nothing.
  const raw = await cg(`/onchain/search/pools?query=${encodeURIComponent(query)}&network=solana&page=1&include=base_token,dex`);
  const included = new Map((raw.included || []).map((x) => [x.id, x]));
  const seen = new Set();
  const out = [];
  for (const pool of raw.data || []) {
    const baseId = pool.relationships?.base_token?.data?.id;
    const base = included.get(baseId);
    const mint = base?.attributes?.address;
    if (!mint || seen.has(mint)) continue;
    seen.add(mint);
    out.push({
      mint,
      name: base.attributes.name || pool.attributes?.name || mint,
      symbol: base.attributes.symbol || '',
      reserveUsd: num(pool.attributes?.reserve_in_usd),
    });
    if (out.length >= 8) break;
  }
  return out;
}
