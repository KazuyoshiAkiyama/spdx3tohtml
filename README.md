# SPDX Workbench

SPDX Workbench は、SPDX 3 の JSON-LD を自己完結した HTML へ変換するコマンド `spdx3tohtml` と、その HTML に埋め込むビューワーである。変換後のファイルは、入力データとビューワーを一つのファイルにまとめたものである。ブラウザーでそのファイルを開くと、ネットワークへ接続しなくてもグラフと表と詳細を操作できる。

## 概要

このコマンドが読むのは、`@graph` を配列として持つ SPDX 3 の JSON-LD である。`@graph` の各オブジェクトは、未知の Property と拡張 Profile のキーを残したまま保持する。検証には同梱した SPDX 3.0.1 の JSON Schema を使う。スキーマに合わない箇所があっても、JSON-LD と HTML の保存は続ける。

バージョン 0.1.0 でできる操作は、検索、型による絞り込み、Property の変更、Element の作成、Relationship の追加、オブジェクトの削除、JSON-LD と HTML の再出力である。一括編集、操作の取り消し、SHACL による検証、ライセンス分析、脆弱性分析は、このバージョンの範囲に入っていない。

## インストール

実行には Node.js 22 以上が必要である。依存パッケージを入れたあとで、コマンドと埋め込みアプリをビルドする。

```sh
npm install
npm run build
```

ビルドのあとには `node dist/cli.js` で起動する。`package.json` の `bin` は、コマンド名 `spdx3tohtml` を `dist/cli.js` へ対応させる。パッケージへ含めるファイルは `dist`、`schema`、`README.md`、`LICENSE` である。テスト用の fixture は、このパッケージへ含めない。

## 使い方

入力ファイルを渡すと、拡張子 `.json` または `.jsonld` を `.html` に替えたファイルをカレントディレクトリへ書く。ファイル名を省いた場合は標準入力を読む。このときの出力名は `spdx-workbench.html` になる。

```sh
node dist/cli.js fixtures/example13.spdx3.json
node dist/cli.js fixtures/agl-base-files.spdx.json -o ./base-files.html -t "base-files"
```

`-o -` を付けると、生成した HTML を標準出力へ書く。`--serve` を付けると、その HTML を `127.0.0.1` だけで配信する。配信を始めたあと、URL を 1 行で標準出力へ書く。

ポートは `-p` で指定する。省略した場合のポートは 4173 である。`0` を指定した場合は、空いているポートを使う。`-h` は使い方を表示する。`-v` はバージョン `0.1.0` を表示する。`--serve` と `-o -` は同時に指定できない。

終了コードは、成功が 0、引数の誤りが 1、入力の誤りが 2、出力または配信の失敗が 3 である。入力が JSON でない場合と、`@graph` が配列でない場合は、HTML を作らない。このときは終了コード 2 で終わる。

画面では、ノードのドラッグと、ホイールによる拡大と、背景のドラッグによる表示位置の移動ができる。表の見出しをクリックした場合は、並びが昇順と降順で切り替わる。詳細では文字列と数値と真偽値を入力できる。配列とオブジェクトは JSON として編集する。その JSON が壊れているあいだは、対象の Property を更新しない。

## 開発手順

テストは、Node.js の組み込みランナーが TypeScript を直接実行する形である。`npm test` は実行の前にバンドルを作る。一方で `npm run build` は、そのバンドルに加えて型検査を行う。

```sh
npm test
npm run build
node dist/cli.js fixtures/example13.spdx3.json -o /tmp/example13.html
```

仕様は `docs/spec.md` に書いてある。実装する範囲と、このバージョンで作らない項目は `docs/implementation-plan.md` に書いてある。実データの入手元は `docs/sample-sources.md` に載っている。公式の例は `fixtures/example13.spdx3.json` で、AGL のパッケージ文書は `fixtures/agl-base-files.spdx.json` である。

## ライセンス

このソフトウェアは MIT License で配布する。著作権表示は Copyright (c) 2026 Kazuyoshi Akiyama <akiyama.kazuyoshi.64w@kyoto-u.jp> である。全文は `LICENSE` にある。
