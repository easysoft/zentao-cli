import { setupShore, type ShoreStage } from "./shore.js";
import { lakeDensity, LakeEffects } from "./lake-effects.js";

const smoothstep = (t: number) => t * t * (3 - 2 * t);
const crossingTime = 1.1;
const westPier = 0.35;
const eastPier = 0.65;
// A sliver of sky can be visible below the conversation on a short phone.
// Wait until the roofs are in view before starting a one-shot effect.
const effectThreshold = 0.7;

export type TownCue =
  | ShoreStage
  | "survey"
  | "check-wind"
  | "check-lights"
  | "review"
  | "fireworks";

// Position and speed are fractions of the panorama, independent of screen size.
export class BoatMotion {
  x = 0.5;
  direction = 1;
  boost = 0;
  breeze = 0;
  private pressure = 0;

  get sailPower() {
    return smoothstep(this.pressure);
  }

  catchWind() {
    this.direction = 1;
    this.breeze = 2.4;
  }

  releaseWind() {
    this.breeze = this.pressure = 0;
  }

  accelerate() {
    this.boost = 2.2;
  }

  advance(seconds: number, reduced: boolean, gust = 0) {
    // Ease back into the current over the last 1.4 seconds.
    const t = Math.min(1, this.boost / 1.4);
    const power = smoothstep(t);
    this.breeze = reduced ? 0 : Math.max(0, this.breeze - seconds);
    this.pressure = Math.min(
      1,
      this.pressure + seconds / 0.32,
      this.breeze / 1.12,
    );
    // A tap and a gust can overlap, but their velocities never add up.
    let speed = reduced
      ? power * 0.015
      : 0.005 + Math.max(power * 0.076, this.sailPower * 0.036);
    // Ease out of a return trip before the gust hits. While the sail
    // is full, approach the east pier without bouncing back into the wind.
    if (this.direction < 0 && gust > 0.6) speed *= smoothstep((1 - gust) / 0.4);
    if (this.breeze) speed = Math.min(speed, (eastPier - this.x) * 2);
    this.boost = Math.max(0, this.boost - seconds);
    this.x += this.direction * speed * seconds;

    // Leave room for the bow between the two piers.
    if (this.x > eastPier || this.x < westPier) {
      const shore = this.direction > 0 ? eastPier : westPier;
      this.x = 2 * shore - this.x;
      this.direction *= -1;
    }
  }
}

// Only add the gust's rotation. The slow CSS animation keeps its phase.
export class TurbineMotion {
  angle = 0;
  boost = 0;
  private power = 0;
  private gust = 0;

  get travel() {
    return this.gust ? 1 - this.gust / crossingTime : 0;
  }

  accelerate() {
    this.boost = 4;
    if (!this.gust) this.gust = crossingTime;
  }

  stopGust() {
    this.gust = this.boost = this.power = 0;
  }

  advance(seconds: number, reduced: boolean) {
    const traveling = this.gust > 0;
    this.gust = reduced ? 0 : Math.max(0, this.gust - seconds);
    if (reduced) this.boost = Math.min(this.boost, 0.4);
    this.boost = Math.max(0, this.boost - seconds);
    // A second tap extends the gust without stacking speeds or restarting it.
    this.power = Math.min(
      1,
      this.power + seconds / (reduced ? 0.1 : 0.35),
      this.boost / (reduced ? 0.3 : 1.6),
    );
    const speed = (reduced ? 45 : 144) * smoothstep(this.power);
    this.angle = (this.angle + speed * seconds) % 360;
    return !reduced && traveling && this.gust === 0;
  }
}

// Keep taps on the enlarged hit area below the shoreline. Keyboard clicks
// have no pointer coordinates, so they ripple the middle of the lake.
export function rippleOrigin(
  event: Pick<MouseEvent, "clientX" | "clientY" | "detail">,
  bounds: Pick<DOMRect, "left" | "top" | "width" | "height">,
) {
  if (!event.detail) return { x: 0.5, y: 0.6 };
  return {
    x: Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width)),
    y: Math.min(
      1,
      Math.max(0.25, (event.clientY - bounds.top) / bounds.height),
    ),
  };
}

