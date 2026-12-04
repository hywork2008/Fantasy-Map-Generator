# 再生成とお金・商品・債権の保存（棚卸しと設計）

- 作成日: 2026-12-04
- 状態: 棚卸しと計測が済み、設計の案。2026-12-04 にレビューの指摘（§9）と帳簿外の資産の追加調査を反映した。同日、段 1（検査、§10）、段 2（市場の組み替え、§11）、段 3（商品の編集と火薬時代の切り替え、§12）を済ませ、段 4 の計測をした（§13）。§13.4 は同日に B に決めた。同日、段 5（経済全体の初期化、§14）と段 6（時間が始まった後の Burgs・Settlement Pattern・States・Population を初期化と組にする、§15）を済ませた。§15.4 は同日に決めた（1 は B、2 はこの計画で扱う）。同日、段 7（§16、経済の外の町・国・州の番号）を済ませた（§17）。§7 の 2 は同日に A に決めた。時間が始まった後の再生成の機能は [regeneration-after-start.md](regeneration-after-start.md) で設計する。
- 関係する課題: [settlement-remaining-tasks.md](settlement-remaining-tasks.md) の T4 の残り、T9、T13、T19〜T24
- 浮いた資産・債権の帰属先: [orphaned-asset-attribution.md](orphaned-asset-attribution.md)
- 計測: [regeneration-inventory-20261204](../../analytics/regeneration-inventory-20261204/)（`probe.node.test.ts.txt` を `src/simulation/zzTmpRegen.node.test.ts` へ写して動かす。段 1 の検査の読みは `balance-*.jsonl`、段 2 は `repartition-*.jsonl`。段 3 はテストの期待だけで、読みは残していない。段 5 は `initialization-*.jsonl`。段 6 はブラウザで [regeneration-settlements-20261204](../../analytics/regeneration-settlements-20261204/)）

## 1. 問題

経済は、地図の生成で全部が一度に作られる前提で書かれた。後から、要素を 1 つずつ作り直す入口が増えた。要素は、お金・在庫・債権で互いに結ばれているが、作り直す側はそれを引き継がない。増減は `restartSettlementPeriod()` で報告の期間ごと捨てるので、決済報告にも出ない。

## 2. 決めたこと（2026-12-04、ユーザー）

- **市場の再生成は「組み替え」にする。** 範囲と中心だけを変え、お金・商品・債権・債務は新しい持ち主へ移す。市場だけを作り直して資金を開始時に戻すことはできなくなる。

この文書の言葉:

| 言葉 | 意味 |
| --- | --- |
| 組み替え | 動いている世界で、範囲や所属だけを変える。総量は変わらない |
| 初期化 | 経済を開始時の状態から作り直す。途中の荷や債権も片付ける。総量は変わってよいが、増減を「外部」（`external`）との出入りとして記録する |

## 3. 棚卸し

### 3.1 計測（地図 2101、3 か月進めた後に 1 回だけ再生成）

地図は `docs/analytics/raw/site-bonus-20261107/h25/maps/world-2101.fmg`（SHA-256 `adbaa305…39`、遠距離交易（`fmg-long-distance-trade`、新しい地図の既定は `on`）は `on`）。1 枚、1 回の計測で、市場の場所は乱数で変わる。

| 対象 | お金の総額（前 → 直後） | そのほか |
| --- | ---: | --- |
| `markets` | 892,305 → 830,876 | 下の表 |
| `economy` | 892,305 → 998,282 | 市場の現金 30,810 → 152,963。途中の荷の資金は、荷の側 6,805 に対し帳簿の側 2,891 |
| 火薬時代の切り替え（`refreshGunpowderEra`） | 892,305 → 997,796 | 同じ形。荷の側 6,804、帳簿の側 2,890 |
| `production` | 892,305 → 892,087 | 総額はほぼ同じ。ただし時間は進まないのに、生産と徴税が 1 回分動く（国庫 166,173 → 132,811） |
| `currency`、`goods`、`minerals` | 変わらない | 測った項目（お金、債権、市場の在庫、途中の荷、成約の記録）はすべて同じ。翌月以降は見ていない |

`markets` の内訳:

| 項目 | 前 | 直後 |
| --- | ---: | ---: |
| 市場の現金（`balance`） | 30,810 | 152,763 |
| 農村の家計（`ruralHouseholdWealth`） | 189,676 | 0（翌月に約 190,000 が作られる） |
| 商会の運転資金（`tradeWorkingCapital`） | 17,443 | 24,621 |
| 取り置き（`tradeEscrow`）: 帳簿の側 / 荷の側 | 903 / 903 | **0 / 903** |
| 荷に固定した資金（`tradeCapitalLocked`）: 帳簿の側 / 荷の側 | 3,914 / 3,914 | **0 / 3,914** |
| 塩の未払い（`claims.salt`） | 946 | 0 |
| 市場の在庫（基準の値段で） | 379,788 | 353,539 |
| 市場の数 | 8 | 10 |
| 成約の記録 | 11,162 | 0 |

**1 か月ずつ空けて 3 回再生成すると、3 回目の直前の総額は 1,190,459（+33%）。** T9 はこの形で起きる。農村の家計のお金は、1 回目に 189,676 が消え、翌月に 190,116 になり、差し引きはほぼ 0。増えるのは、町の金庫から引かずに作られる市場の現金と運転資金（1 回目は +129,131、2 回目は +150,631、その月の増減は別）。対照（再生成しない 2 か月）は測っていない。

T4 の残りの答え: **引き継がれない。** 荷だけが残るので、着いた時に `releaseEscrow` と `settleArrival` は、新しい帳簿に無い取り置きを使えない。

### 3.2 原因（コード）

- `Markets.generate(true)` は市場の記録を丸ごと新しくする。`marketTreasury`・`foodLedger`・`goods`・`claims` は前の記録と一緒に捨てられる。成約（`setDeals([])`）と商人の輸送手段（`MerchantTransportAssets.clear()`）も消す。
- `FoodProduction.seedFoodLedgerBootstrap()` は、市場の現金と運転資金を「町の金庫の合計 × 割合」で作るが、町の金庫からは引かない。
- 農村の家計のお金は、次に読まれた時に `rural.seed` で作られる。
- 荷（隊商と輸出倉庫）は残り、`readdressTrade` が行き先の番号だけを直す。荷の側の `lockedCapital` と `escrowAmount` は残る。
- 輸送手段の建造注文も消す（`TransportAssetOrders.clear()`）。着工した注文は、資材費と工賃を市場の現金・運転資金から先に払い、工賃を `reservedWages`、資材を `reservedMaterials` に持つ。`reservedWages` は `readMoneyBalances()` に入らないので、消えても §3.1 の総額に出ない。
- 最後に `SaltLogistics.generate()` が塩田を作り直す。塩の荷（`SaltShipment`）と国ごとの塩の台帳を消し、塩田の持ち主を国に戻し、塩田の番号（`Saltworks.i`）を振り直す。塩の未払い（`claims.salt`）は塩田の番号で債権者を指すので、別の塩田への債務になるか、`settleSalt` で消える。

### 3.3 入口の一覧

| 入口 | 動くもの | 今の性質 | 目指す性質 |
| --- | --- | --- | --- |
| Tools と Markets Overview の Markets | `regenerateMarketNetwork`（後者は設定により `Production.produce` も） | 荷は組み替え、資金は初期化 | **組み替え**（決定） |
| Goods Editor の商品の編集 | 同じ + `Production.produce` | 同じ | 市場を作り直さない（T13）。2026-12-04 に済み（§12） |
| 火薬時代の切り替え | 商品・市場・軍の資源・生産 | 同じ | 商品の表だけ更新。2026-12-04 に済み（§12） |
| Tools の Economy | 経済のほぼ全部 | 初期化だが、荷・町や国の金庫・家計が残る | **初期化**（§4.3）。2026-12-04 に済み（§14） |
| Tools の Production | 生産・徴税・金工 | 余分の 1 か月 | §7 の 2。時間が始まった後は断る（2026-12-04、§12） |
| Tools の Goods、Minerals、Currency | 商品の分布、鉱床、造幣 | 直後の総量は変わらない | 今のまま。翌月以降を確かめる |
| Tools の Burgs | ロックしない町を新しい記録にし、番号を振り直す | 関数の中に、町の金庫・市場・家計の引き継ぎが無い（読んだだけ） | 時間が始まった後は初期化と組（§13.4 B）。2026-12-04 に済み（§15） |
| Tools の Population | 町の人口を計算し直す | 関数の中に、家計や在庫を合わせる処理が無い（読んだだけ） | 同上（§15） |
| Tools の States | 国の記録を作り直す。ロックした国は番号が変わる。ほかの国は新しい記録で、国庫の項目が無い | 同上 | 同上（§15） |
| Tools の Settlement Pattern | 町・国・道・宗教・州・軍を作り直す | 同上 | 同上（§15） |
| Tools の Provinces、Cultures、Religions、Routes、Rivers、Military | 州、文化、宗教、道、川、軍 | 経済への影響は調べていない | 未定 |
| World Configurator の適用（`updateWorld()`） | 気温・降水・海流・川（`Rivers.generate`）・バイオーム（`Biomes.define`）を作り直す。時間が始まった後も使える | 経済へ知らせない。家畜の目標はその都度今のバイオームを読むが、地図上の特産品（`goodColumn`）は古いまま。お金と物の総量は変わらない | 環境の変化への移行（[regeneration-after-start.md](regeneration-after-start.md)） |

## 4. 設計

### 4.1 守ること（すべての再生成の検査）

組み替えの前後で、次が一致する。

