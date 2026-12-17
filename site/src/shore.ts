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

// Build three small overlays once, when night is first visited. Only the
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

export function setupShore(scene: HTMLElement, reduced: MediaQueryList) {
  const root = document.documentElement;
  const hero = scene.closest<HTMLElement>(".hero")!;
  const night = scene.querySelector<HTMLElement>(".night-shore")!;
  const reflection = document.createElement("span");
  reflection.className = "hill-reflection";
  const houses = scene.querySelectorAll<HTMLButtonElement>("[data-house]");
  const birds = scene.querySelector<HTMLElement>(".roof-birds")!;
  const towers = scene.querySelector<HTMLButtonElement>(".twin-towers")!;
  const image = new Image();
  const day = new Image();
  const dayBanks = new Image();
  const nightBanks = new Image();
  const lit = homes.map(() => true);
  let shades: HTMLCanvasElement[] = [];
  const isNight = () => hero.dataset.shore === "night";

  function setLight(index: number, dusk: boolean) {
    const shade = shades[index];
    if (!shade) return;
    const on = lit[index];
    const timing = {
      delay: 320 + index * 155,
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

  function showShore(dark: boolean) {
    const dusk = dark && !isNight();
    hero.dataset.shore = dark ? "night" : "day";
    if (!dark) scene.classList.add("has-day");
    birds.classList.remove("flying");
    towers.classList.remove("sweeping");
    towers.setAttribute(
      "aria-label",
      dark ? "点亮双塔外环" : "让双塔外环闪过一道反光",
    );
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
      if (!image.src)
        image.src = new URL("./lake-night.webp", import.meta.url).href;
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
  towers.disabled = false;
  towers.addEventListener("click", () => towers.classList.add("sweeping"));
  towers.addEventListener("animationend", () =>
    towers.classList.remove("sweeping"),
  );
  image.decoding = "async";
  showShore(root.dataset.theme === "dark");
  if (isNight()) syncTheme();
  new MutationObserver(syncTheme).observe(root, {
    attributeFilter: ["data-theme"],
  });
}
