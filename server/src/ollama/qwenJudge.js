/**
 * qwenJudge.js — Opinionated Ollama client for Qwen3-VL “motion referee” decisions.
 *
 * What it does:
 * - Converts browser data URLs ("data:image/jpeg;base64,...") into raw base64 strings
 * - Calls Ollama’s local /api/chat endpoint with:
 *   - a system-like instruction prompt (strict + unambiguous)
 *   - two images (before/after)
 * - Enforces a *machine-parseable* contract via Zod:
 *   { moved: boolean, confidence: 0..1, explanation: string }
 *
 * Why strict JSON-only?
 * - Freeform text is ambiguous and brittle.
 * - A game needs deterministic downstream behavior; JSON is the safest interface boundary.
 *
 * Safety/robustness guardrails:
 * - JSON parsing with explicit failure messages
 * - Zod schema validation to reject malformed outputs
 * - Env var model selection (OLLAMA_MODEL) without code edits
 *
 * Runtime dependency:
 * - Local Ollama daemon reachable at http://localhost:11434
 * - Qwen3-VL pulled (e.g., ollama run qwen3-vl:8b)
 */

import { z } from "zod";

const JudgeOut = z.object({
  moved: z.boolean(),
  confidence: z.number().min(0).max(1),
  explanation: z.string().min(1),
});

const DATA_URL_RE = /^data:image\/[a-zA-Z0-9.+-]+;base64,(.+)$/;
const REQUEST_TIMEOUT_MS = 20000;

// Extract raw base64 payload from a data URL while enforcing a basic format check.
function dataUrlToBase64(dataUrl) {
  const match = DATA_URL_RE.exec(dataUrl);
  if (!match) throw new Error("Invalid data URL");
  return match[1];
}

// Best-effort extraction when the model wraps JSON in prose or code fences.
function extractJsonObject(text) {
  if (!text) return null;
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = (fenced ? fenced[1] : text).trim();
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  return candidate.slice(start, end + 1);
}

// Parse strict JSON first, then fall back to the first JSON object in the response.
function parseModelJson(content) {
  try {
    return JSON.parse(content);
  } catch {
    const extracted = extractJsonObject(content);
    if (!extracted) throw new Error("Model did not return JSON");
    return JSON.parse(extracted);
  }
}

// Call the Ollama chat API and validate the model's JSON verdict.
export async function qwenJudgeMovement({ beforeJpegDataUrl, afterJpegDataUrl }) {
  const model = process.env.OLLAMA_MODEL || "qwen3-vl:8b";

  const prompt = `You are a strict motion referee for a Red Light / Green Light game.
Compare the BEFORE and AFTER frames.
Return JSON only with:
{"moved": boolean, "confidence": number 0..1, "explanation": string}
Rule: If any visible body movement occurred (head/arms/torso/legs), moved=true.
Ignore tiny camera noise or compression artifacts.`;

  const payload = {
    model,
    messages: [
      {
        role: "user",
        content: prompt,
        images: [
          dataUrlToBase64(beforeJpegDataUrl),
          dataUrlToBase64(afterJpegDataUrl),
        ],
      },
    ],
    stream: false,
  };

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let r;
  try {
    r = await fetch("http://localhost:11434/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch (err) {
    if (err?.name === "AbortError") throw new Error("Ollama request timed out");
    throw new Error("Failed to reach Ollama");
  } finally {
    clearTimeout(timeoutId);
  }

  const responseText = await r.text();
  let raw = null;
  try {
    raw = JSON.parse(responseText);
  } catch {
    raw = null;
  }

  if (!r.ok) {
    const message = raw?.error || responseText || `Ollama error ${r.status}`;
    throw new Error(message);
  }

  if (!raw) {
    throw new Error(`Ollama response was not JSON: ${responseText.slice(0, 200)}`);
  }

  const content = raw?.message?.content ?? "";

  let parsed;
  try {
    parsed = parseModelJson(content);
  } catch {
    throw new Error(`Model did not return JSON: ${content.slice(0, 200)}`);
  }

  return JudgeOut.parse(parsed);
}