1. **お金**: `readMoneyBalances()` の合計に、口座の外にあるお金——輸送手段の建造注文の `reservedWages`、護衛・駆除の契約の預け金（`EscortActiveContract.escrow`、`CullActiveContract.escrow`）、航海中の交易遠征の元手（`OverseasExpedition.buyCost`、`purpose === "trade"` かつ `state === "outbound"` の分。植民 `colonizeInitial` は出航時の使い切り費用なので含めない）——を足したもの。口座の種類ごとの内訳は変わってよい。
2. **債権と債務**: 債務の合計が一致し、債権者が存在する。同じ市場どうしになった分だけ相殺する。荷の側と帳簿の側の `tradeCapitalLocked`・`tradeEscrow` が、丸めの範囲で合う。対象は、市場の `claims`（塩の未払いは塩田の番号で指す）、他の市場の委託穀物（`FoodLedger.consignedGrain`、市場の番号で指す）、町の作業場の掛け（`BurgMarketLedger.craftCredit.owed`）、委託中の手工業品と干し草（`MarketTreasury.craftConsigned`、`ruralHayConsignedLots`）、商会への人物の出資元本（`TradeCapitalAccount.characterPrincipal`）。町の作業場の掛けは債権者の番号を持たず、いつも町の今の市場（`burg.market`）へ返すので、町が移ると債権者も移る。組み替えではこれでよいとする。
3. **商品**: 市場の棚（穀物と作物は穀倉）・輸出倉庫・途中の荷（隊商——港で船待ち中の荷は傷み `Caravan.loading.portSpoiledUnits` を引いた実効量——、塩の荷）・輸送手段の注文の `reservedMaterials`・精錬所の未販売の地金（`SmelterOperation.heldIngots`）・返す容器の台帳（`Market.returnableContainerLedger`）・農家の自家亜麻と自家羊毛（`Market.gardenFlaxStock`、`homeWoolStock`）・人物の所持品（`Character.inventory` と省略中の席の `PersonSlot.retainedAssets.inventory`）の合計が、商品ごとに一致する。**町の小売・卸の棚と町内の配送は足さない。** 市場の棚の内訳の写しなので、足すと二重になる（`GoodBalanceInterval` の注記と同じ）。代わりに、市場・商品ごとに、写しの合計が市場の棚と合うことを見る。
4. **持ち主**: 輸送手段・建造注文・商船（`MerchantTransportLedger.waterAssets`、`MerchantVesselOwnership`、Shipbuilding の `merchantHullOrders`）・商会・造幣所・塩田・鉱山・精錬所・後援の預託（`PatronageDeposit`）・家畜の来歴ロット（`slice.livestockLots`）・注文などが指す市場・町・国・鉱山が存在する。持ち主を離れた資産の帰属規則は [orphaned-asset-attribution.md](orphaned-asset-attribution.md)。

実物資産（建物・船・鉱山）は金額にしない。持ち主が存在するかだけを見る。

初期化では 1〜3 の代わりに、増減がすべて台帳に出て、`external` との出入りとして数えられることを求める。

### 4.2 市場の組み替え

月の途中でも起きる市場の新設（`addMarket`）と統合（`dissolveMarket`）には、すでに引き継ぎがある。再生成をこの 2 つの組み合わせとして行う。

1. **新しい中心の町を選ぶ**: 今の `createMarkets` の選び方を使う。記録はまだ変えない。
2. **番号を引き継ぐ**: 中心の町が同じ市場は、記録も番号も残す。中心が変わった市場は、古い市場と新しい市場が 1 対 1 に対応する時（新しい市場の領域に入った古い市場の中心が 1 つだけで、その中心が入った新しい市場もそれ 1 つの時）だけ番号を残す（案）。2 つの古い中心が 1 つの新しい市場に入る時は、片方を残し、もう片方を 4 で吸収する。番号が変わらなければ、T1・T2・T4 で直した付け替えの大半が要らなくなり、商会と人物の名簿の席（`market:<番号>`）の食い違いも減る。
3. **領域を塗り直す**: 新しい市場の記録を作り、前の領域と比べて、農村の家計・農家の自家繊維（`gardenFlaxStock`、`homeWoolStock`）・食料を移す。農村の家計は、`moveRuralPursesWithFarms` をそのまま使わない（§9 の 2）。塗り直す前の市場ごとの農村の人口と家計の額を先に固定し、セルの移った人口の割合で一度に分け、その場で新しい市場の `foodLedger` へ入れる。自家繊維も同じ割合で分ける。
4. **無くなる市場を吸収する**: `absorbMarketHoldings` で、中心を引き継ぐ市場へ現金・運転資金・取り置き・固定した資金・債権・債務・在庫・穀倉・輸送手段を移す。荷の番号も同じ市場へ付け替えるので、荷の側と帳簿の側がそろう。
5. **後に続く市場が無い新しい市場**: 新設と同じく、町の金庫から元手を受け取る（`NEW_MARKET_TOWN_CAPITAL_SHARE`）。`seedFoodLedgerBootstrap` の資金作りは呼ばない。
6. **市場を指す記録の付け替え**: 今の `replaceMarkets` が行う付け替え（荷、植民地・鉄道・注文、採石場・火山・建設、造幣所、金工）に加え、次を行う。
    - 塩: `SaltLogistics.generate()` を呼ばない。塩田の `marketId` を領域から付け直し、塩の荷（`fromMarketId`・`toMarketId`）を付け替える。塩田の番号と持ち主は変えない。
    - 輸送手段の建造注文: 消さずに `marketId` と役畜の持ち主のキー（`fleet:<marketId>:…`）を付け替える。
    - 商船: `waterAssets`、`MerchantVesselOwnership`、Shipbuilding の `merchantHullOrders` を付け替える。
    - 鉱山と精錬所: `MineOperations.reanchorOperations()` を呼ぶ。今は翌月の生産まで古い市場のまま。精錬所を作り直す `SmelterOperations.generate()` は、移った精錬所の未販売の地金（`heldIngots`）を捨てるので、移しても地金を残す。
    - 家畜の来歴と枝肉: `slice.livestockLots` と `slaughter.portions` の `marketId`・`locationId: "market:<番号>"`・`ownerId: "fleet:<番号>:…"` を付け替える（物理在庫ではないが、外れると個別屠畜の来歴検査が通らない）。
7. **報告**: 組み替えでは `restartSettlementPeriod()` を呼ばず、動きを台帳に出す。

気を付けること:
- 通常の統合（`updateLowRuralWealthMonths` の後）は、商人の船を持つ市場を避ける（`marketTrafficInFlight`）。再生成では避けられないので、船の持ち主の付け替えが要る。
- 町の家計（`BurgMarketLedger.householdWealth`）と作業場の掛けは、町について移す。棚は下の通り。
- `moveProvisionsToNewMarkets` は穀物と塩だけを移す。ほかの在庫は元の市場に残る。新しい市場の棚は、最初はほぼ空になる。
- 町が別の市場へ移る時、町の棚の写しだけを移すと、写しと市場の棚が合わなくなる。在庫は元の市場に残し、両方の市場で `markRetailInventoryDirty()` を呼んで写しを張り直す（案）。市場の棚ごと町に付けて移すなら、`market.goods` も同じ分だけ動かす。
- `absorbMarketHoldings` の漏れ: 吸収する側に `foodLedger` がある時、委託穀物（`consignedGrain`）・教区の十分の一税の穀物（`parishGrainStore`）・教区の施し金（`parishAlms`、`parishAlmsPending`）・領主の取り分の累計（`lordsDuesAccrual`）を移さない。返す容器の台帳（`returnableContainerLedger`）は何もしない。ほかの市場の `consignedGrain` のキーも付け替えず、同じ市場になった分を相殺しない。月の中の統合でも起きるので、直すと普段の遊びの数値も変わる。

### 4.3 経済全体の初期化

`economy` は、途中の荷・輸出倉庫・予約・債権・注文に加え、護衛・駆除の契約（`escortActiveContracts`、`cullActiveContracts`）と航海中の海外遠征（`overseasExpeditions`）を先に片付け、お金と所持品の持ち主（町・国・家計・ギルド・商会・人物）をどこまで開始時に戻すかを決めてから作る。今は一部だけが戻るので、繰り返すとお金が増える。§7 の 1 と [orphaned-asset-attribution.md](orphaned-asset-attribution.md)。

2026-12-04 に決定（ユーザー）: 経済の状態は全部作り直す。時間が始まった後に作られた建物・知識・家畜の群れも開始時に戻る。結果は §14。

## 5. 進める順

| 段 | 内容 | 完了の条件 |
| --- | --- | --- |
| 1 | 検査: §4.1 の 4 つを読む関数とテスト。市場の再生成に掛け、今は失敗することを確かめる | 数値が §3.1 と合う（2026-12-04 に済み。§10） |
| 2 | 市場の組み替え（§4.2）。T4 の残りと T9 を閉じる | 検査が通る。3 回の再生成でも、直前と直後のお金の総額が同じ（2026-12-04 に済み。§11） |
| 3 | 商品の編集（T13）と火薬時代の切り替え | 同上（2026-12-04 に済み。§12） |
| 4 | 町・国・人口の再生成を測り、害の大きい順に直す。ブラウザで測る（`tools.ts` は画面側） | 測った表（2026-12-04 に計測。§13。§13.4 は B に決定。直しは段 5 の後） |
| 5 | 経済全体の初期化（§4.3） | 増減がすべて `external` に出る（2026-12-04 に済み。§14） |
| 6 | 時間が始まった後の Burgs・Settlement Pattern・States・Population を、経済の初期化と組にする（§13.4） | 押した後の検査で、増減がすべて `external` に出る（2026-12-04 に済み。§15） |
| 7 | 同じ 4 つで、経済の外（Characters・Nobility・Shipbuilding）の町・国・州の番号を、設定に従って付け替えるか初期化する（§16） | 押した後に、古い番号を指す記録が無い。経済の検査（段 6）も通る（2026-12-04 に済み。§17） |

T3（輸出倉庫の荷）は再生成しなくても起きるので、この計画と別に進められる。

## 6. 校正への影響

再生成を呼ばない計測には、ここに挙げた増減は入らない。`scripts` と `docs` の計測スクリプトを `regenerateMarketNetwork`・`name: "regenerate"`・`target: "markets"` で検索し、当たったのは [check.mts](../../analytics/settlement-browser-check-20261203/check.mts)（再生成の確認用）だけだった。ほかの書き方の呼び出しは探していない。

## 7. 決めること

