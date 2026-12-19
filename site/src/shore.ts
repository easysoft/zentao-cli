import type { LakeEffects } from "./lake-effects.js";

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
  const twilight = hero.querySelector<HTMLElement>(".twilight")!;
  const sun = scene.querySelector<HTMLElement>(".sunset")!;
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

  function setLight(index: number, dusk: boolean) {
    const shade = shades[index];
    if (!shade) return;
    const on = lit[index];
    const timing = {
      delay: 810 + index * 155,
      duration: 270,
      fill: "backwards",
    } as const;
    shade.getAnimations().forEach((animation) => animation.cancel());
    shade.classList.toggle("unlit", !on);
    const fadeIn = dusk && on && !reduced.matches;
    if (fadeIn) shade.animate({ opacity: [1, 0] }, timing);
    if (index === 1) {
      // The hillside house is behind the stairs, so only a few flecks reach the lake.
      reflection.getAnimations().forEach((animation) => animation.cancel());
      reflection.classList.toggle("unlit", !on);
      if (fadeIn) reflection.animate({ opacity: [0, 1] }, timing);
    }
  }

  const skyAnimations = () => [...twilight.getAnimations(), ...sun.getAnimations()];
  reduced.addEventListener("change", () => {
    for (const animation of skyAnimations()) animation.cancel();
  });

  // Reverse mid-flight along with the CSS transitions on the landscape.
  // Only a fresh sunset needs the staggered sequence of window lights.
  function crossHorizon(dark: boolean) {
    const running = skyAnimations();
    if (reduced.matches || !scene.classList.contains("in-view")) {
      for (const animation of running) animation.cancel();
      return false;
    }
    if (running.length) {
      for (const animation of running) {
        if (animation.currentTime === 0) animation.cancel();
        else animation.reverse();
      }
      return false;
    }
    const timing = {
      duration: 1500,
      direction: dark ? "normal" : "reverse",
    } as const;
    twilight.animate({ opacity: [0, 0.84, 1, 0.84, 0] }, timing);
    sun.animate({ opacity: [0, 0.76, 1, 1, 0.58, 0] }, timing);
    return dark;
  }

  function clearHighlights() {
    towers.classList.remove("sweeping");
    halls.classList.remove("sweeping");
  }

  function showShore(dark: boolean) {
    const dusk = hero.dataset.shore !== undefined && crossHorizon(dark);
    effects.finishBuilding();
    hero.dataset.shore = dark ? "night" : "day";
    if (!dark) scene.classList.add("has-day");
    birds.classList.remove("flying");
    clearHighlights();
    houses.forEach((house, index) => {
      const name = house.dataset.house!;
      house.setAttribute(
        "aria-label",
        dark ? `${name}窗灯` : `让${name}旁的小鸟飞起`,
      );
      if (dark) house.setAttribute("aria-pressed", String(lit[index]));
      else house.removeAttribute("aria-pressed");
      setLight(index, dusk);
    });
  }

  // Keep the horizon and the previous landscape together until the other
  // panorama is ready. The first visit only fetches the current theme.
  function syncTheme() {
    const dark = root.dataset.theme === "dark";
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
    night.append(image, ...shades, reflection);
    if (isNight()) shades.forEach((_, index) => setLight(index, false));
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
        setLight(index, false);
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
  new MutationObserver(syncTheme).observe(root, {
    attributeFilter: ["data-theme"],
  });
  return clearHighlights;
}
