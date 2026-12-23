// A sheet of paper to draw a plan on, and a phone photo of it: a slight tilt, a
// shadow over one corner, falling light and a speckled table around the edges.
export function sheet(W, H, TILT) {
  let seed = 11;
  const random = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);

  const turn = (x, y) => {
    const dx = x - W / 2;
    const dy = y - H / 2;
    return [W / 2 + dx * Math.cos(TILT) - dy * Math.sin(TILT), H / 2 + dx * Math.sin(TILT) + dy * Math.cos(TILT)];
  };

  /** Darkness 0-1 per pixel; lines are drawn on the sheet, then tilted with it. */
  const ink = new Float32Array(W * H);
  function pen(x1, y1, x2, y2, width) {
    const [ax, ay] = turn(x1, y1);
    const [bx, by] = turn(x2, y2);
    const l = Math.hypot(bx - ax, by - ay) || 1;
    for (let s = 0; s <= l; s += 0.5) {
      const cx = ax + ((bx - ax) * s) / l;
      const cy = ay + ((by - ay) * s) / l;
      for (let y = Math.floor(cy - width); y <= cy + width; y++) {
        for (let x = Math.floor(cx - width); x <= cx + width; x++) {
          const d = Math.hypot(x - cx, y - cy);
          const v = Math.max(0, Math.min(1, width / 2 + 0.5 - d));
          if (x >= 0 && y >= 0 && x < W && y < H) ink[y * W + x] = Math.max(ink[y * W + x], v);
        }
      }
    }
  }

  function photograph() {
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        const onSheet = x > 60 + y * 0.03 && x < W - 50 && y > 70 && y < H - 60 - x * 0.02;
        const paper = onSheet ? 235 * (1 - 0.95 * ink[y * W + x]) : random() < 0.04 ? 70 : 175;
        // Falling light, and somebody's shadow over the top right corner.
        const light = (1 - 0.3 * (x / W) - 0.12 * (y / H)) * (1 - 0.42 / (1 + Math.exp((y * 1.4 - x + 500) / 70)));
        const v = paper * light + (random() - 0.5) * 14;
        data[i] = v * 0.98;
        data[i + 1] = v;
        data[i + 2] = v * 1.03;
        data[i + 3] = 255;
      }
    }
    return { data, width: W, height: H };
  }

  return { ink, pen, turn, random, photograph };
}
