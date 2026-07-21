function requireKey(key, provider) {
  if (!key) throw new Error(`${provider} is not configured. Add its key to your environment before running agent mode.`);
}

async function requestJson(fetchImpl, url, options) {
  let response;
  try {
    response = await fetchImpl(url, options);
  } catch (error) {
    const detail = error?.cause?.code ? ` (${error.cause.code})` : "";
    throw new Error(`Could not reach ${new URL(url).host}${detail}. Check your internet connection, provider status, and firewall settings.`);
  }

  const body = await response.text();
  let data;
  try {
    data = body ? JSON.parse(body) : {};
  } catch {
    throw new Error(`Provider returned an invalid JSON response (${response.status}).`);
  }

  if (!response.ok) throw new Error(data?.error?.message ?? `Provider request failed (${response.status})`);
  return data;
}

function responseText(data) {
  if (typeof data.output_text === "string" && data.output_text.trim()) return data.output_text;
  return (data.output ?? [])
    .flatMap((item) => item.content ?? [])
    .filter((part) => part.type === "output_text" || typeof part.text === "string")
    .map((part) => typeof part.text === "string" ? part.text : "")
    .join("\n")
    .trim();
}

export async function askMercury({ prompt, apiKey = process.env.INCEPTION_API_KEY, fetchImpl = fetch }) {
  requireKey(apiKey, "Mercury / Inception");
  const data = await requestJson(fetchImpl, "https://api.inceptionlabs.ai/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ model: "mercury-2", reasoning_effort: "medium", temperature: 0.2, messages: [{ role: "user", content: prompt }] })
  });
  return {
    provider: "mercury-2",
    text: data.choices?.[0]?.message?.content ?? "",
    usage: { inputTokens: data.usage?.prompt_tokens ?? 0, outputTokens: data.usage?.completion_tokens ?? 0 }
  };
}

export async function askGpt56({ prompt, apiKey = process.env.OPENAI_API_KEY, fetchImpl = fetch }) {
  requireKey(apiKey, "OpenAI");
  const data = await requestJson(fetchImpl, "https://api.openai.com/v1/responses", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: "gpt-5.6-sol",
      reasoning: { effort: "high" },
      instructions: "You are VibeThrift's final coding agent. Make evidence-backed plans. Do not invent files, APIs, or test results.",
      input: prompt
    })
  });
  return {
    provider: "gpt-5.6-sol",
    text: responseText(data),
    usage: { inputTokens: data.usage?.input_tokens ?? 0, outputTokens: data.usage?.output_tokens ?? 0 }
  };
}