1. **（2026-12-04 に決定、ユーザー: 戻す）** `economy` の初期化で、町・国・家計・人物のお金も開始時に戻す。町・国・家計・人物・ギルド・領主（`lordPurse`）のお金に加え、国債（`publicDebt`、`foreignDebt`）、商会への人物の出資（`tradeCapitalAccount.characterPrincipal`）、未払いの海軍の賃金、人物の所持品（`Character.inventory`、`characterInventoryCostBases`）も戻す。片側だけ残すと、貸し手と借り手が食い違うため。段 5 で行う。
2. **（2026-12-04 に決定、ユーザー: A）生産の再生成（Production）を、時間が進んでいる世界でどう扱うか。** B は、再生成のつもりで押すと日付が進むので使い手から見て意味が通らず、採らない。C は、値段を作り直すと持ち物の評価額が変わるので、お金が湧いたり消えたりするのと同じことになる。そのため A とする。A と C のどちらがよいかは、時間が始まった後の再生成の機能そのものを決めないと分からない。その設計は [regeneration-after-start.md](regeneration-after-start.md) で行う。この計画では無害にするだけにとどめる。
    - 何が起きるか: 生産の再生成は、毎月の決済のうち 2 つを、日付を進めずに 1 回動かす。
        - 生産（`Production.produce()`）: 市場が農家から収穫を買い、鉱山・精錬所・町の工房が作り、市場どうしの取引を組む。
        - 国の月の財政（`Taxes.collectTaxes()`）: 税を取り、俸給・生活費・軍の維持費を払う。
    - そのため、押すたびに「1 か月分の生産と財政」が余分に起きる。次に時間を進めると、その月の分がまた起きるので、同じ月を 2 回数えることになる。2101 では 1 回押すと国庫の合計が 166,173 → 132,811 になった（§3.1）。
    - 入口: Tools の Production、Markets Overview の「生産と取引を再生成」と「市場を再生成」（生産も再生成する時）。Goods Editor の商品の編集と、火薬時代の切り替えでも、市場の再生成の後に続けて動く。
    - もともとの役目: 地図を作った直後（時間が始まる前）に、最初の生産と取引を作ること。その時は、まだ 1 か月も動いていないので二重にならない。
    - 選べること:
        - A. 時間が始まった後は使えなくする。地図の生成直後だけ今と同じに動く。商品の編集や火薬時代の切り替えの結果は、次の月の決済から生産に出る。いちばん単純で、余分な月が起きない。
        - B. 「1 か月進める」に置き換える。押すと日付も 1 か月進み、普通の月と同じに決済する。二重にはならないが、再生成のつもりで押すと時間が経つ。
        - C. 物とお金を動かさず、値段や取引の予定など、計算し直すだけの値だけを作り直す。商品の編集の結果がすぐ画面に出るが、生産の処理の中で、動かす部分と計算だけの部分を分ける作業が大きい。
        - 案: A。→ A に決定。

## 8. 確かめていないこと

- 2101 の 1 枚だけで測った。2201・2203、小さな地図、オフの地図では測っていない。
- 口座に無いお金と在庫: `economy` などの主なスライスをコードで読んだ範囲では（[orphaned-asset-attribution.md](orphaned-asset-attribution.md)）、口座の外のお金は輸送手段の注文の `reservedWages`、護衛・駆除の契約の預け金（`escrow`）、航海中の交易遠征の元手（`buyCost`、`purpose === "trade"`）の 3 種。家畜の荷（`slice.livestockLots`）は物理在庫ではなく来歴の写し（付け替えは必要）。実測はまだ。
- `currency`・`goods`・`minerals` の翌月以降。
- 地図側の再生成（Burgs、Population、States など）は、関数を読んだだけ。
- `absorbMarketHoldings` を再生成の規模で使った時に、保存されるか。段 1 の検査で確かめる。

## 9. レビューで分かったこと（2026-12-04）

Gemini のレビューの指摘を、コードで確かめた。家畜の荷のほかは、すべてコードと合っていた。§3〜§8 に反映した。

| 番号 | 指摘 | 判定 |
| --- | --- | --- |
| 1 | `SaltLogistics.generate()` が塩の荷・持ち主・番号を作り直し、塩の未払いの債権者が変わるか消える | 正しい。§3.2、§4.2 の 6 |
| 2 | `moveRuralPursesWithFarms` は、受け取る市場が新しい時に移すのを翌月へ延ばす（`pendingFarmMoves`）。その間に元の市場を吸収すると、翌月に引く元が無い。元の市場の農村が 2 つ以上の市場に分かれると、`takeFromFormerMarkets` の割合が `points / (points + 残り)` で、無くなる市場の残りは 0 なので、最初の市場が全額を持っていく | 正しい。§4.2 の 3。後者は月の中の統合（`dissolveMarket`）でも起きる。お金は保存されるが、分け方が偏る |
| 3 | 町の棚は市場の棚の写しなので、総量に足すと二重になる。町の棚だけを移すと写しが合わない | 正しい。§4.1 の 3 を直した。§4.2 |
| 4 | 輸送手段の建造注文と商船の注文が消える。`reservedWages` は口座の合計に入らない | 正しい。§3.2、§4.1、§4.2 の 6 |
| 5 | 統合の引き継ぎ漏れ（委託穀物、教区の穀物、領主の取り分の累計、町の作業場の掛け、返す容器、精錬所の地金）、鉱山と精錬所の付け替えが無い | 正しい。家畜の荷は `slice.livestockLots` の来歴の写しで、付け替えが要ることを確認した。精錬所は、移ると `SmelterOperations.generate()` が地金を捨てる。これは月の中で鉱山が移った時にも起きる |
| 軽微 | 番号を残す条件を 1 対 1 に。初出の識別子の併記 | 正しい。§4.2 の 2、§3.1 |

月の中でも起きる不具合（2 の後者、5 の統合の漏れと精錬所の地金）は、再生成だけの問題ではない。段 2 で直す時に、普段の遊びの数値が変わる。

## 10. 段 1 の結果（2026-12-04）

### 10.1 作ったもの

- `readRegenerationBalance()`（`src/extensions/economy/generators/regenerationBalance.ts`）: §4.1 の 4 つを読む。
    - お金: `readMoneyBalances()` の口座の種類ごとの額と、口座の外のお金（`OffAccountMoney`: `reservedWages`、護衛・駆除の `escrow`、航海中の交易遠征の `buyCost`）。
    - 債権と債務: 種類ごとの合計（`CLAIM_KINDS`。市場の `claims` の 9 種、`consignedGrain`、`craftCredit.owed`、`craftConsigned`、`ruralHayConsignedLots`、`characterPrincipal`）と、`tradeCapitalLocked`・`tradeEscrow` の帳簿の側と荷の側。
    - 商品: 保ち方ごとの量。`good:<番号>`（市場の棚と穀倉、輸出倉庫、隊商（港の傷みを引く）、塩の荷、注文の `reservedMaterials`、精錬所の `heldIngots`、人物と省略中の席の所持品）、`container:<種類>`（返す容器）、`home:flax`・`home:wool`、`rural:grain`（農村の家計の食料の備蓄）、`parishGrain:<作物の番号>`（教区の十分の一税の穀物）。町の棚の写しは足さず、`validateRetailInventory()` で市場の棚と合うかを見る（写しを張り直す前は見ない）。
    - 持ち主: 市場・町・国・人物・塩田を指す記録のうち、指す先が無いもの。Shipbuilding の `merchantHullOrders` は拡張をまたぐので、呼び出し側が市場の番号を渡す。
- `compareRegenerationBalance(before, after, { cancelledClaims })`: 破れた項目を返す。お金は総額、債権は種類ごと（同じ市場どうしで相殺した分を `cancelledClaims` で引く）、帳簿の側と荷の側は直後の世界の中で、商品は保ち方ごと、持ち主は直後に新しく無くなったものだけ。許容差は 0.01 か額の 100 万分の 1。帳簿の側と荷の側は、行ごとの 2 桁の丸めが積もるので、足した行の数 × 0.005 とする（2101 で、再生成しなくても 0.03 ずれていた）。
- テスト `src/simulation/regenerationBalance.node.test.ts`: `sim-golden.fmg` を 1 か月進め、自分自身との比較が空であること（動いている世界は検査に通る）と、市場の再生成でお金と商品が破れることを確かめる。段 2 で「破れが無い」に変える。`REGEN_MAP`・`REGEN_MONTHS`・`REGEN_OUT` で別の地図を測れる。

### 10.2 §3.1 との照合（地図 2101、3 か月、2 回）

再生成の前の値は §3.1 と同じ（お金 892,305、市場の現金 30,810、運転資金 17,443、農村の家計 189,676、取り置き 903、固定した資金 3,914、塩の未払い 946）。口座の外のお金は 0。持ち主の欠けは前も後も 0、町の棚の写しの食い違いも 0。

直後は、市場の場所が乱数で変わるので、回ごとに違う。

| 項目 | §3.1 | 1 回目 | 2 回目 |
| --- | ---: | ---: | ---: |
| お金の総額 | 830,876 | 834,114 | 851,292 |
| 市場の現金 | 152,763 | 153,855 | 171,532 |
| 運転資金 | 24,621 | 26,766 | 26,267 |
| 農村の家計 | 0 | 0 | 0 |
| 取り置き・固定した資金（帳簿の側 / 荷の側） | 0 / 903、0 / 3,914 | 同じ | 同じ |
| 町の金庫 | — | 137,553 → 137,574 | 同じ |

形は §3.1 と同じ。町の金庫の +21 は §3.1 では見ていなかった（原因は調べていない）。

### 10.3 §3.1 に無かった破れ

検査で新しく分かった。どれも直後に 0 になる。

| 対象 | 前 |
| --- | ---: |
| 農村の品物の未払い（`claims.ruralGoods`） | 1,438 |
| 町の委託品の売上の未払い（`claims.craft`） | 414 |
| 委託中の町の品（`craftConsigned`、委託値段で） | 8,526 |
| 農家の干し草の委託（`ruralHayConsignedLots`、ロット） | 81,166 |
| 他の市場の委託穀物（`consignedGrain`、単位） | 791 |
| 交易の未払い（`claims.trade`） | 4 |
| 人物の出資元本（`characterPrincipal`） | 26 |
| 教区の十分の一税の穀物（`parishGrainStore`、9 作物の合計） | 約 98,000 |
| 返す容器（樽・陶器など） | 約 93,000 |
| 農家の自家亜麻・自家羊毛 | 15,880・60 |

商品は、基準の値段で 404,495 → 377,826（2 回目。途中の荷などを含むので §3.1 の市場の在庫 379,788 → 353,539 より大きい。減り方は同じくらい）。穀物の作物は、大麦 92,630 → 2,658、燕麦 53,392 → 3,568、ライ麦・豆は 0 になり、小麦が 73,611 → 295,012 に増える。

穀倉の主食は、作物の違いを持たない共通の単位（ロット）で数える（`FoodProduction` の注記、`nutritionAudit.ts` は穀物を 1 つの `GRAIN_KCAL_PER_KG` で数える）。そのため作物の入れ替わりは熱量では食い違わない。ただし量が合わない。`seedFoodLedgerBootstrap` は、`Markets.generate(true)` で穀倉を失った市場ごとに、前の在庫を見ずに穀倉を作る。量は、町の需要の 6 か月分か、次の収穫までのつなぎと輸出の予備の大きい方。中身は小麦だけ（`wheat.age0`・`age1`）。さらに全市場の穀倉が無いので、`seedRuralHouseholdFoodStock(true)` が農村の家計の食料の備蓄も 1 年分（`RURAL_HOUSEHOLD_FOOD_RESERVE_YEARS`）に戻す。

| 3 回目の計測（2026-12-04、2101） | 前 | 直後 |
| --- | ---: | ---: |
| 穀倉の主食（8 作物の計、ロット） | 267,707 | 301,391 |
| 教区の十分の一税の穀物 | 98,268 | 0 |
| 農村の家計の食料の備蓄（`rural:grain`） | 1,748,560 | 1,329,070 |

