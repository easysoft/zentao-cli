import { pixelIcon } from "./pixels.js";

const moon = pixelIcon(
  "M6 1h3v1H8v4h1v2h2v1h4v1h-1v2h-1v1h-2v1H9v1H6v-1H4v-1H3v-1H2v-2H1V6h1V4h1V3h1V2h2zM6 3H5v1H4v1H3v6h1v1h2v1h4v-1h2v-1H9v-1H7V8H6z",
);
const sun = pixelIcon(
  "M7 0h2v3H7zM7 13h2v3H7zM0 7h3v2H0zM13 7h3v2h-3zM2 2h2v2H2zM12 2h2v2h-2zM2 12h2v2H2zM12 12h2v2h-2zM6 4h4v1h1v1h1v4h-1v1h-1v1H6v-1H5v-1H4V6h1V5h1zM6 6v4h4V6z",
);

const themeToggle = document.querySelector<HTMLButtonElement>(".theme-toggle")!;
const systemTheme = matchMedia("(prefers-color-scheme: dark)");
let manualTheme = false;
try {
  manualTheme = ["light", "dark"].includes(
    localStorage.getItem("zentao-site-theme") ?? "",
  );
} catch {
  /* Storage is optional. */
}
function syncThemeButton() {
  const isDark = document.documentElement.dataset.theme === "dark";
  const label = isDark ? "切换浅色模式" : "切换深色模式";
  themeToggle.setAttribute("aria-label", label);
  themeToggle.title = label;
  themeToggle.innerHTML = isDark ? sun : moon;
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
syncThemeButton();
themeToggle.addEventListener("click", () => {
  const theme =
    document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = theme;
  manualTheme = true;
  try {
    localStorage.setItem("zentao-site-theme", theme);
  } catch {
    /* The in-memory choice still works. */
  }
  syncThemeButton();
});
systemTheme.addEventListener("change", (event) => {
  if (manualTheme) return;
  document.documentElement.dataset.theme = event.matches ? "dark" : "light";
  syncThemeButton();
});
