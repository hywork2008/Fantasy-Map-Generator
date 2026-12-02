# 二重決済の疑い A・B の確認（2026-12-02）

[advance-time-economy-pipeline.md](../plan/economy/advance-time-economy-pipeline.md) §2.4 の 2 つの疑いを、計測で確かめた。

- 地図・設定: [20261201-balance.md](../plan/economy/20261201-balance.md) と同じ（`sheep-birth-20261130/maps/s2201-k2.8-opt2`・`s2203-k2.8-opt2`、平和、襲撃なし、`harvestVariability: 0` ほか）。コードは `5e9b6e580`。
- 手順: [settlement-audit-20261202/run.sh](settlement-audit-20261202/run.sh)、[probe.mts](settlement-audit-20261202/probe.mts)。結果は `raw/settlement-audit-20261202/`。
- 測った値: 国庫・町の金庫・市場の金庫・領主の財布の合計、市場の在庫の合計（量）。

## A. 月の途中の臨時決済 — 今は起きない

25 か月で `production:settle` は 2201・2203 とも 25 回で、すべて月の 1 日、すべてその日の食料の決済の後（`skipFoodConsumption` 側）だった。月の途中の決済（payload 無しで食料消費まで回る側）は 0 回。

| 地図 | 昇格 | 日付 | 月の途中の決済 |
| --- | ---: | --- | ---: |
| 2201 | 4 | すべて 1301-01-01・1302-01-01 | 0 |
| 2203 | 6 | すべて 1301-01-01・1302-01-01 | 0 |

理由: `fmg:settlement-promoted` を出す 2 か所は、どちらも 1 月 1 日だけに動く。

