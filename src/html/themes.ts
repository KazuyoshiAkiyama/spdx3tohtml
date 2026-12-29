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
  summary: string;
}

const PALETTES = {
  'solarized-light': {
    summary: 'Solarized by Ethan Schoonover, on its light cream background.',
    scheme: 'light', bg: '#eee8d5', panel: '#fdf6e3', ink: '#073642', muted: '#586e75', line: '#d3cbb7', accent: '#1b6ea8', accentInk: '#fdf6e3',
    red: '#dc322f', orange: '#cb4b16', yellow: '#b58900', green: '#859900', cyan: '#2aa198', blue: '#268bd2', purple: '#6c71c4', pink: '#d33682',
  },
  'solarized-dark': {
    summary: 'Solarized by Ethan Schoonover, on its dark teal background.',
    scheme: 'dark', bg: '#002b36', panel: '#073642', ink: '#eee8d5', muted: '#93a1a1', line: '#1f5663', accent: '#3a9be0', accentInk: '#002b36',
    red: '#dc322f', orange: '#cb4b16', yellow: '#b58900', green: '#859900', cyan: '#2aa198', blue: '#268bd2', purple: '#6c71c4', pink: '#d33682',
  },
  monokai: {
    summary: 'Monokai by Wimer Hazenberg: vivid pink, green and cyan on a warm dark background.',
    scheme: 'dark', bg: '#1e1f1c', panel: '#272822', ink: '#f8f8f2', muted: '#a59f85', line: '#49483e', accent: '#66d9ef', accentInk: '#272822',
    red: '#f92672', orange: '#fd971f', yellow: '#e6db74', green: '#a6e22e', cyan: '#66d9ef', blue: '#819aff', purple: '#ae81ff', pink: '#fc9ac3',
  },
  'gruvbox-dark': {
    summary: 'Gruvbox by Pavel Pertsev: retro warm colors on a dark background.',
    scheme: 'dark', bg: '#1d2021', panel: '#282828', ink: '#ebdbb2', muted: '#a89984', line: '#504945', accent: '#fe8019', accentInk: '#282828',
    red: '#fb4934', orange: '#fe8019', yellow: '#fabd2f', green: '#b8bb26', cyan: '#8ec07c', blue: '#83a598', purple: '#d3869b', pink: '#f2b5c4',
  },
  'gruvbox-light': {
    summary: 'Gruvbox by Pavel Pertsev: retro warm colors on a light background.',
    scheme: 'light', bg: '#f2e5bc', panel: '#fbf1c7', ink: '#3c3836', muted: '#7c6f64', line: '#d5c4a1', accent: '#af3a03', accentInk: '#fbf1c7',
    red: '#9d0006', orange: '#af3a03', yellow: '#b57614', green: '#79740e', cyan: '#427b58', blue: '#076678', purple: '#8f3f71', pink: '#b16286',
  },
  dracula: {
    summary: 'Dracula: purple, pink and green on a dark blue-gray background.',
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
    summary: 'Catppuccin Mocha: soft pastel colors on a dark background.',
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
  'cobalt2': {
    summary: 'Cobalt2 by Wes Bos: white and yellow on a deep cobalt blue.',
    scheme: 'dark', bg: '#122738', panel: '#193549', ink: '#ffffff', muted: '#93b8cc', line: '#234e6d', accent: '#ffc600', accentInk: '#122738',
    red: '#ff628c', orange: '#ff9d00', yellow: '#ffc600', green: '#9eff80', cyan: '#2affdf', blue: '#0088ff', purple: '#b388ff', pink: '#fb94ff',
  },
  'night-owl': {
    summary: 'Night Owl by Sarah Drasner: pale blue-white on a deep navy, tuned for low light.',
    scheme: 'dark', bg: '#011627', panel: '#0b2942', ink: '#d6deeb', muted: '#8fa6bd', line: '#1d3b53', accent: '#82aaff', accentInk: '#011627',
    red: '#ef5350', orange: '#f78c6c', yellow: '#ffcb8b', green: '#c5e478', cyan: '#7fdbca', blue: '#82aaff', purple: '#c792ea', pink: '#ff5874',
  },
  'ultramarine': {
    summary: 'An original palette of spdx3tohtml: white on a saturated royal blue.',
    scheme: 'dark', bg: '#02082e', panel: '#061a6b', ink: '#f4f6ff', muted: '#a9b6e8', line: '#2a3f9e', accent: '#35e08a', accentInk: '#02120a',
    red: '#ff5a5a', orange: '#ff9f43', yellow: '#ffd23f', green: '#35e08a', cyan: '#4dd8e6', blue: '#5a8cff', purple: '#b78cff', pink: '#ff7ac3',
  },
  'rose-pine': {
    summary: 'Rosé Pine: soft rose and iris on a deep purple-black.',
    scheme: 'dark', bg: '#191724', panel: '#1f1d2e', ink: '#e0def4', muted: '#908caa', line: '#403d52', accent: '#eb6f92', accentInk: '#191724',
    red: '#eb6f92', orange: '#ea9a97', yellow: '#f6c177', green: '#5cb894', cyan: '#9ccfd8', blue: '#31748f', purple: '#c4a7e7', pink: '#ebbcba',
  },
  'rose-pine-dawn': {
    summary: 'Rosé Pine Dawn: rose and iris on a pale cream.',
    scheme: 'light', bg: '#faf4ed', panel: '#fffaf3', ink: '#464261', muted: '#797593', line: '#dfdad9', accent: '#b4637a', accentInk: '#fffaf3',
    red: '#93334f', orange: '#d7827e', yellow: '#ea9d34', green: '#5f8f5a', cyan: '#56949f', blue: '#286983', purple: '#907aa9', pink: '#c97b9a',
  },
  'everforest': {
    summary: 'Everforest by sainnhe: warm green and beige on a dark forest background.',
    scheme: 'dark', bg: '#2d353b', panel: '#343f44', ink: '#efe5cf', muted: '#9da9a0', line: '#4f5b58', accent: '#a7c080', accentInk: '#2d353b',
    red: '#e67e80', orange: '#e08a4c', yellow: '#dbbc7f', green: '#a7c080', cyan: '#83c092', blue: '#7fbbb3', purple: '#d699b6', pink: '#f2b8c6',
  },
} as const satisfies Record<string, Palette>;

export type ThemeName = 'default' | keyof typeof PALETTES;

export const THEME_NAMES: readonly ThemeName[] = ['default', ...Object.keys(PALETTES).filter((name): name is keyof typeof PALETTES => Object.hasOwn(PALETTES, name))];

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

function mix(color: string, base: string, share: number): string {
  const over = channels(color);
  const under = channels(base);
  return `#${over.map((value, at) => Math.round(value * share + (under[at] ?? 0) * (1 - share)).toString(16).padStart(2, '0')).join('')}`;
}

export function themeVariables(name: ThemeName): Record<string, string> {
  if (name === 'default') return {};
  const p: Palette = PALETTES[name];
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
    '--warn': mix(p.red, p.ink, dark ? 0.45 : 0.85),
    '--warn-bg': mix(p.red, p.panel, 0.16),
    '--ok': p.green,
    '--danger': p.red,
    '--diff-added': mix(p.green, p.panel, 0.22),
    '--diff-removed': mix(p.red, p.panel, 0.22),
    '--band': mix(p.accent, p.panel, 0.16),
    '--level-required': mix(p.red, p.panel, dark ? 0.4 : 0.36),
    '--level-recommended': mix(p.yellow, p.panel, dark ? 0.26 : 0.38),
    '--level-optional': mix(p.muted, p.panel, dark ? 0.14 : 0.2),
    '--impact-unassessed': mix(p.pink, p.panel, dark ? 0.2 : 0.36),
    '--impact-unexplained': mix(p.cyan, p.panel, dark ? 0.34 : 0.32),
    '--impact-mitigated': mix(p.purple, p.panel, dark ? 0.34 : 0.36),
    '--impact-unreachable': mix(p.blue, p.panel, dark ? 0.3 : 0.4),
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
    '--graph-selected': mix(p.yellow, p.panel, 0.45),
    '--graph-badge': p.accent,
    '--graph-badge-ink': p.accentInk,
  };
}

export function themeCss(name: ThemeName): string {
  if (name === 'default') return '';
  const palette: Palette = PALETTES[name];
  const lines = Object.entries(themeVariables(name)).map(([key, value]) => `  ${key}: ${value};`);
  return `\n/* theme: ${name} */\n:root {\n  color-scheme: ${palette.scheme};\n${lines.join('\n')}\n}\n`;
}
