# MV（Model Viewer）3Dモデル作製手順書

「MV で◯◯を作って」「◯◯の別AI版を作って」と依頼された時に、AI が参照する作製・登録・検証の手順書である。

## 1. `Created by`（作製AIモデル名）の記載ルール

- 3Dモデルを新規作製、または既存モデルの別AI版を追加する時は、**実際にその3Dモデルを作製した AI モデルの名称**を `author`（MV 上の表示名 `Created by`）に設定する。
- 許可される AI モデル名の一覧は [src/buildings/authors.ts](../src/buildings/authors.ts) の `AUTHORS`（型 `Author`）で管理する。
  - 使用している AI モデルが `AUTHORS` に含まれていれば、その表記を厳密に使う。
  - 含まれていない新しい AI モデルで作製した場合は、`AUTHORS` に正式名称を追記してから使用する（表記揺れを防ぐため）。
- `author` を省略すると `DEFAULT_AUTHOR`（`"Codex GPT-6.1 Sol"`）として扱われるため、別の AI モデルが作製した場合は**絶対に省略しない**。
- バリアント ID は [src/buildings/modelVariants.ts](../src/buildings/modelVariants.ts) の `variantId(family, level, author, edition?)` で生成する（例: `medieval.village-house.longhouse@high#gemini-4-neon`）。

## 2. 他AIモデル版が存在する対象を作る時の原則

- **登録方法と選択メニューは既存を踏襲する**: 品質ティア（`low` / `high` 等）や `presentation`（地域・寸法・向き等のプルダウン）、`seasons`、`appearances` など、MV 上の選択メニューと登録構造は既存モデルに合わせる（ただし `Assembly part` の区切り方は §3 のとおり必ずしも踏襲しなくてよい）。
- **形状と構造は独自に設計する**: 他の AI モデルが `Created by` に設定されている3Dモデルの実装コード（ジオメトリ構築・寸法比率・パーツ配置など）は**参照・模倣しない**。対象物の設計書・史料・建築的または構造的要件から、作製する AI 自身の判断で独自の見た目と構造を組み立てる（独自に設計した結果として似ることは問題ないが、他AIの実装を少し変えるだけの改変は禁止）。

## 3. 部品の再利用と `Assembly part` の区切り方

- **汎用部品は個別モデルを再利用する**: 木箱（`container.crate-closed` 等）や樽（`container.barrel-closed` 等）のように複数の施設や情景で繰り返し登場する小物は、個別のモデルとして作製し、他のモデルから再利用する。重複作製を減らせるだけでなく、個別モデルの精度を上げた際に参照元すべての見た目も自動的に向上する。既存バリアントを再利用した場合は、`ModelVariant` や `ModelPartDefinition`（[src/buildings/modelPartTypes.ts](../src/buildings/modelPartTypes.ts)）の `basedOn` に参照先バリアント ID を記録する。
- **用途・種別ごとの共通化と専用化の判断**: 大砲のように、単体モデル化すれば軍艦（例: HMS Victory）だけでなく星形要塞の城壁・稜堡などへ転用できる部品は再利用を検討する価値がある。一方で、現実の装備や構造物には用途・時代・形式ごとに形状が大きく異なる種類も多いため、実態に合わない無理な共通化はせず、必要に応じて専用モデルとする。
- **先行 AI の `Assembly part` に縛られない**: MV のパーツ表示（`Assembly part`、`ModelPartFactory` / `parts`）における先行 AI モデルの区切り方は、必ずしも最適とは限らない（例: 複数の大砲を 1 つの `armament` としてまとめている等）。後発の AI モデルが同種の 3D モデル（別 AI 版）を作製する時は、先行モデルが設定した `Assembly part` の粒度や構成を無理に踏襲する必要はなく、自身の構造設計と再利用性に最も適した区切り方を独自に採用してよい。

## 4. 3Dモデルの技術規約

- **戻り値**: `CityStructureMeshes`（`group: THREE.Group`, `pickables: THREE.Mesh[]`, `dispose(): void`、[src/city3d/three/structureMeshes.ts](../src/city3d/three/structureMeshes.ts)）を返す。`dispose()` では作成したすべての `BufferGeometry` と `Material` を解放し、呼び出し間で可変メッシュを共有しない。
- **単位と座標系**（[src/buildings/placementContract.ts](../src/buildings/placementContract.ts)・[src/buildings/meshProjection.ts](../src/buildings/meshProjection.ts)）:
  - 単位はメートル（`1 = 1 m`）。
  - `+Y` が上、`Y = 0` を地面とする（接地する構造物は `min.y === 0` に揃える）。
  - 通り向き建物などの正面は原則 `+Z`（MV の `Front elevation` は `normal.z > 0` の面、`Top view` は `normal.y > 0` の面を投影する）。
  - `+X` が右、`-X` が左。
- **法線と面の向き**:
  - すべての三角形は外向き法線（反時計回り / CCW）で構成し、屋根や板状の部材も裏面が透けないよう厚みのある立体にする。
  - 法線ベクトルに `NaN` や無限大が出ないようにする。
- **マテリアル**:
  - `THREE.MeshLambertMaterial`（単色または `vertexColors: true`）を使う。MV の 2D 投影（`meshProjection`）は `MeshLambertMaterial` の `color` と頂点カラーを参照する。
  - 共通の簡易ビルダーとして [src/buildings/medieval/modelKit.ts](../src/buildings/medieval/modelKit.ts) の `ModelKit` を使うか、色別バッチング等を行う独自の `BufferGeometry` ビルダーを使ってよい。
- **品質ティア（`low` / `high` 等）**:
  - `low` は CE の多数配置や遠景表示に耐える軽量なポリゴン数でシルエットと主要構成を表現する。
  - `high` は `low` の外形・主要構成を維持しつつ、細部の構造・建具・装飾・付帯物を追加する。
