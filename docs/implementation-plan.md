# SPDX Workbench 実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** SPDX 3 JSON-LD を、グラフと表と詳細で閲覧・編集でき、JSON Schema 検証と JSON-LD 再出力ができる自己完結 HTML にする CLI `spdx3tohtml` を初期リリースとして実装する。

**Architecture:** 文書はパースした JSON オブジェクトの配列のまま持つ。編集関数は変更したオブジェクトだけをコピーして新しい文書を返す。CLI は esbuild がブラウザ向け IIFE にしたアプリと CSS を、入力 JSON と一緒に一つの HTML へ埋める。画面は DOM API と Cytoscape.js だけで描き、検証は同梱スキーマを Ajv 2020 に渡す。

**Tech Stack:** Node.js 22 以上、TypeScript ESM、`node:util` `parseArgs`、`node:http`、`node:test`、esbuild、Cytoscape.js、Ajv 8 `ajv/dist/2020`、出力は ES2022。

**Spec:** `docs/spec.md`（企画は `docs/plan.md`）

## 全体の制約

- 初期リリースは企画書の受け入れ基準 1 から 10 を満たす。Phase 3 の JSON Schema 検証だけをこの範囲へ繰り上げる。
- `@graph` を持たない JSON は入力エラーとし、HTML を作らない。
- 未知のキー、拡張 Profile、`@context`、ルートの余分なキー、`@graph` の順序を落とさない。オブジェクトの原型は `Object.create(null)` である。
- 埋め込みアプリのライブラリは HTML に同梱する。生成 HTML の要素が `http:` または `https:` の `src` や `href` を持つことを禁止する。
- `innerHTML`、`insertAdjacentHTML`、`document.write` をアプリケーションのソースで使わない。
- JSON を script へ埋めるときは `<` `>` `&` U+2028 U+2029 を仕様書の Unicode エスケープへ置き換える。アプリの JavaScript と CSS は `</` を `<\/` に置き換える。
- Hono は依存に入れない。`--serve` は `node:http` で `127.0.0.1` にだけ配信する。
- 検証の失敗は保存を妨げない。Ajv は `strict: false` でコンパイルする。`strict: true` は未改変の SPDX スキーマを `#/if` の `strictRequired` で拒否するためである。
- `--serve` と `-o -` は同時に指定できない。標準出力は HTML か配信 URL のどちらか一方である。
- 開発時のテストは Node.js 24 が TypeScript を直接実行することに依存する。

## レビューで先に見る失敗

- Property 値に `</script>` や U+2028 があっても、データ用 script が途中で閉じない。ページ生成のテストがエスケープ後の文字列を確認する。
- `__proto__` というキーが `Object.prototype` を汚さない。パースのテストが原型とキーの両方を確認する。
- AGL の拡張キーと、編集していない Relationship の `from` が文字列のまま残る。ラウンドトリップと隣接編集のテストが確認する。
- 端点が文書内に無い Relationship は表に残り、グラフの辺にはならない。AGL の `hasDeclaredLicense` と `LifecycleScopedRelationship` で確認する。
- `spdxId` を書き換えても、他のオブジェクトの `from` と `to` は変わらない。編集のテストが確認する。

## ファイル構成

- `src/model/json.ts` は JSON 値の型と、null 原型へのコピーを持つ。
- `src/model/document.ts` はパース、直列化、識別子、Relationship 判定、端点の読み取りを持つ。
- `src/model/edit.ts` は Property の変更と削除、Element と Relationship の追加、オブジェクトの削除を持つ。
- `src/model/query.ts` は検索、型の限定、表の並び、フィルタ中のグラフを持つ。
- `src/model/validate.ts` は Ajv による検証と `relationshipType` の列挙を持つ。
- `src/model/presentation.ts` はノードの色分けと Cytoscape 要素への変換、削除時の文言を持つ。
- `src/html/escape.ts` と `src/html/page.ts` は自己完結 HTML の組み立てを持つ。
- `src/cli/args.ts`、`src/cli/serve.ts`、`src/cli/run.ts`、`src/cli/main.ts` は CLI を持つ。
- `src/app/mount.ts`、`src/app/graph.ts`、`src/app/style.css`、`src/app/main.ts` は埋め込みアプリを持つ。
- `scripts/build.mjs` はアプリ IIFE、CSS、CLI を `dist/` へ出す。
- `fixtures/example13.spdx3.json` は公式例である。`fixtures/agl-base-files.spdx.json` は AGL の完全なパッケージ文書である。

