export function el<K extends keyof HTMLElementTagNameMap>(
  owner: Document,
  tag: K,
  props?: { text?: string; className?: string; dataRole?: string },
): HTMLElementTagNameMap[K] {
  const node = owner.createElement(tag);
  if (props?.className) node.className = props.className;
  if (props?.dataRole) node.dataset['role'] = props.dataRole;
  if (props?.text !== undefined) node.textContent = props.text;
  return node;
}

export function button(owner: Document, label: string, className = ''): HTMLButtonElement {
  const node = el(owner, 'button', { text: label, className });
  node.type = 'button';
  return node;
}

export function action(owner: Document, dataRole: string, label: string, act: () => void, className = 'action'): HTMLButtonElement {
  const made = el(owner, 'button', { text: label, className, dataRole });
  made.type = 'button';
  made.addEventListener('click', act);
  return made;
}

export function selectedOption(select: HTMLSelectElement): HTMLOptionElement | undefined {
  return [...select.options].find((option) => option.selected);
}

export function clear(node: Node): void {
  while (node.firstChild) node.removeChild(node.firstChild);
}