- 村の昇格: [demography-simulator.ts:407](../../src/generators/demography-simulator.ts#L407) `currentMonth === 1 && currentDay === 1`
- フロンティアの海からの入植: [frontierExpansion.ts:252](../../src/generators/frontierExpansion.ts#L252) 同じ条件

1 月 1 日は必ず暦月の決済の日なので、昇格が予約した決済は暦月の決済と 1 回にまとまる。

**残る危険**: `drainProductionSettlement` は、暦月の決済が無い日に予約されると生産・食料消費・税を 1 か月分回す形のまま。月の途中に `scheduleProductionSettlement()` を呼ぶ処理を誰かが足すと起きる。計画の Phase 2（決済の種類を型で分ける）で塞ぐ。

## B. 地図の読み込みで決済が余計に回る — 起きている（ブラウザでの読み込みだけ）

ブラウザで地図を読み込むと、[load.ts:1119](../../src/io/load.ts#L1119) → 描画層の再初期化 → `fmg:map-layers-reinitialized` が出て、経済の読み込みの処理（[simulation.ts:2795](../../src/extensions/economy/simulation.ts#L2795)）が走る。ヘッドレスの計測（`npm run sim`・各 probe）ではこのイベントは出ないので、**校正の計測値には影響していない**。計測では、読み込みの後に同じイベントを `simEvents.deliverFromHost` で 2 回出して、ブラウザでの読み込みを 2 回続けた状態を再現した（実際のブラウザでは確かめていない）。

両方の地図が `gunpowderEraEnabled: false`（1300 年）のため、読み込みのたびに `refreshEconomyForGunpowderEra` も走る。

| 2201（2203 もほぼ同じ） | 国庫 | 町の金庫 | 市場の金庫 | 在庫（量） |
| --- | ---: | ---: | ---: | ---: |
| 1 回目の読み込み、全体 | −27,208 | −21,850 | −159,121 | −1,375,010 |
| ├ `Markets.generate(true)` | 0 | 0 | −175,809 | −1,556,684 |
| ├ `Production.produce()` | −7,853 | −17,462 | +14,325 | +181,839 |
| └ `Taxes.collectTaxes()` | −19,355 | −4,388 | +2,363 | −165 |
| 2 回目の読み込み、全体 | −22,439 | −21,683 | +656 | +64 |
| （比較）通常の 1 か月の `production:taxes` | −6,907 | −5,609 | +1,164 | −110 |

1 回の読み込みで起きていること:

1. **市場を作り直す**（`Markets.generate(true)`、[markets-generator.ts:738](../../src/extensions/economy/generators/markets-generator.ts#L738)）。保存されていた市場（金庫・在庫・未払い・預かり・食料の台帳）、取引、商人の輸送資産、労働市場を捨てて、初めから作る。2 回目の読み込みでも、1 回目の後の生産で増えた在庫（約 18 万）がまた消える。火薬時代を切り替えた時の処理（`fmg:gunpowder-era-changed`、[simulation.ts:1958](../../src/extensions/economy/simulation.ts#L1958)）が、2026-07-13（`1228c3870`）から読み込みのたびにも呼ばれている。
2. **生産を 1 か月分余計に回す**（その中の `Production.produce()`）。
3. **国の財政を 1 回余計に回す**（`Taxes.collectTaxes()`）。コメントは「冪等で安い」だが、実際は前の取引の税を足すだけではない。配分・支出・調達まで回る月の国の決済そのもので、国庫は通常の月の 2〜3 倍減る（取引の税は 95 しか無い）。2 回目にも同じだけ動くので冪等ではない。

`gunpowderEraEnabled` が true の地図でも 3 は起きる。

## 結論

- A: 今は起きない。構造上の危険として計画の Phase 2 で扱う。
- B: 起きている。ブラウザで保存・読み込みを繰り返して遊ぶと、そのたびに市場が初期化され、生産と国の財政が 1 回ずつ余計に回る。校正の計測（ヘッドレス）には影響しない。

直し方の案:

1. 読み込みの処理から `refreshEconomyForGunpowderEra` を外す — **実施（2026-12-02、ユーザーの決定）**。切り替えは `MilitaryOptionsDialog` の `fmg:gunpowder-era-changed` で行われ、火薬時代の品は `isGoodEnabled()` がその都度オプションを見て外すので、load repair は付けない。
2. 読み込みの処理から `Taxes.collectTaxes()` を外し、`Taxes.defineTaxRates()`（税率の補完）だけ残す — **実施（2026-12-02、ユーザーの決定）**。`collectTaxes()` は国の月の決済そのもの（収入・俸給・人物の生活費・軍の維持費・不満・外交の更新）だった。`defineTaxRates()` は税率の無い国だけを埋めるので何度呼んでも同じ。併せて、`fmg:world-loaded` で国庫の配分スナップショット（国庫の概要画面だけが読む、保存されない値）を財政報告と同じく消す。消さないと、同じブラウザで別の地図を読み込んだ時に前の地図の値が出る。**国庫の概要画面は、読み込みの後、最初の月の決済まで空になる。**

### 案 1 の後（`load-2201-fix1.json`）

| 2201 | 国庫 | 町の金庫 | 市場の金庫 | 在庫（量） |
| --- | ---: | ---: | ---: | ---: |
| 1 回目の読み込み、全体（すべて `Taxes.collectTaxes()`） | −14,611 | −5,640 | +472 | −218 |
| 2 回目の読み込み、全体（同上） | −11,287 | −5,596 | −662 | −63 |

市場の作り直しと余計な生産は無くなった。残るのは国の財政 1 回分（案 2）。`tsc --noEmit` と経済拡張の入口のテスト（4 ファイル 19 件）は通った。

### 案 2 の後（`load-2201-fix2.json`・`load-2203-fix2.json`）

2 枚とも、2 回の読み込みで国庫・町の金庫・市場の金庫・領主の財布・在庫の動きはすべて 0。`tsc --noEmit` は通った。`taxes-generator.test.ts` の「starts a new balanced State near its income-only reserve」（期待 2250、実際 1260）は変更前の HEAD でも落ちる既存の失敗で、今回の変更とは関係しない。