- **識別子の互換性**:
  - 既存のモデル ID や CE 保存データ用の識別子（`bvModel`、`bv-facility:` 等）は改名しない。
  - ソースコード中のコメントや識別子は英語で書く（多言語化ファイルを除く）。
- **建材・内装資材の算定**:
  - 建物・施設・城郭部品の 3D モデルを作製する時は、描画軽量化で省略される内部構造（各階の床・階段・小屋組・基礎など）も含めた建材の**物理量**（`structure`）と、家具・工具などの内装用資材（`furnishings`）を、3D 実装前の構造調査の段階で算定する。手順・仕分け基準・物理量フィールドは [docs/model-viewer-materials-guide.md](model-viewer-materials-guide.md) に従う。

## 5. 登録手順

### ケース A: 既存モデルに別AI版（`Created by` バリアント）を追加する場合

1. **モデル生成モジュールを新規作成する**
   - 例: `src/buildings/medieval/<author><ModelName>.ts`（船舶なら `src/buildings/ships/` など既存配置に合わせる）。
   - `export const <NAME>_AUTHOR: Author = "<AIモデル名>";` と生成関数を定義する。
2. **既存のモデル定義ファイルにバリアントを追加する**
   - `src/buildings/medieval/<NN>-<group>Models.ts`（または該当カテゴリの `*Variants.ts` と [src/model-viewer/studies/](../src/model-viewer/studies/) の種類ごとのファイル。船なら `ships/`、作者ごとの表示は `authors.register()` で登録する）で、`variants` 配列に `variantId(family, level, AUTHOR)` を持つエントリを追加する。
   - 既存モデルに `presentation`（選択メニュー）や `seasons`・`appearances` がある場合は、`applies(variantId)` が新バリアントでも `true` を返すようにし、`create(variantId, values)` でバリアント ID に応じて新しい生成関数へ振り分ける。
3. **CE の採用設定（`CE_ADOPTION`）を更新する**
   - [src/city3d/adoption.ts](../src/city3d/adoption.ts) の `CE_ADOPTION` は、同一 `family`・`level` に競合する複数バリアントが存在する時に採用先を 1 つ指定する仕組みである。未登録のまま複数バリアントにすると `adopt()` が例外を投げる。
   - ユーザーから「CE でもこのモデルを採用する」と明示されていない限り、既存の採用バリアントを維持するエントリを `CE_ADOPTION` に追加し、新バリアントは MV 比較用として登録する。

### ケース B: 新しいモデル（新 ID / 新タスク）を追加する場合

1. **モデル生成モジュールと定義ファイルを作成する**
   - 中世建物・設備・小物系は `src/buildings/medieval/<NN>-<name>Models.ts` を追加し、`MedievalModel[]` として `export const models` を公開する（[src/model-viewer/studies/medieval/medievalModels.ts](../src/model-viewer/studies/medieval/medievalModels.ts) が自動読込する）。
   - `id`, `task`, `author`, `name`, `size`, `note`, `create`, `variants`（必要に応じ `presentation`, `placementEnvelope`, `facets`、建築・施設モデルの場合は `materials`）を設定する。
2. **バリアント一覧へ登録する**
   - 中世系は [src/buildings/medieval/medievalVariants.ts](../src/buildings/medieval/medievalVariants.ts) の `MEDIEVAL_VARIANTS` に追加する（他カテゴリは対応する `*Variants.ts` を経由して [src/buildings/variants.ts](../src/buildings/variants.ts) へ登録する）。
3. **カタログ絞り込み属性（`ModelFacets`）を登録する**
   - [src/buildings/catalogueFacets.ts](../src/buildings/catalogueFacets.ts)（またはモデル定義の `facets`）に `kind`, `periods`, `regions`, `uses` を設定する。未設定だと `catalogueFacets.test.ts` が失敗する。
4. **Wikipedia リンクを登録する（該当記事がある場合）**
   - [src/model-viewer/wikipedia.ts](../src/model-viewer/wikipedia.ts) に英語 Wikipedia 記事名を追加する。

## 6. 検証チェックリスト

作業完了前に以下を確認する。

1. **単体テストの追加と実行**
   - モデル自身のテストを追加し、以下を検証する:
     - 全プロファイル・品質ティアでの接地（`min.y` が `0` 付近）と妥当な外形寸法。
     - `high` の三角形数が `low` より多いこと、全メッシュの法線が有限値であること。
     - `variants` に正しい `author`（`Created by`）が登録され、`presentation` 等の選択メニューが新バリアントで機能すること。
     - `adoptedVariant(family, level)` が競合エラーを起こさず期待どおりの採用先を返すこと。
     - 建築・施設モデルで `materials`（`ModelMaterialSpec`）を設定した場合は、全フィールドが有限かつ非負であること、および `structureMeta.footprintM2` が `placementEnvelope` / `size` と整合すること。
   - 関連する既存テストも実行する:
     ```bash
     npx vitest run <追加したテスト> src/buildings/catalogueFacets.test.ts src/model-viewer/catalogueIndex.test.ts src/model-viewer/modelComparison.test.ts src/model-viewer/wikipedia.test.ts
     ```
2. **lint の実行**
   - `npm run lint` を実行し、Biome および `lint:legacy` に指摘が無いことを確認する。
3. **MV での目視確認（必要に応じて）**
   - `http://{host}:{port}/Fantasy-Map-Generator/model-viewer/` を開き、対象モデルを選択して `Created by`・`Quality`・各種メニューの切り替え、3D 表示、および `Front elevation` / `Top view` の2D投影に破綻が無いことを確認する。
