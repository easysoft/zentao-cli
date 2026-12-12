import arrowRight from "@phosphor-icons/core/regular/arrow-right.svg?raw";
import arrowUpRight from "@phosphor-icons/core/regular/arrow-up-right.svg?raw";
import bookOpen from "@phosphor-icons/core/regular/book-open.svg?raw";
import bug from "@phosphor-icons/core/regular/bug.svg?raw";
import caretRight from "@phosphor-icons/core/bold/caret-right-bold.svg?raw";
import caretDown from "@phosphor-icons/core/regular/caret-down.svg?raw";
import check from "@phosphor-icons/core/regular/check.svg?raw";
import checkCircle from "@phosphor-icons/core/regular/check-circle.svg?raw";
import circleHalf from "@phosphor-icons/core/regular/circle-half.svg?raw";
import circleDashed from "@phosphor-icons/core/regular/circle-dashed.svg?raw";
import circle from "@phosphor-icons/core/regular/circle.svg?raw";
import copy from "@phosphor-icons/core/regular/copy.svg?raw";
import fileText from "@phosphor-icons/core/regular/file-text.svg?raw";
import githubLogo from "@phosphor-icons/core/regular/github-logo.svg?raw";
import link from "@phosphor-icons/core/regular/link-simple.svg?raw";
import list from "@phosphor-icons/core/regular/list.svg?raw";
import listBullets from "@phosphor-icons/core/regular/list-bullets.svg?raw";
import moon from "@phosphor-icons/core/regular/moon.svg?raw";
import plus from "@phosphor-icons/core/regular/plus.svg?raw";
import sun from "@phosphor-icons/core/regular/sun.svg?raw";
import terminal from "@phosphor-icons/core/bold/terminal-bold.svg?raw";
import x from "@phosphor-icons/core/regular/x.svg?raw";

const icons: Record<string, string> = {
  "arrow-right": arrowRight,
  "arrow-up-right": arrowUpRight,
  "book-open": bookOpen,
  bug,
  "caret-right": caretRight,
  "caret-down": caretDown,
  check,
  "check-circle": checkCircle,
  "circle-half": circleHalf,
  "circle-dashed": circleDashed,
  circle,
  copy,
  "file-text": fileText,
  "github-logo": githubLogo,
  link,
  list,
  "list-bullets": listBullets,
  moon,
  plus,
  sun,
  terminal,
  x,
};

function setIcon(element: HTMLElement, name: string) {
  element.innerHTML = icons[name] ?? "";
  element.setAttribute("aria-hidden", "true");
  element.querySelector("svg")?.setAttribute("focusable", "false");
}

document.querySelectorAll<HTMLElement>("[data-icon]").forEach((element) => {
  setIcon(element, element.dataset.icon!);
});

const toast = document.getElementById("copy-status")!;
let toastTimer: ReturnType<typeof setTimeout>;
export function showStatus(message: string) {
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.add("is-visible");
  toastTimer = setTimeout(() => toast.classList.remove("is-visible"), 4500);
}

export async function copyCommand(
  value: string,
  button: HTMLButtonElement,
  { multiline = false, message = "命令已复制" } = {},
) {
  // Keep keyboard focus on the control while the system clipboard is pending.
  if (button.hasAttribute("aria-busy")) return;
  button.setAttribute("aria-busy", "true");
  try {
    if (!navigator.clipboard?.writeText)
      throw new Error("Clipboard unavailable");
    // Normalize wrapped shell commands, but preserve configuration indentation.
    const command = multiline
      ? value.trim()
      : value.replace(/\s*[\r\n]+\s*/g, " ").trim();
    await navigator.clipboard.writeText(command);
    const icon = button.querySelector<HTMLElement>("[data-icon]");
    if (icon) {
      setIcon(icon, "check");
      setTimeout(() => setIcon(icon, icon.dataset.icon!), 1800);
    }
    showStatus(message);
  } catch {
    const targetId = button.dataset.copyTarget ?? button.dataset.docCopy;
    const target = targetId ? document.getElementById(targetId) : null;
    const selection = window.getSelection();
    if (target?.getClientRects().length && selection) {
      const range = document.createRange();
      range.selectNodeContents(target);
      selection.removeAllRanges();
      selection.addRange(range);
      showStatus("请手动复制已选中的文本。");
    } else {
      // The share URL and natural-language prompts have no visible source.
      window.prompt("请手动复制以下内容", value);
    }
  } finally {
    button.removeAttribute("aria-busy");
  }
}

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
  setIcon(
    themeToggle.querySelector<HTMLElement>("[data-icon]")!,
    isDark ? "sun" : "moon",
  );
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

const navigation = document.getElementById("navigation")!;
const menuToggle = document.querySelector<HTMLButtonElement>(".menu-toggle")!;
menuToggle.hidden = false;
function setMenu(open: boolean, restoreFocus = false) {
  navigation.classList.toggle("is-open", open);
  menuToggle.setAttribute("aria-expanded", String(open));
  menuToggle.setAttribute("aria-label", open ? "关闭导航菜单" : "打开导航菜单");
  setIcon(
    menuToggle.querySelector<HTMLElement>("[data-icon]")!,
    open ? "x" : "list",
  );
  if (restoreFocus) menuToggle.focus();
}
menuToggle.addEventListener("click", (event) => {
  const open = menuToggle.getAttribute("aria-expanded") !== "true";
  setMenu(open);
  if (open && event.detail === 0) navigation.querySelector("a")?.focus();
});
navigation
  .querySelectorAll("a")
  .forEach((link) => link.addEventListener("click", () => setMenu(false)));
document.addEventListener("keydown", (event) => {
  if (
    event.key === "Escape" &&
    menuToggle.getAttribute("aria-expanded") === "true"
  )
    setMenu(false, true);
});
document.addEventListener("click", (event) => {
  // Icon replacement can detach the clicked SVG before this listener runs.
  const path = event.composedPath();
  if (
    navigation.classList.contains("is-open") &&
    !path.includes(navigation) &&
    !path.includes(menuToggle)
  )
    setMenu(false);
});
matchMedia("(min-width: 768px)").addEventListener("change", () =>
  setMenu(false),
);
document.documentElement.classList.add("js-ready");
