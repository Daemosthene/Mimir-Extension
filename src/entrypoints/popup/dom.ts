/** Typed getElementById that fails loudly if the popup markup changes. */
export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Popup markup is missing #${id}`);
  return el as T;
}
