<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { PALETTE_CLASSES, PALETTE_GROUPS } from '../model/catalog.ts';
import { FAMILY_COLOR, nodeShape, typeFamily } from '../model/presentation.ts';
import { text, type CopyKey } from './i18n.ts';
import Island from './Island.vue';
import { SHAPE_OUTLINE } from './shapes.ts';
import type { InteractionMode, PageName, ShellBus, ShellHandle, ShellPatch } from './shell.ts';

const props = defineProps<{
  initialLang: 'en' | 'ja';
  initialMode: InteractionMode;
  initialPage: PageName;
  bus: ShellBus;
  onReady: (handle: ShellHandle) => void;
}>();

const lang = ref<'en' | 'ja'>(props.initialLang);
const mode = ref<InteractionMode>(props.initialMode);
const page = ref<PageName>(props.initialPage);
const notice = ref(false);
const menuOpen = ref(false);
const counts = ref('');
const backHidden = ref(true);
const side = ref(false);
const sideOn = ref(false);
const undoDisabled = ref(true);
const redoDisabled = ref(true);
const bulkStatus = ref('');
const boxSelect = ref(false);
const bulkDisabled = ref(true);
const canvas = ref<'human' | 'graph'>('human');
const unsaved = ref(false);
const layout = ref<'dagre' | 'concentric'>('dagre');

const typeIsland = ref<{ $el: HTMLElement } | null>(null);
const popupIsland = ref<{ $el: HTMLElement } | null>(null);
const legendIsland = ref<{ $el: HTMLElement } | null>(null);
const trailIsland = ref<{ $el: HTMLElement } | null>(null);
const scopeIsland = ref<{ $el: HTMLElement } | null>(null);
const emptyIsland = ref<{ $el: HTMLElement } | null>(null);
const depthIsland = ref<{ $el: HTMLElement } | null>(null);
const chooserIsland = ref<{ $el: HTMLElement } | null>(null);
const graphIsland = ref<{ $el: HTMLElement } | null>(null);
const tableIsland = ref<{ $el: HTMLElement } | null>(null);
const inspectorIsland = ref<{ $el: HTMLElement } | null>(null);
const validationIsland = ref<{ $el: HTMLElement } | null>(null);
const dialogIsland = ref<{ $el: HTMLElement } | null>(null);

const paletteFilter = ref('');
const paletteGroups = computed(() => {
  const needle = paletteFilter.value.trim().toLowerCase();
  return PALETTE_GROUPS.map((group) => ({
    ...group,
    classes: group.classes.filter((name) => needle === '' || name.toLowerCase().includes(needle) || group.title.toLowerCase().includes(needle)),
  })).filter((group) => group.classes.length > 0);
});

function t(key: CopyKey): string {
  return text(lang.value, key);
}

function colorFor(type: string): string {
  return FAMILY_COLOR[typeFamily(type)];
}

function outlineFor(type: string): string {
  return SHAPE_OUTLINE[nodeShape(type)];
}

function onPaletteDrag(event: DragEvent, type: string): void {
  event.dataTransfer?.setData('text/plain', type);
}

function onStageDrop(event: DragEvent): void {
  const type = event.dataTransfer?.getData('text/plain') ?? '';
  if (!PALETTE_CLASSES.includes(type)) return;
  event.preventDefault();
  props.bus.palette(type);
}

function onSearch(event: Event): void {
  const target = event.target;
  if (!target || !('value' in target) || typeof target.value !== 'string') return;
  if ('isComposing' in event && event.isComposing === true) return;
  props.bus.search(target.value);
}

function onLayout(event: Event): void {
  const target = event.target;
  if (!target || !('value' in target) || typeof target.value !== 'string') return;
  const value = target.value === 'concentric' ? 'concentric' : 'dagre';
  layout.value = value;
  props.bus.layout(value);
}

function onSide(event: Event): void {
  const target = event.target;
  if (!target || !('checked' in target) || typeof target.checked !== 'boolean') return;
  sideOn.value = target.checked;
  props.bus.side(target.checked);
}

function onBoxSelect(event: Event): void {
  const target = event.target;
  if (!target || !('checked' in target) || typeof target.checked !== 'boolean') return;
  boxSelect.value = target.checked;
  props.bus.boxSelect(target.checked);
}

function chooseMode(next: InteractionMode): void {
  mode.value = next;
  if (next === 'edit') notice.value = false;
  props.bus.mode(next);
}

function choosePage(next: PageName): void {
  page.value = next;
  props.bus.page(next);
}

