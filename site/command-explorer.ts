import { readFileSync } from "node:fs";

const sourceUrl = "https://zentao-cli.invalid/docs/command-reference.html";
const explorerStylePath = new URL("./src/explorer.css", import.meta.url);

const referenceData =
  /(<script\b[^>]*\bid="reference-data"[^>]*>)([\s\S]*?)(<\/script>)/i;

type CommandEntry = {
  id: string;
  title: string;
  description: string;
  type: string;
  html: string;
};

export function readCommandReference(source: string) {
  const json = source.match(referenceData)?.[2];
  if (!json) throw new Error("Missing command reference data");
  return JSON.parse(json) as {
    modules: unknown[];
    actionCount: number;
    entries: CommandEntry[];
  };
}

export function commandCoverage(source: string) {
  const data = readCommandReference(source);
  return { modules: data.modules.length, actions: data.actionCount };
}

function siteDocumentationLink(href: string): string {
  if (href.startsWith("#")) return href;

  let url: URL;
  try {
    url = new URL(href, sourceUrl);
  } catch {
    return href;
  }

  let path: string;
  if (url.origin === new URL(sourceUrl).origin) {
    path = url.pathname;
  } else if (url.origin === "https://github.com") {
    const match = url.pathname.match(
      /^\/easysoft\/zentao-cli\/blob\/(?:main|master)\/(.+)$/,
    );
    if (!match) return href;
    path = `/${match[1]}`;
  } else {
    return href;
  }

  const markdown = path.match(/^\/docs\/([a-z0-9-]+)\.md$/i);
  const page =
    path === "/README.md"
      ? "index.html"
      : path === "/CHANGES.md"
        ? "changelog.html"
        : path === "/docs/command-reference.html"
          ? "command-explorer.html"
          : markdown
            ? `${markdown[1]}.html`
            : undefined;
  return page ? `./${page}${url.search}${url.hash}` : href;
}

