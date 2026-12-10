// The themes that --theme takes. A theme is a set of values for the CSS
// variables of the page, written into the generated file once. The page
// holds one theme and does not switch.

// The colors that a theme chooses. Every value is #rrggbb.
interface Palette {
  scheme: 'light' | 'dark';
  bg: string;
  panel: string;
  ink: string;
  muted: string;
  line: string;
  accent: string;
  accentInk: string;
  red: string;
  orange: string;
  yellow: string;
  green: string;
  cyan: string;
  blue: string;
  purple: string;
  pink: string;
  // The backdrop of the selected node, where it is not a tint of yellow.
  highlight?: string;
  // Rules of this theme alone, after its variables.
  extra?: string;
  // One line that says what the theme is, for a list of the themes.
  summary: string;
}

// The look of the materia-ui theme: a window of dark blue that runs from
// a lighter corner to a darker one, inside a bevelled pale frame, with white
// text over a shadow. Colors and CSS only: no font, image or sound.
const MATERIA_EXTRA = `
body { background: #00000c; text-shadow: 1px 1px 0 #000010; }
header, #side, .side-bar, .menu-panel, .graph-popup, .legend-host details, .depth-control, .palette, .connect-chooser, dialog, .combobox-list, .row-menu, .cell-popup, .filter-popup, .empty-state {
  background: linear-gradient(135deg, #0a34b4 0%, #06197a 45%, #020a3c 100%);
  border: 2px solid;
  border-color: #f2f2fa #6c6c8c #54547a #d4d4e6;
  border-radius: 6px;
  box-shadow: inset 0 0 0 1px #20204a, 0 2px 6px rgb(0 0 0 / 0.6);
}
#graph-pane, #table-wrap { background: linear-gradient(135deg, #082a9a 0%, #051466 50%, #020a3c 100%); }
.tabulator, .tabulator .tabulator-tableholder .tabulator-table, .tabulator-row, .tabulator-row.tabulator-row-even { background-color: transparent; }
.tabulator-row.tabulator-selectable:hover { background: rgb(255 255 255 / 0.1); }
.tabulator-row.tabulator-selected, .tabulator-row.tabulator-selected:hover { background: rgb(64 224 128 / 0.22); }
input, select, textarea { text-shadow: none; }
`;