この計測では収穫の後で備蓄が 1 年分を超えていたので減った。飢饉で穀倉と備蓄が減っている時に再生成すると、町の 6 か月分の小麦と農村の 1 年分の備蓄が、どこからも引かれずに作られる。再生成はどれもプレイヤーの操作（Tools、Markets Overview、Goods Editor、Military Options の火薬時代の切り替え）で、時間を進める間に自動では起きない。読み込みの時の火薬時代の再生成も、2026-12-02 に外してある（`simulation.ts` の注記）。§4.2 の組み替えでは `seedFoodLedgerBootstrap` を呼ばず、穀倉と備蓄を移すので、段 2 で無くなる。

農村の家計の食料の備蓄は、段 1 の最初の版では検査に入っていなかった。`rural:grain` として足した。

小さな地図（`sim-golden.fmg`、1 か月）でも、お金は 60,735 → 29,856 と半分になる。農村の家計が消える額が、市場の現金の作られる額より大きい。

### 10.4 段 2 へ

段 2 では、テストの期待を「破れが無い」に変え、`cancelledClaims` に相殺した額を渡す。§10.3 の項目も §4.2 の引き継ぎの対象に入れる（多くは `absorbMarketHoldings` が移すもので、領域の塗り直しで消えないようにする）。直後の値が乱数で変わるので、2101 では 2 回以上測る。

## 11. 段 2 の結果（2026-12-04）

### 11.1 変えたこと

- **市場の再生成を組み替えにした。** `regenerateMarketNetwork()` は `repartitionMarkets()`（[marketRegeneration.ts](../../../src/extensions/economy/generators/marketRegeneration.ts)）を呼ぶ。Tools と Markets Overview の Markets、Goods Editor、火薬時代の切り替えはどれもここを通る。`economy` の初期化（`replaceMarkets()`）は変えていない（段 5）。段 5 で `replaceMarkets()` は使われなくなり、消した。
    1. 中心の町は今と同じ選び方（`Markets.planMarketCenters()`。`createMarkets` から、記録を作らずに中心だけを返す部分を分けた。乱数の引き方は同じ）。
    2. 仮の番号で領域を計算し（`previewTerritories`、書き込まない）、古い中心がどの新しい領域に入るかを見る。新しい領域に古い中心が 1 つ以上あれば、中心が同じ市場、無ければ中心が最も近い市場が、記録と番号を残す（§4.2 の 2 の「1 対 1 の時だけ」より広い。2 つ入る時も 1 つは残す）。残りは吸収する。古い中心がどの領域にも入らない市場は、農地を最も多く受け取る市場へ吸収する。古い中心の無い領域は、新しい番号の市場になる。
    3. 領域を塗り、農村の家計・自家亜麻・自家羊毛を、塗る前の額で一度に分ける（`moveFarmHoldings`）。穀物と塩は `moveProvisionsToNewMarkets` で新しい市場へ移す。
    4. 吸収（`absorbMarketHoldings`）と、市場の番号を指す記録の付け替え（`readdressMarketHoldings`、`readdressTrade`）。鉱山は `MineOperations.reanchorOperations()` で領域から付け直し、動いた時だけ精錬所を作り直す。
    5. 新しい市場は、月の中の新設と同じく、町の金庫から元手を受け取る（`MerchantTradeCapital.ensureTradeCapital`）。`seedFoodLedgerBootstrap` は呼ばない。
    6. `regenerate` の `markets` と、Markets Overview の Markets（Production を一緒に動かさない時）は、`restartSettlementPeriod()` を呼ばない。動きは決済報告と Balance History に残る。コマンドの結果に、新しい番号・吸収・相殺した債権（`repartition`）を返す。
- **吸収の漏れを直した**（月の中の統合 `dissolveMarket` も同じ関数を通る）。
    - 穀倉の記録: 委託穀物（`consignedGrain`）、教区の十分の一税の穀物、教区の施し（`parishAlms`、`parishAlmsPending`）、領主の取り分の累計を移す。
    - 返す容器の台帳を足し合わせる。商船の参照（`waterAssets`）を吸収する市場の台帳へ移す。
    - 市場どうしの債権: 同じ市場になった交易の未払いと委託穀物は相殺し、額を返す（検査の `cancelledClaims`）。
- **市場の番号を指す記録の付け替えを 1 つにまとめた**（`readdressMarketHoldings`、[marketDissolution.ts](../../../src/extensions/economy/generators/marketDissolution.ts)）。月の中の統合も同じ関数を使う。
    - 町内の配送、塩の荷、輸送手段の建造注文、長く続く記録（`readdressStandingRecords`）。
    - 商船の持ち主（`MerchantVesselOwnership`）、商会の本拠、休止中の鉱山と精錬所。
    - 塩田: 領域から付け直す。`SaltLogistics.generate()` は呼ばないので、塩田の番号・持ち主・塩の荷・国ごとの台帳はそのまま残る。
    - 家畜の来歴ロット・枝肉・屠畜の受領書（`market:<番号>`、`fleet:<番号>:…`）。
    - 教区の財布（`lordPurses["parish:<番号>"]`）。
    - ほかの市場の交易の未払いと委託穀物のキー。
    - Shipbuilding の商船の注文（`merchantHullOrders`）: イベント `fmg:economy-markets-readdressed` を受けて、Shipbuilding 側で付け替える（`readdressMerchantHullOrders`）。
- **農村の家計の分け方**（T19、T22）: `moveRuralPursesWithFarms` を `moveFarmHoldings`（[householdWealth.ts](../../../src/extensions/economy/generators/householdWealth.ts)）に置き換えた。塗る前の額を、移った農村人口の割合で一度に分け、自家亜麻・自家羊毛も一緒に移す。受け取る市場に穀倉が無ければ空の穀倉を作って入れるので、翌月へ延ばす `pendingFarmMoves` は無くした。市場の新設・統合・国境の変更（`syncStateBoundedTerritories`）も同じ関数を使う。
- **精錬所の地金**（T21）: `SmelterOperations.generate()` は、精錬所の町や市場が変わっても `heldIngots` を残す。
- **国の調達の荷**（普段の遊びでも起きる不具合。今回見つけた）: 遠距離交易（`fmg-long-distance-trade`、新しい地図の既定は `on`）が `off` の時、国の調達の荷（`stateProcurement`）は商会の資金を固定しない（`requireCapital: false`）。それなのに荷に `lockedCapital` が書かれていた。着いた時は、固定していない額の 8% が運転資金に作られ、帳簿の `tradeCapitalLocked` は 0 で止まって合わなくなる。荷の側も 0 にした（[exportStaging.ts](../../../src/extensions/economy/generators/exportStaging.ts)）。`sim-golden` で、再生成の翌月に国の調達が出て、検査の帳簿の側と荷の側の差（14〜28）で見えた。
- 検査のテスト（[regenerationBalance.node.test.ts](../../../src/simulation/regenerationBalance.node.test.ts)）は、1 か月ずつ空けて 3 回再生成する。毎回、§4.1 の 4 つと、口座の種類ごとの増減が台帳に出た額と合うことを見る。決済報告のテスト（`settlementReport.node.test.ts`）は、再生成の後も期間が続く形に直した。

### 11.2 計測

| 地図 | 回 | 新しい番号 | 吸収 | お金の総額（直前 → 直後） | 商品（基準の値段） | 相殺 |
| --- | --- | --- | --- | --- | --- | --- |
| `sim-golden`（1 か月） | 1 | — | 5 → 4 | 60,735 → 60,735 | 193,544 → 193,544 | 0 |
| | 2 | 5、6 | — | 61,833 → 61,833 | 185,382 → 185,382 | 0 |
| | 3 | — | 5 → 1 | 61,798 → 61,798 | 230,094 → 230,094 | 0 |
| 2101（3 か月、1 回目） | 1 | 9 | — | 892,305 → 892,305 | 404,495 → 404,495 | 0 |
| | 2 | — | 9 → 8 | 891,990 → 891,990 | 422,892 → 422,892 | 0 |
| | 3 | — | — | 891,692 → 891,692 | 433,875 → 433,875 | 0 |
| 2101（2 回目） | 1 | 9 | 2 → 1、6 → 4 | 892,305 → 892,305 | 404,495 → 404,495 | 委託穀物 690.58 |
| | 2 | 10、11 | 9 → 7 | 891,945 → 891,945 | 428,028 → 428,028 | 0 |
| | 3 | — | — | 891,610 → 891,610 | 466,845 → 466,845 | 0 |

債権の種類ごと、商品の保ち方ごと（教区の穀物・返す容器・自家繊維・農村の家計の食料の備蓄を含む）、持ち主、町の棚の写し、口座ごとの台帳もすべて合った。T9 の形（再生成のたびに +13〜17 万）は起きない。直前の総額の変化は、その月の動き。

### 11.3 残したこと

- **Goods Editor と火薬時代の切り替え**: 市場の部分は組み替えになったが、続けて `Production.produce()` を動かし、`restartSettlementPeriod()` も呼ぶ（§7 の 2、段 3）。Markets Overview の Markets も、Production を一緒に動かす時は同じ。
- **市場の番号を残す条件**: §4.2 の 2 の「1 対 1 の時だけ」でなく、古い中心を含む新しい市場は、どれも 1 つの番号を残す。名簿の席（`market:<番号>`）と商会は、残した番号のまま、新しい中心の町に付く。中心が変わった時の会長と支配人の扱いは変えていない（T4 の「商会」）。
- **町の棚の写し**: 両方の市場で写しを張り直す印を付けた（`markRetailInventoryDirty()`）。直後の検査では、写しはもう張り直されていて、食い違いは 0。
- **農村の未払い**（`claims.ruralGrain` など、市場が自分の農家に負う分）は市場に残る。農地が別の市場へ移っても、債権者は元の市場の農家のまま。お金は保存される。
- **商船の注文が 2 つとも作りかけ**の時は、吸収される側の作りかけを残せない（`readdressMerchantHullOrders`）。この地図では起きていない。
- **確かめていない地図**: 国ごとに 1 つの市場の地図（`frontier`・`marches`・`scattered`。`assignMarketsToStateTerritories`）、海外遠征・商船・塩の荷のある小さな地図、遠距離交易が `off` の 2101。
- **ブラウザ**: [check.mts](../../analytics/settlement-browser-check-20261203/check.mts) は動かしていない。

## 12. 段 3 の結果（2026-12-04）

### 12.1 変えたこと

時間が始まったかは、`simulationContext.tickCount > 0`（保存データに入る）で見る。既存の `isUnadvancedWorld()`（[worldBirthHerds.ts](../../../src/extensions/economy/generators/worldBirthHerds.ts)）を、`canRegenerateProduction()`（[productionRegeneration.ts](../../../src/extensions/economy/generators/productionRegeneration.ts)）として使う。