function rewriteDocumentationLinks(html: string): string {
  return html.replace(/<a\b[^>]*>/gi, (tag) =>
    tag.replace(/\bhref\s*=\s*(["'])(.*?)\1/i, (attribute, quote, href) => {
      const rewritten = siteDocumentationLink(href);
      return rewritten === href
        ? attribute
        : `href=${quote}${rewritten}${quote}`;
    }),
  );
}

/** The historical report and its raw results are repository artifacts. */
export function linkRepositoryReport(
  html: string,
  repository: string | null = "https://github.com/easysoft/zentao-cli",
) {
  return html.replace(
    /<a href="(?:https:\/\/github\.com\/easysoft\/zentao-cli\/blob\/main\/docs\/|\.\/)?optimization-report\.html">([^<]*)<\/a>/g,
    (_, label: string) => {
      if (!repository) return label;
      const href = new URL(
        "blob/main/docs/optimization-report.html",
        repository.replace(/\/?$/, "/"),
      );
      return `<a href="${href.href}">${label}</a>`;
    },
  );
}

function plainText(value: string) {
  return value
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
}

// Make simple SDK constraints readable. Preserve unfamiliar schemas verbatim.
function renderConstraint(original: string, encoded: string) {
  if (encoded === "{}") return "";
  const escape = (value: string) =>
    String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");
  try {
    const data = JSON.parse(plainText(encoded));
    if (Object.keys(data).length !== 1) return original;
    if (typeof data.format === "string")
      return `<br>格式 <code>${escape(data.format)}</code>`;
    if (
      !Array.isArray(data.options) ||
      !data.options.length ||
      !data.options.every(
        (option: Record<string, unknown>) =>
          Object.keys(option).length === 2 &&
          ["string", "number", "boolean"].includes(typeof option.value) &&
          typeof option.label === "string",
      )
    )
      return original;
    return (
      "<br>" +
      data.options
        .map(
          ({ value, label }: { value: string; label: string }) =>
            `<code>${escape(value)}</code> ${escape(label)}`,
        )
        .join("、")
    );
  } catch {
    return original;
  }
}

// The generated reader repeats the command as its description. The first
// paragraph of the CLI help carries the actual summary, in the same release.
function adaptEntry(entry: CommandEntry) {
  let html = rewriteDocumentationLinks(entry.html);
  if (html.includes("<th>参数</th><th>JSON 字段</th>")) {
    html = html
      .replace("<table>", '<table class="action-parameters">')
      .replace(/<br>(\{[^<]*\})(?=<\/td>)/g, renderConstraint);
  }
  const help = html.match(
    /^<pre><code class="language-text">Usage: [^\n]+\n\n([^\n]+)[\s\S]*?<\/code><\/pre>/,
  );
  if (entry.description === entry.title) {
    entry.description =
      help && entry.type !== "overview"
        ? plainText(help[1]).replace(/（最低版本：.*?）$/, "")
        : "";
  }
  if (!help || !/<table\b/.test(html)) return html;
  // Put the filterable parameter table first, keeping full --help copyable.
  return `${html.slice(help[0].length)}<details class="full-help"><summary>完整命令帮助</summary>${help[0]}</details>`;
}

/** Adapt the self-contained reference reader without replacing its search UI. */
export function renderCommandExplorer(
  source: string,
  headAssets: string,
  repository?: string | null,
): string {
  let html = source.replace(referenceData, (_match, opening, json, closing) => {
    const data = JSON.parse(json) as { entries: CommandEntry[] };
    for (const entry of data.entries) {
      entry.html = linkRepositoryReport(adaptEntry(entry), repository);
    }
    // Keep embedded HTML inert until the reader deliberately renders an entry.
    return `${opening}${JSON.stringify(data).replace(/</g, "\\u003c")}${closing}`;
  });

  html = rewriteDocumentationLinks(html).replace(
    /(<input id="search"[^>]*placeholder=")[^"]*"/,
    '$1搜索命令、参数或说明"',
  );
  // The site owns both the theme control and its event handlers.
  html = html.replace(
    /<div class="appearance">[\s\S]*?<\/div>/,
    `<div class="appearance"><button class="icon-button theme-toggle" type="button" aria-label="切换深色模式" hidden></button></div>`,
  );
  html = html.replace(
    /(<script\b[^>]*>)([\s\S]*?)(<\/script>)/gi,
    (match, opening, script, closing) => {
      if (/\btype=["']application\/json["']/i.test(opening)) return match;
      const updated = script
        .replace(
          /const systemTheme = matchMedia\([^;]*;[\s\S]*?^\s*applyTheme\(\);/m,
          "",
        )
        .replace(
          // Select the relevant module when arriving from a guide or search.
          "let scope = 'all';",
          `let scope = /^#(?:module|action)-/.test(location.hash) ? byId.get(location.hash.slice(1))?.group || 'all' : 'all';
          if (scope !== 'all') document.addEventListener('DOMContentLoaded', () => {
            for (const item of document.querySelectorAll('[aria-current="true"]')) {
              item.scrollIntoView({ block: 'nearest' });
            }
          });`,
        );
      return `${opening}${updated}${closing}`;
    },
  );

  html = html.replace(
    /<div class="brand">[\s\S]*?<\/div>/,
    `<a class="wordmark" href="../index.html" aria-label="ZenTao CLI 首页"><img class="brand-light" src="../brand/pixel-tao-terminal-blue.svg" alt="" width="36" height="36"><img class="brand-dark" src="../brand/pixel-tao-reverse.svg" alt="" width="36" height="36"><span>ZenTao CLI</span></a><nav class="site-links" aria-label="网站导航"><a href="./index.html">文档</a><a href="./command-reference.html"><span>完整</span>命令参考</a></nav>`,
  );
  // Keep the reference reader's layout and behavior, with the site as token owner.
  html = html.replace(/<style>([\s\S]*?)<\/style>/, (_match, css: string) => {
    const layout = css.replace(
      /:root(?:\[data-theme="dark"\])?\s*\{[^}]*\}/g,
      "",
    );
    return `${headAssets}\n<style>${layout}\n${readFileSync(explorerStylePath, "utf8")}</style>`;
  });
  html = html.replace("<body ", '<body class="explorer-page" ');
  html = html.replace(
    "</title>",
    `</title><link rel="icon" type="image/png" href="../brand/favicon.png"><meta name="theme-color" content="#ffffff"><script>
      try {
        const saved = localStorage.getItem("zentao-site-theme");
        document.documentElement.dataset.theme = saved === "light" || saved === "dark"
          ? saved : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
      } catch {
        document.documentElement.dataset.theme = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
      }
    </script>`,
  );
  html = html.replace(
    /<noscript>[\s\S]*?<\/noscript>/,
    '<p class="reader-fallback">交互筛选需要 JavaScript。<a href="./command-reference.html">查看完整命令参考</a></p>',
  );

  return html;
}
