# メッシュなしCEの港の市と市の広場の屋台（P9f-3）

日付: 2026-11-29
設計: [同等化のロードマップ](../plan/ce-meshless-feature-parity.md) のP9、[P9f-1の記録](ce-meshless-parity-p9f1-20261129.md) §1
対応表: [ce-meshless-parity.json](../plan/data/ce-meshless-parity.json)

## 1. 旧CEの市の種類

旧CEの市（`MarketSite.setting`）は、次の5種類である。

| 種類 | 旧CEでの作り方 | メッシュなし |
| --- | --- | --- |
| 広場の市 | 利用者が「広場の市」を押す（`placePlazaMarket`） | P6bで自動に生成 |
| 港の市（川港・海港） | 利用者が「港の市」を押す（`placeHarborMarket`） | **P9f-3で自動に生成** |
| 通りの市・会館前の市・自由な市 | 利用者が範囲を描く（`placeDesignatedMarket`） | 市の範囲の操作（P9k） |

「市場の建物」は、旧CEでは会館前の市の基準になる会館（市庁舎・屋根付きの市場・織物の会館）を指す。会館そのものは住民の施設（P6・P9i）として建つ。

## 2. 変えたこと

- **市の日の生成を共通にした**：P6bの広場の市を、任意の市場の地物に掛けられる`raiseVectorMarketDay`にした。港の市には魚の台と小屋（旧CEの`PORT_GOODS`）を並べる。
- **港の市**（`raiseVectorHarborMarket`）。旧CEの`placeHarborMarket`と同じ規則で置く。
  - 起点：岸壁の正面の中点か、桟橋の陸側の端。
  - 位置：岸壁と12 mの荷役の帯の背後で、起点から100 m以内とする。
  - 道：街路から24 m以内で届くこと。
  - 避けるもの：水面・道路・市壁・門の通り（門の開口の3倍）・配置・予約地。
  - 大きさ：30×24 m。旧CEは区画のセルから最も広い凸の土地を選ぶ。メッシュなしにはセルが無いので、2列の屋台と4 mの通路が入る長方形を、起点の背後で少しずつずらして探す。
  - 次の場合は港の市を取り消し、`harbor-market-unplaced`を出す。
    - 屋台が一つも置けない。
    - 街区を切れない。
    - 文書の検証で新しい誤りが出る。
- **市の広場の屋台**（P9e-2の残り）：市の立つ町の市の広場にも、市の日の屋台を並べる。
  - 旧CEの市の広場（24×18 m）は空き地で、屋台は置かない。
  - 18 mの奥行きでは屋台の列が通路に掛かるため、22 mにした。

## 3. 確かめた生成

全住宅まで生成した（`civicProbe`、seed `p`）。

| 町 | 港の市 | 市の広場 |
| --- | --- | --- |
| Shroutumn（海港、3,250人） | 魚の屋台3 | — |
| Obern（市の立つ町） | 港なし（`harbor-unplaced`） | 屋台4 |
| Erente（市壁の港） | 置けない（岸壁の背後が市壁・門・予約地で埋まる） | — |

**気づいたこと**：P9e-1からFMGの都市の港をburgの旗で読むようになった。そのため、港を持つFMGの都市（Gondre・Poilleneuzy・Obern・Myosiasos・Batonykut・Dossiepoy）では港の生成が試されるようになった。しかし多くの町で`harbor-unplaced`になる。これまでは港を作ろうとしていなかったので表に出なかった問題で、P9g（水辺の残り）で扱う。

## 4. 対応表

- `market`をpartialからequivalentにした（P9f）。通り・会館前の市は利用者の範囲の操作なので、`market-area`（P9k）に移した。
- これで同等56、部分47、未対応9、対象外16になった。

## 5. テスト

- `market.test.ts`に1件を追加した。Shroutumnで次を確かめる。
  - 港の市がある。
  - 市の日である。
  - 魚・青物・品物の屋台が並ぶ。
  - 水面と道路に掛からない。
- `growthPlan.test.ts`：Obernの市の広場が市の日で、屋台を持つことを足した。
- `src/city-editor/generators/vector`・`services/vector`・`components/vector`・`renderers/vector`・`services/io/vector`と、旧CEの市のテスト：443件成功。失敗は`burgagePlots.test.ts`の2件だけで、変更前から失敗している。
- `npm run lint`：違反なし。

## 6. 次

P9fはこれで区切りとする。次はP9g（水辺の残り：港の型・倉庫・岸壁、対岸の道路と渡し船、水車・湧水の水盤、閉じた海側の市壁の港、渡し場の桟橋の3D）。FMGの港の町で港が置けない問題を最初に扱う。
