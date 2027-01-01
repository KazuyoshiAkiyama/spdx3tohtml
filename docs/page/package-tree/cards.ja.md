# パッケージツリーのカードが束ねるもの

[English](cards.md)

パッケージツリーのカードは、同じ処理で作成されたパッケージと、それを作成したレシピ、Build、ソースを1枚にまとめたものである。SBOM は、1つの製品を多くの要素に分けて記述することが多い。これらを1枚にまとめると、ツリーの線は、ある製品がほかのどの製品を必要とするかだけを示す。

何を束ねるかは、文書に書かれた関係と、パッケージの用途で決まる。ただし、[名前またはパッケージ URL で判断する場合](#名前またはパッケージ-url-で関連付ける場合)もあり、ページはその要素を破線の枠で示す。以下の図では、タイトルの付いた枠が1枚のカードであり、矢印の文字が関係の種類である。

![libaurora-crypto のカード。インストールされる3つのパッケージ、レシピ、Build、ソースが詳細パネルに並ぶ](images/card.ja.png)

*Yocto 風サンプルの `libaurora-crypto` のカード。1つのレシピが3つのパッケージを生成したため、詳細パネルの「インストール」に3つが並ぶ。*

## 早見表

| 文書の記述 | 結果 |
| --- | --- |
| 1つの Build が複数のパッケージを `hasOutput` に持つ | [1枚のカード](#1つの-build-またはレシピから作成されたパッケージ) |
| 1つのレシピが複数のパッケージを `generates` で生成する | [1枚のカード](#1つの-build-またはレシピから作成されたパッケージ) |
| ソースのパッケージが製品を `generates` で生成する | [1枚のカード](#製品とそのソース) |
| ソースのパッケージが製品に対して `packagedBy` の関係を持つ | [1枚のカード](#製品とそのソース) |
| パッケージが別のパッケージを `hasVariant` に持つ | [1枚のカード](#パッケージのバリアント) |
| Build がソースやパッチを `hasInput` に持つ | [カードの「ソース」に表示される](#製品とそのソース) |
| パッケージがファイルを `hasDistributionArtifact` に持つ | [カードの「配布物」に表示される](#配布用のファイル) |
| Build がパッケージの中のファイルだけを `hasOutput` に持つ | [Build はカードに表示されない](#パッケージの中のファイルを作成した-build) |
| 2つのパッケージの名前が同じで、関係が無い | [2枚のカード](#名前が同じだけの場合) |
| パッケージが別のパッケージに依存する | [線で接続された2枚のカード](#依存と内容物) |
| パッケージが別のパッケージを `contains` に持つ | [2枚のカード](#依存と内容物) |
| パッケージが、文書にない ID に依存する | [注記の付いた別のカード](#文書にない依存先) |
| `ancestorOf`、`descendantOf`、`copiedTo`、`patchedBy`、`hasRequirement`、`other` | [線の無い2枚のカード](#ツリーが読まない関係) |

## 束ねるもの

### 1つの Build またはレシピから作成されたパッケージ

同じ Build の `hasOutput` にあるパッケージと、同じレシピが `generates` で生成したパッケージは、1枚のカードになる。レシピとは、Yocto の SBOM にあるような、用途が `specification` のパッケージである。

```mermaid
flowchart LR
  subgraph card["カード: zlib"]
    recipe["zlib<br>specification"] -- generates --> lib["zlib<br>install"]
    recipe -- generates --> dev["zlib-dev<br>install"]
    build(["Build zlib:do_package"]) -- hasOutput --> lib
    build -- hasOutput --> dev
  end
```

このカードは、`zlib` と `zlib-dev` を「インストール」に、レシピと Build を「ビルド」に表示する。1つのパッケージを2つの Build または2つのレシピが作成した場合は、それらが作成したすべてのパッケージが1枚のカードになる。

### 製品とそのソース

Build の `hasInput` にあるものは「ソース」に表示される。製品に対して `packagedBy` の関係を持つパッケージと、製品を `generates` で生成した用途 `source` のパッケージも、同じ欄に表示される。一方、製品を `generates` で生成したパッケージの用途が `source` でない場合、そのパッケージは「ビルド」に表示される。詳細パネルは、ソースをソースコード、パッチ、その他に分けて表示する。

```mermaid
flowchart LR
  subgraph card["カード: app"]
    src["app-src<br>source"] -- generates --> app["app<br>application"]
    build(["Build"]) -- hasOutput --> app
    build -- hasInput --> src
    build -- hasInput --> patch["fix.patch<br>patch"]
  end
```

2つの Build が1つのアーカイブを使用することがあるため、同じソースが2枚のカードに現れる場合がある。ただし、入力そのものが製品である場合はソースとして扱わない。Build の出力であるか、用途が `install` である入力がこれにあたり、パッケージであれば自分のカードを持つ。

ほかのパッケージが依存するソースやレシピは、製品のカードのリストに残ったまま、自分のカードも持つ。

### パッケージのバリアント

パッケージとそのバリアントは、1枚のカードになる。カードの名前、バージョン、詳細には、`hasVariant` の `from` にあるパッケージの値を使用する。

```mermaid
flowchart LR
  subgraph card["カード: ring 0.17.2"]
    up["ring<br>バージョン 0.17.2"] -- hasVariant --> src["ring<br>バージョン CP4A.261205.010"]
  end
```

Android の SBOM には、このような組がある。この規則により、カードには Android のビルド番号ではなく、元のプロジェクトのバージョンが表示される。

### 配布用のファイル

`hasDistributionArtifact` のファイルは「配布物」に、そのファイルを作成した Build は「ビルド」に表示される。

```mermaid
flowchart LR
  subgraph card["カード: app"]
    app["app"] -- hasDistributionArtifact --> tar[/"app.tar.gz"/]
    build(["Build pack"]) -- hasOutput --> tar
  end
```

### 名前またはパッケージ URL で関連付ける場合

レシピや Build とパッケージとの関係が書かれていない文書もある。その場合、ページは次の条件を満たすときだけ両者を同じカードに表示し、名前またはパッケージ URL で関連付けた要素を破線の枠で示す。

- 作成元のレシピも Build も文書に無いパッケージに対して、名前とバージョンが同じレシピが1つだけある。そのようなレシピが無い場合は、パッケージ URL が同じ1つだけのレシピを使用する。`generates` で別のパッケージを生成したレシピと、パッケージ URL が異なるレシピは、候補にならない。
- ほかの要素に依存する Build、またはほかの要素が依存する Build に対して、名前のコロンより前の部分と同じ名前のレシピが1つだけある。例えば、`zlib:do_compile` には `zlib` という名前のレシピが対応する。

```mermaid
flowchart LR
  subgraph card["カード: ring 1.0"]
    pkg["ring 1.0<br>install"] -. "名前とバージョンが同じ" .- recipe["ring 1.0<br>specification"]
  end
```

候補のレシピが2つある場合は、どちらが正しいかを判断できないため、どちらとも関連付けない。一方、1つのレシピに複数のパッケージが一致する場合は、そのすべてが同じカードになる。

## 束ねないもの

### 名前が同じだけの場合

名前とバージョンが同じ2つのパッケージも、両者を関連付ける関係やレシピが無ければ2枚のカードになる。これらは、異なるプロセッサー向けにビルドされたものなど、別の製品である可能性があり、同じ製品に属することが文書に書かれていないためである。

```mermaid
flowchart LR
  subgraph one["カード: ring 1.0"]
    a["ring 1.0"]
  end
  subgraph two["カード: ring 1.0"]
    b["ring 1.0"]
  end
```

1枚にするには、SBOM の作成者が `hasVariant` などの関係か、両方を作成した Build またはレシピを文書に追加する必要がある。

### 依存と内容物

依存は2枚のカードをツリーの線で接続するが、1枚には統合しない。依存として扱う種類は、`dependsOn`、`hasStaticLink`、`hasDynamicLink`、`hasPrerequisite`、`hasOptionalDependency`、`hasProvidedDependency`、`hasOptionalComponent`、`trainedOn`、パッケージを指す `usesTool`、AIモデルかデータセットを指す `hasDataFile`、および2つのデータセットの間の `hasInput` である。ログのようなほかの要素を指す `hasDataFile` と、要求の文書を指す `hasRequirement` は、依存として扱わない。ファイル間のリンクは、そのファイルを持つパッケージ間の依存として数える。

```mermaid
flowchart TB
  subgraph one["カード: app"]
    app["app"] -- contains --> bin[/"app.bin"/]
  end
  subgraph two["カード: lib"]
    lib["lib"] -- contains --> a[/"lib.a"/]
  end
  bin -- hasStaticLink --> a
```

この例では、`lib` がツリーで `app` の下に表示される。`contains` もパッケージを束ねない。ただし、イメージが含むパッケージのように、文書のルート要素が含むものは、ルートのカードの下に表示される。

製品に入らない依存には、「ビルド時のみ」や「テスト時のみ」のような注記が表示される。スコープが `build`、`development`、`test`、`design` の依存と、スコープの無い `usesTool` と、レシピや Build から始まるスコープの無い依存がこれにあたる。ただし、`hasStaticLink`、`hasDynamicLink`、`generates` には、スコープにかかわらず注記が表示されない。リンクされたコードと製品のソースは、製品に含まれるためである。ほかのレシピや Build が必要とする `m4-native` のようなレシピや Build は、インストールされるパッケージが無くても自分のカードを持つ。

### ツリーが読まない関係

ツリーは、ほかの種類の関係を読まない。そのため、2つのパッケージは別々のカードのままであり、線でも接続されない。例えば、`ancestorOf`、`descendantOf`、`copiedTo`、`expandsTo`、`patchedBy`、`hasSpecification`、`hasRequirement`、パッケージ以外を指す `usesTool`、`other` がこれにあたる。これらの関係は、パッケージの詳細とグラフで確認できる。

### 前の段階の Build の入力

「ソース」に表示されるのは、カードのパッケージを作成した Build の入力だけである。さらに前の Build の入力は表示されない。また、別の Build が作成したものはソースとして扱わない。

```mermaid
flowchart TB
  subgraph one["カード: app"]
    link(["Build link"]) -- hasOutput --> app["app"]
  end
  subgraph two["カード: app-core"]
    compile(["Build compile"]) -- hasOutput --> core["app-core"]
    compile -- hasInput --> tar["app.tar.gz"]
  end
  link -- hasInput --> core
```

`app.tar.gz` は `app-core` のソースであり、カード `app` にはどちらも表示されない。`app-core` がパッケージではなくファイルである場合、`app-core` はどのカードにも表示されない。

### パッケージの中のファイルを作成した Build

Build がカードに表示されるのは、その出力がカードのパッケージか配布用のファイルである場合である。出力がパッケージの中のファイルだけである場合は、Build もその入力もカードに表示されない。

```mermaid
flowchart LR
  subgraph one["カード: app"]
    app["app"] -- contains --> bin[/"app.bin"/]
  end
  build(["Build"]) -- hasOutput --> bin
  build -- hasInput --> src["app-src"]
```

Build とソースをカードに表示するには、SBOM の作成者が、Build の `hasOutput` にパッケージも追加する必要がある。

### 文書にない依存先

関係は、文書のどの要素も持たない ID を指すことがある。例えば、製品のほかの部分が別の SBOM に記録されている場合や、ツールが要素を出力しなかった場合である。この場合、ツリーは欠けているパッケージの位置に仮のカードを表示する。このカードは ID を名前とし、点線の枠と「この文書の外」という注記を持つ。

- ツリーと、パッケージの表の**依存数**の列は、このカードを依存先として数える。グラフは、関係の隣に ID を表示する。
- 詳細には、このカードを必要とするものだけを表示する。ほかの情報は文書から分からないためである。
- この ID に対する脆弱性の判断があっても、カードに色は付かない。この判断は、**カードにない脆弱性**の件数に含まれる。
- 仮のカードは要素ではないため、**JSON-LD をエクスポート**と **HTML をエクスポート**は、仮のカードを出力しない。編集モードで**この ID のパッケージを作成**を選択すると、その ID を持つパッケージが文書に追加される。それ以降は通常のカードになり、編集して保存できる。
- `NoneElement` と `NoAssertionElement` はカードにならない。これらは、依存が無いこと、または依存が不明であることを示す。

### カードを持たない要素

- **ファイル**はカードにならない。詳細パネルが、カードのパッケージごとに、そのパッケージが含むファイルと生成したファイルのリストを表示する。
- **何にも使用されないレシピ**は、ルート要素である場合を除いて表示されない。その詳細には、どのカードにもないことが表示される。
- **文書の外にある要素**は、[ほかのものが依存する場合](#文書にない依存先)にだけカードになる。

## カードが期待と異なる場合

| 表示 | 確認すること |
| --- | --- |
| 1つの製品が2枚のカードになる | `hasVariant`、`generates`、`hasOutput` が欠けていないか。名前が同じだけでは束ねない。 |
| 1枚のカードにパッケージが多すぎる | 出力の多い Build やレシピが無いか。1つのパッケージを2つの Build やレシピが作成していないか。 |
| 製品にソースが無い | Build に `hasInput` があるか。ソースが前の段階の Build の入力になっていないか。Build の出力がパッケージの中のファイルだけになっていないか。 |
| 「インストール」が空である | ほかの要素が必要とするレシピや Build であり、作成したパッケージが文書に無いのではないか。 |
| 「ツリーにないパッケージ」に表示される | 文書のルート要素から、依存または `contains` をたどって到達できるか。 |
