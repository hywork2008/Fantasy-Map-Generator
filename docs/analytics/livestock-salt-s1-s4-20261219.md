# 家畜の塩の不足の効き目（S1〜S4、2026-12-19）

[livestock-salt-shortage.md](../plan/livestock-salt-shortage.md) §6 の S1〜S4 を入れ、効き目を量った。前は S0（[livestock-salt-s0-20261219.md](livestock-salt-s0-20261219.md)、効き目の無いコード）。

## 1. 入れたこと

- S1 体が要る量と自然の塩（livestockSodium.ts）: 種類ごと・乳を出す月の体が要る Na、海までの距離から出す草の Na、乾いた土地、塩舐め場（塩湖の岸・蒸発岩とその隣）。塩の帳簿に `monthlyLivestockBodyNeedBags` と、草と塩舐め場の塩（`monthlyLivestockNaturalBags`）を出す。設定 `inlandHerbageSodium` 0.07・`coastalHerbageSodium` 0.29・`seaSprayDecayKm` 10・`aridHerbageSodium` 0.2・`saltLickShare` 0.5。
- S2 借り・乳・肉: 餌の帳簿（`LivestockFeedLedger`）に、種類ごとの塩の借り（`saltDeficitKg`）と要る量を持つ。乳（`getSaltMilkFactor`、dairy.ts）と締めた家畜の肉・獣脂（`getMarketSaltCarcassFactors`、slaughter.ts）を減らす。設定 `livestockSaltReserveMonths` 0.5・`saltMilkLoss` 0.3・`saltMaxCarcassLoss` 0.1。
  - 設計からの変更1: 借りはセルでなく種類ごとに持つ。セルでまとめると、馬の不足が同じセルの牛の乳と肉を減らし、S3 で馬の不足のために牛を売ることになる。
  - 設計からの変更2: セルで買えた塩は、まず草と塩舐め場で足りない分に、足りない量に比例して回し、余りを足し塩の重みで分ける（saltLogistics.ts `settleHerdSaltBalance`）。足し塩の重みだけで分けると、牛が体の要る量の約2倍を受け取り、馬が足りないままだった。飼い主は足りない家畜に塩を回すとみる。
- S3 売る・締める・産まれる数: 借りが蓄えの `saltCullThreshold`（0.5）を超えたら、その月に塩の届かなかった割合の頭数を次の月に売る（`getGrazedMonthlyOfftakeHeads`、faunaPopulation.ts）。年の付け直しの産まれる数を、その年の蓄えを使った割合の平均 × `saltBirthLoss`（0.3）だけ減らす。
- S4 死ぬ: 借りが蓄えの `saltDeathMonths`（6）倍を超えたら、超えた分（その倍に対する割合）だけ種類の頭数が死ぬ。
- 騎兵の組み直し: 馬の数が変わると、時間を進めた後の騎兵の組み直し（`refreshMountedCapacity`）が部隊の注記を作り直し、`Math.random` を使っていた。シミュレーションの乱数（`runWithSimulationRandom`）の中で動かすようにした（military-generator.ts）。前から golden の地図で通らなかっただけの問題である。
- 効き目なしの前の決まりは残さない。テストを足し、golden（browser・node）を更新した。

## 2. 走らせ方

- 観測は [s2Probe.mts](livestock-salt-s0-20261219/s2Probe.mts)（毎月、市場と種類ごとの塩の要る量・借り・蓄えを使った割合、乳の減り、肉の割合、頭数、塩のために売った頭数）。頭数の比べは [herdCompare.mjs](livestock-salt-s0-20261219/herdCompare.mjs)。
- 地図は `measurement-maps-20261219b` の4枚。S2 は S2 までのコードで36か月、S3 は S3 までで36か月、S4 は S4 までで60か月。平和、隊商の襲撃なし、平年の天気、設定 `{}`。

## 3. 結果

### 3.1 S2（乳と肉、3年目）

- 蓄えを使った割合（要る量で重み付け）は、牛0.3〜6.8%、羊0.2〜5.2%、馬4.1〜18.3%。
- 効き目は、塩のほとんど届かない市場に集まった。蓄えを使った割合の大きい市場（2103 の市場25・22・20、2104 の市場26、2113 の市場13 など、52〜85%）で、乳が年平均15〜23%減り、締めた家畜の肉は最も減った月に8〜10%減った。

### 3.2 S3・S4（頭数）

36か月目の頭数（S0 → S4）:

