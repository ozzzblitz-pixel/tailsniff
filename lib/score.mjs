// Deterministic rug-risk scoring. Every point of the 0-100 score traces to a
// named factor with human-readable evidence — no black box, no price claims.
//
// Honest limits, baked into the design (from the builder's own memecoin
// research): winners have no reliable entry profile, and no score predicts
// price. What screening CAN do is flag the structural setups rugs need —
// thin liquidity, concentrated holders, live mint authority, manufactured
// volume — so a human can walk away from the worst of them.

const clamp = (v, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));
const fmtUsd = (v) => v === null || v === undefined ? 'unknown'
  : v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M`
  : v >= 1e3 ? `$${(v / 1e3).toFixed(1)}k`
  : `$${v.toFixed(0)}`;
const fmtAge = (hours) => hours === null ? 'unknown'
  : hours < 48 ? `${Math.max(1, Math.round(hours))}h`
  : hours < 24 * 60 ? `${Math.round(hours / 24)}d`
  : `${(hours / 24 / 365).toFixed(1)}y`;

// Piecewise-linear risk from a metric: stops are [value, risk] pairs.
function ramp(value, stops) {
  if (value === null || value === undefined || Number.isNaN(value)) return null;
  if (value <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    if (value <= stops[i][0]) {
      const [x0, y0] = stops[i - 1]; const [x1, y1] = stops[i];
      return y0 + (y1 - y0) * ((value - x0) / (x1 - x0));
    }
  }
  return stops[stops.length - 1][1];
}

const statusOf = (risk) => risk === null ? 'unknown' : risk >= 65 ? 'bad' : risk >= 38 ? 'warn' : 'ok';

function factor(id, label, weight, risk, evidence) {
  // Unknown data scores neutral 50 and says so — absence of evidence is
  // never treated as evidence of safety.
  return { id, label, weight, risk: risk === null ? 50 : Math.round(clamp(risk)), status: statusOf(risk), evidence };
}

export function scoreProfile(p) {
  const top = p.pools?.[0] || null;
  const totalReserve = (p.pools || []).reduce((s, x) => s + (x.reserveUsd || 0), 0) || null;
  const poolAgeH = top?.createdAt ? (Date.now() - Date.parse(top.createdAt)) / 3600_000 : null;
  const factors = [];

  // 1 — Liquidity depth: can you actually exit, and what does a dump cost?
  factors.push(factor('liquidity', 'Liquidity depth', 20,
    ramp(totalReserve, [[500, 100], [5_000, 88], [25_000, 68], [100_000, 45], [500_000, 25], [2_000_000, 10], [10_000_000, 4]]),
    totalReserve === null
      ? ['No pool reserve data returned by the API.']
      : [`${fmtUsd(totalReserve)} total reserve across ${p.pools.length} pool(s); deepest: ${top.name} (${fmtUsd(top.reserveUsd)}).`,
         totalReserve < 25_000 ? 'A single mid-size sell can crater this price.' : 'Exit liquidity exists at current size.']));

  // 2 — Age: most rugs happen in the first hours/days of a pool's life.
  factors.push(factor('age', 'Pool age', 15,
    ramp(poolAgeH, [[1, 100], [6, 88], [24, 72], [24 * 7, 48], [24 * 30, 28], [24 * 180, 12], [24 * 365, 6]]),
    poolAgeH === null
      ? ['Pool creation time unavailable.']
      : [`Deepest pool is ${fmtAge(poolAgeH)} old.`,
         poolAgeH < 24 ? 'Brand-new pools carry the highest rug base rate.' : 'Survived past the highest-risk window.']));

  // 3 — Holder concentration: who can dump on you?
  factors.push(factor('holders', 'Holder concentration', 20,
    ramp(p.top10Pct, [[5, 6], [15, 22], [30, 48], [45, 70], [60, 86], [80, 97]]),
    p.top10Pct === null || p.top10Pct === undefined
      ? ['Holder distribution unavailable from the API.']
      : [`Top 10 holders control ${p.top10Pct.toFixed(1)}% of supply${p.holdersCount ? ` across ${p.holdersCount.toLocaleString('en-US')} holders` : ''}.`,
         p.top10Pct > 45 ? 'A handful of wallets can exit through everyone else.' : 'No single cluster dominates supply.']));

  // 4 — Authorities: can supply be inflated or your wallet frozen?
  const authKnown = p.authorityKnown === true
    || (p.authorityKnown === undefined
      && p.mintAuthority !== undefined && p.freezeAuthority !== undefined
      && (p.mintAuthority !== null || p.freezeAuthority !== null || p.gtScore !== null));
  let authRisk = null; const authEv = [];
  if (p.isHoneypot) { authRisk = 100; authEv.push('Flagged as a honeypot: buys work, sells may not.'); }
  else if (authKnown || p.mintAuthority || p.freezeAuthority) {
    authRisk = 5;
    if (p.mintAuthority) { authRisk += 55; authEv.push('Mint authority is still active — supply can be inflated at will.'); }
    else authEv.push('Mint authority revoked.');
    if (p.freezeAuthority) { authRisk += 35; authEv.push('Freeze authority is still active — token accounts can be frozen.'); }
    else authEv.push('Freeze authority revoked.');
    if (p.isHoneypot === null || p.isHoneypot === undefined) authEv.push('Honeypot status unknown to the API — not treated as safe.');
  } else authEv.push('Authority status unavailable from the API.');
  factors.push(factor('authorities', 'Mint / freeze authority', 20, authRisk, authEv));

  // 5 — Trading pattern: manufactured volume and one-sided flow.
  const tx = top?.tx24h || {};
  const flowEv = []; let flowRisk = null;
  if (tx.buys != null && tx.sells != null && tx.buys + tx.sells > 0) {
    const buyShare = tx.buys / (tx.buys + tx.sells);
    const traders = (tx.buyers || 0) + (tx.sellers || 0);
    const txPerTrader = traders > 0 ? (tx.buys + tx.sells) / traders : null;
    const volLiq = top.reserveUsd && top.volume24hUsd ? top.volume24hUsd / top.reserveUsd : null;
    flowRisk = ramp(Math.abs(buyShare - 0.5), [[0.05, 12], [0.15, 32], [0.3, 62], [0.45, 90]]);
    if (txPerTrader !== null) flowRisk = Math.max(flowRisk, ramp(txPerTrader, [[1.5, 10], [3, 35], [6, 65], [12, 90]]));
    if (volLiq !== null) flowRisk = Math.max(flowRisk, ramp(volLiq, [[0.5, 10], [2, 32], [5, 60], [12, 88]]));
    flowEv.push(`24h flow on deepest pool: ${tx.buys.toLocaleString('en-US')} buys / ${tx.sells.toLocaleString('en-US')} sells (${Math.round(buyShare * 100)}% buys).`);
    if (txPerTrader !== null) flowEv.push(`${txPerTrader.toFixed(1)} trades per unique trader — ${txPerTrader > 6 ? 'consistent with wash/bot churn.' : 'within normal retail range.'}`);
    if (volLiq !== null) flowEv.push(`24h volume is ${volLiq.toFixed(1)}x pool reserve${volLiq > 5 ? ' — volume far beyond what the liquidity can honestly support.' : '.'}`);
  } else flowEv.push('No 24h transaction breakdown returned for the deepest pool.');
  factors.push(factor('flow', 'Trading pattern', 15, flowRisk, flowEv));

  // 6 — Price path: drawdown and vertical moves from hourly OHLCV.
  const closes = (p.ohlcv || []).map((c) => c.c).filter((c) => c > 0);
  let priceRisk = null; const priceEv = [];
  if (closes.length >= 4) {
    const hi = Math.max(...closes); const last = closes[closes.length - 1];
    const drawdown = (1 - last / hi) * 100;
    let maxJump = 0;
    for (let i = 1; i < closes.length; i++) maxJump = Math.max(maxJump, Math.abs(closes[i] / closes[i - 1] - 1) * 100);
    priceRisk = Math.max(
      ramp(drawdown, [[5, 10], [20, 35], [45, 65], [70, 88], [90, 97]]),
      ramp(maxJump, [[5, 10], [15, 38], [35, 68], [80, 92]]));
    priceEv.push(`Down ${drawdown.toFixed(0)}% from the ${closes.length}h high; largest 1h move ${maxJump.toFixed(0)}%.`);
    if (top?.priceChange24hPct != null) priceEv.push(`24h price change: ${top.priceChange24hPct > 0 ? '+' : ''}${top.priceChange24hPct.toFixed(1)}%.`);
  } else priceEv.push('Not enough OHLCV history to judge the price path.');
  factors.push(factor('price', 'Price path', 10, priceRisk, priceEv));

  const totalWeight = factors.reduce((s, f) => s + f.weight, 0);
  let score = Math.round(factors.reduce((s, f) => s + f.risk * f.weight, 0) / totalWeight);
  if (p.isHoneypot) score = Math.max(score, 95);

  const verdict = score >= 65
    ? { key: 'avoid', label: 'Avoid', line: 'Structural rug setup. The evidence below is why.' }
    : score >= 38
      ? { key: 'caution', label: 'Caution', line: 'Tradable only with eyes open and size you can lose.' }
      : { key: 'clean', label: 'Relatively clean', line: 'No major structural red flags found. That is not a buy signal.' };

  const worst = [...factors].sort((a, b) => b.risk - a.risk).slice(0, 2);
  const narrative = [
    `${p.name} (${p.symbol}) scores ${score}/100 rug risk — verdict: ${verdict.label}.`,
    `Biggest concerns: ${worst.map((f) => `${f.label.toLowerCase()} (${f.risk}/100)`).join(' and ')}.`,
    'This screens structure, not destiny: it cannot predict price, and clean scores have rugged before. Use it to skip bad setups, not to chase good ones.',
  ].join(' ');

  return { score, verdict, factors, narrative };
}
