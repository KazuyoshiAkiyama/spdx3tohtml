<script setup lang="ts">
import { computed, getCurrentInstance, onMounted, ref, shallowRef } from 'vue';
import { TAB_IDS, type TabId } from '../model/tabs.ts';
import { PALETTE_CLASSES, PALETTE_GROUPS } from '../model/catalog.ts';
import { typeFamily } from '../model/classify.ts';
import { nodeShape } from '../model/presentation.ts';
import { shortcutsText, text, type CopyKey } from './i18n.ts';
import { tabStopsOf } from './focus.ts';
import { ICON } from './icons.ts';
import HostElement from './HostElement.vue';
import { SHAPE_OUTLINE } from './shapes.ts';
import { editNoticeShown, panelShown, type Screen } from './screen.ts';
import type { Views } from '../html/page.ts';
import { familyColor } from './theme.ts';
import { TAB_LABEL } from './table-labels.ts';
import type { GraphHosts, ShellCommands, ShellHandle, ShellValues, TableHosts } from './shell.ts';

const props = defineProps<{
  initialLang: 'en' | 'ja';
  initialScreen: Screen;
  title: string;
  icon: string;
  exportable: boolean;
  adapter: string | null;
  saves: boolean;
  commands: ShellCommands;
  onReady: (handle: ShellHandle) => void;
}>();

const lang = ref<'en' | 'ja'>(props.initialLang);
const screen = shallowRef<Screen>(props.initialScreen);
const viewOnly = computed(() => screen.value.mode.kind === 'viewOnly');
const mode = computed(() => (screen.value.mode.kind === 'edit' ? 'edit' : 'view'));
const page = computed(() => screen.value.page.kind);
const searchLabel = computed<CopyKey>(() => (page.value === 'packages' ? 'searchPackages' : 'searchDocument'));
const views = computed(() => screen.value.views);
const showsGraph = computed(() => views.value !== 'table');
const showsTable = computed(() => views.value !== 'graph');
// The render of this component. Calling it draws a change at once, where
// the queue of Vue would draw it after the caller has measured the page.
const instance = getCurrentInstance();
const draw = (): void => instance?.update();
const exportNotice = ref<ShellValues['exportNotice']>({ text: '', unconfirmed: false });
const menuOpen = computed(() => screen.value.menu === 'open');
const counts = ref('');
const backHidden = ref(true);
const side = computed(() => panelShown(screen.value));
const collapsed = computed(() => screen.value.panel.collapsed);
const headerCollapsed = computed(() => screen.value.header === 'collapsed');
const detailsLabel = ref('');
const undoDisabled = ref(true);
const redoDisabled = ref(true);
const bulkStatus = ref('');
const boxSelect = ref(false);
const bulkDisabled = ref(true);
const graphStyle = ref<'simplified' | 'full'>('simplified');
const notExported = ref(false);
const saving = ref(false);
const isPackage = ref(false);
const isDrawing = ref(false);
const layout = ref<'dagre' | 'concentric'>('dagre');

const menuButton = shallowRef<HTMLButtonElement | null>(null);
const menuPanel = shallowRef<HTMLElement | null>(null);
const menuNav = shallowRef<HTMLElement | null>(null);
const searchInput = shallowRef<HTMLInputElement | null>(null);

interface MenuEntry {
  role: string;
  copy: CopyKey;
  tab?: TabId;
  edit?: boolean;
  onlyWithSave?: boolean;
  views?: readonly Views[];
  act(): void;
}

