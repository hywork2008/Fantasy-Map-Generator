# 品ごとの1年の収支 (Goods Annual Balance) 設計

2026-11-23 設計（ユーザーの依頼と決定）。全ての品について、1年の供給（作られた量・地図の外から入った量・売れ残った量）と使い道（そのまま使われた量・加工の材料になった量・地図の外へ出た量・失われた量）、需要を、ゲーム中の Chart と計測のスクリプトの両方で見られるようにする。使い道の足りない品を見つけるための常設の計測で、一時の調べではない。

## 状態

- 2026-11-23、§2.1・§2.2・§2.3の1・§2.4・§2.5・§2.6・§2.7を実装した（§2.3の2の家の要る量は未実装）。
  - 台帳: `src/extensions/economy/generators/goodsAnnualBalance.ts`（`recordAnnualGoodFlow` を `recordGoodFlow` から、`recordAnnualUnsold`・`recordAnnualDemand` を markets-generator.ts の農家からの買いと値段の決めから呼ぶ）。読み出しは `getGoodsAnnualBalance`。
  - 月の初めの市場の在庫（`openingStock`）も持ち、在庫の増減と「記録の無い流れ」を出す。確かめは [goods-annual-balance-20261123.md](../analytics/goods-annual-balance-20261123.md)（台帳約3.0 MB、economy slice の約4.8%）。
  - 画面: 道具のタブの「Goods Balance」と、Charts の画面の「Goods balance」ボタン（`GoodsAnnualBalanceDialog.tsx`）。CSV は `controllers/goods-annual-balance.ts`。

## 1. 問題

1. 羊毛の輸出を止めると、羊毛の約1,080ロット/年が農家の手元に売れ残った（[wool-export-overlap-20261123.md](../analytics/wool-export-overlap-20261123.md) §3）。この量は今の収支の記録（`recordGoodFlow`）に入らず、計測のスクリプトで市場の `unsoldRuralGoods` を別に数えて初めて見えた。
2. 品の収支は、市場の在庫の動き（`goodsBalanceLedger.ts`）として記録されているが、まとめて見る形は2つしかない。
   - Advance Time ごとの区間（`closeGoodsBalanceInterval`、balance-history の CSV）。UI の store にだけあり、セーブに入らない。区間の長さが操作で変わる。
   - 計測のスクリプトごとの観測（`setGoodFlowObserver`、basket.mts など）。スクリプトごとに数え方が違う。
3. 使い道の足りない品（羊毛のような余り）を、全ての品について同じ物差しで並べて見る手段が無い。

## 2. 決まり

### 2.1 記録

1. 新しい台帳 `goodsAnnualBalance.ts`（economy slice の `goodsAnnualBalance`）に、直近12か月を月ごとに持つ。13か月目に入ると最も古い月を捨てる。
2. まとめる単位は、世界の和と国ごと（ユーザーの決定）。国は、流れの町（`burgId`）の国、無ければ市場の中心の町の国。
3. 各月・各品・各区分に、量（品の単位）と値（量 × その市場のその時の値段）を足す。
4. 記録だけで、どの仕組みもこの台帳を読まない。シミュレーションの結果は変わらない（golden は economy slice の新しい欄だけが変わる。`simGoldenDiff` で確かめる）。

### 2.2 区分

`recordGoodFlow` の全ての流れを、`GoodFlowCategory` ごとにそのまま足す。グラフでは次のまとまりで見せる。

| まとまり | 区分 |
| --- | --- |
| 供給: 取れた | ruralHarvest、clearanceSupply、mineSupply、hearthAsh、vesselSalvage、containerReturn、farmReturn |
| 供給: 加工でできた | burgCraft、ruralCraft、smelterSupply、forestGlass |
| 供給: 地図の外から | stapleImport、navyImport |
| 供給: 売れ残り（新） | 農家が出したが市場が買わなかった量（`unsoldRuralGoods`）。市場の在庫に入らないので、`recordGoodFlow` ではなく台帳に直接足す（収支の記録の `accountingGap` を変えない） |
| 使い道: そのまま使った | householdFood、householdTextiles、householdHeating、livestockFeed、construction、military、funeral、luxuryPurchase、characterLuxury、burgDemand、shipbuilding、marketInvestment |
| 使い道: 加工の材料 | recipeInput、smelting、minting |
| 使い道: 地図の外へ | stapleExport、navyExport、waxTithe |
| 使い道: 失われた | spoilage、theft |
| 国の間 | importArrival、exportDeparture（世界の和では打ち消す。国ごとでは国境を越えた取引） |

