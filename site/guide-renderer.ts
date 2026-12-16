import { readFileSync } from "node:fs";
import {
  archiveName,
  CHECKSUMS,
  REPOSITORY,
  type StandaloneTarget,
} from "../scripts/standalone-assets.js";
import { agentGuides, type AgentGuide } from "./src/agent-guides.js";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character]!;
  });
}

function renderAgentLogo(guide: AgentGuide): string {
  // Inline the vendored monochrome SVG at build time so it inherits the theme.
  const svg = readFileSync(
    new URL(`./public/brand/agents/${guide.icon}.svg`, import.meta.url),
    "utf8",
  ).replace("<svg ", '<svg focusable="false" ');
  return `<span class="agent-logo" aria-hidden="true">${svg}</span>`;
}

function copyButton(target: string, label: string, multiline = false): string {
  return `<button type="button" class="icon-button" data-copy-target="${escapeHtml(target)}" aria-label="${escapeHtml(label)}"${multiline ? " data-copy-multiline" : ""}><span data-icon="copy"></span></button>`;
}

function renderPanel(guide: AgentGuide, isSelected: boolean): string {
  const id = escapeHtml(guide.id);
  const { skill, connector, mcp } = guide;
  const primary = connector ? "connector" : skill ? "skill" : undefined;
  const skillId = `guide-skill-${id}`;
  const mcpId = `guide-mcp-${id}`;
  const docs = guide.docs
    .map((doc) => {
      if (new URL(doc.url).protocol !== "https:") {
        throw new Error(
          `Agent guide documentation must use HTTPS: ${guide.id}`,
        );
      }
      return `<a href="${escapeHtml(doc.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(doc.label)} <span data-icon="arrow-up-right"></span></a>`;
    })
    .join("\n");

  return `<section class="step integration-panel" id="guide-panel-${id}" role="tabpanel" aria-labelledby="guide-tab-${id}"${connector ? ` data-verify="${escapeHtml(connector.verify)}"` : ""}${isSelected ? "" : " hidden"}>
    <h3>${escapeHtml(guide.name)}</h3>
    <div class="step-heading">
      <h4 class="step-title">${connector ? "添加连接器" : skill ? "安装 Skill" : "接入本地 MCP"}</h4>
      ${primary ? `<button type="button" data-method="${primary}" aria-controls="guide-${primary}-${id}-body ${mcpId}-body">${connector ? "改用本地 MCP" : "改用 MCP"}</button>` : ""}
    </div>
    ${
      connector
        ? `<div id="guide-connector-${id}-body" class="guide-method" data-kind="connector">
      <p class="guide-path">${escapeHtml(connector.setup)}</p>
      <p class="guide-note">${escapeHtml(connector.credentials)}</p>
    </div>`
        : ""
    }
    ${
      skill
        ? `<div id="${skillId}-body" class="guide-method" data-kind="skill">
      ${skill.before ? `<p class="guide-path">${escapeHtml(skill.before)}</p>` : ""}
      <div class="command-line">
        <code id="${skillId}">${escapeHtml(skill.command)}</code>
        ${copyButton(skillId, `复制 ${guide.name} Skill 安装命令`)}
      </div>
      <details class="guide-info">
        <summary>安装位置与说明</summary>
        <p><code>${escapeHtml(skill.path)}</code> · ${escapeHtml(skill.note)}${escapeHtml(skill.verify)}</p>
      </details>
    </div>`
        : ""
    }
    <div id="${mcpId}-body" class="guide-method" data-kind="mcp"${primary ? " hidden" : ""}>
      ${primary ? '<h4 class="step-title">接入本地 MCP</h4>' : ""}
      <p class="guide-path">${escapeHtml(mcp.label)}${mcp.path ? ` · <code>${escapeHtml(mcp.path)}</code>` : ""}</p>
      <div class="command-line${mcp.kind === "config" ? " config-block" : ""}">
        <pre><code id="${mcpId}">${escapeHtml(mcp.code)}</code></pre>
        ${copyButton(mcpId, `复制 ${guide.name} MCP ${mcp.kind === "command" ? "接入命令" : "配置"}`, mcp.kind !== "command")}
      </div>
      <p class="guide-note">${escapeHtml(mcp.note)}${escapeHtml(mcp.verify)}</p>
    </div>
    <div class="guide-docs">
      ${connector ? `<a href="./docs/use-zentao-in-agents.html#${id}">详细步骤与 Skill 用法</a>` : ""}
      ${docs}
    </div>
  </section>`;
}

