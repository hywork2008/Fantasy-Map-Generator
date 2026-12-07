# マスターの開始時の人物を作った時の経済の違い（2026-12-08）

手順: [run.sh](master-characters-economy-20261208/run.sh)。比較の全表: [compare.md](master-characters-economy-20261208/compare.md)（[compare.mts](master-characters-economy-20261208/compare.mts) の出力）。

- コミット: cad48da94 に、名簿の命令の `presetRun`（下記）を足したもの

## 1. 条件

- 地図: `npm run sim -- --generate --seed 4242`、設定は [settings.json](master-characters-economy-20261208/settings.json)（`culturesSet` european）。lowIsland、1920x1080、町119、市場24、国24。開始は1269年1月1日
- 拡張: economy・characters・nobility・shipbuilding
- 期間: 36か月。1か月ごとに標本・お金の流れ・決済の報告を取った
- 2つの実行
  - **none**: 人物を作らずに時間を進める
  - **master**: 時間を進める前に、プリセットの「All master opening characters」（`master-all`、名簿の型 `master-20261022-v1`、生成の方式は `simulation`）で人物を作る。命令は [master-all.json](master-characters-economy-20261208/master-all.json)。作った人物は548人

### 計測のために足した命令

Characters Overview のプリセットは、名簿の命令（`characters` の `roster`）の `presetPlan` と `presetBatch` で動く。`presetPlan` は画面の下見の JSON 全文（`expected`）を求め、`presetBatch` は1回で25人までしか作らない。このためシナリオのファイル（`npm run sim --commands`）からは使えなかった。

`src/extensions/characters/roster/commands.ts` に `presetRun` を足した。条件（`query`）を受け取ると、その時の下見で計画を作り、全ての回を続けて実行する。返す値は `{ id, generated, mode }` である。

## 2. 結果

### 2.1 開始時のお金は同じ

1か月目の決済の報告の開始の残高（`opening`）は、全ての区分で none と master が同じだった（計235,032）。人物の口座（`character`）も、どちらも23,222である。

名簿の型 `master-20261022-v1` では、開始時の顔ぶれの分のお金は、地図を作る時に既に一人一人の口座（`PersonalCashAccount`）に入っている。役職の共同の財布（`abstract`）は、none でも0である。プリセットで人物を作っても、その口座に人物をつなぐだけで、お金は動かない。画面の説明（`masterProfileHelp`）にある "selection does not redistribute cash" の通りである。

### 2.2 36か月の差は1%前後

| 項目 | 12か月 none → master | 36か月 none → master |
| --- | --- | --- |
| お金の総量 | 223,354 → 223,332 | 234,223 → 234,357（+0.1%） |
| 町の世帯 | 85,696 → 85,411 | 72,725 → 73,299（+0.8%） |
| 町の財布 | 33,083 → 33,347 | 37,159 → 37,329（+0.5%） |
| 市場の財布 | 2,568 → 2,601 | 35,729 → 35,810（+0.2%） |
| 交易の資本 | 8,853 → 8,853 | 651 → 639 |
| 個人の口座の計 | 9,463 → 9,402 | 7,340 → 6,916（−5.8%） |
| 累計の造幣 | 5,571 → 5,571 | 21,326 → 21,326 |
| 主食の値段（市場の平均） | 1.133 → 1.133 | 1.139 → 1.136 |

物流を36か月で合計した値は次の通りである。

| 項目 | none | master | 差 | 月ごとの最大の差 |
| --- | ---: | ---: | ---: | ---: |
| 交易路の荷（`slots`） | 12,285,272 | 12,275,588 | −0.08% | 0.8% |
| 隊商（`caravansActive`） | 8,848 | 8,821 | −0.31% | 13.1% |
| 運送中の荷（`shipmentsInFlight`） | 7,462 | 7,360 | −1.37% | 23.2% |