- 新しい区分が `GoodFlowCategory` に足された時は、まとまりの表（コードの1か所）に足す。表に無い区分は「その他」に出し、テストで表の漏れを見つける。

### 2.3 需要

1. 各月、市場の値段の決めに使った需要（`rawGoodDemand` と、作られる品の値段の決めの需要）を、市場ごとに月の最後の値で持ち、読む時に国ごとに足す（市場の国は記録した時のもの）。主食（`stapleFood`）と値段の決まった品は値段の決めに入らないので需要が無い。
2. 家の要る量のある品（食料・衣服・毛布・燃料）は、要る量と満たした量も足す（食料の台帳 `monthlyConsumption`、毛布の台帳、家の手仕事の `woolNeedLots` など、今ある値から）。
3. 需要が記録されない品は、需要を空にして見せる（0とは見せない）。
4. 家の手仕事の羊毛（農家が手元に残す1年分、wool-export.md §6）は市場の流れに入らないので、供給にも使い道にも入らない。

### 2.4 読み出し

1. `getGoodsAnnualBalance({ scope: "world" | stateId, months?: 12 })`: 品ごとに、区分ごとの量と値、まとまりの和、需要、在庫の動き、「使い道の無い量」（供給 − 使い道 − 在庫の増え）を返す。
2. ゲーム中の Chart と計測のスクリプトは、同じこの関数を読む。スクリプトは headless の host で走らせた後に呼ぶ。

### 2.5 Chart

1. Charts の画面に「品の収支（直近12か月）」を足す。品ごとに2本の横棒（供給のまとまり、使い道のまとまり）を並べ、需要を印で重ねる。
2. 量の軸は、既定は値（全ての品を1つの軸に並べる）、品を1つ選ぶとその品の単位の量（ユーザーの決定）。
3. 並べ方: 使い道の無い量の多い順（既定）、供給の多い順、名前。範囲: 世界、国を1つ。
4. 表として CSV に書き出せる。

### 2.6 主食の穀物の倉（2026-11-23）

主食の穀物（Wheat・Barley・Oats・Rye など、Grain の作物）は、市場の在庫ではなく倉（`foodLedger.stapleCropInventories`、作物ごとの年の山と溢れ）にある。市場の行は倉の売れる分の写しなので、`recordGoodFlow` では記録しない（区間の収支の記録の `accountingGap` を変えない）。この台帳にだけ直接足す（`recordAnnualGranaryFlow`）。

| 流れ | 区分 | 記録する所 |
| --- | --- | --- |
| 市場が買った収穫（作物ごと） | ruralHarvest | foodProduction.ts の `recordAnnualHarvest` |
| 市場が買わず農家も置けなかった収穫（`unsoldHarvest`、作物の割合で分ける） | 売れ残り | 同上 |
| 家の食べた分（町・宿の客・農家・町の蓄え） | householdFood | foodLedgerConsumption.ts（月の消費の前後の倉の差） |
| 倉の傷み（作物ごと） | spoilage | foodProduction.ts の四半期の傷み |
| 市場の間の穀物の船・隊（`resolveFoodImportNetwork`・隊の相乗り） | exportDeparture・importArrival、道中の傷みは買い手の spoilage | foodImportNetwork.ts・foodCoLoad.ts |

- 在庫の増減は、作物の品と主食の品について倉（年の山 + 溢れ）から読む（`granaryStock`）。倉が作物ごとの山を持つ市場では、主食の品（Grain）の行は数えない。
- 農家が手元に置いた穀物（`ruralHouseholdFoodStock`）は、§2.7で数える（2026-11-23まで数えていなかった）。

