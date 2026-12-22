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

const commandHelp =
  /^<pre><code class="language-text">Usage: [^\n]+\n\n([^\n]+)[\s\S]*?<\/code><\/pre>/;

/** The generated reader repeats the command as its description. The first
 * paragraph of the CLI help carries the actual summary, in the same release. */
export function commandSummary({
  title,
  description,
  type,
  html,
}: CommandEntry) {
  if (description !== title) return description;
  const help = type === "overview" ? undefined : html.match(commandHelp);
  return help ? plainText(help[1]!).replace(/（最低版本：.*?）$/, "") : "";
}

function adaptEntry(entry: CommandEntry) {
  let html = rewriteDocumentationLinks(entry.html);
  if (html.includes("<th>参数</th><th>JSON 字段</th>")) {
    html = html
      .replace("<table>", '<table class="action-parameters">')
      .replace(/<br>(\{[^<]*\})(?=<\/td>)/g, renderConstraint);
  }
  const help = html.match(commandHelp);
  entry.description = commandSummary(entry);
  if (!help || !/<table\b/.test(html)) return html;
  // Put the filterable parameter table first, keeping full --help copyable.
  return `${html.slice(help[0].length)}<details class="full-help"><summary>完整命令帮助</summary>${help[0]}</details>`;
}

/** Every page carries the same header, with its own section marked. */
function explorerHeader(template: string) {
  const header = template.match(/<header class="header">[\s\S]*?<\/header>/)?.[0];
  if (!header) throw new Error("Missing documentation header");
  return header
    .replace(' aria-current="page"', "")
    .replace(
      '<a href="./command-explorer.html"',
      '<a href="./command-explorer.html" aria-current="page"',
    );
}

/** Adapt the self-contained reference reader without replacing its search UI. */
export function renderCommandExplorer(
  source: string,
  template: string,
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

  // The shared header holds the site search. The reader's own field narrows the
  // list below it, so it moves to that column.
  const filter = html.match(/<div class="search-box">[\s\S]*?<\/div>/)?.[0];
  if (!filter) throw new Error("Missing command filter");
  html = rewriteDocumentationLinks(html)
    .replace(/<header class="topbar">[\s\S]*?<\/header>/, () =>
      explorerHeader(template),
    )
    .replace(
      '<div class="filter-row">',
      () =>
        `${filter.replace(/(<input id="search"[^>]*placeholder=")[^"]*"/, '$1筛选命令、参数或说明"')}<div class="filter-row">`,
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
    '<p class="reader-fallback">交互筛选需要 JavaScript。<a href="./command-reference.html">查看完整命令参考</a></p><div id="copy-status" class="copy-status" role="status" aria-live="polite" aria-atomic="true"></div>',
  );

  return html;
}
