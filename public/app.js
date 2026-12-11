const $ = (id) => document.getElementById(id);
const MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const fmtUsd = (v) => v == null ? '—'
  : v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M`
  : v >= 1e3 ? `$${(v / 1e3).toFixed(1)}k` : `$${Number(v).toFixed(2)}`;
const fmtPrice = (v) => v == null ? '—' : v >= 1 ? `$${v.toFixed(2)}` : `$${v.toPrecision(3)}`;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function init() {
  const health = await fetch('/api/health').then((r) => r.json()).catch(() => ({ mode: 'sample' }));
  const badge = $('modeBadge');
  if (health.mode === 'live') badge.textContent = '● LIVE · CoinGecko API';
  else { badge.textContent = '● SAMPLE DATA MODE — illustrative numbers, not live'; badge.classList.add('sample'); }

  const examples = await fetch('/api/examples').then((r) => r.json()).catch(() => []);
  $('examples').innerHTML = '<span>Try:</span>' + examples
    .map((e) => `<button type="button" class="chip" data-mint="${esc(e.mint)}">${esc(e.symbol)} · ${esc(e.name)}</button>`).join('');
  document.querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => {
    $('mintInput').value = c.dataset.mint;
    analyze(c.dataset.mint);
  }));

  // Deep link: ?mint=... auto-runs (used for screenshots / sharing).
  const mint = new URLSearchParams(location.search).get('mint');
  if (mint) { $('mintInput').value = mint; analyze(mint); }
}

let searchTimer;
$('mintInput').addEventListener('input', (e) => {
  clearTimeout(searchTimer);
  const q = e.target.value.trim();
  if (MINT_RE.test(q) || q.length < 2) { $('searchResults').hidden = true; return; }
  searchTimer = setTimeout(async () => {
    const rows = await fetch(`/api/search?q=${encodeURIComponent(q)}`).then((r) => r.json()).catch(() => []);
    const box = $('searchResults');
    if (!rows.length) { box.hidden = true; return; }
    box.innerHTML = rows.map((r) =>
      `<button type="button" data-mint="${esc(r.mint)}"><span>${esc(r.name)} <span class="r">${esc(r.symbol)}</span></span><span class="r">reserve ${fmtUsd(r.reserveUsd)}</span></button>`).join('');
    box.hidden = false;
    box.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      box.hidden = true; $('mintInput').value = b.dataset.mint; analyze(b.dataset.mint);
    }));
  }, 300);
});

$('analyzeForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = $('mintInput').value.trim();
  if (MINT_RE.test(v)) analyze(v);
  else showError('Paste a Solana mint address (base58, 32–44 chars), or pick a search result.');
});

function showError(msg) { const b = $('errorBox'); b.textContent = msg; b.hidden = !msg; }

async function analyze(mint) {
  showError('');
  $('searchResults').hidden = true;
  $('report').hidden = true;
  const working = $('working');
  working.hidden = false;
  const steps = [...working.querySelectorAll('[data-step]')];
  steps.forEach((s) => s.classList.remove('on'));
  steps.forEach((s, i) => setTimeout(() => s.classList.add('on'), i * 450));
  $('goBtn').disabled = true;
  try {
    const res = await fetch(`/api/analyze?mint=${encodeURIComponent(mint)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Analysis failed.');
    render(data);
  } catch (err) {
    showError(err.message);
  } finally {
    working.hidden = true;
    $('goBtn').disabled = false;
  }
}

