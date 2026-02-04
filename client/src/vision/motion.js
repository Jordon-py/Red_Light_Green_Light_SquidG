/**
 * motion.js — CPU-frugal “motion energy” estimator via frame differencing.
 *
 * Mental model:
 * - A webcam frame is just an RGBA pixel grid.
 * - Motion ≈ “how much pixels changed between the previous frame and the current frame”.
 * - We compute a *normalized luminance delta* (0..1) by sampling pixels with a stride to stay fast.
 *
 * Why luminance?
 * - Luminance is a perceptual brightness proxy; it’s often a better motion signal than raw RGB deltas.
 *
 * Why stride sampling?
 * - Full-resolution diffing every frame is expensive. Stride sampling is a practical approximation:
 *   you trade tiny accuracy for huge speed wins (critical for real-time UI responsiveness).
 *
 * Exports:
 * - motionScore(prev, curr, width, height, stride): 0..1 normalized mean absolute luma delta
 * - ema(next, prevEma, alpha): exponential moving average for temporal smoothing / noise suppression
 *
 * Dependencies:
 * - None. Pure JS, no third-party libraries.
 */

// Compute a normalized luminance delta between two frames.
export function motionScore(prev, curr, width, height, stride = 8) {
  if (!prev || !curr) return 0;

  let sum = 0;
  let count = 0;

  for (let y = 0; y < height; y += stride) {
    for (let x = 0; x < width; x += stride) {
      const i = (y * width + x) * 4;

      const pr = prev[i], pg = prev[i + 1], pb = prev[i + 2];
      const cr = curr[i], cg = curr[i + 1], cb = curr[i + 2];

      const pL = 0.2126 * pr + 0.7152 * pg + 0.0722 * pb;
      const cL = 0.2126 * cr + 0.7152 * cg + 0.0722 * cb;

      sum += Math.abs(cL - pL);
      count++;
    }
  }

  return (sum / Math.max(1, count)) / 255;
}

// Smooth noisy signals with an exponential moving average.
export function ema(next, prevEma, alpha = 0.15) {
  return prevEma == null ? next : (alpha * next + (1 - alpha) * prevEma);
}