export function setupLake(
  scene: HTMLElement,
  viewport: IntersectionObserverInit,
) {
  const turbine = scene.querySelector<HTMLButtonElement>(".wind-turbine")!;
  const rotor = turbine.querySelector<HTMLElement>(".rotor")!;
  const breeze = scene.querySelector<SVGSVGElement>(".lake-breeze")!;
  const surface = scene.querySelector<HTMLButtonElement>(".lake-water")!;
  const position = scene.querySelector<HTMLElement>(".boat-position")!;
  const boat = position.querySelector<HTMLButtonElement>(".sailboat")!;
  const sprite = boat.querySelector("img")!;
  const sailor = boat.querySelector<HTMLImageElement>(".sailor img")!;
  const sail = boat.querySelector<SVGPathElement>(".mainsail path")!;
  const emblem = boat.querySelector<HTMLImageElement>(".sailboat-emblem")!;
  const canvas = surface.querySelector("canvas")!;
  const water = canvas.getContext("2d");
  if (!water) return;
  const width = canvas.width / lakeDensity;
  const height = canvas.height / lakeDensity;
  const motion = new BoatMotion();
  const wind = new TurbineMotion();
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const effects = new LakeEffects(scene, reduced);
  const shore = setupShore(scene, reduced, effects);
  const ripples: { x: number; y: number; start: number; tap: boolean }[] = [];
  const rippleLifetime = 1.4;
  let lastWake = -Infinity;
  let scale = 0;
  let bankWidth = 0;
  let waterWidth = width;
  let pixel = 1;
  let hull = 0;
  let emblemWidth = 0;
  let emblemOffset = 0;
  let visible = false;
  let effectsVisible = false;
  let frame = 0;
  let previous = 0;
  let lastTurn = 0;
  let time = 0;
  let sailPower = 0;

  function blowAcrossLake() {
    const t = wind.travel;
    breeze.style.opacity = String(0.8 * Math.min(1, t / 0.18, (1 - t) / 0.24));
    if (!t) return;
    // The target follows the sail, including when the boat turns mid-gust.
    const x = (0.105 + (motion.x - 0.105) * t) * width;
    const y = 30 + (87 - hull * 0.45) * smoothstep(t);
    breeze.style.transform = `translate3d(${x * scale}px, ${y * scale}px, 0)`;
  }

  function trimSail() {
    if (sailPower === motion.sailPower) return;
    sailPower = motion.sailPower;
    // Bend just the free edge. The mast, hull and printed mark stay fixed.
    const bow = Math.round(sailPower * 5);
    sail.setAttribute("d", `M22.5 4.5 C${9 - bow} 7 ${4 - bow} 16 0.5 26.5 H23`);
    sail.style.opacity = String(Math.min(1, sailPower * 4));
  }

  function addRipple(x: number, y: number, tap: boolean) {
    if (ripples.length >= 16) ripples.shift();
    ripples.push({ x, y, start: time, tap });
  }

  const ring = (
    x: number,
    y: number,
    rx: number,
    ry: number,
    alpha: number,
  ) => {
    water.globalAlpha = alpha;
    for (let offset = 1; offset >= 0; offset--) {
      water.beginPath();
      water.ellipse(x, y + offset * pixel, rx, ry, 0, 0, 2 * Math.PI);
      water.strokeStyle = offset ? "#137899" : "#eaffff";
      water.stroke();
    }
  };

  const reflectBoat = (x: number, line: number, waves: number) => {
    // Sample one row of the reflection at a time on the lake's pixel grid.
    water.save();
    water.translate(x, line);
    water.scale(-motion.direction, -1);
    const depth = 16 * lakeDensity;
    const strip = sprite.naturalHeight / depth;
    for (let y = 0; y < depth; y++) {
      const shift = Math.sin(y * 1.64 + waves * 3) * (1.14 + y * 0.14);
      water.globalAlpha = 0.56 * (1 - y / depth);
      water.drawImage(
        sprite,
        0,
        sprite.naturalHeight - (y + 1) * strip,
        sprite.naturalWidth,
        strip,
        Math.round(shift - (hull * lakeDensity) / 2) / lakeDensity,
        -(y + 1) / lakeDensity,
        hull,
        1 / lakeDensity,
      );
    }
    if (sailor.naturalWidth) {
      water.globalAlpha = 0.25;
      water.drawImage(
        sailor,
        hull * 0.125,
        -10,
        hull * 0.375,
        7,
      );
    }
    // The mark stays upright on either tack, including in the reflection.
    if (emblem.naturalWidth) {
      water.scale(-motion.direction, 1);
      water.globalAlpha = 0.16;
      const center = -motion.direction * emblemOffset + Math.sin(waves * 3);
      water.drawImage(
        emblem,
        center - emblemWidth / 2,
        -11,
        emblemWidth,
        6,
      );
    }
    water.restore();
  };

  // Only the bottom 42 pixel rows of the scene are repainted.
  const paint = () => {
    const x = motion.x * width;
    const waves = reduced.matches ? 0 : time;
    const bob = Math.sin(waves * 2.1);
    water.clearRect(-bankWidth, 0, waterWidth, height);
    if (!boat.disabled) {
      trimSail();
      const dx = Math.round((x - width / 2) * scale);
      const dy = Math.round(bob * scale);
      position.style.transform = `translate3d(${dx}px,${dy}px,0)`;
      boat.classList.toggle("facing-right", motion.direction > 0);
      reflectBoat(width / 2 + dx / scale, 5 + dy / scale, waves);
    }

    // Stagger the glints so the lake never flashes as a single surface.
    water.fillStyle = "#edffff";
    const glints = Math.round((24 * waterWidth) / width);
    for (let i = 0; i < glints; i++) {
      const light =
        ((1 + Math.sin(waves * (1.4 + (i % 5) * 0.37) + i * 7)) / 2) ** 4;
      if (light < 0.08) continue;
      const cx = ((17 + i * 83) % waterWidth) - bankWidth;
      const cy = 8 + ((i * 7) % 12);
      const size = Math.round((2 + (i % 5)) * light);
      water.globalAlpha = light * 0.73;
      water.fillRect(cx - size, cy, size * 2, pixel);
      if (i % 4 === 0 && light > 0.8)
        water.fillRect(cx, cy - 1, pixel, 2 + pixel);
    }

    // Clip the rings at the shoreline, just above the boat's waterline.
    water.globalAlpha = 1;
    if (!ripples.length) return;
    water.save();
    water.beginPath();
    water.rect(-bankWidth, 4, waterWidth, height - 4);
    water.clip();
    water.lineWidth = pixel;
    for (const { x, y, start, tap } of ripples) {
      const age = (time - start) / rippleLifetime;
      if (!tap) {
        ring(x, y, 7 + age * 49, 1 + age * 7, 1 - age);
        continue;
      }
      // A tap sends out concentric crests from the same point.
      for (let i = 0; i < (reduced.matches ? 1 : 3); i++) {
        const t = age - i * 0.13;
        if (t < 0) break;
        const radius = 3 + t * (2 - t) * (reduced.matches ? 15 : 61 - i * 12);
        ring(x, y, radius, 1 + radius * 0.15, (1 - age) * (1 - i * 0.16));
      }
    }
    water.restore();
  };

  function schedule() {
    if (
      !reduced.matches ||
      wind.boost ||
      motion.boost ||
      motion.breeze ||
      ripples.length
    )
      frame = requestAnimationFrame(tick);
  }

  function tick(now: number) {
    frame = 0;
    if (wind.boost && now > lastTurn) {
      const traveling = wind.travel;
      const arrived = wind.advance(
        Math.min((now - lastTurn) / 1000, 0.1),
        reduced.matches,
      );
      if (traveling || wind.travel) blowAcrossLake();
      if (arrived) motion.catchWind();
      rotor.style.setProperty("--gust", String(Math.round(wind.angle)));
    }
    lastTurn = now;
    const elapsed = now - previous;
    const fast = motion.boost || motion.breeze || ripples.length;
    const playing = effectsVisible && effects.active;
    if (elapsed >= (fast ? 15 : playing ? 32 : 65)) {
      const seconds = Math.min(elapsed / 1000, 0.1);
      previous = now;
      time += seconds;
      if (playing) effects.advance(seconds, pixel);
      motion.advance(seconds, reduced.matches, wind.travel);
      while (ripples.length && time - ripples[0]!.start >= rippleLifetime)
        ripples.shift();
      const sprint = motion.boost > 0.45;
      if (
        (sprint || motion.sailPower > 0.4) &&
        time - lastWake >= (sprint ? 0.26 : 0.38)
      ) {
        lastWake = time;
        addRipple(motion.x * width - motion.direction * hull * 0.28, 7, false);
      }
      paint();
    }
    schedule();
  }

  function sync() {
    cancelAnimationFrame(frame);
    frame = 0;
    scene.classList.toggle("in-view", visible && !document.hidden);
    boat.disabled = !sprite.naturalWidth;
    if (!visible || document.hidden || !scale) return;
    lastTurn = previous = performance.now();
    paint();
    schedule();
  }

  turbine.disabled = surface.disabled = false;
  turbine.addEventListener("click", () => {
    wind.accelerate();
    if (!frame) sync();
  });
  surface.addEventListener("click", (event) => {
    const { x, y } = rippleOrigin(event, canvas.getBoundingClientRect());
    addRipple(x * waterWidth - bankWidth, y * height, true);
    if (!frame) sync();
  });
  boat.addEventListener("click", () => {
    motion.accelerate();
    if (!frame) sync();
  });
  new ResizeObserver(([entry]) => {
    // The boat and wind use the original panorama's coordinates. Grow only
    // the water on either side, keeping its origin at the left of the village.
    scale = scene.getBoundingClientRect().width / width;
    if (scale) {
      const columns = Math.round((entry!.contentRect.width * lakeDensity) / scale);
      if (canvas.width !== columns) canvas.width = columns;
      waterWidth = columns / lakeDensity;
      bankWidth = (waterWidth - width) / 2;
      water.setTransform(lakeDensity, 0, 0, lakeDensity, bankWidth * lakeDensity, 0);
      water.imageSmoothingEnabled = false;
      pixel = Math.max(1, Math.round(lakeDensity / scale)) / lakeDensity;
      hull = sprite.clientWidth / scale;
      emblemWidth = emblem.clientWidth / scale;
      emblemOffset = emblem.offsetLeft / scale - hull / 2;
    }
    sync();
  }).observe(surface);
  new IntersectionObserver(
    ([entry]) => {
      visible = entry!.isIntersecting;
      effectsVisible = entry!.intersectionRatio >= effectThreshold;
      sync();
    },
    { ...viewport, threshold: [0, effectThreshold] },
  ).observe(scene);
  sprite.addEventListener("load", sync);
  sailor.addEventListener("load", sync);
  emblem.addEventListener("load", sync);
  document.addEventListener("visibilitychange", sync);
  reduced.addEventListener("change", sync);
  return {
    play(cue: TownCue) {
      if (cue === "survey") shore.survey();
      else if (cue === "check-wind") turbine.click();
      else if (cue === "check-lights") shore.checkLights();
      else if (cue === "review") scene.classList.add("accepted");
      else if (cue === "fireworks") effects.celebrate("review");
      else {
        shore.stage(cue);
        turbine.disabled = cue === "morning";
        if (cue === "wind") turbine.click();
      }
    },
    reset() {
      // A short screen can leave the entire preview paused below the fold.
      // Cancel the gust without moving the boat or rewinding the rotor.
      scene.classList.remove("accepted");
      effects.reset();
      turbine.disabled = false;
      shore.stage("idle");
      wind.stopGust();
      motion.releaseWind();
      blowAcrossLake();
      trimSail();
    },
  };
}
