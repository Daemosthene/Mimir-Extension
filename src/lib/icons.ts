// Mimir's line icons (24x24 grid, stroke="currentColor"), shared by the popup, the
// side panel and the Ctrl+K search. They take the colour of their text, so CSS sets
// them to the theme's accent.

export const ICONS = {
  // tools (the popup tiles use these too)
  summarize: "M4 6h16 M4 12h16 M4 18h10",
  eli5: "M9 18h6 M10 21h4 M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z",
  translate: "M3 5h10 M8 3v2 M5 5c1 4 4 7 7 8 M11 5c-1 4-4 7-7 8 M13 21l4-10 4 10 M14.5 17h5",
  definition: "M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z M4 19V5",
  flashcards: "M7 4h13v12H7z M4 8v12h13",
  socratic: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.7 M12 17h.01",
  citation: "M7 7h4v4c0 3-2 5-4 6 M14 7h4v4c0 3-2 5-4 6",
  dailyBrief: "M4 5h16v15H4z M4 10h16 M8 3v4 M16 3v4",
  enterPrompt: "M4 4h11 M4 4v16h16V9 M10 14l9-9",
  professional: "M3 8h18v11H3z M9 8V5h6v3",
  uploadImage: "M4 5h16v14H4z M4 16l5-5 4 4 3-3 4 4 M15 9h.01",
  aiDetector: "M4 8V4h4 M16 4h4v4 M20 16v4h-4 M8 20H4v-4 M8 12h8",
  chat: "M4 5h16v11H9l-5 4z",
  rewrite: "M12 20h9 M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z",
  custom: "M12 3l2 5 5 2-5 2-2 5-2-5-5-2 5-2z",
  blink: "M13 3L5 14h6l-1 7 8-11h-6z",
  // app
  history: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 7v5l3 2",
  skills: "M12 3l2 5 5 2-5 2-2 5-2-5-5-2 5-2z M19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z",
  editor: "M12 20h9 M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z",
  settings: "M4 6h10 M18 6h2 M4 12h4 M12 12h8 M4 18h12 M16 4v4 M10 10v4 M18 16v4",
  pro: "M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z",
  lock: "M6 11h12v10H6z M8 11V8a4 4 0 0 1 8 0v3 M12 15v2",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z M21 21l-4.3-4.3",
  close: "M6 6l12 12 M18 6L6 18",
  copy: "M8 8h12v12H8z M16 8V4H4v12h4",
  download: "M12 4v11 M7 10l5 5 5-5 M5 20h14",
  key: "M14 10a4 4 0 1 0-3.9 4.9L8 17v3h3v-2h2l1.1-1.1A4 4 0 0 0 14 10z M15.5 8.5h.01",
  trash: "M4 7h16 M10 11v6 M14 11v6 M6 7l1 13h10l1-13 M9 7V4h6v3",
  sidePanel: "M4 4h16v16H4z M14 4v16 M16.5 8h1.5 M16.5 11h1.5",
  // page kinds (popup's page card)
  youtube: "M9 7.5v9l7.5-4.5z",
  web: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M3 12h18 M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9s1-6.5 3.5-9z",
  pdf: "M6 3h9l4 4v14H6z M14 3v5h5 M9 13h6 M9 17h6",
  restricted: "M6 11h12v9H6z M8 11V8a4 4 0 0 1 8 0v3"
} as const;

export type IconName = keyof typeof ICONS;

export function isIconName(name: unknown): name is IconName {
  return typeof name === "string" && Object.prototype.hasOwnProperty.call(ICONS, name);
}

const SVG_NS = "http://www.w3.org/2000/svg";

export function icon(name: IconName, size = 20, strokeWidth = 1.8): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", String(strokeWidth));
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", ICONS[name]);
  path.setAttribute("pathLength", "1"); // lets the Pro "draw on hover" animation work on any icon
  svg.appendChild(path);
  return svg;
}
