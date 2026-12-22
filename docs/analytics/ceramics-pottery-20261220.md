# Ceramics を家庭の陶器の値に戻し、屋根瓦を Brick で数える（判断 8、2026-12-20）

[castle-valuation-from-materials.md](../plan/castle-valuation-from-materials.md) §9.4 の判断 8（案 A）。手順は [economy-calibration-loop.md](../tools/economy-calibration-loop.md) による。

## 1. 変えたこと

| 所 | 前 | 後 |
| --- | --- | --- |
| `Ceramics` の値（`goods-generator.ts`） | 1.5（判断 7、その前は4） | **3**（家庭の陶器。土の鍋1個 約1 d・約1 kg、465 kg の wain で 2.5〜5.4 SP。[lime-fuel-prices-1300-20261220.md](lime-fuel-prices-1300-20261220.md) §2.3） |
| `Ceramics` のレシピ | Clay 1 | Clay 1/0.95・Wood 0.0307 pile、副産物の灰（`WOOD_RECIPE_CONTRACTS.Ceramics`、Brick と同じ焼き減りと熱。陶器の窯の実測ではなく、モデルの選び方） |
| 城・建物の評価の屋根瓦（`src/buildings/materials/`） | 層 1 `ceramicsM2` → 層 2 `ceramics`（1.5/wain） | 層 1 `roofTileM2` → 層 2 `roofTile`（値段は `Brick` の値 2/wain。`prices.brick` を渡せばそれを使う） |
| 内装の陶器 | （`ceramicsM2` と同じ欄） | 層 1 `ceramicsKg` → 層 2 `ceramics`（465 kg/wain、値3） |

- 保存した地図は変わらない（値とレシピは地図を作る時に決まる。`migrateWoodPhysicalRecipes` は Ceramics を扱わない）。
- golden（browser・node）を更新した。

## 2. 走らせ方

- 観測・集計: [probe.mts](lime-fuel-prices-1300-20261220/probe.mts)・[summary.mjs](lime-fuel-prices-1300-20261220/summary.mjs)（前の記録と同じ。条件も同じ：隊商の襲撃なし、平和、平年の天気、36か月、3年目で比べる）。
- 前: [lime-fuel-prices-1300-20261220.md](lime-fuel-prices-1300-20261220.md) の「後」の出力（石灰の燃料・葦のレシピの修正まで、地図 `measurement-maps-20261220-lime`）。
- 後: 今回の変更、地図を作り直した `docs/analytics/raw/measurement-maps-20261220-ceramics/`。
- 地図を作る時、利用者の開発サーバー（5173番）が動いていて、Vite が2つ目の起動を拒んだ（`vite:command-lock`）。`scripts/lib/viteDevServer.mjs` に `--bypass-lock` を足した（このスクリプトは元から別のポートで開発サーバーと並べて動かす作り）。

### 2.1 地図

町の数は前の組と同じ（2101: 378、2103: 687、2104: 654、2113: 565）。地図を読んだ時の市場の在庫（前 → 後）: Grain・Wood・Reeds・Lime は同じ。Ceramics 136〜149 → 195〜280、Clay 81〜144 → 7〜28。

| 地図 | SHA-256（measurement-maps-20261220-ceramics） |
| --- | --- |
| world-2101.fmg | 66baf38b0681e389b174bcb78b6cee7efc9550fcae29d5ff46f468e1da9b2f55 |
| world-2103.fmg | 9ced818564032ce721df886c09199cdca554be09cb208d93f24b5bc91bf2e5a2 |
| world-2104.fmg | 7b8b7885f6339108a39bb4c6d11639d31450773963707483e5710b5afad7b30b |
| world-2113.fmg | 8f0779dc3c01b59c65bfd82c0d5892fcb389e4100b98d0c9fdc7372de360fe69 |

## 3. 結果（3年目、前 → 後）

