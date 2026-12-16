// Like Pixel Tao, these glyphs use a 16 × 16 grid and inherit the ink color.
export function pixelIcon(path: string) {
  return `<svg viewBox="0 0 16 16" fill="currentColor" fill-rule="evenodd" shape-rendering="crispEdges" aria-hidden="true" focusable="false"><path d="${path}"/></svg>`;
}
