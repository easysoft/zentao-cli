// Keep the SVG paths and motion in scene units. Each unit spans two art pixels.
export const lakeWidth = 720;
export const lakeHeight = 133;
export const lakeDensity = 2;

const columnWidth = 3;
const plans = [
  { left: 527, right: 566, top: 86, base: 115, start: 0.32, duration: 0.94 },
  { left: 551, right: 621, top: 53, base: 115, start: 0.91, duration: 1.32 },
  { left: 642, right: 691, top: 79, base: 100, start: 1.79, duration: 0.96 },
];
const roofSparkDuration = 0.53;
const lastHall = plans[plans.length - 1]!;
const constructionEnd = lastHall.start + lastHall.duration + roofSparkDuration;

const clamp = (value: number) => Math.min(1, Math.max(0, value));

export function columnProgress(age: number, index: number, column: number) {
  const plan = plans[index]!;
  const stagger = 0.5 + 0.5 * Math.sin(column * 3.74 + index);
  return clamp(
    (1.3 * (age - plan.start)) / plan.duration -
      (column * columnWidth * 0.17) / (plan.right - plan.left) -
      0.13 * stagger,
  );
}

function drawHall(
  ctx: CanvasRenderingContext2D,
  panorama: HTMLImageElement,
  outline: Path2D,
  index: number,
  age: number,
  night: boolean,
) {
  const { left, right, top, base, start, duration } = plans[index]!;
  const progress = clamp((age - start) / duration);
  const opacity = clamp(age * 6);
  const center = index === 1 ? 573 : Math.round((left + right) / 2);
  if (progress < 1) {
    // Only the source rectangle uses bitmap coordinates.
    const copyStrip = (x: number, y: number, w: number, h: number, toX: number) =>
      ctx.drawImage(
        panorama,
        x * lakeDensity, y * lakeDensity, w * lakeDensity, h * lakeDensity,
        toX, y, w, h,
      );
    ctx.save();
    ctx.globalAlpha = opacity;
    // Continue the distant hills and the near bank through the unbuilt
    // silhouette. Cut holes from the bottom up to reveal the actual façade.
    ctx.clip(outline);
    copyStrip(340, 50, 168, 65, 525);
    ctx.fillStyle = night ? "#082849" : "#105977";
    for (let x = left; x < right; x += columnWidth) {
      const edge = Math.round(100 - (x - 527) * 0.12 + Math.sin(x / 8) * 2);
      ctx.fillRect(x, edge, columnWidth, base - edge);
    }
    ctx.fillStyle = night ? "#12639566" : "#14638e6b";
    ctx.fillRect(left, top, right - left, base - top);
    ctx.fillStyle = "#b5f7ff73";
    for (let x = left; x < right; x += 6) ctx.fillRect(x, top, 1, base - top);
    for (let y = base; y > top; y -= 5) ctx.fillRect(left, y, right - left, 1);
    ctx.strokeStyle = "#d4ffff";
    ctx.lineWidth = 2;
    ctx.setLineDash([3, 2]);
    ctx.lineDashOffset = -age * 12;
    ctx.stroke(outline);
    for (let x = left, i = 0; x < right; x += columnWidth, i++) {
      const p = columnProgress(age, index, i);
      if (!p) continue;
      const y = Math.floor((base + 2 - (base - top + 4) * p) / 2) * 2;
      ctx.clearRect(x, y, columnWidth, base + 3 - y);
      ctx.fillStyle = i % 3 ? "#f5ffff" : "#65eaff";
      ctx.fillRect(x, y - 1, columnWidth, 2);
      ctx.fillStyle = "#00caff9c";
      ctx.fillRect(x, y + 1, columnWidth, 2);
    }
    ctx.restore();
    // Continue nearby ripples through the reflection. Broken edges keep
    // the transition from reading as a rectangular patch of water.
    for (let row = 0; row < 8; row++) {
      const shift = Math.round(Math.sin(row * 17 + index) * 3);
      const width = 30 + ((row * 6) % 10);
      const y = 117 + row * 2;
      ctx.globalAlpha = opacity * (1 - progress) * (night ? 0.96 : 0.68);
      copyStrip(678 + shift, y, width, 2, center + shift - width / 2);
    }
  }
  const settled = (age - start - duration) / roofSparkDuration;
  if (settled < 0 || settled >= 1) return;
  ctx.globalAlpha = 1 - settled;
  for (let i = -3; i <= 3; i++) {
    const x = Math.round(center + i * (3 + 4 * settled));
    const y = Math.round(top - 2 - (11 + Math.cos(i * 5) * 5) * settled);
    ctx.fillStyle = i % 2 ? "#ffe58c" : night ? "#7bfaff" : "#008db7";
    ctx.fillRect(x, y - 2, 1, 5);
    ctx.fillRect(x - 2, y, 5, 1);
  }
}