## 初期リリースの作業

### 文書モデル

**Files:**
- Create: `src/model/json.ts`、`src/model/document.ts`、`src/model/edit.ts`、`src/model/query.ts`、`src/model/validate.ts`、`src/model/presentation.ts`
- Test: `test/document.test.ts`、`test/edit.test.ts`、`test/query.test.ts`、`test/validate.test.ts`

**Interfaces:**
- Consumes: なし
- Produces:
  - `parseDocument(text: string): SpdxDocument`
  - `serializeDocument(doc: SpdxDocument): string`
  - `graphOf(doc: SpdxDocument): JsonObject[]`
  - `elementId(obj: JsonObject): string | undefined`
  - `isRelationship(obj: JsonObject): boolean`
  - `endpoints(obj: JsonObject): { from: string[]; to: string[] }`
  - `setProperty(doc, index, key, value): SpdxDocument`
  - `removeProperty(doc, index, key): SpdxDocument`
  - `removeElement(doc, index): SpdxDocument`
  - `createElement(doc, input: { type: string; name?: string }, newId?: () => string): SpdxDocument`
  - `createRelationship(doc, input: { from: string; to: string[]; relationshipType: string }, newId?: () => string): SpdxDocument`
  - `visibleGraph(doc, filter: { query: string; type: string }): { nodes: number[]; edges: { index: number; source: number; target: number }[] }`
  - `orderedIndexes(doc, filter, sort: { column: SortColumn; direction: 'asc' | 'desc' }): number[]`
  - `validateDocument(doc): { instancePath: string; message: string; graphIndex: number | null }[]`
  - `relationshipTypeValues(): string[]`
  - `typeFamily(type: string): 'software' | 'security' | 'license' | 'agent' | 'document' | 'other'`

- [ ] **Step 1: 失敗するテストを書く**

公式例と AGL fixture のラウンドトリップ、`__proto__`、端点の形の保持、検索 `fstab` がファイルとパッケージと 1 本の辺だけを残すこと、スキーマ検証が両方の fixture で空になること、をテストにする。

- [ ] **Step 2: テストを実行して失敗を確認する**

Run: `node --test test/document.test.ts test/edit.test.ts test/query.test.ts test/validate.test.ts`

Expected: FAIL（モジュールが未定義）

- [ ] **Step 3: モデルを実装する**

Relationship は `type` が文字列 `Relationship` であるか、文字列が `Relationship` で終わるかで判定する。配列のときは要素のいずれかが条件を満たせば Relationship である。フィルタのグラフは、一致した非 Relationship を種にし、その種に触れる辺の両端を加える。種の集合は辺を足している途中で更新しない。

- [ ] **Step 4: テストが成功することを確認する**

Run: `node --test test/document.test.ts test/edit.test.ts test/query.test.ts test/validate.test.ts`

Expected: PASS

- [ ] **Step 5: コミットする**

```bash
git commit -m "feat: keep SPDX documents as raw JSON objects"
```

### HTML と CLI

**Files:**
- Create: `src/html/escape.ts`、`src/html/page.ts`、`src/cli/args.ts`、`src/cli/serve.ts`、`src/cli/run.ts`、`src/cli/main.ts`、`scripts/build.mjs`
- Test: `test/page.test.ts`、`test/cli.test.ts`

**Interfaces:**
- Consumes: `serializeDocument`、`parseDocument`、`DocumentError`
- Produces:
  - `renderPage({ title, css, js, documentJson }): string`
  - `CONTENT_SECURITY_POLICY`
  - `run(argv: string[], io: CliIo, assets: { css: string; js: string }): Promise<number>`
  - `startServer(html: string, port: number): Promise<{ port: number; url: string; close(): Promise<void> }>`

終了コードは仕様書のとおり 0、1、2、3 である。省略時の出力名は、入力のベース名の末尾 `.json` または `.jsonld` を `.html` に替えたものをカレントディレクトリに置く。標準入力のときは `spdx-workbench.html` である。どちらでもない名前には `.html` を足す。

