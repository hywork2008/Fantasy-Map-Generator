# Advance Time の処理時間と縮められる所（2026-12-12）

- 対象: ブランチ `feature/shipyard-build-speed`（9f5f9cfab）。ヘッドレスの時間進行（`advanceWorld(host, { days: 1 })` を月末まで繰り返す、最近の観測スクリプトと同じ進め方）
- 地図: world-2104（`docs/analytics/raw/normal-weather-20261128/maps/`）。補助に world-2101
- 条件: `fmg-caravan-raids` オフ、`fmg-shipyard-viability-check`・`fmg-shipyard-material-reach-check` オン、収穫のぶれ0（`harvestVariability: 0`）。拡張はすべて有効
- 計測: [tickTiming.mts](advance-time-speed-20261212/tickTiming.mts)（tick ステップの観察器 `setTickStepObserver` で、`measureTickStep` のラベルごとの自己時間と月ごとの壁時計を記録。ラベルに入らない時間は月160 ms ほど）と `node --cpu-prof`（[cpuProfileSummary.cjs](advance-time-speed-20261212/cpuProfileSummary.cjs) で集計）
- 機械: Mac mini M4。計測と並行してほかの実行を最大3本走らせた回があり、壁時計には±5%ほどの揺れがある

## 1. 今の処理時間（world-2104、12か月）

| 区間 | 時間 |
| --- | ---: |
| 地図の読み込み＋準備（`loadWorld`） | 31.0 秒 |
| 1か月目 | 26.7 秒 |
| 2〜11か月目（平均） | 19.4 秒 |
| 12か月目（年の替わり目） | 50.3 秒 |
| 12か月の進行の合計 | 271 秒 |

world-2101 は読み込み19.7 秒、定常月14 秒、12か月目26 秒で、上位の処理の顔ぶれは同じだった。

### 1.1 定常月（2〜11か月目の平均 19.4 秒）の内訳

| ラベル | 秒/月 | 主な中身（CPUプロファイル） |
| --- | ---: | --- |
| `production:burgLoop` | 6.5 | 生産判断ごとの織物の注文 `computeTextileMarketOrders`（約2.9 秒/月）、`planProductionDecision` |
| `economy:caravanMovement` | 1.7 | 約8割が商船の状態の配信（§2.2） |
| `system:characters.roster.finalize` | 1.7 | 名簿の更新 `advanceRoster` の `synchronizeTitle`（§3.2） |
| `shipbuilding` | 1.6 | 海軍の航海の交易 `settleNavyVoyageTrade` など |
| `production:rural` | 1.5 | 家畜の放牧の容量 `getGrazedCarryingCapacity`、家計の需要 `getMarketPeople` |
| `production:planRetail` | 0.7 | 小売の補充計画（経路はキャッシュ済み） |
| その他（各0.6秒未満） | 約5.7 | 交易・塩・帳簿・軍の移動・人口など |

### 1.2 1か月目と12か月目が重い理由

- 1か月目（+7 秒）: 経路探索 `findRoutePath` の結果のキャッシュが読み込み直後は空で、1か月目に5,770 回探索する（7.3 秒）。2か月目以降は月850 回ほど（0.6〜0.9 秒）。キャッシュは消されていない（`clearRouteCache` は0回）。
- 12か月目（+31 秒）: 年次の公共事業 `PublicWorks.settleAnnual` の道路候補の順位付け（`economy:annualInfrastructure` 21.5 秒）と、年次の農地の更新（`economy:annualAgTech` 6.2 秒、うち `reconcileForestClearanceForAgriculture` 2.9 秒）。

## 2. 結果を変えずに縮められる所（試して確かめた）

3つとも worktree で試し、12か月後の保存データの区画ごとのハッシュ（`hashArchiveBytes` の `sections`）が、変更前と `world.notes` 以外すべて一致した（`world.notes` は変更前同士でも違う。§4）。

### 2.1 読み込み時の風の気候の検証（約26 秒 → 0）

- 読み込みのたびに修復として `DevelopmentPotential.generate()` が走る（計測用の地図が古い修復版で保存されているため）。その中の村の粉挽きの計画が、セルごとに `getDailyWindStats` を引く。
- `ensureCellWindClimate` は、気候入力の凍結スコープ（`withFrozenClimateInputs`）の外では、呼ばれるたびに格子全体の点・隣接・高さをハッシュしてキャッシュを確かめる（`computeGeographyKey`）。時間進行中はスコープの中なので1回で済むが、読み込み時はスコープの外で、ハッシュだけで約25 秒かかっていた。
- 試した変更: `DevelopmentPotential.generate()` を `withFrozenClimateInputs` で包む。読み込みは31.0 → 5.4 秒。ブラウザで地図を開く時も同じ経路を通るはずだが、ブラウザでは確かめていない。

