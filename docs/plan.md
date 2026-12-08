# SPDX 3 JSON-LD 自己完結型ビューワー・エディター企画書

企画名称（仮）：SPDX Workbench
企画区分：SBOM管理・編集支援ツール
対象規格：SPDX 3.x JSON-LD
実行形態：自己完結型HTMLアプリケーション

---

## 1. 企画概要

### 1.1 背景・課題

SPDX 3では、従来のSPDX 2.xと比較してデータモデルが大きく拡張され、RDFを基盤としたグラフ構造によって情報を表現する。

この構造は、ソフトウェアコンポーネント、ファイル、ライセンス、脆弱性、ビルド情報、サプライチェーン情報など、多様な情報間の関係性を表現するうえで有効である。

一方、一般的な表計算ソフトウェアでは、こうしたグラフ構造を直感的に閲覧・編集することが難しい。

表形式に変換して扱う場合も、RelationshipやElement間の参照関係を複数のシートに分割して管理する必要があり、データの整合性維持や再構築に課題が生じる。

### 1.2 企画目的

SPDX 3 JSON-LDを直接読み込み、閲覧・検索・編集・検証・出力までを一貫して実行できるGUIツールを開発する。

本ツールは、表計算ソフトウェアが提供する操作性を備えながら、SPDX 3のグラフ構造を最大限に活用できることを目指す。

特定のサーバーや専用実行環境を必要とせず、単一のHTMLファイルをブラウザで開くだけで利用可能な構成とする。

### 1.3 基本コンセプト

以下の4つを基本方針とする。

1. Graph First：グラフ構造を中心とした情報閲覧・操作。
2. Spreadsheet Like：表計算ソフトウェア相当の検索・絞り込み・ソート・一括編集機能。
3. Native Editing：SPDXのデータモデルを理解したうえでの直接編集。
4. Self-contained：アプリケーションとSBOMデータを単一HTMLに内包し、オフラインで動作。

---

## 2. システム構想

### 2.1 配布・実行形態

単一HTMLファイルにアプリケーションとSPDX JSON-LDを内包する。

```
SPDX-Workbench.html
├── Application
│   ├── HTML
│   ├── CSS
│   ├── JavaScript
│   └── Libraries
│       ├── Graph Visualization
│       ├── JSON-LD Processing
│       ├── SPDX Model Processing
│       └── Validation
└── SPDX Data
    └── application/ld+json
        ├── @context
        └── @graph
```

利用者はHTMLファイルをブラウザで開くだけで、SBOMの閲覧・編集を開始できる。

サーバー、データベース、インストール作業は不要とする。

### 2.2 データ管理方針

* SPDX JSON-LDを正本とする。
* 内部ではElementとRelationshipをグラフとして管理する。
* GUI操作は内部データモデルに反映する。
* 保存時にはSPDX 3 JSON-LDとして再シリアライズする。
* アプリケーションのコードとSBOMデータは論理的に分離する。
* 編集履歴や一時的なUI状態をSPDXデータ本体に混入させない。

### 2.3 画面構成

基本画面は以下の5領域で構成する。

1. Graph View：グラフによる全体構造・関係性の可視化。
2. Table View：表形式による一覧・検索・一括操作。
3. Detail Inspector：選択Elementの詳細情報と編集。
4. Filter / Search：条件指定による対象Elementの抽出。
5. Validation Panel：構造・意味・参照整合性の検証結果。

各ビューは同一のデータモデルを参照し、どの画面から編集しても即座に他の画面へ反映する。

---

## 3. 必須機能

### 3.1 グラフビューワー

本ツールの中心機能。

SPDXのElementをノード、Relationshipをエッジとして表示し、SBOM全体の構造を視覚的に把握できるようにする。

基本機能

* 全Elementのノード表示
* Relationshipのエッジ表示
* ノード・エッジの選択
* ノードの移動
* 拡大・縮小
* パン操作
* ノード名・ID・型による検索
* 選択ノードからの関連要素の追跡
* 隣接ノードの展開・折りたたみ
* 特定ノードを中心とした部分グラフ表示
* 表示対象ノード数・エッジ数の表示
* ノードの種類による色・形状の変更
* Relationshipの種類による線種・色の変更
* 表示レイアウトの切り替え