function render(d) {
  const p = d.profile;
  $('tokenName').textContent = `${p.name} (${p.symbol})`;
  $('tokenMint').textContent = p.mint + (p.source === 'sample' ? '  ·  SAMPLE DATA' : '');
  const stats = [
    ['Price', fmtPrice(p.priceUsd)],
    ['Market cap', fmtUsd(p.marketCapUsd ?? p.fdvUsd)],
    ['24h volume', fmtUsd(p.volume24hUsd)],
    ['Holders', p.holdersCount == null ? '—' : p.holdersCount.toLocaleString('en-US')],
    ['Top-10 share', p.top10Pct == null ? '—' : `${p.top10Pct.toFixed(1)}%`],
  ];
  $('statRow').innerHTML = stats.map(([k, v]) => `<div class="stat"><b>${esc(v)}</b><span>${esc(k)}</span></div>`).join('');

  $('scoreNum').textContent = d.score;
  const arc = $('gaugeArc');
  arc.style.stroke = d.score >= 65 ? '#ff5a4e' : d.score >= 38 ? '#ffb224' : '#3ddc84';
  requestAnimationFrame(() => { arc.style.strokeDashoffset = String(267 * (1 - d.score / 100)); });
  const stamp = $('verdictStamp');
  stamp.textContent = d.verdict.label;
  stamp.className = `stamp ${d.verdict.key}`;
  $('verdictLine').textContent = d.verdict.line;
  $('narrative').innerHTML = `${esc(d.narrative)}<span class="src">narrative: ${d.narrativeSource === 'groq' ? 'Groq LLM over deterministic evidence' : 'deterministic template'} · score is always computed from data, never by the model</span>`;

  $('factors').innerHTML = d.factors.map((f) => `
    <article class="factor">
      <header><h4>${esc(f.label)}</h4><span class="risk st-${f.status}">${f.risk}</span></header>
      <div class="bar"><i class="bg-${f.status}" style="width:${f.risk}%"></i></div>
      <ul>${f.evidence.map((e) => `<li>${esc(e)}</li>`).join('')}</ul>
      <div class="w">weight ${f.weight}%${f.status === 'unknown' ? ' · data unavailable, scored neutral' : ''}</div>
    </article>`).join('');

  drawSpark(p.ohlcv || []);
  $('pools').innerHTML = (p.pools || []).map((pool) => `
    <div class="pool"><span>${esc(pool.name)} <span class="dim">${esc(pool.dex || '')}</span></span>
    <span>reserve ${fmtUsd(pool.reserveUsd)}</span><span>vol 24h ${fmtUsd(pool.volume24hUsd)}</span>
    <span class="dim">since ${pool.createdAt ? new Date(pool.createdAt).toISOString().slice(0, 10) : '—'}</span></div>`).join('')
    || '<div class="pool">No pools returned.</div>';

  $('report').hidden = false;
  $('report').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function drawSpark(ohlcv) {
  const cv = $('spark'); const ctx = cv.getContext('2d');
  const W = cv.width; const H = cv.height; const pad = 24;
  ctx.clearRect(0, 0, W, H);
  const closes = ohlcv.map((c) => c.c).filter((c) => c > 0);
  if (closes.length < 2) {
    ctx.fillStyle = '#9aa3ad'; ctx.font = '20px monospace';
    ctx.fillText('Not enough price history yet.', pad, H / 2);
    return;
  }
  const min = Math.min(...closes); const max = Math.max(...closes);
  const x = (i) => pad + (i / (closes.length - 1)) * (W - pad * 2);
  const y = (v) => H - pad - ((v - min) / (max - min || 1)) * (H - pad * 2);
  ctx.beginPath();
  closes.forEach((v, i) => (i ? ctx.lineTo(x(i), y(v)) : ctx.moveTo(x(i), y(v))));
  ctx.strokeStyle = '#ffb224'; ctx.lineWidth = 3; ctx.stroke();
  ctx.lineTo(x(closes.length - 1), H - pad); ctx.lineTo(x(0), H - pad); ctx.closePath();
  ctx.fillStyle = 'rgba(255,178,36,.12)'; ctx.fill();
  ctx.fillStyle = '#9aa3ad'; ctx.font = '15px monospace';
  ctx.fillText(fmtPrice(max), pad, 20);
  ctx.fillText(fmtPrice(min), pad, H - 6);
}

init();