### 2.2 商船の状態の配信（定常月 1.7 → 0.5 秒）

- `applyCaravanHullPositions`（造船）は、キャラバンに付いた商船1隻ごとに変更の通知 `fmg:shipbuilding-merchant-hull-changed` を出す。経済はその通知のたびに全商船のスナップショットを求め、全船を照合する（`reconcileMerchantHulls`、`recordMerchantHullOwnership`）。毎日、船の数の二乗の仕事になる。
- 経済側の通知の受け手は中身を見ず、スナップショットを求めるだけなので、通知を呼び出しの最後に1回にまとめた。
- `economy:caravanMovement` は定常月1.67 → 0.47 秒。world-2101 では同じラベルが定常月の19%（2.7 秒）を占めるので、効きはそちらの方が大きいはず。

### 2.3 年次の道路候補の順位付け（12か月目 21.5 → 0.2 秒）

- `corridorRouteScores` の `demandOf` は、交易回廊（`TradeCorridor`）ごとに全回廊を数え直して順位を出す（回廊の数の二乗）。しかも州ごとの `findRoadCandidates` から毎回呼ばれる。
- 試した変更: 荷の量（`cargoSlots`）を1回並べ替え、二分探索で「自分以下の数」を数える。数える対象は同じなので値は変わらない。
- 州ごとに同じ回廊の一覧から同じ順位を作り直しているので、`settleAnnual` の中で1回だけ作る形にすればさらに減るが、今の時間（0.2 秒）では要らない。

### 2.4 3つを合わせた効果（実測、world-2104、12か月）

| 区間 | 変更前 | 変更後 |
| --- | ---: | ---: |
| 読み込み＋準備 | 31.0 秒 | 5.4 秒 |
| 1か月目 | 26.7 秒 | 24.4 秒 |
| 2〜11か月目（平均） | 19.4 秒 | 17.5 秒 |
| 12か月目 | 50.3 秒 | 27.2 秒 |
| 読み込みと12か月の合計 | 302 秒 | 232 秒（−23%） |

36か月の観測に当てはめると、およそ13.8 分 → 11.2 分（−19%）の見込み（読み込み1回、年の替わり目3回、定常月の差1.9 秒 × 36）。

差分: 3ファイル（`developmentPotential.ts`、`tradeCorridorLedger.ts`、`shipyardQueue.ts`）、18行の追加。2026-12-12 に作業ブランチへ取り込んだ（未コミット）。

## 3. 縮められるが、確かめや判断が要る所

### 3.1 織物の注文のキャッシュ（定常月 約3 秒、結果が変わる。§5 で導入）

- 織物の注文（`getTextileMarketOrders`）のキャッシュは、生産判断1回の範囲（`withTextileOrdersCache`、`makeProductionDecision` の中）しか持たない。burg ループでは同じ市場の注文を判断ごとに作り直している。
- burg ループ全体を `withTextileOrdersCache` で包むと、定常月は17.5 → 14.3 秒（burg ループ 6.5 → 1.9 秒）になった。
- ただし結果が変わる。62日後は一致したが、12か月後は経済・人物・造船・地図の多くの区画が違った。burg ループの中で、注文の入力（市場の在庫・値段・農村の予算のどれか）が、ほかの burg の生産で動いていると読める。
- 次に決めること: 注文が burg ループの中で何によって動くかを調べ、その入力が変わった市場だけ作り直す形にするか、ループの最初の注文で決める形をモデルとして受け入れるか。後者は校正の結果を動かすので、§2 とは別に扱う。

### 3.2 名簿の更新（毎日 約55 ms、定常月 1.7 秒。§5 で導入）

- `characters.roster.finalize` は毎日 `advanceRoster()` を回す。その中の `synchronizeTitle` が、slot ごとに全任命（`roster.appointments`）を `filter` し、役職と組織を線形探索する（slot の数 × 任命の数）。`advanceRoster` の時間の75%がここ。
- 任命を slot ごとに引ける索引を `advanceRoster` の初めに作れば、結果を変えずに大半を消せる見込み。ただしループの途中で任命が閉じたり（`closeAppointments`）増えたり（`ensureSlot`）するので、索引の更新を合わせる必要がある。試していない。
- `advanceRoster` の仕事は年（`clockYear()`）しか見ていないので、年が替わった日だけ回す形も考えられるが、途中の日に名簿が変わる場合（任命・死亡）との関係を確かめていない。

### 3.3 そのほか（小さい）