2.5次元表示

通常の2次元グラフに加え、奥行き方向に意味を持たせた2.5次元表示を実装する。

単純な3D空間への配置ではなく、情報の分類や階層を奥行き方向に表現することで、複雑なグラフの可読性を確保する。

表示方式の候補：

* X/Y軸：Element間の関係性
* Z軸：Elementの分類・Profile・階層
* レイヤー：Software、Package、File、Vulnerabilityなどの分類
* クラスター：同一Packageや関連グループの集合
* 奥行き方向の移動：レイヤー間の切り替え

レイヤーを横断するRelationshipも表示し、情報の関連性を失わないようにする。

表示モード

| モード | 用途 |
|---|---|
| Force-directed | 関係性の全体俯瞰 |
| Hierarchical | 階層・依存関係の確認 |
| Radial | 特定Elementを中心とした探索 |
| Cluster | Packageや分類単位でのグルーピング |
| Layered 2.5D | 分類・階層を奥行きで表現 |
| Relationship Map | 特定のRelationshipに着目した表示 |

### 3.2 テーブルビューワー

Excelなどの表計算ソフトウェアで一般的に利用される操作を提供する。

一覧表示

* Element一覧
* Package一覧
* File一覧
* Relationship一覧
* License一覧
* Vulnerability一覧
* Agent一覧
* Profile・Element Type別の一覧
* 任意のElement集合の一覧

表示操作

* 列の表示・非表示
* 列順序の変更
* 列幅の変更
* ソート
* 複数条件によるソート
* フィルター
* 複数列への同時フィルター
* グルーピング
* グループ単位の折りたたみ
* 列固定
* 行選択
* 複数行選択
* コピー＆ペースト
* CSV出力
* 表示内容のエクスポート

フィルター条件

以下の条件を組み合わせて抽出できるようにする。

* Element Type
* spdxId
* 名前
* バージョン
* ライセンス
* Supplier
* Originator
* Relationship Type
* External Identifier
* External Reference
* 作成日時
* 任意のProperty
* 特定Elementとの関連性
* Propertyの有無
* 値の一致・部分一致
* 値の大小・範囲

AND / ORによる複合条件に対応する。

一括操作

複数Elementを選択し、共通Propertyの一括編集を可能にする。

* Propertyの一括変更
* Propertyの一括追加
* Propertyの一括削除
* Relationshipの一括追加
* Relationshipの一括削除
* Elementの一括削除
* Elementの一括分類
* 選択Elementのみのエクスポート

### 3.3 Element詳細表示・編集

選択したElementのPropertyを詳細表示する。

基本機能

* Element Typeの表示
* spdxIdの表示
* 全Propertyの表示
* Propertyの追加・変更・削除
* 値の型に応じた編集UI
* External Identifierの編集
* External Referenceの編集
* Annotationの編集
* 関連Elementの一覧表示
* Relationshipの一覧表示
* 関連Elementへのジャンプ

Property編集

Propertyのデータ型に応じて編集UIを切り替える。

| データ型 | 編集UI |
|---|---|
| String | テキスト入力 |
| Boolean | チェックボックス |
| Integer / Number | 数値入力 |
| DateTime | 日時入力 |
| Enumeration | 選択リスト |
| Element Reference | Element検索・選択 |
| Array | 複数項目編集 |
| Complex Object | 専用編集フォーム |

未知のPropertyや拡張ProfileのPropertyについても、定義情報を参照して可能な限り汎用的に編集できる構造とする。

### 3.4 Elementの新規作成・削除

既存Elementの編集だけでなく、新しいElementを作成できるようにする。

新規作成

* Element Typeの選択
* 対応するProperty入力フォームの生成
* spdxIdの生成
* 必須Propertyのチェック
* 任意Propertyの追加
* 作成時の参照先選択
* 作成直後の詳細表示

作成支援

