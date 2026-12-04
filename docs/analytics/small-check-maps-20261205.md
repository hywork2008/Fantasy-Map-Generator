# 決済の確認用の小さな地図（T14）

- 日付: 2026-12-05
- 目的: [settlement-remaining-tasks.md](../plan/economy/settlement-remaining-tasks.md) の T15〜T17 で使う、条件のそろった小さな地図をそろえる。
- コード: `b92b5297c` に、この作業で `fmg:small` へ足した条件（`volcanic-works`・`dissolvable-market`・`promotion`・`--min-markets`）を加えたもの。`src` は変えていない。
- 計測機: M4 の Mac mini（16 GB）。`npm run sim` は `NODE_OPTIONS=--max-old-space-size=1536`、`--world-setting fmg-caravan-raids=off`。

## 1. 結果

Map scope の新設も、条件を指定する設定の追加も要らなかった。`province` の 500〜700 セルで 3 つの条件がそろう。

| 名前 | 使う所 | 設定 | セル数（grid / 陸） | シード | 町 | 国 | 市場（畳まれうる） | 火山の採取場（硫黄・黒曜石） | 創設の候補 | 開始日 | 読み込み | 1 か月 |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: |
| A | T15・T16・T17 | [active-pangea.json](small-check-maps-20261205/active-pangea.json) | 700 / 449 | 9 | 47 | 2 | 3（1） | 1（1・1） | 1 | 650-1-1 | 0.75 秒 | 1.0 秒 |
| B | T15（休火山） | [dormant-pangea.json](small-check-maps-20261205/dormant-pangea.json) | 510 / 250 | 3 | 11 | 2 | 1（0） | 2（0・0） | 1 | 625-1-1 | 0.50 秒 | 0.73 秒 |

作り方（リポジトリの根で）:

```sh
D=docs/analytics/small-check-maps-20261205
npm run fmg:small -- <出力先> --cells 700 --seed 9 --wait-extensions --local-storage $D/active-pangea.json   # A: province-9.fmg
npm run fmg:small -- <出力先> --cells 500 --seed 3 --wait-extensions --local-storage $D/dormant-pangea.json  # B: province-3.fmg
```

- 1 枚の生成は 6〜8 秒。同じシードと設定で作り直すと、記録の要約（`small-maps.jsonl` の町・市場・採取場など）は完全に同じになった。.fmg のバイト列は保存のたびに変わるので、SHA-256 は記録しない。
- 「1 か月」は `npm run sim -- <地図> --months 1` の `advanced` の時間（2 回の中央値に近い値）。参考に、`highIsland` 1,000 セルのシード 10（町 26）は 1.4 秒。
- 地図 A を 13 か月進めると 21.8 秒（月 0.9〜2.9 秒）。

## 2. 地図 A で起きたこと（13 か月、`fmg-market-settings={"dissolveWealthShare":1,"dissolveMonths":1,"dissolveCargo":"handOver"}`）

- 650-8 の月末に市場 2（中心は首都でない町 4）が畳まれた（市場 3 → 2）。その後も、採石場・火山の採取場・建設の `marketId` のずれは毎月 0。
- 651-1-1 に町が 1 つできた（47 → 48）。
- 火山の採取場から、硫黄・黒曜石・火山灰が毎月市場に納まった。
- 決済報告のお金と品物の残差は、13 か月とも 1e-10 未満。
- **統合の月（650-8）に、宣言外の動き（`undeclaredMoves`）が 1 件出た**: 段 `Markets.dissolveUnviableMarkets`、行き先 `lordPurse`、経路 `market.dissolution`、3,005.42。段の `moves`（[monthlySettlement.ts](../../src/extensions/economy/monthlySettlement.ts)）に `lordPurse` が無い。T16 で扱う。
- 記録に `Failed to acquire 0.15 units of Rye from market for production of Liquor` が 3 回出た（650-8、650-12）。§7 の Wheat の件と同じ種類の見込み。

## 3. 探して分かったこと

### 3.1 市場の数