const shells = [
  { x: 229, y: 49, radius: 40, at: 0.56, dark: "#ce8aff", light: "#8248d4" },
  { x: 487, y: 47, radius: 38, at: 0.69, dark: "#35ffd2", light: "#008c93" },
  { x: 359, y: 43, radius: 44, at: 1.08, dark: "#ffce5a", light: "#ed701b" },
];
const houseShell = [
  { x: 248, y: 55, radius: 29, at: 0.48, dark: "#ffcf62", light: "#ed701b" },
];

function drawFireworks(
  ctx: CanvasRenderingContext2D,
  age: number,
  small: boolean,
  night: boolean,
  pixel: number,
) {
  const volley = small ? houseShell : shells;
  if (age >= volley[volley.length - 1]!.at + 1.62) return false;
  ctx.save();
  for (const shell of volley) {
    const { x, y, radius } = shell;
    const t = age - shell.at;
    if (t < -0.48 || t >= 1.62) continue;
    const color = night ? shell.dark : shell.light;
    if (t < 0) {
      // Launch from the water. The head slows and the short trail burns out.
      for (let j = 9; j >= 0; j--) {
        const p = clamp(1 + t / 0.48 - j * 0.022);
        const px = Math.round(x + (lakeWidth / 2 - x) * 0.18 * (1 - p));
        const py = Math.round(114 - (114 - y) * p * (1.6 - 0.6 * p));
        ctx.globalAlpha = (1 - j / 10) * clamp(8 * p);
        ctx.fillStyle = color;
        ctx.fillRect(px - 1, py, 1 + pixel, 3);
        if (j === 0) {
          ctx.fillStyle = "#fff9ce";
          ctx.fillRect(px, py, pixel, pixel);
        }
      }
      continue;
    }
    const light = clamp(1.35 - t * 0.88);
    const halo = ctx.createRadialGradient(x, y, 0, x, y, radius * 1.25);
    halo.addColorStop(0, color);
    halo.addColorStop(1, color + "00");
    ctx.globalAlpha = light * (0.12 + 0.26 * Math.exp(-8 * t));
    ctx.fillStyle = halo;
    ctx.fillRect(x - 56, y - 56, 112, 112);

    // Two staggered rings of embers. Drag slows the initial impulse,
    // then gravity bends both the heads and the tails towards the water.
    for (let i = 0; i < 30; i++) {
      const inner = i >= 20;
      const angle = (i * Math.PI) / (inner ? 5 : 10) + 0.055 * Math.sin(x + i * 7);
      const life = (inner ? 1.08 : 1.42) + 0.17 * Math.sin(i * 17.2);
      const size = radius * (inner ? 0.46 : 1) * (1 + 0.12 * Math.cos(i * 5 + y));
      const vx = Math.cos(angle) * size;
      const vy = Math.sin(angle) * size * 0.92;
      const head = (t - (inner ? 0.1 : 0)) / life;
      if (head < 0 || head >= 1) continue;
      const fade = clamp((1 - head) * 2.6);
      const tail = inner ? 3 : 10;
      for (let j = tail; j >= 0; j--) {
        const u = head - j * 0.031;
        if (u < 0) continue;
        const distance = 1 - Math.exp(-3.15 * u);
        const px = Math.round(x + vx * distance + radius * 0.09 * u * u);
        const py = Math.round(y + vy * distance + radius * u * (0.56 * u - 0.1));
        ctx.globalAlpha = fade * (1 - j / (tail + 1)) ** 1.55;
        ctx.fillStyle = color;
        const width = j ? pixel : (inner ? 1 : 2) + pixel;
        if (!j && !inner && night) {
          ctx.globalAlpha = fade * 0.2;
          ctx.fillRect(px - 2, py - 2, 4 + pixel, 4 + pixel);
          ctx.globalAlpha = fade;
        }
        ctx.fillRect(px - 1, py - 1, width, width);
        if (j) continue;
        if (!inner && i % 4 === 0 && u < 0.76) {
          ctx.fillRect(px - 3, py, 7, 1);
          ctx.fillRect(px, py - 3, 1, 7);
        }
        ctx.fillStyle = "#fffce1";
        ctx.fillRect(px, py, pixel, pixel);
      }
    }
    // Cast broken streaks across the water, behind the boat and its wake.
    ctx.fillStyle = color;
    for (let row = 0; row < 8; row++) {
      const offset = Math.sin(row * 43 + 2 * t);
      ctx.globalAlpha = light * (0.62 - 0.04 * row);
      ctx.fillRect(
        Math.round(x - 8 + offset * 0.5 * radius),
        117 + row * 2,
        5 + ((row * 7) % 16),
        1,
      );
    }
  }
  ctx.restore();
  return true;
}

