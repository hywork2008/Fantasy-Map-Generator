# 造船の速さ

日付: 2026-12-07

関連:

- [shipyard-hull-material-orders.md](shipyard-hull-material-orders.md)（§1 に年2点と型ごとの年数、材料を0.5点ごとに引き出すこと）
- [shipbuilding.md](shipbuilding.md)（建造の列と所有者）
- [shipbuilding-ships-good-bridge.md](shipbuilding-ships-good-bridge.md)（商会の造船所の余りの船と港の泊まり）
- [shipbuilding-initial-fleet.md](shipbuilding-initial-fleet.md)（生成の時の艦隊）
- [urban-employment-demand.md](urban-employment-demand.md) §3.8（造船の速さを固定にしたのは意図的、労働力は見ない）
- [rope-demand-floor.md](rope-demand-floor.md)（綱と Tar は造船の注文で作る）

状態: §8 は決定済み（2026-12-07）。造船所に仕事が無い時の動きだけ、史料を調べてから決める。

## 1. 問題

造船所1か所の仕事は年に2点（`SHIPYARD_BUILD_POINTS_PER_YEAR`）で、ガレオン船（60点）は30年、キャラベル船（25点）は12.5年、スループ船（10点）は5年かかる。史実では、ガレオン船でも1.5〜2年で造っていた（§3）。

develop（08aa9feaf）の golden の地図で造船所の監査（`scripts/auditShipyardHullOrders.mts`）を回した結果:

| 日数 | 完成した船体 | 5か所の進み | 材料の待ち | 材料の要求 |
| ---: | ---: | --- | ---: | --- |
| 730 | 0 | 3.5 / 60点 | 0日 | 35件、全て満たした |
| 1,460 | 0 | 7.5 / 60点 | 0日 | 75件、全て満たした |

- 5か所（国3・商会2）は全てガレオン船を造っている。材料は足りており、進みが遅いのは速さの決まりのためである。
- 監査の写しで5か所の進みを59点（残り1点）に書き換えて1年回すと、6か月目に5隻とも完成して船体に登録され（国3・商会2）、次のガレオン船を起工した。完成・登録・次の起工の流れは動く。
- 36か月の計測では、造船所は船を1隻も造らない。造船の材料の流れ（綱・Tar・帆・Wood）も、年2点の分しか動かない。

## 2. 今の決まり

### 2.1 速さと材料

| 項目 | 値 | 場所 |
| --- | --- | --- |
| 造船所1か所の仕事 | 年2点（`SHIPYARD_BUILD_POINTS_PER_YEAR`） | `shipbuilding/generators/shipClasses.ts` |
| 10点あたりの材料 | Wood 15・Sails 2・Ropes 2・Tar 1（`MATERIALS_PER_TEN_BUILD_POINTS`）。型によらず点に比例する | 同上 |
| 材料を引き出す単位 | 0.5点（`MATERIAL_REQUEST_WORK_POINTS`、年2点で約3か月） | `shipyardQueue.ts` |
| 国の造船所の材料の見通し | 船体の残りの材料と、年の仕事（`workPointsPerYear`） | `getStateHullMaterialOutlook()` |
| 年の材料の見込み | 年2点の材料（`getAnnualShipbuildingMaterialDemand()`） | `shipClasses.ts` |

### 2.2 船の型（`src/types/shipClasses.ts`）

| 型 | 点（`buildPointsRequired`） | 載貨重量 | 乗組員（`navalCrewCapacity`） | 年2点で |
| --- | ---: | ---: | ---: | ---: |
| スループ（`sloop`） | 10 | 50 t | 100 | 5年 |
| ガレー（`galley`、古代） | 20 | 5.4 t | 200 | 10年 |
| キャラベル（`caravel`） | 25 | 100 t | 300 | 12.5年 |
| ガレオン（`galleon`） | 60 | 500 t | 800 | 30年 |
| 蒸気船（`steamship`） | 80 | 1,000 t | 700 | 40年 |

### 2.3 何を造るか（`runShipyardTick()`）

- 国の造船所（国に属し、首都か城塞のある町。`determineOwner()`）は、1隻できるとすぐ次を起工する。数の上限は無い。
- 商会の造船所は、まず市場の発注（`merchantHullOrders`、スループ1隻ずつ）を造る。次に自分の列（国の造船所と同じく上限無し）、残った仕事で余りの船（港の泊まりに空きがある間だけ、`advanceSurplusQueue()`）を造る。
- 国の船は、乗組員の給料を国庫から払う（`fmg:shipbuilding-navy-payroll`）。平時は巡航して交易する（`fmg:shipbuilding-voyage-trade`）。
- 国の船が完成するごとに、軍の艦隊の補正が 1 + 0.1 × 完成数（上限3倍）になる（`navalTechBonus.ts`）。

年2点では、上限が無くても船はほとんど増えなかった。速くすると、上限の無い列が際限なく船を増やす。

