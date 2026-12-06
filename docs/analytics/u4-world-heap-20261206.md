# 世界を差し替えた時のヒープの増え方（U4 の後の計測、2026-12-06）

[world-teardown.md](../plan/world-teardown.md) の T6。U4（T1〜T5）の後のコードで、[u4-world-heap-20261205.md](u4-world-heap-20261205.md)（手を入れる前の計測）と同じ条件で測り直し、合格の目安（[upstream-architecture-adoption.md](../plan/upstream-architecture-adoption.md) §8 の 4.）と比べた。

## 条件

前回の「条件」と同じ（本番ビルドを `vite preview` で配信、Chromium 159.0.8154.6 のヘッドレス、画面 1920×1080、種 `100000001`、`culturesSet=european`・`initialSettlementPattern=standard`、1万点と5万点（`points=8`）、拡張は4つ全部か無し、各10回、各回の後に 3 秒待ってアイドルを待ち GC を3回）。

違いは次の2つ。

- ビルドを1回だけ行い、5つの計測で同じ `vite preview` を `--url` で使った（前回は計測ごとに `--server preview` でビルドした）。
- コード: `a8a0dc447`（T5 まで）に、下の「直したこと」の変更を作業ツリーで足した物（JSON の `gitDirty` は `true`）。直す前の読み込み・拡張4つは `load-ext-default-before-fix.json`（`a8a0dc447`、`gitDirty: false`）。

結果の JSON は [u4-world-heap-20261206/](u4-world-heap-20261206/)。

## 結果

| 差し替え | 拡張 | 点 | run 0 | run 1 | run 10 | 増え方 run 1→10 | 傾き（MB/回） | ArrayBuffer | DOM ノード run 1 / 10 | リスナー run 1 / 10 |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| 作り直し | なし | 1万 | 332.4 | 332.3 | 336.2 | +3.8 | 0.45 | 30.3 | 32,562 / 32,562 | 2,179 / 2,179 |
| 作り直し | 4つ | 1万 | 370.6 | 370.9 | 375.1 | +4.3 | 0.42 | 32.2 | 39,762 / 39,762 | 2,970 / 2,981 |
| 作り直し | 4つ | 5万 | 559.6 | 558.4 | 563.5 | +5.2 | 0.62 | 42.6 | 42,993 / 42,993 | 2,966 / 2,966 |
| 読み込み | なし | 1万 | 332.5 | 408.0 | 410.7 | +2.7 | 0.32 | 30.7 | 32,570 / 32,567 | 2,193 / 2,192 |
| 読み込み | 4つ | 1万 | 370.6 | 450.0 | 456.4 | +6.4 | 0.66 | 39.4 | 40,020 / 40,017 | 2,998 / 2,986 |
| 読み込み（直す前） | 4つ | 1万 | 370.6 | 450.0 | 483.5 | +33.4 | 2.08 | 39.4 | 40,020 / 40,017 | 2,987 / 2,997 |

（ヒープの単位は MB。ページのエラーはどの場合も 0 件。）

## 合格の目安との比べ

| 目安 | 結果 |
| --- | --- |
| 傾きが 1 MB/回 以下 | 合格（最大は読み込み・拡張4つの 0.66） |
| 5万点の傾きが 1万点の傾き + 0.5 MB/回 以下 | 合格（0.62 ≤ 0.42 + 0.5） |
| DOM ノードが run 1 と run 10 で同じ、リスナーは ±20 まで | 合格。読み込みの DOM ノードの −3 は前回と同じ。リスナーの差は最大 12 |
| run 10 が前回の表の値を超えない（2% まで許す） | 合格。読み込み・拡張なしの 410.7 は前回の 410.5 を 0.2 MB 超えたが 2% 以内。ほかは前回以下 |

直す前のコードでは、読み込み・拡張4つが傾き（2.08）と run 10（483.5、前回の 457.7 の 2% 増しは 466.9）の2つで外れていた。

## 分かったこと

1. **直す前に外れた原因は、上限のある作物の暦のキャッシュだった。** 直す前の読み込み・拡張4つは、2回目の読み込みで 450 → 480 MB と1度だけ増え、その後は増えなかった（測り直しでも 450.0 → 482.3 MB）。1回目と2回目の後のスナップショットを保持の経路で比べる（`scripts/diffHeapRetainers.mjs`）と、増えた約 32 MB のうち 約 30 MB は [seasonalCropClimate.ts](../../src/extensions/economy/generators/seasonalCropClimate.ts) の `caches`（作物の暦の型ごとに、年・灌漑・作付けの組・月の気温の文字列を鍵にして、4096 件まで計画を貯める）の `labourWeights`・`harvestWeights`・`growableMonths` だった。値を鍵にするので別の世界の値は返さない（類 A）が、世界を差し替えても捨てないので、上限まで埋まった。2回目の読み込みで新しい鍵が増える理由は調べていない。
2. **作り直しと読み込みの積み上がりは無い。** 傾きは前回と同じ 0.3〜0.7 MB/回。1万点と5万点の差も 0.2 MB/回。
3. **読み込みの後の +77〜81 MB（前回の分かったことの 3.）は変わらない。** 読み込みの後は生成の後より 75.6 MB（拡張なし）・79.4 MB（拡張4つ）大きい。T2 で暦・気候の `WeakMap<WorldContext>` を差し替えの時に捨てるようにしたが、読み込みの後の準備で同じ量を作り直すので、測る時点では減らない。目安には含めない。
4. **拡張4つの作り直しの DOM ノードが前回より 4,000 ほど多い**（35,774 → 39,762）。run 1 と run 10 で同じなので積み上がりではない。前回の計測（`946d534a9`）からの間のどの変更によるかは調べていない。

## 直したこと

- `clearAgriculturalClimateReaders()`（経済の後始末 `teardownEconomyWorldState()` から呼ぶ）で、`caches` も捨てる。値で確かめるキャッシュなので、捨てても結果は変わらない。
- 確かめたこと: `seasonalCropClimate.test.ts`・`worldTeardown.node.test.ts`（8 件）が通った。`npm run test:sim-golden -- --env node` が 0・30・365日でゴールデンと一致した。`tsc --noEmit`・biome・`npm run lint:sim-boundary`（934 のまま）が通った。

## 再現のコマンド（例）

```sh
npx vite build --outDir /tmp/fmg-heap-dist --emptyOutDir
npx vite preview --outDir /tmp/fmg-heap-dist --port 4791 --strictPort --host 127.0.0.1 &
npm run fmg:heap -- docs/analytics/raw/heap.json --mode load --repeat 10 --extensions default \
  --store culturesSet=european --store initialSettlementPattern=standard --url http://127.0.0.1:4791/Fantasy-Map-Generator/
```

ヒープのスナップショット（1つ 1.8〜2.1 GB、`docs/analytics/raw/` に出力）は分析の後に消した。
