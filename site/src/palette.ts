import { setIcon } from "./ui.js";
import {
  createDocumentSearch,
  groupMatches,
  searchExcerpt,
  type SearchEntry,
  type SearchMatch,
} from "./search.js";

const perGroup = 5;
const trigger = document.querySelector<HTMLButtonElement>(".search-trigger")!;
const docs = new URL(trigger.dataset.docs!, location.href);
const explorer = document.body.classList.contains("explorer-page");
const modifier = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl ";
trigger.querySelector("kbd")!.textContent = `${modifier}K`;

/** Shown before typing, so the panel is useful as a menu too. */
const shortcuts: SearchEntry[] = [
  {
    heading: "查找命令",
    summary: "按模块浏览全部命令和参数",
    url: "./command-explorer.html",
  },
  {
    heading: "接入 Agent",
    summary: "Claude Code、Codex、Cursor 等客户端",
    url: "../index.html#agents",
  },
  {
    heading: "安装 CLI",
    summary: "安装、登录并运行第一条查询",
    url: "../index.html#start",
  },
  {
    heading: "部署 MCP",
    summary: "为团队搭建远程服务",
    url: "../index.html#deploy",
  },
  {
    heading: "错误排查",
    summary: "按错误码查找原因和处理办法",
    url: "./errors.html",
  },
].map((entry) => ({ ...entry, title: "", text: "" }));

const dialog = document.createElement("dialog");
dialog.className = "palette";
dialog.setAttribute("aria-label", "搜索文档和命令");
dialog.innerHTML = `<div class="palette-panel">
  <div class="palette-field">
    <span class="palette-icon"></span>
    <input type="text" inputmode="search" enterkeyhint="go" role="combobox" aria-label="搜索命令、指南或错误码"
      aria-expanded="true" aria-controls="palette-results" aria-autocomplete="list"
      placeholder="搜索命令、指南或错误码" autocomplete="off" autocapitalize="off" spellcheck="false">
    <button type="button" class="palette-close" aria-label="关闭搜索">esc</button>
  </div>
  <div class="palette-body">
    <p class="palette-status" role="status"></p>
    <div id="palette-results" role="listbox" aria-label="搜索结果"></div>
  </div>
  <p class="palette-keys" aria-hidden="true"><span><kbd>↑</kbd><kbd>↓</kbd>选择</span><span><kbd>↵</kbd>打开</span><span><kbd>esc</kbd>关闭</span></p>
</div>`;
document.body.append(dialog);
const input = dialog.querySelector("input")!;
const body = dialog.querySelector<HTMLElement>(".palette-body")!;
const status = dialog.querySelector<HTMLElement>(".palette-status")!;
const list = dialog.querySelector<HTMLElement>("#palette-results")!;
setIcon(dialog.querySelector<HTMLElement>(".palette-icon")!, "search");

type Search = ReturnType<typeof createDocumentSearch>;
let index: Promise<Search> | undefined;
/** The index is large, so it is only fetched once someone reaches for search. */
function loadIndex() {
  index ??= fetch(new URL("search-index.json", docs))
    .then((response) => {
      if (!response.ok) throw new Error("Search unavailable");
      return response.json() as Promise<SearchEntry[]>;
    })
    .then(createDocumentSearch)
    .catch((error) => {
      index = undefined;
      throw error;
    });
  return index;
}
const preload = () => void loadIndex().catch(() => {});

let options: HTMLElement[] = [];
let active = -1;
function activate(position: number, scroll = true) {
  options[active]?.setAttribute("aria-selected", "false");
  active = options.length ? (position + options.length) % options.length : -1;
  const option = options[active];
  if (!option) {
    input.removeAttribute("aria-activedescendant");
    return;
  }
  option.setAttribute("aria-selected", "true");
  input.setAttribute("aria-activedescendant", option.id);
  // Keep the group label in view together with its first result.
  if (scroll)
    (option.previousElementSibling?.matches(".palette-label")
      ? option.previousElementSibling
      : option
    ).scrollIntoView({ block: "nearest" });
  if (scroll) option.scrollIntoView({ block: "nearest" });
}

function highlight(text: string, words: string[]) {
  const pattern = [...words]
    .sort((a, b) => b.length - a.length)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|");
  const parts = pattern ? text.split(new RegExp(`(${pattern})`, "gi")) : [text];
  return parts.filter(Boolean).map((part) => {
    if (!words.includes(part.toLowerCase())) return part;
    const mark = document.createElement("mark");
    mark.textContent = part;
    return mark;
  });
}

function destination(entry: SearchEntry, words: string[]) {
  const url = new URL(entry.url, docs);
  if (url.searchParams.has("agent") && words.includes("mcp"))
    url.searchParams.set("method", "mcp");
  // The homepage is usually open without its file name. Stay on that page.
  if (url.pathname === `${location.pathname}index.html`)
    url.pathname = location.pathname;
  return url.href;
}

