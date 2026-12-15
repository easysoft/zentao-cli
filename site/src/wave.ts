// CSS moves the painted surface between viewport, theme and query changes.
export function createWave(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};
  const viewport = canvas.parentElement!;
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let width = 0;
  let height = 0;
  let bleed = 0;
  let phase = -0.75;
  let target = 0;
  let frame = 0;

  const draw = (t: number) => {
    if (!width || !height) return;
    ctx.clearRect(-bleed, 0, width + bleed * 2, height);
    const strips = width < 600 ? 24 : 42;
    // Project parallel rows with progressively wider spacing and larger dots.
    // The curved cross-section concentrates points along the central fold.
    for (let row = 0; row <= strips; row++) {
      const depth = (2 * row) / strips - 1;
      const z = depth * (0.66 + 0.34 * Math.abs(depth));
      const gap = Math.max(4.8, width / 205) * (1 + z * 0.33);
      const shift =
        width * (0.48 - 0.085 * z + 0.053 * Math.cos(z * 3.2 + t * 0.25));
      const dot = 1.38 + z * 0.33;
      ctx.globalAlpha = 0.98 - Math.abs(depth) * 0.49;
      for (let i = Math.floor((-bleed - shift) / gap); ; i++) {
        const px = i * gap + shift;
        if (px > width + bleed) break;
        const x = (px / width) * Math.PI;
        const ridge =
          0.53 +
          0.18 * Math.cos(x * 2.14 - 1.8 + t * 0.48) -
          0.12 * Math.cos(x * 4.3 - 2 + t) -
          0.05 * (x - 1.5);
        const twist = Math.sin(x * 3.6 - 1.6 + z * 2.6 + t);
        const fold = Math.cos(x * 4.1 - 2.3 - z * 2.3 + t * 0.7);
        const y =
          ridge +
          z * z * (0.16 * twist + 0.18 * fold + 0.2 * z) +
          0.14 * z * Math.sin(x * 3.7 - 0.6 + t);
        // Ease the distant peaks into the frame without clipping them.
        const projected =
          y + Math.max(0, 0.33 - y) ** 2 * 0.92 - Math.max(0, y - 0.75) ** 2;
        ctx.fillRect(px, height * projected, dot, dot);
      }
    }
  };

  const resize = () => {
    // Sample past both edges without stretching the visible wave or its dots.
    width = viewport.clientWidth;
    height = canvas.clientHeight;
    const surfaceWidth = canvas.clientWidth;
    bleed = (surfaceWidth - width) / 2;
    const ratio = Math.min(2, window.devicePixelRatio);
    canvas.width = Math.round(surfaceWidth * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, bleed * ratio, 0);
    ctx.fillStyle = getComputedStyle(canvas).color;
    draw(phase);
  };

  let inView = false;
  const syncPlayback = () => {
    canvas.classList.toggle(
      "is-running",
      inView && !document.hidden && !motion.matches,
    );
  };
  // The sticky header covers the last strip of canvas at the setup anchor.
  const headerHeight = document.querySelector("header")!.offsetHeight;
  new IntersectionObserver(
    ([entry]) => {
      inView = entry.isIntersecting;
      syncPlayback();
    },
    { rootMargin: `-${headerHeight}px 0px 0px` },
  ).observe(viewport);
  document.addEventListener("visibilitychange", syncPlayback);
  new ResizeObserver(resize).observe(canvas);
  new MutationObserver(resize).observe(document.documentElement, {
    attributeFilter: ["data-theme"],
  });
  motion.addEventListener("change", () => {
    syncPlayback();
    if (motion.matches) {
      cancelAnimationFrame(frame);
      phase = target;
      draw(phase);
    }
  });
  return (scene: number, animate: boolean) => {
    cancelAnimationFrame(frame);
    target = scene * 1.45;
    const start = performance.now();
    const from = phase;
    if (!animate || motion.matches || from === target) {
      phase = target;
      draw(phase);
      return;
    }
    function tick(now: number) {
      const progress = Math.min(1, Math.max(0, (now - start) / 900));
      phase = from + (target - from) * (1 - (1 - progress) ** 3);
      draw(phase);
      if (progress < 1) frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
  };
}
