import { brand, brandText } from '../brand.js';
import { pixelIcon, terminal } from '../../site/src/pixels.js';
import { escapeHtml, pageHeader, pageStyles, themeIcons } from '../web/page.js';
import { getCliVersion } from '../utils/version.js';
import { browserMessages } from './browser-messages.js';

/** Render a self-contained login page without external assets. */
export function renderBrowserLoginPage(options: {
    nonce: string;
    server?: string;
    account?: string;
    message?: string;
    insecure?: boolean;
}): string {
    const t = (key: keyof typeof browserMessages['zh-CN']) => escapeHtml(browserMessages['zh-CN'][key]);
    const header = pageHeader(
        `<select id="language" data-i18n-label="language" aria-label="${t('language')}" title="${t('language')}">
            <option value="zh-CN" lang="zh-CN">简体中文</option>
            <option value="zh-TW" lang="zh-TW">繁體中文</option>
            <option value="en" lang="en">English</option>
          </select>`,
        `<label class="icon-button zt-theme">
            <span class="zt-system">${pixelIcon('M1 2h14v10H9v1h3v2H4v-2h3v-1H1zM3 4v6h10V4z')}</span>
            ${themeIcons}
            <select id="theme" data-i18n-label="theme" aria-label="${t('theme')}" title="${t('theme')}">
              <option value="system" data-i18n="system">${t('system')}</option>
              <option value="light" data-i18n="light">${t('light')}</option>
              <option value="dark" data-i18n="dark">${t('dark')}</option>
            </select>
          </label>`,
    );

    return brandText`<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <meta name="referrer" content="no-referrer">
  <title>${t('title')} · ZenTao CLI</title>
  <script nonce="${escapeHtml(options.nonce)}">
    const systemTheme = matchMedia('(prefers-color-scheme: dark)');
    let preference = 'system';
    try {
      const saved = localStorage.getItem('zentao-login-theme');
      if (saved === 'light' || saved === 'dark') preference = saved;
    } catch {}
    function applyTheme() {
      const root = document.documentElement;
      root.dataset.preference = preference;
      root.dataset.theme = preference === 'system' ? (systemTheme.matches ? 'dark' : 'light') : preference;
    }
    systemTheme.addEventListener('change', applyTheme);
    applyTheme();
  </script>
  <style nonce="${escapeHtml(options.nonce)}">
    ${pageStyles}
    .zt-theme span { display: none; }
    [data-preference="system"] .zt-system, [data-preference="light"] .zt-sun, [data-preference="dark"] .zt-moon { display: block; }
    .zt-heading { padding-bottom: 18px; border-bottom: 1px solid var(--border); }
    #server-hint { margin-top: 6px; }
    .zt-actions { display: flex; gap: 12px; margin-top: 24px; }
    #submit { flex: 1; }
    #privacy, #http-notice { margin-top: 12px; }
    .zt-notice { margin-top: 16px; }
    .zt-warning:first-child { margin: 0 0 18px; }
    .zt-notice.success { color: var(--success); }
    .zt-page-footer { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 16px; }
    .zt-page-footer > span { font-family: var(--mono); margin-right: auto; }
    .zt-page-footer a { line-height: 32px; }
    @media (max-width: 400px) {
      .zt-actions .button { padding-inline: 12px; }
      .zt-page-footer { gap: 0 12px; }
      .zt-product { display: none; }
    }
  </style>
</head>
<body>
  ${header}
  <main class="zt-main">
    <div class="zt-heading">
      <h1>${terminal}<span id="title">${t('title')}</span></h1>
      <p class="zt-intro" id="intro">${escapeHtml(options.message ?? browserMessages['zh-CN'].intro)}</p>
    </div>
    <form id="login-form" method="post" action="/login">
      ${options.insecure ? `<p class="zt-notice zt-warning" data-i18n="insecureNotice">${t('insecureNotice')}</p>` : ''}
      <fieldset id="fields" disabled>
        <div class="zt-field">
          <label class="zt-label" for="server" data-i18n="server">${t('server')}</label>
          <input class="zt-input" id="server" name="server" type="url" autocomplete="url" inputmode="url" spellcheck="false" required placeholder="https://zentao.example.com" value="${escapeHtml(options.server ?? '')}" aria-describedby="server-hint http-notice">
          <p class="zt-caption" id="server-hint" data-i18n="serverHint">${t('serverHint')}</p>
          <p class="zt-notice zt-warning" id="http-notice" data-i18n="httpNotice" hidden>${t('httpNotice')}</p>
        </div>
        <div class="zt-field">
          <label class="zt-label" for="account" data-i18n="account">${t('account')}</label>
          <input class="zt-input" id="account" name="username" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" required value="${escapeHtml(options.account ?? '')}">
        </div>
        <div class="zt-field">
          <label class="zt-label" for="password" data-i18n="password">${t('password')}</label>
          <input class="zt-input" id="password" name="password" type="password" autocomplete="current-password" required>
        </div>
        <div class="zt-actions">
          <button class="button" id="submit" type="submit">${t('submit')}</button>
          <button class="button button-secondary" id="cancel" type="button">${t('cancel')}</button>
        </div>
      </fieldset>
    </form>
    <noscript><p class="zt-notice zt-warning">${t('noScript')} / Please enable JavaScript and restart login from ZenTao CLI.</p></noscript>
    <p class="zt-notice" id="feedback" role="status" aria-live="polite" tabindex="-1" hidden></p>
    <p class="zt-caption" id="privacy" data-i18n="privacy">${t('privacy')}</p>
    <footer class="zt-page-footer">
      <span><span class="zt-product">ZenTao CLI </span>v${escapeHtml(getCliVersion())}</span>
      <a href="https://www.zentao.net/" target="_blank" rel="noopener noreferrer" data-i18n="website" data-i18n-label="websiteLabel" aria-label="${t('websiteLabel')}">${t('website')}</a>
${!brand || brand.repository ? `      <a href="${brand?.repository ?? "https://github.com/easysoft/zentao-cli"}" target="_blank" rel="noopener noreferrer" data-i18n-label="githubLabel" aria-label="${t('githubLabel')}">GitHub</a>` : ''}
    </footer>
  </main>
  <script nonce="${escapeHtml(options.nonce)}">
    (() => {
      const messages = ${JSON.stringify(browserMessages).replace(/</g, '\\u003c')};
      let sessionKey = location.hash.slice(1);
      history.replaceState(null, '', location.pathname);
      const form = document.getElementById('login-form');
      const fields = document.getElementById('fields');
      const server = document.getElementById('server');
      const account = document.getElementById('account');
      const password = document.getElementById('password');
      const submit = document.getElementById('submit');
      const cancel = document.getElementById('cancel');
      const feedback = document.getElementById('feedback');
      const language = document.getElementById('language');
      const theme = document.getElementById('theme');
      const intro = document.getElementById('intro');
      const customMessage = ${options.message !== undefined} ? intro.textContent : null;
      let locale;
      try { locale = localStorage.getItem('zentao-login-language'); } catch {}
      if (!Object.hasOwn(messages, locale)) {
        locale = (navigator.languages || [navigator.language]).map(value => {
          if (/^zh(?:-|$)/i.test(value)) return /^zh-(?:TW|HK|MO|Hant)(?:-|$)/i.test(value) ? 'zh-TW' : 'zh-CN';
          if (/^en(?:-|$)/i.test(value)) return 'en';
        }).find(Boolean) || 'en';
      }
      language.value = locale;
      theme.value = preference;
      let stage = 'login';
      let pending = '';
      let feedbackState;
      const translate = (key, args = {}) => messages[locale][key].replace(/\{(account|server)\}/g, (_, name) => args[name] ?? '');

      function render() {
        document.documentElement.lang = locale;
        document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = translate(el.dataset.i18n); });
        document.querySelectorAll('[data-i18n-label]').forEach(el => { el.setAttribute('aria-label', translate(el.dataset.i18nLabel)); });
        language.setAttribute('title', translate('language') + ': ' + locale);
        theme.setAttribute('title', translate('theme') + ': ' + translate(theme.value));
        const title = translate(stage === 'login' ? 'title' : stage === 'success' ? 'successTitle' : 'cancelTitle');
        document.getElementById('title').textContent = title;
        document.title = title + ' · ZenTao CLI';
        intro.textContent = stage === 'login' ? (customMessage ?? translate('intro')) : translate('finishedIntro');
        submit.textContent = translate(pending === 'submit' ? 'submitting' : 'submit');
        cancel.textContent = translate(pending === 'cancel' ? 'cancelling' : 'cancel');
        if (feedbackState) feedback.textContent = translate(feedbackState.key, feedbackState.args);
      }
      function savePreference(name, value) {
        try { localStorage.setItem('zentao-login-' + name, value); } catch {}
      }
      language.addEventListener('change', () => {
        if (!Object.hasOwn(messages, language.value)) return;
        locale = language.value;
        savePreference('language', locale);
        render();
      });
      theme.addEventListener('change', () => {
        preference = theme.value;
        applyTheme();
        savePreference('theme', theme.value);
        render();
      });
      render();

      function showFeedback(key, state, args) {
        feedbackState = { key, args };
        feedback.className = 'zt-notice ' + state;
        feedback.hidden = false;
        render();
      }
      function finish(nextStage, messageKey, args) {
        stage = nextStage;
        password.value = '';
        sessionKey = '';
        form.hidden = true;
        document.getElementById('privacy').hidden = true;
        showFeedback(messageKey, 'success', args);
        feedback.focus();
      }
      async function request(path, body) {
        const response = await fetch(path, {
          method: 'POST', mode: 'same-origin', credentials: 'omit', cache: 'no-store', redirect: 'error',
          headers: { 'Content-Type': 'application/json', 'X-Zentao-Login': sessionKey },
          body: JSON.stringify(body),
        });
        const result = await response.json();
        if (!response.ok || !result.ok) {
          throw new Error(Object.hasOwn(messages[locale], result.errorCode) ? result.errorCode : 'requestFailed');
        }
        return result;
      }
      function updateHttpNotice() {
        document.getElementById('http-notice').hidden = !server.value.trim().toLowerCase().startsWith('http://');
      }
      server.addEventListener('input', updateHttpNotice);
      updateHttpNotice();
      if (!sessionKey) {
        showFeedback('expired', 'error');
        return;
      }
      fields.disabled = false;
      (server.value ? (account.value ? password : account) : server).focus();
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (fields.disabled) return;
        fields.disabled = true;
        form.setAttribute('aria-busy', 'true');
        pending = 'submit';
        feedback.hidden = true;
        render();
        try {
          const result = await request('/login', { server: server.value.trim(), account: account.value.trim(), password: password.value });
          finish('success', 'successMessage', { account: result.account, server: result.server });
        } catch (error) {
          password.value = '';
          showFeedback(Object.hasOwn(messages[locale], error.message) ? error.message : 'connectionFailed', 'error');
          fields.disabled = false;
          password.focus();
        } finally {
          pending = '';
          render();
          form.removeAttribute('aria-busy');
        }
      });
      cancel.addEventListener('click', async () => {
        if (fields.disabled) return;
        password.value = '';
        fields.disabled = true;
        pending = 'cancel';
        render();
        try {
          await request('/cancel', {});
          finish('cancel', 'cancelMessage');
        } catch {
          showFeedback('cancelFailed', 'error');
          fields.disabled = false;
        } finally {
          pending = '';
          render();
        }
      });
    })();
  </script>
</body>
</html>`;
}
