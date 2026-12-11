// Sample-data mode: used when no COINGECKO_API_KEY is configured, so the UI
// can be tested end to end before the hackathon Analyst key arrives.
// Every profile here is ILLUSTRATIVE — shaped exactly like live normalized
// data, but the numbers are examples, and the UI labels them "sample data".
// Nothing in this file is presented as live market data.

const H = 3600_000;
const now = () => Date.now();

// Deterministic pseudo-random walk so sample charts are stable between loads.
function walk(seed, points, start, drift, vol) {
  let s = seed >>> 0;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const out = [];
  let price = start;
  for (let k = 0; k < points; k++) {
    const o = price;
    price = Math.max(price * (1 + drift + (rnd() - 0.5) * vol), start * 0.01);
    out.push({
      t: now() - (points - k) * H, o,
      h: Math.max(o, price) * (1 + rnd() * vol * 0.4),
      l: Math.min(o, price) * (1 - rnd() * vol * 0.4),
      c: price, v: 1000 + rnd() * 9000,
    });
  }
  return out;
}

const pool = (name, dex, reserveUsd, volume24hUsd, ageHours, buys, sells, buyers, sellers, chg) => ({
  address: `sample-pool-${name.replace(/\W+/g, '-').toLowerCase()}`,
  name, dex, reserveUsd, volume24hUsd,
  createdAt: new Date(now() - ageHours * H).toISOString(),
  priceChange24hPct: chg,
  tx24h: { buys, sells, buyers, sellers },
});

// Curated examples. BONK / WIF use their real mints with representative,
// rounded figures; MOONCAT is a fictional fresh memecoin.
export const SAMPLE_TOKENS = [
  {
    mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
    name: 'Bonk', symbol: 'BONK', image: null,
    priceUsd: 0.0000214, fdvUsd: 1_510_000_000, marketCapUsd: 1_480_000_000,
    totalSupply: 70_600_000_000_000, volume24hUsd: 38_000_000,
    holdersCount: 812_000, top10Pct: 11.8,
    mintAuthority: null, freezeAuthority: null, isHoneypot: false, gtScore: 92,
    pools: [
      pool('BONK / SOL', 'raydium', 4_900_000, 6_200_000, 24 * 700, 18200, 17100, 9400, 8900, 3.1),
      pool('BONK / USDC', 'orca', 1_150_000, 940_000, 24 * 640, 3100, 2900, 1700, 1600, 2.8),
    ],
    ohlcv: walk(42, 72, 0.0000201, 0.0006, 0.012),
  },
  {
    mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
    name: 'dogwifhat', symbol: 'WIF', image: null,
    priceUsd: 1.86, fdvUsd: 1_860_000_000, marketCapUsd: 1_860_000_000,
    totalSupply: 998_900_000, volume24hUsd: 92_000_000,
    holdersCount: 214_000, top10Pct: 17.4,
    mintAuthority: null, freezeAuthority: null, isHoneypot: false, gtScore: 88,
    pools: [
      pool('WIF / SOL', 'raydium', 6_400_000, 11_800_000, 24 * 540, 21400, 20900, 11200, 10800, -4.6),
      pool('WIF / USDC', 'orca', 980_000, 1_300_000, 24 * 500, 2600, 2500, 1400, 1350, -4.2),
    ],
    ohlcv: walk(7, 72, 1.94, -0.0006, 0.02),
  },
  {
    mint: 'MoonCat111111111111111111111111111111111pump',
    name: 'MoonCat (fictional example)', symbol: 'MOONCAT', image: null,
    priceUsd: 0.000412, fdvUsd: 412_000, marketCapUsd: 388_000,
    totalSupply: 1_000_000_000, volume24hUsd: 96_000,
    holdersCount: 640, top10Pct: 58.2,
    mintAuthority: 'sample-authority', freezeAuthority: 'sample-authority',
    isHoneypot: false, gtScore: 31,
    pools: [
      pool('MOONCAT / SOL', 'pumpfun', 18_500, 96_000, 5, 940, 210, 388, 96, 212.0),
    ],
    ohlcv: walk(99, 6, 0.00013, 0.16, 0.35),
  },
];

// Any other mint in sample mode gets a deterministic illustrative profile
// derived from the mint string, so arbitrary input still demos end to end.
function generatedProfile(mint) {
  let h = 2166136261;
  for (const ch of mint) h = ((h ^ ch.charCodeAt(0)) * 16777619) >>> 0;
  const rnd = () => ((h = (h * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const reserve = Math.round(2_000 + rnd() * 400_000);
  const ageHours = Math.round(1 + rnd() * 24 * 120);
  const price = 0.00001 + rnd() * 0.05;
  return {
    mint, name: 'Sample token', symbol: 'SAMPLE', image: null,
    priceUsd: price, fdvUsd: Math.round(price * 1e9), marketCapUsd: Math.round(price * 9.4e8),
    totalSupply: 1_000_000_000, volume24hUsd: Math.round(reserve * (0.2 + rnd() * 2)),
    holdersCount: Math.round(80 + rnd() * 20000), top10Pct: Math.round((8 + rnd() * 55) * 10) / 10,
    mintAuthority: rnd() > 0.6 ? 'sample-authority' : null,
    freezeAuthority: rnd() > 0.7 ? 'sample-authority' : null,
    isHoneypot: false, gtScore: Math.round(25 + rnd() * 65),
    pools: [pool('SAMPLE / SOL', 'raydium', reserve, Math.round(reserve * (0.2 + rnd() * 2)),
      ageHours, Math.round(50 + rnd() * 3000), Math.round(40 + rnd() * 2600),
      Math.round(30 + rnd() * 1500), Math.round(25 + rnd() * 1300), Math.round((rnd() - 0.45) * 160))],
    ohlcv: walk(h, 72, price, (rnd() - 0.5) * 0.004, 0.03 + rnd() * 0.08),
  };
}

export function sampleProfile(mint) {
  const found = SAMPLE_TOKENS.find((t) => t.mint === mint);
  const profile = structuredClone(found || generatedProfile(mint));
  profile.source = 'sample';
  profile.fetchedAt = new Date().toISOString();
  return profile;
}

export function sampleSearch(query) {
  const q = query.toLowerCase();
  return SAMPLE_TOKENS
    .filter((t) => t.name.toLowerCase().includes(q) || t.symbol.toLowerCase().includes(q) || t.mint.toLowerCase().includes(q))
    .map((t) => ({ mint: t.mint, name: t.name, symbol: t.symbol, reserveUsd: t.pools[0]?.reserveUsd ?? null }));
}
