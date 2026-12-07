// Pixel-art market trace for the landing hero: a low-resolution canvas (280×176) stretched with
// image-rendering: pixelated, so every mark stays on the same chunky grid. The equity curve is drawn
// in #16FF93, the area under it is a flickering glyph mound (an adaptation of the supplied glyph-mound
// effect, with no voice UI), and liquidations are the only red marks on the panel.
import { useEffect, useRef, useState } from "react";

export type MarketSignal = "idle" | "typing" | "valid";

const W = 280;
const H = 176;
const TOP = 16;
const BOTTOM = 150;
const CURVE_TOP = 20;
const CURVE_SPAN = 126;
const GREEN = "#16FF93";
const RED = "#FF5D73";
const INTRO_MS = 1500;

const fract = (n: number) => n - Math.floor(n);
const hash = (x: number, y: number, z = 0) =>
  fract(Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453);
const wrap = (v: number, max: number) => ((v % max) + max) % max;
const easeOut = (p: number) => 1 - (1 - p) ** 3;

// One slow random walk of candles, drawn dim behind the bright equity curve.
const CANDLES = (() => {
  let price = 0.5;
  return Array.from({ length: 70 }, (_, i) => {
    const open = price;
    price = Math.min(0.92, Math.max(0.08, price + (hash(i, 7) - 0.48) * 0.12));
    const close = price;
    return {
      open,
      close,
      high: Math.min(1, Math.max(open, close) + hash(i, 13) * 0.05),
      low: Math.max(0, Math.min(open, close) - hash(i, 21) * 0.05),
    };
  });
})();

const candleY = (v: number) => 30 + (1 - v) * 108;

/** Static dither points across the field, computed once instead of every frame. */
const DITHER: Array<[number, number]> = (() => {
  const pts: Array<[number, number]> = [];
  for (let x = 2; x < W; x += 4) {
    for (let y = 2; y < H; y += 4) {
      if (hash(x, y, 1) > 0.82) pts.push([x, y]);
    }
  }
  return pts;
})();

/** Equity curve in canvas coordinates. Time moves the ripples, never the trend. */
function curveY(x: number, t: number) {
  const s = x / W;
  const trend = 0.74 - 0.46 * s;
  const wave =
    0.05 * Math.sin(s * 7.3 + t * 0.55) +
    0.026 * Math.sin(s * 17.7 - t * 0.9) +
    0.012 * Math.sin(s * 33 + t * 1.7);
  // Two liquidations: sharp drawdowns that the curve climbs back from.
  const dip =
    0.17 * Math.exp(-(((s - 0.33) / 0.018) ** 2)) +
    0.13 * Math.exp(-(((s - 0.71) / 0.02) ** 2));
  return CURVE_TOP + (trend + wave + dip) * CURVE_SPAN;
}

const LIQUIDATIONS = [0.33, 0.71];

