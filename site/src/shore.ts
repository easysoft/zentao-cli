import { lakeDensity, lakeHeight, lakeWidth, type LakeEffects } from "./lake-effects.js";

export type ShoreStage = "morning" | "wind" | "halls" | "buildings" | "dusk";

export const twilightDuration = 1800;

// Center the 120 ms foreground transition on the point where the two
// skies contribute equally. A reversal may already be on the right side.
export function paletteDelay(dark: boolean, progress: number) {
  const distance = dark ? 0.5 - progress : progress - 0.5;
  return Math.max(0, distance * twilightDuration - 60);
}

// A house and its reflection share one mask, positioned in scene units.
const homes = [
  { bounds: [18, 67, 66, 45], lights: [23, 77, 59, 56] },
  { bounds: [83, 52, 33, 32], lights: [92, 61, 22, 72] },
  { bounds: [132, 89, 61, 22], lights: [136, 90, 60, 43] },
] as const;

type Box = readonly [number, number, number, number];

function place(element: HTMLElement, [x, y, w, h]: Box) {
  element.style.left = `${(100 * x) / lakeWidth}%`;
  element.style.top = `${(100 * y) / lakeHeight}%`;
  element.style.width = `${(100 * w) / lakeWidth}%`;
  element.style.height = `${(100 * h) / lakeHeight}%`;
}

// Keep the surrounding frame in the unlit patch. Otherwise downsampling
// blends the bright glass underneath back into the edges of dark windows.
function windowLayer(image: HTMLImageElement, box: Box, preview = false) {
  const [x, y, w, h] = box;
  const overlay = document.createElement("canvas");
  overlay.width = w * lakeDensity;
  overlay.height = h * lakeDensity;
  overlay.setAttribute("aria-hidden", "true");
  place(overlay, box);
  const ctx = overlay.getContext("2d")!;
  ctx.drawImage(image, -x * lakeDensity, -y * lakeDensity);
  const pixels = ctx.getImageData(0, 0, overlay.width, overlay.height);
  const data = pixels.data;
  const waterline = (114 - y) * lakeDensity * overlay.width * 4;
  for (let i = 0; i < data.length; i += 4) {
    const red = data[i]!;
    const blue = data[i + 2]!;
    const warm = red - blue * 0.7 - 12;
    if (preview) {
      data[i] = 255;
      data[i + 1] = 242;
      data[i + 2] = 155;
      data[i + 3] = warm * 5;
      continue;
    }
    if (warm <= 0) continue;
    const light = red * (i < waterline ? 1 : 0.74);
    data[i] = 3 + light * 0.025;
    data[i + 1] = 10 + light * 0.14;
    data[i + 2] = 16 + light * 0.23;
  }
  ctx.putImageData(pixels, 0, 0);
  return overlay;
}