function renderDownloads() {
  const releases = `https://github.com/${REPOSITORY}/releases`;
  const latest = `${releases}/latest/download`;
  const link = (target: StandaloneTarget, name: string, label: string) =>
    `<a href="${latest}/${archiveName(target)}" aria-label="下载 ${name} ${label}">${label}</a>`;
  return `<dl>
    <dt>Windows</dt><dd>${link("windows-x64", "Windows", "x64")}</dd>
    <dt>macOS</dt><dd>${link("darwin-arm64", "macOS", "Apple Silicon")}${link("darwin-x64", "macOS", "Intel")}</dd>
    <dt>Linux <small>glibc</small></dt><dd>${link("linux-x64", "Linux", "x64")}${link("linux-arm64", "Linux", "ARM64")}</dd>
  </dl>
  <div class="download-meta">
    <a href="${latest}/${CHECKSUMS}">SHA256 校验文件</a>
    <a href="${releases}">历史版本 <span data-icon="arrow-up-right"></span></a>
  </div>`;
}

// Share the installation commands and assets, but keep tab state and copy targets independent.
function installer(scope: "personal" | "server") {
  const server = scope === "server";
  const prefix = server ? "deploy-" : "";
  const methods = [
    { id: "npm", label: "npm", command: "npm install -g zentao-cli" },
    { id: "bun", label: "Bun", command: "bun install -g zentao-cli" },
  ];
  if (!server)
    methods.push({
      id: "npx",
      label: "npx 试用",
      command: "npx zentao-cli --version",
    });

  function tab(id: string, label: string) {
    return `<button type="button" id="${prefix}tab-${id}" role="tab"
      aria-selected="${id === "npm"}" aria-controls="${prefix}panel-${id}"
      data-${prefix}install="${id}" tabindex="${id === "npm" ? 0 : -1}"${id === "npx" ? " hidden" : ""}>${label}</button>`;
  }

  const options = `<div class="install-options">
    <div class="install-tabs" role="tablist" aria-label="${server ? "服务器安装方式" : "安装方式"}">
      ${methods.map(({ id, label }) => tab(id, label)).join("\n")}
      <!-- standalone:start -->${tab("standalone", "离线版")}<!-- standalone:end -->
    </div>
    <span id="${prefix}runtime" class="runtime">Node.js ≥ ${server ? "18.14.1" : "18"}</span>
  </div>
  <!-- standalone:start -->
  <div id="${prefix}panel-standalone" class="standalone-downloads" role="tabpanel" aria-labelledby="${prefix}tab-standalone" hidden>
    ${renderDownloads()}
    <p class="guide-note">${server
      ? "按服务器的系统和架构下载，拷贝到服务器解压。将 <code>zentao</code> 或 <code>zentao.exe</code> 所在目录加入服务账号的 <code>PATH</code>。"
      : "解压后，将 <code>zentao</code>（Windows 为 <code>zentao.exe</code>）所在目录加入 <code>PATH</code>，重新打开终端。"
    }</p>
  </div>
  <!-- standalone:end -->`;
  const commands = methods
    .map(({ id, label, command }) => {
      const target = `${prefix}install-${id}`;
      const action = id === "npx" ? label : `${label} 安装`;
      return `<div id="${prefix}panel-${id}" class="command-line" role="tabpanel" aria-labelledby="${prefix}tab-${id}"${id === "npm" ? "" : " hidden"}>
      <code id="${target}">${command}</code>
      ${copyButton(target, `复制${server ? "服务器" : ""} ${action}命令`)}
    </div>`;
    })
    .join("\n");
  return { options, commands };
}

/** Render independent installers and the common client guide. */
export function renderAgentGuides(html: string): string {
  const personal = installer("personal");
  const deployment = installer("server");
  const clients = [
    ...agentGuides.map((guide) => ({
      id: guide.id,
      name: guide.name,
      icon: renderAgentLogo(guide),
    })),
    {
      id: "cli",
      name: "仅使用 CLI",
      icon: '<span data-icon="terminal"></span>',
    },
  ];
  const tabs = clients
    .map(
      ({ id, name, icon }, index) =>
        `<button type="button" class="agent-option" aria-label="${escapeHtml(name)}" id="guide-tab-${escapeHtml(id)}" role="tab" aria-selected="${index === 0}" aria-controls="guide-panel-${escapeHtml(id)}" tabindex="${index === 0 ? "0" : "-1"}" data-guide="${escapeHtml(id)}">
      <span class="client-name">${icon}<span>${escapeHtml(name)}</span></span><span data-icon="caret-right"></span>
    </button>`,
    )
    .join("\n");
  const options = clients
    .map(
      ({ id, name }) =>
        `<option value="${escapeHtml(id)}">${escapeHtml(name)}</option>`,
    )
    .join("\n");
  return html
    .replace("<!-- install-options -->", personal.options)
    .replace("<!-- install-commands -->", personal.commands)
    .replace("<!-- deploy-options -->", deployment.options)
    .replace("<!-- deploy-commands -->", deployment.commands)
    .replace(
      "<!-- agent-selector -->",
      () =>
        `<div class="agent-selector" role="tablist" aria-label="选择客户端" aria-orientation="vertical">${tabs}</div>`,
    )
    .replace("<!-- agent-options -->", () => options)
    .replace("<!-- agent-guides -->", () =>
      agentGuides.map((guide, i) => renderPanel(guide, i === 0)).join("\n"),
    );
}
