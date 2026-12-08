# SPDX Workbench 仕様書

SPDX Workbench は、SPDX 3 JSON-LD から閲覧と編集のアプリケーションと入力データとを一つの HTML ファイルに収めるツールである。ブラウザーでその HTML を開くと、サーバーも追加の取得もなしに SBOM を見て直せる。コマンド名を `spdx3tohtml`、実装言語を TypeScript とする。

## 動機

SPDX 3 は、パッケージ、ファイル、ライセンス、脆弱性、ビルド、供給者のあいだの関係をグラフで表す。表計算ソフトへ移すと、Relationship と Element の参照が複数の表に分かれる。直したあとに JSON-LD へ戻すと、この戻りで欠落が起きる。この欠落を放置すると、未知の Property や拡張 Profile を壊さない編集手段が無い。正本を SPDX 3 JSON-LD のまま保った初期リリースでは、グラフと表の両方で読み書きする振る舞いを定める。

## 扱う範囲

初期リリースは、企画書の受け入れ基準 1 から 10 を満たす。対象を、`@graph` 配列を持つ SPDX 3 JSON-LD とする。公式の例で `@context` に `https://spdx.org/rdf/3.0.1/spdx-context.jsonld` を置く。各オブジェクトが `type` を持つ。

Element であるオブジェクトは `spdxId` も持つ。CreationInfo のように Element でないオブジェクトが `@id` を持つこともある。初期リリースでこの形を読む。

初期リリースで利用者ができることは、次のとおりである。

- SPDX 3 JSON-LD の全オブジェクトを保持する
- グラフと表と詳細で閲覧する
- 名前、識別子、型、その他の文字列 Property、および `type` で対象を限定する
- Property の変更、追加、削除をする
- Element を作成する
- Relationship を追加してから削除もできる
- 編集結果を SPDX 3 JSON-LD として保存する
- 同梱した SPDX 3.0.1 JSON Schema で検証する
- 単一 HTML を、ネットワークに繋がなくても開く

Element の単体削除も初期リリースに含める。作成した Element を削除できないと、誤って追加したオブジェクトが文書に残るためである。削除は確認を経て行う。その Element を参照する Relationship は自動では削除しない。参照が残ることは画面に書く。

## 扱わない範囲

企画書の Phase 3 と Phase 4 は、この仕様の実装範囲に含めない。Phase 3 のうち JSON Schema 検証だけは、受け入れ基準 9 のため初期リリースへ繰り上げる。繰り上げないものは、2.5 次元表示、複合条件のフィルター、N-hop 探索、SHACL、参照整合性の一式、二つの文書の差分である。

Phase 2 のうち、一括編集と Undo / Redo も初期リリースに含めない。表の列入替、CSV 出力、コピー＆ペースト、External Identifier 専用フォームも同様である。AI 連携、ライセンス分析、脆弱性分析、CI への組み込みも扱わない。

`@graph` を持たない単一オブジェクトの JSON-LD は読まない。CLI はこの形を入力エラーとして拒否する。SPDX 2.x の tag-value と JSON も読まない。

## 設計

### 製品構成

配布物は Node.js で動く CLI `spdx3tohtml` と、その CLI が書く一つの HTML ファイルである。この HTML は、画面の構造と、画面の体裁と、アプリケーションと、入力した SPDX 3 JSON-LD とを同じファイルへ収める。

アプリケーションのコードと SBOM データは、同じファイルの中で script 要素を分ける。UI の選択状態や検証結果を、SPDX データへ書き戻さない。

ランタイムは Node.js 22 以上とする。開発時テストを、Node.js 24 が TypeScript を直接実行できることに依存させる。ブラウザーでファイルを開いたページとして動かす。ビルド後の出力を ES2022 とする。

### CLI

起動形式は次である。

```text
spdx3tohtml [入力ファイル] [オプション]
```

入力ファイルを省略したときは標準入力を読む。標準入力が端末で、入力ファイルも無いときは、使い方を標準エラーへ書いて終了コード 1 で終わる。入力ファイルを二つ以上渡したときも終了コード 1 である。

オプションは次のとおりである。