export function setupShore(
  scene: HTMLElement,
  reduced: MediaQueryList,
  effects: LakeEffects,
) {
  const root = document.documentElement;
  const hero = scene.closest<HTMLElement>(".hero")!;
  const night = scene.querySelector<HTMLElement>(".night-shore")!;
  const sky = hero.querySelector<HTMLElement>(".night-sky")!;
  const stars = hero.querySelector<HTMLElement>(".stars")!;
  const moon = hero.querySelector<HTMLElement>(".moon")!;
  const twilight = hero.querySelector<HTMLElement>(".twilight")!;
  const sun = scene.querySelector<HTMLElement>(".sunset")!;
  const disc = sun.querySelector<HTMLElement>(".sun-disc")!;
  const houses = scene.querySelectorAll<HTMLButtonElement>("[data-house]");
  const birds = scene.querySelector<HTMLElement>(".roof-birds")!;
  const towers = scene.querySelector<HTMLButtonElement>(".twin-towers")!;
  const halls = scene.querySelector<HTMLButtonElement>(".east-halls")!;
  const image = new Image();
  const day = new Image();
  const dayBanks = new Image();
  const nightBanks = new Image();
  const lit = homes.map(() => true);
  let shades: HTMLCanvasElement[] = [];
  let storyNight: boolean | undefined;
  const isNight = () => hero.dataset.shore === "night";

  function loadNight() {
    if (!image.src)
      image.src = new URL("./lake-night.webp", import.meta.url).href;
  }

  // The brief highlights leave the individual light switches untouched.
  function prepareLights() {
    homes.forEach(({ lights }, index) => {
      const glow = windowLayer(image, lights, true);
      glow.className = "window-glow";
      glow.style.setProperty("--delay", `${index * 190}ms`);
      scene.append(glow);
    });
  }

  function setLight(index: number) {
    const shade = shades[index];
    if (!shade) return;
    shade.getAnimations().forEach((animation) => animation.cancel());
    shade.classList.toggle("unlit", !lit[index]);
  }

  let crossing: Animation[] = [];
  let paletteTimer: ReturnType<typeof setTimeout> | undefined;

  function syncPalette() {
    document.body.dataset.sky = hero.dataset.shore!;
  }

  function settleSky() {
    clearTimeout(paletteTimer);
    for (const animation of crossing) animation.cancel();
    crossing = [];
    syncPalette();
  }
  reduced.addEventListener("change", settleSky);

  // Use one clock for the entire landscape. Reversing the same tracks keeps
  // the sun, ridge, moon and water at the same point even after a quick tap.
  function crossHorizon(dark: boolean) {
    const current = crossing[0];
    if (
      reduced.matches ||
      document.hidden ||
      hero.getBoundingClientRect().bottom <= 0 ||
      (current?.playState === "running" && current.currentTime === 0)
    ) {
      settleSky();
      return;
    }
    if (current?.playState === "running") {
      // A manual window switch cancels just its own light and reflection.
      for (const animation of crossing) {
        if (animation.playState !== "idle") animation.reverse();
      }
    } else {
      const timing = {
        duration: twilightDuration,
        direction: dark ? "normal" : "reverse",
      } as const;
      const fade = { ...timing, easing: "ease-in-out" };
      crossing = [
        twilight.animate({ opacity: [0, 0.58, 1, 0.58, 0] }, timing),
        sun.animate({ opacity: [0, 0.65, 1, 1, 0.45, 0] }, timing),
        disc.animate({ transform: ["translateY(-45%)", "translateY(190%)"] }, timing),
        sky.animate({ opacity: [0, 1] }, fade),
        night.animate({ opacity: [0, 1] }, fade),
        stars.animate({ opacity: [0, 0, 0, 0.18, 0.82, 1] }, timing),
        moon.animate([
          { opacity: 0, transform: "translateY(32%)" },
          { opacity: 0, transform: "translateY(32%)", offset: 0.62, easing: "ease-out" },
          { opacity: 1, transform: "translateY(0)" },
        ], timing),
      ];
      // Let sunrise extinguish the lights in reverse order. A window that
      // the visitor has switched off stays dark throughout both crossings.
      shades.forEach((shade, index) => {
        if (!lit[index]) return;
        const start = 0.56 + index * 0.09;
        const offset = [0, start, start + 0.2, 1];
        crossing.push(shade.animate({ opacity: [1, 1, 0, 0], offset }, timing));
      });
    }

    // Keep dark ink while the sky is bright, even if a second click
    // turns the animation around before it reaches the midpoint.
    clearTimeout(paletteTimer);
    const progress = crossing[0]!.effect!.getComputedTiming().progress ?? Number(!dark);
    const remaining = paletteDelay(dark, progress);
    if (remaining > 0) paletteTimer = setTimeout(syncPalette, remaining);
    else syncPalette();
  }

  function clearHighlights() {
    towers.classList.remove("sweeping");
    halls.classList.remove("sweeping");
  }

  function showShore(dark: boolean) {
    const firstPaint = hero.dataset.shore === undefined;
    effects.finishBuilding();
    hero.dataset.shore = dark ? "night" : "day";
    if (!dark) scene.classList.add("has-day");
    if (firstPaint) syncPalette();
    else crossHorizon(dark);
    birds.classList.remove("flying");
    clearHighlights();
    if (dark && storyNight) towers.classList.add("sweeping");
    houses.forEach((house, index) => {
      const name = house.dataset.house!;
      house.setAttribute(
        "aria-label",
        dark ? `${name}窗灯` : `让${name}旁的小鸟飞起`,
      );
      if (dark) house.setAttribute("aria-pressed", String(lit[index]));
      else house.removeAttribute("aria-pressed");
    });
  }

  // Keep the horizon and the previous landscape together until the other
  // panorama is ready. The first visit only fetches the current theme.
  function syncTheme() {
    const dark = storyNight ?? root.dataset.theme === "dark";
    const banks = dark ? nightBanks : dayBanks;
    // Fetch the visible banks in parallel with the center before fading.
    if (
      dark !== isNight() &&
      !banks.src &&
      hero.clientWidth > scene.clientWidth
    ) {
      banks.onload = banks.onerror = syncTheme;
      banks.src = dark
        ? new URL("./lake-banks-night.webp", import.meta.url).href
        : new URL("./lake-banks.webp", import.meta.url).href;
    }
    if (dark && !shades.length) {
      loadNight();
    } else if (
      !dark &&
      !scene.classList.contains("has-day") &&
      !day.naturalWidth
    ) {
      if (!day.src) day.src = new URL("./lake.webp", import.meta.url).href;
    } else if (dark !== isNight() && banks.complete) {
      showShore(dark);
    }
  }

  day.addEventListener("load", syncTheme);
  image.alt = "";
  image.addEventListener("load", () => {
    shades = homes.map(({ lights }) => windowLayer(image, lights));
    // Use the same construction masks on both sides of the crossfade.
    const work = scene.querySelector(".town-work")!.cloneNode(true);
    night.append(image, ...shades, work);
    if (isNight()) shades.forEach((_, index) => setLight(index));
    syncTheme();
  });

  houses.forEach((house, index) => {
    const bounds = homes[index]!.bounds;
    place(house, bounds);
    house.disabled = false;
    house.addEventListener("click", () => {
      if (isNight()) {
        lit[index] = !lit[index];
        house.setAttribute("aria-pressed", String(lit[index]));
        setLight(index);
        if (lit.every(Boolean)) effects.celebrate("lights");
      } else if (!birds.classList.contains("flying")) {
        const [x, , width] = bounds;
        birds.style.left = `${(100 * (x + width / 2)) / lakeWidth}%`;
        birds.style.top = house.style.top;
        birds.classList.add("flying");
      }
    });
  });
  birds.addEventListener("animationend", () =>
    birds.classList.remove("flying"),
  );
  towers.addEventListener(
    "click",
    () => {
      if (shades.length) prepareLights();
      else {
        image.addEventListener("load", prepareLights, { once: true });
        loadNight();
      }
    },
    { once: true },
  );
  halls.disabled = towers.disabled = false;
  halls.addEventListener("click", () => {
    towers.classList.remove("sweeping");
    if (reduced.matches) {
      halls.classList.add("sweeping");
      return;
    }
    if (!isNight() && !day.src)
      day.src = new URL("./lake.webp", import.meta.url).href;
    effects.build(halls, isNight() ? image : day);
  });
  towers.addEventListener("click", () => {
    effects.finishBuilding();
    towers.classList.add("sweeping");
  });
  for (const control of [halls, towers])
    control.addEventListener("animationend", () =>
      control.classList.remove("sweeping"),
    );
  image.decoding = "async";
  showShore(root.dataset.theme === "dark");
  if (isNight()) syncTheme();
  new MutationObserver(() => {
    storyNight = undefined;
    syncTheme();
  }).observe(root, {
    attributeFilter: ["data-theme"],
  });

  // The story changes the light over the lake, never the saved site theme.
  // Switch only the portions of the panorama that actually change.
  function stage(cue: ShoreStage | "idle") {
    effects.finishBuilding();
    clearHighlights();
    birds.classList.remove("flying");
    if (cue === "idle" || cue === "dusk") delete scene.dataset.stage;
    else scene.dataset.stage = cue;
    halls.disabled = cue === "morning" || cue === "wind";
    towers.disabled = houses[2]!.disabled = scene.dataset.stage !== undefined;
    if (cue === "idle") storyNight = undefined;
    if (cue === "morning") storyNight = false;
    if (cue === "dusk") {
      storyNight = true;
      // If the visitor already chose night, replay just the lights.
      // Otherwise showShore will light the buildings as the sun sets.
      if (isNight()) towers.click();
    }
    syncTheme();
    if (cue === "halls") halls.click();
  }
  return {
    stage,
    survey() {
      // A house click at night would change the visitor's window lights.
      if (!isNight()) houses[0]!.click();
    },
    checkLights() {
      towers.click();
    },
  };
}