* 既存Elementの複製
* テンプレートからの作成
* Package情報の雛形作成
* File情報の雛形作成
* License情報の雛形作成
* Relationshipの同時作成

削除

* 単一Elementの削除
* 複数Elementの削除
* 参照元・参照先の確認
* 削除によって影響を受けるRelationshipの確認
* 削除前の確認ダイアログ
* Undoによる復元

参照されているElementの削除については、関連するRelationshipの扱いを利用者に明示する。

### 3.5 Relationship編集

SPDX 3のグラフ構造を扱うための重要機能。

基本操作

* Relationshipの新規作成
* Relationshipの編集
* Relationshipの削除
* from / toの変更
* Relationship Typeの選択
* 関連Propertyの編集
* 複数のto Elementを持つRelationshipへの対応

グラフからの操作

* ノード間のドラッグ操作によるRelationship作成
* Relationship Typeの選択
* 既存Relationshipの選択・編集
* エッジ削除
* 接続先Elementの変更
* 複数ノード間のRelationship一括作成

Relationshipは単なる線ではなく独立したSPDX Elementとして管理し、Relationship自身のPropertyや識別子も編集可能とする。

---

## 4. 検索・探索機能

### 4.1 全文検索

* Element名検索
* spdxId検索
* Property値検索
* 部分一致検索
* 複数キーワード検索
* 大文字・小文字の区別
* 正規表現検索
* 検索結果からのElementジャンプ

### 4.2 グラフ探索

* 指定Elementからの隣接ノード探索
* N-hop検索
* 特定Relationship Typeに限定した探索
* 指定Elementへの到達可能性検索
* 特定Elementに関連する全Elementの抽出
* 依存関係の逆引き
* 関連性のない孤立ノードの抽出
* 指定条件を満たす部分グラフの抽出

### 4.3 保存可能な検索条件

検索・フィルター条件を保存し、再利用可能にする。

例：

* 特定ライセンスを持つPackage
* 脆弱性が関連付けられたPackage
* Supplier情報が未設定のPackage
* External Referenceが不足しているElement
* 特定Packageに関連する全File
* 特定Relationshipを持つElement

---

## 5. データ品質・検証機能

編集ツールとして、SPDX 3の仕様に準拠したデータ品質管理を実現する。

### 5.1 構造検証

* JSON構文検証
* JSON Schema検証
* 必須Propertyの確認
* Propertyの型検証
* Enumerationの値検証
* SPDX JSON-LDシリアライズ規則の検証

### 5.2 意味検証

* SHACLによる検証
* Property間の整合性確認
* Element TypeとPropertyの適合性確認
* Relationshipの妥当性確認
* 必須参照の確認
* Profileに関する制約の確認

### 5.3 参照整合性検証

* 重複spdxIdの検出
* 存在しないElementへの参照検出
* 不正なRelationshipの検出
* 孤立Elementの検出
* 循環参照の検出・可視化
* 不完全なPropertyの検出

### 5.4 検証結果の表示

エラー・警告・情報の3段階で分類する。

検証結果から対象Elementに直接ジャンプできるようにする。

---

## 6. 編集履歴・差分管理

### 6.1 Undo / Redo

* 操作単位のUndo
* 操作単位のRedo
* 複数操作の連続復元
* 編集前状態への復元

### 6.2 変更履歴

* 変更Elementの記録
* 変更Propertyの記録
* 変更前後の値の表示
* 新規作成Elementの記録
* 削除Elementの記録
* Relationship変更の記録

### 6.3 差分表示

2つのSPDXファイルを比較し、差分を表示する。

* Elementの追加
* Elementの削除
* Propertyの変更
* Relationshipの追加・削除
* Relationship Propertyの変更
* 全体構造の差分

差分結果はグラフとテーブルの双方で表示できるようにする。

---

## 7. インポート・エクスポート

### 7.1 インポート

* SPDX 3 JSON-LD
* 自己完結型HTML
* CSV
* XLSX（将来拡張）

CSV / XLSXは正本としてではなく、既存業務データの取り込みや部分的な編集・連携に利用する。

