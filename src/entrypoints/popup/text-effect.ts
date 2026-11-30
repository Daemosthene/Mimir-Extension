// The rolling-letters hover effect on the popup's tool buttons. Each label is
// split into two rows of per-character spans that the CSS animates.

const EXCLUDED_IDS = new Set([
  "enterPromptBtn", "editTextBtn", "bubbleModeBtn", "openSettings", "generatePromptBtn",
  "cancelPromptBtn", "backToTools", "resultCopyBtn", "resultCloseBtn",
  "mimir-upgrade-modal-btn", "mimir-upgrade-modal-login"
]);

function shouldSkip(button: HTMLButtonElement): boolean {
  return (
    button.querySelector(".span-mother") !== null ||
    button.classList.contains("toggle-description") ||
    button.classList.contains("result-copy-btn") ||
    button.classList.contains("result-close-btn") ||
    EXCLUDED_IDS.has(button.id) ||
    (button.textContent ?? "").includes("Copy")
  );
}

function row(className: string, text: string, font: CSSStyleDeclaration): HTMLSpanElement {
  const mother = document.createElement("span");
  mother.className = className;
  for (const prop of ["fontFamily", "fontSize", "fontWeight", "color"] as const) mother.style[prop] = font[prop];
  for (const char of Array.from(text)) {
    const span = document.createElement("span");
    span.textContent = char === " " ? " " : char;
    for (const prop of ["fontFamily", "fontSize", "fontWeight", "color"] as const) span.style[prop] = font[prop];
    mother.appendChild(span);
  }
  return mother;
}

export function applyTextEffect(button: HTMLButtonElement): void {
  if (shouldSkip(button)) return;
  const label = (button.textContent ?? "").trim();
  button.dataset.originalText = label;
  button.setAttribute("aria-label", label); // the span soup isn't readable to screen readers
  const font = window.getComputedStyle(button);
  button.replaceChildren(row("span-mother", label, font), row("span-mother2", label, font));
}

/** Applies the effect to current buttons and any added later. */
export function installTextEffect(root: HTMLElement = document.body): void {
  root.querySelectorAll("button").forEach(applyTextEffect);
  new MutationObserver((mutations) => {
    for (const m of mutations) {
      m.addedNodes.forEach((node) => {
        if (!(node instanceof HTMLElement)) return;
        if (node instanceof HTMLButtonElement) applyTextEffect(node);
        node.querySelectorAll("button").forEach(applyTextEffect);
      });
    }
  }).observe(root, { childList: true, subtree: true });
}
