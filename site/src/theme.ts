import moon from "@phosphor-icons/core/regular/moon.svg?raw";
import sun from "@phosphor-icons/core/regular/sun.svg?raw";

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
  const icon = themeToggle.querySelector("svg")!;
  icon.setAttribute("aria-hidden", "true");
  icon.setAttribute("focusable", "false");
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
