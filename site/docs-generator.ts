import { readFileSync, readdirSync } from "node:fs";
import { dirname, resolve, posix } from "node:path";
import { fileURLToPath } from "node:url";
import MarkdownIt, { type Token } from "markdown-it";
import GithubSlugger from "github-slugger";
import sanitizeHtml from "sanitize-html";
import type { Plugin } from "vite";
import {
  commandCoverage,
  linkRepositoryReport,
  readCommandReference,
  renderCommandExplorer,
} from "./command-explorer.js";
import { loadBrand } from "../scripts/brand-config.js";
import { agentGuides } from "./src/agent-guides.js";
import type { SearchEntry, SearchKind } from "./src/search.js";

const siteRoot = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = process.env.CLI_DOCUMENT_ROOT || resolve(siteRoot, "..");
const docsDirectory = resolve(repositoryRoot, "docs");
const templatePath = resolve(siteRoot, "docs-template.html");
const explorerPath = resolve(docsDirectory, "command-reference.html");
const repositoryUrl = "https://github.com/easysoft/zentao-cli/blob/main/";
const selectedBrand = loadBrand(process.env.CLI_BRAND_FILE);

export type DocumentationSource = {
  sourcePath: string;
  fileName: string;
  title: string;
};

export type DocumentationHeading = {
  title: string;
  id: string;
  level: number;
};

export type DocumentationPage = DocumentationSource & {
  description: string;
  content: string;
  headings: DocumentationHeading[];
  search: SearchEntry[];
};

const agentsDocument = `use-${selectedBrand?.commandName ?? "zentao"}-in-agents`;
const standaloneDeployment = "mcp-server-standalone.html";

const preferredDocuments: DocumentationSource[] = [
  { sourcePath: "README.md", fileName: "overview.html", title: "项目概览" },
  {
    sourcePath: "README.en.md",
    fileName: "overview.en.html",
    title: "Overview (English)",
  },
  {
    sourcePath: `docs/${agentsDocument}.md`,
    fileName: `${agentsDocument}.html`,
    title: "在 Agent 中使用",
  },
  {
    sourcePath: "docs/cli-usage.md",
    fileName: "cli-usage.html",
    title: "CLI 核心功能",
  },
  {
    sourcePath: "docs/command-guide.md",
    fileName: "command-guide.html",
    title: "命令格式与示例",
  },
  {
    sourcePath: "docs/command-reference.md",
    fileName: "command-reference.html",
    title: "完整命令参考",
  },
  { sourcePath: "docs/errors.md", fileName: "errors.html", title: "错误排查" },
  {
    sourcePath: "docs/mcp-user-guide.md",
    fileName: "mcp-user-guide.html",
    title: "接入远程 MCP",
  },
  {
    sourcePath: "docs/mcp-server.md",
    fileName: "mcp-server.html",
    title: "部署 MCP 服务",
  },
  {
    sourcePath: "docs/mcp-server-standalone.md",
    fileName: standaloneDeployment,
    title: "MCP 部署指南（独立版）",
  },
  {
    sourcePath: "docs/development.md",
    fileName: "development.html",
    title: "开发指引",
  },
  {
    sourcePath: "docs/implementation.md",
    fileName: "implementation.html",
    title: "技术方案与实现",
  },
  {
    sourcePath: "docs/roadmap.md",
    fileName: "roadmap.html",
    title: "后续计划",
  },
  { sourcePath: "CHANGES.md", fileName: "changelog.html", title: "更新日志" },
];

/** Notes for contributors, kept below everything a user is likely to need. */
const projectDocuments = new Set([
  "development.html",
  "implementation.html",
  "roadmap.html",
  "changelog.html",
]);
function searchKind(fileName: string): SearchKind {
  if (fileName === "command-reference.html") return "command";
  if (fileName === "errors.html") return "error";
  return projectDocuments.has(fileName) ? "project" : "guide";
}

const rawHtmlTags = new Set(["a", "br", "details", "summary"]);

const shellLanguages = new Set(["bash", "sh", "shell"]);

function highlightShell(command: string): string {
  let html = "";
  let index = 0;
  let start = true;
  while (index < command.length) {
    const character = command[index]!;
    if (character === "'" || character === '"') {
      const end = command.indexOf(character, index + 1);
      const slice = command.slice(index, end < 0 ? command.length : end + 1);
      html += `<span class="tok-string">${escapeHtml(slice)}</span>`;
      index += slice.length;
      start = false;
      continue;
    }
    if (/\s/.test(character)) {
      html += character;
      index++;
      continue;
    }
    let end = index;
    while (
      end < command.length &&
      !/\s/.test(command[end]!) &&
      command[end] !== "'" &&
      command[end] !== '"'
    )
      end++;
    const word = command.slice(index, end);
    const kind =
      word === "|" || word === "&&" || word === ";"
        ? ""
        : start
          ? "tok-cmd"
          : word.startsWith("-")
            ? "tok-flag"
            : "";
    html += kind
      ? `<span class="${kind}">${escapeHtml(word)}</span>`
      : escapeHtml(word);
    start = word === "|" || word === "&&" || word === ";";
    index = end;
  }
  return html;
}

function highlightJson(source: string): string {
  let html = "";
  let last = 0;
  for (const match of source.matchAll(
    /"(?:\\.|[^"\\])*"|true|false|null|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g,
  )) {
    html += escapeHtml(source.slice(last, match.index));
    const token = match[0];
    const kind = token.startsWith('"')
      ? /^\s*:/.test(source.slice(match.index! + token.length))
        ? "tok-key"
        : "tok-string"
      : "tok-flag";
    html += `<span class="${kind}">${escapeHtml(token)}</span>`;
    last = match.index! + token.length;
  }
  return html + escapeHtml(source.slice(last));
}

