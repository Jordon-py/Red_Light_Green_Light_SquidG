 /*
 * App.jsx — The UI shell that binds camera input → canvas rendering → game loop state.
 *
 * Key browser APIs used:
 * - navigator.mediaDevices.getUserMedia(): grants webcam stream (WebRTC capture)
 * - <video>: acts as a live frame source (we keep it hidden)
 * - <canvas>: the “analysis surface” where we draw and read pixels
 *
 * Why draw video into canvas?
 * - Canvas gives you direct pixel access via getImageData(), enabling deterministic motion analysis.
 *
 * Dependencies:
 * - React (hooks)
 * - useGameLoop() (our orchestrator hook)
 * - Basic CSS overlay styling
 */

import { useEffect, useRef, useState } from "react";
import { useGameLoop } from "./game/useGameLoop";
import "./styles.css";

// Bind webcam input to the canvas-driven game loop UI.
export default function App() {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);

  const [camReady, setCamReady] = useState(false);

  const {
    phase,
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
  } = useGameLoop({ videoRef, canvasRef });

  useEffect(() => {
    // Mount/unmount lifecycle: start the camera stream and stop it on cleanup.
    let stream;
    let cancelled = false;

    const videoElement = videoRef.current;

    // Request camera access and wire the stream to the hidden video element.
    async function initCam() {
      stream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: false,
      });

      if (cancelled) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      if (!videoElement) return;
      videoElement.srcObject = stream;
      await videoElement.play();
      if (!cancelled) setCamReady(true);
    }

    initCam().catch((err) => {
      if (!cancelled) console.error("Camera init failed:", err);
    });

    return () => {
      cancelled = true;
      const currentStream = videoElement?.srcObject;
      const tracks =
        currentStream && typeof currentStream.getTracks === "function"
          ? currentStream.getTracks()
          : stream?.getTracks?.() || [];
      tracks.forEach((track) => track.stop());
    };
  }, []);

  return (
    <div className="wrap">
      <h1>Red Light / Green Light</h1>

      <div className="stage">
        <video ref={videoRef} className="video" playsInline muted />
        <canvas ref={canvasRef} className="canvas" width={480} height={360} />
        <div className={`overlay ${phase.toLowerCase()}`}>
          <div className="phase">{phase}</div>
          <div className="hud">
            <div>motion(ema): {scoreEma.toFixed(4)}</div>
            <div>threshold: {threshold.toFixed(4)}</div>
            <div>
              baseline μ/σ: {baseline.mean.toFixed(4)} / {baseline.std.toFixed(4)}
            </div>
          </div>
        </div>
      </div>

      {phase === "ELIMINATED" && (
        <div className="verdict-container">
          <div className="freeze">
            <h2>Violation detected</h2>
            <img alt="freeze" src={getFreezeFrame() || ""} />
          </div>

          <div className="judge-panel">
            <h3>AI Referee Adjudication</h3>
            {judging && (
              <div className="judging-status">
                <span className="spinner"></span> Consulting VLM Referee...
              </div>
            )}
            {judgeResult && !judging && (
              <div className={`judge-card ${judgeResult.moved ? "moved" : "still"}`}>
                {judgeResult.error ? (
                  <p className="error">Referee Error: {judgeResult.error}</p>
                ) : (
                  <>
                    <div className="verdict-header">
                      <strong>Verdict: {judgeResult.moved ? "MOVED" : "STAYED STILL"}</strong>
                      <span className="confidence">Confidence: {(judgeResult.confidence * 100).toFixed(0)}%</span>
                    </div>
                    <p className="explanation">{judgeResult.explanation}</p>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      <div className="controls">
        <button disabled={!camReady || calibrating} onClick={start}>
          Start
        </button>
        <button disabled={!camReady || calibrating} onClick={() => calibrate(2000)}>
          {calibrating ? "Calibrating..." : "Calibrate"}
        </button>
        <button onClick={reset}>Reset</button>

        <label>
          Sensitivity
          <input
            type="range"
            min="0.01"
            max="0.20"
            step="0.002"
            value={threshold}
            onChange={(e) => setThreshold(Number(e.target.value))}
          />
        </label>
      </div>

      <p className="note">
        Tip: hit <b>Calibrate</b> while you’re still, then start. The game uses consecutive
        RED frames above threshold to avoid false positives.
      </p>
    </div>
  );
}
