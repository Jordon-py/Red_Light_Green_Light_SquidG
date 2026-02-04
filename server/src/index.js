/**
 * index.js — Lightweight HTTP façade for VLM “referee adjudication”.
 *
 * Why a server at all?
 * - The browser should not talk to Ollama directly in most architectures.
 * - This server becomes the policy gate:
 *   - validates inputs
 *   - constrains payload size
 *   - centralizes prompting
 *   - prevents accidental per-frame inference storms
 *
 * Libraries:
 * - express: ergonomic HTTP server routing
 * - cors: allow the Vite dev origin to call this API
 * - zod: schema validation (fail fast, explain clearly)
 *
 * Endpoints:
 * - GET  /api/health → quick liveness check
 * - POST /api/judge  → sends two images to Qwen3-VL and returns a strict JSON verdict
 */

import express from "express";
import cors from "cors";
import { z } from "zod";
import { qwenJudgeMovement } from "./ollama/qwenJudge.js";

const app = express();
app.use(cors({ origin: ["http://localhost:5173"] }));
app.use(express.json({ limit: "8mb" }));

app.get("/api/health", (_req, res) => {
  // Lightweight liveness probe for dev tools and uptime checks.
  res.json({ ok: true });
});

const dataUrlSchema = z
  .string()
  .min(50)
  .refine((value) => value.startsWith("data:image/") && value.includes(";base64,"), {
    message: "Expected a base64 image data URL.",
  });

const JudgeReq = z.object({
  beforeJpegDataUrl: dataUrlSchema,
  afterJpegDataUrl: dataUrlSchema,
});

app.post("/api/judge", async (req, res) => {
  try {
    // Validate the request payload before contacting the model.
    const body = JudgeReq.parse(req.body);
    const out = await qwenJudgeMovement(body);
    res.json(out);
  } catch (e) {
    const isBadRequest = e instanceof z.ZodError || e?.message === "Invalid data URL";
    const status = isBadRequest ? 400 : 502;
    res.status(status).json({ error: e?.message || (isBadRequest ? "Bad request" : "Upstream error") });
  }
});

const PORT = process.env.PORT || 8080;
app.listen(PORT, () => console.log(`server on http://localhost:${PORT}`));
