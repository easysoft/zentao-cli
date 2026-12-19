import "./theme.js";
import {
  caretDown,
  caretRight,
  copy,
  pixelIcon,
  plug,
  terminal,
} from "./pixels.js";
import arrowRight from "@phosphor-icons/core/regular/arrow-right.svg?raw";
import arrowUpRight from "@phosphor-icons/core/regular/arrow-up-right.svg?raw";
import bug from "@phosphor-icons/core/regular/bug.svg?raw";
import fileText from "@phosphor-icons/core/regular/file-text.svg?raw";
import link from "@phosphor-icons/core/regular/link-simple.svg?raw";
import list from "@phosphor-icons/core/regular/list.svg?raw";
import listBullets from "@phosphor-icons/core/regular/list-bullets.svg?raw";
import plus from "@phosphor-icons/core/regular/plus.svg?raw";
import x from "@phosphor-icons/core/regular/x.svg?raw";

const icons: Record<string, string> = {
  "arrow-right": arrowRight,
  "arrow-up-right": arrowUpRight,
  robot: pixelIcon(
    "M7 0h2v4H7zM4 4h8v1h1v1h1v7h-1v1h-1v1H4v-1H3v-1H2V6h1V5h1zM0 8h1v4H0zM15 8h1v4h-1zM5 8h2v3H5zM9 8h2v3H9z",
  ),
  bug,
  code: pixelIcon(
    "M4 3h2v2H5v1H4v1H3v2h1v1h1v1h1v2H4v-1H3v-1H2v-1H1V9H0V7h1V6h1V5h1V4h1zM9 2h2v3h-1v3H9v3H8v3H6v-3h1V8h1V5h1zM11 3h2v1h1v1h1v2h1v2h-1v2h-1v1h-1v1h-2v-2h1v-1h1V9h1V7h-1V6h-1V5h-1z",
  ),
  history: pixelIcon(
    "M6 1h5v1h2v1h1v2h1v6h-1v2h-1v1h-2v1H6v-1H4v-1H3v-2h2v1h2v1h3v-1h2v-2h1V6h-1V4h-2V3H7v1H5v2h2v2H1V2h2v2h1V2h2zM8 5h1v3h2v2H7V5z",
  ),
  "caret-right": caretRight,
  "caret-down": caretDown,
  play: pixelIcon("M3 2h2v1h2v1h2v1h2v1h2v1h1v2h-1v1h-2v1H9v1H7v1H5v1H3z"),
  replay: pixelIcon(
    "M6 0v3h5v1h2v1h1v2h1v4h-1v2h-1v1h-2v1H5v-1H3v-1H2v-2H1V9h2v2h1v1h2v1h4v-1h2v-2h1V8h-1V6h-2V5H6v3H5V7H4V6H3V5H2V4H1V3h1V2h1V1h1V0z",
  ),
  check: pixelIcon(
    "M1 7h2v1h2v2h2V8h2V6h2V4h2V3h2v3h-2v2h-2v2H9v2H7v1H5v-1H4v-2H2V9H1z",
  ),
  square: pixelIcon("M2 2h12v12H2zM4 4v8h8V4z"),
  "square-fill": pixelIcon("M2 2h12v12H2z"),
  copy,
  "file-text": fileText,
  "github-logo": pixelIcon(
    "M5 0h6v1h2v1h1v1h1v2h1v6h-1v2h-1v1h-1v1h-2v1h-1v-4H9v-1h2v-1h1V9h1V6h-1V3h-1v1h-1v1H6V4H5V3H4v3H3v3h1v1h1v1h2v1H6v1H4v-1H3v-1H2v1h1v1h1v1h2v2H5v-1H3v-1H2v-1H1v-2H0V5h1V3h1V2h1V1h2z",
  ),
  link,
  list,
  "list-bullets": listBullets,
  plus,
  plug,
  terminal,
  server: pixelIcon(
    "M2 1h12v1h1v5h-1v2h1v5h-1v1H2v-1H1V9h1V7H1V2h1zM3 3v3h10V3zM3 10v3h10v-3zM10 4h2v1h-2zM10 11h2v1h-2z",
  ),
  question: pixelIcon(
    "M5 1h6v1h2v2h1v3h-1v1h-2v1H9v2H6V8h2V7h2V6h1V4h-1V3H6v1H5v2H2V3h1V2h2zM6 13h3v2H6z",
  ),
  search: pixelIcon(
    "M4 1h5v1h2v2h1v5h-1v1h1v1h2v2h1v2h-2v-1h-2v-2h-1v-1H9v1H4v-1H2V9H1V4h1V2h2zM4 3v1H3v5h1v1h5V9h1V4H9V3z",
  ),
  x,
};

export function setIcon(element: HTMLElement, name: string) {
  element.innerHTML = icons[name] ?? "";
  element.setAttribute("aria-hidden", "true");
  element.querySelector("svg")?.setAttribute("focusable", "false");
}

document.querySelectorAll<HTMLElement>("[data-icon]").forEach((element) => {
  setIcon(element, element.dataset.icon!);
});

const toast = document.getElementById("copy-status")!;
let toastTimer: ReturnType<typeof setTimeout>;
const iconTimers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();
export function showStatus(message: string, duration = 4500) {
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.add("is-visible");
  toastTimer = setTimeout(() => toast.classList.remove("is-visible"), duration);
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
      clearTimeout(iconTimers.get(icon));
      setIcon(icon, "check");
      iconTimers.set(
        icon,
        setTimeout(() => setIcon(icon, icon.dataset.icon!), 1800),
      );
    }
    showStatus(message, 1800);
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