- `-o`、`--output <パス>`。出力先である。`-` を指定したときは HTML を標準出力へ書く。省略したときは、入力ファイル名の拡張子 `.json` または `.jsonld` を `.html` に替えた名前をカレントディレクトリに書く。標準入力のときは `spdx-workbench.html` を書く。
- `-t`、`--title <文字列>`。HTML の title である。省略したときは `SPDX Workbench` である。
- `--serve`。出力した HTML を `127.0.0.1` だけで配信する。プロセスは配信を続けたまま残る。配信 URL を標準出力へ 1 行で書く。
- `-p`、`--port <番号>`。`--serve` のポートである。省略したときは 4173 である。`0` を指定したときは OS が空きポートを選ぶ。
- `-h`、`--help`。使い方を標準出力へ書いて終了コード 0 で終わる。
- `-v`、`--version`。バージョンを標準出力へ書いて終了コード 0 で終わる。

終了コードは次のとおりである。

- 0 は成功である。
- 1 は引数エラーである。未知のオプションもここに含める。
- 2 は入力エラーである。読めない、JSON でない、ルートがオブジェクトでない、`@graph` が配列でない、配列の要素がオブジェクトでない、のいずれかである。
- 3 は出力または配信の失敗である。書き込みに失敗したときと、ポートが使用中のときが該当する。

想定した失敗は、標準エラーへ 1 行の説明を書く。スタックトレースは出さない。入力の検証に失敗したときは HTML を作らない。

`--serve` は生成したファイルを `GET /` と `GET /index.html` だけで返す。それ以外のパスを 404 にする。レスポンスに `Content-Security-Policy` を付ける。値を HTML 内の meta 要素と同じにし、`default-src 'none'`、`style-src 'unsafe-inline'`、`script-src 'unsafe-inline'`、`connect-src 'none'` である。

### 埋め込みアプリ

画面は Graph View、Table View、Detail Inspector、検索とフィルタ、検証パネルで構成する。同じグラフモデルを参照する。編集を各領域へ反映する。

Graph View は、Relationship 以外の `@graph` 要素をノードとする。Relationship を辺とする。辺の両端が文書内に無い Relationship を辺にしない。表と詳細には残す。

グラフ操作は、ノードのドラッグ、ホイールによる拡大縮小、背景のドラッグによるパン、ノードと辺の選択である。レイアウトを force-directed（`cose`）、階層（`breadthfirst`）、放射（`concentric`）で切り替える。ノードの色を `type` の接頭辞で分ける。色の対応を `software_`、`security_`、ライセンス系、Agent 系、文書系、それ以外とする。辺には `relationshipType` をラベルとして描く。

Table View は、`@graph` の全要素を 1 枚の表に出す。列は `type`、識別子、`name`、`relationshipType` である。列見出しのクリックで昇順と降順を切り替える。`type` の選択と検索文字列で行を絞る。

検索は大文字と小文字を区別しない。各 Property の文字列、数値、真偽値を部分一致で見る。行の選択は Graph View と Detail Inspector の選択と一致する。フィルタ中のグラフは、一致したノードと、そのノードに接続する辺の両端を表示する。

Detail Inspector は、選択したオブジェクトの全 Property を示す。文字列はテキスト入力、数値は数値入力、真偽値はチェックボックス、配列とオブジェクトは JSON テキストである。JSON テキストが壊れているあいだは、その Property を更新しない。

Property の追加は、名前と値で行う。値は文字列として保存する。利用者が JSON として解釈するよう指定したときだけ、値を JSON として保存する。`type`、`spdxId`、`@id` は削除ボタンを出さない。識別子を書き換えても、他のオブジェクトの参照文字列は自動では書き換えない。

Element の作成は、`type`、任意の `name`、生成した `spdxId` を持つオブジェクトを `@graph` の末尾へ追加する。`type` は自由入力である。候補の選択は、この入力を埋めるだけである。これにより拡張 Profile の型名も作れる。文書内に CreationInfo があるときは、その `@id` を `creationInfo` へコピーする。無いときは `creationInfo` を追加せず、検証が欠落を報告する。

Relationship の作成は、`type` が `Relationship` のオブジェクトを追加する。`from` は識別子の文字列、`to` は識別子の配列、`relationshipType` はスキーマの列挙から選ぶ。削除は、選択中のオブジェクトを `@graph` から取り除く。

検証パネルは、JSON Schema の失敗をリストする。各行はインスタンスパスとメッセージを持つ。パスが `/@graph/<番号>` で始まるときは、その番号のオブジェクトを選択できる。読み込み時に 1 回検証する。編集のあとも同じ検証を実行する。