- [ ] **Step 1: 失敗するテストを書く**

`</script>` と U+2028 を含む名前が script を壊さないこと、title の `<` が文字参照になること、`http:` の `src` と `href` が無いこと、終了コード、`--serve` の CSP と 404、をテストにする。

- [ ] **Step 2: テストを実行して失敗を確認する**

Run: `node --test test/page.test.ts test/cli.test.ts`

Expected: FAIL

- [ ] **Step 3: ページ生成と CLI を実装する**

配信は `GET /` と `GET /index.html` だけを 200 にし、それ以外を 404 にする。レスポンスの CSP は meta 要素と同じ文字列である。

- [ ] **Step 4: テストが成功することを確認する**

Run: `node --test test/page.test.ts test/cli.test.ts`

Expected: PASS

- [ ] **Step 5: コミットする**

```bash
git commit -m "feat: embed a SPDX document in one HTML file"
```

### 埋め込みアプリ

**Files:**
- Create: `src/app/mount.ts`、`src/app/graph.ts`、`src/app/style.css`、`src/app/main.ts`
- Test: `test/view.test.ts`

**Interfaces:**
- Consumes: モデル一式、`renderPage`、`relationshipTypeValues`
- Produces: `mount(options): { getDocument(): SpdxDocument }`。ブラウザの入口は `src/app/main.ts` である。

画面は Graph View、Table View、Detail Inspector、検索と型フィルタ、検証パネルである。表の列は `type`、識別子、`name`、`relationshipType` である。レイアウトは `cose`、`breadthfirst`、`concentric` である。Property の追加は既定で文字列であり、JSON として保存する指定があるときだけ `JSON.parse` する。壊れた JSON ではその Property を更新しない。`type`、`spdxId`、`@id` に削除ボタンを出さない。削除の前に確認し、参照する Relationship が残ることを画面に書く。

- [ ] **Step 1: 失敗するテストを書く**

AGL fixture をマウントし、表にパッケージ名が出ること、検索で行が減ること、名前の変更が文書へ戻り、拡張キーが残ること、検証の失敗行から選択できること、をテストにする。グラフの装着はテストから差し替え、Cytoscape へ渡す要素の件数を確認する。

- [ ] **Step 2: テストを実行して失敗を確認する**

Run: `node --test test/view.test.ts`

Expected: FAIL

- [ ] **Step 3: 画面を実装する**

描画は `textContent`、`value`、`checked` に限る。HTML の保存は、起動時に読んだ CSS と JavaScript と、直列化した文書とで `renderPage` を再度呼ぶ。

- [ ] **Step 4: テストが成功することを確認する**

Run: `npm test`

Expected: PASS

- [ ] **Step 5: コミットする**

```bash
git commit -m "feat: browse and edit the embedded SPDX graph"
```

### 配布物の体裁

**Files:**
- Create: `README.md`
- Modify: `package.json` の `bin` と scripts

- [ ] **Step 1: README を書く**

概要、インストール、使い方、開発手順、ライセンスを書く。

- [ ] **Step 2: ビルドとテストとサンプル生成を確認する**

Run: `npm run build`、`npm test`、`node dist/cli.js fixtures/example13.spdx3.json -o /tmp/example13.html`、`node dist/cli.js fixtures/agl-base-files.spdx.json -o /tmp/agl.html`

Expected: ビルド成功、テスト全件成功、両方の HTML ができる。

- [ ] **Step 3: コミットする**

```bash
git commit -m "docs: describe install and CLI usage"
```

## 計画に含めて今回は実装しない範囲

Phase 2 のうち、一括編集と Undo / Redo は実装しない。表の列入替、CSV 出力、コピーとペースト、External Identifier 専用フォームも実装しない。

Phase 3 のうち、2.5 次元表示、複合条件のフィルタ、N-hop 探索、SHACL、参照整合性の一式、二つの文書の差分は実装しない。JSON Schema 検証だけは初期リリースに含める。

Phase 4 の CSV / XLSX、ライセンス分析、脆弱性分析、Annotation とレビュー、AI による補完、CI への組み込みは実装しない。

Element の単体削除は初期リリースに含める。仕様書が、誤って追加したオブジェクトを残せない状態を避けるために、この操作を受け入れ基準の範囲へ入れているためである。