- **生産の再生成（§7 の 2、A）**: 時間が始まった後は断る。
    - コマンド `regenerate` の `production` は、例外を投げる（`PRODUCTION_REGENERATION_AFTER_START`）。`economy` の初期化の中の生産は変えていない（段 5）。
    - 画面: Tools の Production、Markets Overview の「生産と取引を再生成」、Goods Editor の「生産を再生成」は、注意の吹き出しを出して何もしない。Markets Overview の「市場を再生成」は、生産も再生成する設定でも、市場の組み替えだけを行い、同じ吹き出しを出す。
    - 時間が始まる前は今と同じで、生産を作り直し、決済報告の期間を切り直す（`restartSettlementPeriod()`）。
- **Goods Editor（T13）**: 商品の追加・編集・既定に戻すで、市場の組み替え（`regenerateMarketNetwork()`）を呼ばない。追加と編集は、その商品の地図上の配置（`Goods.regeneratePlacement`）だけを作り直す。既定に戻すは今と同じく全商品の配置（`Goods.generate()`）。市場の商品の行と値段は、毎月の生産の中の `Markets.initializeMarketPrices()` が作るので、時間が始まった後は翌月の決済から出る。
- **火薬時代の切り替え**（`refreshGunpowderEra`）: 市場の組み替えをやめた。市場は火薬時代に頼らない。
    - 時間が始まった後: 火薬の商品（`isGunpowderEraGood`: 硫黄・火薬・大砲・弾丸・マスケット銃）の配置だけを作り直し、軍の資源の台帳（`MilitaryResources.generate()`。前の在庫と未充足は残す）と人物の商いを合わせる。生産、金工の台帳の作り直し（`MetallurgWork.generate()`）、金工の月の決済と資材の注文は動かさない。`MetallurgWork.generate()` は、装備の数を満たした状態で作り直し、作りかけの注文を捨てるので、装備が湧き、作業が消える。足りない装備の記録は、翌月の `MetallurgWork.settleMonthly()` が 0 から作り、注文を出す。決済報告の期間は切らない。
    - 時間が始まる前: 今と同じく全商品の配置と生産・金工を作り直す（市場の組み替えだけを外した）。
    - 隊商の積荷から無効になった商品を捨てる処理を外した。積荷は荷の側の価値と固定した資金を持ったまま消えていた。着いた荷は、商品が有効かを見ずに市場の棚へ入る。無効な商品の在庫は棚に残り、売り買いされない。
- **商品の検査の読み**: `currentStocks()`（[goodsBalanceLedger.ts](../../../src/extensions/economy/generators/goodsBalanceLedger.ts)）は、無効な商品も含めて市場の棚を数える。今までは有効な商品だけを数えたので、火薬時代を切ると棚の在庫が消えたように読めた（`sim-golden` で 2 品目、0.37 → 0.09 と 0.27 → 0.05）。技術で商品が有効になった月にも、棚の在庫が湧いたように読めていたはず（確かめていない）。Goods Balance の表に出す行は、今までどおり有効な商品だけ。

### 12.2 テスト

- [regenerationBalance.node.test.ts](../../../src/simulation/regenerationBalance.node.test.ts) に、火薬時代を切ってから戻す検査を足した。毎回、§4.1 の 4 つ、口座の種類ごとの増減が台帳に出た額と合うこと、市場の番号と中心、隊商の番号・買い手・量が変わらないこと、翌月の決済報告の残差（`conservation.money`、`conservation.goods`）が 0 であることを見る。最後に、生産の再生成が断られることを見る。
- `settlementReport.node.test.ts` の、火薬時代の切り替えが新しい市場へ荷を付け替えることを見るテストは、市場を組み替えなくなったので外した（上の検査に移した）。
- `goodsEditorRegeneration.test.ts` と `markets-overview.test.ts` を、市場を作り直さないこと、時間が始まった後に生産を再生成しないことに合わせた。`markets-overview.test.ts` は、段 2 で「生産を伴わない市場の再生成は期間を切らない」にした時から失敗していた。

### 12.3 計測

| 地図 | 切り替え | 検査 | 翌月の報告の残差 |
| --- | --- | --- | --- |
| `sim-golden`（1 か月） | 切る → 戻す | 破れなし | 0 |
| 2101（3 か月） | 切る → 戻す | 破れなし | 0 |

どちらも、市場の番号と中心、隊商は変わらなかった。テストの期待で見ただけで、額の読みは残していない。

### 12.4 残したこと

- **商品の削除**（`goods.remove`）: 地図上の配置は消すが、市場の棚・途中の荷・人物の所持品にある在庫はそのまま残り、`Goods.get()` で見つからない番号になる。既定に戻す（`Goods.restoreDefaults()`）で消える独自の商品も同じ。在庫をどうするか（売り払う・捨てる・残す）は、[regeneration-after-start.md](regeneration-after-start.md) §3.4 の「合わなくなった物」の問いと同じなので、そちらで決める。
- **商品の値（`value`）の編集**: 時間が始まった後は、翌月の値段の計算から効く。持ち物の評価額が変わるのは §7 の 2 の C と同じ問題で、ここでは扱わない。
- **火薬時代を切った後の装備**: マスケット銃などの金工の台帳と軍の在庫は残り、使われない。戻すと続きから使う。
- **ブラウザ**: Military Options と Goods Editor からは動かしていない。

## 13. 段 4 の計測（2026-12-04）

### 13.1 測り方

[measure.mts](../../analytics/regeneration-map-side-20261204/measure.mts) がブラウザで小さな地図を作る。条件は種 424242、`mapScope: province`、1,500 セル、Settlement pattern は Standard、Cultures set は European、拡張は characters・economy・nobility・shipbuilding。2 か月進めた後、Tools の再生成のボタンを 1 つずつ押す（`react-tool-action`、確認は省く）。押す前と後に `readRegenerationBalance()` を読み、`compareRegenerationBalance()` に掛ける。次の対象の前に 1 か月進める。読みは [seed-424242.jsonl](../../analytics/regeneration-map-side-20261204/seed-424242.jsonl)。`rankCells` を直す前の読みは `seed-424242-before-fix.jsonl`。

前の対象の影響を受けたまま続けるので、Settlement Pattern の行は Burgs の後の世界での値になる。1 枚、1 回の計測。

### 13.2 結果（害の大きい順）

| 対象 | お金の総額（前 → 直後） | 破れ | そのほか |
| --- | ---: | --- | --- |
| Burgs | 889,146 → 379,879（−57%） | お金、持ち主 1,000 | 町の金庫（`burg.treasury`）が −509,267。町は 98 → 52、町の人口は 215 → 130。持ち主が無くなった記録は、委託中の町の品（`craftConsigned`）905、町の台帳 46、町の委託品の売上の未払い（`claims.craft`）44 など。翌月にさらに町の家計（`urbanHousehold`）が −194,370。町の棚の写しが市場の棚と合わなくなり、翌月の後も直らない（351 品目） |
| Settlement Pattern | 180,522 → 170,329 | お金、債権、商品（棚の写し） | 町の金庫 −8,230、国庫 −1,964。Burgs の後に測ったので、棚の写しの破れは前から続くもの |
| States | 916,227 → 889,223（−3%） | お金 | 国庫 −26,675、部門の財布 −329。国の記録を作り直し、ロックした国の番号も振り直す（`state.i = newId`）ので、国の番号で引く経済の記録が別の国を指しうる |
| Population | 変わらない | なし | 町の人口を式で決め直す（215 → 528）。人の数は台帳を通らずに増える。修正前は農村の人口が 0 になった（§13.3） |
| Rivers、Routes、Cultures、Religions、Provinces、Military | 変わらない | なし | 翌月の動きも、再生成しない月と同じ形 |

### 13.3 直したこと

- **農村の人口が消える**: `rankCells()`（[main.ts](../../../src/main.ts)）は、適地の点数（`cells.s`）を出す前に、農村の人口と年齢層の配列（`cells.pop`、`children`、`maleAdults`、`femaleAdults`、`elders`）を 0 で作り直す。地図の生成では、この後に開始時の集落（Settlement pattern）が人口を入れる。Tools の Population と Burgs も `rankCells()` を呼ぶので、押すと農村の人口が全部 0 になり、Settlement Pattern を押し直すまで戻らなかった（修正前の計測で、Population の後に 6,530 → 0）。`rankCells({ keepPopulation: true })` を足し、Tools からはこれを呼ぶ。修正後は 6,530 → 6,525（その月の動きの分）。時間が始まる前でも起きていた。

### 13.4 決めること（2026-12-04 に決定、ユーザー: B。Population も同じ扱い）

Burgs、Settlement Pattern、States は、町や国の記録を新しい物に入れ替える。お金と債権を移す先は、町や国が消えた時の帰属の規則（[orphaned-asset-attribution.md](orphaned-asset-attribution.md) §3.4）と同じ問いになる。その規則の §4 の 2〜4 は 2026-12-04 に決まった。時間が始まった後に、この 3 つをどう扱うかを決める。

- A. 時間が始まった後は使えなくする（§7 の 2 の A と同じ）。地図の生成直後だけ今と同じに動く。
- B. 経済の初期化（段 5、§4.3）と組にする。押すと経済も開始時から作り直し、増減を `external` に記録する。
- C. 組み替えにする。消える町・国の資産を §3.4 の規則で移す。§4 の 2〜4 を先に決める必要がある。番号を振り直すので、町と国の番号で引く記録すべての付け替えが要る。

Population は、お金を動かさないが、人の数を台帳の外で変える。時間が始まった後の扱いは、同じ問いに含める。
→ **B に決定。** Population も町・国と同じ扱いにする。初期化（段 5）が先に要るので、段 5 を済ませてから、時間が始まった後のこの 4 つを「経済の初期化と組」にする。時間が始まる前は今と同じに動く。


## 14. 段 5 の結果（2026-12-04）

### 14.1 決めたこと（2026-12-04、ユーザー: 全部作り直す）

初期化で、経済のスライスを空にし、地図の生成と同じ手順で作り直す。開始時と同じになり、生成と同じコードを通るので食い違わない。段 6 で町や国の番号が変わっても、古い番号を指す建物が残らない。時間が始まった後に作った鉄道・工場・知識・家畜の群れは消える。消えるお金と物は台帳に出す。

選ばなかった案: お金と物だけを戻し、建物・知識・群れ・耕地の整備を残す。今の範囲（鉱山・宿・上水・金工などの一部だけを作り直す）のまま漏れを直す。

### 14.2 変えたこと