## 3. 史料

| 船 | 大きさ | 期間 | 出典 |
| --- | --- | --- | --- |
| スループ（英海軍、民間の造船所との契約） | 14門ほど | 竜骨から進水まで4〜7か月（HMS Diligence 1756 は約4か月、契約は6か月。HMS Wolf 1742 は7か月）。王立の造船所の HMS Happy 1754 は約10か月 | [HMS Wolf (1742)](https://en.wikipedia.org/wiki/HMS_Wolf_(1742))、[HMS Diligence (1756)](https://en.wikipedia.org/wiki/HMS_Diligence_(1756))、[HMS Happy (1754)](https://en.wikipedia.org/wiki/HMS_Happy_(1754))（元は McLaughlan, *The Sloop of War 1650–1763*） |
| コグ船（ブレーメンのコグ、1380） | 90〜130 t | 木は1378年に伐採。1379年の初めから造り、1379年末〜1380年に進水（約1年） | [Bremen cog](https://en.wikipedia.org/wiki/Bremen_cog)、[The Hanseatic Cog of Bremen AD 1380](https://www.raco.cat/index.php/Drassana/article/download/106096/132585) |
| ガレー（ヴェネツィアの造船所） | — | 普通は6〜12か月。部品を貯めて組む時は、1537〜38年に10か月で約50隻 | [Venetian Arsenal](https://en.wikipedia.org/wiki/Venetian_Arsenal)、[Inside the Lagoon](https://insidethelagoon.com/places/arsenale-assembly-line/) |
| メアリー・ローズ（1510〜1511） | 400〜500 t | 資金の令状（1510年1月）から進水（1511年7月）まで約18か月。300 t のピーター・ポムグラネートと同時に造った | [Mary Rose](https://en.wikipedia.org/wiki/Mary_Rose) |
| スペインのガレオン船（16〜18世紀、北スペイン） | 500〜800トネラーダ | 約2年。フィリピンでは同じ設計を多くの人手で6か月 | [SCMP, Galleon of China](https://multimedia.scmp.com/culture/article/spanish-galleon/chapter_02.html)、[The Twelve Apostles（Texas A&M）](https://oaktrust.library.tamu.edu/items/1c13e1ea-3699-4310-9f82-57df69c4d847) |
| 蒸気船 Great Western（1836〜1838） | 1,340 t | 竜骨から進水まで13か月、処女航海まで22か月 | [SS Great Western](https://en.wikipedia.org/wiki/SS_Great_Western) |

- キャラベル船の建造期間の史料は見つからなかった（[Castro, European Ships of Discovery](http://www.themua.org/collections/files/original/08a829ea71a8007519e0d87875af8587.pdf) も記録が乏しいとする）。大きさの近いコグ船の約1年を当てる。
- 期間は、造船所の人手と、木を集め乾かす時間で大きく変わる。普通の造船所の期間として、表の中ほどを採る。

## 4. 案

### 案A: 1つの速さを年30点にする（推奨）

`SHIPYARD_BUILD_POINTS_PER_YEAR` を 2 → 30 にする。型ごとの点と、点あたりの材料は変えない。

| 型 | 年30点で | 史料 |
| --- | ---: | --- |
| スループ | 4か月 | 4〜10か月 |
| ガレー | 8か月 | 6〜12か月 |
| キャラベル | 10か月 | （コグ船）約1年 |
| ガレオン | 2年 | 1.5〜2年 |
| 蒸気船 | 2.7年 | 進水まで1.1年、処女航海まで1.8年 |

- 蒸気船だけが長めになる（技術の段階3で、使う地図は少ない）。ほかは史料の範囲に入る。
- 点が「造船所の仕事の量」のまま変わらないので、商会の造船所が発注・自分の列・余りの船の間で仕事を分ける今の作りがそのまま使える。

### 案B: 型ごとに年数を持つ

船の型に建造の年数（例: スループ0.4年・キャラベル1年・ガレオン2年・蒸気船1.5年）を持たせ、年の点を型ごとに決める。

- 蒸気船も史料に合わせられる。
- 一方で、点の価値が型ごとに変わる。商会の造船所は、発注（スループ）で残った仕事を自分の列（ガレオン）へ回しているので、点を「造船所の年」に換算し直す作りが要る。
- 案Aとの差は蒸気船だけなので、採らない。

## 5. 速くすると要る決まり

### 5.1 国の造船所の起工の条件

国の造船所は1隻できると上限なしで次を起工する。年30点だと、ガレオン船を造る国の造船所1か所あたり年に0.5隻・乗組員400人分ずつ、国の艦隊が増え続ける。

案: 国の船の数が目標に届いている間は起工しない。

- 目標は、生成の時の艦隊の決まり（`STARTER_GUIDELINES`、時代 × 海の役割 `MaritimeRole`）で国の船（`stateHulls`）として決まる数とする。生成の時の艦隊が目標の大きさになり、船が減った時はその分だけ造り直す。
- 目標に届いた後の造船所の空いた仕事は、商会の注文や余りの船に回す（§8 の3）。

### 5.2 商会の造船所の自分の列

商会の造船所の自分の列も、上限なしで造り続ける。市場の発注（`merchantHullOrders`）と、港の泊まりの空きを見る余りの船（`advanceSurplusQueue()`）は、もう数を抑えている。

案: 自分の列も、余りの船と同じく港の泊まりの空き（`hasFreePortBerth()`）がある間だけ起工する。

### 5.3 材料を引き出す単位

`MATERIAL_REQUEST_WORK_POINTS` 0.5点は、年30点では約6日になる。[shipyard-hull-material-orders.md](shipyard-hull-material-orders.md) は「約3か月ごとにまとめて引き出す」前提で、月に1回の発注にしている。

案: 2.5点（年30点で約1か月）にする。月の発注と引き出しの周期がそろう。

## 6. 影響

1. **材料**: 造船所1か所の年の材料は15倍になる。ガレオン船を造り続ける時、年に Wood 45（450 m³）・Sails 6・Ropes 6・Tar 3。golden の5か所では年に Ropes 30巻・Tar 15樽・Sails 30・Wood 225。[rope-demand-floor.md](rope-demand-floor.md) の後、綱と Tar は造船の注文で作るので、この注文が綱職人と森の窯の仕事になる。5.1・5.2 で起工しない造船所は材料を使わない。
2. **森**: 造船所は自分の森で先に伐る。伐る量が15倍になり、造船所の周りの森（`forestStock`）が減る速さを見る。
3. **国庫**: 国の船の乗組員の給料。目標（5.1）までは、今よりずっと早く艦隊が埋まる。
4. **軍の補正**（`navalTechBonus.ts`）: 国の船が20隻完成すると上限（3倍）に届く。今の地図では起こらなかった。
5. **保存した地図**: 列の進み（`progress`）と貯めた仕事（`pendingWorkPoints`）は点のままで意味が変わらず、移行は要らない。起工中の船は早く完成する。
6. **生成の時の艦隊**（`initialFleet.ts`）: 速さを使わないので変わらない。
7. **単体テスト**: `shipyardQueue.test.ts` が `SHIPYARD_BUILD_POINTS_PER_YEAR` と `MATERIAL_REQUEST_WORK_POINTS` を使う。
8. **労働力**: 造船所の船大工の人数は今も見ていない（[urban-employment-demand.md](urban-employment-demand.md) §3.8）。速さは、史料の期間から決めた施設の速さとする。

## 7. 設定

調整の値なので、Simulation settings に既定値付きで置く。

| 設定 | 既定 | 範囲 | 意味 |
| --- | ---: | --- | --- |
| `shipyardBuildPointsPerYear` | 30 | 5〜60 | 造船所1か所の年の仕事（点） |

- 年2点は史料に合わない古い値なので、選べる値として残さない。
- Shipbuilding の拡張が Simulation settings を読む口があるかは、S1 で確かめる。無ければ口を足す。
- 材料の見通し（`workPointsPerYear`）と年の材料の見込み（`getAnnualShipbuildingMaterialDemand()`）も、同じ設定を読む。

## 8. 決めたこと（2026-12-07）

1. **案**: 案A（年30点）。
2. **国の艦隊の目標**（5.1）: 生成の時の艦隊の決まりの国の船の数にする。時代や技術の段階が上がっても、目標は増やさない。交易の量や戦争の準備に応じて目標を増やすことは、この設計の範囲外とする。
3. **目標に届いた国の造船所の空いた仕事**: 商会の注文や余りの船に回す。造船所に仕事が無い時の動き（回す先も無い時）は、史料での造船所の動きを調べてから決める。
4. **商会の造船所の自分の列**（5.2）: 港の泊まりの空きで抑える。
5. **材料を引き出す単位**（5.3）: 2.5点（年30点で約1か月）。

## 9. 進め方

| Phase | 内容 | 確かめること |
| --- | --- | --- |
| S1 | 設定 `shipyardBuildPointsPerYear`、材料を引き出す単位、材料の見通しと年の見込みを設定から読む。`shipyardQueue.test.ts` | 関わるテスト。golden の監査（730日）で船体が完成し、材料の待ちが出ないこと |
| S2 | 国の造船所の起工の条件（5.1）、商会の造船所の自分の列（5.2） | 関わるテスト。golden の監査（1,460日）で国の船の数が目標で止まること |
| S3 | world-2101・2103・2104・2106 の36か月（[rope-demand-floor-20261206.md](../analytics/rope-demand-floor-20261206.md) の after-* と比べる） | 完成した船体、材料の待ち、綱・Tar・帆・Wood の流れ、造船所の周りの森、国庫の給料 |