- 市場の間隔（`getMarketGenerationSpacing()`、[marketSettings.ts](../../src/simulation/marketSettings.ts)）は `2 × (幅 + 高さ) / 町の数^0.6`。小さな地図では地図の大きさに対して間隔が広く、`highIsland` 500 セルでは 12 枚すべてで市場が 1 つだった。
- 1,000 セルでは 12 枚中 9 枚が 2 つ。500〜700 セルでも、町の多いシードでは 2〜4 つになる（`pangea` 500 セルのシード 5 で 4 つ）。

### 3.2 市場が畳まれない 2 つの場合

統合（`Markets.dissolveUnviableMarkets`）は、次の市場を畳まない。どちらもコードの意図どおりで、地図の選び方で避けた。

- 中心が首都の市場（`updateLowRuralWealthMonths()`）。市場が 2 つの時は、1 人あたりの富の少ない方が必ず中央値を下回るので、そちらが首都の市場だと統合は起きない。`highIsland` 500 セルのシード 19 と 600 セルのシード 10 がこれで、首都の市場の方が富がずっと少なかった（最初の 3 か月の 1 人あたりで 4〜15 と 65〜185）。
- 商船を持つ市場（造船（`shipbuilding`）が有効な時。`marketTrafficInFlight()` が `merchantShips`）。`highIsland` は海岸が多く、700 セルのシード 1 では市場が 2 つとも生成の時から商船を持ち、6 か月続けて富が下回っても畳まれなかった。`dissolveCargo` の `handOver` でもこれは変わらない。
- このため `fmg:small` の `dissolvable-market` は、首都でなく商船を持たない市場を数える。陸の広い `pangea` を使った。

### 3.3 火山の採取場

- 火山の設定（`volcanismChance`・`volcanoActiveChance` を 100）では、`highIsland` 500 セルの 12 枚中 5 枚に採取場ができた。
- `taklamakan`（陸が 9 割）の 500 セルでは、25 枚すべてで採取場が 0 だった。原因は調べていない。
- 休火山（`volcanoActiveChance=0`）の地図 B は、採取場の周りに溶岩原（`lavaField`）も火山の荒れ地（`volcanicBarrens`）も無く、火山灰だけが採れる。

### 3.4 町の創設

- `promotion` は、生成の時点で `getSettlementPromotionCandidates()` が候補を返すかを見る。創設は毎年 1 月 1 日で、どの地図も開始日が 1 月 1 日なので、確かめるには 12 か月進める。
- `highIsland` 500 セルのシード 19 は、生成の時点の候補 2 で、1 年後に町が 2 つできた（30 → 32）。地図 A は候補 1 で 1 つ。

## 4. `fmg:small` に足したもの

[generateSmallMaps.mjs](../../scripts/generateSmallMaps.mjs)。説明は [map-scope-small-worlds.md](../plan/map-scope-small-worlds.md) §4。

- `--require volcanic-works`: 動いている火山の採取場がある。
- `--require dissolvable-market`: 市場が 2 つ以上あり、首都でなく商船を持たない市場がある。
- `--require promotion`: 次の 1 月 1 日の創設の候補がある。
- `--min-markets N`: 市場が N 以上。
- `--wait-extensions` を付けると、記録の行と `small-maps.jsonl` に経済の値（市場の数、畳まれうる市場、採取場、採石場）が出る。経済の条件は `--wait-extensions` が無いとエラーにする。

## 5. T15: 火山の採取（2026-12-05）

[works-probe.mts](small-check-maps-20261205/works-probe.mts) で、地図 A・B を進めながら次を見た。`fmg-caravan-raids=off`、市場の設定は既定。

- 納め先: `VolcanicOperations.produceMonth()` の中の `Markets.addMineSupply()` を横取りし、納めた市場と、その時の町の市場（市場の領域の列、無ければ `burg.market`）を比べた。
- ずれ: 採石場・火山の採取場・建設の `marketId` と、町の今の市場が違う件数。命令の直後と各月の終わりに数えた。
- 決済報告: `startSettlementReports()` の月ごとの報告の残差と `undeclaredMoves`。

実行した手順（数字は進める月数）:

```sh
P=docs/analytics/small-check-maps-20261205/works-probe.mts
npx tsx $P <A>.fmg "3,markets,1,markets,1,markets,1,minerals,1,economy,1"
npx tsx $P <A>.fmg "1,add:42,1,markets,1,markets,1,remove:4,1,add:42,economy,1"
npx tsx $P <A>.fmg "1,add:42,1,remove:4,1"
npx tsx $P <B>.fmg "3,markets,1,minerals,1,economy,1"
```

### 5.1 結果

| 地図 | 採取場 | 月ごとの納め（トン） | 納め先の誤り | 決済報告 |
| --- | --- | --- | ---: | --- |
| A（活火山） | 町 42（首都の市場 1）、7 人 | 火山灰 3.5、硫黄 2.333、黒曜石 0.583 | 0 | 残差 1e-10 未満、宣言外 0（全 17 か月） |
| B（休火山） | 町 1（19 人）、町 10（7 人）、市場 1 | 火山灰 13（硫黄・黒曜石なし） | 0 | 残差 1e-10 未満、宣言外 0（全 6 か月） |

- 命令の直後のずれ:

| 命令 | 採取場の町の市場は変わったか | 直後のずれ（採石場・火山・建設） |
| --- | --- | --- |
| `regenerate markets`（市場の組み替え） | A で 3 回、B で 1 回は変わらず。町 42 に市場を足した後の 1 回は、市場 4 が市場 1 に吸収され、採取場が 4 → 1 に変わった | すべて 0 |
| `regenerate minerals`（採取場の作り直し） | 変わらない | 0 |
| `regenerate economy`（経済の作り直し） | 町 42 に市場を足した直後でも、作り直した採取場は市場 1 | 0 |
| `markets.add`（町 42 に市場を足す） | 1 → 4 | 1・1・1 |
| `markets.remove`（市場 4 を消す） | 4 → 1 | 1・1・1 |

- `markets.add` と `markets.remove`（市場の一覧ダイアログの追加・削除）は `reanchorBurgWorks()` を呼ばない。ずれは翌月の生産の初めの `reanchorBurgWorks` の段で直り、その月の納め先は新しい市場だった。
- 火山の採取場の `marketId` を読むのは `VolcanicOperations.produceMonth()` だけで、その直前に番号が直る。このため、火山の採取場ではこのずれで納め先を誤らない。
- 採石場は、毎年 1 月 1 日の雇用の見直し（`reconcileAnnualBasicEmploymentWorkers()` → `getQuarryHiringShare()`）で、`marketId` の市場の値段を読む。月の生産とは別の流れなので、12 月の追加・削除の後は古い市場の値段で人数を決める見込み（動かしてはいない）。T16 で扱う。
- 再生成の命令の名前 `replaceMarkets()` は今のコードに無い。`economy` の再生成は `initializeEconomy()` で全部作り直し、採取場も今の市場で作られる。

## 6. T16: 市場の統合と、市場の一覧ダイアログの追加・削除（2026-12-05）

[reanchor-probe.mts](small-check-maps-20261205/reanchor-probe.mts) で、地図 A を進めながら次を見た。`fmg-caravan-raids=off`。

- ずれ: 採石場・火山の採取場・建設の `marketId` と町の今の市場、動いている鉱山の `marketId` と鉱床のセルの市場が違う件数。各月の終わり、命令の直後、毎年 1 月 1 日の雇用の見直しの時（`InnFacilities.settleAnnual()` の直前。同じ系の中で `reconcileAnnualBasicEmploymentWorkers()` の直後に走る）に数えた。
- 統合: `Markets.dissolveUnviableMarkets()` の前後で、お金の種類ごとの増減と記帳の差（`startMoneyFlowTotals()`）。
- 決済報告: 月ごとの残差と `undeclaredMoves`。

```sh
P=docs/analytics/small-check-maps-20261205/reanchor-probe.mts
npx tsx $P <A>.fmg '{"dissolveWealthShare":1,"dissolveMonths":1,"dissolveCargo":"handOver"}' 13
npx tsx $P <A>.fmg '{"dissolveWealthShare":1,"dissolveMonths":1,"dissolveCargo":"windDown"}' 30
npx tsx $P <A>.fmg '' "23,d30,nodemo,remove:2,d1"
npx tsx $P <A>.fmg '' "23,d30,nodemo,add:42,d1"
```

### 6.1 統合