| 地図 | Ceramics を作った量 | 工房の損得 | 1ロットの材料費 | 値段（÷値） | 町が買った量・額（`market.burgPurchase`） |
| --- | --- | --- | --- | --- | --- |
| 2101 | 966 → 561 | 840 → 1,560 | 0.80 → 0.84 | 0.89 (0.59) → 1.14 (0.38) | 3,907・4,689 → 1,842・2,543 |
| 2103 | 1,047 → 628 | 691 → 996 | 0.75 → 1.12 | 1.15 (0.77) → 1.66 (0.55) | 3,779・4,311 → 2,635・4,513 |
| 2104 | 1,012 → 270 | 441 → 431 | 0.73 → 0.74 | 0.94 (0.63) → 1.15 (0.38) | 4,211・5,201 → 1,262・1,483 |
| 2113 | 1,084 → 655 | 764 → 1,649 | 0.83 → 1.09 | 1.33 (0.89) → 1.32 (0.44) | 3,765・5,181 → 2,211・5,034 |

- a99e326aa の前（Ceramics 4、[lime-fuel-prices-1300-20261220.md](lime-fuel-prices-1300-20261220.md) の「前」）は、作った量 357〜804、町が買った量 954〜2,139・額 1,636〜9,285 だった。後はその近くに戻った。
- 値段は値3の0.38〜0.55倍で、値4の時（0.28〜0.47倍）と同じく、在庫（2,766〜3,525）が多く値の下に留まる。
- 器（Wine・Beer・Mead・Liquor）、Brick・Glass・Barrels・Grain は揺れの範囲（作った量 ±15%、値段 ±0.2 の中）。Wine の作った量は 2101 で 487 → 133 と揺れが大きい（前の比べでも 0 → 487）。
- Clay の値段は 2101・2113 で下がり（0.78 → 0.61、1.11 → 0.98）、2103 で上がった（1.02 → 1.26）。

### 3.1 城・建物の評価（`castleValuationAudit.cli.test.ts`、`CE_CASTLE_VALUATION_AUDIT=1`）

| 対象 | 前（[castle-valuation-v2-2-20261220.md](castle-valuation-v2-2-20261220.md)） | 後 |
| --- | ---: | ---: |
| ハーレック・コンウィ・ガイヤール | 12,600・27,999・13,862 SP | 同じ（屋根瓦を持たない） |
| `fort.officers-hall`（コーフ城 Gloriette、史料 445 SP） | 504 SP（+13%） | 521 SP（+17%） |
| パン屋（`urban-market`） | 71.3 SP | 75.8 SP |
| パン屋（`castle-site-sourced`） | 42.9 SP | 47.4 SP |

屋根瓦の値段が 1.5 → 2/wain（Brick）になった分だけ上がった。

## 4. 確かめていないこと

- Ceramics の値段が値の半分ほどに留まる理由（在庫が多いのは前から）。
- 陶器の窯の燃料と焼き減り（Brick と同じにした）。

## 5. 全量の出力

`docs/analytics/raw/ceramics-pottery-20261220/`（Git 管理外）。前と後を並べる時は、`docs/analytics/raw/ceramics-cmp/` に前（lime の after）と後の出力へのリンクを置き、`node docs/analytics/lime-fuel-prices-1300-20261220/summary.mjs docs/analytics/raw/ceramics-cmp` で集計した。

| ファイル | SHA-256 |
| --- | --- |
| after-2101.jsonl | bf624ca8a4fd90f6b0bfe4e4f4b5debb156308d67193e08e51d009444ce3f4e2 |
| after-2103.jsonl | 552a8cba9c08cfd61cd69faac70c7ad0414fa8e2f95aca819dfecba86de106a0 |
| after-2104.jsonl | 09814c570f77f62d9531a9b127267c407f52e9a79996d3be1ed4a4b956ade8f4 |
| after-2113.jsonl | 5153b6e638060e0c2bfe463fab85016804bdb51b2f127872457c893bafd66abd |