| 地図 | 牛 | 羊 | 山羊 | 馬 |
| --- | --- | --- | --- | --- |
| 2101 | −0.0% | −0.1% | −0.0% | −15.1% |
| 2103 | −4.1% | −1.5% | −1.5% | −39.9% |
| 2104 | −6.0% | −2.1% | −5.7% | −38.5% |
| 2113 | −5.1% | −2.2% | −2.6% | −22.3% |

- 塩のほとんど届かない市場では、家畜全体が30〜52%減った（2103 の市場22 −42%、2104 の市場23 −42%、2113 の市場13 −52%）。
- 塩のために売った頭数（3年目）は、牛0.1万〜20.5万、羊0.2万〜55万、馬0.6万〜7.6万。
- S3（死なない）と S4（死ぬ）の差は36か月目で小さい（2103 の馬で −37.4% → −39.9%）。売りで群れが先に減るので、死ぬ所まで借りが溜まる土地は少ない。
- 60か月: 売りと死で群れが塩で養える頭数まで減ると、蓄えを使った割合はほぼ0に戻り（36か月目以降、牛・馬で0〜1%）、頭数は横ばいになった。馬は36か月目から60か月目まで ±3% 以内。羊は 2101 で 19.2百万 → 17.9百万と減り続けたが、2101 では塩の蓄えを使っていない（0%）ので、塩の効き目ではない。S0 の観測は36か月までなので、60か月の比べは無い。

## 4. 考え

- 設計の完了の条件（効き目が塩の足りない所に集まる、群れが塩で養える頭数へ近づく）は満たした。
- 馬が15〜40%減った。馬は草で体が要る量の約3分の1しか取れず、塩の届く量が足りない月には足りなくなる。馬の数が減ったので、騎兵の数の上限と運びの力が減る。馬の汗の量（中くらいの仕事、体重の0.5%/日）を全ての馬に当てていることと、燕麦の Na を数えていないことは、馬の要る量を多く見ている恐れがある。
- 塩のほとんど届かない市場（各地図に3〜4つ）では、家畜が3〜5割減った。そこへ塩が届かない理由（製塩所が無い・運べない・買えない）は調べていない。

## 5. 全量の出力

合わせて2.4 MB。Git 管理外の `docs/analytics/raw/livestock-salt-s2-20261219/`・`livestock-salt-s3-20261219/`・`livestock-salt-s4-20261219/` に置いた。

| ファイル | SHA-256 |
| --- | --- |
| livestock-salt-s2-20261219/s2-2101.jsonl | 56017577f3e68dacb96a6f8cf838486ebfffa46a1338436b173cb55de7e4b04f |
| livestock-salt-s2-20261219/s2-2103.jsonl | e19fd8faabb46eaa030433e9ea503b9a3e45229b0c04042c6cb7c0bc7a0a26f3 |
| livestock-salt-s2-20261219/s2-2104.jsonl | 7162b53d543b16df8edb7ab901784a9811d692ec02f8b76f24074c2c8be05698 |
| livestock-salt-s2-20261219/s2-2113.jsonl | b910710c64ca9e7b8cff9577e134646a5edd21d3a18dc1ced8c07e91f8fffac9 |
| livestock-salt-s3-20261219/s3-2101.jsonl | 1553fd171f4a47e72d8df677b15a7fd7eda9f0235438071195d0479469f88741 |
| livestock-salt-s3-20261219/s3-2103.jsonl | 3aa3667101e73a343a1c04ffbbbf66d077d86b550878739bb660dca8bb49000e |
| livestock-salt-s3-20261219/s3-2104.jsonl | 579d91189c17827fce44aca44e282844ec34d408e4e2285218bb7f722970cb0c |
| livestock-salt-s3-20261219/s3-2113.jsonl | b86dbdc70280ffeb8081d5088f5b3bde6224bee5e587c355e744b8987e7baa3d |
| livestock-salt-s4-20261219/s4-2101.jsonl | 08f7d77ed660247271e8974828c677024a46878d9c91041f5567e0aaa76de9ac |
| livestock-salt-s4-20261219/s4-2103.jsonl | 5b0ca0ab5ea443c2a9f2b077afb1ca710fdcf9aadbc95b7b290ee6e36e1c50ff |
| livestock-salt-s4-20261219/s4-2104.jsonl | b204a8e54c9665bfc2672176f80daf3b3eeac6a91ed75074fe3e10a8c3c7290a |
| livestock-salt-s4-20261219/s4-2113.jsonl | eb7201bcdcfec1fe9406e08ea96f12dafe590d06c251e41ff5ad556b5ebf4850 |
