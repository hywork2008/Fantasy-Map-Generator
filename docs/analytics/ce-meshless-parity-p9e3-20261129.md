# メッシュなしCEの成長の圧力による高さ（P9e-3）

日付: 2026-11-29
設計: [同等化のロードマップ](../plan/ce-meshless-feature-parity.md) のP9、[P9e-1の記録](ce-meshless-parity-p9e1-20261129.md) §1、[P9e-2の記録](ce-meshless-parity-p9e2-20261129.md)
対応表: [ce-meshless-parity.json](../plan/data/ce-meshless-parity.json)

## 1. 変えたこと

旧CEの`fitMorphologyHeightDistribution`（成長の圧力による高さ）を移した。

- **対象**：次の両方を満たす町である。
  - 都市形態の情報（`urbanMorphology`）を持つFMGの都市である。
  - 高さの変化（`buildingHeightPolicy`）が時代と伝統で有効である。
- **上げる高さ**：burgの時代の標準の階数（旧CEの`insideStoreys`）まで上げる。ただし、町の時代の最大の階数と、高さの上限（`buildingHeightLimit`）を超えない（`vectorHousingHeights().pressureStoreys`・`limit`）。
- **時機**：家を置く1回目（町の区画と成長の予算の区画）の後、まだ住めない人がいる時に上げる。上げても足りない分だけを、2回目で町の外に建てる（`placeVectorPerimeterHouses`の`liftUnderPressure`）。
- **順序**：旧CEの`fitResidentialHeightCapacity`をそのまま使う。
  - 1階ずつ上げ、低い家から先に上げる。
  - 同じ高さでは、市場・商人の街路、富裕層の街路、ふつうの街路の順に上げる（旧CEの`heightPriority`と同じ重みと乱数）。
- **上げない家**：町の外の家、裏の家（コンパクトv2の奥の家）、離れ、沿道の村の家。
- **旧CEとの違い**：旧CEは、内側の階数が町の時代の標準の階数を超える時だけ上げる。旧CEでは市壁の大きさがFMGの地図で決まっていて、その壁が圧力を生む。この条件では、burgと町が同じ時代のふつうの場合に何も起きない。メッシュなしの町は人口に合わせて土地を決めるので、土地が足りない時にだけ圧力が生じる。そこで条件を外し、土地が足りない時はburgの時代の標準の階数まで上げることにした。

## 2. 確かめた生成

Obernを市壁のある町に変え、敷地を決めた人口の1.3倍を住まわせた。

| | 1階 | 2階 | 3階 | 4階 | 町の中/外 |
| --- | --- | --- | --- | --- | --- |
| 計画どおり（1,321戸） | 251 | 478 | 329 | 119 | 1,310/11 |
| 1.3倍（1,718戸） | 75 | 421 | 578 | 124 | 1,439/279 |

- 町の中の家は3階まで上がった。4階の家は、元の抽選で4階だったものだけである。
- 上げても足りない279戸を、町の外に建てた。
- 開けたObernでは、町の中に空き地があったので、上げる前に空き地が埋まった。

## 3. 対応表

`buildingHeightPolicy`をpartialからequivalentにした（P9）。`settingSupport.ts`の表も同じに直した。これで同等54、部分48、未対応10、対象外16になった。

## 4. テスト

- `growthPlan.test.ts`に1件を追加した。人口を1.3倍にした市壁のある町で、町の中の3階以上の家の割合が上がり、全員が住めることを確かめる。
- `src/city-editor/generators/vector`・`services/vector`・`components/vector`・`renderers/vector`・`services/io/vector`：422件成功。失敗は`burgagePlots.test.ts`の2件だけで、変更前から失敗している。
- `npm run lint`：違反なし。

## 5. 次

P9e-4（郊外の公園）。
