// Like Pixel Tao, these glyphs use a 16 × 16 grid and inherit the ink color.
export function pixelIcon(path: string) {
  return `<svg viewBox="0 0 16 16" fill="currentColor" fill-rule="evenodd" shape-rendering="crispEdges" aria-hidden="true" focusable="false"><path d="${path}"/></svg>`;
}

export const moon = pixelIcon(
  "M6 1h3v1H8v4h1v2h2v1h4v1h-1v2h-1v1h-2v1H9v1H6v-1H4v-1H3v-1H2v-2H1V6h1V4h1V3h1V2h2zM6 3H5v1H4v1H3v6h1v1h2v1h4v-1h2v-1H9v-1H7V8H6z",
);
export const sun = pixelIcon(
  "M7 0h2v3H7zM7 13h2v3H7zM0 7h3v2H0zM13 7h3v2h-3zM2 2h2v2H2zM12 2h2v2h-2zM2 12h2v2H2zM12 12h2v2h-2zM6 4h4v1h1v1h1v4h-1v1h-1v1H6v-1H5v-1H4V6h1V5h1zM6 6v4h4V6z",
);

export const caretRight = pixelIcon("M5 2h2v2h2v2h2v4H9v2H7v2H5v-2h1v-2h2V6H6V4H5z");
export const caretDown = pixelIcon(
  "M2 5h2v1h2v2h4V6h2V5h2v2h-1v1h-2v2H9v1H7v-1H5V8H3V7H2z",
);
export const copy = pixelIcon(
  "M5 1h9v1h1v9h-3v3h-1v1H2v-1H1V5h1V4h3zM7 3v1h4v1h1v4h1V3zM3 6v7h7V6z",
);
export const plug = pixelIcon("M5 0h2v4h2V0h2v4h3v5h-2v2h-2v1H9v4H7v-4H6v-1H4V9H2V4h3z");
export const terminal = pixelIcon(
  "M1 2h2v2h2v2h2v4H5v2H3v2H1v-2h1v-2h2V6H2V4H1zM8 12h7v2H8z",
);