const menuGroups: readonly { id: string; copy: CopyKey; entries: readonly MenuEntry[] }[] = [
  {
    id: 'views',
    copy: 'menuViews',
    entries: [
      { role: 'menu-table-view', copy: 'tableView', views: ['both'], act: () => props.commands.page('table') },
      { role: 'menu-graph-view', copy: 'graphView', views: ['both'], act: () => props.commands.page('graph') },
      { role: 'menu-packages-view', copy: 'packagesView', views: ['both'], act: () => props.commands.page('packages') },
    ],
  },
  {
    id: 'tabs',
    copy: 'menuTabs',
    entries: TAB_IDS.map((tab) => ({ role: 'menu-tab', copy: TAB_LABEL[tab], tab, views: ['both', 'table'], act: () => props.commands.tab(tab) })),
  },
  {
    id: 'actions',
    copy: 'menuActions',
    entries: [
      { role: 'menu-search', copy: 'search', act: () => searchInput.value?.focus() },
      { role: 'menu-open-element', copy: 'openElement', edit: true, act: () => props.commands.openElement() },
      { role: 'menu-open-relationship', copy: 'openRelationship', edit: true, act: () => props.commands.openRelationship() },
      { role: 'menu-validation', copy: 'validation', act: () => props.commands.validation() },
    ],
  },
  {
    id: 'export',
    copy: 'menuExport',
    entries: [
      { role: 'menu-export-as', copy: 'exportAs', onlyWithSave: true, act: () => props.commands.exportAs() },
      { role: 'menu-export-json', copy: 'exportJson', act: () => props.commands.exportJson() },
      { role: 'menu-export-html', copy: 'exportHtml', act: () => props.commands.exportHtml() },
    ],
  },
  {
    id: 'about',
    copy: 'menuAbout',
    entries: [{ role: 'menu-licenses', copy: 'licenses', act: () => props.commands.licenses() }],
  },
];

const visibleGroups = computed(() => menuGroups
  .filter((group) => props.exportable || group.id !== 'export')
  .map((group) => ({ ...group, entries: group.entries.filter((entry) => !(entry.edit && viewOnly.value) && !(entry.onlyWithSave && !props.saves) && (entry.views?.includes(views.value) ?? true)) }))
  .filter((group) => group.entries.length > 0));
const exportAsHint = computed<CopyKey>(() => (viewOnly.value ? 'exportAsHintViewOnly' : 'exportAsHint'));
const shortcutsBody = computed(() => shortcutsText(lang.value, views.value, viewOnly.value));

function setMenu(open: boolean): void {
  props.commands.menu(open);
  if (open) menuNav.value?.querySelector('button')?.focus();
}

function runMenu(entry: MenuEntry): void {
  closeMenu();
  entry.act();
}

function closeMenu(): void {
  setMenu(false);
  menuButton.value?.focus();
}

// The open menu covers the page, so the Tab key stays in the menu and its button.
function onMenuTab(event: KeyboardEvent): void {
  if (!menuOpen.value || !menuPanel.value || !menuButton.value) return;
  const stops = [menuButton.value, ...tabStopsOf(menuPanel.value)];
  const at = stops.findIndex((stop) => stop === event.target);
  if (at < 0) return;
  event.preventDefault();
  stops[(at + (event.shiftKey ? -1 : 1) + stops.length) % stops.length]?.focus();
}

const typeHostRef = ref<{ $el: HTMLElement } | null>(null);
const popupHostRef = ref<{ $el: HTMLElement } | null>(null);
const legendHostRef = ref<{ $el: HTMLElement } | null>(null);
const breadcrumbHostRef = ref<{ $el: HTMLElement } | null>(null);
const scopeHostRef = ref<{ $el: HTMLElement } | null>(null);
const emptyHostRef = ref<{ $el: HTMLElement } | null>(null);
const depthHostRef = ref<{ $el: HTMLElement } | null>(null);
const chooserHostRef = ref<{ $el: HTMLElement } | null>(null);
const graphHostRef = ref<{ $el: HTMLElement } | null>(null);
const tableHostRef = ref<{ $el: HTMLElement } | null>(null);
const packagesHostRef = ref<{ $el: HTMLElement } | null>(null);
const detailsHostRef = ref<{ $el: HTMLElement } | null>(null);
const validationHostRef = ref<{ $el: HTMLElement } | null>(null);
const dialogHostRef = ref<{ $el: HTMLElement } | null>(null);

const paletteFilter = ref('');
const paletteGroups = computed(() => {
  const needle = paletteFilter.value.trim().toLowerCase();
  return PALETTE_GROUPS.map((group) => ({
    ...group,
    classes: group.classes.filter((name) => needle === '' || name.toLowerCase().includes(needle) || group.title.toLowerCase().includes(needle)),
  })).filter((group) => group.classes.length > 0);
});

