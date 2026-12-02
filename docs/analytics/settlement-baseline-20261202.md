# 経済決済の基準値とお金の保存の確認（2026-12-02）

[advance-time-economy-pipeline.md](../plan/economy/advance-time-economy-pipeline.md) Phase 0 の 1（基準値）と 4（お金の保存の確認）。

- コード: `725547e35`。地図・設定: [20261201-balance.md](../plan/economy/20261201-balance.md) と同じ（`sheep-birth-20261130/maps/s2201-k2.8-opt2`・`s2203-k2.8-opt2`、25 か月、平和、襲撃なし、`harvestVariability: 0` ほか）。
- 手順: [run.sh](settlement-baseline-20261202/run.sh)、[probe.mts](settlement-baseline-20261202/probe.mts)、[compare.py](settlement-baseline-20261202/compare.py)。結果は `raw/settlement-baseline-20261202/`。
- 3 本同時（M4、1 本 2〜2.6 GB、25 か月で約 20 分）。

## 1. 基準値

`baseline-2201.json`・`baseline-2203.json`。毎月、次を持つ。

- 世界のハッシュ（`hashArchiveBytes(host.saveArchive())`、golden checkpoint と同じ。区分ごとのハッシュ付き）
- お金の持ち主ごとの合計と、借り（未払い・債務・取引の税）の合計
- 国・町・町の家計・市場ごとの残高と未払い、領主の財布
- 商品収支台帳の月の区間（品ごとの期首・期末・出入り・`accountingGap`）
- 段ごとのお金の出入り（§2）

**決定的であることを確かめた**: 2201 を 2 回走らせた出力はバイト単位で同じだった（25 か月すべてのハッシュが一致）。観測を足した版（`dealtax-2201.json`、13 か月）も基準値とすべて一致し、観測が世界を変えないことも確かめた。

使い方（Phase 1 以降）: 同じ `run.sh` の行で候補のコードを走らせ、`compare.py <baseline.json> <candidate.json>` で比べる。「数値同値」の段階は exit 0（全月一致）が完了条件。ずれた時は、最初にずれた月・ハッシュの区分・動いた口座を出す。

**基準値はコード `725547e35` のもの。** Phase 1 を始める前に校正の変更が入ったら、Phase 1 の直前のコードで取り直す。

## 2. お金の保存

`scripts/lib/observeViews.mts` の `createMoneyFlowRecorder` と同じ方法で、お金の持ち主の合計の変化を、その時に走っていた一番内側の `measureTickStep` の段に付けた。持ち主の間で動いただけなら段の合計は 0、0 でなければその段でお金が生まれたか消えた。持ち主は observeViews の 12 種から、借りである `marketPayable`（農村への穀物の未払い）を除き、漏れていた国の信用プール（`state.creditPoolBalance`）を足した。荷に付いた預かり金（`escrowAmount`・`lockedCapital`）は市場の `tradeEscrow`・`tradeCapitalLocked` の内訳なので足していない。

### 2.1 取引の税は時間差で、取りこぼしはほぼ無い

取引の税は、売りの段で売り手の受け取りから差し引かれ、月末の `production:taxes` で国庫に入る。段ごとに見ると、売りの段で消えて税の段で生まれたように見える。取引の税（取引の一覧の `tax + importTax` の合計）を借りとして足すと（`dealtax-2201.json`）、世界との取引（`globalTrade`）と委託精算の段の差はぴったり 0 になった。毎月作られた税と、翌月の初めに一覧から消える税はほぼ一致する（差は最大で約 70）。

### 2.2 残る「生まれた・消えた」（2201、13 か月、取引の税を借りとして足した後）

