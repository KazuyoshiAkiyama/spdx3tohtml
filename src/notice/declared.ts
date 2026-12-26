export interface ThemeCredit {
  scheme: string;
  notice: string;
  license: string;
  project: string;
}

export interface DataCredit {
  name: string;
  source: string;
  license: string;
}

export interface InlinedPackage {
  name: string;
  host: string;
}

export interface GeneratedPackage {
  name: string;
  file: string;
}

export const INLINED: readonly InlinedPackage[] = [{ name: '@dagrejs/graphlib', host: '@dagrejs/dagre' }];

export const GENERATED: readonly GeneratedPackage[] = [{ name: 'ajv', file: 'src/model/validate-spdx.generated.js' }];

export const NOT_BUNDLED: Readonly<Record<string, readonly string[]>> = {
  vue: ['@vue/compiler-dom', '@vue/compiler-sfc', '@vue/server-renderer'],
  '@vue/runtime-dom': ['csstype'],
};

export const COMMAND_NOT_BUNDLED: Readonly<Record<string, readonly string[]>> = {
  'js-yaml': ['argparse'],
};

export const ACCEPTED_LICENSES: readonly string[] = ['Apache-2.0', 'Apache-2.0 WITH LLVM-exception', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', 'MIT', 'Unicode-3.0'];

interface BuildOnlyLicense {
  license: string;
  package: string;
  installedBy: string;
}

export const BUILD_ONLY_LICENSES: readonly BuildOnlyLicense[] = [
  { license: 'MPL-2.0', package: 'lightningcss', installedBy: 'vite' },
  { license: 'MPL-2.0', package: 'axe-core', installedBy: 'scripts/browser/package.json' },
  { license: 'PSF-2.0', package: 'argparse', installedBy: 'js-yaml' },
];

export const THEME_INTRO =
  'A theme uses the published color values of its scheme. It contains no code, stylesheet, font, or image of these projects, and it is not an official port. Some colors are adjusted so that the text stays readable.';

export const THEME_OUTRO = 'The full text of each license is in the linked project.';

export const THEME_CREDITS: readonly ThemeCredit[] = [
  { scheme: 'Solarized', notice: 'Copyright (c) 2011 Ethan Schoonover', license: 'MIT', project: 'https://github.com/altercation/solarized' },
  { scheme: 'Monokai', notice: 'Wimer Hazenberg, 2006', license: 'No open license is stated for the original scheme. Only its widely published color values are used. Nothing of Monokai Pro is used.', project: 'https://monokai.pro/history' },
  { scheme: 'Gruvbox', notice: 'Pavel Pertsev (morhetz)', license: 'MIT/X11, as the README of the project states', project: 'https://github.com/morhetz/gruvbox' },
  { scheme: 'Dracula', notice: 'Copyright (c) 2023 Dracula Theme', license: 'MIT', project: 'https://github.com/dracula/dracula-theme' },
  { scheme: 'Nord', notice: 'Copyright (c) 2016-present Sven Greb', license: 'MIT', project: 'https://github.com/nordtheme/nord' },
  { scheme: 'One Dark', notice: 'Copyright (c) 2014 GitHub Inc.', license: 'MIT', project: 'https://github.com/atom/atom/tree/master/packages/one-dark-ui' },
  { scheme: 'Catppuccin', notice: 'Copyright (c) 2021 Catppuccin', license: 'MIT', project: 'https://github.com/catppuccin/catppuccin' },
  { scheme: 'Tokyo Night', notice: 'Copyright (c) 2018-present Enkia', license: 'MIT', project: 'https://github.com/tokyo-night/tokyo-night-vscode-theme' },
  { scheme: 'GitHub light', notice: 'Copyright (c) 2018 GitHub Inc.', license: 'MIT', project: 'https://github.com/primer/primitives' },
  { scheme: 'Cobalt2', notice: 'Wes Bos', license: 'MIT', project: 'https://github.com/wesbos/cobalt2-vscode' },
  { scheme: 'Night Owl', notice: 'Copyright (c) 2018 Sarah Drasner', license: 'MIT', project: 'https://github.com/sdras/night-owl-vscode-theme' },
  { scheme: 'Rosé Pine', notice: 'Rosé Pine authors', license: 'MIT', project: 'https://github.com/rose-pine/palette' },
  { scheme: 'Everforest', notice: 'Copyright (c) 2019 sainnhe', license: 'MIT', project: 'https://github.com/sainnhe/everforest' },
];

export const LICENSE_LIST = {
  version: '3.29.0',
  repository: 'https://github.com/spdx/license-list-data',
  commit: '31ba1a50e5397e00a304dbadc76531740e89ee48',
};

export const DATA_CREDITS: readonly DataCredit[] = [
  {
    name: 'SPDX 3.0.1 JSON Schema, unmodified, embedded in the validator',
    source: 'https://spdx.org/schema/3.0.1/spdx-json-schema.json',
    license: 'Community Specification License 1.0. Earlier parts of the SPDX specification: CC-BY-3.0.',
  },
  {
    name: 'Cardinality rules of the SPDX 3.0.1 model, extracted for the validator',
    source: 'https://github.com/spdx/spdx-3-model/tree/a745f63e8643d5ae0f0851fcfa6836085308f80b',
    license: 'Community Specification License 1.0',
  },
  {
    name: 'SPDX 2.3 field names of the details panel, and the levels, the order, and the heading colors of the default table columns, adapted from spdx3-spreadsheet',
    source: 'https://github.com/TakashiNinjouji/spdx3-spreadsheet/blob/1cbb043e2b2331cf8688c0be3a53a36ef7bb9793/docs/columns.md',
    license: 'Copyright 2026 Takashi Ninjouji. CC-BY-4.0, https://creativecommons.org/licenses/by/4.0/',
  },
  {
    name: 'OpenVEX 0.2.0 JSON Schema, unmodified, embedded in the validator of the command',
    source: 'https://github.com/openvex/spec/blob/93139bd2c65390b504e47f82f11c50451289f93a/openvex_json_schema.json',
    license: 'CC0-1.0',
  },
  {
    name: `Texts of the SPDX License List ${LICENSE_LIST.version}, unmodified, in the command and in the pages that use them`,
    source: `${LICENSE_LIST.repository}/tree/${LICENSE_LIST.commit}`,
    license: 'The SPDX project states no license for the list. Each text is the text of the license that it names, and the rights stay with its author.',
  },
];
