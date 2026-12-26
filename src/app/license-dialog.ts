import type { Lang } from '../html/page.ts';
import type { NoticeBasis, Notices, PackageNotice } from '../notice/notices.ts';
import { text, type CopyKey } from './i18n.ts';

interface LicenseDialog {
  dialog: HTMLDialogElement;
  open(): void;
  apply(): void;
}

export function buildLicenseDialog(owner: Document, lang: () => Lang, notices: Notices): LicenseDialog {
  const labels: (() => void)[] = [];
  const label = <K extends keyof HTMLElementTagNameMap>(tag: K, key: CopyKey, vars?: () => Record<string, string>): HTMLElementTagNameMap[K] => {
    const element = owner.createElement(tag);
    labels.push(() => {
      element.textContent = text(lang(), key, vars?.());
    });
    return element;
  };
  const line = (key: CopyKey, vars: Record<string, string>): HTMLParagraphElement => label('p', key, () => vars);
  const pre = (content: string): HTMLPreElement => {
    const element = owner.createElement('pre');
    element.textContent = content;
    return element;
  };
  const section = (name: string, heading: CopyKey, ...content: Element[]): HTMLElement => {
    const element = owner.createElement('section');
    element.dataset['section'] = name;
    element.append(label('h3', heading), ...content);
    return element;
  };
  const basisText = (basis: NoticeBasis): string => {
    if (basis.kind === 'inlined') return text(lang(), 'licensesBasisInlined', { host: basis.host });
    if (basis.kind === 'generated') return text(lang(), 'licensesBasisGenerated', { file: basis.file });
    if (basis.kind === 'compiled') return text(lang(), 'licensesBasisCompiled');
    return text(lang(), 'licensesBasisBundled');
  };
  const library = (entry: PackageNotice): HTMLElement => {
    const element = owner.createElement('article');
    element.dataset['package'] = entry.name;
    const heading = owner.createElement('h4');
    heading.textContent = `${entry.name} ${entry.version}`;
    const meta = label('p', 'licensesMeta', () => ({ license: entry.license, basis: basisText(entry.basis) }));
    element.append(heading, meta, pre(entry.text));
    if (entry.preserved.length > 0) element.append(label('p', 'licensesPreserved'), ...entry.preserved.map(pre));
    return element;
  };

  const dialog = owner.createElement('dialog');
  dialog.dataset['role'] = 'license-dialog';
  const body = owner.createElement('div');
  body.className = 'license-body';
  body.tabIndex = 0;
  const { product } = notices;
  body.append(
    section('tool', 'licensesTool', line('licensesProduct', { name: product.name, version: product.version, license: product.license }), pre(product.text)),
    section('libraries', 'licensesLibraries', ...notices.packages.map(library)),
    section('themes', 'licensesThemes', ...notices.themes.map((theme) => line('licensesCredit', { scheme: theme.scheme, notice: theme.notice, license: theme.license, project: theme.project }))),
    section('data', 'licensesData', ...notices.data.map((credit) => line('licensesDataCredit', { name: credit.name, source: credit.source, license: credit.license }))),
  );
  const menu = owner.createElement('menu');
  const close = label('button', 'close');
  close.type = 'button';
  close.className = 'action';
  close.dataset['role'] = 'license-close';
  menu.append(close);
  dialog.append(label('h2', 'licensesTitle'), body, menu);
  close.addEventListener('click', () => dialog.close());
  const apply = (): void => {
    for (const write of labels) write();
  };
  apply();
  return {
    dialog,
    open() {
      apply();
      if (!dialog.open) dialog.showModal();
    },
    apply,
  };
}
