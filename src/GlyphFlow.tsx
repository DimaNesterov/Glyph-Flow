import { useEffect, useRef } from "react";
import "./glyph-flow.css";

export function GlyphFlow() {
  const containerRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLPreElement>(null);

  useEffect(() => {
    if (!containerRef.current || !layerRef.current) return;

    const root = containerRef.current;
    const layer = layerRef.current;

    // Get CSS variables
    const style = getComputedStyle(document.documentElement);
    const COLS = parseInt(style.getPropertyValue("--cols"));
    const ROWS = parseInt(style.getPropertyValue("--rows"));
    const N = COLS * ROWS;

    // Configuration
    const SYMBOLS = [
      "#",
      "$",
      "%",
      "*",
      "+",
      ":",
      ";",
      "=",
      "~",
      "-",
      ".",
      "·",
    ];
    const NORMAL_RETURN_SPEED = 0.12;
    const FAST_RETURN_SPEED = 0.35;
    let RETURN_SPEED = NORMAL_RETURN_SPEED;
    const FPS_LIMIT = 60;
    const BASE_SWAP_MS = 500;

    // Hover scatter
    const SCATTER_RADIUS = 6;
    const SCATTER_COUNT = 10;
    const SCATTER_FALLOFF = 0.85;
    const MOVE_EMIT_COOLDOWN_MS = 22;

    // Click blast
    const BLAST_SPEED = 28;
    const BLAST_THICKNESS = 1.6;
    const BLAST_LIFE_MS = 1500;
    const BLAST_SAMPLES = 60;
    const BLAST_SAMPLES_MIN = 18;
    const BLAST_ANISO = 0.45;
    const BLAST_JITTER_RAD = 0.35;
    const BLAST_THICK_JIT = 0.5;

    // Intro timing
    const INTRO_START_MS = 0;
    const SYMBOLS_FILL_MS = 9000;
    const SYMBOLS_MAX_DENS = 0.4;
    const LINES_START_MS = 600;
    const LINES_FILL_MS = 11000;

    // Grids
    const base = Array.from({ length: ROWS }, () => new Array(COLS).fill(" "));
    const current = base.map((r) => r.slice());

    // State
    const dev = new Float32Array(N);
    const nextSwap = new Float32Array(N);
    const randChar = new Array(N).fill(null);
    const occupied = new Uint8Array(N);
    let occupiedCount = 0;
    let introDone = false;

    // Measure cell size
    function measureCell() {
      const probe = document.createElement("span");
      probe.style.visibility = "hidden";
      probe.style.position = "absolute";
      probe.style.whiteSpace = "pre";
      probe.textContent = "M".repeat(200);
      layer.appendChild(probe);
      const w = probe.getBoundingClientRect().width / 200;
      probe.textContent = "M\nM";
      const h = probe.getBoundingClientRect().height / 2;
      layer.removeChild(probe);
      return { w, h };
    }

    let cell = measureCell();

    function applyTrueSize() {
      root.style.width = cell.w * COLS + "px";
      root.style.height = cell.h * ROWS + "px";
    }

    applyTrueSize();

    function idx(r: number, c: number) {
      return r * COLS + c;
    }

    const rng = Math.random;

    function pickIntroChar(t: number) {
      if (t < 1500) {
        return rng() < 0.8 ? "." : rng() < 0.65 ? "-" : ":";
      } else if (t < 4000) {
        const r = rng();
        return r < 0.55 ? "." : r < 0.85 ? "-" : ":";
      } else {
        const r = rng();
        return r < 0.5 ? "." : r < 0.8 ? "-" : ":";
      }
    }

    function placeClusterAt(x: number, y: number, ch: string) {
      if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return 0;
      let placed = 0;
      const trySet = (xx: number, yy: number, sym: string) => {
        if (xx < 0 || yy < 0 || xx >= COLS || yy >= ROWS) return 0;
        const i = idx(yy, xx);
        if (occupied[i]) return 0;
        if (base[yy][xx] !== " ") return 0;
        base[yy][xx] = sym;
        occupied[i] = 1;
        occupiedCount++;
        return 1;
      };
      placed += trySet(x, y, ch);
      if (ch === "." || ch === "-" || ch === ":") {
        const p = ch === "." ? 0.3 : 0.45;
        if (rng() < p) placed += trySet(x + 1, y, ch);
      }
      return placed;
    }

    function fillSymbolsTowards(timeMs: number, perFrameCap = 120) {
      const phase = Math.min(
        1,
        Math.max(0, (timeMs - INTRO_START_MS) / SYMBOLS_FILL_MS),
      );
      const target = Math.floor(SYMBOLS_MAX_DENS * N * phase);
      let guard = perFrameCap;
      while (guard-- > 0 && occupiedCount < target) {
        const x = (rng() * COLS) | 0;
        const y = (rng() * ROWS) | 0;
        const ch = pickIntroChar(timeMs);
        placeClusterAt(x, y, ch);
      }
    }

    function setAllLines() {
      for (let y = 0; y < ROWS; y++)
        for (let x = 0; x < COLS; x++) base[y][x] = "-";
    }

    // Line schedule
    const introStart = performance.now();
    const lineTime = new Float64Array(N);
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const i = idx(y, x);
        const u = rng();
        const rowOffset = (y / ROWS) * 300;
        lineTime[i] =
          introStart + LINES_START_MS + u * LINES_FILL_MS + rowOffset;
      }
    }

    // Interaction
    let lastEmit = 0;
    const blasts: Array<{
      x: number;
      y: number;
      t0: number;
      dir: number;
      amp: number;
      thick: number;
    }> = [];

    function sprinkleAt(
      px: number,
      py: number,
      count = SCATTER_COUNT,
      radius = SCATTER_RADIUS,
    ) {
      const aspect = cell.h / cell.w;
      for (let k = 0; k < count; k++) {
        const a = rng() * Math.PI * 2;
        const r = radius * Math.sqrt(rng());
        const dx = Math.round(r * Math.cos(a));
        const dy = Math.round((r * Math.sin(a)) / aspect);
        const x = px + dx;
        const y = py + dy;
        if (x < 0 || y < 0 || x >= COLS || y >= ROWS) continue;
        const distNorm =
          Math.sqrt(dx * dx + dy * aspect * (dy * aspect)) / radius;
        const keep = rng() < 1 - distNorm * SCATTER_FALLOFF;
        if (!keep) continue;
        dev[idx(y, x)] = 1;
      }
    }

    function onPointerMove(e: PointerEvent) {
      const now = performance.now();
      if (now - lastEmit < MOVE_EMIT_COOLDOWN_MS) return;
      lastEmit = now;

      const rect = layer.getBoundingClientRect();
      const gx = Math.floor((e.clientX - rect.left) / cell.w);
      const gy = Math.floor((e.clientY - rect.top) / cell.h);
      if (gx < 0 || gy < 0 || gx >= COLS || gy >= ROWS) return;

      sprinkleAt(gx, gy);
    }

    function onPointerDown(e: PointerEvent) {
      const rect = layer.getBoundingClientRect();
      const gx = Math.floor((e.clientX - rect.left) / cell.w);
      const gy = Math.floor((e.clientY - rect.top) / cell.h);
      if (gx < 0 || gy < 0 || gx >= COLS || gy >= ROWS) return;

      blasts.push({
        x: gx,
        y: gy,
        t0: performance.now(),
        dir: Math.random() * Math.PI * 2,
        amp: 0.35 + Math.random() * BLAST_ANISO,
        thick: BLAST_THICKNESS * (0.8 + Math.random() * BLAST_THICK_JIT),
      });
      dev[idx(gy, gx)] = 1;
    }

    function applyBlasts(t: number) {
      if (blasts.length === 0) return;
      const aspect = cell.h / cell.w;

      for (let b = blasts.length - 1; b >= 0; b--) {
        const blast = blasts[b];
        const ageMs = t - blast.t0;
        if (ageMs > BLAST_LIFE_MS) {
          blasts.splice(b, 1);
          continue;
        }

        const R = (ageMs / 1000) * BLAST_SPEED;
        const lifeFrac = 1 - ageMs / BLAST_LIFE_MS;
        const samplesTarget = Math.max(
          BLAST_SAMPLES_MIN,
          Math.floor(BLAST_SAMPLES * lifeFrac),
        );
        let placed = 0;
        let attempts = 0;
        const maxAttempts = samplesTarget * 5;

        while (placed < samplesTarget && attempts++ < maxAttempts) {
          let a = Math.random() * Math.PI * 2;
          a += (Math.random() * 2 - 1) * BLAST_JITTER_RAD;
          const bias = 0.5 + blast.amp * 0.5 * Math.cos(a - blast.dir);
          if (Math.random() > bias) continue;

          const tHalf = blast.thick * 0.5;
          const r = R + (Math.random() * 2 - 1) * tHalf;

          const dx = Math.round(r * Math.cos(a));
          const dy = Math.round((r * Math.sin(a)) / aspect);
          const x = blast.x + dx;
          const y = blast.y + dy;
          if (x < 0 || y < 0 || x >= COLS || y >= ROWS) continue;

          dev[idx(y, x)] = 1;
          placed++;
        }
      }
    }

    function onPointerEnter() {
      RETURN_SPEED = NORMAL_RETURN_SPEED;
    }

    function onPointerLeave() {
      RETURN_SPEED = FAST_RETURN_SPEED;
    }

    root.addEventListener("pointermove", onPointerMove as any);
    root.addEventListener("pointerdown", onPointerDown as any);
    root.addEventListener("pointerenter", onPointerEnter);
    root.addEventListener("pointerleave", onPointerLeave);

    // Render loop
    let last = 0;
    let animationId: number;

    function render(t: number) {
      if (t - last < 1000 / FPS_LIMIT) {
        animationId = requestAnimationFrame(render);
        return;
      }
      last = t;

      const elapsed = t - introStart;
      if (!introDone) {
        fillSymbolsTowards(elapsed);
        for (let y = 0; y < ROWS; y++) {
          for (let x = 0; x < COLS; x++) {
            const i = idx(y, x);
            if (base[y][x] !== "-") {
              if (t >= lineTime[i]) base[y][x] = "-";
            }
          }
        }
        if (t >= introStart + LINES_START_MS + LINES_FILL_MS + 350) {
          setAllLines();
          introDone = true;
        }
      }

      applyBlasts(t);

      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const i = idx(r, c);
          const d = dev[i];
          if (d > 0.001) {
            const intensity = 1 - Math.min(0.7, d * 0.7);
            const interval = BASE_SWAP_MS * intensity;
            if (t >= nextSwap[i]) {
              randChar[i] = SYMBOLS[(Math.random() * SYMBOLS.length) | 0];
              nextSwap[i] = t + interval * (0.85 + Math.random() * 0.6);
            }
            current[r][c] =
              randChar[i] ?? SYMBOLS[(Math.random() * SYMBOLS.length) | 0];
            dev[i] = Math.max(0, d - RETURN_SPEED);
          } else {
            randChar[i] = null;
            if (current[r][c] !== base[r][c]) current[r][c] = base[r][c];
          }
        }
      }

      layer.textContent = current.map((row) => row.join("")).join("\n");
      animationId = requestAnimationFrame(render);
    }

    animationId = requestAnimationFrame(render);

    // Cleanup
    return () => {
      cancelAnimationFrame(animationId);
      root.removeEventListener("pointermove", onPointerMove as any);
      root.removeEventListener("pointerdown", onPointerDown as any);
      root.removeEventListener("pointerenter", onPointerEnter);
      root.removeEventListener("pointerleave", onPointerLeave);
    };
  }, []);

  return (
    <div ref={containerRef} className="glyphflow-container" aria-hidden="true">
      <pre ref={layerRef} className="glyphflow-layer" />
    </div>
  );
}