保存は JSON-LD と HTML の二つである。JSON-LD のダウンロードは、グラフモデルを直列化した文字列をファイルにする。HTML のダウンロードは、ページ内の SPDX 用 script を直列化結果で置き換えたページ全体をファイルにする。置き換えには、CLI と同じエスケープを使う。

### グラフモデル

内部モデルは、パースした JSON オブジェクトをそのまま並べた配列である。型付きの Property リストへ分解してから再構成しない。分解すると、未知のキーと拡張 Profile の形を除去するためである。

識別子は、`spdxId` が文字列ならその値で、無ければ `@id` が文字列ならその値である。どちらも無いオブジェクトも配列には残す。同じ識別子が複数あっても、片方を除外しない。

Relationship であるかは、`type` が文字列 `Relationship` であるか、文字列が `Relationship` で終わるかで決める。`type` が配列のときは、要素のいずれかがこの条件を満たせば Relationship である。`relationshipType` というキーがあるだけでは Relationship にしない。

辺の端は、`from` と `to` から読む。値が文字列ならその 1 件で、文字列の配列ならその全部である。直列化のとき、利用者が作った Relationship は `from` を文字列、`to` を配列にする。入力が持っていた `from` と `to` の形は、その Property を編集しない限り変えない。

編集関数は、文書を破壊せずコピーした文書を返す。変更したオブジェクトだけをコピーする。他のキーは同じ順序で写す。オブジェクトの原型は `Object.create(null)` とする。`__proto__` というキーが原型を汚さないようにするためである。

### JSON-LD の読み書き

読み込みは JSON としてパースする。JSON-LD の展開やコンパクションはしない。SPDX 3 JSON は JSON-LD の部分集合である。この形式の公式の直列化は `type` と `spdxId` を使う。汎用の JSON-LD 展開は、これらのキーを IRI へ書き換えることがある。この展開では、未知の Property の字句も保ちにくい。

`@context` の値は、文字列でも配列でもオブジェクトでも、入力の値のまま保持する。この URL へはアクセスしない。`@context` と `@graph` 以外のルートキーも保持する。直列化のとき、これらのキーは入力と同じ順で戻す。`@graph` の順序も入力と同じである。

直列化は、空白を 2 字下げの JSON にする。数値の表記が `1.0` から `1` へ変わることはある。キーの欠落はしない。重複キーは JSON のパース規則に従う。このとき後ろの値だけが残る。

検証は、直列化したオブジェクトを Ajv の 2020-12 実装へ渡す。スキーマは `https://spdx.org/schema/3.0.1/spdx-json-schema.json` を改変せず同梱したものである。未知の Property はスキーマ上は失敗である。ただしモデル上はこの Property が残る。検証の失敗は保存を妨げない。利用者は失敗を見たうえで JSON-LD を書き出せる。

### 技術選定

CLI と埋め込みアプリは、どちらも TypeScript の ESM で書く。引数解析に `node:util` の `parseArgs` を使う。配信に `node:http` を使う。画面ライブラリを使わない。DOM API と `textContent` で描画する。

単一 HTML 化は esbuild で行う。アプリはこのバンドルでブラウザー向け IIFE になる。CSS も別ファイルへのバンドルである。CLI が両方を template へ文字列として埋める。実行時に CDN やパッケージの URL を参照しない。

グラフ描画は Cytoscape.js とする。`cose`、`breadthfirst`、`concentric` を本体だけで使える。これらのレイアウトはファイルとして同梱できる。表はこのアプリ自前の HTML の table である。JSON Schema 検証はこのアプリでは Ajv 8 の `ajv/dist/2020` である。テストは Node.js 組み込みの `node:test` である。

Hono は採用しない。詳細は代替案に書く。

### セキュリティ

SBOM は信頼できない入力として扱う。この文字列を HTML として解釈しない。画面へ出す値は `textContent`、入力要素の `value`、チェックボックスの `checked` に限る。`innerHTML` と `insertAdjacentHTML` と `document.write` は、アプリケーションのソースでは使わない。