function t(key: CopyKey, vars?: Readonly<Record<string, string>>): string {
  return text(lang.value, key, vars);
}

function colorFor(type: string): string {
  return familyColor(document, typeFamily(type));
}

function outlineFor(type: string): string {
  return SHAPE_OUTLINE[nodeShape(type)];
}

function onPaletteDrag(event: DragEvent, type: string): void {
  event.dataTransfer?.setData('text/plain', type);
}

function onGraphDrop(event: DragEvent): void {
  const type = event.dataTransfer?.getData('text/plain') ?? '';
  if (!PALETTE_CLASSES.includes(type)) return;
  event.preventDefault();
  props.commands.palette(type);
}

function onSearch(event: Event): void {
  const target = event.target;
  if (!target || !('value' in target) || typeof target.value !== 'string') return;
  if ('isComposing' in event && event.isComposing === true) return;
  props.commands.search(target.value);
}

function onSearchEnter(event: KeyboardEvent): void {
  if (event.isComposing || !(event.target instanceof HTMLInputElement)) return;
  props.commands.searchNext(event.target.value, event.shiftKey ? -1 : 1);
}

function onLayout(event: Event): void {
  const target = event.target;
  if (!target || !('value' in target) || typeof target.value !== 'string') return;
  const value = target.value === 'concentric' ? 'concentric' : 'dagre';
  layout.value = value;
  props.commands.layout(value);
}

function onDetailsPanel(event: Event): void {
  const target = event.target;
  if (!target || !('checked' in target) || typeof target.checked !== 'boolean') return;
  props.commands.detailsPanel(target.checked);
}

function onBoxSelect(event: Event): void {
  const target = event.target;
  if (!target || !('checked' in target) || typeof target.checked !== 'boolean') return;
  boxSelect.value = target.checked;
  props.commands.boxSelect(target.checked);
}

function update(next: ShellValues): void {
  counts.value = next.counts;
  backHidden.value = next.backHidden;
  detailsLabel.value = next.detailsLabel;
  undoDisabled.value = next.undoDisabled;
  redoDisabled.value = next.redoDisabled;
  bulkStatus.value = next.bulkStatus;
  boxSelect.value = next.boxSelect;
  bulkDisabled.value = next.bulkDisabled;
  graphStyle.value = next.graphStyle;
  notExported.value = next.notExported;
  saving.value = next.saving;
  exportNotice.value = next.exportNotice;
  layout.value = next.layout;
  isPackage.value = next.isPackage;
  isDrawing.value = next.isDrawing;
  draw();
}

function hostOf(ref: { $el: HTMLElement } | null): HTMLElement {
  const host = ref?.$el;
  if (!host) throw new Error('The page shell did not mount');
  return host;
}

function graphHosts(): GraphHosts | null {
  if (screen.value.views === 'table') return null;
  return {
    popupHost: hostOf(popupHostRef.value),
    legendHost: hostOf(legendHostRef.value),
    breadcrumbHost: hostOf(breadcrumbHostRef.value),
    scopeHost: hostOf(scopeHostRef.value),
    emptyHost: hostOf(emptyHostRef.value),
    depthHost: hostOf(depthHostRef.value),
    chooserHost: hostOf(chooserHostRef.value),
    graphHost: hostOf(graphHostRef.value),
  };
}

function tableHosts(): TableHosts | null {
  if (screen.value.views === 'graph') return null;
  return { tableHost: hostOf(tableHostRef.value) };
}

