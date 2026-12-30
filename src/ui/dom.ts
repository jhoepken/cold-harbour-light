export function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} not found`);
  return el as T;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  children: (Node | string)[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

export function show(
  node: HTMLElement,
  visible: boolean,
  display: 'block' | 'flex' = 'block',
): void {
  node.classList.toggle('hidden', !visible);
  if (display === 'flex') node.classList.toggle('flex', visible);
}

export function keyLabel(code: string): string {
  return code.replace(/^Key/, '').replace(/^Digit/, '');
}
