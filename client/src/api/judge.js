/**
 * judge.js — A tiny client-side HTTP adapter for “referee appeals”.
 *
 * Philosophy:
 * - Keep network logic out of UI components.
 * - Make error handling explicit and debuggable.
 *
 * When to use:
 * - ONLY on borderline cases (near the threshold) or on-demand “appeal” actions.
 * - Do NOT call this per-frame. Vision-language inference is not a real-time loop primitive.
 *
 * Dependencies:
 * - Native fetch() (browser)
 * - Your server exposes POST /api/judge on port 8080
 */

// Send a motion-judge request to the server and normalize error handling.
export async function judgeMovement({ beforeJpegDataUrl, afterJpegDataUrl }) {
  const res = await fetch("http://localhost:8080/api/judge", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ beforeJpegDataUrl, afterJpegDataUrl }),
  });

  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`Bad JSON: ${text.slice(0, 200)}`);
  }

  if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
  return data; // { moved, confidence, explanation }
}
