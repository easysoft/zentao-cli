import { brand, brandLogo, brandText } from '../brand.js';
import baseStyles from '../../site/src/base.css' with { type: 'text' };
import wordmark from '../../site/src/pixel-wordmark.svg' with { type: 'text' };
import { caretDown, moon, pixelIcon, sun } from '../../site/src/pixels.js';
import formStyles from './page.css' with { type: 'text' };

// Inline only static, local assets. Both pages use a nonce and forbid external resources.
export const pageStyles = baseStyles + formStyles;

export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[character]!));

// Flat Pixel Tao geometry from site/public/brand/pixel-tao-terminal-blue-flat.svg.
const logo = brandLogo(
    pixelIcon('M6 1h4v1H6z M4 2h8v1H4z M3 3h10v1H3z M2 4h2v1H2z M9 4h5v1H9z M2 5h1v1H2z M4 5h2v1H4z M10 5h4v1h-4z M1 6h5v1H1z M11 6h4v1h-4z M1 7h4v1H1z M6 7h4v1H6z M13 7h2v1h-2z M1 8h3v1H1z M5 8h3v1H5z M10 8h5v1h-5z M1 9h3v1H1z M5 9h2v1H5z M8 9h1v1H8z M11 9h4v1h-4z M2 10h2v1H2z M5 10h5v1H5z M11 10h3v1h-3z M2 11h2v1H2z M6 11h3v1H6z M11 11h3v1h-3z M3 12h2v1H3z M10 12h3v1h-3z M4 13h8v1H4z M6 14h4v1H6z'),
    'zt-logo',
);
const name = brand ? brandText('ZenTao CLI') : `
    <span class="zt-screenreader">ZenTao CLI</span>
    ${wordmark.replace('<svg ', '<svg class="zt-wordmark" aria-hidden="true" fill="currentColor" ')}`;
const globe = pixelIcon('M5 1h6v1h2v1h1v2h1v6h-1v2h-1v1h-2v1H5v-1H3v-1H2v-2H1V5h1V3h1V2h2zM7 3v1H6v3h4V4H9V3zM4 4v1H3v2h2V4zM11 4v3h2V5h-1V4zM3 9v2h1v1h1V9zM6 9v3h1v1h2v-1h1V9zM11 9v3h1v-1h1V9z');
export const themeIcons = `<span class="zt-sun">${sun}</span><span class="zt-moon">${moon}</span>`;

export function pageHeader(languageSelect: string, themeControl: string) {
    return `<header class="zt-header">
      <div class="zt-topbar">
        <div class="zt-brand">${logo}${name}</div>
        <div class="zt-preferences">
          <label class="zt-language">${globe}${languageSelect}${caretDown}</label>
          ${themeControl}
        </div>
      </div>
    </header>`;
}
