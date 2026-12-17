import { brand, brandText } from '../brand.js';
import { caretRight, copy, pixelIcon, plug } from '../../site/src/pixels.js';
import { escapeHtml, pageHeader, pageStyles, themeIcons } from '../web/page.js';
import startStyles from './start-page.css' with { type: 'text' };
import type { McpHttpOptions } from './http.js';
import { mcpStartMessages, type McpStartLocale } from './start-messages.js';
import { mcpStartScript } from './start-script.js';

export const mcpStartGuides = [
    { id: 'claude', name: 'Claude Code', docs: 'https://code.claude.com/docs/en/mcp', steps: '将配置合并到 ~/.claude.json 的 mcpServers 中。重新打开会话，在 /mcp 中检查连接。', stepsEn: "Merge into mcpServers in ~/.claude.json. Reopen the session and check the connection with /mcp." },
    { id: 'cursor', name: 'Cursor', docs: 'https://cursor.com/docs/mcp', steps: '将配置合并到用户级 ~/.cursor/mcp.json。在设置的 MCP 页面启用服务，再打开 Agent 会话。', stepsEn: "Merge into ~/.cursor/mcp.json. Enable the server in MCP settings, then open an Agent session." },
    { id: 'codex', name: 'Codex', docs: 'https://developers.openai.com/codex/mcp/', steps: brandText('将配置合并到 ~/.codex/config.toml。重新加载 MCP 或重启应用 / CLI，再确认 zentao-mcp 已启用。'), stepsEn: brandText("Merge into ~/.codex/config.toml. Reload MCP or restart the app / CLI, then check that zentao-mcp is enabled.") },
    { id: 'vscode', name: 'VS Code Copilot', docs: 'https://code.visualstudio.com/docs/agent-customization/mcp-servers', steps: '从命令面板运行 MCP: Open User Configuration，将配置合并到用户配置。在 Agent 模式中启用该服务的工具。', stepsEn: "Run MCP: Open User Configuration from the command palette and merge into that config. Enable the server’s tools in Agent mode." },
    { id: 'cherry', name: 'Cherry Studio', docs: 'https://docs.cherryai.com.cn/advanced-basic/extensions/mcp', steps: '在「设置 → MCP → MCP 服务器 → 添加」填写下列信息。启用服务后，在「工作 → Agent 菜单 → 编辑 → MCP」绑定给当前 Agent。', stepsEn: "Open Settings → MCP → MCP Servers → Add and enter these values. Enable the server, then bind it to your Agent in Work → Agent menu → Edit → MCP." },
    { id: 'opencode', name: 'OpenCode', docs: 'https://opencode.ai/docs/mcp-servers/', steps: '将配置合并到用户级 ~/.config/opencode/opencode.json。重新打开 OpenCode，检查 MCP 服务状态。', stepsEn: "Merge into ~/.config/opencode/opencode.json. Reopen OpenCode and check the MCP server status." },
    { id: 'gemini', name: 'Gemini CLI', docs: 'https://geminicli.com/docs/tools/mcp-server/', steps: '将配置合并到 ~/.gemini/settings.json。重新打开 Gemini CLI，通过 /mcp 查看状态。httpUrl 用于 Streamable HTTP。', stepsEn: "Merge into ~/.gemini/settings.json. Reopen Gemini CLI and check the status with /mcp. httpUrl uses Streamable HTTP." },
    { id: 'cline', name: 'Cline', docs: 'https://docs.cline.bot/mcp/mcp-overview', steps: '打开 MCP Servers → Configure → Configure MCP Servers，将配置合并到打开的 JSON 文件，启用服务并检查工具列表。', stepsEn: "Open MCP Servers → Configure → Configure MCP Servers. Merge into the JSON file, enable the server and check its tools." },
];

