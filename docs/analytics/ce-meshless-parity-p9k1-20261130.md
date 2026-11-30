# メッシュなしCEのFMGからの引き渡しと開く時の設定（P9k-1）

日付: 2026-11-30
設計: [同等化のロードマップ](../plan/ce-meshless-feature-parity.md) のP9、[P9cの記録](ce-meshless-parity-p9c-20261128.md)（P9kの範囲）、[街道沿いの村](../plan/ce-meshless-roadside-burgage-village.md)
対応表: [ce-meshless-parity.json](../plan/data/ce-meshless-parity.json)

## 1. P9kの分け方と利用者の判断

| 段階 | 内容 | 対応表の行 |
| --- | --- | --- |
| P9k-1 | FMGからの引き渡しをメッシュなしにする。開く時の設定。生成段階のスライダーの扱い | `fmg-handoff`・`generation-stage-slider` |
| P9k-2 | 市の範囲、船の配置 | `market-area`・`ship-editing` |
| P9k-3 | 自由な造成の台帳、目印の道具（P9i-5から） | `freeform-ledger`・`landmarks`・`structureMeshes` |

利用者の判断（2026-11-30）：

- 生成段階のスライダーは、都市の生成が遅くなるため省いた。作り直さない（合意した例外）。
- FMGの都市の地図は、旧CE（mesh first）からメッシュなしに切り替える。
- メッシュなしで開く時の設定は次のとおりとする。
  - 市壁の形はround。
  - Plot patternはburgの集団で決める。

| burgの集団 | 市壁あり | 市壁なし |
| --- | --- | --- |
| capital・city・town | compact, medium blocks（Block edge multiplier 1.5） | 同左 |
| village・hamlet | 1,000人以下はroadside、1,000人を超えればburgage plots with yards | roadside |
| fort・monastery・caravanserai・trading_post | burgage plots with yards | roadside |

- roadsideの上限を、FMGの村の大きさ（2,000人まで）に合わせて上げる。
- FMGから開かない単独の町は、今の初期値のままとする。

## 2. 変えたこと

- FMGの地図から開いた都市（burgの右クリックのメニュー、Burg Editor）は、メッシュなしの編集器で開き、すぐに生成する（`CityEditorPage`、`VectorEditorSession.generateOnOpen`）。旧CEの都市は先に生成しない。
  - 共有のリンクから開いた都市は、今までどおり作られた編集器で開く。
  - 旧CEへは「Return to mesh editor」で移れる。旧CEの都市はそこで生成する。
  - 生成はburgの種（seed）を使う。乱数で引き直さない。
- 開く時の設定は`vectorHandoffSettings`で決める。1の表のとおりである。roadsideの村の上限を超える村（2,000人を超える）とその他の集団は、町として開く（compact, medium blocks）。
- roadsideの村の上限（`VILLAGE_MAX_POPULATION`）を1,000人から2,000人に上げた。画面の説明と、上限を超えた時の理由の文も直した。

## 3. 確かめたこと

- ブラウザーで、FMGの都市（Gothengsfeld、town、4,920人、市壁あり）の引き渡しを、試験用データで再現した。メッシュなしの編集器が開き、compact, medium blocks、市壁roundで、すぐに生成された。未配置の人口は0、施設は216／216だった。
- roadsideの村を1,500人（川なし）と2,000人（川1本）で生成し、未収容の戸数と未配置の人口が0で、市壁が無いことを確かめた。

## 4. 対応表

- `fmg-handoff`を同等にした。
- `generation-stage-slider`は部分のまま、合意した例外として記録した。
- これで同等77、部分30、未対応5、対象外16になった。

## 5. テスト

- `handoffSettings.test.ts`を足した。集団・市壁・人口ごとの開く時の設定を確かめる。
- `villagePlan.test.ts`：1,000人で断っていたテストを、1,500人と2,000人を住まわせ、2,001人を断るテストに改めた。
- `CityEditorPage.vector.test.ts`：FMGの記述子を受けた時に、メッシュなしの編集器が開き、Plot patternがcompact, medium blocks、市壁がroundになり、記述子の下見もできることを確かめるテストに改めた。
- 次のテストを実行した。
  - `src/city-editor/components/vector`・`CityEditorPage.vector.test.ts`・`villagePlan.test.ts`・`handoffSettings.test.ts`・`src/city-editor/controllers`・`src/city-editor/services/io`・`src/i18n`：134件すべて成功。
  - FMGの記述子を扱う旧CEの画面のテスト（`CityEditorPage.generate`・`CityEditorPage.buildingPattern`・`CityEditorPage.skeleton`・`populationControls`）：8件が失敗した。P9j-2で確かめた変更前からの失敗（7件）と、建物パターンの選択肢の数を数えるテスト（選択肢が3つに増えていて、今回の変更とは関係しない）である。
- `tsc`はエラーなし、`npm run lint`は違反なし。

## 6. Burg Editorのプレビュー

- Burg EditorのPreviewタブに出す都市も、メッシュなしで生成するようにした（`src/ui/components/BurgCityPreview.tsx`）。
- CEがFMGの都市を開く時と同じ枠・設定（3節の表）・burgのseedで、Generate cityと同じ依頼を作る。依頼はパネルと共通の`generators/vector/generation/editorCity.ts`（`vectorCityRequest`）で作り、パネルの値を使わない時は`defaultVectorCityChoices`で既定の選択（占有率100%、皮なめし場の並びは連続）にする。
- 生成はメッシュなしの生成ワーカー、画像はSVG書き出し（`serializeVectorSvg`）を使う。進み具合はワーカーの段階（骨格・小路・施設・住宅・検証）で示す。
- 旧CEの結果と比べる`BurgCityPreview.tulacen.test.tsx`（手元の保存データが無い時は飛ばされていた）は、メッシュの都市を確かめるものなので外した。
- ブラウザーで、首都（3,856人、市壁あり）がcompact, medium blocksと円い市壁で、村（1,507人、市壁なし）がroadsideで描かれることを確かめた。

## 7. 次

P9k-2（市の範囲、船の配置）。