function splitShellLine(line: string) {
  const trimmed = line.trim();
  if (!trimmed) return { blank: true, command: "", note: "" };
  if (trimmed.startsWith("#")) return { blank: false, command: "", note: trimmed };
  let quote = "";
  for (let index = 0; index < line.length; index++) {
    const character = line[index]!;
    if (quote) {
      if (character === quote) quote = "";
      continue;
    }
    if (character === "'" || character === '"') quote = character;
    else if (character === "#" && /\s/.test(line[index - 1] ?? " "))
      return {
        blank: false,
        command: line.slice(0, index).trim().replace(/^\$\s+/, ""),
        note: line.slice(index).trim(),
      };
  }
  return {
    blank: false,
    command: trimmed.replace(/^\$\s+/, ""),
    note: "",
  };
}

function installAlternative(line: string) {
  const match = line
    .trim()
    .match(
      /^#\s*(bun install -g \S+|npx \S+|pnpm dlx \S+|npm install -g \S+)/,
    );
  if (!match) return;
  const command = match[1]!;
  const method = command.startsWith("bun ")
    ? "bun"
    : command.startsWith("npx ")
      ? "npx"
      : command.startsWith("pnpm ")
        ? "pnpm"
        : "npm";
  return { method, command };
}

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character]!,
  );
}