- **入口**: コマンド `regenerate` の `economy`（Tools の Economy）は、`initializeEconomy()`（[simulation.ts](../../../src/extensions/economy/simulation.ts)）を呼ぶ。`goods`・`minerals`・`currency`・`production`・`markets` は変えていない。
- **手順**（[economyInitialization.ts](../../../src/extensions/economy/generators/economyInitialization.ts)）:
    1. 片付け（`clearEconomyForInitialization`）。
        - お金: 口座をすべて accounts.ts の関数で 0 にする（チャネル `economy.initialize.reset`）。市場の現金・運転資金・取り置き、農村と町の家計、ギルド、領主・州・教区の財布、町の金庫、国庫・君主の家政の財布・部局の財布、人物の現金（個人の現金口座と役職の溜め、結び付いていない人物の `wealth`）。人物は口座との結び付き（`cashAccountId` と `wealth` の accessor）も外す（`releaseAllPersonalCash`）。
        - 国の欄: お金と借金に当たる欄を消し、新しい地図の国と同じにする（`STATE_MONEY_FIELDS`。`treasury`・`householdPurse`・`departmentBalances`・国債 `publicDebt`・信用プール `creditPoolBalance`・外債 `foreignDebt`・`foreignLoans`・債務不履行の印・利率など）。正統性・不満・借金によるクーデターの危険など、政治の状態は国の歴史として残す。町の金庫（`burg.treasury`）も消す。
        - 人物の所持品（`Character.inventory`、省略中の席の `PersonSlot.retainedAssets.inventory`）を空にする。装備（`loadout`・`kit`）は残す。
        - 商品: 市場の棚と穀倉を、在庫が消えたものとして商品の台帳に出す。
        - 消したお金の総額（口座と、口座の外のお金）を `external` への出金として出す。
        - 他の拡張に知らせる（イベント `fmg:economy-reinitializing`）。Shipbuilding は商船の注文（`merchantHullOrders`）を捨てる。
        - 経済のスライスを空にする。商品の表（`goods`）だけ残す。Goods Editor で使い手が直した表は、経済の状態ではなく規則なので。スライスの物そのものは入れ替えない。`pack.caravans` などの古い欄と町の `production` は、スライスの物に結び付いた accessor で読み書きする（`bindExtensionStateSlices`）。入れ替えると結び付きが切れ、無いキーの配列を読むと保存されない空の配列が返り、隊商が 1 つも残らなかった。キーを消してから、新しい地図と同じ既定値を入れ直す。
    2. 作り直し: 地図の生成と同じ手順。生成の手順を 3 つの関数（`generateEconomyBeforeProduction`・`generateEconomyAfterProduction`・`generateEconomyAfterCommerce`）に分け、地図の生成（map-ready タスク）と初期化の両方から呼ぶ。地図の生成との違いは次のとおり。
        - 生産は `Production.produce()` で、「交易の生成を省く」設定は見ない。人物の商いは同期で合わせる。
        - 国庫は `Taxes.defineTaxRates({ seedMissingTreasuries: true })`。税率を残した国にも開始時の国庫を作る（地図の生成と読み込み時の補いは、今までどおり税率の無い国だけ）。
        - 人物の現金は、map-ready タスク `economy.personalCash` と同じく `initializeRosterCash(buildWorldRoster())`（町の家計から払う）。
        - 画面への `ECONOMY_INITIALIZED_EVENT` は出さない。これは Balance History の最初の行を作り直すため。
        - 決済報告の期間は切らない（`restartSettlementPeriod()` を呼ばない）。初期化は翌月の報告に入る。
    3. 締め（`closeEconomyInitialization`）: 今あるお金の総額（口座と、口座の外のお金）を `external` からの入金として出す（チャネル `economy.initialize.seed`）。商品は、作り直しの手順が台帳に出した分を除いた在庫を、入ったものとして出す。
- **直した不具合**:
    - 開始時の市場の現金と運転資金（`seedFoodLedgerBootstrap`）が台帳に出ていなかった。チャネル `market.seed` で出す。値は変わらない。前の金庫は `reportMarketTreasuryGone` で出す。
    - 商船の持ち主（`recordMerchantHullOwnership`）: 母港の町がどの市場の中心でもない時、町の番号を市場の番号として記録していた。母港の町の市場にする。市場が無ければ記録しない。初期化で市場の中心が変わると、2 か所の町の番号を指す 45 隻が出た。普段の遊びでも、母港が中心でなければ起きる。
- **消したもの**: `replaceMarkets()` と、それだけを試す `marketRegeneration.test.ts`（5 件）。付け替えの関数は、組み替えと月の中の統合で使っており、`marketDissolution.test.ts` と検査のテストで試している。
- **画面**: Tools の Economy の説明文を、新しい動きに合わせた（英語の元と `en.json`・`ja.json`）。

### 14.3 計測

変更前（`sim-golden` を 1 か月進めた後に Economy）は、口座の増減のうち台帳に出ない分があった。農村の家計 −34,730（前の財布を黙って捨て、`rural.seed` で作り直す）、市場の現金 +4,211、運転資金 −116。お金の総額は 60,735 → 60,989。1 か月空けた 2 回目は 60,909 → 66,670。町・国・人物のお金は戻らなかった。

変更後（読みは `initialization-*.jsonl`）:

| 地図 | 回 | お金の総額（直前 → 直後） | `external`（片付け / 締め） |
| --- | --- | ---: | ---: |
| `sim-golden`（1 か月） | 1 | 60,735 → 44,634 | +60,735 / −44,634 |
| | 2（1 か月後） | 46,295 → 44,635 | +46,295 / −44,635 |
| 2101（3 か月） | 1 | 892,305 → 661,033 | +892,305 / −661,033 |
| | 2（1 か月後） | 648,830 → 660,870 | +648,830 / −660,870 |

どの回も、口座の種類ごとに残高の変化と台帳の額が合い、口座の外のお金を含めた総額の変化は `external` の額の符号を変えたものと合う。直後に持ち主の欠けは無く、固定した資金と取り置きの帳簿の側と荷の側も合う。翌月の決済報告（期間に初期化を含む）の残差は、お金・商品とも 0。直後の総額は回によらずほぼ同じで、開始時の額に戻る。T9 のような積み上がりは無い。

普段の遊びの数値は変わらない。変更前の木で作った Node の黄金値に、0・30・365 日とも一致した（リポジトリの `__golden__/node.json` は、変更前から一致していない）。

### 14.4 テスト

[regenerationBalance.node.test.ts](../../../src/simulation/regenerationBalance.node.test.ts) に、初期化を 1 か月空けて 2 回行う検査を足した。毎回、口座の種類ごとの増減が台帳に出た額と合うこと、総額の変化と `external` の額が合うこと、`external` の片付けが直前の総額で締めが直後の総額であること、持ち主の欠けが無いこと、帳簿の側と荷の側が合うこと、翌月の決済報告の残差が 0 であることを見る。`REGEN_MAP`・`REGEN_MONTHS` で 2101 も通した。

### 14.5 残したこと

- **消えるもの**: 決定どおり、時間が始まった後の建物・知識・群れ・人物の技能（`individualSkills`）も消える。造船の船体（`hulls`）は Shipbuilding の物なので残る。商船の持ち主は、作り直しの時に今の市場から付け直す。
- **年ごとの処理の関門**（`annualGateYears`）も消えるので、今年の年ごとの処理が次の時間送りでもう一度動く。新しい地図と同じ扱いだが、経済の外の年ごとの処理とずれるかは確かめていない。
- **商品の台帳**: 作り直しの手順の在庫の書き込みが、台帳を通っているかは見ていない。作った後の在庫と台帳に出た額の差を、`economy.initialize.seed` で一度に出す。そのため、商品の残差 0 は、片付けと締めの間の書き込みを 1 つずつ確かめたことにはならない。お金は書き込みごとに確かめている。
- **債権**: 市場の債権・国債・外債は、スライスと国の欄と一緒に消える。決済報告の債権の欄（期首と期末）に差として出るが、台帳は無い。
- **口座でないお金**: ギルド支部の金庫（`chapter.treasury`）は数えていない（`moneyBalances.ts` の注記と同じ）。
- **確かめていないこと**: 2101 と `sim-golden` だけで測った。ブラウザでは動かしていない。商人の船・海外遠征・塩の荷の多い地図、遠距離交易（`fmg-long-distance-trade`、新しい地図の既定は `on`）が `off` の地図、Settlement pattern が Standard でない地図も見ていない。

### 14.6 段 6 へ

時間が始まった後の Burgs・Settlement Pattern・States・Population を、押した後に `initializeEconomy()` を続けて呼ぶ形にする（§13.4 の B）。町・国の番号が変わった後に初期化するので、古い番号を指す経済の記録は残らない。経済の外で町・国の番号を指す記録（Nobility、Characters、Shipbuilding）は、段 6 で調べる。

## 15. 段 6 の結果（2026-12-04）

### 15.1 変えたこと

- **Tools の 4 つのボタンをイベントで挟む**（[tools.ts](../../../src/controllers/tools.ts) の `rebuildSettlements`）。Burgs・Settlement Pattern・States・Population の前に `fmg:settlements-rebuilding`、後に `fmg:settlements-rebuilt`（`SETTLEMENTS_REBUILDING_EVENT`・`SETTLEMENTS_REBUILT_EVENT`、[events.ts](../../../src/simulation/events.ts)）を出す。作り直しが例外で止まっても、後のイベントは必ず出す。核は経済を知らず、知らせるだけ。
- **経済はイベントを受けて、初期化を 2 つに分けて行う**（[simulation.ts](../../../src/extensions/economy/simulation.ts)、コマンド `economy.settlements.rebuild`）。
    - `begin`（前のイベント）: 片付け（`clearEconomyForInitialization`）。古い町と国がまだお金を持っている間に、口座を 0 にして `external` へ出す。
    - `finish`（後のイベント）: 地図の生成と同じ手順で作り直し、締める（`closeEconomyInitialization`）。新しい町と国に開始時のお金が入る。
    - 時間が始まる前（`isUnadvancedWorld()`）と、経済がオフの時は何もしない（§13.4 の決定どおり、今と同じ）。
    - 片付けを地図の作り直しの後にすると、町の記録が入れ替わった時点で町の金庫が、国の記録が入れ替わった時点で国庫が、台帳を通らずに消える。そのため前後に分けた。コミットは入れ子にできない（`WorldRuntime` は同期の再入を断る）ので、片付け・地図の作り直し・作り直しの 3 つは別々のコミットになる。間に時間は進まない。
