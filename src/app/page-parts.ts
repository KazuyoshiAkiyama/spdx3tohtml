import { GRAPH_SCRIPT, VALIDATOR_SCRIPT, type PageInput } from '../html/page.ts';

// What the page contains beside the documents. Export HTML writes it into the new page.
export function pagePartsIn(owner: Document): Omit<PageInput, 'lang'> {
  const textOf = (id: string): string => owner.getElementById(id)?.textContent ?? '';
  const root = owner.getElementById('app'), view = root?.getAttribute('data-view');
  const icon = owner.querySelector('link[rel="icon"]')?.getAttribute('href') ?? '';
  const columns = textOf('column-config'), vex = textOf('vex-statements'), licenseTexts = textOf('license-texts');
  return {
    title: owner.title,
    css: owner.querySelector('style')?.textContent ?? '',
    js: textOf('app-script'),
    graph: textOf(GRAPH_SCRIPT.id),
    validator: textOf(VALIDATOR_SCRIPT.id),
    notices: textOf('license-notices'),
    ...(icon ? { icon } : {}),
    ...(root?.getAttribute('data-edit') === 'off' ? { edit: false } : {}),
    ...(view === 'table' || view === 'graph' ? { view } : {}),
    ...(columns ? { columns } : {}),
    ...(vex ? { vex } : {}),
    ...(licenseTexts ? { licenseTexts } : {}),
  };
}