### 2.7 農家の中の蓄え（2026-11-23、[surplus-closure.md](surplus-closure.md) §3.2）

農家が市場を通さず置き、食べ、紡ぐ品も台帳に足す。蓄えは在庫の読み（`marketStocks`）に入れ、市場ごと（区画は `getMarketCellColumn` の市場）の国に数える。

| 流れ | 品 | 区分 | 記録する所 |
| --- | --- | --- | --- |
| 収穫のうち農家の蔵に置いた分（足りない分の取り置きと、市場が買わず戻った分） | 主食（Grain） | ruralHarvest | foodProduction.ts |
| 蔵の余りの傷み（`RURAL_HOUSEHOLD_SURPLUS_ANNUAL_LOSS`） | 主食 | spoilage | foodProduction.ts |
| 農家が自分の蔵から食べた分 | 主食 | householdFood | foodLedgerConsumption.ts |
| 農家の蔵の穀物を家畜に与えた分（`feedOwnGrain`） | 主食 | livestockFeed | livestockFeed.ts（`recordAnnualCellStoreFlow`） |
| 刈った羊毛のうち家に取り置いた分（`keepHomeWool`） | 羊毛 | ruralHarvest | markets-generator.ts（`recordAnnualKeptWool`） |
| 取り置いた羊毛を家で紡いだ分 | 羊毛 | recipeInput | ruralTextileProduction.ts |
| 区画の生の食べ物（牛乳・果物・魚・獣など）の取れた分・家で生で食べた分・保存と乾しと売り物への加工の材料、自家のチーズ | 元の品・自家の品 | ruralHarvest・householdFood・recipeInput・ruralCraft | markets-generator.ts の区画の食べ物の段（`recordAnnualCellStoreFlow`） |

- 蓄え: 農家の蔵（`ruralHouseholdFoodStock`、主食）、家の羊毛（`homeWoolStock`）、区画の食べ物の蓄え（`cellFoodReserves`、生の品の量）。
- 区画の食べ物の蓄えに入れた分は蓄えの増えとして読み、流れには書かない。蓄えから食べた分は家で生で食べた分に入る。

## 3. 根拠

- 使い道の足りない品は、値段が下がって作る側の利益を消し、在庫か売れ残りに積もる（羊毛、[wool-cloth-margin-20261122.md](../analytics/wool-cloth-margin-20261122.md)）。供給と使い道を全ての品で並べると、同じ形の問題を先に見つけられる。
- 国ごとにするのは、国ごとの市場・税・通貨を後で分ける予定（economy の今後の道筋）と合わせるため。

## 4. 見込み

- セーブの大きさ: 品約200 × 区分約40のうち0でない欄（月・国あたり数百）× 12か月 × 国約30。疎に持てば数 MB 以下。計測で確かめる。
- 毎回の `recordGoodFlow` に足し算が1回増える。月の締めは月に1回。

## 5. 計測

- 地図2103、12か月。セーブの大きさ、1か月の処理時間の増え、golden の差が新しい欄だけであること。
- 36か月の後の世界の和を、basket.mts の流れの和と比べ、同じ値になることを確かめる。

## 6. 未確定事項

1. 作られる品の値段の決めの需要が、全ての品にあるか（実装で確かめる）。
2. 国が滅んだ・分かれた時の過去の月の扱い（過去の月は記録した時の国のまま）。
3. 市場ごとの収支（ユーザーは今回は国ごとを選んだ）。
4. ~~主食の穀物の収穫を台帳に入れるか~~ → 入れる（ユーザーの決定、2026-11-23）。§2.6。
5. 製粉（millCapacity.ts の `settleMilling`）は穀物の作物の山から引くが、流れを主食の品（Grain）で記録する。作物ごとの記録に直すかは、量が小さい（12か月で約1,160）ので後で決める。
6. Grain の市場の行の普通の取引（exportStaging の Grain の出入り、12か月で約37,600）は、行が倉の売れる分の写しなので、倉と合わない。
