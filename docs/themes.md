# Themes

`--theme <name>` chooses the colors of the generated page. The command writes one theme into the HTML, and the page does not switch themes afterwards. [cli.md](cli.md) describes the option.

```sh
spdx3tohtml input.spdx3.json --theme nord
```

## What a theme changes

A theme is a set of values for the CSS variables of the page. It changes these parts together:

- The colors of the whole application: the background, the surfaces, the text, the borders, and the accent of the buttons and the links.
- The tint of a table heading by its level: required, recommended, and optional. In every theme the three are a tint of red, of yellow, and of the neutral text color, so the three levels stay apart.
- The colors of the validation messages. A problem is red in every theme, and a legal target of a connection is green.
- The graph: the fill of a node by the family of its type, the label of a node, the backdrop of the selected node, and the `+N` badge. The graph is drawn on a canvas and reads the same CSS variables.

A theme does not change the color of an edge. The color of an edge names the relationship type, and the legend lists those colors in every theme.

`src/html/themes.ts` holds the themes. Each theme chooses a background, a surface, two text colors, a border, an accent, and eight hues, and the other values follow from those in one way. `test/theme.test.ts` checks in every theme that the three levels differ, that the text on them is readable, and that each family of node has its own color.

## The themes

Each picture is the Packages table of the rich sample at 1200 by 750 pixels, so the themes can be compared. `scripts/shoot-themes.mjs` takes the pictures from the samples under `examples/`, and it is run again when the interface changes. [The front page of the examples](https://kazuyoshiakiyama.github.io/spdx3tohtml/examples/) links a live page of each theme.

### default

The colors of spdx3tohtml, light or dark by the setting of the browser. It is the page without the option, and the only theme that follows the light or dark setting of the browser. The picture shows its light scheme. Scheme: light and dark.

![The Packages table in the default theme](images/themes/default.png)

### solarized-light

Solarized by Ethan Schoonover, on its light cream ground. Scheme: light.

![The Packages table in the solarized-light theme](images/themes/solarized-light.png)

### solarized-dark

Solarized by Ethan Schoonover, on its dark teal ground. Scheme: dark.

![The Packages table in the solarized-dark theme](images/themes/solarized-dark.png)

### monokai

Monokai by Wimer Hazenberg: vivid pink, green and cyan on a warm dark ground. Scheme: dark.

![The Packages table in the monokai theme](images/themes/monokai.png)

### gruvbox-dark

Gruvbox by Pavel Pertsev: retro warm colors on a dark ground. Scheme: dark.

![The Packages table in the gruvbox-dark theme](images/themes/gruvbox-dark.png)

### gruvbox-light

Gruvbox by Pavel Pertsev: retro warm colors on a light ground. Scheme: light.

![The Packages table in the gruvbox-light theme](images/themes/gruvbox-light.png)

### dracula

Dracula: purple, pink and green on a dark blue-gray ground. Scheme: dark.

![The Packages table in the dracula theme](images/themes/dracula.png)

### nord

Nord by Sven Greb: cool, muted arctic blues. Scheme: dark.

![The Packages table in the nord theme](images/themes/nord.png)

### one-dark

One Dark, the dark theme of the Atom editor. Scheme: dark.

![The Packages table in the one-dark theme](images/themes/one-dark.png)

### catppuccin-mocha

Catppuccin Mocha: soft pastel colors on a dark ground. Scheme: dark.

![The Packages table in the catppuccin-mocha theme](images/themes/catppuccin-mocha.png)

### tokyo-night

Tokyo Night by Enkia: blues and purples of a city at night. Scheme: dark.

![The Packages table in the tokyo-night theme](images/themes/tokyo-night.png)

### github-light

The light theme of GitHub: white surfaces and blue accents. Scheme: light.

![The Packages table in the github-light theme](images/themes/github-light.png)

### materia-ui

An unofficial homage to materia-ui: the blue menu window of a 1997 role-playing game. See [The materia-ui theme](#the-materia-ui-theme) for what it is and what it is not. Scheme: dark.

![The Packages table in the materia-ui theme](images/themes/materia-ui.png)

## Sources and licenses

spdx3tohtml takes color values from the published palette of each scheme and nothing else: no code, no stylesheet, no font, and no image of these projects is in this repository or in a generated page. A theme of spdx3tohtml is not an official port of its scheme. Some colors are not from the scheme: the tints of the table headings and of the warnings are mixed from its colors, and a color is adjusted where the text would otherwise be hard to read. The text color and the accent of the two Solarized themes and the text colors of `one-dark` are such adjustments.

The schemes are the work of their authors, and the notices below are the ones that their licenses ask to keep.

| Scheme | Author and copyright notice | License | Project |
| --- | --- | --- | --- |
| Solarized | Copyright (c) 2011 Ethan Schoonover | MIT | <https://github.com/altercation/solarized> |
| Monokai | Wimer Hazenberg, 2006 | No open license is stated for the original scheme | <https://monokai.pro/history> |
| Gruvbox | Pavel Pertsev (morhetz) | MIT/X11, as the README of the project states | <https://github.com/morhetz/gruvbox> |
| Dracula | Copyright (c) 2023 Dracula Theme | MIT | <https://github.com/dracula/dracula-theme> |
| Nord | Copyright (c) 2016-present Sven Greb | MIT | <https://github.com/nordtheme/nord> |
| One Dark | Copyright (c) 2014 GitHub Inc. | MIT | <https://github.com/atom/atom/tree/master/packages/one-dark-ui> |
| Catppuccin | Copyright (c) 2021 Catppuccin | MIT | <https://github.com/catppuccin/catppuccin> |
| Tokyo Night | Copyright (c) 2018-present Enkia | MIT | <https://github.com/tokyo-night/tokyo-night-vscode-theme> |
| GitHub light | Copyright (c) 2018 GitHub Inc. | MIT | <https://github.com/primer/primitives> |
| materia-ui | Copyright (c) 2026 Bruce Blay | MIT | <https://github.com/bruceblay/materia-ui> |

The MIT License asks that its copyright notice and its permission notice stay with copies of the software or of substantial portions of it. spdx3tohtml copies no portion of the software of these projects, and it names the authors above as credit. The full text of each license is in the project that the table links.

Monokai is the scheme that Wimer Hazenberg published for TextMate in 2006. Its site states no open license for the original scheme, so `monokai` uses only the widely published color values of that scheme, with credit to its author. Monokai Pro is a separate commercial product, and nothing of it is used.

## The materia-ui theme

`materia-ui` is the joke of the list. It gives the page the look of the menu windows of a 1997 role-playing game: surfaces of dark blue that run from a lighter corner to a darker one, a bevelled pale frame, and white text over a shadow. The five orb colors of materia are its accents: green for magic, red for summon, yellow for command, purple for independent, and blue for support. They color the families of nodes, the accent, and the highlights. It is the only theme that adds rules of its own, for the gradient and the frame, to the variables.

- The theme is inspired by [materia-ui](https://github.com/bruceblay/materia-ui) by Bruce Blay (bruceblay), which is distributed under the MIT License.
- The theme contains no code and no asset of materia-ui: no stylesheet, no token file, no font, no sprite, and no sound. Its colors, its gradient, and its frame are written for spdx3tohtml in plain CSS.
- Final Fantasy VII is a trademark of Square Enix Holdings Co., Ltd. This theme is unofficial. It is not affiliated with Square Enix, and Square Enix does not endorse it.
