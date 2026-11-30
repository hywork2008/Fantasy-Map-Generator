# メッシュなしCEの水車・湧水の水盤（P9g-4）

日付: 2026-11-29
設計: [同等化のロードマップ](../plan/ce-meshless-feature-parity.md) のP9、[P9g-3の記録](ce-meshless-parity-p9g3-20261129.md)
対応表: [ce-meshless-parity.json](../plan/data/ce-meshless-parity.json)

## 1. 変えたこと

- **水車の配置の切り出し**（`watermillFabric.ts`）
  - 旧CEの水車の計画（`buildWatermillPlan`）から、セルを使わない`layoutWatermills(site, counts, rng)`を切り出した。
  - 川・水面・障害物・通路・畑・陸の判定・到達の判定は、`WatermillSite`として受け取る。
  - 旧CEは、文書から作った`WatermillSite`で同じ関数を呼ぶ。旧CEの水車のテストは変わらず通る。
- **メッシュなしの水車**（`generation/watermills.ts`の`raiseVectorWatermills`）
  - 固定の川（堀は除く）の岸に置く。並びは旧CEと同じく、まず橋の水車、次に岸の水車である。
  - 数はFMGの経済の水車の数で決める。経済が無い時は、旧CEの`calculateWatermillCount`で戸数から決める。
  - 障害物にするのは、橋・市壁・門・予約地（着き場として扱う）である。
  - 町の外の水車小屋は、敷地に足す。
  - 保存先は`environment.watermills`で、検証（`validateVectorWatermills`）と予約地に加えた。
  - 置けない水車がある時は、`watermill-unplaced`の診断を出す。
  - 水車・港の市・市の広場・門前施設は生成のたびに作り直す。レシピを再生しても作り直される。
- **描画**
  - 2Dでは、水車小屋・水車・堰を描く。
  - 3Dでは、施設の層で旧CEの水車の模型を描き、水車を水面の高さに置く。
- **湧水の水盤**（`wells.ts`の`vectorSprings`）
  - 地図の内側で生まれる川の端を、旧CEの川の源（`spring`）として渡す。地図の縁から20 m以上内側にあり、その10 m先が乾いた土地である端がこれに当たる。
  - この端から12 m以内の井戸は湧水の水盤になる。規則は旧CEの`layoutDomesticWater`と同じである。
  - 水盤は、旧CEと同じく2Dの面のまま描く。

## 2. 確かめた生成

FMGの試験用データ（生成できるもの）で確かめた。どれも置けない水車は0基である。

| 都市 | 水車 |
| --- | --- |
| Myosiasos | 10 |
| Poilleneuzy（起伏） | 8 |
| Gondre | 6 |
| Batonykut | 4 |
| Shroutumn | 4 |
| Ablos・Courvilliers・Dossiepoy | 各2 |
| Obern | 1 |

- 地図の内側に川の源を持つのは、Archiagu（1か所）だけである。
- Archiaguの源の12 m以内には井戸の候補が無いので、湧水の水盤は生まれない。旧CEも、候補の井戸が源の近くにある時だけ水盤にする。

## 3. 対応表

- `wells-and-water`をpartialからequivalentにした（P9g）。貯水槽と池は面のまま描く。これは`wellMeshes`の範囲である。
- `facilityMeshes`の根拠に水車を足した。倉庫置き場・皮なめし場・城の守備隊が残るので、partialのままである。
- これで同等58、部分45、未対応9、対象外16になった。

## 4. テスト

- `watermills.test.ts`を新しく作った。Gondreで次を確かめる。
  - 水車が2基以上ある。
  - 検証を通る。
  - 水車小屋が乾いた土地にあり、水車が水の中にある。
  - 先頭が橋の水車である。
  - 3Dの施設の一覧に、水車がすべて入る。
- `parks.test.ts`のseedを`p7c-a`から`p7c-d`に変えた。水車で配置が変わり、`p7c-a`の公園に木が無くなったためである。
- `share.test.ts`は、骨格を作る前に目標の人口を設定するようにした。
- `src/city-editor/generators/vector`・`renderers/vector`・`services/io/vector`と、旧CEの`watermillFabric`・`aerialLandmarks`：425件成功。失敗は`burgagePlots.test.ts`の2件で、変更前から失敗している。
- `tsc`：エラーなし。
- `npm run lint`：違反なし。

## 5. 次

P9gはこれで区切りとする。次はP9h（防御の残り）。
