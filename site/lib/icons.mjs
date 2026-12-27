// A few line icons, always next to a word that says the same.
const PATHS = {
  // Kinds of live model
  queue: '<path d="M2 7h4v6H2zM8 7h4v6H8zM14.5 6.5 18 10l-3.5 3.5"/>',
  cache: '<path d="M3 6h9v9H3zM6 6V3h11v11h-5"/>',
  index: '<path d="M8 2.5h4v4H8zM2 13.5h4v4H2zM14 13.5h4v4h-4zM10 6.5V10M4 13.5V10h12v3.5"/>',
  retries: '<path d="M16.5 10a6.5 6.5 0 1 1-2-4.7M16.5 2.5v4h-4"/>',
  // Everything else
  alarm: '<path d="M10 3 18 17H2zM10 8v4.5M10 14.4v.6"/>',
  pause: '<path d="M7 4v12M13 4v12"/>',
  play: '<path d="M6 4l10 6-10 6z"/>',
  chevron: '<path d="M5 8l5 5 5-5"/>',
};

export const icon = (name) =>
  `<svg class="icon icon-${name}" viewBox="0 0 20 20" aria-hidden="true">${PATHS[name]}</svg>`;
