export function el<K extends keyof HTMLElementTagNameMap>(
  owner: Document,
  tag: K,
  props?: { text?: string; className?: string },
): HTMLElementTagNameMap[K] {
  const node = owner.createElement(tag);
  if (props?.className) node.className = props.className;
  if (props?.text !== undefined) node.textContent = props.text;
  return node;
}

export function button(owner: Document, label: string, className = ''): HTMLButtonElement {
  const node = el(owner, 'button', { text: label, className });
  node.type = 'button';
  return node;
}

export function selectedOption(select: HTMLSelectElement): HTMLOptionElement | undefined {
  return [...select.options].find((option) => option.selected);
}

export function clear(node: Node): void {
  while (node.firstChild) node.removeChild(node.firstChild);
}
