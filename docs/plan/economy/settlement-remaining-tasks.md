# 決済パイプラインのブランチ: 残る課題のタスクリスト

- 作成日: 2026-12-03
- 対象: ブランチ `feature/economy-settlement-2`、`90d20de43` の時点
- 元の計画: [advance-time-economy-pipeline.md](advance-time-economy-pipeline.md)（以下「計画書」）。Phase 0〜6 と §9 の月合わせは完了している。
- この文書は、別のセッションが前の会話を読まずに続けられるように書いた。「分かっていること」は測った値かコードで確かめた事実、「見込み」は確かめていない推測。

## 0. 進め方

- 1 項目ずつ直して止まる。**コミットはユーザーが行う**。報告の終わりに、コミット文の案、対象のファイル、確かめていないこと、次の作業を書く。ユーザーが「次へ」と言ったら次へ進む。
- 会話と設計書は日本語、ソースコードの中は英語（`src/i18n` を除く）。
- 提案の前に [settled-questions.md](../settled-questions.md) と過去の計測を探す。
- 数値が変わる直しは、直す前にユーザーへ知らせ、前後と対照（`FMG_NUDGE=±30`）を比べる。
- 計測の間は `src` を編集しない。一時のテストやスクリプトは終わったら消す。

**検査**

```sh
NODE_OPTIONS=--max-old-space-size=1536 npx vitest run src/extensions/economy   # 2,799 件通過、1 件スキップ（90d20de43 と同じコード）
NODE_OPTIONS=--max-old-space-size=1536 npx vitest run src/simulation/settlementReport.node.test.ts
npx tsc --noEmit            # メモリの上限を付けない（1536 では落ちる）
npx biome check --write <files>
npm run -s lint:money-writes && npm run -s lint:architecture && npm run -s lint:sim-boundary
```

**ブラウザでの確認**: [check.mts](../../analytics/settlement-browser-check-20261203/check.mts)（約 1 分、リポジトリの根で動かす）。地図の準備、再生成、履歴の消去、保存と読み込みの後の決済報告を出す。`90d20de43` では、報告のお金の残差はすべてほぼ 0、宣言外の動きは 0 件。

```sh
npx tsx docs/analytics/settlement-browser-check-20261203/check.mts <出力先のフォルダ>
```

**進める順（おすすめ）**: T1 → T2 → T3 → T5 → T6。T1・T2 は市場の再生成の仕上げ、T3 は普段の地図にも関わりうる。T5・T6 は、ブランチの数値の変化のうち原因の分からないもの。

マージの前にどこまで済ませるかは、ユーザーの判断。T1・T2・T4 は「市場を再生成」を使った時だけ、T7・T8 は次の校正フェーズ、T10 は別の作業にできる。

## 1. 市場の再生成

`regenerate` の `markets` と、市場一覧ダイアログの「市場を再生成」は、[marketRegeneration.ts](../../../src/extensions/economy/generators/marketRegeneration.ts) の `regenerateMarketNetwork()` を通る。`economy` は `replaceMarkets()` だけを使う。市場の番号は再生成のたびに振り直され、同じ番号が別の町を指す。隊商、輸出倉庫の荷、輸送の予約、海外遠征は `readdressTrade`（[marketDissolution.ts](../../../src/extensions/economy/generators/marketDissolution.ts)）で付け替える。

- [ ] **T1 採石場・建設の市場番号が古いまま残る**
    - 分かっていること: `sim-golden` を 3 か月進めて `markets` を再生成すると、採石場 50 のうち 20、建設 91 のうち 45 の `marketId` が、自分の町の市場と違った。3 か月後も同じ数のまま（再生成は乱数を使うので、数は回ごとに変わる。別の回では採石場 34）。鉱山と製錬は 4 件ずつずれ、翌月に `MineOperations.reanchorOperations` で直った。採石場の石は `operation.marketId` の市場へ納められる。
    - 理由: `QuarryOperations`・`VolcanicOperations`・`ConstructionOperations` の `generate()` は、再生成では `economy` と `minerals` の時だけ呼ばれる。
    - やること: 3 つの番号を町の今の市場に合わせる。案は、`replaceMarkets()` の後に番号だけを書き直す小さな関数。`generate()` を呼び直す案は、採石場では `annualOutputTons` が空になり、候補も計算し直すので、その影響を先に確かめる。
    - 一緒に確かめる: 普段の遊びで町の市場が変わる時（市場の新設・統合・領域の変更）も、同じずれが残らないか。残るなら、鉱山のように月の初めに合わせる形がよい。その場合は普段の地図の数値も変わりうる。
    - 場所: [quarryOperations.ts](../../../src/extensions/economy/generators/quarryOperations.ts)、[volcanicOperations.ts](../../../src/extensions/economy/generators/volcanicOperations.ts)、[constructionEmployment.ts](../../../src/extensions/economy/generators/constructionEmployment.ts)、`marketRegeneration.ts`