- 市場の財布が10未満の市場の数（36か月で2）と、町の財布が10未満の町の数（9〜11）は、どの月も同程度だった。master で市場の物流が止まる所が増える、ということは無かった。
- 隊商と運送中の荷は、月ごとの差が大きい（最大13%・23%）。合計ではほぼ同じなので、出発の時期がずれた結果と見られる。
- 2つの実行の差は1か月目から出る（町の世帯が10違う）。人物を作る処理で乱数の進み方が変わり、その後の出来事がずれるためと考えられる。この計測だけでは、人物を作ったことによる違いと、乱数がずれたことによる違いを分けられない。

### 2.3 人物の所持金

- 36か月で、人物のお金の流れの差は数百〜1,700ほどだった（全量は compare.md の「36か月の累計の流れ」）。どれも町の世帯・町の財布・市場の財布との間の移動である。生活費（`taxes:characterLivingCosts`）は none 82,775、master 81,148 で、人物が受け取る給料（`taxes:marketStipends`、`taxes:provinceLordStipends`）も同程度だった。
- 個人の口座の計は36か月で master が424少ない（−5.8%）。master では遺産（`estates`）が348あり、none の153より多い。
- 決済の報告の残差は、どちらも1e-10程度だった。保存則は破れていない。

### 2.4 両方に共通すること（比較とは別）

- 個人の口座の計は、19,770（1か月目）から7,000前後（36か月目）へ、どちらの実行でも約2/3減った。生活費として町の世帯へ流れている。
- master では、36か月目の為政者（`ruler`、20人）・中央の役人（`central_officer`、65人）・聖職者（`religious`、23人）の所持金がいずれも0だった。1か月目の為政者の計は2,760あった。国の家政費（`state.householdPurse`、全ての国の計13）が少なく、給料が生活費に届いていないと考えられる。

## 3. まとめ

- 人物を作ったかどうかで、お金の総量・在り処・値段・物流の量は、ほぼ変わらなかった（差は1%前後。乱数のずれと区別できない程度）。
- 理由は、マスターの開始時の顔ぶれのお金が、人物を作る前から口座に入っていて、口座から出ていく生活費と、口座に入る給料も同じように動いているためである。
- 時間を進める前に人物をまとめて作っても、町のお金が尽きて市場の物流が止まることは、この地図では起きなかった。

## 4. 全量の出力

`docs/analytics/raw/master-characters-economy-20261208/`（Git の管理外）に置いた。

| ファイル | バイト | SHA-256 |
| --- | ---: | --- |
| base.fmg | 5896483 | 37ce2a317bb7bcf2738e13a0962c5700ea9f9a9a041d200465b3a86f1213580c |
| master0.fmg | 5986768 | 8a1fc7d675a37129d43e3c9b3ae28183ff8e7eeffdf12d13e9b924823d43acb6 |
| none-36.fmg | 7823858 | 3a7ffbd1268ccd13d990412dffc121789ea6694fa65c4dd9eef34b535441eb3e |
| master-36.fmg | 7969541 | cf1c42ea87e361ab979476b56ed34650dfd9007d0322bf12dc994d9c6bb3eedd |
| master-all-results.ndjson | 120 | 1d3dbaea2d49266d7ea094aeb699a37ae752f43b1f24466b133b0104a1de5d78 |
| none-samples.ndjson | 22614047 | 9d93f89719b832caf7db5496ef37cc72a9366784de53c105e323932ca58df937 |
| master-samples.ndjson | 22613444 | 7f478fa4c9b774b8a2960e3e60f70e8273542dae4186b35436e2a43efa5ab2ad |
| none-flows.ndjson | 181244 | 4127786cb704f3c763a6c2d26179eb870596a4a8183f0a184a92cdb6101f08bc |
| master-flows.ndjson | 180779 | 7258b923450c8f29e4735c5fa1491aacd527004057448e2c9fc0771f8ee61bfe |
| none-settle.ndjson | 2750539 | dba56fe2db3650a1b0156295b2785f7d5ee7fd11f76d0865c6a35bd9d17e1a2d |
| master-settle.ndjson | 2752215 | d707bea0e744483465067b3298fecabd1557349bb9e049fd0cf58e4be98a6073 |

`master0.fmg` は、人物を作った直後（時間を進める前）の地図である。
