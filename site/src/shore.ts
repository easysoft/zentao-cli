import type { LakeEffects } from "./lake-effects.js";

export type ShoreStage = "morning" | "wind" | "halls" | "buildings" | "dusk";

export const twilightDuration = 1800;

// Center the 120 ms foreground transition on the point where the two
// skies contribute equally. A reversal may already be on the right side.
export function paletteDelay(dark: boolean, progress: number) {
  const distance = dark ? 0.5 - progress : progress - 0.5;
  return Math.max(0, distance * twilightDuration - 60);
}

// Building bounds and the parts of the 2172 × 400 panorama lit by each house.
const homes = [
  { bounds: [55, 205, 198, 132], lights: [76, 239, 174, 161] },
  { bounds: [250, 160, 106, 92], lights: [256, 184, 86, 64] },
  { bounds: [396, 267, 184, 64], lights: [418, 280, 144, 120] },
] as const;

type Box = readonly [number, number, number, number];

function place(element: HTMLElement, [x, y, w, h]: Box) {
  element.style.left = `${(100 * x) / 2172}%`;
  element.style.top = `${(100 * y) / 400}%`;
  element.style.width = `${(100 * w) / 2172}%`;
  element.style.height = `${(100 * h) / 400}%`;
}

// Build three small overlays once, on first use of the lights. Only the
// golden pixels change, preserving the original railings, glass and waves.
function unlitGlass(image: HTMLImageElement, box: Box) {
  const [x, y, width, height] = box;
  const overlay = document.createElement("canvas");
  place(overlay, box);
  overlay.width = width;
  overlay.height = height;
  const ctx = overlay.getContext("2d")!;
  ctx.drawImage(image, -x, -y);
  const pixels = ctx.getImageData(0, 0, width, height);
  const data = pixels.data;
  for (let i = 0; i < data.length; i += 4) {
    const row = y + Math.floor(i / (width * 4));
    const red = data[i]!;
    const blue = data[i + 2]!;
    const warm = red - blue * 0.7 - 12;
    if (warm <= 0 || (row >= 332 && row < 355)) {
      data[i + 3] = 0;
      continue;
    }
    const light = red * (row < 332 ? 1 : 0.74);
    data[i] = 3 + light * 0.025;
    data[i + 1] = 10 + light * 0.14;
    data[i + 2] = 16 + light * 0.23;
    data[i + 3] = warm * 5;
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
  const reflection = document.createElement("span");
  reflection.className = "hill-reflection";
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

  // Reuse the window and reflection masks on both backgrounds. These
  // temporary highlights never change the user's individual light switches.
  function prepareLights() {
    shades.forEach((shade, index) => {
      const glow = shade.cloneNode() as HTMLCanvasElement;
      glow.className = "window-glow";
      glow.style.setProperty("--delay", `${index * 190}ms`);
      const ctx = glow.getContext("2d")!;
      ctx.drawImage(shade, 0, 0);
      ctx.globalCompositeOperation = "source-in";
      ctx.fillStyle = "#fff29b";
      ctx.fillRect(0, 0, glow.width, glow.height);
      scene.append(glow);
    });
  }

  function setLight(index: number) {
    const shade = shades[index];
    if (!shade) return;
    // Only the hillside window has its own separate reflection.
    for (const layer of index === 1 ? [shade, reflection] : [shade]) {
      layer.getAnimations().forEach((animation) => animation.cancel());
      layer.classList.toggle("unlit", !lit[index]);
    }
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
        if (index === 1) {
          crossing.push(reflection.animate({ opacity: [0, 0, 1, 1], offset }, timing));
        }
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
    shades = homes.map(({ lights }) => unlitGlass(image, lights));
    // Use the same construction masks on both sides of the crossfade.
    const work = scene.querySelector(".town-work")!.cloneNode(true);
    night.append(image, ...shades, reflection, work);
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
        birds.style.left = `${(100 * (x + width / 2)) / 2172}%`;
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