export function getDocumentationSources(): DocumentationSource[] {
  const names = readdirSync(docsDirectory)
    .filter((name) => name.endsWith(".md"))
    .sort();
  const sourcePaths = new Set([
    "README.md",
    "README.en.md",
    "CHANGES.md",
    ...names.map((name) => `docs/${name}`),
  ]);
  const sources = preferredDocuments.filter((document) =>
    sourcePaths.has(document.sourcePath),
  );
  const knownSources = new Set(sources.map((document) => document.sourcePath));
  for (const name of names) {
    const sourcePath = `docs/${name}`;
    if (!knownSources.has(sourcePath)) {
      const source = readFileSync(resolve(repositoryRoot, sourcePath), "utf8");
      sources.splice(sources.length - 1, 0, {
        sourcePath,
        fileName: name.replace(/\.md$/, ".html"),
        title: source.match(/^#\s+(.+)$/m)?.[1] || name.replace(/\.md$/, ""),
      });
    }
  }
  return sources;
}

/** Resolve links relative to the Markdown source, then make document routes local. */
export function rewriteDocumentationLink(
  href: string,
  sourcePath: string,
  sources: DocumentationSource[] = getDocumentationSources(),
  image = false,
): string {
  if (!href || href.startsWith("#") || href.startsWith("?")) return href;
  const parts = href.match(/^([^?#]*)(\?[^#]*)?(#.*)?$/);
  if (!parts) return href;
  const [, rawPath, query = "", hash = ""] = parts;
  // Keep homepage shortcuts on the current site, including subdirectory deployments.
  if (rawPath === "https://zentao-cli.catou.se/" && hash)
    return `../index.html${query}${hash}`;
  let repositoryPath: string;
  try {
    if (/^(?:[a-z][a-z\d+.-]*:)?\/\//i.test(rawPath)) {
      const url = new URL(rawPath, "https://github.com");
      const githubMatch =
        url.hostname === "github.com"
          ? url.pathname.match(
              /^\/easysoft\/zentao-cli\/(?:blob|raw)\/[^/]+\/(.+)$/i,
            )
          : url.hostname === "raw.githubusercontent.com"
            ? url.pathname.match(/^\/easysoft\/zentao-cli\/[^/]+\/(.+)$/i)
            : null;
      if (!githubMatch) return href;
      repositoryPath = decodeURIComponent(githubMatch[1]);
    } else if (/^[a-z][a-z\d+.-]*:/i.test(rawPath)) {
      return href;
    } else {
      const path = decodeURIComponent(rawPath);
      repositoryPath = path.startsWith("/")
        ? posix.normalize(path.slice(1))
        : posix.normalize(posix.join(posix.dirname(sourcePath), path));
    }
  } catch {
    return href;
  }
  if (repositoryPath === "docs/command-reference.html") {
    return `command-explorer.html${query}${hash}`;
  }
  const target = sources.find(
    (document) => document.sourcePath === repositoryPath,
  );
  if (target) return `${target.fileName}${query}${hash}`;
  if (selectedBrand && repositoryPath === "LICENSE") return "../LICENSE";
  const encodedPath = repositoryPath
    .split("/")
    .map(encodeURIComponent)
    .join("/");
  return `${image ? "https://raw.githubusercontent.com/easysoft/zentao-cli/main/" : repositoryUrl}${encodedPath}${query}${hash}`;
}

function preserveRawHtml(content: string): string {
  // Unknown tags are literal CLI placeholders. Keep their spelling before parsing HTML.
  return content.replace(/<\/?([a-z][\w:-]*)\b[^>]*>/gi, (tag, name: string) =>
    rawHtmlTags.has(name.toLowerCase()) ? tag : escapeHtml(tag),
  );
}

function rawText(content: string): string {
  return content
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<\/?(?:a|br|details|summary)\b[^>]*>/gi, " ");
}

function inlineText(tokens: Token[] | null): string {
  return (tokens || [])
    .map((token) => {
      if (token.type === "softbreak" || token.type === "hardbreak") return " ";
      if (token.type === "task_checkbox")
        return token.meta?.checked ? "已完成 " : "未完成 ";
      if (token.children) return inlineText(token.children);
      if (token.type === "html_inline") return rawText(token.content);
      return token.content;
    })
    .join("");
}

function plainTokenText(token: Token): string {
  if (token.type === "inline") return inlineText(token.children);
  if (token.type === "html_block") return rawText(token.content);
  if (token.type === "fence" || token.type === "code_block")
    return token.content;
  return "";
}

function walkTokens(tokens: Token[], visit: (token: Token) => void): void {
  for (const token of tokens) {
    visit(token);
    if (token.children) walkTokens(token.children, visit);
  }
}

export function renderMarkdownDocumentation(
  source: string,
  document: DocumentationSource,
  sources: DocumentationSource[] = getDocumentationSources(),
): DocumentationPage {
  const md = new MarkdownIt({ html: true, linkify: true, typographer: false });
  const slugger = new GithubSlugger();
  // Registry badges belong on the repository page. Avoid third-party image
  // requests and late layout shifts in the static documentation.
  if (/^README(\.en)?\.md$/.test(document.sourcePath)) {
    source = source
      .replace(/^# Zentao CLI$/m, "# ZenTao CLI")
      .replace(/^!\[npm\]\(https:\/\/img\.shields\.io\/.*$/m, "");
  }
  const tokens = md.parse(source, {});
  const headings: DocumentationHeading[] = [];
  const headingMetadata = new Map<Token, DocumentationHeading>();
  const explicitIds = new Set<string>();
  const admonitionLabels: Record<string, string> = {
    NOTE: "说明",
    TIP: "提示",
    IMPORTANT: "重要提示",
    WARNING: "注意",
    CAUTION: "警告",
  };
  for (let index = 2; index < tokens.length; index++) {
    const token = tokens[index];
    if (token.type !== "inline" || tokens[index - 1].type !== "paragraph_open")
      continue;
    if (tokens[index - 2].type === "blockquote_open") {
      const admonition = token.content.match(
        /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?=\s|$)/,
      );
      if (admonition) {
        token.content = `${admonitionLabels[admonition[1]]}：${token.content.slice(admonition[0].length)}`;
        token.children = md.parseInline(token.content, {})[0].children;
      }
    }
    if (tokens[index - 2].type !== "list_item_open") continue;
    const task = token.content.match(/^\[([ xX])\]\s+/);
    if (!task) continue;
    const checkbox = new MarkdownIt.Token("task_checkbox", "input", 0);
    checkbox.meta = { checked: task[1].toLowerCase() === "x" };
    token.content = token.content.slice(task[0].length);
    token.children = [
      checkbox,
      ...(md.parseInline(token.content, {})[0].children || []),
    ];
    tokens[index - 2].attrJoin("class", "doc-task-list-item");
  }
  walkTokens(tokens, (token) => {
    if (token.type === "html_inline" || token.type === "html_block") {
      for (const match of token.content.matchAll(
        /<a\s[^>]*\bid\s*=\s*["']([^"']+)["'][^>]*>/gi,
      )) {
        explicitIds.add(match[1]);
        slugger.occurrences[match[1]] = 0;
      }
    }
    if (token.type === "link_open") {
      token.attrSet(
        "href",
        rewriteDocumentationLink(
          String(token.attrGet("href") || ""),
          document.sourcePath,
          sources,
        ),
      );
    }
    if (token.type === "image") {
      token.attrSet(
        "src",
        rewriteDocumentationLink(
          String(token.attrGet("src") || ""),
          document.sourcePath,
          sources,
          true,
        ),
      );
    }
  });
  // Give each CLI error code a stable address, for search results and CLI output.
  const errorRows = new Map<Token, { code: string; cause: string }>();
  if (document.sourcePath === "docs/errors.md")
    for (const [index, token] of tokens.entries()) {
      const cell = tokens[index + 2];
      if (token.type !== "tr_open" || !/^\d{4}$/.test(cell?.content ?? ""))
        continue;
      const code = cell!.content;
      token.attrSet("id", `e${code}`);
      token.attrSet("class", "doc-error");
      errorRows.set(token, {
        code: `E${code}`,
        cause: inlineText(tokens[index + 5]?.children ?? null),
      });
      cell!.children = md.parseInline(`[${code}](#e${code})`, {})[0].children;
    }
  let introAnchor = "";
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (token.type !== "heading_open") continue;
    const title = inlineText(tokens[index + 1]?.children || null);
    const id = slugger.slug(title);
    const heading = { title, id, level: Number(token.tag.slice(1)) };
    token.attrSet("id", id);
    token.attrSet("aria-label", title);
    headingMetadata.set(token, heading);
    headingMetadata.set(tokens[index + 2], heading);
    if (!introAnchor && heading.level === 1) introAnchor = id;
    if (heading.level === 2 || heading.level === 3) headings.push(heading);
  }
  md.renderer.rules.html_inline = (items, index) =>
    preserveRawHtml(items[index].content);
  md.renderer.rules.html_block = md.renderer.rules.html_inline;
  md.renderer.rules.heading_open = (items, index, options, _env, renderer) => {
    const marker =
      items[index].tag === "h1" ? '<span data-icon="terminal"></span>' : "";
    return renderer.renderToken(items, index, options) + marker;
  };
  md.renderer.rules.heading_close = (items, index, options, _env, renderer) => {
    const heading = headingMetadata.get(items[index]);
    const anchor = heading
      ? `<a class="doc-heading-anchor" href="#${escapeHtml(heading.id)}" aria-label="定位到${escapeHtml(heading.title)}">#</a>`
      : "";
    return `${anchor}${renderer.renderToken(items, index, options)}`;
  };
  md.renderer.rules.table_open = () => '<div class="doc-table-wrap"><table>\n';
  md.renderer.rules.table_close = () => "</table></div>\n";
  md.renderer.rules.task_checkbox = (items, index) =>
    `<input class="doc-task-checkbox" type="checkbox" disabled${items[index].meta?.checked ? " checked" : ""} aria-label="${items[index].meta?.checked ? "已完成" : "未完成"}"> `;
  let codeIndex = 0;
  const nextCodeId = () => {
    let codeId: string;
    do {
      codeId = `doc-code-${document.fileName.replace(/\.html$/, "")}-${++codeIndex}`;
    } while (explicitIds.has(codeId));
    return codeId;
  };
  const copyButton = (codeId: string, label: string, line = false) =>
    `<button type="button" class="doc-copy${line ? " doc-copy-line" : ""}" data-doc-copy="${escapeHtml(codeId)}" aria-label="${label}"><span data-icon="copy"></span>${line ? "" : "复制"}</button>`;
  const renderShell = (content: string, language: string, codeId: string) => {
    const lines = content.replace(/\n$/, "").split("\n");
    const parts: string[] = [];
    for (let index = 0; index < lines.length; index++) {
      const parsed = splitShellLine(lines[index]!);
      if (
        /^(?:\$\s*)?npm install -g \S+$/.test(parsed.command) &&
        lines
          .slice(index + 1)
          .some((line) => installAlternative(line))
      ) {
        const options = [{ method: "npm", command: parsed.command }];
        let cursor = index + 1;
        while (cursor < lines.length) {
          const line = lines[cursor]!;
          const alternative = installAlternative(line);
          if (alternative) options.push(alternative);
          else if (!line.trim()) {
            cursor++;
            continue;
          } else if (line.trim().startsWith("#")) {
            const next = lines.slice(cursor + 1).find((item) => item.trim());
            if (next && installAlternative(next)) {
              cursor++;
              continue;
            }
            break;
          } else break;
          cursor++;
        }
        const tabs = options
          .map(
            (option, optionIndex) =>
              `<button type="button" class="doc-install-tab" role="tab" data-install="${option.method}" aria-selected="${optionIndex === 0}">${option.method === "bun" ? "Bun" : option.method}</button>`,
          )
          .join("");
        const commands = options
          .map((option, optionIndex) => {
            const lineId = `${codeId}-${option.method}`;
            return `<div class="doc-code-line${optionIndex ? " is-alt" : ""}" data-install-command="${option.method}"><code id="${escapeHtml(lineId)}" data-command>${highlightShell(option.command)}</code>${copyButton(lineId, "复制这条命令", true)}</div>`;
          })
          .join("");
        parts.push(
          `<div class="doc-install" data-install-switch><div class="doc-install-tabs" role="tablist" aria-label="安装方式">${tabs}</div>${commands}</div>`,
        );
        index = cursor - 1;
        continue;
      }
      if (parsed.blank) {
        parts.push('<div class="doc-code-blank"></div>');
        continue;
      }
      if (!parsed.command) {
        parts.push(
          `<div class="doc-code-note">${escapeHtml(parsed.note)}</div>`,
        );
        continue;
      }
      const lineId = `${codeId}-${index + 1}`;
      parts.push(
        `<div class="doc-code-line"><code id="${escapeHtml(lineId)}" data-command>${highlightShell(parsed.command)}</code>${parsed.note ? `<span class="doc-code-trail">${escapeHtml(parsed.note)}</span>` : ""}${copyButton(lineId, "复制这条命令", true)}</div>`,
      );
    }
    return `<div class="doc-code doc-code-shell"><div class="doc-code-header"><span class="doc-code-language">${escapeHtml(language)}</span>${copyButton(codeId, "复制命令")}</div><div class="doc-code-body" id="${escapeHtml(codeId)}">${parts.join("")}</div></div>\n`;
  };
  const renderCode = (token: Token): string => {
    const language = token.info.trim().split(/\s+/)[0] || "text";
    const codeId = nextCodeId();
    if (shellLanguages.has(language) && !/[│├└]/.test(token.content))
      return renderShell(token.content, language, codeId);
    const body =
      language === "json" ? highlightJson(token.content) : escapeHtml(token.content);
    return `<div class="doc-code"><div class="doc-code-header"><span class="doc-code-language">${escapeHtml(language)}</span>${copyButton(codeId, "复制代码")}</div><pre><code id="${escapeHtml(codeId)}" class="language-${escapeHtml(language)}">${body}</code></pre></div>\n`;
  };
  md.renderer.rules.fence = (items, index) => renderCode(items[index]);
  md.renderer.rules.code_block = (items, index) => renderCode(items[index]);
  // Sanitize the complete document so details spanning multiple Markdown blocks stay intact.
  const content = sanitizeHtml(md.renderer.render(tokens, md.options, {}), {
    allowedTags: [
      ...sanitizeHtml.defaults.allowedTags,
      "details",
      "summary",
      "button",
      "img",
      "input",
    ],
    allowedAttributes: {
      "*": [
        "id",
        "class",
        "aria-label",
        "role",
        "aria-selected",
        "data-command",
        "data-install",
        "data-install-command",
        "data-install-switch",
        "data-changelog-filter",
        "data-kind",
        "aria-pressed",
      ],
      a: ["href", "id", "class", "title", "aria-label"],
      button: [
        "type",
        "class",
        "data-doc-copy",
        "data-install",
        "aria-label",
        "aria-selected",
        "role",
      ],
      span: [{ name: "data-icon", values: ["terminal", "copy"] }],
      img: ["src", "alt", "title", "width", "height"],
      input: ["class", "type", "disabled", "checked", "aria-label"],
      details: ["open"],
      th: ["align"],
      td: ["align"],
      ol: ["start"],
    },
    allowedSchemes: ["http", "https", "mailto"],
    allowProtocolRelative: false,
    disallowedTagsMode: "escape",
  });
  const search: SearchEntry[] = [];
  const kind = searchKind(document.fileName);
  // One result per release, instead of one for each of its change types.
  const deepest = document.fileName === "changelog.html" ? 2 : 6;
  let currentHeading = document.title;
  let currentAnchor = introAnchor;
  let textParts: string[] = [];
  const addSearchEntry = () => {
    search.push({
      kind,
      title: document.title,
      heading: currentHeading,
      url: `./${document.fileName}${currentAnchor ? `#${currentAnchor}` : ""}`,
      text: md.utils
        .unescapeAll(textParts.join(" "))
        .replace(/\s+/g, " ")
        .trim(),
    });
    textParts = [];
  };
  let errorRow = false;
  for (const token of tokens) {
    const heading = headingMetadata.get(token);
    const error = errorRows.get(token);
    if (error) {
      search.push({
        kind,
        title: document.title,
        heading: error.code,
        url: `./${document.fileName}#${error.code.toLowerCase()}`,
        summary: error.cause,
        text: "",
      });
      errorRow = true;
    }
    if (token.type === "tr_close") errorRow = false;
    if (errorRow) continue;
    if (
      token.type === "heading_open" &&
      heading &&
      heading.level >= 2 &&
      heading.level <= deepest
    ) {
      addSearchEntry();
      currentHeading = heading.title;
      currentAnchor = heading.id;
    }
    const text = plainTokenText(token);
    if (text) textParts.push(text);
  }
  addSearchEntry();
  const firstParagraph = tokens.find(
    (token, index) =>
      token.type === "inline" &&
      tokens[index - 1]?.type === "paragraph_open" &&
      !/^简体中文 \| English$/.test(inlineText(token.children)),
  );
  const description = (
    firstParagraph
      ? inlineText(firstParagraph.children)
      : `${document.title} · ZenTao CLI 文档`
  )
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 180);
  return {
    ...document,
    description,
    content: linkRepositoryReport(
      document.fileName === "changelog.html"
        ? layoutChangelog(content)
        : replaceDeploymentDiagram(content, document.sourcePath),
      selectedBrand?.repository,
    ),
    headings,
    search,
  };
}

function deploymentDiagram() {
  const server = `${selectedBrand?.commandName ?? "zentao"} mcp-server`;
  const label = `Agent 经 HTTPS 反向代理访问 ${server}，再调用禅道 API v2。每个请求携带用户自己的禅道 Token。`;
  const node = (x: number, y: number, width: number, text: string) =>
    `<rect class="deploy-node" x="${x}" y="${y}" width="${width}" height="28"/><text x="${x + width / 2}" y="${y + 19}" text-anchor="middle">${escapeHtml(text)}</text>`;
  const arrow = (x: number, y: number, text: string) =>
    `<path class="deploy-arrow" d="M${x} ${y}h28v-3l8 5-8 5v-3h-28z"/><text class="deploy-protocol" x="${x + 14}" y="${y - 8}" text-anchor="middle">${text}</text>`;
  const down = (y: number, text: string) =>
    `<path class="deploy-arrow" d="M120 ${y}v16h3l-5 8-5-8h3v-16z"/>${text ? `<text class="deploy-protocol" x="132" y="${y + 16}">${text}</text>` : ""}`;
  return `<figure class="deploy-flow"><svg class="deploy-flow-wide" viewBox="0 0 760 78" role="img" aria-label="${escapeHtml(label)}">${node(0, 28, 88, "Agent")}${arrow(96, 42, "HTTPS")}${node(140, 28, 132, "反向代理")}${arrow(280, 42, "HTTP")}${node(324, 28, 196, server)}${arrow(528, 42, "")}${node(572, 28, 132, "禅道 API v2")}</svg><svg class="deploy-flow-stack" viewBox="0 0 240 248" role="img" aria-label="${escapeHtml(label)}">${node(40, 0, 160, "Agent")}${down(32, "HTTPS")}${node(40, 62, 160, "反向代理")}${down(94, "HTTP")}${node(16, 124, 208, server)}${down(156, "")}${node(40, 186, 160, "禅道 API v2")}</svg><figcaption>每个请求携带用户自己的禅道 Token</figcaption></figure>`;
}

function layoutChangelog(content: string) {
  const [intro, ...releases] = content.split(/(?=<h2 )/);
  if (!releases.length) return content;
  const filters = `<div class="changelog-filters" role="group" aria-label="筛选更新"><button type="button" data-changelog-filter="all" aria-pressed="true">全部</button><button type="button" data-changelog-filter="feat" aria-pressed="false">新特性</button><button type="button" data-changelog-filter="fix" aria-pressed="false">修复</button><button type="button" data-changelog-filter="break" aria-pressed="false">不兼容</button></div>`;
  return `${intro}${filters}${releases.map(wrapRelease).join("")}`;
}

function wrapRelease(html: string) {
  const parts = html.split(/(?=<h3 )/);
  let lead = parts.shift() ?? html;
  if (lead.includes("<blockquote>"))
    lead = lead.replace(
      /(<\/h2>)([\s\S]*)$/,
      '$1<div class="changelog-group" data-kind="break">$2</div>',
    );
  const groups = parts.map((part) => {
    const heading = part.slice(0, 240);
    const kind = /新特性|Feat/.test(heading)
      ? "feat"
      : /修复|Fix/.test(heading)
        ? "fix"
        : "other";
    return `<div class="changelog-group" data-kind="${kind}">${part}</div>`;
  });
  return `<section class="changelog-release">${lead}${groups.join("")}</section>`;
}

function replaceDeploymentDiagram(content: string, sourcePath: string) {
  if (!/^docs\/mcp-server(?:-standalone)?\.md$/.test(sourcePath)) return content;
  return content.replace(
    /<div class="doc-code"><div class="doc-code-header">[\s\S]*?<\/pre><\/div>\n?/,
    (block) => (block.includes("Agent ──HTTPS──▶") ? deploymentDiagram() : block),
  );
}

function latestRelease() {
  const changes = readFileSync(resolve(repositoryRoot, "CHANGES.md"), "utf8");
  const version = changes.match(/^## (.+)$/m)?.[1]?.trim() ?? "";
  const note = changes.match(/^> \*\*升级提示\*\*\s*(.+)$/m)?.[1]?.replace(/`([^`]+)`/g, "$1").trim() ?? "";
  const sentence = note.split("。")[0] ?? "";
  return { version, note: sentence };
}

/** A purpose-built front page. The README stays available as the project overview. */
function documentationHome(): DocumentationPage {
  const command = selectedBrand?.commandName ?? "zentao";
  const { version, note } = latestRelease();
  const content = `<div class="docs-home">
<div class="docs-home-shore" aria-hidden="true"></div>
<h1 id="文档"><span data-icon="terminal"></span>文档</h1>
<p>按要做的事进入。完整说明仍在文档目录里。</p>
<div class="docs-home-paths">
<a href="../index.html#agents"><strong>接入 Agent</strong><span>为 Claude Code、Codex、Cursor 等客户端安装技能或 MCP。</span></a>
<a href="../index.html#start"><strong>在终端使用</strong><span>安装、登录，然后运行第一条查询。</span></a>
<a href="../index.html#deploy"><strong>为团队部署</strong><span>在服务器上提供远程 MCP，成员使用自己的 Token。</span></a>
</div>
<h2 id="常用任务">常用任务</h2>
<ul class="docs-home-tasks">
<li><a href="./command-explorer.html#action-my-tasks">查我的任务</a></li>
<li><a href="./command-explorer.html#action-story-list">查需求</a></li>
<li><a href="./command-explorer.html#action-bug-list">跟进 Bug</a></li>
<li><a href="./command-explorer.html#command-login">登录禅道</a></li>
<li><a href="./command-explorer.html#action-bug-create">创建 Bug</a></li>
<li><a href="./errors.html">按错误码排查</a></li>
</ul>
<h2 id="当前版本">当前版本</h2>
<p>${escapeHtml(version || "开发中")}${note ? `。${escapeHtml(note)}` : ""} <a href="./changelog.html">查看更新日志</a></p>
<p class="docs-home-more"><a href="./overview.html">项目概览</a> · <a href="./cli-usage.html">CLI 核心功能</a> · <a href="./command-explorer.html">查找命令</a> · <code>${escapeHtml(command)} --help</code></p>
</div>`;
  return {
    sourcePath: "docs/index.html",
    fileName: "index.html",
    title: "文档首页",
    description: "按接入 Agent、在终端使用或为团队部署进入 ZenTao CLI 文档。",
    content,
    headings: [
      { title: "常用任务", id: "常用任务", level: 2 },
      { title: "当前版本", id: "当前版本", level: 2 },
    ],
    search: [
      {
        kind: "guide",
        title: "文档首页",
        heading: "文档首页",
        url: "./index.html",
        text: "接入 Agent 在终端使用 为团队部署 查我的任务 查需求 跟进 Bug 登录禅道 创建 Bug",
      },
    ],
  };
}

export function documentationMarkdown(page: DocumentationPage) {
  if (page.fileName === "index.html") return;
  return {
    fileName: page.fileName.replace(/\.html$/, ".md"),
    source: readFileSync(resolve(repositoryRoot, page.sourcePath), "utf8"),
  };
}

export function renderLlmsTxt(pages: DocumentationPage[]) {
  const name = selectedBrand?.displayName ?? "ZenTao CLI";
  const lines = [
    `# ${name}`,
    "",
    "> 在 Agent 和终端里查询禅道的任务、需求、Bug 和命令。",
    "",
    "## 文档",
    "",
  ];
  for (const page of pages) {
    if (page.fileName === "index.html" || page.fileName === standaloneDeployment)
      continue;
    const markdown = page.fileName.replace(/\.html$/, ".md");
    lines.push(`- [${page.title}](./docs/${markdown}): ${page.description || page.title}`);
  }
  lines.push(
    "",
    "## 命令",
    "",
    "- [命令查询](./docs/command-explorer.html): 按模块拼出命令行、MCP 调用或给 Agent 的说明。",
    "",
  );
  return lines.join("\n");
}

export function loadDocumentation(): DocumentationPage[] {
  const sources = getDocumentationSources();
  return [
    documentationHome(),
    ...sources.map((document) =>
      renderMarkdownDocumentation(
        readFileSync(resolve(repositoryRoot, document.sourcePath), "utf8"),
        document,
        sources,
      ),
    ),
  ];
}

/** Route matching command headings to the interactive reader. Keep the static
 * reference intact for bookmarks, printing and users without JavaScript. */
export function buildSearchIndex(
  pages: DocumentationPage[],
  reference: string,
): SearchEntry[] {
  const commands = new Map(
    readCommandReference(reference).entries.map((entry) => [
      entry.title,
      entry,
    ]),
  );
  const guideHeadings = new Set(
    pages
      .find((page) => page.fileName === "command-guide.html")
      ?.search.map((entry) => entry.heading),
  );
  const guides: SearchEntry[] = agentGuides.map((guide) => ({
    kind: "guide",
    title: "接入指南",
    heading: guide.name,
    url: `../index.html?agent=${guide.id}#agents`,
    summary: guide.connector
      ? guide.summary
      : `${guide.summary} ${guide.skill ? "安装 Skill 或" : ""}接入本地 MCP。`,
    text: "",
  }));
  guides.push(
    {
      kind: "guide",
      title: "快速开始",
      heading: "安装 CLI",
      url: "../index.html#start",
      summary: "用 npm、Bun 或离线版安装，登录后运行第一条查询。",
      text: "",
    },
    {
      kind: "guide",
      title: "快速开始",
      heading: "部署 MCP",
      url: "../index.html#deploy",
      summary: "管理员安装并启动服务，再把接入页发给团队。",
      text: "",
    },
  );
  const documents = pages.flatMap((page) => {
    // The standalone handout duplicates the administrator guide.
    if (page.fileName === standaloneDeployment) return [];
    if (page.fileName !== "command-reference.html") return page.search;
    return page.search
      .filter(({ heading }) => !guideHeadings.has(heading))
      .map((entry) => {
        const command = commands.get(entry.heading);
        return command
          ? {
              ...entry,
              title: "命令查询",
              url: `./command-explorer.html#${command.id}`,
              summary: command.description,
            }
          : entry;
      });
  });
  return [...guides, ...documents];
}

export function renderDocumentationPage(
  template: string,
  page: DocumentationPage,
  pages: DocumentationPage[],
): string {
  const usageDocuments = new Set([
    "index.html",
    "overview.html",
    "overview.en.html",
    `${agentsDocument}.html`,
    "command-guide.html",
    "cli-usage.html",
    "command-reference.html",
    "errors.html",
  ]);
  // Retain direct links to the standalone handout without listing two copies.
  const visiblePages = pages.filter(
    (item) =>
      (item.fileName !== standaloneDeployment ||
        page.fileName === standaloneDeployment) &&
      (item.fileName !== "optimization-progress.html" ||
        page.fileName === "optimization-progress.html"),
  );
  const navigationGroups = [
    {
      title: "使用指南",
      icon: "terminal",
      pages: visiblePages.filter((item) => usageDocuments.has(item.fileName)),
    },
    {
      title: "远程 MCP",
      icon: "server",
      pages: visiblePages.filter((item) => item.fileName.startsWith("mcp-")),
    },
    {
      title: "项目开发",
      icon: "code",
      pages: visiblePages.filter(
        (item) =>
          !usageDocuments.has(item.fileName) &&
          !item.fileName.startsWith("mcp-") &&
          item.fileName !== "changelog.html",
      ),
    },
    {
      title: "版本记录",
      icon: "history",
      pages: visiblePages.filter((item) => item.fileName === "changelog.html"),
    },
  ];
  const sidebar = navigationGroups
    .filter((group) => group.pages.length)
    .map(
      (group) =>
        `<p class="docs-nav-heading"><span data-icon="${group.icon}"></span>${group.title}</p><ul class="docs-nav-list">${group.pages.map((item) => `<li><a class="docs-nav-link" href="${escapeHtml(item.fileName)}"${item.fileName === page.fileName ? ' aria-current="page"' : ""}>${escapeHtml(item.title)}</a></li>`).join("")}</ul>`,
    )
    .join("");
  const tocHeadings =
    page.headings.length > 40
      ? page.headings.filter((heading) => heading.level === 2)
      : page.headings;
  const toc = `<ul class="docs-toc-list">${tocHeadings.map((heading) => `<li class="docs-toc-item" data-level="${heading.level}"><a class="docs-toc-link" href="#${escapeHtml(heading.id)}" data-level="${heading.level}">${escapeHtml(heading.title)}</a></li>`).join("")}</ul>`;
  const pageIndex = visiblePages.findIndex(
    (item) => item.fileName === page.fileName,
  );
  const pagination = [
    { page: visiblePages[pageIndex - 1], rel: "prev", label: "上一页" },
    { page: visiblePages[pageIndex + 1], rel: "next", label: "下一页" },
  ]
    .map((item) =>
      item.page
        ? `<a class="docs-page-link" href="${escapeHtml(item.page.fileName)}" rel="${item.rel}"><span>${item.label}</span><strong>${escapeHtml(item.page.title)}</strong></a>`
        : '<span class="docs-page-placeholder" aria-hidden="true"></span>',
    )
    .join("");
  const shortcuts =
    page.fileName === "overview.html"
      ? '<a href="../index.html#start">安装 CLI</a><a href="../index.html#agents">接入 Agent</a><a href="./command-explorer.html">查找命令</a>'
      : ["command-guide.html", "command-reference.html"].includes(page.fileName)
        ? '<a href="./command-explorer.html">按模块查找命令与参数</a>'
        : "";
  return template
    .replace(
      '<article id="main"',
      page.fileName === "overview.en.html"
        ? '<article lang="en" id="main"'
        : '<article id="main"',
    )
    .replaceAll("__DOC_TITLE__", () => escapeHtml(page.title))
    .replaceAll("__DOC_DESCRIPTION__", () => escapeHtml(page.description))
    .replace("<!-- docs-sidebar -->", () => sidebar)
    .replace("<!-- docs-toc -->", () => toc)
    .replace("<!-- docs-content -->", () =>
      shortcuts
        ? page.content.replace(
            "</h1>",
            `</h1><nav class="docs-shortcuts" aria-label="快速开始">${shortcuts}</nav>`,
          )
        : page.content,
    )
    .replace("<!-- docs-pagination -->", () => pagination);
}

/** The template is compiled at the site root but emitted one directory deeper. */
function templateForDocsDirectory(template: string, base: string): string {
  if (base !== "./" && base !== "") return template;
  return template.replace(
    /\b(href|src)=(['"])\.\/(?=assets\/|brand\/)/g,
    "$1=$2../",
  );
}

export function documentationPlugin(): Plugin {
  let configuredBase = "./";
  return {
    name: "zentao-static-documentation",
    enforce: "post",
    configResolved(config) {
      configuredBase = config.base;
    },
    config() {
      return {
        build: {
          rolldownOptions: {
            input: {
              main: resolve(siteRoot, "index.html"),
              documentation: templatePath,
              explorer: resolve(siteRoot, "src/explorer.ts"),
            },
          },
        },
      };
    },
    transformIndexHtml(html) {
      if (!html.includes("<!-- module-count -->")) return html;
      const counts = commandCoverage(readFileSync(explorerPath, "utf8"));
      return html
        .replace("<!-- module-count -->", String(counts.modules))
        .replace("<!-- action-count -->", String(counts.actions));
    },
    buildStart() {
      for (const document of getDocumentationSources()) {
        this.addWatchFile(resolve(repositoryRoot, document.sourcePath));
      }
      this.addWatchFile(explorerPath);
      this.addWatchFile(resolve(siteRoot, "src/explorer.css"));
    },
    configureServer(server) {
      server.watcher.add([
        resolve(repositoryRoot, "README.md"),
        resolve(repositoryRoot, "README.en.md"),
        resolve(repositoryRoot, "CHANGES.md"),
        docsDirectory,
        resolve(siteRoot, "src/explorer.css"),
      ]);
      const reload = (path: string) => {
        if (
          path === resolve(repositoryRoot, "README.md") ||
          path === resolve(repositoryRoot, "README.en.md") ||
          path === resolve(repositoryRoot, "CHANGES.md") ||
          path === resolve(siteRoot, "src/explorer.css") ||
          (path.startsWith(`${docsDirectory}/`) && /\.(?:md|html)$/.test(path))
        ) {
          server.ws.send({ type: "full-reload", path: "*" });
        }
      };
      server.watcher
        .on("change", reload)
        .on("add", reload)
        .on("unlink", reload);
      server.httpServer?.once("close", () => {
        server.watcher
          .off("change", reload)
          .off("add", reload)
          .off("unlink", reload);
      });
      server.middlewares.use(async (request, response, next) => {
        let pathname: string;
        try {
          pathname = decodeURIComponent(
            new URL(request.url || "/", "http://localhost").pathname,
          );
        } catch {
          return next();
        }
        const base = server.config.base.replace(/\/$/, "");
        if (base && pathname.startsWith(`${base}/`))
          pathname = pathname.slice(base.length);
        if (pathname === "/docs" || pathname === "/docs/") {
          response.writeHead(302, {
            Location: `${server.config.base}docs/index.html`,
          });
          response.end();
          return;
        }
        if (pathname === "/llms.txt") {
          response.setHeader("Content-Type", "text/plain; charset=utf-8");
          response.end(renderLlmsTxt(loadDocumentation()));
          return;
        }
        const markdown = pathname.match(/^\/docs\/([^/]+\.md)$/)?.[1];
        if (markdown) {
          const page = loadDocumentation().find(
            (item) => item.fileName === markdown.replace(/\.md$/, ".html"),
          );
          const file = page && documentationMarkdown(page);
          if (!file) {
            response.writeHead(404, {
              "Content-Type": "text/plain; charset=utf-8",
            });
            response.end("文档不存在");
            return;
          }
          response.setHeader("Content-Type", "text/markdown; charset=utf-8");
          response.end(file.source);
          return;
        }
        if (!/^\/docs\/[^/]+\.(?:html|json)$/.test(pathname)) return next();
        try {
          if (pathname === "/docs/command-explorer.html") {
            response.setHeader("Content-Type", "text/html; charset=utf-8");
            response.end(
              renderCommandExplorer(
                readFileSync(explorerPath, "utf8"),
                readFileSync(templatePath, "utf8").replaceAll(
                  "%BASE_URL%",
                  server.config.base,
                ),
                `<link rel="stylesheet" href="${server.config.base}src/styles.css">
                 <script type="module" src="${server.config.base}src/explorer.ts"></script>`,
                selectedBrand?.repository,
              ),
            );
            return;
          }
          const pages = loadDocumentation();
          if (pathname === "/docs/search-index.json") {
            response.setHeader(
              "Content-Type",
              "application/json; charset=utf-8",
            );
            response.end(
              JSON.stringify(
                buildSearchIndex(pages, readFileSync(explorerPath, "utf8")),
              ),
            );
            return;
          }
          const page = pages.find(
            (item) => pathname === `/docs/${item.fileName}`,
          );
          if (!page) {
            response.writeHead(404, {
              "Content-Type": "text/plain; charset=utf-8",
            });
            response.end("文档不存在");
            return;
          }
          const html = renderDocumentationPage(
            readFileSync(templatePath, "utf8"),
            page,
            pages,
          );
          const transformed = await server.transformIndexHtml(
            request.url || pathname,
            html,
          );
          response.setHeader("Content-Type", "text/html; charset=utf-8");
          response.end(transformed);
        } catch (error) {
          next(error);
        }
      });
    },
    generateBundle: {
      order: "post",
      handler(_options, bundle) {
        const templateAsset = bundle["docs-template.html"];
        if (!templateAsset || templateAsset.type !== "asset") {
          throw new Error("Vite did not emit the documentation HTML template.");
        }
        const compiledTemplate =
          typeof templateAsset.source === "string"
            ? templateAsset.source
            : new TextDecoder().decode(templateAsset.source);
        const template = templateForDocsDirectory(
          compiledTemplate,
          configuredBase,
        );
        const pages = loadDocumentation();
        for (const page of pages) {
          this.emitFile({
            type: "asset",
            fileName: `docs/${page.fileName}`,
            source: renderDocumentationPage(template, page, pages),
          });
          const markdown = documentationMarkdown(page);
          if (markdown)
            this.emitFile({
              type: "asset",
              fileName: `docs/${markdown.fileName}`,
              source: markdown.source,
            });
        }
        this.emitFile({
          type: "asset",
          fileName: "llms.txt",
          source: renderLlmsTxt(pages),
        });
        this.emitFile({
          type: "asset",
          fileName: "docs/search-index.json",
          source: JSON.stringify(
            buildSearchIndex(pages, readFileSync(explorerPath, "utf8")),
          ),
        });
        // The homepage links the shared stylesheet without docs-only CSS.
        const homepage = bundle["index.html"];
        if (!homepage || homepage.type !== "asset") {
          throw new Error("Vite did not emit the homepage HTML template.");
        }
        const homepageHtml =
          typeof homepage.source === "string"
            ? homepage.source
            : new TextDecoder().decode(homepage.source);
        const stylesheetLinks = homepageHtml.match(
          /<link\b[^>]*\brel=["']stylesheet["'][^>]*>/g,
        );
        if (!stylesheetLinks?.length) {
          throw new Error("Vite did not emit the shared site stylesheet.");
        }
        const explorer = Object.values(bundle).find(
          (item) =>
            item.type === "chunk" && item.isEntry && item.name === "explorer",
        );
        if (!explorer) throw new Error("Vite did not emit the explorer entry.");
        this.emitFile({
          type: "asset",
          fileName: "docs/command-explorer.html",
          source: renderCommandExplorer(
            readFileSync(explorerPath, "utf8"),
            template,
            templateForDocsDirectory(
              `${stylesheetLinks.join("\n")}
               <script type="module" src="${configuredBase}${explorer.fileName}"></script>`,
              configuredBase,
            ),
            selectedBrand?.repository,
          ),
        });
        delete bundle["docs-template.html"];
      },
    },
  };
}