- [ ] **T2 再生成の直後に着いた荷の一部が消える**
    - 分かっていること: 再生成した直後の市場は、商品の行を 1 つしか持たない（前は 215）。隊商の到着処理は、行の無い商品を市場の在庫に足さない。再生成から 40 日で、市場間の荷 13.63 単位のうち 3.22 単位（価値 32.4）が行の無い市場に着いた。再生成しない場合は 0。行は翌月の決済でほぼそろう（208〜212）が、無いままの商品もある（例: 商品 215 は 16 日目にも無かった）。
    - 決済報告の残差には出ない。途中の荷は在庫に数えていないため。
    - やること: 再生成の時に商品の行を作るか、到着の時に行を作って足す。後の案は、新しくできた市場への到着にも効くので、普段の地図の数値が変わりうる。
    - 場所: [caravans.ts](../../../src/extensions/economy/generators/caravans.ts)（`tick` の到着の所、`missingDestinationStock`）、`marketRegeneration.ts`

- [ ] **T4 付け替えていない、市場番号を持つほかの記録**
    - 分かっていること: 商会の本拠（`homeMarketId`）は、5 つのうち 3 つが別の町の市場を指すようになった。影響は調べていない。
    - まだ見ていないもの: 織物の委託、戦略物資の調達の注文、金工の仕事の行き先（`destinationMarketId`）、造幣所の市場（`mintMarketId`）、軍の補給の市場（`supplyMarketId`）、海外の植民地の港（`colonyPortMarketId`）、町の手工業の能力、商人の情報網（`merchantIntelligence.ts`）、商人の持ち分、プレイヤーの商売。
    - やること: 1 つずつ、再生成で作り直されるか、次の月に直るか、ずれたまま残るかを表にする。ずれたまま残るものだけ直す。商会は、付け替えると 2 つの商会が同じ市場を本拠にする場合と、商会の無い市場ができる場合を先に決める。
    - 長距離交易オンの設定も見る。新しい市場は、途中の荷に払い済みの資金（`tradeCapitalLocked`、`tradeCapitalPaid`）と、買い手の預け金（`tradeEscrow`）を引き継がない。
    - 海外遠征の付け替えは、テスト用の地図に遠征が無く、実際には試していない。

- [ ] **T9 再生成を繰り返すと市場の現金が増える（判断が要る）**
    - 分かっていること: ブラウザの地図（seed 424242）で、1 か月ずつ空けて 3 回再生成すると、市場 1 の現金が 24,444 → 38,299 → 68,331 → 108,349 と増えた。古い市場の現金は消え、新しい市場の現金は町の金庫の額に割合をかけて作られる（`seedFoodLedgerBootstrap`）。増えた分の内訳は調べていない。
    - 農村の備蓄も 1 年分に作り直される。
    - 判断: 再生成は世界を作り直す道具なので、今のままでよいか。古い市場の現金を新しい市場へ分ける形にするか。

## 2. 輸出倉庫

- [ ] **T3 輸出倉庫の荷が動かない**
    - 分かっていること: `sim-golden` を 3 か月と 5 日進めた時点の 7 荷（44.53 単位）が、その後の 40 日で 1 つも、1 単位も減らなかった。再生成しなくても同じ。長く待つ荷を取り消す `cancelStaleLots` は、長距離交易の設定がオンの時しか働かない（この計測はオフ）。
    - やること: 先に、なぜ積まれないのかを調べる（道、輸送手段、採算、最小の積み荷、`awaitingTransport` の印）。荷の番号・元・行き先・商品は、その時点で 1→2 が 3 荷、2→5、3→1 が 2 荷、4→5 だった。2201・2203 の地図でも起きるか、長距離交易オンで消えるかを測る。
    - 関連: [port-freight-remaining-tasks.md](../port-freight-remaining-tasks.md)。既に扱った課題と重ならないかを先に確かめる。
    - 場所: [exportStaging.ts](../../../src/extensions/economy/generators/exportStaging.ts)、`caravans.ts`（`retryLotsAwaitingTransport`、`spawnCaravansForBundle`）

## 3. 月を合わせた前後で変わった数値の原因調べ

前後の比較は [settlement-month-summary-20261203.md](../../analytics/settlement-month-summary-20261203.md)、測り方の手本は [settlement-wine-20261203.md](../../analytics/settlement-wine-20261203.md)。[flows.mts](../../analytics/settlement-wine-20261203/flows.mts) と [compare.py](../../analytics/settlement-wine-20261203/compare.py) が使える（`FMG_MARKET_GOODS` で商品を選ぶ。1 組は 4 本並列で約 12 分）。