onMounted(() => {
  props.onReady({
    typeHost: hostOf(typeHostRef.value),
    graph: graphHosts(),
    table: tableHosts(),
    packagesHost: screen.value.views === 'both' ? hostOf(packagesHostRef.value) : null,
    detailsPanel: hostOf(detailsHostRef.value),
    validation: hostOf(validationHostRef.value),
    dialogHost: hostOf(dialogHostRef.value),
    setLang(next) {
      lang.value = next;
      draw();
    },
    show(next) {
      screen.value = next;
      draw();
    },
    update,
  });
});
</script>
<template>
  <div class="shell" :data-mode="mode" :data-shown-view="page" :data-side="side ? 'on' : 'off'" :data-collapsed="collapsed ? 'on' : 'off'" :data-header="headerCollapsed ? 'collapsed' : 'open'">
    <header id="toolbar">
      <button ref="menuButton" type="button" class="tool" data-role="menu" :aria-expanded="menuOpen ? 'true' : 'false'" aria-controls="menu-panel" @click="setMenu(!menuOpen)" @keydown.esc="menuOpen && closeMenu()" @keydown.tab="onMenuTab" :title="t('menu')" :aria-label="t('menu')"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path :d="ICON.menu" /></svg><span class="tool-label sr-only" data-label>{{ t('menu') }}</span></button>
      <h1><img v-if="props.icon" class="app-icon" data-role="app-icon" :src="props.icon" alt=""><span data-role="app-title">{{ props.title || t('product') }}</span></h1>
      <div v-if="views === 'both'" class="view-switch" data-role="views">
        <button type="button" class="tool" data-role="table-view" :aria-pressed="page === 'table' ? 'true' : 'false'" @click="props.commands.page('table')" :title="t('tableView')" :aria-label="t('tableView')"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path :d="ICON.table" /></svg><span class="tool-label sr-only" data-label>{{ t('tableView') }}</span></button>
        <button type="button" class="tool" data-role="graph-view" :aria-pressed="page === 'graph' ? 'true' : 'false'" @click="props.commands.page('graph')" :title="t('graphView')" :aria-label="t('graphView')"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path :d="ICON.graph" /></svg><span class="tool-label sr-only" data-label>{{ t('graphView') }}</span></button>
        <button type="button" class="tool" data-role="packages-view" :aria-pressed="page === 'packages' ? 'true' : 'false'" @click="props.commands.page('packages')" :title="t('packagesView')" :aria-label="t('packagesView')"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path :d="ICON.packages" /></svg><span class="tool-label sr-only" data-label>{{ t('packagesView') }}</span></button>
      </div>
      <input ref="searchInput" data-role="search" type="search" :placeholder="t(searchLabel)" :aria-label="t(searchLabel)" :title="t(searchLabel)" @input="onSearch" @compositionend="onSearch" @keydown.enter="onSearchEnter">
      <div v-if="!viewOnly" class="view-switch" data-role="modes">
        <button type="button" class="tool" data-role="mode-view" :aria-pressed="mode === 'view' ? 'true' : 'false'" @click="props.commands.mode('view')" :title="t('modeView')" :aria-label="t('modeView')"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path :d="ICON.view" /></svg><span class="tool-label sr-only" data-label>{{ t('modeView') }}</span></button>
        <button type="button" class="tool" data-role="mode-edit" :aria-pressed="mode === 'edit' ? 'true' : 'false'" @click="props.commands.mode('edit')" :title="t('modeEdit')" :aria-label="t('modeEdit')"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path :d="ICON.edit" /></svg><span class="tool-label sr-only" data-label>{{ t('modeEdit') }}</span></button>
      </div>
      <div v-if="!viewOnly" class="view-switch" data-role="history">
        <button type="button" class="tool" data-role="undo" :disabled="undoDisabled" @click="props.commands.undo()" :title="t('undo')" :aria-label="t('undo')"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path :d="ICON.undo" /></svg><span class="tool-label sr-only" data-label>{{ t('undo') }}</span></button>
        <button type="button" class="tool" data-role="redo" :disabled="redoDisabled" @click="props.commands.redo()" :title="t('redo')" :aria-label="t('redo')"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path :d="ICON.redo" /></svg><span class="tool-label sr-only" data-label>{{ t('redo') }}</span></button>
      </div>
      <button v-if="props.saves" type="button" class="primary tool" data-role="save" :aria-disabled="saving" @click="props.commands.save()" :title="t('saveHint', { name: props.adapter ?? '' })" :aria-label="t('saveHint', { name: props.adapter ?? '' })"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path :d="ICON.export" /></svg><span class="tool-label" data-label>{{ t('save') }}</span></button>
      <template v-else-if="exportable">
      <button type="button" class="action tool" data-role="export-as" @click="props.commands.exportAs()" :title="t(exportAsHint)" :aria-label="t(exportAsHint)"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path :d="ICON.exportAs" /></svg><span class="tool-label sr-only" data-label>{{ t('exportAs') }}</span></button>
      <button type="button" class="primary tool" data-role="export-json" @click="props.commands.exportJson()" :title="t('exportJson')" :aria-label="t('exportJson')"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path :d="ICON.export" /></svg><span class="tool-label" data-label>{{ t('exportJsonShort') }}</span></button>
      <button type="button" class="action tool" data-role="export-html" @click="props.commands.exportHtml()" :title="t('exportHtml')" :aria-label="t('exportHtml')"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path :d="ICON.export" /></svg><span class="tool-label" data-label>{{ t('exportHtmlShort') }}</span></button>
      </template>
      <span v-if="!viewOnly" class="not-exported" data-role="not-exported" :hidden="!notExported">{{ t(props.saves ? 'notSaved' : 'notExported') }}</span>
      <span v-if="props.adapter !== null" class="adapter-name" data-role="adapter-name">{{ t('adapterName', { name: props.adapter }) }}</span>
      <button v-if="!viewOnly" type="button" class="action edit-only" data-role="open-relationship" @click="props.commands.openRelationship()">{{ t('openRelationship') }}</button>
      <button type="button" class="tool" data-role="header-collapse" aria-controls="toolbar" :aria-expanded="headerCollapsed ? 'false' : 'true'" @click="props.commands.collapseHeader(!headerCollapsed)" :title="t(headerCollapsed ? 'expandHeader' : 'collapseHeader')" :aria-label="t(headerCollapsed ? 'expandHeader' : 'collapseHeader')"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path :d="ICON.collapse" /></svg><span class="tool-label sr-only" data-label>{{ t(headerCollapsed ? 'expandHeader' : 'collapseHeader') }}</span></button>
    </header>
    <div class="menu-anchor">
    <div ref="menuPanel" id="menu-panel" class="menu-panel" data-role="menu-panel" :hidden="!menuOpen" @keydown.esc.stop="closeMenu" @keydown.tab="onMenuTab">
      <nav ref="menuNav" class="menu-nav" data-role="menu-nav" :aria-label="t('menu')">
        <section v-for="group in visibleGroups" :key="group.id" class="menu-group" :data-group="group.id">
          <h2 :data-copy="group.copy">{{ t(group.copy) }}</h2>
          <button v-for="entry in group.entries" :key="entry.tab ?? entry.role" type="button" :class="{ 'edit-only': entry.edit }" :data-role="entry.role" :data-menu-tab="entry.tab" :data-copy="entry.copy" @click="runMenu(entry)">{{ t(entry.copy) }}</button>
        </section>
      </nav>
      <section class="menu-settings" data-role="menu-settings">
        <h2 data-copy="menuSettings">{{ t('menuSettings') }}</h2>
        <HostElement ref="typeHostRef" class="type-host" />
        <select v-if="showsGraph" data-role="layout" :aria-label="t('layout')" @change="onLayout">
          <option data-label="layoutHierarchy" value="dagre" :selected="layout === 'dagre'">{{ t('layoutHierarchy') }}</option>
          <option data-label="layoutRadial" value="concentric" :selected="layout === 'concentric'">{{ t('layoutRadial') }}</option>
        </select>
        <div class="lang" data-role="lang" role="group" :aria-label="t('language')">
          <button type="button" data-lang="en" :aria-pressed="lang === 'en' ? 'true' : 'false'" @click="props.commands.lang('en')">{{ t('english') }}</button>
          <button type="button" data-lang="ja" :aria-pressed="lang === 'ja' ? 'true' : 'false'" @click="props.commands.lang('ja')">{{ t('japanese') }}</button>
        </div>
        <label v-if="showsGraph" class="check">
          <input data-role="details-panel-toggle" type="checkbox" :checked.prop="screen.panel.pinned" @change="onDetailsPanel">
          <span data-role="details-panel-toggle-label">{{ t('detailsPanel') }}</span>
        </label>
        <p data-role="about"><strong>{{ t('about') }}</strong> {{ t('aboutBody') }}</p>
        <p data-role="shortcuts"><strong>{{ t('shortcuts') }}</strong> {{ shortcutsBody }}</p>
      </section>
    </div>
    </div>
    <main id="workspace">
      <section v-if="showsGraph" id="graph-view" :hidden="page !== 'graph'">
        <div class="graph-toolbar">
          <p data-role="counts">{{ counts }}</p>
          <button type="button" class="action" data-role="graph-back" :hidden="backHidden" @click="props.commands.back()">{{ t('back') }}</button>
          <HostElement ref="scopeHostRef" class="scope-host" />
          <HostElement ref="breadcrumbHostRef" class="breadcrumb-host" />
          <div class="view-switch">
            <button type="button" class="tool" data-role="graph-simplified" :aria-pressed="graphStyle === 'simplified' ? 'true' : 'false'" @click="props.commands.graphStyle('simplified')" :title="t('graphSimplified')" :aria-label="t('graphSimplified')"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path :d="ICON.graphSimplified" /></svg><span class="tool-label" data-label>{{ t('graphSimplified') }}</span></button>
            <button type="button" class="tool" data-role="graph-full" :aria-pressed="graphStyle === 'full' ? 'true' : 'false'" @click="props.commands.graphStyle('full')" :title="t('graphFull')" :aria-label="t('graphFull')"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path :d="ICON.graphFull" /></svg><span class="tool-label" data-label>{{ t('graphFull') }}</span></button>
          </div>
          <div class="view-switch" data-role="zoom">
            <button type="button" class="tool" data-role="zoom-in" @click="props.commands.zoom('in')" :title="t('zoomIn')" :aria-label="t('zoomIn')"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path :d="ICON.zoomIn" /></svg><span class="tool-label sr-only" data-label>{{ t('zoomIn') }}</span></button>
            <button type="button" class="tool" data-role="zoom-out" @click="props.commands.zoom('out')" :title="t('zoomOut')" :aria-label="t('zoomOut')"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path :d="ICON.zoomOut" /></svg><span class="tool-label sr-only" data-label>{{ t('zoomOut') }}</span></button>
            <button type="button" class="tool" data-role="zoom-fit" @click="props.commands.zoom('fit')" :title="t('zoomFit')" :aria-label="t('zoomFit')"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path :d="ICON.fit" /></svg><span class="tool-label sr-only" data-label>{{ t('zoomFit') }}</span></button>
          </div>
          <label v-if="!viewOnly" class="check edit-only">
            <input data-role="box-select" type="checkbox" :checked="boxSelect" @change="onBoxSelect">
            <span data-role="box-select-label">{{ t('boxSelect') }}</span>
          </label>
          <button type="button" class="action tool" data-role="graph-copy" :title="t('graphCopyHint')" :aria-label="t('graphCopy')" @click="props.commands.copy()"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path :d="ICON.copy" /></svg><span class="tool-label sr-only" data-label>{{ t('graphCopy') }}</span></button>
          <button v-if="!viewOnly" type="button" class="action tool edit-only" data-role="graph-paste" :title="t('graphPasteHint')" :aria-label="t('graphPaste')" @click="props.commands.paste()"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path :d="ICON.paste" /></svg><span class="tool-label sr-only" data-label>{{ t('graphPaste') }}</span></button>
          <button v-if="!viewOnly" type="button" class="action edit-only" data-role="bulk" :disabled="bulkDisabled" @click="props.commands.bulk()">{{ t('bulkRelationship') }}</button>
          <p class="bulk-status" data-role="bulk-status" role="status">{{ bulkStatus }}</p>
        </div>
        <div class="graph-body">
          <div v-if="!viewOnly" class="palette" data-role="palette">
            <span class="palette-label" data-role="palette-label">{{ t('palette') }}</span>
            <input v-model="paletteFilter" type="search" data-role="palette-filter" :placeholder="t('filterPalette')" :aria-label="t('filterPalette')">
            <div class="palette-list" data-role="palette-list">
              <section v-for="group in paletteGroups" :key="group.profile" class="palette-group" data-role="palette-group" :data-profile="group.profile">
                <h3>{{ group.title }}</h3>
                <button v-for="type in group.classes" :key="type" type="button" data-role="palette-type" :data-type="type" :title="type" draggable="true" @click="props.commands.palette(type)" @dragstart="onPaletteDrag($event, type)">
                  <svg class="shape-icon" viewBox="0 0 20 20" aria-hidden="true"><path :d="outlineFor(type)" :fill="colorFor(type)" /></svg>
                  <span>{{ type }}</span>
                </button>
              </section>
            </div>
            <button type="button" data-role="open-element" @click="props.commands.openElement()">{{ t('otherType') }}</button>
          </div>
          <div class="graph-area" @dragover.prevent @drop="onGraphDrop">
            <HostElement ref="popupHostRef" class="popup-host" />
            <HostElement ref="legendHostRef" class="legend-host" data-role="legend" />
            <HostElement ref="emptyHostRef" class="empty-host" />
            <span class="sr-only" role="status" data-role="graph-status">{{ isDrawing ? t('graphDrawing') : '' }}</span>
            <div class="drawing-bar" data-role="graph-drawing" :hidden="!isDrawing">
              <span aria-hidden="true">{{ t('graphDrawing') }}</span>
              <button type="button" class="action" data-role="graph-cancel" @click="props.commands.cancelGraph()">{{ t('cancel') }}</button>
            </div>
            <HostElement ref="depthHostRef" class="depth-host" />
            <HostElement ref="chooserHostRef" class="chooser-host" />
            <HostElement ref="graphHostRef" id="graph" role="group" tabindex="-1" :aria-label="t('graphLabel')" />
          </div>
        </div>
      </section>
      <div v-if="showsTable" id="table-view" :hidden="page !== 'table'">
        <HostElement ref="tableHostRef" class="table-host" />
      </div>
      <HostElement v-if="views === 'both'" ref="packagesHostRef" id="packages-view" :hidden="page !== 'packages'" />
      <aside id="side">
        <div class="details-panel-bar" data-role="details-panel-bar">
          <button type="button" class="tool" data-role="details-panel-collapse" aria-controls="side" :aria-expanded="collapsed ? 'false' : 'true'" @click="props.commands.collapse(!collapsed)" :title="t(collapsed ? 'expandPanel' : 'collapsePanel')" :aria-label="t(collapsed ? 'expandPanel' : 'collapsePanel')"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path :d="ICON.collapse" /></svg><span class="tool-label sr-only" data-label>{{ t(collapsed ? 'expandPanel' : 'collapsePanel') }}</span></button>
          <span class="details-panel-label" data-role="details-panel-label">{{ detailsLabel }}</span>
        </div>
        <div v-if="views === 'both'" class="details-panel-links">
          <button type="button" class="action" data-role="show-table" @click="props.commands.show('table')">{{ t('showInTable') }}</button>
          <button type="button" class="action" data-role="show-graph" @click="props.commands.show('graph')">{{ t('showInGraph') }}</button>
          <button type="button" class="action" data-role="show-packages" :hidden="!isPackage" @click="props.commands.show('packages')">{{ t('showInPackages') }}</button>
        </div>
        <HostElement ref="detailsHostRef" id="details-panel" />
        <HostElement ref="validationHostRef" id="validation" />
      </aside>
    </main>
    <div v-if="!viewOnly" class="view-notice" data-role="view-notice" :hidden="!editNoticeShown(screen)">
      <p data-role="view-notice-text">{{ t('viewNotice') }}</p>
      <span class="notice-actions">
        <button type="button" class="primary" data-role="notice-edit" @click="props.commands.mode('edit')">{{ t('switchToEdit') }}</button>
        <button type="button" class="action" data-role="notice-close" @click="props.commands.closeEditNotice()">{{ t('close') }}</button>
      </span>
    </div>
    <div class="view-notice export-notice" data-role="export-notice" role="status" :hidden="exportNotice.text === ''">
      <p data-role="export-notice-text">{{ exportNotice.text }}</p>
      <span class="notice-actions">
        <button type="button" class="primary" data-role="export-notice-received" :hidden="!exportNotice.unconfirmed" @click="props.commands.exportReceived()">{{ t('exportReceived') }}</button>
        <button type="button" class="action" data-role="export-notice-close" @click="props.commands.dismissExportNotice()">{{ t('close') }}</button>
      </span>
    </div>
    <HostElement ref="dialogHostRef" class="dialog-host" />
  </div>
</template>