### 7.2 エクスポート

* SPDX 3 JSON-LD
* 自己完結型HTML
* CSV
* XLSX
* グラフ画像（PNG / SVG）
* 検証レポート

### 7.3 保存時の処理

保存時に以下を実行する。

1. 内部データモデルの整合性確認
2. SPDX JSON-LD形式への変換
3. JSON Schema検証
4. SHACL検証
5. エクスポート
6. 必要に応じてHTMLへの再内包

SPDX JSON-LD単体とアプリケーション付きHTMLの双方を出力可能にする。

---

## 8. 追加すると有用な機能

以下は基本機能に加えて、運用上の利便性を高める拡張機能である。

### 8.1 グラフ分析

* ノードの次数によるランキング
* 中心性の可視化
* 特定ノードへの影響範囲の表示
* 依存関係の深さの表示
* クラスターの自動検出
* Relationshipの密度表示
* 孤立ノードの自動検出

### 8.2 ライセンス分析

* Packageごとのライセンス一覧
* ライセンス別の集計
* 複数ライセンスの比較
* ライセンス情報の不足検出
* License Expressionの表示・編集
* License Listとの照合

### 8.3 脆弱性分析

* VulnerabilityとPackageの関連表示
* 脆弱性情報の一覧
* 脆弱性の影響範囲の可視化
* VEX関連情報の確認
* 未評価Elementの抽出
* Vulnerability情報の差分表示

### 8.4 データ補完支援

* 未入力Propertyの検出
* Property入力候補の提示
* 類似Elementの検索
* 既存情報からの入力補助
* External Referenceの確認
* 重複Element候補の提示

### 8.5 AI連携

将来的にはAIによるデータ補完・解析支援を検討する。

* 不足情報の推定
* Relationship候補の提示
* ライセンス情報の分類支援
* 重複Elementの検出
* 不自然なデータ構造の検出
* 検証エラーの説明
* 編集内容の自然言語による指示

AIによる変更は自動確定せず、利用者の確認・承認を経て反映する。

### 8.6 業務連携

* SBOMのレビュー・承認
* コメント・Annotationの追加
* 編集差分のレビュー
* 外部SBOMとの比較
* Gitリポジトリとの連携
* CI/CDでの検証
* SBOM生成ツールとの連携

---

## 9. システムアーキテクチャ

### 9.1 基本構成

```
┌──────────────────────────────────┐
│         Self-contained HTML      │
│                                  │
│  ┌────────────────────────────┐  │
│  │       Presentation Layer   │  │
│  │ Graph / Table / Inspector  │  │
│  │ Search / Filter / Dialog   │  │
│  └──────────────┬─────────────┘  │
│                 │                │
│  ┌──────────────▼─────────────┐  │
│  │       Application Layer    │  │
│  │ Element Manager            │  │
│  │ Relationship Manager       │  │
│  │ Query / Filter Engine      │  │
│  │ Edit History               │  │
│  │ Validation Controller      │  │
│  └──────────────┬─────────────┘  │
│                 │                │
│  ┌──────────────▼─────────────┐  │
│  │        Data Layer          │  │
│  │ SPDX Graph Model           │  │
│  │ JSON-LD Parser             │  │
│  │ JSON-LD Serializer         │  │
│  │ SPDX Model Metadata        │  │
│  └──────────────┬─────────────┘  │
│                 │                │
│  ┌──────────────▼─────────────┐  │
│  │        SPDX Data           │  │
│  │ @context / @graph          │  │
│  └────────────────────────────┘  │
└──────────────────────────────────┘
```

### 9.2 技術選定候補

| 領域 | 技術候補 |
|---|---|
| UI | HTML / CSS / JavaScript |
| グラフ描画 | Cytoscape.js |
| 2.5D表示 | Three.js等 |
| テーブル | Tabulator等 |
| JSON-LD処理 | jsonld.js |
| JSON Schema | Ajv |
| RDF処理 | RDF/JS対応ライブラリ |
| SHACL | SHACL対応検証エンジン |