const PALETTES = {
  'solarized-light': {
    summary: 'Solarized by Ethan Schoonover, on its light cream ground.',
    scheme: 'light', bg: '#eee8d5', panel: '#fdf6e3', ink: '#073642', muted: '#586e75', line: '#d3cbb7', accent: '#1b6ea8', accentInk: '#fdf6e3',
    red: '#dc322f', orange: '#cb4b16', yellow: '#b58900', green: '#859900', cyan: '#2aa198', blue: '#268bd2', purple: '#6c71c4', pink: '#d33682',
  },
  'solarized-dark': {
    summary: 'Solarized by Ethan Schoonover, on its dark teal ground.',
    scheme: 'dark', bg: '#002b36', panel: '#073642', ink: '#eee8d5', muted: '#93a1a1', line: '#1f5663', accent: '#3a9be0', accentInk: '#002b36',
    red: '#dc322f', orange: '#cb4b16', yellow: '#b58900', green: '#859900', cyan: '#2aa198', blue: '#268bd2', purple: '#6c71c4', pink: '#d33682',
  },
  monokai: {
    summary: 'Monokai by Wimer Hazenberg: vivid pink, green and cyan on a warm dark ground.',
    scheme: 'dark', bg: '#1e1f1c', panel: '#272822', ink: '#f8f8f2', muted: '#a59f85', line: '#49483e', accent: '#66d9ef', accentInk: '#272822',
    red: '#f92672', orange: '#fd971f', yellow: '#e6db74', green: '#a6e22e', cyan: '#66d9ef', blue: '#819aff', purple: '#ae81ff', pink: '#fc9ac3',
  },
  'gruvbox-dark': {
    summary: 'Gruvbox by Pavel Pertsev: retro warm colors on a dark ground.',
    scheme: 'dark', bg: '#1d2021', panel: '#282828', ink: '#ebdbb2', muted: '#a89984', line: '#504945', accent: '#fe8019', accentInk: '#282828',
    red: '#fb4934', orange: '#fe8019', yellow: '#fabd2f', green: '#b8bb26', cyan: '#8ec07c', blue: '#83a598', purple: '#d3869b', pink: '#f2b5c4',
  },
  'gruvbox-light': {
    summary: 'Gruvbox by Pavel Pertsev: retro warm colors on a light ground.',
    scheme: 'light', bg: '#f2e5bc', panel: '#fbf1c7', ink: '#3c3836', muted: '#7c6f64', line: '#d5c4a1', accent: '#af3a03', accentInk: '#fbf1c7',
    red: '#9d0006', orange: '#af3a03', yellow: '#b57614', green: '#79740e', cyan: '#427b58', blue: '#076678', purple: '#8f3f71', pink: '#b16286',
  },
  dracula: {
    summary: 'Dracula: purple, pink and green on a dark blue-gray ground.',
    scheme: 'dark', bg: '#21222c', panel: '#282a36', ink: '#f8f8f2', muted: '#a3acc8', line: '#44475a', accent: '#bd93f9', accentInk: '#282a36',
    red: '#ff5555', orange: '#ffb86c', yellow: '#f1fa8c', green: '#50fa7b', cyan: '#8be9fd', blue: '#6e9bf5', purple: '#bd93f9', pink: '#ff79c6',
  },
  nord: {
    summary: 'Nord by Sven Greb: cool, muted arctic blues.',
    scheme: 'dark', bg: '#2e3440', panel: '#3b4252', ink: '#eceff4', muted: '#aeb7c7', line: '#4c566a', accent: '#88c0d0', accentInk: '#2e3440',
    red: '#bf616a', orange: '#d08770', yellow: '#ebcb8b', green: '#a3be8c', cyan: '#8fbcbb', blue: '#81a1c1', purple: '#b48ead', pink: '#d2a6c8',
  },
  'one-dark': {
    summary: 'One Dark, the dark theme of the Atom editor.',
    scheme: 'dark', bg: '#21252b', panel: '#282c34', ink: '#d7dae0', muted: '#9da5b4', line: '#3e4451', accent: '#61afef', accentInk: '#21252b',
    red: '#e06c75', orange: '#d19a66', yellow: '#e5c07b', green: '#98c379', cyan: '#56b6c2', blue: '#61afef', purple: '#c678dd', pink: '#e48ac0',
  },
  'catppuccin-mocha': {
    summary: 'Catppuccin Mocha: soft pastel colors on a dark ground.',
    scheme: 'dark', bg: '#181825', panel: '#1e1e2e', ink: '#cdd6f4', muted: '#a6adc8', line: '#45475a', accent: '#cba6f7', accentInk: '#1e1e2e',
    red: '#f38ba8', orange: '#fab387', yellow: '#f9e2af', green: '#a6e3a1', cyan: '#94e2d5', blue: '#89b4fa', purple: '#cba6f7', pink: '#f5c2e7',
  },
  'tokyo-night': {
    summary: 'Tokyo Night by Enkia: blues and purples of a city at night.',
    scheme: 'dark', bg: '#16161e', panel: '#1a1b26', ink: '#c0caf5', muted: '#9aa5ce', line: '#3b4261', accent: '#7aa2f7', accentInk: '#1a1b26',
    red: '#f7768e', orange: '#ff9e64', yellow: '#e0af68', green: '#9ece6a', cyan: '#7dcfff', blue: '#7aa2f7', purple: '#bb9af7', pink: '#e88fc4',
  },
  'github-light': {
    summary: 'The light theme of GitHub: white surfaces and blue accents.',
    scheme: 'light', bg: '#f6f8fa', panel: '#ffffff', ink: '#1f2328', muted: '#59636e', line: '#d1d9e0', accent: '#0969da', accentInk: '#ffffff',
    red: '#cf222e', orange: '#bc4c00', yellow: '#9a6700', green: '#1a7f37', cyan: '#1b7c83', blue: '#0969da', purple: '#8250df', pink: '#bf3989',
  },
  // The joke of the list: the window of a 1997 role-playing game, after the
  // materia-ui library. The five orb colors of materia are the accents:
  // green for magic, red for summon, yellow for command, purple for
  // independent, and blue for support.
  'materia-ui': {
    summary: 'An unofficial homage to materia-ui: the blue menu window of a 1997 role-playing game.',
    scheme: 'dark', bg: '#020a3c', panel: '#06197a', ink: '#f4f4fa', muted: '#b4bce4', line: '#5a66b0', accent: '#40e080', accentInk: '#00102c',
    red: '#f0484c', orange: '#f09438', yellow: '#f4dc48', green: '#40e080', cyan: '#58d8e8', blue: '#48a8f8', purple: '#c070f0', pink: '#f090c8',
    highlight: '#8a7a18',
    extra: MATERIA_EXTRA,
  },
} as const satisfies Record<string, Palette>;