function patch(next: ShellPatch): void {
  counts.value = next.counts;
  backHidden.value = next.backHidden;
  side.value = next.side;
  sideOn.value = next.sideOn;
  undoDisabled.value = next.undoDisabled;
  redoDisabled.value = next.redoDisabled;
  bulkStatus.value = next.bulkStatus;
  boxSelect.value = next.boxSelect;
  bulkDisabled.value = next.bulkDisabled;
  canvas.value = next.canvas;
  unsaved.value = next.unsaved;
  notice.value = next.notice;
  mode.value = next.mode;
  page.value = next.page;
  layout.value = next.layout;
}

onMounted(() => {
  const typeHost = typeIsland.value?.$el;
  const popupHost = popupIsland.value?.$el;
  const legendHost = legendIsland.value?.$el;
  const trailHost = trailIsland.value?.$el;
  const scopeHost = scopeIsland.value?.$el;
  const emptyHost = emptyIsland.value?.$el;
  const depthHost = depthIsland.value?.$el;
  const chooserHost = chooserIsland.value?.$el;
  const graphHost = graphIsland.value?.$el;
  const tableHost = tableIsland.value?.$el;
  const inspector = inspectorIsland.value?.$el;
  const validation = validationIsland.value?.$el;
  const dialogHost = dialogIsland.value?.$el;
  if (!typeHost || !popupHost || !legendHost || !trailHost || !scopeHost || !emptyHost || !depthHost || !chooserHost || !graphHost || !tableHost || !inspector || !validation || !dialogHost) {
    throw new Error('The page shell did not mount');
  }
  props.onReady({
    typeHost,
    popupHost,
    legendHost,
    trailHost,
    scopeHost,
    emptyHost,
    depthHost,
    chooserHost,
    graphHost,
    tableHost,
    inspector,
    validation,
    dialogHost,
    setLang(next) { lang.value = next; },
    setMode(next) { mode.value = next; },
    setPage(next) { page.value = next; },
    setNotice(next) { notice.value = next; },
    patch,
  });
});
</script>
<template>
  <div class="shell" :data-mode="mode" :data-page="page" :data-side="side ? 'on' : 'off'">
    <header>
      <button type="button" data-role="menu" :aria-expanded="menuOpen ? 'true' : 'false'" @click="menuOpen = !menuOpen">{{ t('menu') }}</button>
      <h1>{{ t('product') }}</h1>
      <div class="view-switch" data-role="pages">
        <button type="button" data-role="page-table" :aria-pressed="page === 'table' ? 'true' : 'false'" @click="choosePage('table')">{{ t('pageTable') }}</button>
        <button type="button" data-role="page-graph" :aria-pressed="page === 'graph' ? 'true' : 'false'" @click="choosePage('graph')">{{ t('pageGraph') }}</button>
      </div>
      <input data-role="search" type="search" :placeholder="t('search')" :aria-label="t('search')" @input="onSearch" @compositionend="onSearch">
      <div class="view-switch" data-role="modes">
        <button type="button" data-role="mode-view" :aria-pressed="mode === 'view' ? 'true' : 'false'" @click="chooseMode('view')">{{ t('modeView') }}</button>
        <button type="button" data-role="mode-edit" :aria-pressed="mode === 'edit' ? 'true' : 'false'" @click="chooseMode('edit')">{{ t('modeEdit') }}</button>
      </div>
      <div class="view-switch" data-role="history">
        <button type="button" data-role="undo" :disabled="undoDisabled" @click="props.bus.undo()">{{ t('undo') }}</button>
        <button type="button" data-role="redo" :disabled="redoDisabled" @click="props.bus.redo()">{{ t('redo') }}</button>
      </div>
      <button type="button" class="primary" data-role="save-json" @click="props.bus.saveJson()">{{ t('saveJson') }}</button>
      <button type="button" class="action" data-role="save-html" @click="props.bus.saveHtml()">{{ t('saveHtml') }}</button>
      <span class="unsaved" data-role="unsaved" :hidden="!unsaved">{{ t('unsaved') }}</span>
      <button type="button" class="action edit-only" data-role="open-relationship" @click="props.bus.openRelationship()">{{ t('openRelationship') }}</button>
    </header>
    <div class="menu-panel" data-role="menu-panel" :hidden="!menuOpen">
      <Island ref="typeIsland" class="type-host" />
      <select data-role="layout" :aria-label="t('layout')" @change="onLayout">
        <option data-label="layoutHierarchy" value="dagre" :selected="layout === 'dagre'">{{ t('layoutHierarchy') }}</option>
        <option data-label="layoutRadial" value="concentric" :selected="layout === 'concentric'">{{ t('layoutRadial') }}</option>
      </select>
      <div class="lang" data-role="lang" role="group" :aria-label="t('language')">
        <button type="button" data-lang="en" :aria-pressed="lang === 'en' ? 'true' : 'false'" @click="props.bus.lang('en')">{{ t('english') }}</button>
        <button type="button" data-lang="ja" :aria-pressed="lang === 'ja' ? 'true' : 'false'" @click="props.bus.lang('ja')">{{ t('japanese') }}</button>
      </div>
      <label class="check">
        <input data-role="side-toggle" type="checkbox" :checked="sideOn" @change="onSide">
        <span data-role="side-toggle-label">{{ t('sidePanel') }}</span>
      </label>
      <p data-role="about"><strong>{{ t('about') }}</strong> {{ t('aboutBody') }}</p>
      <p data-role="shortcuts"><strong>{{ t('shortcuts') }}</strong> {{ t('shortcutsBody') }}</p>
    </div>
    <div id="workspace">
      <section v-show="page === 'graph'" id="graph-pane">
        <div class="graph-toolbar">
          <p data-role="counts">{{ counts }}</p>
          <button type="button" class="action" data-role="graph-back" :hidden="backHidden" @click="props.bus.back()">{{ t('back') }}</button>
          <Island ref="scopeIsland" class="scope-host" />
          <Island ref="trailIsland" class="trail-host" />
          <div class="view-switch">
            <button type="button" data-role="view-human" :aria-pressed="canvas === 'human' ? 'true' : 'false'" @click="props.bus.canvas('human')">{{ t('viewHuman') }}</button>
            <button type="button" data-role="view-graph" :aria-pressed="canvas === 'graph' ? 'true' : 'false'" @click="props.bus.canvas('graph')">{{ t('viewGraph') }}</button>
          </div>
          <div class="view-switch" data-role="zoom">
            <button type="button" data-role="zoom-in" @click="props.bus.zoom('in')">{{ t('zoomIn') }}</button>
            <button type="button" data-role="zoom-out" @click="props.bus.zoom('out')">{{ t('zoomOut') }}</button>
            <button type="button" data-role="zoom-fit" @click="props.bus.zoom('fit')">{{ t('zoomFit') }}</button>
          </div>
          <label class="check edit-only">
            <input data-role="box-select" type="checkbox" :checked="boxSelect" @change="onBoxSelect">
            <span data-role="box-select-label">{{ t('boxSelect') }}</span>
          </label>
          <button type="button" class="action edit-only" data-role="bulk" :disabled="bulkDisabled" @click="props.bus.bulk()">{{ t('bulkRelationship') }}</button>
          <p class="bulk-status" data-role="bulk-status">{{ bulkStatus }}</p>
        </div>
        <div class="graph-body">
          <div class="palette" data-role="palette">
            <span class="palette-label" data-role="palette-label">{{ t('palette') }}</span>
            <input v-model="paletteFilter" type="search" data-role="palette-filter" :placeholder="t('filterPalette')" :aria-label="t('filterPalette')">
            <div class="palette-list" data-role="palette-list">
              <section v-for="group in paletteGroups" :key="group.profile" class="palette-group" data-role="palette-group" :data-profile="group.profile">
                <h3>{{ group.title }}</h3>
                <button v-for="type in group.classes" :key="type" type="button" data-role="palette-type" :data-type="type" :title="type" draggable="true" @click="props.bus.palette(type)" @dragstart="onPaletteDrag($event, type)">
                  <svg class="shape-icon" viewBox="0 0 20 20" aria-hidden="true"><path :d="outlineFor(type)" :fill="colorFor(type)" /></svg>
                  <span>{{ type }}</span>
                </button>
              </section>
            </div>
            <button type="button" data-role="open-element" @click="props.bus.openElement()">{{ t('otherType') }}</button>
          </div>
          <div class="graph-stage" @dragover.prevent @drop="onStageDrop">
            <Island ref="popupIsland" class="popup-host" />
            <Island ref="legendIsland" class="legend-host" data-role="legend" />
            <Island ref="emptyIsland" class="empty-host" />
            <Island ref="depthIsland" class="depth-host" />
            <Island ref="chooserIsland" class="chooser-host" />
            <Island ref="graphIsland" id="graph" />
          </div>
        </div>
      </section>
      <div v-show="page === 'table'" id="table-wrap">
        <Island ref="tableIsland" class="table-host" />
      </div>
      <aside id="side">
        <div class="side-links">
          <button type="button" class="action" data-role="show-table" @click="props.bus.show('table')">{{ t('showInTable') }}</button>
          <button type="button" class="action" data-role="show-graph" @click="props.bus.show('graph')">{{ t('showInGraph') }}</button>
        </div>
        <Island ref="inspectorIsland" id="inspector" />
        <Island ref="validationIsland" id="validation" />
      </aside>
    </div>
    <div class="view-notice" data-role="view-notice" :hidden="!notice">
      <p data-role="view-notice-text">{{ t('viewNotice') }}</p>
      <button type="button" class="primary" data-role="notice-edit" @click="chooseMode('edit')">{{ t('switchToEdit') }}</button>
    </div>
    <Island ref="dialogIsland" class="dialog-host" />
  </div>
</template>