export function PixelMarket({ signal }: { signal: MarketSignal }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const signalRef = useRef(signal);
  const drawRef = useRef<() => void>(() => {});
  signalRef.current = signal;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reduced = mq.matches;
    let t = 2.4;
    let intro = reduced ? 1 : 0;
    const startedAt = performance.now();
    let raf = 0;
    let visible = true;
    let last = performance.now();

    const draw = () => {
      const sig = signalRef.current;
      const live = sig === "valid";
      const scanning = sig === "typing";
      const boost = live ? 1.5 : scanning ? 1.16 : 1;
      const reveal = reduced ? 1 : easeOut(intro);
      const revealX = reveal * W;
      const limit = Math.floor(revealX);
      // The curve is sampled once per frame and shared by every layer below.
      const curve = Array.from({ length: W }, (_, cx) => curveY(cx, t));

      // Transparent, not a panel: the trace sits directly on the page.
      ctx.clearRect(0, 0, W, H);

      // Faint pixel dither across the whole field (precomputed points).
      ctx.fillStyle = "rgba(22,255,147,0.045)";
      for (const [dx0, dy0] of DITHER) ctx.fillRect(dx0, dy0, 1, 1);

      // Dust motes drifting up through the field.
      for (let i = 0; i < 24; i++) {
        const dx = Math.round(wrap(hash(i, 1) * W + t * (3 + hash(i, 4) * 4), W));
        const dy = Math.round(wrap(hash(i, 2) * H - t * (2 + hash(i, 5) * 3), H));
        const a = (0.04 + hash(i, 3) * 0.1) * (live ? 1.4 : 1);
        ctx.fillStyle = `rgba(22,255,147,${a.toFixed(3)})`;
        ctx.fillRect(dx, dy, 1, 1);
      }

      // Grid, kept almost invisible so the curve owns the contrast.
      ctx.fillStyle = "rgba(255,255,255,0.028)";
      for (let y = TOP + 18; y < BOTTOM; y += 26) ctx.fillRect(0, y, W, 1);
      for (let x = 0; x < W; x += 28) {
        if (x) {
          ctx.fillStyle = "rgba(255,255,255,0.018)";
          ctx.fillRect(x, TOP, 1, BOTTOM - TOP);
        }
      }

      // Candle field: a slow leftward scroll, dim enough to stay background.
      const span = CANDLES.length * 10;
      const shift = (t * 6) % span;
      for (let i = 0; i < CANDLES.length; i++) {
        let x = Math.round(i * 10 - shift + 8);
        if (x < -10) x += span;
        if (x > W + 8 || x > revealX) continue;
        const c = CANDLES[i];
        const up = c.close >= c.open;
        const bodyTop = candleY(Math.max(c.open, c.close));
        const bodyBottom = candleY(Math.min(c.open, c.close));
        ctx.fillStyle = up ? "rgba(22,255,147,0.14)" : "rgba(210,225,215,0.08)";
        ctx.fillRect(x, Math.round(candleY(c.high)), 1, Math.max(1, Math.round(candleY(c.low) - candleY(c.high))));
        ctx.fillStyle = up ? "rgba(22,255,147,0.2)" : "rgba(210,225,215,0.11)";
        ctx.fillRect(x - 1, Math.round(bodyTop), 3, Math.max(1, Math.round(bodyBottom - bodyTop)));
      }

      // Baseline and tick marks, with a slow heartbeat running left to right.
      ctx.fillStyle = "rgba(22,255,147,0.2)";
      ctx.fillRect(0, BOTTOM, W, 1);
      for (let x = 10; x < W; x += 26) {
        const beat = reduced ? 0.18 : 0.1 + 0.2 * Math.max(0, Math.sin(x * 0.055 - t * 2.4));
        ctx.fillStyle = `rgba(22,255,147,${beat.toFixed(3)})`;
        ctx.fillRect(x, BOTTOM + 3, 1, 3);
      }

      // Glyph mound: dense grains at the baseline, ragged characters at the surface.
      const cell = 4;
      for (let gx = 2; gx < revealX; gx += cell) {
        const yc = curve[gx];
        for (let gy = BOTTOM - 2; gy > yc; gy -= cell) {
          const depth = (gy - yc) / Math.max(1, BOTTOM - yc);
          if (hash(gx, gy, 3) < 0.16 + 0.5 * (1 - depth)) continue;
          const flicker = hash(gx, gy, Math.floor(t * 9));
          if (!reduced && flicker > 0.88) continue;
          const a = Math.min(0.62, (0.07 + 0.25 * depth) * boost * (0.7 + 0.6 * flicker));
          const kind = hash(gx, gy, 9);
          if (kind > 0.74) {
            ctx.fillStyle = `rgba(22,255,147,${a.toFixed(3)})`;
            ctx.fillRect(gx, gy + 1, 3, 1);
            ctx.fillRect(gx + 1, gy, 1, 3);
          } else if (kind > 0.46) {
            ctx.fillStyle = `rgba(22,255,147,${(a * 0.85).toFixed(3)})`;
            ctx.fillRect(gx, gy, 2, 2);
          } else {
            ctx.fillStyle = `rgba(22,255,147,${(a * 0.65).toFixed(3)})`;
            ctx.fillRect(gx, gy, 1, 1);
          }
        }
      }

      // Soft aura around the line: a few scattered pixels, not a CSS blur.
      for (let x = 0; x < limit; x++) {
        const y = Math.round(curve[x]);
        if (x % 2 === 0) {
          ctx.fillStyle = live ? "rgba(22,255,147,0.15)" : "rgba(22,255,147,0.1)";
          ctx.fillRect(x, y - 2, 1, 1);
        }
        if (x % 3 === 0) {
          ctx.fillStyle = "rgba(22,255,147,0.07)";
          ctx.fillRect(x, y + 2, 1, 1);
        }
        if (x % 7 === 0 && hash(x, Math.floor(t * 5), 4) > 0.5) {
          ctx.fillStyle = "rgba(22,255,147,0.2)";
          ctx.fillRect(x, y - 3, 1, 1);
        }
      }

      // The equity line itself: two pixels thick, one bright pixel grid.
      ctx.fillStyle = GREEN;
      for (let x = 0; x < limit; x++) {
        const y = Math.round(curve[x]);
        ctx.fillRect(x, y, 1, 2);
        if (x % 9 === 0) ctx.fillRect(x, y - 1, 1, 1);
      }

      // While the trace draws in, a hot cursor leads the line.
      if (reveal < 1 && revealX > 2) {
        const hx = Math.max(0, Math.min(W - 1, Math.round(revealX)));
        const hy = Math.round(curve[hx]);
        ctx.fillStyle = "rgba(22,255,147,0.35)";
        ctx.fillRect(hx - 3, hy, 7, 1);
        ctx.fillRect(hx, hy - 3, 1, 7);
        ctx.fillStyle = "rgba(226,255,240,0.95)";
        ctx.fillRect(hx, hy - 1, 1, 3);
        for (let k = 0; k < 6; k++) {
          if (hash(hx, k, Math.floor(t * 18)) > 0.48) {
            const sx = hx - 2 - Math.floor(hash(k, hx, 2) * 6);
            const sy = hy + Math.floor(hash(k, hx, 3) * 7) - 3;
            ctx.fillStyle = "rgba(22,255,147,0.7)";
            ctx.fillRect(sx, sy, 1, 1);
          }
        }
      }

      // A data packet running along the finished curve, like a live feed.
      if (reveal >= 1 && !reduced) {
        const packet = ((t * 30) % (W + 50)) - 25;
        for (let k = 0; k < 8; k++) {
          const px = Math.round(packet - k * 2);
          if (px < 0 || px >= W) continue;
          const py = Math.round(curve[px]);
          const a = (1 - k / 8) * 0.75;
          ctx.fillStyle = k === 0 ? `rgba(226,255,240,${a.toFixed(3)})` : `rgba(22,255,147,${a.toFixed(3)})`;
          ctx.fillRect(px, py, 1, k === 0 ? 2 : 1);
        }
      }

      // Latest-value crosshair anchored to the right edge.
      if (reveal >= 1) {
        const ex = W - 2;
        const ey = Math.round(curve[ex]);
        const pulse = reduced ? 0.8 : 0.55 + 0.45 * Math.sin(t * 3.1);
        ctx.fillStyle = `rgba(22,255,147,${(0.22 * pulse).toFixed(3)})`;
        ctx.fillRect(ex - 4, ey - 4, 9, 9);
        ctx.fillStyle = `rgba(22,255,147,${(0.55 + 0.45 * pulse).toFixed(3)})`;
        ctx.fillRect(ex - 3, ey, 7, 1);
        ctx.fillRect(ex, ey - 3, 1, 7);
        ctx.fillStyle = "#E2FFF0";
        ctx.fillRect(ex, ey, 1, 1);
      }

      // Liquidation markers at the two drawdowns, with slow pixel ripples.
      for (const [i, s] of LIQUIDATIONS.entries()) {
        const x = Math.round(s * W);
        if (x > revealX) continue;
        const y = Math.round(curve[x]);
        for (let dy = 8; dy < BOTTOM - y; dy += 5) {
          ctx.fillStyle = "rgba(255,93,115,0.14)";
          ctx.fillRect(x, y + dy, 1, 2);
        }
        const pulse = reduced ? 1 : 0.65 + 0.35 * Math.sin(t * 2.2 + i * 2);
        ctx.fillStyle = `rgba(255,93,115,${(0.12 * pulse).toFixed(3)})`;
        ctx.fillRect(x - 4, y - 4, 9, 9);
        ctx.fillStyle = RED;
        ctx.fillRect(x - 2, y - 2, 1, 1);
        ctx.fillRect(x + 2, y - 2, 1, 1);
        ctx.fillRect(x - 1, y - 1, 1, 1);
        ctx.fillRect(x + 1, y - 1, 1, 1);
        ctx.fillRect(x, y, 1, 1);
        ctx.fillRect(x - 1, y + 1, 1, 1);
        ctx.fillRect(x + 1, y + 1, 1, 1);
        ctx.fillRect(x - 2, y + 2, 1, 1);
        ctx.fillRect(x + 2, y + 2, 1, 1);

        if (reveal >= 1 && !reduced) {
          const phase = (t * 0.3 + i * 0.5) % 1;
          const radius = 3 + Math.round(phase * 11);
          const half = Math.round(radius / 2);
          const a = (1 - phase) * 0.32;
          ctx.fillStyle = `rgba(255,93,115,${a.toFixed(3)})`;
          ctx.fillRect(x - radius, y, 1, 1);
          ctx.fillRect(x + radius, y, 1, 1);
          ctx.fillRect(x, y - radius, 1, 1);
          ctx.fillRect(x, y + radius, 1, 1);
          ctx.fillRect(x - half, y - half, 1, 1);
          ctx.fillRect(x + half, y - half, 1, 1);
          ctx.fillRect(x - half, y + half, 1, 1);
          ctx.fillRect(x + half, y + half, 1, 1);
        }
      }

      // Scanline sweeping down the plot; brighter while an address is in flight.
      const sy = TOP + ((t * 24) % (BOTTOM - TOP));
      ctx.fillStyle = scanning ? "rgba(22,255,147,0.09)" : "rgba(22,255,147,0.05)";
      ctx.fillRect(0, Math.round(sy), W, 1);
      for (let x = 4; x < W; x += 17) {
        if (hash(x, Math.floor(sy), 6) > 0.45) {
          ctx.fillStyle = "rgba(22,255,147,0.13)";
          ctx.fillRect(x, Math.round(sy), 2, 1);
        }
      }

      // While typing, a reading beam sweeps the field.
      if (scanning && !reduced) {
        const bx = Math.round(((t * 70) % (W + 60)) - 25);
        if (bx >= 0 && bx < W) {
          ctx.fillStyle = "rgba(22,255,147,0.05)";
          ctx.fillRect(bx, TOP, 3, BOTTOM - TOP);
          ctx.fillStyle = "rgba(22,255,147,0.18)";
          ctx.fillRect(bx, TOP, 1, BOTTOM - TOP);
          for (let y = TOP; y < BOTTOM; y += 3) {
            if (hash(bx, y, Math.floor(t * 16)) > 0.55) {
              ctx.fillStyle = "rgba(22,255,147,0.35)";
              ctx.fillRect(bx, y, 2, 1);
            }
          }
        }
      }
    };

    drawRef.current = draw;
    draw();

    let running = false;
    const tick = (now: number) => {
      if (!running) return;
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (document.hidden || reduced) return;
      t += dt;
      intro = Math.min(1, (now - startedAt) / INTRO_MS);
      draw();
    };
    const start = () => {
      if (running || reduced) return;
      running = true;
      last = performance.now();
      raf = requestAnimationFrame(tick);
    };
    const stop = () => {
      running = false;
      cancelAnimationFrame(raf);
    };

    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible && !document.hidden) start();
      else stop();
    });
    io.observe(canvas);

    const onMq = () => {
      reduced = mq.matches;
      if (reduced) {
        intro = 1;
        stop();
      } else if (visible) {
        start();
      }
      draw();
    };
    mq.addEventListener?.("change", onMq);

    return () => {
      stop();
      io.disconnect();
      mq.removeEventListener?.("change", onMq);
    };
  }, []);

  // In reduced-motion mode the loop is parked; a new wallet state still gets a fresh frame.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) drawRef.current();
  }, [signal]);

  return <canvas ref={canvasRef} width={W} height={H} className="pixel-market" aria-hidden="true" />;
}