データ管理：JavaScript内部グラフモデル

特定の技術に依存しないよう、各機能をモジュール化する。

### 9.3 内部データモデル

JSON-LDを直接UIから書き換えるのではなく、内部グラフモデルを介して操作する。

* ElementをIDで管理する。
* Relationshipを独立したElementとして管理する。
* Propertyの型情報を保持する。
* Element間の参照関係をインデックス化する。
* UIからの変更はCommandとして処理する。
* 保存時に正規のSPDX JSON-LDへ変換する。

これにより、表示形式とデータ構造の独立性を維持する。

### 9.4 セキュリティ・オフライン動作

* 外部サーバーへの接続を必須としない。
* JavaScriptライブラリをHTMLに同梱する。
* 読み込んだSBOMの文字列をHTMLとして実行しない。
* SBOMデータを信頼できない入力として扱う。
* 外部参照先への自動アクセスを行わない。
* データのローカル保存を基本とする。
* HTMLアプリケーションのコードとSBOMデータを明確に分離する。

---

## 10. 開発優先度

すべての機能を一度に実装するのではなく、段階的に開発する。

Phase 1：基本ビューワー

* SPDX 3 JSON-LDの読み込み
* Element / Relationshipの内部モデル化
* グラフ表示
* テーブル表示
* Element詳細表示
* 検索・フィルター
* 自己完結型HTML出力

Phase 2：編集機能

* Property編集
* Element追加・削除
* Relationship追加・削除
* 一括編集
* Undo / Redo
* JSON-LD再出力

Phase 3：高度な探索・検証

* 2.5Dグラフ表示
* 複合フィルター
* グラフ探索
* JSON Schema検証
* SHACL検証
* 参照整合性検証
* 差分比較

Phase 4：業務支援機能

* CSV / XLSX連携
* ライセンス分析
* 脆弱性分析
* Annotation・レビュー
* AIによるデータ補完
* CI/CD連携

---

## 11. 受け入れ基準

最低限、以下を満たすことを初期リリースの受け入れ条件とする。

1. SPDX 3 JSON-LDを読み込める。
2. 読み込んだ全ElementとRelationshipを保持できる。
3. グラフとテーブルの両方でデータを閲覧できる。
4. 任意のElementを検索・絞り込みできる。
5. ElementのPropertyを変更できる。
6. 新しいElementを作成できる。
7. Relationshipを追加・削除できる。
8. 編集結果をSPDX 3 JSON-LDとして出力できる。
9. 出力データのJSON Schema検証ができる。
10. 単一HTMLファイルでオフライン動作できる。

さらに、編集していないElementや未知の拡張Propertyを不必要に破壊しないことを重要な品質条件とする。

---

## 12. 期待効果

利用者側

* SBOMの内容を直感的に把握できる。
* 複雑なRelationshipを視覚的に追跡できる。
* 表計算ソフトウェアに依存せずにデータを編集できる。
* データの不整合を編集時に発見できる。
* 専用サーバーや開発環境なしで利用できる。

開発・運用側

* SPDX 3 JSON-LDを正本として維持できる。
* 表形式への変換・再構築処理を削減できる。
* データ構造とGUIを独立して拡張できる。
* 将来的なAI連携や自動化に対応しやすい。
* SBOMの生成・編集・検証・レビューを統合する基盤として発展できる。

---

## 13. 企画のまとめ

本企画は、SPDX 3 JSON-LDを単に表示するツールではない。

グラフ構造を中心としたデータモデルを、利用者が直感的に理解・操作できる形に変換するためのワークベンチである。

表計算ソフトウェアが提供する一覧性、検索性、編集性を実現するとともに、グラフ構造の可視化やRelationshipの直接編集など、表計算ソフトウェアでは実現が困難な機能を提供する。

また、単一HTMLファイルで完結する構成により、配布・利用・運用の負担を抑える。

最終的には、SPDX 3を専門知識のある開発者だけが扱えるデータ形式から、誰もが閲覧・編集・検証できる実用的な情報基盤へと変えることを目指す。
