# 再生成とお金・商品・債権の保存（棚卸しと設計）

- 作成日: 2026-12-04
- 状態: 棚卸しと計測が済み、設計の案。コードは変えていない。2026-12-04 にレビューの指摘（§9）と帳簿外の資産の追加調査を反映した。
- 関係する課題: [settlement-remaining-tasks.md](settlement-remaining-tasks.md) の T4 の残り、T9、T13、T19〜T24
- 浮いた資産・債権の帰属先: [orphaned-asset-attribution.md](orphaned-asset-attribution.md)
- 計測: [regeneration-inventory-20261204](../../analytics/regeneration-inventory-20261204/)（`probe.node.test.ts.txt` を `src/simulation/zzTmpRegen.node.test.ts` へ写して動かす）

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
| Goods Editor の商品の編集 | 同じ + `Production.produce` | 同じ | 市場を作り直さない（T13） |
| 火薬時代の切り替え | 商品・市場・軍の資源・生産 | 同じ | 組み替え（商品の表だけ更新。要検討） |
| Tools の Economy | 経済のほぼ全部 | 初期化だが、荷・町や国の金庫・家計が残る | **初期化**（§4.3） |
| Tools の Production | 生産・徴税・金工 | 余分の 1 か月 | §7 の 2 |
| Tools の Goods、Minerals、Currency | 商品の分布、鉱床、造幣 | 直後の総量は変わらない | 今のまま。翌月以降を確かめる |
| Tools の Burgs | ロックしない町を新しい記録にし、番号を振り直す | 関数の中に、町の金庫・市場・家計の引き継ぎが無い（読んだだけ） | 未定（§5 の 4） |
| Tools の Population | 町の人口を計算し直す | 関数の中に、家計や在庫を合わせる処理が無い（読んだだけ） | 未定 |
| Tools の States | 国の記録を作り直す。ロックした国は番号が変わる。ほかの国は新しい記録で、国庫の項目が無い | 同上 | 未定 |
| Tools の Settlement Pattern | 町・国・道・宗教・州・軍を作り直す | 同上 | 初期化が自然。未定 |
| Tools の Provinces、Cultures、Religions、Routes、Rivers、Military | 州、文化、宗教、道、川、軍 | 経済への影響は調べていない | 未定 |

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

## 5. 進める順

| 段 | 内容 | 完了の条件 |
| --- | --- | --- |
| 1 | 検査: §4.1 の 4 つを読む関数とテスト。市場の再生成に掛け、今は失敗することを確かめる | 数値が §3.1 と合う |
| 2 | 市場の組み替え（§4.2）。T4 の残りと T9 を閉じる | 検査が通る。3 回の再生成でも、直前と直後のお金の総額が同じ |
| 3 | 商品の編集（T13）と火薬時代の切り替え | 同上 |
| 4 | 町・国・人口の再生成を測り、害の大きい順に直す。ブラウザで測る（`tools.ts` は画面側） | 測った表 |
| 5 | 経済全体の初期化（§4.3） | 増減がすべて `external` に出る |

T3（輸出倉庫の荷）は再生成しなくても起きるので、この計画と別に進められる。

## 6. 校正への影響

再生成を呼ばない計測には、ここに挙げた増減は入らない。`scripts` と `docs` の計測スクリプトを `regenerateMarketNetwork`・`name: "regenerate"`・`target: "markets"` で検索し、当たったのは [check.mts](../../analytics/settlement-browser-check-20261203/check.mts)（再生成の確認用）だけだった。ほかの書き方の呼び出しは探していない。

## 7. 決めること

1. `economy` の初期化で、町・国・家計・人物のお金も開始時に戻すか。案: 戻す。町・国・家計・人物・ギルド・領主（`lordPurse`）のお金に加え、国債（`publicDebt`、`foreignDebt`）、商会への人物の出資（`tradeCapitalAccount.characterPrincipal`）、未払いの海軍の賃金、人物の所持品（`Character.inventory`、`characterInventoryCostBases`）も戻す。片側だけ残すと、貸し手と借り手が食い違う。段 5 の前に決める。
2. Production の再生成は、時間を進めずに 1 か月分の生産と徴税を足す。同じ月の収穫と徴税が 2 回になる。案: 無くすか、「1 か月進める」に置き換える。段 3 の前に決める。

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