- `initializeEconomy()` は `beginEconomyInitialization()` と `finishEconomyInitialization()` を続けて呼ぶ形にした。Tools の Economy の動きは変わらない。
- 町・国の番号を経済の記録が指すことは無くなる。片付けで経済のスライスを空にし（町ごとの `production` も既定値に戻す）、新しい番号で作り直すため。
- Biomes Editor も `recalculatePopulation()` を呼ぶが、Tools のボタンではないので挟んでいない。States Editor・Province Editor・Cultures Editor の作り直しも同じ。

### 15.2 テスト

[regenerationBalance.node.test.ts](../../../src/simulation/regenerationBalance.node.test.ts) に、時間が始まった後に 2 つのイベントの間で国の記録をお金の欄の無い新しい記録へ入れ替える検査を足した。Tools は画面側で Node では動かないので、States の入れ替えと同じ形をテストの中で作る。段 5 と同じ検査（口座の種類ごとの増減が台帳と合う、総額の変化が `external` と合う、片付けが直前の総額で締めが直後の総額、持ち主の欠けが無い、帳簿の側と荷の側が合う、翌月の決済報告の残差が 0）を見る。段 5 の検査はこのために関数へ出した。片付けを外すと、国庫 −1,758、部局の財布 −312、君主の家政の財布 −5 が台帳に出ずに失敗することを確かめた。

### 15.3 計測（ブラウザ）

[measure.mts](../../analytics/regeneration-settlements-20261204/measure.mts)。地図の条件は段 4 と同じ（種 424242、`mapScope: province`、1,500 セル、Settlement pattern は Standard、Cultures set は European）。時間が始まる前に States を 1 回押し、そのあと 1 か月ずつ空けて 4 つを押す。押す前後に `readRegenerationBalance()` とお金の台帳（`startMoneyFlowTotals()`）を読み、翌月の決済報告の残差を見る。読みは [seed-424242.jsonl](../../analytics/regeneration-settlements-20261204/seed-424242.jsonl)。1 枚、1 回の計測。

| 対象 | 時間 | お金の総額（直前 → 直後） | `external`（片付け / 締め） | 台帳に出ない増減 | 町・市場 | 翌月の残差（お金 / 商品） |
| --- | --- | ---: | ---: | --- | --- | --- |
| States | 始まる前 | 920,328 → 862,530 | なし | 国庫 −57,503、部局 −199、君主の家政 −96 | 98・4 → 98・4 | **57,503** / 0 |
| Population | 始まった後 | 861,974 → 1,318,713 | +861,974 / −1,318,713 | なし | 98・4 → 98・4 | 0 / 0 |
| States | 同上 | 1,314,998 → 1,191,110 | +1,314,998 / −1,191,110 | なし | 98・4 → 98・4 | 0 / 0 |
| Burgs | 同上 | 1,187,398 → 1,014,110 | +1,187,398 / −1,014,110 | なし | 98・4 → 82・5 | 0 / 0 |
| Settlement Pattern | 同上 | 1,010,519 → 1,196,293 | +1,010,519 / −1,196,293 | なし | 82・5 → 98・3 | 0 / 0 |

- 時間が始まった後の 4 つは、どれも増減がすべて `external` に出た。持ち主の欠けも 0。段 4（§13.2）の Burgs の町の金庫 −509,267 や、翌月の町の家計 −194,370 のような、台帳に出ない減りは無くなった。
- 直後の総額は、作り直した後の町の数と人口で決まる。Population は町の人口を式で決め直す（210 → 477）ので、開始時のお金も増える。
- 押した時の画面の記録に、生産で材料を買えなかったという記録（`Failed to acquire … for production of Liquor`、Population で 5 件、States で 2 件）が出た。初期化の中の生産（`Production.produce()`）が出す普段の記録で、残差は 0。
- 時間が始まる前の States は、決定どおり今と同じに動く。地図の生成の後には経済がもう作られているので、国庫が台帳に出ずに消え、翌月の決済報告に同じ額の残差が出る。§15.4 の 1。

### 15.4 決めること（2026-12-04 に決定、ユーザー: 1 は B、2 はこの計画で扱う）

1. **時間が始まる前の Burgs・Settlement Pattern・States・Population。** 時間が始まる前でも、地図の生成の最後（map-ready の経済の準備）で経済は作られている。そのため §15.3 のとおり、押すと町の金庫や国庫が台帳に出ずに消え、最初の月の決済報告に残差が出る。古い番号を指す経済の記録（市場の中心、町ごとの台帳など）も残る。
    - A. 今のまま（§13.4 の決定どおり）。
    - B. 時間が始まる前も、経済の初期化と組にする。時間が始まる前の初期化は、地図を作り直したのと同じ結果になる。
    - 案: B。時間が始まる前は失う物（建物・知識・群れ）が無いので、作り直しても困らない。
    - → **B に決定。** 経済の受け手から時間の条件を外した。経済がまだ作られていない時（市場が 1 つも無い時。地図の生成の準備のタスクがまだ動いていない）は何もしない。
2. **経済の外で町・国の番号を指す記録**（下の §15.5）を、この計画で扱うか、別の計画にするか。経済のお金と物の保存とは別の問いで、時間が始まる前にも起きる。
    - → **この計画で扱う。** §16。

### 15.5 残したこと

- **経済の外で町・国の番号を指す記録**: Characters・Nobility・Shipbuilding は、Tools の Burgs・States の作り直しを受け取らない（`fmg:refresh-editors` も、`simulation.burgs`・`simulation.states` の知らせも聞いていない）。番号は古いまま残り、別の町や国の番号として読まれうる。コードを読んで調べた（実測はまだ）。
    - Characters: 人物の国と町（`Character.state`、`location`、`CharacterOrigin.homeBurgId` など）、称号（`TitleHolding.entityId`）、名簿の組織と役（`state:<番号>:court:ruler`、`burg:<番号>`）。名簿は地図の生成と読み込みの時にしか作られない。国の番号が振り直されると、`getRulerId` が別の国の君主の席を読む。
    - Nobility: 国ごとの君主（`rulerIdByState`）、所領（`holdings` の `stateId`・`burgIds`・`seatBurgId`）。所領は毎日の更新で、領土が変わった国の分だけ作り直される。町の番号だけが変わった国の所領と、無くなった国の所領は残る。
    - Shipbuilding: 町ごとの造船の列（`queues`、`surplusQueues`）、国ごとの技術点（`stateTechPoints`）、船体の持ち主と母港（`ShipHull.ownerId`・`homeBurgId` など）、商船の注文の母港（`MerchantHullOrder.homeBurgId`）。商船の注文は、初期化の知らせ（`fmg:economy-reinitializing`）で捨てる。
    - 人物の現金は、作り直しの最後に `initializeRosterCash(buildWorldRoster())` が今の名簿で払う。名簿が古い番号のままでも、お金の保存は §15.3 のとおり崩れない。
- **確かめていないこと**: 種 424242 の小さな地図 1 枚、1 回だけ。国が 2 つで、ロックした町と国は無い。ロックした国の番号の振り直し、遠距離交易（`fmg-long-distance-trade`、新しい地図の既定は `on`）が `off` の地図、Settlement pattern が Standard でない地図は見ていない。

## 16. 段 7: 経済の外の町・国・州の番号（設計、2026-12-04）

### 16.1 決めたこと（2026-12-04、ユーザー）

- **人物**（Characters と Nobility の人物、称号、名簿の席、王朝、プレイヤーの人物）: 付け替えるか初期化するかを使い手が選ぶ。既定は初期化。
- **造船**（Shipbuilding の町ごとの造船の列、国ごとの技術点、船体とその持ち主・母港）: 初期化するか付け替えるかを使い手が選ぶ。既定は付け替え。
- **対応表**: ロックせずに新しく作った町・国は、場所で対応させる。

### 16.2 対応表（核）

Tools は作り直しの前に町・国・州の写し（番号、セル、ロック、国と州のセルの持ち主）を取り、後に対応表を作って知らせに載せる。対応は 2 種類ある。

| 対応 | 意味 | 町 | 国 | 州 |
| --- | --- | --- | --- | --- |
| 場所（`territory`） | 古い物があった場所が、今どれに入るか。多対一 | 同じ記録が残れば（ロックした町）その番号。無ければ同じセルの町、それも無ければ最も近い町（同じ国の中を先に探す） | 同じ記録が残れば（ロックした国）その番号。無ければ古い首都のセルを今持つ国 | 古い州の中心のセルを今持つ州 |
| 引き継ぎ（`successor`） | 古い物の名前・席・持ち物を引き継ぐ物。一対一で、無いこともある | 同じ記録、または同じセルの町。最も近い町へ移るだけなら引き継がない | 同じ記録。無ければ、場所の対応でその国に入る古い国。2 つ以上なら、新しい国の首都のセルを前に持っていた国（どれも持っていなければ無し） | 同じ記録。無ければ、場所の対応でその州に入る古い州。2 つ以上なら、新しい州の中心のセルを前に持っていた州 |

使い分け: 人物の居場所・出身・国籍・王朝の国、船の母港のように「どこにいるか」を指す記録は場所で、組織・称号・君主の席・所領・造船の列のように「その町・国そのもの」を指す記録は引き継ぎで付け替える。引き継ぐ物が無い称号は過去の称号（`pastTitles`）へ移し、組織は記録として残して閉じる（`archived`）。

Population は番号を変えないので、対応表は恒等になる。

### 16.3 知らせの順

| 順 | 知らせ | 受け手 |
| --- | --- | --- |
| 1 | `fmg:settlements-rebuilding` | 経済の片付け（§15） |
| 2 | （地図の作り直し） | |
| 3 | `fmg:settlements-rebuilt`、`phase: "records"`。対応表と設定を載せる | 人物・所領の付け替えか初期化、造船の付け替え |
| 4 | 同、`phase: "economy"` | 経済の作り直し。今の名簿で人物の現金を払うので、3 の後 |
| 5 | 同、`phase: "assets"` | 造船の初期化。地図の生成と同じく経済の後（最初の船団、国の注文の在庫） |

### 16.4 人物