| 段 | 差 | 中身 | 分類 |
| --- | ---: | --- | --- |
| `economy:annualPlants` | −18,579 | 薬局・実験工房・病院など約 20 の施設が、設立費と維持費を国庫から引き、誰にも払わない（[chemMedCommon.ts:167](../../src/extensions/economy/generators/chemMedCommon.ts#L167) `debitTreasury`） | **消える** |
| `money:mint` | +11,471 | 鋳造 | 外部（正当） |
| `production:pricesAndLabor` | −3,955 | 輸送資産（荷車・船）の注文。材料を市場自身の在庫から取り出し、代金を市場の金庫（足りなければ商会資本）から引いて、どこにも払わない（[transportAssetOrders.ts:585-607](../../src/extensions/economy/generators/transportAssetOrders.ts#L585-L607)）。工賃は注文に取り置かれ、後で町の家計へ払われる | **消える（要確認）** |
| `money:coinWear` | −1,709 | 貨幣の摩耗 | 外部（正当） |
| `taxes:fiscalEvents` | +1,570 | 国の財政の出来事（借入など） | 外部（正当、未確認） |
| `(other)` | −1,280 | 1 月 1 日だけ、計測の段の外で国庫から切りのいい額（2 年目は −640）。2 枚の地図で同じ額。港の整備費（[portDevelopment.ts:80](../../src/generators/portDevelopment.ts#L80)、国庫から引き誰にも払わない）の可能性が高い（未確認） | **消える（要確認）** |
| `production:burgLoop` | +450 | 町ごとのループ。取引の税の分を除いても生まれている | 不明 |
| `shipbuilding` | +259 | 造船 | 不明 |

25 か月（取引の税を足す前）の合計: 2201 はお金の総量が +4,344、2203 は +32,938。差の大部分は鋳造（+3.5 万・+5.8 万）と施設の支払い（−2.5 万・−2.0 万）。

### 2.3 商品

商品収支台帳の `accountingGap`（記録されなかった在庫の変化）は、**主食の穀物と塩だけ**で起きる（2201、25 か月の月ごとの絶対値の合計: Grain 163 万、Wheat 77 万、Barley 40 万、Oats 34 万、Salt 24 万、Rye 13 万、Peas・Broad Beans 各 5 万）。それ以外の品は丸め程度（10 単位未満）。主食の生産・消費・穀物の裁定取引（`foodProduction.ts`・`foodLedgerConsumption.ts`・`grainArbitrage.ts`）は `recordGoodFlow` を呼ばず、食料の台帳が別に持つ。塩は一部だけ記録している。計上の誤りではなく、台帳の対象外。

## 3. 結論

- 基準値は決定的で、Phase 1 以降の「数値同値」の確認に使える。
- お金は、正当な外部とのやり取りの他に、**誰にも払わずに消える支払い**が少なくとも 2 つある（施設の費用、輸送資産の注文の材料費）。港の整備費も同じ形の可能性が高い。どれも二重計上ではなく、受け取る側の無い支払い。直すと数値が変わるので、リファクタリング（数値同値）とは分けて、校正の課題として扱う。
- `production:burgLoop` +450・`shipbuilding` +259 の出どころは未確認。Phase 3（振替関数）で関数ごとに分かれれば特定できる。
- 主食と塩は商品収支台帳の対象外。Phase 4（在庫移動関数）で台帳に入れるかを決める。

## 4. Phase 1 の確認（2026-12-02）

Phase 1（月次決済と生産の 1 サイクルを段の一覧へ移す）のコードを、`run.sh` と同じ地図・設定・25 か月で走らせ、`phase1-2201.json`・`phase1-2203.json` に置いた。`compare.py` は 2 枚とも `identical: start and 25 months`（exit 0）。数値同値。

この計測は同期の実行（`production.settle`）だけを通る。Preparing economy の分けて回す実行は同じ一覧を歩くが、この計測では通らない。

## 5. Phase 2 の確認（2026-12-02）

Phase 2（`production.settle` の payload を種類つきの要求にし、`skipFoodConsumption`・`foodSettlementsAlreadyApplied`・`producerRefresh`・`productionDirty` を消す）のコードを、`run.sh` と同じ地図・設定・25 か月で走らせた。payload の変更だけの版を `phase2-2201.json`・`phase2-2203.json`、`producerRefresh` まで消した最終版を `phase2b-2201.json`・`phase2b-2203.json` に置いた。`compare.py` は 4 本とも `identical: start and 25 months`（exit 0）。数値同値。

`producerRefresh` はこの計測では一度も走らない（昇格は 1 月 1 日だけで、その日は必ず暦月の決済がある。[settlement-audit-20261202](settlement-audit-20261202.md)）。なので一致は「消しても計測の数値は変わらない」ことの確認で、月の途中の昇格の振る舞い（次の暦月まで待つ）はこの計測では通らない。

## 6. Phase 3 の 1 束目の確認（2026-12-02）

市場の金庫の書き込み 10 ファイルを [accounts.ts](../../src/extensions/economy/generators/accounts.ts) の `postMarketCash` / `setMarketCash` に移したコードを、`run.sh` と同じ地図・設定・25 か月で走らせ、`phase3a-2201.json`・`phase3a-2203.json` に置いた。`compare.py` は 2 枚とも `identical: start and 25 months`（exit 0）。数値同値。台帳は付けずに走らせた（普段の実行と同じ経路）。

## 7. Phase 3 の 2 束目の確認（2026-12-02）

市場の金庫の書き込みをさらに 10 ファイル `postMarketCash` に移したコード（丸めない足し算は `digits: null`）を、同じ地図・設定・25 か月で走らせ、`phase3b-2201.json`・`phase3b-2203.json` に置いた。`compare.py` は 2 枚とも `identical: start and 25 months`（exit 0）。数値同値。

## 8. Phase 3 の 3 束目の確認（2026-12-02）

市場の金庫の書き込みをさらに 10 ファイル移したコード（2 つの市場の間の支払いは `transferMarketCash`）を、同じ地図・設定・25 か月で走らせ、`phase3c-2201.json`・`phase3c-2203.json` に置いた。`compare.py` は 2 枚とも `identical: start and 25 months`（exit 0）。数値同値。

## 9. Phase 3 の 4 束目の確認（2026-12-02）

市場の金庫の書き込みを全部 accounts.ts に移し、`MarketTreasury.balance` を readonly にしたコードを、同じ地図・設定・25 か月で走らせ、`phase3d-2201.json`・`phase3d-2203.json` に置いた。`compare.py` は 2 枚とも `identical: start and 25 months`（exit 0）。数値同値。

## 10. Phase 3 の性能（2026-12-02）

計画 §5 の完了条件 5（`npm run perf:advance-year` で悪化 5% 以内）を、市場の金庫を全部移した時点で測った。比べる相手は Phase 3 の前（Phase 2 のコミット `c2cc801d9`）。別の作業ツリーで開発サーバーを立て（5174 番）、今のコード（5173 番）と交互に 5 回ずつ、既定の引数（Characters + Economy、seed `advance-year-perf`、366 日、市場 90）で回した。台帳は付けていない（普段の実行と同じ経路）。

| | 1 | 2 | 3 | 4 | 5 | 中央値 |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| Phase 2（`c2cc801d9`） | 14508 | 14610 | 14490 | 14542 | 14831 | **14542 ms** |
| Phase 3 の 4 束目 | 14418 | 14437 | 14563 | 14577 | 14625 | **14563 ms** |

差は中央値で +0.14%。各回のばらつき（約 ±1%）より小さく、悪化は見えない。段ごとの中央値も `production:settle` +0.2%、`production:produce` +0.1%、`production:startCycle` +1.1% で、どれも回ごとの揺れの幅に収まる（`production:burgLoop` −3.9% など減った段もある）。

## 11. Phase 3 の 5 束目の確認（2026-12-02）

町の金庫（`burg.treasury`）の書き込みを `postBurgCash` / `setBurgCash` に移したコードを、同じ地図・設定・25 か月で走らせ、`phase3e-2201.json`・`phase3e-2203.json` に置いた。`compare.py` は 2 枚とも `identical: start and 25 months`（exit 0）。数値同値。core の `historyStubFunding`（歴史モードの早送りだけが通る）は計測の開始後に移したので、この計測には入っていない。計測の経路は通らない。

## 12. Phase 3 の 6 束目の確認（2026-12-02）

国庫（`state.treasury`）の書き込みを `postStateCash` / `setStateCash` に移したコードを、同じ地図・設定・25 か月で走らせ、`phase3f-2201.json`・`phase3f-2203.json` に置いた。`compare.py` は 2 枚とも `identical: start and 25 months`（exit 0）。数値同値。

## 13. Phase 3 の 7 束目の確認（2026-12-02）

ギルドの金庫（`postGuildCash` / `setGuildCash`）と人物の現金口座（`postPersonalCash` / `setPersonalCash`、役職の溜めは `postPersonalPoolCash`）の書き込みを移したコードを、同じ地図・設定・25 か月で走らせ、`phase3g-2201.json`・`phase3g-2203.json` に置いた。`compare.py` は 2 枚とも `identical: start and 25 months`（exit 0）。数値同値。

## 14. Phase 3 の 8 束目の確認（2026-12-02）

経済の中の人物のお金（`character.wealth`）の書き込みを `postCharacterCash` / `setCharacterCash` に移したコードを、同じ地図・設定・25 か月で走らせ、`phase3h-2201.json`・`phase3h-2203.json` に置いた。`compare.py` は 2 枚とも `identical: start and 25 months`（exit 0）。数値同値。

## 15. Phase 3 の 9 束目の確認（2026-12-02）

町と農村の家計（`householdWealth`・`ruralHouseholdWealth`）の書き込みを `post/setUrbanHouseholdCash`・`post/setRuralHouseholdCash` に移したコードを、同じ地図・設定・25 か月で走らせ、`phase3i-2201.json`・`phase3i-2203.json` に置いた。`compare.py` は 2 枚とも `identical: start and 25 months`（exit 0）。数値同値。同じ束で移した開始時の倍率合わせ（`startMoney`、新しい地図を作る時だけ回る）は、保存した地図を読む計測の経路を通らない。`x *= s` を `x * s` を書く形にしただけなので、値は同じ。

## 16. Phase 3 の 10 束目の確認（2026-12-02）

君主の家政の財布・部局の財布・商家の運転資金と預かり金の書き込みを accounts.ts に移したコードを、同じ地図・設定・25 か月で走らせ、`phase3j-2201.json`・`phase3j-2203.json` に置いた。`compare.py` は 2 枚とも `identical: start and 25 months`（exit 0）。数値同値。

## 17. Phase 3 の保存則の検査（2026-12-02）

領主・州・教区の財布の書き込みを `postLordPurseCash` / `setLordPurseCash` に移したコードを、同じ地図・設定・25 か月で走らせ、`phase3k-2201.json`・`phase3k-2203.json` に置いた。`compare.py` は 2 枚とも `identical: start and 25 months`（exit 0）。数値同値。

`readMoneyBalances` で `tests/fixtures/sim-golden.fmg` を 3 か月、1 か月ごとに口座種別の残高の変化と台帳の合計を比べると、12 種別すべてで差は 0.0001 未満だった（vitest の `moneyAccounts.node.test.ts` は同じ比較を 2 か月で行う）。§2 では国の信用プール（`creditPoolBalance`）を持ち主に数えたが、これは貸出枠で、硬貨は首都の市場の金庫に入っている（貸し借りのたびに両方を同じ額だけ書く）。§2 の段ごとの「生まれた・消えた」のうち信用プールの分は、硬貨の二重計上だった。

## 18. Phase 3 の債権台帳の手順 1 の確認（2026-12-02）

市場の債権の読み書きを payables.ts に移し、弁済の順番と按分を `settlePayables(market, phase)` に集めたコードを、同じ地図・設定・25 か月で走らせ、`phase3l-2201.json`・`phase3l-2203.json` に置いた。`compare.py` は 2 枚とも `identical: start and 25 months`（exit 0）。数値同値（保存の形は変えていないので、ハッシュ込みで一致）。

## 19. Phase 3 の債権台帳の手順 2 の確認（2026-12-02）

市場の債権を `MarketTreasury.claims` の 1 つの記録にまとめ、読み込み時に旧い欄を移すコードを、同じ地図・設定・25 か月で走らせ、`phase3m-2201.json`・`phase3m-2203.json` に置いた。保存の形が変わるので、probe はハッシュを取る直前だけ債権を旧い形（`ruralGrainPayable` は常にあり、無ければ 0。他の欄は記録にある時だけ）に並べ直し、取った後で金庫をキーの順番ごと元に戻す。ハッシュはキーを並べ替えて作るので、並べ直した世界が基準値と同じなら、ダイジェストも同じになる。`compare.py` は 2 枚とも `identical: start and 25 months`（exit 0）。数値同値。読み込んだ地図は旧い形で保存されているので、開始時点の一致は読み込み時の修復が債権を漏れなく移したことも示す（移し損ねた債権は 0 と読まれ、最初の月から数値がずれる）。

## 20. Phase 4 の 1 束目の確認（2026-12-02）

市場の在庫の書き込みを stockMoves.ts の `postStock` / `setStock` に移したコード（13 ファイル・28 行）を、同じ地図・設定・25 か月で走らせ、`phase4a-2201.json`・`phase4a-2203.json` に置いた。`compare.py` は 2 枚とも `identical: start and 25 months`（exit 0）。数値同値。

同じコードで 2201 を 2 か月回した段ごとの記録漏れは `docs/analytics/raw/goods-gap-20261202/gap-2201-m2-4a.json`。在庫の台帳で説明できない変化（`unposted`）は、移した段（食料の生産と消費の主食の写し、塩の発送・到着・販売）から消えた。残るのは 25 段で、大きいのは農村の家畜（`production:rural` の羊 +191 万頭など）と屠畜（同じだけの −）、町の生産・需要、帳簿の同期（`production:syncLedgers`）。どれも `recordGoodFlow` では記録されている箇所で、移すと消える。

## 21. Phase 4 の 2 束目の確認（2026-12-02）

markets-generator・production-generator・foodProcessingLedger・byproductExport・slaughter の在庫の書き込み（32 行）を移したコードで、`phase4b-2201.json`・`phase4b-2203.json` は 2 枚とも `identical: start and 25 months`（exit 0）。そのあと、行末で `=` が終わる複数行の書き込み（markets-generator の農村の産物の受け入れ）を見つけて移し、検査の正規表現を直したコードで `phase4c-2201.json`・`phase4c-2203.json` を取り直した。これも 2 枚とも `identical: start and 25 months`（exit 0）。数値同値。経済と人物のテストの失敗一覧は 1 束目と全く同じ。

2201 の 2 か月の記録漏れは `docs/analytics/raw/goods-gap-20261202/gap-2201-m2-4b.json`（phase4c と同じコード）。在庫の台帳を通らない変化（`unposted`）は 25 段・607 万単位から 19 段・42 万単位になった。農村の家畜（`production:rural`）、屠畜、帳簿の同期の家禽とビールは消えた。残る大きなものは次のとおり。

| 段 | 2 か月の絶対値 | 主な品目 |
|---|---:|---|
| `production:burgLoop` | 193,558 | 革 −159,655、樽 −21,916、獣脂 −4,657 |
| `production:fillDemand` | 81,969 | 長靴 −42,882、革製品 −34,476 |
| `production:householdHeating` | 49,522 | 薪 −46,419、泥炭 −1,759 |
| `economy:caravanMovement` | 41,700 | 穀物 +27,297、鶏 +9,885 |
| `production:globalTrade` | 38,352 | 穀物 −24,649、鶏 −7,326 |

どれも、まだ移していないファイル（市場在庫の消費、暖房、隊商、輸出の準備、織物など）の書き込み。

## 22. Phase 4 の 3 束目の確認（2026-12-02）

残りの品物の在庫の書き込み（22 ファイル・35 行と、行ごと置き換える 5 か所）を移したコードで、`phase4d-2201.json`・`phase4d-2203.json` は 2 枚とも `identical: start and 25 months`（exit 0）。数値同値。経済と人物のテストの失敗一覧は 2 束目と同じで、結果が揺れる `guildSuccession` の 1 件がこの回は通った分だけ短い。

2201 の 2 か月の記録漏れは `docs/analytics/raw/goods-gap-20261202/gap-2201-m2-4d.json`。在庫の台帳を通らない変化（`unposted`）は全段で 0。`recordGoodFlow` で説明できない変化（`rows`）は 21 段・86 万単位で、中身は次のとおり。

| 段 | 2 か月の絶対値 | 中身 |
|---|---:|---|
| `food:consumption` | 477,289 | 主食の写し（小麦 +333,438、穀物 +55,692） |
| `food:production` | 298,068 | 主食の写し（穀物 −149,073、小麦 −148,995） |
| `production:burgLoop` | 41,668 | 主食の写し（穀物 −41,499） |
| `production:saltLogistics` | 27,563 | 輸送中の塩 |
| `production:spawnCaravans`・`economy:caravanMovement`・`food:grainArbitrage` | 14,955 | 穀物の相乗りと裁定の主食 |
| ほか 14 段 | 5 | 丸めのくず（段あたり 2.4 単位以下） |

在庫の台帳はこれらをチャネルごとに全部説明している（主食の写しは `food.granarySync`、塩は `salt.dispatch`・`salt.arrival`）。

## 23. Phase 4 の 4 束目の確認（2026-12-02）

在庫の保存則のテスト、期間の収支の作り替え（主食を穀倉で数え、`accountingGap` を在庫の台帳から取る）、在庫合計の主食を穀倉の在庫にした変更で、`phase4e-2201.json`・`phase4e-2203.json` は 2 枚とも `identical: start and 25 months`（exit 0）。数値同値。どれも測定と表示の変更で、世界に書かない。そのあと、台帳を複数付けたときの配り方を biome の指摘で `forEach` から `for` に書き直した。これも台帳への配り方だけで、世界には書かない。経済と人物のテストの失敗一覧は 3 束目の前と同じで、新しく落ちたものは無い（結果が揺れる `guildSuccession` は今回は落ちた側）。新しい `simulation/stockMoves.node.test.ts` は通る。

probe.mts の品物の期間の収支は、`gap` に今までの意味の値（`unrecordedFlow`）を書き、新しい `accountingGap` を `unposted` として足した。比較は世界のハッシュだけで決まるので、この列の変更は判定に入らない。25 か月のどの月でも、`unposted` が 0 でないのは主食（穀物）と作物（小麦、ライ麦、大麦、燕麦、黍、米、蕎麦、えんどう、そら豆）だけだった。25 か月目の 2201 の例は次のとおり。

| 品目 | 期首 | 期末 | `unposted` |
|---|---:|---:|---:|
| 小麦 | 147,861 | 122,210 | 22,967 |
| 大麦 | 129,931 | 103,022 | 26,843 |
| 燕麦 | 38,199 | 21,969 | 16,232 |
| ライ麦 | 47,764 | 40,789 | 6,973 |
| えんどう | 27,231 | 24,621 | 2,610 |
| そら豆 | 26,667 | 24,040 | 2,627 |

これは穀倉への書き込み（食べる量、腐敗、収穫など）をまだ在庫の台帳に通していないためで、次の束で埋める。穀物は作物ロットを持つ市場では在庫を作物に付けるので期首・期末とも 0 で、出ているのは、写しの書き換え（`food.granarySync`）以外のチャネルで穀物の行に出た量。どのチャネルかは次の束で穀倉と合わせて調べる。

## 24. Phase 4 の 5 束目の確認と、写しの行を動かす交易（2026-12-02）

穀倉に書く関数を `trackGranary` で包み、台帳に市場の行と穀倉の区別を足したコードで、`phase4f-2201.json`・`phase4f-2203.json` は 2 枚とも `identical: start and 25 months`（exit 0）。数値同値。経済と人物のテストの失敗一覧は 4 束目と全く同じ（352 行）。`simulation/stockMoves.node.test.ts`（市場の行と穀倉の両方の保存則、主食を含む全品目の `accountingGap` = 0）は通る。両方の地図の 25 か月で、probe.mts の品物の `unposted`（期間の収支の `accountingGap`）は全品目・全月で 0（小数 3 桁）。

### 24.1 穀物の写しの行を一般の交易が動かしている

4 束目で、穀物の行（主食の要約の品目。作物ロットを持つ市場では穀倉の売ってよい分の写し）が写しの書き換え以外のチャネルで動いていた。どのチャネルかを [staplerows.mts](goods-gap-20261202/staplerows.mts) で測った（2201 の 2 か月、`docs/analytics/raw/goods-gap-20261202/staplerows-2201-m2.json`）。

| 段 | チャネル | 品目 | 2 か月の量 |
|---|---|---|---:|
| `economy:caravanMovement` | `caravan.arrival`（隊商の到着で到着地の行へ） | 穀物 | +27,297 |
| `production:globalTrade` | `export.staging`（出荷の準備で出発地の行から） | 穀物 | −24,649 |
| `production:spawnCaravans` | `food.coLoadDeparture` | 小麦 | −8,642 |
| `economy:caravanMovement` | `food.coLoadArrival` | 小麦 | +4,925 |
| ほか 3 つ | | | 約 210 |

相乗り（小麦）は穀倉からも引き、穀倉にも入れているので問題ない（行の動きは写しの同期の一部）。問題は穀物の一般の交易。一般の交易の品目（markets-generator.ts の `buildGlobalTradeContext`）は作物（`stapleCrop`）を外していて、注記に「作物の行は穀倉のロットの写しで、一般の取引は穀物を伴わずに写しだけを動かす」とある。ところが主食の要約の穀物（`stapleFood`）は外していない。出荷の準備（`bookFromRetail`）は穀物の行から引くだけで穀倉を減らさず、隊商の到着は到着地の穀物の行に足すだけで穀倉に入れない。どちらも次の写しの書き換え（`syncStapleFoodMarketStock`）で消える。

したがって、一般の交易で運ばれる穀物は、出発地の穀倉からは減らず、到着地の穀倉にも届かない。動くのは商人の代金と利益、税、運び賃、輸送の枠だけ。2201 の 2 か月で約 2.5 万単位で、穀倉どうしの本当の運び（`food:grainArbitrage`、同じ期間に約 1.3 千）の約 20 倍。数値を変える直しなので、この束では直していない。

## 25. 穀物を一般の交易から外した後の基準値（2026-12-03）

§24.1 の穀物の一般の交易を、ユーザーの決定で外した（2026-12-02、[grain-phantom-trade-20261202](grain-phantom-trade-20261202.md)、[settled-questions](../plan/settled-questions.md)）。数値が変わる直しなので、ここから先の「数値同値」の作り直しは新しい基準値 `baseline2-2201.json`・`baseline2-2203.json` と比べる（同じ地図・設定・25 か月、probe.mts は同じ）。

- 元の基準値（`baseline-$N.json`）との比較: `compare.py` は 2 枚とも 1 か月目から違う（exit 1）。違いは町の金庫（2201 −862、2203 −666）や人物のお金などで、どれも穀物の取引の分。
- 25 か月のどの月でも、主食を含む全品目で期間の収支の `accountingGap`（probe.mts の `unposted`）が 0。
- 経済と人物のテストの失敗一覧は 5 束目と同じ。結果が揺れる `guildSuccession` の 1 件は今回は通った側。

比べ方:

```
python3 docs/analytics/settlement-baseline-20261202/compare.py docs/analytics/raw/settlement-baseline-20261202/baseline2-$N.json <候補>.json
```

## 26. Phase 5 の確認（2026-12-03）

決済報告（`MonthlySettlementReport`、[settlementReport.ts](../../src/extensions/economy/generators/settlementReport.ts)）のコードで、probe.mts に `FMG_SETTLEMENT_REPORTS` を付けて報告を一緒に記録し、同じ地図・設定・25 か月を `phase5-2201.json`・`phase5-2203.json` に置いた（報告は `phase5-reports-$N.ndjson`）。`compare.py` は `baseline2-$N.json` と比べて 2 枚とも `identical: start and 25 months`（exit 0）。数値同値で、報告を記録しても世界は変わらない。

- 報告は 2 枚とも 25 本（全部 `calendarMonth`）。期間は 1300-1-1 から 1302-2-1 まで切れ目なくつながる。
- 1 回目の実行では、年明けの期間（12 本目と 24 本目）にだけギルドの金庫の残差が出た（2201 −332.22・−190.15、2203 −310.79・−350.47）。年次のギルドの更新が、技術が衰えた会館を金庫の残高ごと一覧から外していた。数値は変えず、消えた額を `reportGuildCashGone`（チャネル `guild.hallDecayed`）で台帳に出すようにした。
- 直した後の 2 回目の実行（上の json と ndjson はこちら）で、`guild.hallDecayed` は上と同じ額、残差の最大は お金 1.6e-9、品物 7.2e-10（どちらも浮動小数点のくず）。

## 27. 衰えた会館の金庫を移した後の基準値（2026-12-03）

§26 で見つけた、衰えて一覧から外れるギルドの会館の金庫を、ユーザーの決定で移すようにした（同じ町で技術の値が一番大きいギルドに合流、無ければ町の領主に戻す。[advance-time-economy-pipeline](../plan/economy/advance-time-economy-pipeline.md) §8 の 5、[settled-questions](../plan/settled-questions.md)）。数値が変わる直しなので、ここから先の「数値同値」は新しい基準値 `guildhall-2201.json`・`guildhall-2203.json` と比べる（同じ地図・設定・25 か月、probe.mts は同じ。報告は `guildhall-reports-$N.ndjson`）。

- `baseline2-$N.json` との比較: 2 枚とも 11 か月目までは一致し、12 か月目（1301-1-1、最初の年次の更新）から違う（exit 1）。12 か月目の通貨の総額の差は 2201 +332.21、2203 +306.16 で、§26 で消えていた額（332.22、310.79）とほぼ同じ。
- 行き先（報告のチャネル）: 2201 は 12 か月目に町の領主へ 2.33（領主の財布 1.19、町 1.14）、24 か月目に 4.91（領主の財布 3.62、町 1.29）、残りは合流。2203 は町へ 1.36・2.68、残りは合流。2203 では領主の口座が無く消える分（`guild.hallDecayed`）が 4.61・3.86 残った（町の領主の口座が見つからない町の会館）。
- 25 か月目の通貨の総額の差は 2201 +467.57、2203 +4,177.47。2203 で残した額（約 660）より大きいのは、その後の動きが分かれたため。報告のチャネルごとの 25 か月の合計を §26 の実行（`baseline2` とビット一致）と比べると、通貨を新しく作る造幣（`minting.coin`）が +3,446.6 多い。他の大きな差（町の買い付け、商家の資本など）は口座の間の移しで、通貨の総額は変えない。
- 報告の残差の最大は 2 枚とも お金 2.4e-9 以下、品物 5.7e-10 以下。

## 28. Phase 6 の計測（2026-12-03）

食料暦を月次決済に入れたコードの 25 か月を `phase6-2201.json`・`phase6-2203.json` に置いた。数値が変わる段階で、`guildhall-$N.json` とは 1 か月目から違う（0.05 コイン以下）。差の出どころと、変更前のコードに小さな差を付けた対照との比較は [settlement-phase6-20261203](settlement-phase6-20261203.md)。2026-12-03 にユーザーが受け入れた。ここから先の「数値同値」はこれと比べる。

## 29. 海軍の賃金を直した後の基準値（2026-12-03）

海軍の賃金の丸めを直し、払えない分を未払いとして残すコードの 25 か月を `navywage-2201.json`・`navywage-2203.json`（報告は `navywage-reports-$N.ndjson`）に置いた。ここから先の「数値同値」はこれと比べる。計測は [navy-wage-rounding](../plan/economy/navy-wage-rounding.md) §6。