export type ThemeName = 'default' | keyof typeof PALETTES;

// The names in the order that the help and an error list them.
export const THEME_NAMES: readonly ThemeName[] = ['default', ...Object.keys(PALETTES).filter((name): name is keyof typeof PALETTES => Object.hasOwn(PALETTES, name))];

// One line that says what a theme is.
export function themeSummary(name: ThemeName): string {
  if (name === 'default') return 'The colors of spdx3tohtml, light or dark by the setting of the browser.';
  const palette: Palette = PALETTES[name];
  return palette.summary;
}

export function isThemeName(name: string): name is ThemeName {
  return THEME_NAMES.some((known) => known === name);
}

function channels(color: string): number[] {
  return [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16));
}

// `share` of `color` over `base`, as #rrggbb.
export function mix(color: string, base: string, share: number): string {
  const over = channels(color);
  const under = channels(base);
  return `#${over.map((value, at) => Math.round(value * share + (under[at] ?? 0) * (1 - share)).toString(16).padStart(2, '0')).join('')}`;
}

// The variables of a theme, by name. The default theme has none: it is the
// stylesheet of the page as it is, with its light and its dark scheme.
//
// A theme chooses a few colors, and the rest follow from them in one way,
// so that a meaning keeps its hue in every theme. Required, recommended and
// optional are a tint of red, of yellow and of the neutral text color. A
// problem is red and a legal target is green.
export function themeVariables(name: ThemeName): Record<string, string> {
  if (name === 'default') return {};
  const p: Palette = PALETTES[name];
  // A tint over a dark panel is kept darker, so that the pale text stays
  // readable on it.
  const dark = p.scheme === 'dark';
  return {
    '--bg': p.bg,
    '--panel': p.panel,
    '--ink': p.ink,
    '--muted': p.muted,
    '--line': p.line,
    '--accent': p.accent,
    '--accent-ink': p.accentInk,
    '--selected': mix(p.accent, p.panel, 0.22),
    '--warn': dark ? mix(p.red, p.ink, 0.45) : mix(p.red, p.ink, 0.85),
    '--warn-bg': mix(p.red, p.panel, 0.16),
    '--ok': p.green,
    '--danger': p.red,
    '--band': mix(p.accent, p.panel, 0.16),
    '--level-required': mix(p.red, p.panel, dark ? 0.4 : 0.36),
    '--level-recommended': mix(p.yellow, p.panel, dark ? 0.26 : 0.38),
    '--level-optional': mix(p.muted, p.panel, dark ? 0.14 : 0.2),
    '--node-software': p.green,
    '--node-security': p.red,
    '--node-license': p.yellow,
    '--node-agent': p.blue,
    '--node-document': p.purple,
    '--node-ai': p.pink,
    '--node-dataset': p.cyan,
    '--node-build': p.orange,
    '--node-extension': mix(p.green, p.panel, 0.5),
    '--node-core': p.muted,
    '--node-other': mix(p.blue, p.panel, 0.5),
    '--graph-ink': p.ink,
    '--graph-halo': p.panel,
    '--graph-selected': p.highlight ?? mix(p.yellow, p.panel, 0.45),
    '--graph-badge': p.accent,
    '--graph-badge-ink': p.accentInk,
  };
}

// The CSS of a theme, which goes after the stylesheet of the page so that
// it wins over the two schemes of the default. Empty for the default.
export function themeCss(name: ThemeName): string {
  if (name === 'default') return '';
  const palette: Palette = PALETTES[name];
  const lines = Object.entries(themeVariables(name)).map(([key, value]) => `  ${key}: ${value};`);
  return `\n/* theme: ${name} */\n:root {\n  color-scheme: ${palette.scheme};\n${lines.join('\n')}\n}\n${palette.extra ?? ''}`;
}
