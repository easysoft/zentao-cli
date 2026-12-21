import { copyCommand } from "./ui.js";
import {
  createDocumentSearch,
  searchExcerpt,
  type SearchEntry,
} from "./search.js";

document
  .querySelectorAll<HTMLButtonElement>("[data-doc-copy]")
  .forEach((button) => {
    button.addEventListener("click", () => {
      const code = document.getElementById(button.dataset.docCopy!);
      if (code)
        void copyCommand(code.textContent!, button, {
          multiline: true,
          message: "代码已复制",
        });
    });
  });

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

const input = document.querySelector<HTMLInputElement>("#docs-search")!;
const results = document.querySelector<HTMLUListElement>(
  "#docs-search-results",
)!;
const status = document.getElementById("docs-search-status")!;
const panel = document.getElementById("docs-search-panel")!;
const close = document.querySelector<HTMLButtonElement>("#docs-search-close")!;
let indexPromise: Promise<ReturnType<typeof createDocumentSearch>> | undefined;
let queryGeneration = 0;

function loadIndex() {
  if (!indexPromise) {
    indexPromise = fetch("./search-index.json")
      .then((response) => {
        if (!response.ok) throw new Error("Search unavailable");
        return response.json() as Promise<SearchEntry[]>;
      })
      .then(createDocumentSearch)
      .catch((error) => {
        indexPromise = undefined;
        throw error;
      });
  }
  return indexPromise;
}

function closeSearch() {
  queryGeneration++;
  panel.hidden = true;
  close.hidden = !input.value;
}

async function search() {
  const generation = ++queryGeneration;
  const query = input.value.trim().toLowerCase();
  if (!query) {
    closeSearch();
    return;
  }
  panel.hidden = false;
  close.hidden = false;
  status.textContent = "正在搜索…";
  results.replaceChildren();
  try {
    const find = await loadIndex();
    if (generation !== queryGeneration) return;
    const terms = query.split(/\s+/);
    const matches = find(query);
    panel.scrollTop = 0;
    status.textContent = matches.length
      ? `找到 ${matches.length} 个相关章节${matches.length > 12 ? "，显示前 12 项" : ""}`
      : "没有找到相关内容，试试命令名称或其他关键词。";
    for (const { entry } of matches.slice(0, 12)) {
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.href = entry.url;
      if (
        entry.url.startsWith("../index.html?agent=") &&
        terms.includes("mcp")
      ) {
        const guide = new URL(link.href);
        guide.searchParams.set("method", "mcp");
        link.href = guide.href;
      }
      const title = document.createElement("strong");
      title.textContent = entry.heading || entry.title;
      const context = document.createElement("span");
      context.textContent = entry.title;
      link.append(title, context);
      const preview = searchExcerpt(entry, terms);
      if (preview) {
        const excerpt = document.createElement("p");
        // Allow long field lists to wrap without changing the copied text.
        preview.split(",").forEach((part, index) => {
          if (index) excerpt.append(",", document.createElement("wbr"));
          excerpt.append(part);
        });
        link.append(excerpt);
      }
      link.addEventListener("click", closeSearch);
      item.append(link);
      results.append(item);
    }
  } catch {
    if (generation === queryGeneration)
      status.textContent =
        "搜索暂时不可用。请使用下方目录，或重新输入关键词重试。";
  }
}

input.addEventListener("input", (event) => {
  if (!(event instanceof InputEvent && event.isComposing)) void search();
});
input.addEventListener("compositionend", () => void search());
input.addEventListener("focus", () => {
  if (panel.hidden && input.value.trim()) void search();
});
input.addEventListener("keydown", (event) => {
  if (event.isComposing) return;
  if (panel.hidden && (event.key === "Enter" || event.key === "ArrowDown")) {
    void search();
    return;
  }
  if (event.key === "Enter" && !panel.hidden) {
    event.preventDefault();
    // A quick Enter can arrive before the first index request resolves.
    const generation = queryGeneration;
    void indexPromise
      ?.then(() => {
        if (generation === queryGeneration && document.activeElement === input)
          results.querySelector("a")?.click();
      })
      .catch(() => {
        /* The search handler displays the loading error. */
      });
  } else if (event.key === "ArrowDown") {
    const first = results.querySelector("a");
    if (first) {
      event.preventDefault();
      first.focus();
    }
  }
});
results.addEventListener("keydown", (event) => {
  const links = Array.from(results.querySelectorAll("a"));
  const current = links.indexOf(document.activeElement as HTMLAnchorElement);
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    if (event.key === "ArrowUp" && current <= 0) input.focus();
    else
      links[
        Math.max(
          0,
          Math.min(
            links.length - 1,
            current + (event.key === "ArrowDown" ? 1 : -1),
          ),
        )
      ]?.focus();
  }
});
close.addEventListener("click", () => {
  input.value = "";
  input.focus();
  closeSearch();
});
document.addEventListener("keydown", (event) => {
  if (
    event.key === "/" &&
    !event.isComposing &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !(
      event.target instanceof HTMLElement &&
      event.target.closest("input, textarea, select, [contenteditable]")
    )
  ) {
    event.preventDefault();
    input.focus();
    input.select();
  }
  if (event.key === "Escape" && !panel.hidden) {
    event.preventDefault();
    input.focus();
    closeSearch();
  }
});
document.addEventListener("click", (event) => {
  if (
    event.target instanceof Node &&
    !document.querySelector(".docs-search")!.contains(event.target)
  )
    closeSearch();
});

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
