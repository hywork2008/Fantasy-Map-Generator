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

差分: 3ファイル（`developmentPotential.ts`、`tradeCorridorLedger.ts`、`shipyardQueue.ts`）、18行の追加。作業ブランチにはまだ入れていない。

## 3. 縮められるが、確かめや判断が要る所

### 3.1 織物の注文のキャッシュ（定常月 約3 秒、結果が変わる）

- 織物の注文（`getTextileMarketOrders`）のキャッシュは、生産判断1回の範囲（`withTextileOrdersCache`、`makeProductionDecision` の中）しか持たない。burg ループでは同じ市場の注文を判断ごとに作り直している。
- burg ループ全体を `withTextileOrdersCache` で包むと、定常月は17.5 → 14.3 秒（burg ループ 6.5 → 1.9 秒）になった。
- ただし結果が変わる。62日後は一致したが、12か月後は経済・人物・造船・地図の多くの区画が違った。burg ループの中で、注文の入力（市場の在庫・値段・農村の予算のどれか）が、ほかの burg の生産で動いていると読める。
- 次に決めること: 注文が burg ループの中で何によって動くかを調べ、その入力が変わった市場だけ作り直す形にするか、ループの最初の注文で決める形をモデルとして受け入れるか。後者は校正の結果を動かすので、§2 とは別に扱う。

### 3.2 名簿の更新（毎日 約55 ms、定常月 1.7 秒）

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

## 5. 次に進める作業

1. §2 の3つの変更を作業ブランチに入れるか決める（入れるなら、関係するテストと `npm run lint` を通す）。
2. §3.2 の名簿の更新の索引化を試し、12か月の区画ごとのハッシュで結果が変わらないことを確かめる。
3. §3.1 の織物の注文が burg ループの中で動く理由を調べる。
