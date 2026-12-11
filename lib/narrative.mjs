// Optional LLM narrative via Groq's free tier. The product is fully
// functional without it: the deterministic template narrative from
// lib/score.mjs is always the fallback, and the score itself never
// depends on the model — the model only rephrases evidence it is given.
const KEY = process.env.GROQ_API_KEY || '';
const MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';

export async function llmNarrative(profile, report) {
  if (!KEY) return null;
  const evidence = report.factors
    .map((f) => `- ${f.label}: risk ${f.risk}/100. ${f.evidence.join(' ')}`)
    .join('\n');
  try {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json' },
      signal: AbortSignal.timeout(12000),
      body: JSON.stringify({
        model: MODEL,
        temperature: 0.3,
        max_tokens: 320,
        messages: [
          { role: 'system', content: 'You are a due-diligence agent for Solana long-tail tokens. Explain the risk evidence plainly in under 110 words. Never predict price, never give financial advice, never invent facts beyond the evidence. End by noting the score screens structure, not destiny.' },
          { role: 'user', content: `Token: ${profile.name} (${profile.symbol})\nRug-risk score: ${report.score}/100, verdict ${report.verdict.label}\nEvidence:\n${evidence}` },
        ],
      }),
    });
    if (!res.ok) return null;
    const j = await res.json();
    const text = j.choices?.[0]?.message?.content?.trim();
    return text && text.length > 40 ? text : null;
  } catch {
    return null;
  }
}