/** Self-contained so the same serializer can run in the bundled page and in tests. */
export function mcpClientConfig(agent: string, url: string, token: string, locale: McpStartLocale = 'zh'): string {
    if (agent === 'codex') return `[mcp_servers.zentao-mcp]\nurl = ${JSON.stringify(url)}\nhttp_headers = { token = ${JSON.stringify(token)} }`;
    if (agent === 'cherry' && locale === 'en') return `Name: zentao-mcp\nType: Streamable HTTP\nURL: ${url}\nHeader: token: ${token}\nAuthentication: Personal token (no OAuth)`;
    if (agent === 'cherry') return `名称：zentao-mcp\n类型：Streamable HTTP\nURL：${url}\n请求头：token: ${token}\n认证：个人 Token（无需 OAuth）`;
    const headers = { token };
    if (agent === 'opencode') return JSON.stringify({ mcp: { 'zentao-mcp': { type: 'remote', url, headers, oauth: false, enabled: true } } }, null, 2);
    const entry = agent === 'gemini' ? { httpUrl: url, headers }
        : { type: agent === 'cline' ? 'streamableHttp' : 'http', url, headers };
    return JSON.stringify({ [agent === 'vscode' ? 'servers' : 'mcpServers']: { 'zentao-mcp': entry } }, null, 2);
}

export function mcpAgentPrompt(site: string, url: string, token: string, locale: McpStartLocale = 'zh'): string {
    if (locale === 'en') return [
        'Help me configure our ZenTao MCP service in the Agent I am currently using.', '',
        'Server name: zentao-mcp', `ZenTao site: ${site}`, `MCP server URL: ${url}`,
        'Transport: Streamable HTTP', `Authentication header: token: ${token}`, '',
        'Follow the official documentation for this Agent to prepare the user-level MCP configuration, preserving existing services.',
        'Tell me the full path of the MCP configuration file to edit, the field for the token request header, and how to set it. For settings managed through a UI, give me the entry point and field.',
        'If the token is a placeholder, I will fill in the real value locally. Do not ask me to send my ZenTao password or token in this conversation.',
        'There is no need to install zentao-cli or start an MCP process locally.',
        'Use the token only in request headers. Do not display the real token in replies or commit it to a repository.',
        'Wait until I have set the token locally, then explain how to reload or restart the Agent.',
        'Finally, verify the connection: Use the zentao-mcp MCP to query the products I can access. Show only their IDs and names.',
    ].join('\n');
    return [
        '请帮我在当前使用的 Agent 中配置公司的禅道 MCP 服务。', '',
        '服务名称：zentao-mcp', `禅道地址：${site}`, `MCP 服务地址：${url}`,
        '传输方式：Streamable HTTP', `认证请求头：token: ${token}`, '',
        '请按当前 Agent 的官方文档准备用户级 MCP 配置，保留已有服务。',
        '请告知需要修改的 MCP 配置文件完整路径，以及设置 token 请求头的具体字段和方法；若通过界面配置，请给出入口和字段。',
        'Token 为占位符时，由我在本机填写真实值。不要要求我在对话中提供禅道密码或 Token。',
        '本机无需安装 zentao-cli 或启动 MCP 进程。',
        'Token 只用于请求头。不要在回复中显示真实 Token，也不要提交到项目仓库。',
        '等我在本机设置好 Token 后，再指导我重载或重启 Agent。',
        '最后验证连接：请通过 zentao-mcp MCP 查询我有权访问的产品列表，只显示 ID 和名称。',
    ].join('\n');
}

const arrowRight = pixelIcon('M8 2h2v2h2v2h2v1h1v2h-1v1h-2v2h-2v2H8v-2h1v-2h2V9H1V7h10V6H9V4H8z');
const arrowLeft = pixelIcon('M8 2H6v2H4v2H2v1H1v2h1v1h2v2h2v2h2v-2H7v-2H5V9h10V7H5V6h2V4h1z');
const visibilityIcon = `<span class="zt-eye">${pixelIcon('M5 3h6v1h2v1h1v1h1v1h1v2h-1v1h-1v1h-1v1h-2v1H5v-1H3v-1H2v-1H1V9H0V7h1V6h1V5h1V4h2zM5 5v1H3v1H2v2h1v1h2v1h6v-1h2V9h1V7h-1V6h-2V5zM7 6h2v1h1v2H9v1H7V9H6V7h1z')}</span>
    <span class="zt-eye-off">${pixelIcon('M1 2h2v1h1v1h1v1h1v1h1v1h1v1h1v1h1v1h1v1h1v1h1v1h1v2h-2v-1h-1v-1h-1v-1H9v-1H8v-1H7V9H6V8H5V7H4V6H3V5H2V4H1zM7 3h4v1h2v1h1v1h1v1h1v2h-1v1h-2V9h1V7h-1V6h-2V5H8V4H7zM1 7h2v2h1v1h2v1h1v1h1v1H5v-1H3v-1H2v-1H1V9H0V8h1z')}</span>`;

