import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motionScore, ema } from "../vision/motion";
import { judgeMovement } from "../api/judge";

// Centralized time source for sampling and scheduling.
function nowMs() {
  return performance.now();
}

// Orchestrate game phases, motion sampling, and judge calls.
export function useGameLoop({
  videoRef,
  canvasRef,
  sampleFps = 10,
  greenMs = 2200,
  redMs = 1600,
  randomJitterMs = 800,
}) {
  const [phase, setPhase] = useState("IDLE"); // IDLE | GREEN | RED | ELIMINATED
  const [score, setScore] = useState(0);
  const [scoreEma, setScoreEma] = useState(0);
  const [threshold, setThreshold] = useState(0.04);
  const [calibrating, setCalibrating] = useState(false);
  const [baseline, setBaseline] = useState({ mean: 0.02, std: 0.005 });
  const [judgeResult, setJudgeResult] = useState(null);
  const [judging, setJudging] = useState(false);

  const prevFrameRef = useRef(null);
  const lastTickRef = useRef(0);
  const redViolationFramesRef = useRef(0);
  const freezeDataUrlRef = useRef(null);
  const judgeTriggeredRef = useRef(false);
  const calibrationSamplesRef = useRef([]);

  const cfg = useMemo(
    () => ({
      sampleIntervalMs: 1000 / Math.max(1, sampleFps),
      greenMs,
      redMs,
      randomJitterMs,
    }),
    [sampleFps, greenMs, redMs, randomJitterMs]
  );

  // Draw the current video frame into canvas and return RGBA pixels.
  const grabFrame = useCallback(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return null;

    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const w = canvas.width,
      h = canvas.height;

    ctx.drawImage(video, 0, 0, w, h);
    const img = ctx.getImageData(0, 0, w, h);
    return img.data;
  }, [videoRef, canvasRef]);

  // Snapshot the current canvas as a JPEG data URL for UI display.
  const freezeFrame = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    return canvas.toDataURL("image/jpeg", 0.85);
  }, [canvasRef]);

  // Ask the server-side judge to evaluate movement between two frames.
  async function callJudge(beforeUrl, afterUrl) {
    if (!beforeUrl || !afterUrl) {
      setJudging(false);
      setJudgeResult({ error: "Frame capture failed" });
      return;
    }
    setJudging(true);
    setJudgeResult(null);
    try {
      const res = await judgeMovement({
        beforeJpegDataUrl: beforeUrl,
        afterJpegDataUrl: afterUrl,
      });
      setJudgeResult(res);
    } catch (e) {
      console.error("Judge failed:", e);
      setJudgeResult({ error: "Judge unavailable" });
    } finally {
      setJudging(false);
    }
  }

  // Phase scheduler: GREEN <-> RED with jitter so timing feels less robotic
  useEffect(() => {
    if (phase !== "GREEN" && phase !== "RED") return;

    const jitter = Math.floor(Math.random() * cfg.randomJitterMs);
    const duration = (phase === "GREEN" ? cfg.greenMs : cfg.redMs) + jitter;

    const t = setTimeout(() => {
      setPhase((p) => (p === "GREEN" ? "RED" : "GREEN"));
      redViolationFramesRef.current = 0;
    }, duration);

    return () => clearTimeout(t);
  }, [phase, cfg]);

  // Sampling loop: throttled rAF → grab pixels → compute motion → update EMA → enforce RED rule
  useEffect(() => {
    if (phase !== "GREEN" && phase !== "RED" && !calibrating) return;

    let raf = 0;

    // rAF callback that performs one sampling tick.
    const loop = () => {
      raf = requestAnimationFrame(loop);

      const t = nowMs();
      if (t - lastTickRef.current < cfg.sampleIntervalMs) return;
      lastTickRef.current = t;

      const canvas = canvasRef.current;
      if (!canvas) return;

      const curr = grabFrame();
      const prev = prevFrameRef.current;
      prevFrameRef.current = curr;
      if (!curr || !prev) return;

      const s = motionScore(prev, curr, canvas.width, canvas.height, 8);
      setScore(s);

      setScoreEma((prevE) => {
        const nextE = ema(s, prevE, 0.2);

        if (calibrating) {
          calibrationSamplesRef.current.push(nextE);
        }

        if (phase === "RED") {
          if (nextE > threshold) redViolationFramesRef.current += 1;
          else redViolationFramesRef.current = Math.max(0, redViolationFramesRef.current - 1);

          if (redViolationFramesRef.current >= 3 && !judgeTriggeredRef.current) {
            judgeTriggeredRef.current = true;
            // Capture 'after' frame at moment of violation.
            const after = freezeFrame();
            freezeDataUrlRef.current = after;

            // Note: Server expects two frames. For now, we use the same frame for simplicity.
            setPhase("ELIMINATED");
            callJudge(after, after);
          }
        }

        return nextE;
      });
    };

    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [phase, threshold, cfg, videoRef, canvasRef, calibrating, grabFrame, freezeFrame]);

  /**
   * calibrate(ms)
   * Measures the “ambient motion noise floor” while the user stays still,
   * then sets threshold ≈ mean + 3σ (robust starting point).
   */
  async function calibrate(ms = 2000) {
    if (phase !== "IDLE") reset();
    setCalibrating(true);
    calibrationSamplesRef.current = [];
    
    await new Promise((r) => setTimeout(r, ms));

    const samples = calibrationSamplesRef.current;
    const mean = samples.reduce((a, b) => a + b, 0) / Math.max(1, samples.length);
    const var_ = samples.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, samples.length);
    const std = Math.sqrt(var_);

    setBaseline({ mean, std });
    const auto = Math.max(0.02, mean + 3 * std);
    setThreshold(auto);
    setCalibrating(false);
  }

  // Start a new round and clear any prior judge state.
  function start() {
    setJudgeResult(null);
    freezeDataUrlRef.current = null;
    prevFrameRef.current = null;
    redViolationFramesRef.current = 0;
    judgeTriggeredRef.current = false;
    setPhase("GREEN");
  }

  // Reset to idle defaults and clear transient refs.
  function reset() {
    setJudging(false);
    setJudgeResult(null);
    freezeDataUrlRef.current = null;
    prevFrameRef.current = null;
    redViolationFramesRef.current = 0;
    judgeTriggeredRef.current = false;
    setScore(0);
    setScoreEma(0);
    setPhase("IDLE");
  }

  // Provide the current freeze-frame snapshot for the UI.
  function getFreezeFrame() {
    return freezeDataUrlRef.current;
  }

  return {
    phase,
    score,
    scoreEma,
    threshold,
    setThreshold,
    calibrating,
    baseline,
    calibrate,
    start,
    reset,
    judging,
    judgeResult,
    getFreezeFrame,
  };
}