- 1か月目の経路探索（7 秒）は読み込みごとの固定費。キャッシュを保存データに持たせれば消えるが、保存データが大きくなる割に得は観測1回あたり7 秒。
- 年次の農地の更新（`economy:annualAgTech` 6.2 秒/年）は土地利用の幾何計算（`placeLandUses`、`clipConvex`）で、すぐ削れる型ではない。
- 2026-08 の調査（[advance-year-performance.md](advance-year-performance.md)）の P2（`tickManpower`、軍の代替処理）は、今の計測では上位に無い（`core:demographics` 0.35 秒/月など）。

## 4. 計測上の注意: 保存データのハッシュが同じコードでも揺れる

- 変更前のコード同士で12か月後のゴールデンハッシュ（`--hash`）が一致しない。62日後は一致する。
- 区画ごとに比べると、違うのは `world.notes` だけで、連隊の注記の由来の文（「Regiment was formed in 1179 … during the Hatian War」の年と戦争名）が実行ごとに変わる。シミュレーションの乱数の外で作られている。シミュレーションの状態そのものは一致する。
- 国家（nobility）の出来事のID（`skirmish-…-${Date.now()}` など）にも壁時計が入り、出来事が起きれば保存データに入る。今回の比較は、念のため `Date.now` を定数に固定する前処理（`--import`）を入れて行った。
- 変更の前後を保存データで比べる時は、全体のハッシュではなく、`world.notes` を除いた区画ごとのハッシュで比べる。

## 5. §3.1・§3.2 を入れた結果（2026-12-12）

- §3.1: burg ループの同期の経路（`run`）と、地図生成時の分割の経路（`runAsync`、`withTextileOrdersCacheAsync` で await をまたいで持つ）の両方で、市場ごとの織物の注文をループの最初の要求で1回だけ計画する。両経路の結果は揃う。結果の変化は受け入れた（2026-12-12 決定）。
- §3.2: `synchronizeTitle` に、slot ごとの任命・id ごとの役職と組織の索引（`titleIndex`）を入れた。3つの一覧は push だけで伸びるので索引は追記に追従し、任命の終了（`endYear`）は読む時に見る。役職は名簿の順に回す。
- 結果: 12か月後の保存データは、§3.1 だけを入れた実験（§3.1 の数字）と `world.notes` 以外一致した。よって §3.2 は結果を変えない。§3.1 による変化は §3.1 のとおり経済・人物・造船など多くの区画に及ぶ。

| 区間（world-2104、12か月） | 変更前 | §2 の3つ | §2＋§3.1＋§3.2 |
| --- | ---: | ---: | ---: |
| 読み込み＋準備 | 31.0 秒 | 5.4 秒 | 5.9 秒 |
| 1か月目 | 26.7 秒 | 24.4 秒 | 23.8 秒 |
| 2〜11か月目（平均） | 19.4 秒 | 17.5 秒 | 12.4 秒 |
| 12か月目 | 50.3 秒 | 27.2 秒 | 21.4 秒 |
| 読み込みと12か月の合計 | 302 秒 | 232 秒 | 176 秒（−42%） |

定常月の `production:burgLoop` は 6.0 → 1.8 秒、`system:characters.roster.finalize` は 1.69 → 0.36 秒。36か月の観測なら、およそ13.8 分 → 8 分の見込み。

## 6. 標準の地図での36か月（2026-12-12）

- 変える前: 37bc3ce6a（§2 の3つまで）。変えた後: それに §3.1・§3.2 を足した作業中の木
- 観測: [scripts/auditShipEarnings.mts](../../scripts/auditShipEarnings.mts)。条件は SV3（[ship-value-sv3-20261210.md](ship-value-sv3-20261210.md)）と同じ（造船の採算の判定オン、`FMG_CONFLICT_AUTONOMY=peace`、襲撃オフ、平年の天気）。8本を同時に回した（[run.sh](advance-time-speed-20261212/run.sh)）
- 地図: world-2101・2103・2104（`normal-weather-20261128/maps`）、world-2113（`unpaid-payments-20261208/maps`）
- 集計: [compare.py](advance-time-speed-20261212/compare.py)（月の平均は最初の3か月を除く。人口と財布は36か月目）。結果は [compare.json](advance-time-speed-20261212/compare.json)

### 6.1 処理時間（8本同時）

| 地図 | 変える前 | 変えた後 | 差 |
| --- | ---: | ---: | ---: |
| world-2101 | 13.7 分 | 10.0 分 | −27% |
| world-2103 | 19.6 分 | 15.3 分 | −22% |
| world-2104 | 20.2 分 | 15.7 分 | −22% |
| world-2113 | 20.6 分 | 16.9 分 | −18% |

変えた後の4本が先に終わり、変える前の4本は終わりの方を空いた機械で走ったので、差は実際より小さめに出ている。

