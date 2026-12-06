'use strict';

/** Google Gemini (generateContent REST API). The key is sent as a header, never in the URL. */
async function complete(
  { system, user },
  { baseUrl, model, apiKey, timeoutMs, fetchImpl = fetch }
) {
  const res = await fetchImpl(`${baseUrl}/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      generationConfig: { temperature: 0.2, responseMimeType: 'application/json' },
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok)
    throw Object.assign(new Error(`Gemini responded with ${res.status}`), { status: res.status });
  const data = await res.json();
  const parts = data?.candidates?.[0]?.content?.parts || [];
  return parts.map((p) => p.text || '').join('');
}

module.exports = { complete };
