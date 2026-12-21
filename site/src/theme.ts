import { moon, sun } from "./pixels.js";

const themeToggle = document.querySelector<HTMLButtonElement>(".theme-toggle")!;
const homeHeader = themeToggle.closest(".home .header");
const homeHero = document.querySelector<HTMLElement>(".home .hero");
const systemTheme = matchMedia("(prefers-color-scheme: dark)");
let manualTheme = false;
try {
  manualTheme = ["light", "dark"].includes(
    localStorage.getItem("zentao-site-theme") ?? "",
  );
} catch {
  /* Storage is optional. */
}
// Over the lake the button follows the visible sky, even when a turn has
// temporarily changed it. Only an explicit click stores a site preference.
function visibleDark() {
  if (homeHeader?.classList.contains("over-hero") && homeHero?.dataset.shore)
    return homeHero.dataset.shore === "night";
  return document.documentElement.dataset.theme === "dark";
}
function syncThemeButton() {
  const isDark = visibleDark();
  const label = isDark ? "切换浅色模式" : "切换深色模式";
  if (themeToggle.title === label) return;
  themeToggle.setAttribute("aria-label", label);
  themeToggle.title = label;
  themeToggle.innerHTML = isDark ? sun : moon;
}
function syncTheme() {
  syncThemeButton();
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute(
      "content",
      getComputedStyle(document.documentElement)
        .getPropertyValue("--page")
        .trim(),
    );
}
themeToggle.hidden = false;
syncTheme();
if (homeHeader && homeHero) {
  const observer = new MutationObserver(syncThemeButton);
  observer.observe(homeHero, { attributeFilter: ["data-shore"] });
  observer.observe(homeHeader, { attributeFilter: ["class"] });
}
themeToggle.addEventListener("click", () => {
  const theme = visibleDark() ? "light" : "dark";
  document.documentElement.dataset.theme = theme;
  manualTheme = true;
  try {
    localStorage.setItem("zentao-site-theme", theme);
  } catch {
    /* The in-memory choice still works. */
  }
  syncTheme();
});
systemTheme.addEventListener("change", (event) => {
  if (manualTheme) return;
  document.documentElement.dataset.theme = event.matches ? "dark" : "light";
  syncTheme();
});
