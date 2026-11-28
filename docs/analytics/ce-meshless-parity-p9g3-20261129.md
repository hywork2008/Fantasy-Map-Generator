# メッシュなしCEの対岸の道路と渡し船（P9g-3）

日付: 2026-11-29
設計: [同等化のロードマップ](../plan/ce-meshless-feature-parity.md) のP9、[P9g-1の記録](ce-meshless-parity-p9g1-20261129.md) §1
対応表: [ce-meshless-parity.json](../plan/data/ce-meshless-parity.json)

## 1. 変えたこと

- **対岸の道路**（`input.ts`・`ferries.ts`の`roadFromFerryLanding`）
  - 渡し船で渡る川を越えるFMGの道路は、これまで町側の岸で切っていた（P5b-4）。
  - 旧CEの川の連絡（`ferryConnection`の`farRoad`）と同じく、道路の経路が対岸で水から出る所から先を、別の道路（`fmg-road:…:far`、敷地の固定の入力）として残す。
  - 渡し場の対岸の着き場が地図の中にある時は、着き場の少し上から対岸の道路の起点まで、乾いた荷車道（幅3 m）で結ぶ。
- **渡し場の桟橋の3D**：渡し場の板の桟橋を、港の桟橋と同じく旧CEの木の桟橋（`createTownPiers`）で描く。2Dの面は着き場ごとに分けた。
- **渡し船**：各渡し場の町側の桟橋の脇に、対岸へ舳先を向けた船を1隻もやう。模型はMVの渡し船で、川幅で選ぶ。

  | 川幅 | 船 |
  | --- | --- |
  | 120 mまで | 手で引く綱渡しの平底船（`ropeFerry`） |
  | 400 mまで | 流れで綱を振る渡し船（`reactionFerry`） |
  | それより広い | 漕ぐ渡し舟（`ferryNachen`） |

  - 旧CEは渡し船を描かない。船は、MVの模型をCEで使う追加である。
  - 桟橋・船とも、起伏のある敷地では描かない（港の桟橋と同じ制限）。

## 2. 確かめた生成

渡し船の川を持つ合成の敷地（seed `ferry`、川幅11 m）で確かめた。

- 渡し場は3か所である。
- 川を渡って続く道路1本に、対岸の道路が付いた。この道路の対岸の着き場は地図の外なので、荷車道は付かない。
- 桟橋は5本（町側3・対岸2）で、渡し船は3隻（綱渡し）である。
- 道路はどれも水面に掛からない。

## 3. 対応表

- `river-port-and-ferry`をpartialからequivalentにした（P9g）。
- `pierMeshes`の根拠を更新した。起伏のある敷地の桟橋が残るので、partialのままである。
- これで同等57、部分46、未対応9、対象外16になった。

## 4. テスト

- `ferries.test.ts`に次を足した。
  - 対岸の道路がある。
  - 渡し場の桟橋が3Dの桟橋の一覧に入る。
  - 渡し場ごとに船が1隻あり、水の上にいる。
- `src/city-editor/generators/vector`・`services/vector`・`components/vector`・`renderers/vector`・`services/io/vector`・`src/city3d/three`：627件成功。次の失敗は、変更前から失敗している。
  - `burgagePlots.test.ts`の2件。
  - `obernHouseModels.test.ts`の1件。
- `npm run lint`：違反なし。

## 5. 次

P9g-4（水車・湧水の水盤）。
