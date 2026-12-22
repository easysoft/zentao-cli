import { copyCommand } from "./ui.js";
import "./palette.js";

const copyPage = document.querySelector<HTMLButtonElement>("[data-copy-page]");
if (copyPage && !location.pathname.endsWith("/docs/index.html") && !location.pathname.endsWith("/docs/") && !location.pathname.endsWith("/docs")) {
  copyPage.hidden = false;
  copyPage.addEventListener("click", () => {
    const markdown = location.pathname.replace(/\.html$/, ".md").replace(/\/docs\/?$/, "/docs/overview.md");
    void fetch(markdown)
      .then((response) => {
        if (!response.ok) throw new Error("missing");
        return response.text();
      })
      .then((text) =>
        copyCommand(text, copyPage, { multiline: true, message: "本页 Markdown 已复制" }),
      )
      .catch(() => {
        copyPage.textContent = "无法复制";
      });
  });
}

document
  .querySelectorAll<HTMLButtonElement>("[data-doc-copy]")
  .forEach((button) => {
    button.addEventListener("click", () => {
      const target = document.getElementById(button.dataset.docCopy!);
      if (!target) return;
      const commands = [
        ...target.querySelectorAll<HTMLElement>("[data-command]"),
      ].filter((line) => !line.closest(".is-alt"));
      const text = commands.length
        ? commands.map((line) => line.textContent!.trim()).join("\n")
        : target.textContent!;
      void copyCommand(text, button, {
        multiline: true,
        message: commands.length ? "命令已复制" : "代码已复制",
      });
    });
  });

document
  .querySelectorAll<HTMLElement>("[data-install-switch]")
  .forEach((group) => {
    const tabs = [
      ...group.querySelectorAll<HTMLButtonElement>("[data-install]"),
    ];
    const show = (method: string) => {
      tabs.forEach((tab) =>
        tab.setAttribute("aria-selected", String(tab.dataset.install === method)),
      );
      group
        .querySelectorAll<HTMLElement>("[data-install-command]")
        .forEach((panel) => {
          panel.classList.toggle("is-alt", panel.dataset.installCommand !== method);
        });
    };
    tabs.forEach((tab, index) => {
      tab.addEventListener("click", () => show(tab.dataset.install!));
      tab.addEventListener("keydown", (event) => {
        const step =
          event.key === "ArrowRight" || event.key === "ArrowDown"
            ? 1
            : event.key === "ArrowLeft" || event.key === "ArrowUp"
              ? -1
              : 0;
        if (!step) return;
        event.preventDefault();
        const next = tabs[(index + step + tabs.length) % tabs.length]!;
        next.focus();
        show(next.dataset.install!);
      });
    });
  });

const changelogFilters = [
  ...document.querySelectorAll<HTMLButtonElement>("[data-changelog-filter]"),
];
if (changelogFilters.length) {
  const show = (kind: string) => {
    changelogFilters.forEach((button) =>
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.changelogFilter === kind),
      ),
    );
    document
      .querySelectorAll<HTMLElement>(".changelog-release")
      .forEach((release) => {
        let visible = kind === "all";
        release
          .querySelectorAll<HTMLElement>(".changelog-group")
          .forEach((group) => {
            const match = kind === "all" || group.dataset.kind === kind;
            group.hidden = !match;
            if (match && kind !== "all") visible = true;
          });
        release.hidden = !visible;
      });
  };
  changelogFilters.forEach((button) =>
    button.addEventListener("click", () => show(button.dataset.changelogFilter!)),
  );
}

// Native details keep both navigation lists available without JavaScript.
const compact = matchMedia("(max-width: 1100px)");
const mobile = matchMedia("(max-width: 767px)");
const navigation =
  document.querySelector<HTMLDetailsElement>("#docs-navigation")!;
const toc = document.querySelector<HTMLDetailsElement>("#docs-toc-details")!;
function adaptNavigation() {
  navigation.open = !mobile.matches;
  toc.open = !compact.matches;
  if (navigation.open)
    navigation
      .querySelector('[aria-current="page"]')
      ?.scrollIntoView({ block: "nearest" });
}
adaptNavigation();
compact.addEventListener("change", adaptNavigation);
mobile.addEventListener("change", adaptNavigation);

// Reveal folded examples when arriving at a heading from a deep link or search.
function revealAnchor() {
  let anchor: string;
  try {
    anchor = decodeURIComponent(location.hash.slice(1));
  } catch {
    return;
  }
  const target = anchor ? document.getElementById(anchor) : null;
  if (!target) return;
  let parent = target.parentElement;
  let revealed = false;
  while (parent) {
    if (parent instanceof HTMLDetailsElement && !parent.open) {
      parent.open = true;
      revealed = true;
    }
    parent = parent.parentElement;
  }
  if (revealed) target.scrollIntoView({ block: "start" });
}
revealAnchor();
window.addEventListener("hashchange", revealAnchor);

// Only track headings represented in the visible outline. Some documents
// have hundreds of entries, so use binary search and update just two links.
const outline = Array.from(
  document.querySelectorAll<HTMLAnchorElement>(".docs-toc-link"),
).flatMap((link) => {
  const heading = document.getElementById(
    decodeURIComponent(link.hash.slice(1)),
  );
  return heading ? [{ link, heading }] : [];
});
let current: HTMLAnchorElement | undefined;
let scheduled = false;
function updateOutline() {
  scheduled = false;
  if (!toc.open) return;
  const top =
    document.querySelector(".header")!.getBoundingClientRect().bottom + 48;
  let low = 0;
  let high = outline.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (outline[mid]!.heading.getBoundingClientRect().top <= top) low = mid + 1;
    else high = mid;
  }
  const link = outline[Math.max(0, low - 1)]?.link;
  if (link === current) return;
  current?.removeAttribute("aria-current");
  current = link;
  current?.setAttribute("aria-current", "location");
  if (current && !compact.matches) {
    const list = current.closest("nav")!;
    const rect = current.getBoundingClientRect();
    const bounds = list.getBoundingClientRect();
    if (rect.top < bounds.top || rect.bottom > bounds.bottom)
      list.scrollTop += rect.top - bounds.top - list.clientHeight / 2;
  }
}
function scheduleOutline() {
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(updateOutline);
}
window.addEventListener("scroll", scheduleOutline, { passive: true });
window.addEventListener("resize", scheduleOutline);
toc.addEventListener("toggle", scheduleOutline);
updateOutline();