- **付け替え**: 人物の国・国籍・出身・居場所（`Character.state`、`birthStateId`、`nationalityStateId`、`location`、`CharacterOrigin` の町と国）は場所で。称号（`titles`）と役（`CharacterRole.entityId`）の町・国・州は引き継ぎで、無ければ称号を過去の称号へ移す。名簿の組織・役・席・任命の番号（`state:<番号>`、`burg:<番号>` を含む文字列）は引き継ぎでまとめて書き換え、引き継ぐ物の無い組織は閉じる。王朝（`Dynasty.stateId`、`founderBurgId`）とプレイヤーの旅の行き先は場所で。そのあと名簿を作り直し（`buildWorldRoster()`）、新しい町・国の組織と席を足す。
- Nobility: 国ごとの君主（`rulerIdByState`）・紛争の許可・ゲール式の期間・所領の指紋は、キーを引き継ぎで付け替え、引き継ぐ物の無い国の分は捨てる。所領（`holdings`）の国は引き継ぎ、町と州は引き継ぎ、無い町は外す。国に引き継ぐ物の無い所領は手放す。紛争の国は引き継ぎで、無ければ紛争を終える。毎日の所領の更新が、領土の変わった国の所領を作り直す。
- **初期化**: プレイヤーの人物を除き、人物・王朝・名簿・Nobility のスライスを空にし、地図の生成と同じ手順（Nobility の `regenerate`（`full`）、名簿の `build`）で作り直す。プレイヤーの人物は付け替えで残し、称号はすべて過去の称号へ移す（席が作り直されるため）。
- 人物のお金と所持品は、経済の片付け（段 6）で外へ出ている。経済がオフの時は、消える人物の `wealth` は台帳に無いお金なので数えない。
- 過去の記録（戦争の相手 `CharacterWarService.opponentStateId`、結婚の国 `marriages`、過去の称号）は書き換えない。古い番号のまま残り、別の国の番号として読まれうる（案。名前の写しを持たない記録なので、消すより残す）。

### 16.5 造船

- **付け替え**（既定）: 造船の列（`queues`、`surplusQueues`、町の番号がキー）は引き継ぎで、無ければ捨てる。国ごとの技術点（`stateTechPoints`）は場所で、同じ国へ移る分は足し合わせる。船体の持ち主（`ownerId`、国は場所、市場の船は町の番号で場所）と母港・今いる港・次の港（`homeBurgId`、`currentBurgId`、`nextBurgId`）は、場所で最も近い港の町へ（港の町が無ければ、持ち主の国の首都）。完成した船の数（`completedHulls`、キーに持ち主の番号）は付け替えて足し合わせる。商船の注文は経済の片付けで捨てる（段 5 のまま）。
- **初期化**: 地図の生成と同じ手順（`reset`、造船所の計算、最初の船団、国の注文の在庫）。時間が始まった後に造った船は消える。

### 16.6 設定

Simulation settings に 2 つ足す。値はブラウザに保つ使い手の好みで、地図には保存しない（作り直しの操作の仕方であり、時間を進める規則ではないため）。

| 設定 | 値 | 既定 |
| --- | --- | --- |
| 作り直しの時の人物（`settlementRebuildPeople`） | `initialize`、`repoint` | `initialize` |
| 作り直しの時の造船（`settlementRebuildShips`） | `repoint`、`initialize` | `repoint` |

### 16.7 進める順

1. 核: 対応表と知らせの 3 段（§16.2、§16.3）、設定（§16.6）。経済は `phase: "economy"` で作り直す。
2. 造船の付け替えと初期化。
3. Nobility の付け替え、人物の付け替え。
4. 人物の初期化。
5. ブラウザで、4 つのボタンと設定の組み合わせを測る。


## 17. 段 7 の結果（2026-12-04）

### 17.1 変えたこと

§16 のとおりに変えた。設計と違う点と、設計に無かった点は次のとおり。

- **対応表**（[settlementRebuild.ts](../../../src/simulation/settlementRebuild.ts) の `buildSettlementIdMap`）:
    - 国と州の引き継ぎ: 場所で対応する古い物が 1 つだけならそれを引き継ぐ。2 つ以上なら、首都（州は中心）のセルを前に持っていた物を引き継ぐ。§16.2 の表もこれに直した。
    - 知らせの順は `runSettlementsRebuild` にまとめた。Tools とテストは同じ順で知らせを出す。
- **結び付けのやり直し**: 作り直しの後、知らせを出す前に `bindExtensionStateSlices()` を呼ぶ。
    - 町ごと・国ごとの拡張の値（経済の町の `production`、Nobility の国の `rulerId` など）は、記録に結び付けた accessor から読む。accessor は結び付けた時の番号を覚えている。
    - 作り直しで新しくできた記録には accessor が無かった。ロックして番号の変わった記録は、古い番号の値を読んでいた。段 6 までも同じだった。
- **人物**（[characters/roster/settlementRebuild.ts](../../../src/extensions/characters/roster/settlementRebuild.ts)、コマンド `characters.settlements.rebuild`）:
    - Nobility の付け替えと初期化（[nobility/settlementRebuild.ts](../../../src/extensions/nobility/settlementRebuild.ts)）は、名簿を作り直す前に呼ぶ受け手として登録する（`registerSettlementRebuildHandler`）。名簿の提供者が所領を読むため。
    - 名簿の番号: `state:`・`burg:`・`province:` で始まる文字列を、組織・役・席・任命・家族・つながりのすべてでまとめて書き換える。人物の `rosterSlotId` も同じ規則で書き換える。
    - 引き継ぐ物の無い組織は、頭に `former<n>:` を付けて閉じ、その任命を今年で終える。
    - 初期化では、消す人物の開いた役を閉じ、装備を外してから消す。`replaceCharacters()` は、役や装備が片付いていない人物を消さないため。
    - プレイヤーの人物がいなければ、Nobility の作り直しの後の処理（`refreshPlayerCharacterSelection()`）が、新しい地図と同じ方法で選ぶ。
    - 参照評価（`isReferenceEvaluation()`）の地図では何もしない。
- **造船**（[shipbuilding/generators/settlementRebuild.ts](../../../src/extensions/shipbuilding/generators/settlementRebuild.ts)、コマンド `shipbuilding.settlements.rebuild`）:
    - 初期化では、「records」で空にし、「assets」で地図の生成と同じ手順を踏む（造船所の計算、最初の船団、国の注文の在庫）。
    - 付け替えでは、港の町が 1 つも無い船を捨てる。
- **設計に無かった直し**:
    - 経済の初期化の後、船が海に残っていた。経済の初期化は Tools の Economy と段 6 で行う。残っていたのは、隊商・海外遠征・空荷の航海に縛られた船で、無くなった隊商や遠征を指していた。段 5 からある。
        - 経済の初期化の知らせ（`fmg:economy-reinitializing`）で、商船を停泊させる。停泊先は今いる港、無ければ行き先、それも無ければ母港。護衛の軍艦は哨戒に戻す（`berthHullsAfterEconomyReset`）。
    - 船の最初の在庫（`seedShipbuildingInitialStock`）が市場の棚を増やした後、町の棚の写しを張り直す印を付けていなかった。地図の生成でも同じだった。印を付けるようにした（`markRetailInventoryDirty`）。
- **設定**: Simulation settings に 2 つの設定を足した。ロックの印を付けるとブラウザに保つ。地図には保存しない。
    - 「町の作り直しの時の人物」（`settlementRebuildPeople`）: 既定は `initialize`。
    - 「町の作り直しの時の船」（`settlementRebuildShips`）: 既定は `repoint`。

### 17.2 テスト

- [settlementRebuild.test.ts](../../../src/simulation/settlementRebuild.test.ts): 対応表を見る。
    - ロックした町の番号の振り直し。
    - 同じセルの町の引き継ぎ。
    - 最も近い町への対応。場所だけで、引き継がない。
    - 2 つの国が 1 つに入る時の首都のセル。
    - 州。
- [shipbuilding/generators/settlementRebuild.test.ts](../../../src/extensions/shipbuilding/generators/settlementRebuild.test.ts): 造船を見る。
    - 列・技術点・完成数・船の付け替え。
    - 経済の初期化の後の停泊。
- [regenerationBalance.node.test.ts](../../../src/simulation/regenerationBalance.node.test.ts): `sim-golden` で国 1 と国 2 の番号を入れ替える。ロックした国の振り直しと同じ形である。
    - 付け替え: 君主の席・人物の国・軍艦の数が、新しい番号に付いていく。
    - 初期化: 残るのはプレイヤーの人物だけ。軍艦の持ち主と君主の席は、生きている国を指す。
    - どちらも段 6 の経済の検査が通る。

### 17.3 計測（ブラウザ）

地図と手順は §15.3 と同じ。設定は 2 通りで測った。

- 読み: [stage7-people-initialize-ships-repoint.jsonl](../../analytics/regeneration-settlements-20261204/stage7-people-initialize-ships-repoint.jsonl)、[stage7-people-repoint-ships-initialize.jsonl](../../analytics/regeneration-settlements-20261204/stage7-people-repoint-ships-initialize.jsonl)。
- 古い番号を指す記録（`dangling`）は、次の記録で数えた。
    - 生きている人物の国・居場所・称号。
    - 名簿の閉じていない組織。
    - 所領。
    - 船の持ち主と母港。
    - 造船の列。

| 対象 | 時間 | 人物 初期化・船 付け替え（既定） | 人物 付け替え・船 初期化 |
| --- | --- | --- | --- |
| States | 始まる前 | 台帳に出ない増減 0、残差 0、古い番号 0 | 同じ |
| Population | 始まった後 | 同上。人物 55 → 0 | 同上。人物 7 → 7 |
| States | 同上 | 同上。人物 60 → 0 | 同上。人物 39 → 39 |
| Burgs | 同上 | 同上。町 98 → 82、船 230 → 230 | 同上。船 230 → 160（最初の船団を作り直した） |
| Settlement Pattern | 同上 | 同上。町 82 → 98 | 同上 |

- 時間が始まる前の States: §15.3 では、国庫 57,503 が台帳に出ずに消えていた。§15.4 の 1 を B に決めて初期化と組にし、残差は 0 になった。
- 人物の数は、名簿の席から必要な時に生まれる人物の数である。初期化の直後は 0 で、翌月から生まれる。この地図ではプレイヤーの人物を選んでいない。
- 画面の記録は、段 6 と同じく、生産で材料を買えなかったという記録だけだった。

### 17.4 残したこと

- **過去の記録**: 次の記録は古い番号のまま残す（§16.4 の案のとおり）。
    - 過去の称号。
    - 結婚の国（`marriages`）。
    - 戦争の相手（`CharacterWarService.opponentStateId`）。
    - 引退した所領。
- **市場を指す人物の役**（`CharacterRole.entityType === "market"`）: 経済の初期化で市場の番号が変わっても付け替えない。段 5 からある。
- **核の記録**: 核の状態で国の番号を持つもの（戦争の目標 strategic goals など）は見ていない。States と Settlement Pattern は外交と戦役を作り直す。
- **Tools 以外の作り直し**: 次の操作は知らせを出さない。
    - States Editor・Province Editor・Cultures Editor の作り直し。
    - Biomes Editor の人口の計算し直し。
- **確かめていないこと**:
    - ロックした町・国のある地図。Node のテストで、番号の入れ替えだけを見た。
    - 所領のある地図。`sim-golden` と計測の地図は、所領が 0 である。
    - プレイヤーの人物を選んだ状態での、ブラウザの操作。