| `dissolveCargo` | 畳まれた市場 | 月の終わりのずれ | 宣言外（直す前） | 残差 |
| --- | --- | ---: | --- | --- |
| `handOver` | 650-8 に市場 2（町 4。採石場・建設・鉱山 15 件）、651-1-1 に創設直後の市場 4 | 0 | 650-8 に `lordPurse` 1 件（3,005.42） | 1e-10 未満 |
| `windDown` | 651-3 に創設された市場 4 だけ。市場 2 は 650-8 から 2 年近く畳む途中（`dissolving`）のまま | 0 | 0 | 651-3 に `ruralHousehold` 0.01 |

- 宣言外の `lordPurse` は、畳む市場の教区の財布（`parishPurseKey`）を吸収先へ移す処理（`readdressMarketHoldings()`）。段の `moves` に足した後は 0。
- 統合の段は月の生産の後に走るので、月の終わりのずれ 0 は段の中の `reanchorBurgWorks()` と `MineOperations.reanchorOperations()` が効いた結果。
- `sim-golden` でも同じ設定（`handOver`）で 1 か月目に市場 5、2 か月目に市場 4 が畳まれた。2 か月目に `ruralHousehold` 0.01 の残差が出た。

### 6.2 新しく見つかったこと（1 つ目は T25、2 つ目は T26 で直した）

- **`windDown` で、自分の領域の町と荷をやり取りする市場が畳まれない。** 市場 2 を待たせていたのは、ほとんどが自分の町との間の隊商（`burg11 → market2`、`market2 → burg14` など）で、毎月新しく出る。`marketTrafficInFlight()` の `caravanNamesMarket` が、売り手・買い手が町の隊商も数える。設計（[market-founding-viability.md](../plan/market-founding-viability.md) §4.2）では、待つのは市場どうしの荷で、自分の町への荷は付け替える。§4.1 の「M2 は一度も畳まなかった」（町への荷）と同じ形が、`windDown` にも残っている見込み。`windDown` は既定なので、既定の設定でも統合が起きにくい。
- **統合で農村の財布が 0.01 増える。** 地図 A の 651-3 は、市場 4 を畳む前後で全市場の合計が 44,417.53 → 44,417.54、記帳の差 0.01。`moveFarmHoldings()` は行き先ごとに `rn(財布 × 割合, 2)` を移すので、全部のセルが動くと合計が財布を超え、畳む市場に負の端数が残る（コードで確認）。`absorbMarketHoldings()` は財布が正の時だけ移すので、負の端数は市場ごと消える。

### 6.4 T25 の直しの後（2026-12-05）

`windDown` で待つのを市場どうしの荷だけにし、町との隊商と予約は畳む時に取り込み先へ付け替えた（[settlement-remaining-tasks.md](../plan/economy/settlement-remaining-tasks.md) T25）。地図 A を作り直し（§1 の手順。町・市場・採取場の数は同じ）、同じ設定で 30 か月進めた。

| | 直す前 | 直した後 |
| --- | --- | --- |
| 市場 2 | 650-8 から畳む途中のまま。650-11 からは市場どうしの荷 0、町との隊商 34〜49・予約 31〜49 で待つ | 650-10 の終わりに畳まれた |
| 市場 4（651-1-1 に創設） | 651-3 に畳まれた | 651-3 の終わりに畳まれた |
| 畳んだ直後に消えた市場を指す隊商・予約 | — | 0 |
| 残差・宣言外 | 1e-10 未満・0 | 1e-10 未満・0 |

### 6.3 市場の一覧ダイアログの追加・削除

毎年 1 月 1 日の町の創設は、市場を作らない時も `reanchorBurgWorks()` を呼ぶ。このため人口の計算を止めて（`simDemographics`、創設が起きない）、12 月 31 日に操作した。

| 12 月 31 日の操作 | 1 月 1 日の雇用の見直しの時のずれ（採石場・火山・建設・鉱山）: 直す前 | 直した後 |
| --- | --- | --- |
| `markets.remove`（市場 2） | 3・0・9・1（消えた市場 2 を読む） | 0・0・0・0 |
| `markets.add`（町 42） | 1・1・1・0 | 0・0・0・0 |

