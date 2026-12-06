'use strict';

/** Any OpenAI-compatible chat completions API (Groq, Ollama, OpenRouter, ...). */
async function complete(
  { system, user },
  { baseUrl, model, apiKey, timeoutMs, fetchImpl = fetch }
) {
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const res = await fetchImpl(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model,
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok)
    throw Object.assign(new Error(`AI service responded with ${res.status}`), {
      status: res.status,
    });
  const data = await res.json();
  return data?.choices?.[0]?.message?.content || '';
}

module.exports = { complete };
