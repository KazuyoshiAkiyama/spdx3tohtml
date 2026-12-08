import type { Lang } from '../html/page.ts';

const en = {
  product: 'spdx3tohtml',
  search: 'Search',
  typeFilter: 'Type',
  layout: 'Layout',
  layoutHierarchy: 'Hierarchy',
  layoutOrganic: 'Organic',
  layoutRadial: 'Radial',
  boxed: 'Containment boxes',
  drillDown: 'Drill down',
  backToGraph: '← Graph / {name}',
  saveJson: 'Save JSON-LD',
  saveHtml: 'Save HTML',
  openElement: 'Create Element',
  openRelationship: 'Create Relationship',
  columnId: 'ID',
  counts: 'Nodes {nodes} / edges {edges}',
  details: 'Details',
  noneSelected: 'No object is selected',
  removeProperty: 'Delete',
  removeObject: 'Delete object',
  jsonNotUpdated: 'This property was not updated because the text is not JSON',
  propertyName: 'Property name',
  propertyValue: 'Property value',
  saveAsJson: 'Save as JSON',
  addProperty: 'Add property',
  jsonNotAdded: 'This property was not added because the text is not JSON',
  validation: 'Validation',
  schemaOk: 'The document matches the JSON Schema',
  allTypes: 'All types',
  elementDialog: 'Create Element',
  close: 'Close',
  create: 'Create',
  cannotCreate: 'Cannot create the element',
  relationshipDialog: 'Create Relationship',
  add: 'Add',
  cannotAdd: 'Cannot add the relationship',
  'empty-type': 'type is empty',
  'empty-from': 'from is empty',
  'empty-to': 'to is empty',
  'empty-relationship-type': 'relationshipType is empty',
  deleteConfirm: 'Delete this object.',
  deleteRemain: 'Delete this object. {count} referring Relationship objects will remain.',
  language: 'Language',
  english: 'English',
  japanese: 'Japanese',
  unreadable: 'Cannot read the input',
} as const;

type Catalog = { [K in keyof typeof en]: string };

const ja: Catalog = {
  product: 'spdx3tohtml',
  search: '検索',
  typeFilter: '型',
  layout: 'レイアウト',
  layoutHierarchy: '階層',
  layoutOrganic: '有機的',
  layoutRadial: '放射',
  boxed: '包含ボックス',
  drillDown: '詳細グラフ',
  backToGraph: '← グラフ / {name}',
  saveJson: 'JSON-LD を保存',
  saveHtml: 'HTML を保存',
  openElement: 'Element を作成',
  openRelationship: 'Relationship を作成',
  columnId: '識別子',
  counts: 'ノード {nodes} / 辺 {edges}',
  details: '詳細',
  noneSelected: 'オブジェクトが選択されていません',
  removeProperty: '削除',
  removeObject: 'オブジェクトを削除',
  jsonNotUpdated: 'JSON として読めないため、この Property は更新していません',
  propertyName: 'Property 名',
  propertyValue: 'Property 値',
  saveAsJson: 'JSON として保存する',
  addProperty: 'Property を追加',
  jsonNotAdded: 'JSON として読めないため、この Property は追加していません',
  validation: '検証',
  schemaOk: 'JSON Schema に適合しています',
  allTypes: 'すべての型',
  elementDialog: 'Element を作成',
  close: '閉じる',
  create: '作成',
  cannotCreate: '作成できません',
  relationshipDialog: 'Relationship を作成',
  add: '追加',
  cannotAdd: '追加できません',
  'empty-type': 'type が空です',
  'empty-from': 'from が空です',
  'empty-to': 'to が空です',
  'empty-relationship-type': 'relationshipType が空です',
  deleteConfirm: 'このオブジェクトを削除します。',
  deleteRemain: 'このオブジェクトを削除します。参照している Relationship が {count} 件残ります。',
  language: '言語',
  english: 'English',
  japanese: '日本語',
  unreadable: '入力を読めません',
};

export type CopyKey = keyof typeof en;

export function text(lang: Lang, key: CopyKey, vars?: Readonly<Record<string, string | number>>): string {
  const table: Catalog = lang === 'ja' ? ja : en;
  let value = table[key];
  if (!vars) return value;
  for (const name of Object.keys(vars)) {
    const replacement = vars[name];
    if (replacement === undefined) continue;
    value = value.replaceAll(`{${name}}`, String(replacement));
  }
  return value;
}

export function initialLang(doc: Document): Lang {
  const value = doc.documentElement.lang;
  if (value === 'ja' || value === 'en') return value;
  return 'en';
}
