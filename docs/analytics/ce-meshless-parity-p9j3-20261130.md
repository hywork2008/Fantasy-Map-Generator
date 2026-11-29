# メッシュなしCEの都市の設定：外観・高さ・生物群系・配置物（P9j-3）

日付: 2026-11-30
設計: [同等化のロードマップ](../plan/ce-meshless-feature-parity.md) のP9、[P9j-2の記録](ce-meshless-parity-p9j2-20261130.md)
対応表: [ce-meshless-parity.json](../plan/data/ce-meshless-parity.json)

## 1. 変えたこと

### 1.1 住宅の気候と壁の仕上げ

- 旧CEの外観の欄は、住宅の文化のほかに、住宅の気候（温帯・森林・湿地・湿った森林・乾燥）と壁の仕上げ（石灰塗り・漆喰・石・石灰岩・煉瓦・土・木）を選べる。気候は敷地の生物群系より優先する（`contextOf`）。
- メッシュなしの都市の設定にも、この2つを足した。住宅の文化と同じく、開いている都市の家にすぐ反映し、次の都市にも使う（`requestedSettings`の`buildingAppearanceClimate`・`buildingWallFinish`）。
- 外観の文脈を1か所にまとめた（`vectorAppearanceContext`）。家の外観、町の文化（自動の時の選び方）、乾燥地の宿の形が、同じ文脈を読む。

### 1.2 建物の高さ

- メッシュなしは、旧CEの高さの変化（`buildingHeightPolicy`）と高さの上限（`buildingHeightLimit`）を生成で読んでいた（P3b）が、メッシュなしの画面に操作が無かった。
- 都市の設定に、高さの選び方（街区ごとに変える、時代の標準の高さにそろえる）と、旧CEの高さの上限の欄（階数・メートル）を足した。次に都市を生成した時に使う。

### 1.3 生物群系

- 旧CEの単独の町は、生物群系を選べる（海洋を除く標準の生物群系）。生物群系は、家の外観と量塊、木の種類、畑の作り方に効く。
- メッシュなしの都市の設定にも足した（`requestedSettings.biomeKey`）。次に都市を生成した時に使う。
- FMGの都市は、旧CEと同じくburgの生物群系を使い、この欄は選べない。
- 生物群系を読む所（森林・畑の気候、家の外観と量塊）は、`vectorSiteBiome`でFMGの生物群系、無ければ選んだ生物群系を読む。

### 1.4 配置物のモデル品質と市の配色

- 旧CEの建物の欄は、配置物ごとにモデル品質と、市の屋台の配色を選べる。
- メッシュなしの配置物の編集にも、旧CEと同じ操作（`syncPlacementQualityControl`・`syncPlacementPaletteControl`）を足した（`setVectorPlacementAppearance`）。外観だけを変え、敷地と家は変えない。3Dは、手で決めた品質で描く。

### 1.5 森林の操作

- 表示の欄に、旧CEの森林の操作と同じく、森林の品質ごとの上限（木・三角形・描画回数）と、自動の説明を示した。上限の値は、3Dの森林の処理から別のファイル（`city3d/forestBudget.ts`）に分けた。欄を開いても3Dの処理を読み込まないためである。
- 次の2つは残る。
  - 2Dの森林の表し方（縁を木で描く、すべての木を描く）。メッシュなしの2Dは森林を1枚の面で描く。
  - 生成し直さずに、開いている都市に森林の設定を当てること。
- 旧CEの「守られた畑」の集計は、固定したセルを数えるもので、セルに由来する（定義3.4）。

## 2. 確かめたこと

- 単独の町（3,000人）を生成し、壁の仕上げを煉瓦にすると、開いている都市の家がすべて煉瓦になり、生成した街区は変わらなかった。
- 生物群系をツンドラにすると、木が育たない気候になった（森林を作らない）。未設定では育つ。
- 選んだ生物群系はFMGのburgの生物群系より優先しない。住宅の気候は生物群系より優先する。

## 3. 対応表

- `building-appearance-controls`・`biome-controls`・`object-placement`を同等にした。
- `forest-controls`は部分のまま、説明を直した。
- これで同等74、部分33、未対応5、対象外16になった。

## 4. テスト

- `VectorCitySettingsPanel.test.ts`に1件：壁の仕上げがすぐに家へ反映し、気候・生物群系・高さの選び方・高さの上限が設定に入る。
- `housingCulture.test.ts`を足した：選んだ生物群系と気候の優先の順、ツンドラで木が育たないこと。
- `dependencies.test.ts`に1件：施設のモデル品質を変え、敷地が変わらないこと、無い配色を断ること。
- 次のテストを実行した。
  - `src/city-editor/components/vector`・`renderers/vector`・`generators/vector`・`buildingAppearanceControls.test.ts`・`forestMeshes.test.ts`・`src/i18n`：483件成功。失敗は`burgagePlots.test.ts`の2件で、変更前から失敗している。
- `tsc`はエラーなし、`npm run lint`は違反なし。

## 5. 次

P9j-4（起伏の上のMVの橋、森林の地面の模様）。