- 雇用の見直し（`economy.annualUrbanLabor`）はその日の tick の中、12 月分の決済は日の終わり（day finalizer）なので、見直しが先に走る。T15 の見込みどおりだった。
- 創設のある年は、創設の付け替えが覆い隠していた（12 月 31 日の操作でも 1 月 1 日のずれは 0）。

### 6.5 T26 の直しの後（2026-12-05）

`moveFarmHoldings()` が行き先ごとに移す額を、元の額のうちまだ移していない残りで頭打ちにした（[settlement-remaining-tasks.md](../plan/economy/settlement-remaining-tasks.md) T26）。

```sh
npx tsx $P tests/fixtures/sim-golden.fmg '{"dissolveWealthShare":1,"dissolveMonths":1,"dissolveCargo":"handOver"}' 3
```

| | 直す前 | 直した後 |
| --- | --- | --- |
| 1064-3-1（市場 4 を畳む）の農村の財布の合計 | 0.01 増える | 25,284.53 → 25,284.53 |
| 決済報告の残差（3 か月） | 2 か月目に `ruralHousehold` 0.01 | 1e-10 未満 |
| 宣言外 | 0 | 0 |

地図 A の `windDown`（651-3）は、地図を作り直す必要があるので流していない。

## 7. T17: 町の創設の後の番号（2026-12-05）

[promotion-probe.mts](small-check-maps-20261205/promotion-probe.mts) で、経済の `fmg:settlement-promoted` の処理（[simulation.ts](../../src/extensions/economy/simulation.ts)）の中のずれを、段ごとに数えた。市場の追加（`Markets.addMarket`）の後、領域の引き直し（`Markets.expandTerritories`）の後、`reanchorBurgWorks()` の後（`MineOperations.reanchorOperations()` に入る時）、処理の後、1 月の雇用の見直しの時、各月の終わり。市場の設定は既定、`fmg-caravan-raids=off`。

```sh
P=docs/analytics/small-check-maps-20261205/promotion-probe.mts
npx tsx $P <A>.fmg '' 13
npx tsx $P tests/fixtures/sim-golden.fmg '' 25
```

| 地図 | 創設 | 市場 | 引き直しの後のずれ（採石場・火山・建設・鉱山） | `reanchorBurgWorks()` の後 | 処理の後・雇用の見直しの時 |
| --- | --- | --- | --- | --- | --- |
| A | 651-1-1、町 48（セル 697、国 2） | 4 を新設（204 セル） | 0・0・0・5 | 0・0・0・5 | 0・0・0・0 |
| `sim-golden` | 1065-1-1、町 96・97 | 新設なし（間隔で断られる） | （引き直さない） | 0・0・0・0 | 0・0・0・0 |
| `sim-golden` | 1066-1-1、町 98 | 新設なし | （引き直さない） | 0・0・0・0 | 0・0・0・0 |
| `sim-golden` | 1066-1-1、町 99（セル 1388、国 2） | 6 を新設 | 1・0・1・1（町 34 の採石場・建設が市場 4 → 5） | 0・0・0・1 | 0・0・0・0 |

- 地図 A では、市場 4 の領域に既存の町が入らず、採石場・建設の付け替えは空振りだった。効いたのは鉱山の付け替えだけ。
- `sim-golden` の町 99 では、市場 6 の新設で領域が引き直され、町 34 が市場 4 から 5 へ移った。`reanchorBurgWorks()` が採石場と建設を、続く `MineOperations.reanchorOperations()` が鉱山を、その場で直した。1 月の雇用の見直しは創設の後に走り、ずれは 0。月の生産の段の付け替えより先なので、この呼び出しが無いと見直しは古い市場を読む。
- 月の終わりのずれは、どちらの地図も毎月 0。
- テスト: [marketWorksReanchor.node.test.ts](../../src/simulation/marketWorksReanchor.node.test.ts) に、`sim-golden` の開始日にセル 1388 へ町を置いて `fmg:settlement-promoted` を出す場合を足した（2 年進めると 140 秒かかるため）。市場ができ、採石場・建設の番号が変わり、ずれは 0。処理の中の `reanchorWorksToCatchments()` を外すと落ちる（番号が変わらない）ことを確かめた。