JSON を `application/ld+json` の script へ埋めるときは、`JSON.stringify` の結果に対して文字を置き換える。`<` は `\u003c`、`>` は `\u003e`、`&` は `\u0026`、U+2028 は `\u2028`、U+2029 は `\u2029` である。`</script>` という文字の並びが script 要素を閉じないようにするためである。アプリケーションの JavaScript と CSS は、`</` を `<\/` に置き換えてから埋める。title は `&`、`<`、`>`、`"` を文字参照にする。

生成した HTML の要素が、`http:` または `https:` の `src` や `href` を持つことは禁止する。SPDX データ内部の URL はデータである。リンクとしては、この URL を出力しない。`@context` や外部識別子への自動取得もしない。CSP の `connect-src 'none'` が、ページからの接続を拒む。

## 代替案

プレビューサーバーに Hono 5.0.0 を使う案を検討した。npm の `latest` は 5.0.0 である。このバージョンのパッケージは ESM 専用である。Node.js 22.12 以上を要求する。静的ファイルは `@hono/node-server` の `serveStatic` で配信できる。

初期リリースの `--serve` は、生成済みの HTML を 1 パスで返すだけである。ルータもミドルウェアも要らない。`node:http` で同じことができる。

公開されたばかりのメジャーバージョンを、このパスのためだけに依存へ追加しない。埋め込みアプリは、サーバーが無いファイルページで動く必要がある。このページへ Hono を同梱する理由も無い。

配信が複数パスや WebSocket を持つようになったときに、改めて Hono を検討する。

JSON-LD 処理に jsonld.js を使う案は採らなかった。展開はキーを IRI へ変えることがある。未知の Property を同じ字句で戻す保証は、この展開では弱い。ブラウザー向けの単一ファイルへバンドルするとき、Node.js 向けの依存も引きやすい。初期リリースの読み書きは JSON の構造に対して行う。

表に Tabulator を使う案は採らなかった。受け入れ基準が求めるのはリスト、ソート、検索、フィルタである。Tabulator の描画はセルを HTML として組むパスを持つ。このパスは、信頼できない SBOM を `textContent` に閉じ込める方針と衝突する。列の入替や CSV が範囲に入ったときに再検討する。

画面に Preact のような仮想 DOM を使う案は採らなかった。Cytoscape は命令的な API である。仮想 DOM は、この API の外側の更新を楽にしない。描画を DOM API に限った方が、HTML 注入のパスをコード上で追える。

単一ファイル化に Vite と vite-plugin-singlefile を使う案は採らなかった。エントリは CLI とアプリの二つで、esbuild の呼び出し二つで足りる。開発サーバーは `--serve` が担う。

2.5 次元表示の Three.js は、Phase 3 の候補として残す。初期リリースのグラフは Cytoscape.js の 2 次元レイアウトだけである。

## 決めていないこと

SHACL 検証のエンジンは選んでいない。JSON Schema は構造を見、SHACL は意味を見る、という分担は企画書のとおりである。エンジンの同梱方法は、Phase 3 の実装時に決める。

Undo の履歴をメモリだけに置くか、HTML へ別 script として持つかは決めていない。初期リリースは履歴を持たない。SPDX データへ履歴を混ぜない、という制約だけを先に固定する。

SPDX 3.1 のスキーマへいつ切り替えるかは決めていない。同梱するのは 3.0.1 のスキーマである。3.0.1 の `@context` を持つ公式例が、このスキーマで成功することを確認したうえで固定した。

## 出典

スキーマの取得元は [SPDX 3.0.1 JSON Schema](https://spdx.org/schema/3.0.1/spdx-json-schema.json) である。SPDX 仕様の許諾は Community Specification License 1.0 と、それに先立つ部分についての CC-BY-3.0 である。ファイルは改変していない。

テスト用の公式例の取得元は [spdx-examples の example13.spdx3.json](https://github.com/spdx/spdx-examples/blob/master/software/example13/spdx3.0/example13.spdx3.json) である。このリポジトリの COPYING は GPL-3.0 である。当該ファイルはテスト入力である。CLI の配布物へは、このファイルをリンクしない。

直列化の説明は [SPDX Specification の Model and serializations](https://spdx.github.io/spdx-spec/v3.1-dev/serializations/) を読んだ。`@graph` と `type` と `spdxId` の対応は、このページと上記の公式例で照合した。

Hono 5.0.0 の公開事実は [npm の hono](https://www.npmjs.com/package/hono) と [Hono v5 移行ガイド](https://hono.dev/docs/guides/migrating-to-v5) で確認した。