// Allocate the overlay only for an active interaction. Its clock is driven
// by the lake, so offscreen scenes pause without a second frame loop.
export class LakeEffects {
  private ctx?: CanvasRenderingContext2D;
  private construction?: {
    halls: HTMLElement;
    panorama: HTMLImageElement;
    paths: Path2D[];
    age: number;
  };
  private show?: { small: boolean; age: number };

  constructor(
    private scene: HTMLElement,
    private reduced: MediaQueryList,
  ) {
    reduced.addEventListener("change", () => this.reset());
  }

  get active() {
    return !!(this.construction || this.show);
  }

  build(halls: HTMLElement, panorama: HTMLImageElement) {
    if (this.construction || this.reduced.matches) return;
    const paths = Array.from(
      halls.querySelectorAll("path"),
      (path) => new Path2D(path.getAttribute("d")!),
    );
    halls.classList.add("building");
    this.construction = { halls, paths, panorama, age: 0 };
  }

  finishBuilding() {
    this.construction?.halls.classList.remove("building");
    this.construction = undefined;
    if (!this.show) {
      this.ctx?.canvas.remove();
      this.ctx = undefined;
    }
  }

  celebrate(reason: "lights" | "review") {
    const small = reason === "lights";
    if (this.reduced.matches || (small && this.show)) return;
    if (!small) this.finishBuilding();
    this.show = { small, age: 0 };
  }

  reset() {
    this.show = undefined;
    this.finishBuilding();
  }

  advance(seconds: number, pixel: number) {
    if (!this.ctx) {
      const layer = document.createElement("canvas");
      layer.width = lakeWidth * lakeDensity;
      layer.height = lakeHeight * lakeDensity;
      layer.className = "lake-effects";
      layer.setAttribute("aria-hidden", "true");
      this.ctx = layer.getContext("2d")!;
      this.ctx.scale(lakeDensity, lakeDensity);
      this.scene.insertBefore(layer, this.scene.querySelector(".lake-breeze"));
    }
    const ctx = this.ctx;
    ctx.clearRect(0, 0, lakeWidth, lakeHeight);
    const night = this.scene.closest<HTMLElement>(".hero")!.dataset.shore === "night";
    const build = this.construction;
    if (build?.panorama.complete && !build.panorama.naturalWidth)
      this.finishBuilding();
    if (build?.panorama.naturalWidth) {
      build.age += seconds;
      ctx.save();
      build.paths.forEach((path, i) =>
        drawHall(ctx, build.panorama, path, i, build.age, night),
      );
      ctx.restore();
      if (build.age >= constructionEnd) this.finishBuilding();
    }
    if (this.show) {
      this.show.age += seconds;
      if (!drawFireworks(ctx, this.show.age, this.show.small, night, pixel)) {
        this.show = undefined;
        if (!this.construction) this.reset();
      }
    }
  }
}