/** A self-contained page: only appearance preferences persist, never credentials. */
export function renderMcpStartPage(options: McpHttpOptions & { nonce: string; key: string }): string {
    const t = (key: keyof typeof mcpStartMessages.zh) => escapeHtml(mcpStartMessages.zh[key]);
    const header = pageHeader(
        `<select id="zt-language" data-i18n-aria="language" aria-label="${t('language')}">
            <option value="zh" lang="zh-CN">中文</option>
            <option value="en" lang="en">English</option>
          </select>`,
        `<button type="button" id="zt-theme-switch" class="icon-button zt-theme" role="switch" aria-checked="false" aria-label="${t('darkMode')}">${themeIcons}</button>`,
    );
    const data = JSON.stringify({ site: options.url, key: options.key, readOnly: !!options.readOnly, modules: options.modules, guides: mcpStartGuides, messages: mcpStartMessages }).replace(/</g, '\\u003c');
    return brandText`<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark"><meta name="referrer" content="no-referrer">
  <title>${t('title')} · ZenTao</title>
  <script nonce="${escapeHtml(options.nonce)}">
    try {
      const theme = localStorage.getItem('zentao-mcp-theme');
      if (theme === 'dark' || theme === 'light') document.documentElement.dataset.theme = theme;
    } catch {}
  </script>
  <style nonce="${escapeHtml(options.nonce)}">
    ${pageStyles}
    ${startStyles}
  </style>
</head>
<body>
    ${header}
    <main class="zt-main">
      <div class="zt-heading">
        <h1>${plug}<span data-i18n="title">${t('title')}</span></h1>
        <div class="zt-intro zt-site"><span data-i18n="site">禅道站点</span><a href="${escapeHtml(options.url)}" target="_blank" rel="noreferrer">${escapeHtml(options.url.replace(/^https?:\/\//, ''))} ↗</a></div>
      </div>
      <noscript><p class="zt-notice">${t('noScript')}</p></noscript>
      <p id="zt-insecure" class="zt-notice" data-i18n="insecure" hidden></p>
      <section data-i18n-aria="steps" aria-label="接入步骤">
        <nav class="zt-steps" data-i18n-aria="progress" aria-label="接入进度">
          <button type="button" id="zt-go-token" class="zt-step" aria-current="step"><span id="zt-first-number">01</span><span data-i18n="step1">准备 Token</span></button>
          <span class="zt-step-connector" aria-hidden="true"></span>
          <button type="button" id="zt-go-setup" class="zt-step"><span id="zt-second-number">02</span><span data-i18n="step2">配置 Agent</span></button>
          <span class="zt-step-connector" aria-hidden="true"></span>
          <button type="button" id="zt-go-verify" class="zt-step"><span>03</span><span data-i18n="step3">验证连接</span></button>
        </nav>
        <section id="zt-token-panel" data-i18n-aria="step1" aria-label="准备 Token">
          <fieldset id="zt-credentials" disabled>
            <div class="method-options" role="group" data-i18n-aria="method" aria-label="Token 获取方式">
              <label><input type="radio" name="zt-method" value="login" checked><span data-i18n="login">账号登录</span></label>
              <label><input type="radio" name="zt-method" value="token"><span data-i18n="existing">已有 Token</span></label>
            </div>
            <form id="zt-login-form" novalidate>
              <fieldset id="zt-login-fields">
                <div class="zt-field">
                  <label class="zt-label" for="zt-account" data-i18n="username">用户名</label>
                  <input id="zt-account" class="zt-input" type="text" name="username" autocomplete="username" maxlength="256" required aria-describedby="zt-login-feedback">
                </div>
                <div class="zt-field">
                  <label class="zt-label" for="zt-password" data-i18n="password">密码</label>
                  <div class="zt-password">
                    <input id="zt-password" class="zt-input" type="password" name="password" autocomplete="current-password" maxlength="4096" required aria-describedby="zt-login-feedback">
                    <button type="button" class="icon-button zt-reveal" data-reveal="zt-password" aria-label="显示密码" aria-pressed="false">${visibilityIcon}</button>
                  </div>
                </div>
              </fieldset>
              <div id="zt-existing-token" class="zt-field" hidden>
                <label class="zt-label" for="zt-existing" data-i18n="personalToken">个人 Token</label>
                <div class="zt-password">
                  <input id="zt-existing" class="zt-input" type="password" autocomplete="off" spellcheck="false" aria-describedby="zt-login-feedback">
                  <button type="button" class="icon-button zt-reveal" data-reveal="zt-existing" aria-label="显示 Token" aria-pressed="false">${visibilityIcon}</button>
                </div>
              </div>
              <button type="submit" id="zt-continue" class="button zt-primary zt-continue"><span>获取 Token 并继续</span>${arrowRight}</button>
              <p id="zt-login-feedback" class="zt-feedback" role="status" aria-live="polite"></p>
            </form>
          </fieldset>
          <div class="zt-panel-footer"><button type="button" id="zt-skip" class="zt-link"><span data-i18n="skip">稍后填写 Token，先看配置</span>${arrowRight}</button></div>
        </section>
        <section id="zt-setup-panel" data-i18n-aria="step2" aria-label="配置 Agent" hidden>
          <div class="method-options" role="group" data-i18n-aria="setupMethod" aria-label="配置方式">
            <label><input type="radio" name="zt-setup-method" value="agent" checked><span data-i18n="agentSetup">让 Agent 配置</span></label>
            <label><input type="radio" name="zt-setup-method" value="manual"><span data-i18n="manual">手动配置</span></label>
          </div>
          <section class="zt-token" aria-labelledby="zt-token-heading">
            <div class="zt-token-heading-row">
              <h2 id="zt-token-heading" class="zt-token-heading" data-i18n="personalToken">个人 Token</h2>
              <span id="zt-token-status" class="zt-token-state" data-empty="true">未填写</span>
              <div id="zt-token-empty"><button type="button" id="zt-add-token" class="zt-link" data-i18n="enterToken">填写 Token</button></div>
            </div>
            <div id="zt-token-filled" hidden>
              <label class="zt-screenreader" for="zt-current-token" data-i18n="personalToken">个人 Token</label>
              <div class="zt-password">
                <input id="zt-current-token" class="zt-input" type="password" readonly autocomplete="off" spellcheck="false">
                <button type="button" class="icon-button zt-reveal" data-reveal="zt-current-token" aria-label="显示 Token" aria-pressed="false">${visibilityIcon}</button>
              </div>
              <div class="zt-token-tools">
                <button type="button" id="zt-copy-token" class="zt-link" data-i18n="copyToken">复制 Token</button>
                <button type="button" id="zt-change-token" class="zt-link" data-i18n="changeToken">更换 Token</button>
                <button type="button" id="zt-clear-token" class="zt-link" data-i18n="clearToken">清除 Token</button>
              </div>
              <label class="zt-checkbox"><input id="zt-include" type="checkbox" aria-describedby="zt-include-warning" disabled><span data-i18n="includeToken">${t('includeToken')}</span></label>
              <p id="zt-include-warning" class="zt-caption zt-notice zt-warning" data-i18n="includeWarning" role="status" hidden>${t('includeWarning')}</p>
            </div>
            <p id="zt-token-feedback" class="zt-feedback zt-token-feedback" role="status" aria-live="polite"></p>
          </section>
          <div id="zt-assisted-setup">
            <p class="zt-setup-text" data-i18n="setupIntro">${t('setupIntro')}</p>
            <div class="zt-preview">
              <button type="button" id="zt-preview-toggle" class="zt-preview-trigger" aria-expanded="false" aria-controls="zt-prompt-preview" aria-label="展开接入说明">
                <span class="zt-preview-heading"><span data-i18n="previewPrompt">预览说明</span><span id="zt-preview-action">展开</span></span>
                <span id="zt-prompt-excerpt" class="zt-prompt-excerpt"></span>
              </button>
              <pre id="zt-prompt-preview" class="zt-code" hidden tabindex="0"></pre>
            </div>
            <button id="zt-copy-prompt" type="button" class="button zt-primary zt-copy">${copy}<span data-i18n="copyInstructions">复制接入说明</span></button>
            <p id="zt-copy-feedback" class="zt-feedback" role="status" aria-live="polite"></p>
          </div>
          <div id="zt-manual" hidden>
            <label class="zt-label" for="zt-client" data-i18n="chooseAgent">选择 Agent</label>
            <select id="zt-client" class="zt-input">${mcpStartGuides.map(g => `<option value="${g.id}">${g.name}</option>`).join('')}</select>
            <p id="zt-agent-steps" class="zt-caption zt-guide-text"></p>
            <a id="zt-agent-docs" class="zt-docs" target="_blank" rel="noreferrer" data-i18n="officialDocs"></a>
            <pre id="zt-config" class="zt-code" tabindex="0"></pre>
            <p class="zt-caption" data-i18n="mergeHint"></p>
            <button id="zt-copy-config" type="button" class="button zt-primary zt-copy">${copy}<span data-i18n="copyConfig">复制配置</span></button>
            <p id="zt-config-feedback" class="zt-feedback" role="status" aria-live="polite"></p>
          </div>
          <div class="zt-panel-footer"><button type="button" id="zt-next-verify" class="zt-link"><span data-i18n="nextVerify">配置好了，去验证</span>${arrowRight}</button></div>
        </section>
        <section id="zt-verify-panel" data-i18n-aria="step3" aria-label="验证连接" hidden>
          <h2 class="zt-setup-title" data-i18n="verifyTitle">在 Agent 中验证</h2>
          <p class="zt-setup-text" data-i18n="verifyIntro">重载或重启 Agent 后，发送这条提问：</p>
          <pre id="zt-verify-prompt" class="zt-verification-prompt" data-i18n="verifyPrompt" tabindex="0">请通过 zentao-mcp MCP 查询我有权访问的产品列表，只显示 ID 和名称。</pre>
          <button type="button" id="zt-copy-verify" class="button zt-primary">${copy}<span data-i18n="copyVerify">复制验证提问</span></button>
          <p id="zt-verify-feedback" class="zt-feedback" role="status" aria-live="polite"></p>
          <p class="zt-caption zt-verify-note" data-i18n="verifyResult">检查返回的产品 ID 和名称。列表为空时，请确认账号的产品访问权限。</p>
          <details class="zt-details">
            <summary><span data-i18n="troubleshoot">没有连接成功？</span>${caretRight}</summary>
            <p class="zt-details-body zt-caption" data-i18n="troubleshootText">确认 MCP 服务已启用，且 Agent 能访问服务地址。Token 失效时，重新获取并更新 Agent 配置。</p>
          </details>
          <div class="zt-panel-footer"><button type="button" id="zt-back-setup" class="zt-link">${arrowLeft}<span data-i18n="backSetup">返回配置</span></button></div>
        </section>
      </section>
      <footer class="zt-page-footer">
        <details class="zt-details">
          <summary><span data-i18n="details">接入详情</span>${caretRight}</summary>
          <div class="zt-details-body">
            <p><span data-i18n="mcpAddress">MCP 地址：</span><code id="zt-mcp-url"></code></p>
            <p id="zt-address-hint"></p>
            <p id="zt-permissions">${t(options.readOnly ? 'readOnly' : 'readWrite')} · ${escapeHtml(options.modules?.join('、') || mcpStartMessages.zh.allModules)} · ${t('accountPermissions')}</p>
            ${!brand ? `<p><a href="https://github.com/easysoft/zentao-cli/blob/main/docs/mcp-user-guide.md" target="_blank" rel="noreferrer" data-i18n="guide">完整接入指南 ↗</a></p>` : ''}
          </div>
        </details>
      </footer>
    </main>

<script nonce="${escapeHtml(options.nonce)}">
  const data = ${data};
  const makeConfig = ${brandText(mcpClientConfig.toString())};
  const makePrompt = ${brandText(mcpAgentPrompt.toString())};
  ${mcpStartScript}
</script>
</body></html>`;
}
