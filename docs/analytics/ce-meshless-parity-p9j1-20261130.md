# メッシュなしCEの3Dの表示の設定（P9j-1）

日付: 2026-11-30
設計: [同等化のロードマップ](../plan/ce-meshless-feature-parity.md) のP9、[P9cの記録](ce-meshless-parity-p9c-20261128.md)（P9jの範囲）、[P9i-5の記録](ce-meshless-parity-p9i5-20261130.md)
対応表: [ce-meshless-parity.json](../plan/data/ce-meshless-parity.json)

## 1. P9jの分け方

P9cでP9j（3Dと表示の残り）に分けた行を調べた。多くは旧CEの画面の操作で、メッシュなしの3Dは旧CEの設定を読むが、メッシュなしの画面には操作が無い。次の4つに分ける。

| 段階 | 内容 | 対応表の行 |
| --- | --- | --- |
| P9j-1 | 3Dの表示の設定：モデル品質、市街地・郊外の簡略化、森林の品質、木の季節 | `render-quality-and-performance`・`forestMeshes`・`treeSeason` |
| P9j-2 | 光（太陽と影）・遠景の霧・景色、地形の間隔、性能の欄 | `render-quality-and-performance` |
| P9j-3 | 都市の設定：外観の気候と壁、建物の高さ、生物群系、森林の操作、物の置き場と品質 | `building-appearance-controls`・`biome-controls`・`forest-controls`・`object-placement` |
| P9j-4 | 起伏の上のMVの橋、森林の地面の模様 | `bridgeMeshes`・`forestMeshes` |

## 2. 変えたこと（P9j-1）

- メッシュなしの3Dは、モデル品質・簡略化・森林の品質を、旧CEと共有の閲覧者の設定（ブラウザーの保存）から読んでいた。変えるには旧CEの画面へ行く必要があった。木の季節は、地図の月か、単独の町では7月・北緯45°に固定だった。
- メッシュなしの表示の欄（Scene, exports and sharing）に「3Dの表示」を足した（`VectorPresentationPanel.ts`）。
  - モデル品質（低・標準・高）、市街地の簡略化、郊外の畑・森林の簡略化（自動・オフ）、3Dの森林品質（自動・軽量・標準・高品質）。旧CEと同じ設定に書くので、旧CEの画面とも共有する。
  - 木の季節：旧CEの季節の操作（`createSeasonControls`）をそのまま使う。月ごとの気候を持つFMGの都市では地図の月かほかの月を、単独の町では月と緯度を選ぶ。旧CEと同じく、都市には保存せず、Undoにも入らない。
- 開いている3Dは、設定を変えるとその場で描き直す（`mountVector3d`の`setDisplay`）。カメラはそのままで、変わった入力の層だけを作り直す。季節を変えた時は、木の層（森林・公園と墓地・景観の木）だけが作り直される。
- 3Dの場面は、季節の設定を受け取る（`createVectorScene`の`season`）。旧CEの既定値は`DEFAULT_SEASON_SETTINGS`にまとめ、旧CEの3Dもこれを使う。

## 3. 確かめたこと

- ブラウザーで、3,000人の単独の町を生成して3Dを開いた。表示の欄に各設定が出て、単独の町では月と緯度の滑り棒が出た。
- 月を7月から1月にすると、裏庭の落葉樹が裸の枝に変わった。家・道路はそのままだった。

## 4. 対応表

- `treeSeason`を同等にした。
- `render-quality-and-performance`を未対応から部分にした。残りは光・霧・景色、地形の間隔、性能の欄（P9j-2）である。
- `forestMeshes`の説明を直した。森林の品質と季節はすでに読んでいて、起伏の上にも描く。残りは地面の模様（P9j-4）である。
- これで同等70、部分36、未対応6、対象外16になった。

## 5. テスト

- `VectorPresentationPanel.test.ts`に1件を足した。3Dを開いた後に、森林の品質・モデル品質・郊外の簡略化・緯度を変えると、開いている3Dにその設定が渡ることを確かめる。
- `treeSeason3d.test.ts`に1件を足した。単独の町で月を変えると、公園と墓地の木の層が作り直され、家の層は作り直されないことを確かめる。
- `VectorGenerationPanel.test.ts`の、メッシュなしで生成できない設定の一覧のテストを直した。P9i-5で`facilityLayout`を同等にしたため、一覧に出なくなった（P9i-5では、このテストを実行していなかった）。
- 次のテストを実行した。
  - `src/city-editor/renderers/vector`・`components/vector`・`CityEditorPage.renderQuality.test.ts`・`src/i18n`：すべて成功（上の修正の後）。
  - `settingSupport.test.ts`：2件成功。
- `tsc`はエラーなし、`npm run lint`は違反なし。

## 6. 次

P9j-2（光・霧・景色、地形の間隔、性能の欄）。
