// Command palette (Ctrl+K / ⌘K) shared by the popup and the side panel.
// Accessible combobox: the input owns focus; arrow keys move aria-activedescendant.
import { t } from "./i18n";
import { icon as iconSvg, type IconName } from "./icons";

export interface PaletteItem {
  id: string;
  label: string;
  hint?: string;
  icon?: IconName;
  /** Runs inside the key/click event, so it may open the side panel. */
  run: () => void;
}

const STYLE_ID = "mimir-palette-style";
const STYLE = `
.mimir-palette-backdrop {
  position: fixed; inset: 0; z-index: 10000; background: rgba(0,0,0,.5);
  display: flex; align-items: flex-start; justify-content: center; padding-top: 10vh;
}
.mimir-palette {
  width: min(420px, calc(100vw - 24px)); background: var(--surface, #1f1f1f); color: var(--text, #f2f2f2);
  border: 1px solid var(--border, #3a3a3a); border-radius: 10px; box-shadow: 0 16px 40px rgba(0,0,0,.5);
  font: 14px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; overflow: hidden;
}
.mimir-palette input {
  width: 100%; border: 0; border-bottom: 1px solid var(--border, #333); background: transparent; color: inherit;
  padding: 12px 14px; font: inherit; font-size: 15px; outline: none; box-sizing: border-box;
}
.mimir-palette ul { list-style: none; margin: 0; padding: 4px; max-height: 300px; overflow-y: auto; }
.mimir-palette li {
  display: flex; gap: 10px; align-items: center; padding: 7px 10px; border-radius: 6px; cursor: pointer;
}
.mimir-palette li[aria-selected="true"] { background: var(--accent-fill, #3974d3); color: var(--on-accent, #fff); }
.mimir-palette .icon { width: 20px; height: 20px; flex-shrink: 0; display: inline-flex; color: var(--accent-text, var(--accent, #5995f6)); }
.mimir-palette li[aria-selected="true"] .icon { color: inherit; }
.mimir-palette .label { flex: 1; }
.mimir-palette .hint { font-size: 12px; color: var(--text-3, #b8b8b8); }
.mimir-palette li[aria-selected="true"] .hint { color: inherit; }
.mimir-palette .empty { padding: 12px 14px; color: var(--text-3, #a3a3a3); }
`;

/** Items whose label/hint contain every word of the query, in original order. */
export function filterItems(items: readonly PaletteItem[], query: string): PaletteItem[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [...items];
  return items.filter((item) => {
    const hay = `${item.label} ${item.hint ?? ""}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

export interface PaletteOptions {
  /** Offers "ask this" as an item whenever there's a query (the popup's Blink). */
  ask?: { label: (query: string) => string; icon?: IconName; run: (query: string) => void };
  placeholder?: string;
}

let openState: { close: () => void } | null = null;

export function openPalette(items: readonly PaletteItem[], options: PaletteOptions = {}): void {
  if (openState) return;
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = STYLE;
    document.head.appendChild(style);
  }

  const previousFocus = document.activeElement as HTMLElement | null;
  const backdrop = document.createElement("div");
  backdrop.className = "mimir-palette-backdrop";
  const dialog = document.createElement("div");
  dialog.className = "mimir-palette";
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  dialog.setAttribute("aria-label", t("paletteTitle"));

  const input = document.createElement("input");
  input.type = "text";
  input.placeholder = options.placeholder ?? t("palettePlaceholder");
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-expanded", "true");
  input.setAttribute("aria-controls", "mimir-palette-list");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-label", t("paletteTitle"));

  const list = document.createElement("ul");
  list.id = "mimir-palette-list";
  list.setAttribute("role", "listbox");

  dialog.append(input, list);
  backdrop.appendChild(dialog);

  let shown: PaletteItem[] = [];
  let active = 0;

  const close = () => {
    backdrop.remove();
    openState = null;
    previousFocus?.focus?.();
  };
  const choose = (item: PaletteItem | undefined) => {
    if (!item) return;
    close();
    item.run();
  };
  const render = () => {
    shown = filterItems(items, input.value);
    const query = input.value.trim();
    if (options.ask && query) {
      const ask = options.ask;
      shown.push({ id: "ask", label: ask.label(query), icon: ask.icon, run: () => ask.run(query) });
    }
    active = Math.min(active, Math.max(0, shown.length - 1));
    list.replaceChildren();
    if (!shown.length) {
      const empty = document.createElement("li");
      empty.className = "empty";
      empty.textContent = t("paletteNoMatches");
      list.appendChild(empty);
      input.removeAttribute("aria-activedescendant");
      return;
    }
    shown.forEach((item, i) => {
      const li = document.createElement("li");
      li.id = `mimir-palette-${i}`;
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", String(i === active));
      const icon = document.createElement("span");
      icon.className = "icon";
      icon.setAttribute("aria-hidden", "true");
      if (item.icon) icon.appendChild(iconSvg(item.icon, 18));
      const label = document.createElement("span");
      label.className = "label";
      label.textContent = item.label;
      li.append(icon, label);
      if (item.hint) {
        const hint = document.createElement("span");
        hint.className = "hint";
        hint.textContent = item.hint;
        li.appendChild(hint);
      }
      li.addEventListener("mousemove", () => {
        if (active !== i) { active = i; render(); }
      });
      li.addEventListener("click", () => choose(item));
      list.appendChild(li);
    });
    input.setAttribute("aria-activedescendant", `mimir-palette-${active}`);
    list.children[active]?.scrollIntoView({ block: "nearest" });
  };

  input.addEventListener("input", () => { active = 0; render(); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!shown.length) return;
      active = (active + (e.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length;
      render();
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(shown[active]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  });
  backdrop.addEventListener("mousedown", (e) => {
    if (e.target === backdrop) close();
  });

  document.body.appendChild(backdrop);
  openState = { close };
  render();
  input.focus();
}

/** Opens the palette on Ctrl+K / ⌘K with fresh items each time. */
export function installPaletteShortcut(getItems: () => PaletteItem[], options?: PaletteOptions): void {
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") {
      e.preventDefault();
      openPalette(getItems(), options);
    }
  });
}
