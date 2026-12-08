# 実データサンプルの入手先メモ（ユーザー提供情報）

SPDX 3 の実サンプルは、AGL（Automotive Grade Linux）が公開している Yocto ビルド成果物の中に入っている。fixtures には公式サンプルだけでなく、この実データも検証に使うこと。大きな実データで全 Element / Relationship の保持とラウンドトリップをテストするのに適する。

ただし Yocto 成果物は大きい。テストに重ければ、Element の一部を抽出して小さくした fixture にしてよい（実行環境のメモリ制約のため）。実データの構造（実際の @context、実 Relationship の形）を保ったまま縮小すること。

取得した実データは、AGL master のスナップショット `2026-12-08-b3947` にある qemux86-64 ビルドである。イメージ全体の `agl-ivi-demo-flutter-qemux86-64.spdx.json` は 82,453,412 バイトある。fixture には、同じスナップショットのパッケージ文書を改変せず `fixtures/agl-base-files.spdx.json` として置いた。この文書はオブジェクト 22 個の完全な SPDX 3.0.1 JSON-LD であり、`@context` は `https://spdx.org/rdf/3.0.1/spdx-context.jsonld` である。Relationship の `from` は文字列、`to` は文字列の配列であり、`relationshipType` には `contains` と `hasDeclaredLicense` がある。`LifecycleScopedRelationship` は `scope` が `build` である。拡張は `extension` と、`https://rdf.openembedded.org/spdx/3.0/` で始まるキーに残っている。

取得元は次の URL である。

```text
https://download.automotivelinux.org/AGL/snapshots/master/2026-12-08-b3947/qemux86-64/deploy/spdx/3.0.1/qemux86_64/packages/package-base-files.spdx.json
```