const SIGNAL_COPY: Record<MarketSignal, string> = {
  idle: "awaiting wallet",
  typing: "reading address",
  valid: "signal locked",
};

const RISK_LEVEL: Record<MarketSignal, number> = { idle: 2, typing: 3, valid: 2 };

/** The framed instrument around the canvas: title bar, risk gauge, axes, legend. */
export function PixelMarketStage({ signal }: { signal: MarketSignal }) {
  const [pnl, setPnl] = useState(18.4);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = window.setInterval(() => {
      if (document.hidden) return;
      setPnl((v) => Math.min(31, Math.max(9, v + (Math.random() - 0.45) * 0.7)));
    }, 2300);
    return () => window.clearInterval(id);
  }, []);

  return (
    <figure className={`market-stage market-${signal}`}>
      <div className="market-head">
        <span className="market-tag">
          <i aria-hidden="true" /> Habit trace <em>· Jupiter Perps</em>
        </span>
        <span className="market-state" role="status" aria-live="polite">
          {SIGNAL_COPY[signal]}
        </span>
      </div>
      <div className="market-plot">
        <PixelMarket signal={signal} />
        <div className="market-pnl" aria-hidden="true">
          <span>net pnl</span>
          <strong>+{pnl.toFixed(1)}%</strong>
        </div>
        <div className="market-gauge" aria-hidden="true">
          <span>Risk scan</span>
          <div className="gauge-cells">
            {[0, 1, 2, 3, 4].map((i) => (
              <i key={i} className={i < RISK_LEVEL[signal] ? "on" : ""} />
            ))}
          </div>
        </div>
        <div className="market-axis" aria-hidden="true">
          <span>open</span>
          <span>fees</span>
          <span>tilt</span>
          <span>now</span>
        </div>
      </div>
      <figcaption className="market-foot">
        <span>Illustrative market trace</span>
        <span className="market-key">
          <i className="k-line" /> net pnl <i className="k-liq" /> liquidation
        </span>
      </figcaption>
    </figure>
  );
}