function renderOption({ entry, words }: SearchMatch) {
  const link = document.createElement("a");
  link.className = "palette-option";
  link.href = destination(entry, words);
  link.setAttribute("role", "option");
  link.tabIndex = -1;
  const title = document.createElement("strong");
  title.append(...highlight(entry.heading || entry.title, words));
  title.classList.toggle("is-code", entry.kind === "command");
  link.append(title);
  if (entry.title && entry.kind !== "command" && entry.title !== entry.heading) {
    const context = document.createElement("span");
    context.className = "palette-context";
    context.textContent = entry.title;
    link.append(context);
  }
  const preview = searchExcerpt(entry, words);
  if (preview) {
    const excerpt = document.createElement("span");
    excerpt.className = "palette-excerpt";
    excerpt.append(...highlight(preview, words));
    link.append(excerpt);
  }
  return link;
}

function renderGroup(label: string, items: SearchMatch[], limit = perGroup) {
  const group = document.createElement("div");
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", label);
  const heading = document.createElement("p");
  heading.className = "palette-label";
  heading.setAttribute("aria-hidden", "true");
  heading.textContent = label;
  group.append(heading, ...items.slice(0, limit).map(renderOption));
  // A single hidden result takes no more room than the control to reveal it.
  if (items.length > limit + 1) {
    const more = document.createElement("button");
    more.type = "button";
    more.className = "palette-more";
    more.setAttribute("role", "option");
    more.tabIndex = -1;
    more.textContent = `显示全部 ${items.length} 条`;
    more.addEventListener("click", () => {
      const position = options.indexOf(more);
      group.append(...items.slice(limit).map(renderOption));
      more.remove();
      collectOptions(position);
      input.focus();
    });
    group.append(more);
  } else group.append(...items.slice(limit).map(renderOption));
  return group;
}

function collectOptions(position = 0) {
  options = Array.from(list.querySelectorAll<HTMLElement>('[role="option"]'));
  options.forEach((option, index) => {
    option.id = `palette-option-${index}`;
    option.setAttribute("aria-selected", "false");
  });
  active = -1;
  activate(position, position > 0);
}

let generation = 0;
let pending: Promise<void> = Promise.resolve();
async function search() {
  const current = ++generation;
  const query = input.value.trim();
  if (!query) {
    status.textContent = "";
    list.replaceChildren(
      renderGroup(
        "常用入口",
        shortcuts.map((entry) => ({ entry, score: 0, words: [] })),
      ),
    );
    collectOptions();
    return;
  }
  // Leave the previous results in place while typing. Only a first load waits.
  const loading = setTimeout(() => {
    status.textContent = "正在搜索…";
  }, 120);
  try {
    const matches = (await loadIndex())(query);
    if (current !== generation) return;
    status.textContent = !matches.length
      ? `没有找到“${query}”。换个说法，或试试命令名称、错误码。`
      : matches[0]!.partial
        ? "没有完全匹配的内容，以下结果包含部分关键词。"
        : "";
    list.replaceChildren(
      ...groupMatches(matches).map(({ label, items }) =>
        renderGroup(label, items),
      ),
    );
    collectOptions();
    body.scrollTop = 0;
  } catch {
    if (current !== generation) return;
    list.replaceChildren();
    collectOptions();
    status.textContent = "搜索暂时不可用，请检查网络后重试。";
  } finally {
    clearTimeout(loading);
  }
}
function update() {
  pending = search();
}

function open() {
  if (dialog.open) return;
  dialog.showModal();
  preload();
  update();
  input.select();
}
trigger.addEventListener("click", open);
trigger.addEventListener("pointerenter", preload, { once: true });
trigger.hidden = false;

input.addEventListener("input", (event) => {
  if (!(event instanceof InputEvent && event.isComposing)) update();
});
input.addEventListener("compositionend", update);
input.addEventListener("keydown", (event) => {
  if (event.isComposing) return;
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    activate(active + (event.key === "ArrowDown" ? 1 : -1));
  } else if (event.key === "Enter") {
    event.preventDefault();
    const { metaKey, ctrlKey } = event;
    // A quick Enter can arrive before the first index request resolves.
    void pending.then(() => {
      if (dialog.open)
        options[active]?.dispatchEvent(
          new MouseEvent("click", {
            bubbles: true,
            cancelable: true,
            metaKey,
            ctrlKey,
          }),
        );
    });
  }
});
list.addEventListener("pointermove", (event) => {
  const option = (event.target as Element).closest<HTMLElement>(
    '[role="option"]',
  );
  if (option && options[active] !== option)
    activate(options.indexOf(option), false);
});
dialog.addEventListener("click", (event) => {
  const target = event.target as Element;
  const link = target.closest("a");
  if (link ? !event.metaKey && !event.ctrlKey : target === dialog)
    dialog.close();
});
dialog
  .querySelector(".palette-close")!
  .addEventListener("click", () => dialog.close());

// Capture the shortcut before the command reader, which binds the same keys to
// its own filter.
window.addEventListener(
  "keydown",
  (event) => {
    if (event.isComposing || event.altKey) return;
    const command = event.metaKey || event.ctrlKey;
    const editing =
      event.target instanceof HTMLElement &&
      event.target.closest("input, textarea, select, [contenteditable]");
    const shortcut = command
      ? event.key.toLowerCase() === "k"
      : event.key === "/" && !editing && !explorer && !dialog.open;
    if (!shortcut) return;
    event.preventDefault();
    event.stopPropagation();
    if (dialog.open) dialog.close();
    else open();
  },
  true,
);
