// Tailsniff — AI due-diligence agent for Solana long-tail tokens.
// Plain Node, zero dependencies. Data core: CoinGecko API (onchain endpoints).
// Without COINGECKO_API_KEY it runs in clearly-labeled sample-data mode.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hasKey, fetchTokenProfile, searchTokens } from './lib/coingecko.mjs';
import { sampleProfile, sampleSearch, SAMPLE_TOKENS } from './lib/sample.mjs';
import { scoreProfile } from './lib/score.mjs';
import { llmNarrative } from './lib/narrative.mjs';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const PORT = Number(process.env.PORT || 4173);
const MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png' };

const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
};

async function analyze(mint) {
  const profile = hasKey() ? await fetchTokenProfile(mint) : sampleProfile(mint);
  const report = scoreProfile(profile);
  const llm = await llmNarrative(profile, report);
  return { profile, ...report, narrative: llm || report.narrative, narrativeSource: llm ? 'groq' : 'template' };
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/api/health') {
      return json(res, 200, { ok: true, mode: hasKey() ? 'live' : 'sample' });
    }
    if (url.pathname === '/api/examples') {
      return json(res, 200, SAMPLE_TOKENS.map((t) => ({ mint: t.mint, name: t.name, symbol: t.symbol })));
    }
    if (url.pathname === '/api/analyze') {
      const mint = (url.searchParams.get('mint') || '').trim();
      if (!MINT_RE.test(mint)) return json(res, 400, { error: 'That does not look like a Solana mint address (base58, 32-44 chars).' });
      return json(res, 200, await analyze(mint));
    }
    if (url.pathname === '/api/search') {
      const q = (url.searchParams.get('q') || '').trim();
      if (q.length < 2) return json(res, 200, []);
      return json(res, 200, hasKey() ? await searchTokens(q) : sampleSearch(q));
    }
    // Static files from public/ only.
    const rel = url.pathname === '/' ? 'index.html' : normalize(url.pathname).replace(/^\/+/, '');
    if (rel.startsWith('..')) return json(res, 403, { error: 'forbidden' });
    const file = join(ROOT, 'public', rel);
    const body = await readFile(file).catch(() => null);
    if (!body) return json(res, 404, { error: 'not found' });
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' });
    return res.end(body);
  } catch (err) {
    console.error(err.message);
    return json(res, 502, { error: `Upstream data failed: ${err.message}` });
  }
});

server.listen(PORT, () => {
  console.log(`Tailsniff on http://localhost:${PORT} — mode: ${hasKey() ? 'LIVE (CoinGecko)' : 'SAMPLE DATA (set COINGECKO_API_KEY for live)'}`);
});