**注意**: 商品ごとの `sources` の合計は、造った量ではない。市場間の荷の到着（`importArrival`）と、海外からの受け取り（`stapleImport`）を含む。ワインはこれを読み違えて 1 度訂正した。

- [ ] **T5 干し草とチーズの減り**
    - 分かっていること（13〜24 か月目、％）:

    | | 2201 | 対照 | 2203 | 対照 |
    | --- | ---: | ---: | ---: | ---: |
    | 干し草（農村から市場へ） | −3.8 | +1.5 / +0.4 | −5.0 | −2.6 / 0.0 |
    | チーズ（農村から） | −1.8 | −0.1 / −0.1 | −1.6 | 0.0 / −0.2 |

    - やること: 2 枚とも対照の外で減った。月の取り違えが残っているのか、正しい月になった結果なのかを分ける。

- [ ] **T6 ギルドの金庫の増え**
    - 分かっていること: 2201 は +20.9%（対照 +4.5 / +2.8）、2203 は +12.6%（対照 −4.1 / −2.9）。平均で約 2 千・1 千コイン。
    - やること: 決済報告の `guild` の流れを、前後で比べる。

- [ ] **T11 2203 のワインの減りが、偶然か直しの影響か**
    - 分かっていること: 2 年目の農村の造りが 10,122 → 4,329 ロット（−57%、対照 −19% / −26%）。減りの約 6 割は市場 15 の樽切れ。月の取り違えは見つかっていない。
    - やること: 地図か対照を増やさないと決められない。T7・T8 を直した後に測り直す方が安い。

## 4. 次の校正フェーズ

どちらも、月を合わせる直しより前からある。出典は `settlement-wine-20261203.md` §6。先に設計書を書く。

- [ ] **T7 桶屋が収穫に備えて樽を積まない**: 収穫の月の樽が市場ごとに足りず、ぶどうがあってもワインが造れない。ビールが同じ樽を毎月使う。
- [ ] **T8 農家が自分のぶどうを市場の値段で数える**: 品薄で上がった値段を費用に入れ、採算が合わないとして造らない（`hasViableFoodProcessingMargin`）。造らなかったぶどうは、町が食べる分のほかは使われない。
- 造れない分は `stapleImport` が補うので、T7・T8 の影響は家計の飲む量に出にくい。

## 5. テストの失敗と基準

- [ ] **T10 経済の外のテストの失敗（125 件の見込み）**
    - 分かっていること: 最初は 128 件で、ブランチの元・作業の前・後で一覧が同じだった。そのうち `goodsNames` 1 件と `masterReference` 2 件を直した。残りは回し直していない。多くは建物の 3D モデルと都市エディタ、ほかに `lichRealms` 4 件など。
    - このブランチが原因ではないので、別の作業がよい。

- [ ] **T12 `goldenParity` の基準の更新（校正が落ち着いてから）**
    - 対象: [goldenParity.node.test.ts](../../../src/simulation/goldenParity.node.test.ts)、[goldenParity.jsdom.test.ts](../../../src/simulation/goldenParity.jsdom.test.ts) の 2 件が失敗する。
    - 今は更新しないと決めている（[wool-closed-market.md](../wool-closed-market.md) §9.4）。最後に調べた時は、Node と jsdom の結果は 0・30・365 日で完全に一致した。ブランチの元とは 0・30 日が一致し、365 日が違う（月を合わせた変更で想定内）。この後の直しの後には比べ直していない。

## 6. まだ確かめていないこと

必要になった時に確かめる。問題が見つかっているわけではない。

- World 規模の地図での、再生成と決済報告。
- 日本語の画面での「履歴を消去」と、Flow Attribution CSV の中身。
- 再生成の確認ダイアログのボタン（ボタンが呼ぶ処理は確かめた）。
- `moves` を宣言していない段のうち、条件がそろった時だけ動くもの。書き込みの検索はしたが、実測していない。火山の採取と輸出倉庫の初期在庫で、この種の漏れが 2 件見つかった。
- 輸出倉庫の「初期在庫は済み」の印が無い、実際の古い保存データ。印を外して再現しただけ。
- ブラウザの記録に出る `Failed to acquire … units of Wheat … for production of Liquor` の原因。

## 7. この確認で直したもの（参考）

| コミット | 内容 |
| --- | --- |
| `134643ffc` | 火山の採取の段の `moves` の漏れ |
| `713af6d97` | 市場だけの再生成で、現金と穀倉をその場で作り、報告の期間を始め直す |
| `29cfe7d23` | 輸出倉庫の初期在庫の段の `moves` の漏れ |
| `6f71cfe6d` | 再生成の時に Goods Balance の台帳も始め直す |
| `028581971` | 「履歴を消去」の後も Goods Balance の台帳が続く |
| `90d20de43` | 再生成の時に、途中の荷の市場番号を付け替える |