### 6.2 校正で見ている数字

| 項目 | 2101 | 2103 | 2104 | 2113 |
| --- | --- | --- | --- | --- |
| 人口（36か月目） | ±0.0% | ±0.0% | ±0.0% | ±0.0% |
| 取引の額（月の平均） | −0.6% | −3.2% | +1.5% | +0.9% |
| 陸の出荷の枠 / 海の出荷の枠 | −0.6% / +1.9% | −0.7% / −0.8% | +0.1% / −1.3% | +0.0% / −2.2% |
| 値段の散らばり（ln の標準偏差） | +0.2% | −0.2% | −0.1% | +0.2% |
| 穀物の値 ÷ 値（`stapleCrop`） | +0.1% | −0.1% | +0.0% | −0.1% |
| 町の家の財布 / 国庫（36か月目） | −0.6% / −1.9% | −1.2% / −5.9% | −0.7% / +0.5% | +0.7% / +1.1% |
| 市場の財布（36か月目） | 5,888 → 12,418 | −3.8% | +36% | +19% |

### 6.3 織物

| 項目（月の平均） | 2101 | 2103 | 2104 | 2113 |
| --- | --- | --- | --- | --- |
| 家計の織物の買い物（`household.textiles`、市場の受け取り） | −1.3% | −9.9% | −5.5% | −10.8% |
| うち農村の家（`textile.householdBuy`） | −3.2% | −13.5% | −8.4% | −14.8% |
| うち町の家 | +1.1% | −4.5% | −1.8% | −5.1% |
| 農村の織物の材料の売り上げ（`ruralTextile.sale`） | +14.0% | +7.3% | +20.3% | +14.6% |
| Linen の値段 | −2.0% | −5.7% | −2.2% | −2.5% |
| Cloth の値段 | −0.8% | −3.3% | −0.4% | −1.6% |

- 動いたのは織物の家計の買い物と、農村の織物の材料の売り上げ。人口・取引・出荷・穀物の値はほとんど動かない。
- 家計が町の市場で買う織物は月に1〜11%減り、減ったのは主に農村の家（3〜15%）。農村の織物の材料の売り上げは7〜20%増えた。注文をループの最初で決めるので、月のうちに先に回った burg の生産で注文が減らなくなり、織物の作り手が材料を多く買い、家計の買い物の値（Linen・Cloth）が少し下がった、と読める。ただし買い物の減りと値段の下がりが同じ向きに出る理由は、この観測では分けられない。
- 市場の財布（36か月目の残高）は2101で倍になったが、元が5,888 と小さく、月の末の残高は大きく揺れる。
- 国庫は2103で−5.9%。ほかの3枚は±2%以内。

### 6.4 生の出力

Git 管理外の `docs/analytics/raw/advance-time-speed-20261212/`。

| ファイル | バイト | SHA-256 |
| --- | ---: | --- |
| `base-2101.jsonl` | 8313078 | `cae9caf5613d2fec32f7ae9a2cead98f83b8bd8bdef94e0de84a6a641d27c992` |
| `base-2103.jsonl` | 6352129 | `9ebece431984734250aa692a861c6ba3bff6382858cda6007dc74a775f2b32a8` |
| `base-2104.jsonl` | 7568729 | `75fd5bfac2d6e5335107b7073ac968cd1998115cac448889ff03b4d36089e3af` |
| `base-2113.jsonl` | 5954561 | `660fabea8fe19fca9237efc7c33eafde7b941d0a0bc8d227a3a5678e5067e311` |
| `after-2101.jsonl` | 8313321 | `195ee97fa6aacb0cf7cbaffc03052aec08492dff2a0b869cbe598f8ea6beedb3` |
| `after-2103.jsonl` | 6334843 | `32225e2a9e0199a364c68937a5cf68bb4c41f04a7ff49b862f8897dcf0a9f346` |
| `after-2104.jsonl` | 7534297 | `5f1465e50125d28c12eef34f8e19dcede6db3aa2a0829857eceffc97d5f28bae` |
| `after-2113.jsonl` | 5982089 | `e59978ba5cb796fe83e269f15d64479a7dea1042beaee574e45ad65dd2e4db5e` |

## 7. 次に進める作業

1. §6.3 の織物の買い物の減り（農村の家で3〜15%）を、校正の目標から外れていないか確かめる。外れるなら、注文をループの最初で決める形のまま、織物の需要の側で合わせる。
2. 定常月で残る大きい処理は `shipbuilding`（1.7 秒、海軍の航海の交易 `settleNavyVoyageTrade`）と `production:rural`（1.5 秒、放牧の容量 `getGrazedCarryingCapacity`）。
