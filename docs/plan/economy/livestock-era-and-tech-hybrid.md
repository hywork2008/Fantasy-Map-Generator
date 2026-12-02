# 家畜体格・歩留まり・飼料の時代×研究ハイブリッド設計（Livestock Era & Technology Hybrid Policy）

## 状態

- 2026-12-01 設計作成・改訂（[goods-balance-and-byproduct-audit.md](goods-balance-and-byproduct-audit.md) §4.2「案3: ハイブリッド方式」採択に基づく Phase 1 詳細設計）。
- 2026-12-01 **Phase 1（Step 1〜5）完了**。純粋ポリシー・技術ノード・`MarketSettings` / `england_1600` プリセット・`livestockBodyPolicy.ts`・屠畜/可食肉/獣脂・牧草収量倍率・`floweringForageArea` クローバー/冬根菜分離接続・干草労働補正・羊毛・時代別履物/蝋燭需要をすべて実装し、単体テスト（関連 17 ファイル・228 件相当、Step 1〜4 通算）および 25 か月計測検証（§11.1〜§11.3）を完了。
- 次に進めるべき作業: [goods-balance-and-byproduct-audit.md](goods-balance-and-byproduct-audit.md) §5 **Phase 2（皮革・獣脂の下流ボトルネック解消と史料用途の追加）** — 特に農村の自家製ディップ蝋燭と町の運転資金制約（`Tallow Candles` 充足率 32〜41%・`Boots` 49〜56%・`Leather Goods` 35〜46%）の解消へ進む。

---

## 1. 背景と目的

[goods-balance-and-byproduct-audit.md](goods-balance-and-byproduct-audit.md) の監査で、以下の構造的不整合が確認された。

1. **同一モデル内で 1300 年代と 18 世紀の家畜体重が混在している**
   - 牧草必要量（[livestockFeedPolicy.ts](../../../src/extensions/economy/generators/livestockFeedPolicy.ts) `getAnnualFeedDmKgPerHead`）は 1300 年代イングランド基準（牛 `177 kg`・羊 `20 kg`）を参照する一方、屠畜獣脂（[slaughter.ts](../../../src/extensions/economy/generators/slaughter.ts) `LIVE_KG_PER_HEAD`）と可食肉（`MEAT_KG_PER_HEAD` / [herdDiet.ts](../../../src/extensions/economy/generators/herdDiet.ts) `HERD_MEAT_OFFTAKE`）は [winterSlaughterPolicy.ts](../../../src/extensions/economy/generators/winterSlaughterPolicy.ts) の 18 世紀スコットランド基準（牛 `255.7 kg`・羊 `27.2 kg`）を固定参照している。
   - この不一致だけで 1300 年地図の獣脂総産出が **+43% 過大**（本来 ~99.6k 樽 → 現状 142.5k 樽）となり、市場獣脂の 31〜48% が腐敗廃棄され価格比が床付近（0.27〜0.30）へ張り付いている。
2. **任意の開始時代と長期プレイでの畜産発展を両立させる必要がある**
   - FMG は `classicalAntiquity` から `rocketryEra` まで任意の `HistoricalPeriod` で地図を開始でき、かつプレイ中の年次技術評価（[technologyProgress.ts](../../../src/generators/technologyProgress.ts)）で社会が進展する。
   - 開始時代プリセット固定だけでは「1300 年スタートで数世紀プレイしても家畜が大型化・肥育しない」問題が残り、研究のみでは「1500〜1700 年代スタート時に史料どおりの近世体格・需要にならない」問題が残る。
3. **体重増加と牧草・冬飼料の同時連動が不可欠**
   - `livestockFeedPolicy.ts` の年間乾物必要量は生体重に比例する（`体重 × 0.025 × 365`）。体重・脂肪率だけを引き上げると牧草地上限・冬干草上限に阻まれて頭数が減少してしまうため、四輪作（クローバー・冬根菜）および牧草地改良による飼料供給増を同一ポリシーで連動させる必要がある。

本設計は [bridge-skew-policy.md](../bridge-skew-policy.md) と一貫する **ハイブリッド方式（開始時代を下限とし、国家の農業・畜産技術習得と実施肥蓄積で上位段階へ緩やかに引き上がる）** により、家畜生体重・枝肉・可食肉・獣脂率・牧草/冬飼料供給・羊毛・履物/蝋燭需要を一つのポリシーへ一本化する。

---

## 2. アーキテクチャとモジュール責務

`src/generators/technologyProgress.ts` は `src/extensions/` を直接 import しない境界原則を持つ。そのため、[bridgeSkewPolicy.ts](../../../src/utils/bridgeSkewPolicy.ts) と同一の 4 層構成を採る。

```mermaid
flowchart LR
  P["src/utils/livestockHusbandryPolicy.ts<br/>純粋ポリシー（Tier表・時代下限・補間）"]
  T["src/generators/technologyProgress.ts<br/>国家別畜産技術目標（Tier 0..2）"]
  H["src/extensions/hostCore.ts<br/>経済拡張への re-export"]
  B["src/extensions/economy/generators/livestockBodyPolicy.ts<br/>世代交代平滑化・施肥ストック統合・設定合成・キャッシュ"]
  P --> T --> H --> B
  P --> B
  B --> F["livestockFeedPolicy.ts / husbandry.ts / livestockFeed.ts"]
  B --> S["slaughter.ts / herdDiet.ts / winterSlaughter.ts"]
  B --> W["woolProductionPolicy.ts / footwearDemand.ts"]
```

| モジュール | 責務 |
| --- | --- |
| `src/utils/livestockHusbandryPolicy.ts`（新設） | `HistoricalPeriod` 別の開始下限ティア、Tier 0〜3 の基準プロファイル（`LivestockTierProfile`: 生体重・歩留まり・獣脂率・牧草収量倍率・羊毛）、それとは型レベルで分離した開始時代専用の需要表（`ERA_HOUSEHOLD_BYPRODUCT_DEMAND`: 履物・蝋燭）、連続進行度 `progress ∈ [0, 3]` の線形補間関数、技術段階変換関数。外部状態を持たない純粋関数群。 |
| `src/generators/technologyDefinitions.ts` | Era 1 `fourCourseRotation` に `minimumYearsAtPreviousStage` を追加し、Era 4（前工業化期）に **`selectiveLivestockBreeding`（選択的品種改良・肥育畜産）** ノードを追加。 |
| `src/generators/technologyProgress.ts` | 国家別の農法・品種改良目標値 `getStateLivestockTechTarget(stateId)`（`0..2`）を単一の窓口として公開（旧来の階段値版は誤用防止のため公開しない）。 |
| `src/extensions/hostCore.ts` | `getStateLivestockTechTarget` を経済拡張へ re-export。 |
| `src/extensions/economy/generators/livestockBodyPolicy.ts`（新設） | 国家別の世代交代平滑化状態（`livestockProgressByState`、年次追従）を管理し、市場の実施肥ストック（`Market.fertilizerStock` / `Market.nitrogenFertilizerStock`、Tier 2→3）および `MarketSettings` と合成して、実効 `LivestockBodyProfile`・`AnnualFeedDmKg`・`PastureFeedBonus`・時代別 `HouseholdByproductDemand` をキャッシュ付きで返す単一の窓口。 |

---

## 3. 畜産発展段階（Tier 0〜3）と史料アンカー

### 3.1 4 段階の定義と開始時代下限

| Tier | ID | 開始時 `HistoricalPeriod` の下限 | 対応する歴史像と主な史料 |
| --- | --- | --- | --- |
| **0** | `medieval` | `classicalAntiquity`, `lateAntiquity`, `earlyMedieval`, `highMedieval`, `lateMedieval`（未設定も 0） | 1220–1350 年イングランド。冬根菜なし・粗放放牧・小型痩身（La Poutré 2017; Thomas, Holmes & Morris 2013; Rogers Vol. 1）。 |
| **1** | `earlyModern` | `ageOfExploration`, `maritimeEra` | 1500–1700 年イングランド。囲い込み・穀草式農法（convertible husbandry）・水引き草地、および低地地方からの蕪・クローバー導入期。Gregory King (1696) 羊枝肉 28 lb（12.7 kg）・牛枝肉 360–370 lb（163–168 kg）、スコットランド基準牛枝肉 310 lb・羊枝肉 30 lb（13.6 kg）、Broadberry et al. (2015) 1300→1600 年代の大型化。 |
| **2** | `improved` | `preIndustrialEra` | 1700–1830 年農業革命・選択的品種改良期。ノーフォーク四輪作の広域定着と Robert Bakewell（ディシュリー・レスター羊・ロングホーン牛）・Holderness / Shorthorn 改良種、スミスフィールド市場の大型化・肥育（Overton 1996; Clark 1991; Lawes & Gilbert 1859 肥育脂率）。 |
| **3** | `modern` | `steamEra`, `industrialChemistryEra`, `petroleumEra`, `rocketryEra` | 1850 年以降の近代集約畜産。改良大型品種・化学施肥による改良草地・配合飼料による高歩留まり・高収量。 |

> [!NOTE]
> **1500 年代の家畜「頭数」と「体格」の切り分け**: [settled-questions.md](../settled-questions.md) の決定事項どおり、1500 年代イングランドにおける 1 人あたり家畜頭数の多さは黒死病による人口減少の結果（環境・状態の違い）であり、年代そのものの性質ではない。一方、本設計が扱うのは **1 頭あたりの生体重・枝肉歩留まり・脂肪率**（およびそれを支える飼料生産性）の時代・技術差であり、1 人あたり家畜頭数目標とは独立に定義する。
>
> また、史実でノーフォーク四輪作（蕪・クローバー）がイングランド全域へ普及したのは 17 世紀後半〜18 世紀であり、16 世紀の体格向上は囲い込み・穀草式農法・黒死病後の放牧余力が主因だった。FMG の技術ツリーでは Era 1 の農業革新ノードが `fourCourseRotation` の 1 本に集約されているため、本設計では `fourCourseRotation` を「囲い込み・穀草式・初期輪作から四輪作へ至る飼料・輪作革新」の抽象代表として位置づける。

### 3.2 家畜体格・歩留まり・獣脂率の Tier 表

各 Tier の数値は `progress ∈ [0, 3]` 上のアンカー点とし、区間内は線形補間する。

| 項目 | Tier 0（中世 c.1300） | Tier 1（近世 c.1500–1700） | Tier 2（農業革命 c.1700–1830） | Tier 3（近代 c.1850+） | 根拠・現行値との対比 |
| --- | ---: | ---: | ---: | ---: | --- |
| **Cattle 生体重 (kg)** | **177** (`1.00×`) | **260** (`1.47×`) | **380** (`2.15×`) | **500** (`2.82×`) | T0: 390 lb (La Poutré 2017)。T1: 現行スコットランド基準 `255.7 kg`（枝肉 310 lb）〜King 1696（枝肉 360–370 lb）帯。T2: 18 世紀改良種（枝肉 ~477 lb）。T3: 近代肉牛（仮値）。 |
| **Sheep 生体重 (kg)** | **20** (`1.00×`) | **28** (`1.40×`) | **42** (`2.10×`) | **55** (`2.75×`) | T0: 44 lb (La Poutré 2017、枝肉 9.6 kg ≒ 21 lb)。T1: 枝肉 14.0 kg（30.9 lb）となり、King 1696（28 lb）・現行スコットランド基準（30 lb = 27.2 kg 生体重）・Broadberry 1300→1600 枝肉増（+46%）と整合。T2: Bakewell 改良種（枝肉 ~48 lb）。T3: 近代肉羊（旧定数 500 kg DM/年 ≒ 55 kg 相当）。 |
| **Goats 生体重 (kg)** | **25** (`1.00×`) | **30** (`1.20×`) | **35** (`1.40×`) | **40** (`1.60×`) | T0: 現行 25 kg。山羊は羊・牛ほど肥育品種改良幅が大きくない（モデル仮値）。 |
| **Horses 生体重 (kg)** | **300** (`1.00×`) | **360** (`1.20×`) | **450** (`1.50×`) | **550** (`1.83×`) | T0: 14 hands 中世馬 (Exeter Warhorse Project 2022)。T1–T2: 重輓馬（Shire / Suffolk Punch 等）の大型化（モデル仮値）。 |
| **Camels 生体重 (kg)** | **657** (`1.00×`) | **657** (`1.00×`) | **657** (`1.00×`) | **657** (`1.00×`) | 乾燥地帯の役畜であり欧州農業革命による大型化対象外。 |
| **Pig 可食肉 (kg/頭)** | **20.5** (`1.00×`) | **25.0** (`1.22×`) | **35.0** (`1.71×`) | **48.0** (`2.34×`) | T0: 現行 `EXPERIMENTAL_CARCASS_PROFILES.Pig`（枝肉 29.2 kg・可食 20.5 kg）を維持（`fixed` モードと一致）。T1〜T3 はモデル仮値（要史料確認）。豚脂はラードとして肉に含め、獣脂は全 Tier で `0`。 |
| **枝肉歩留まり（Cattle）** | **0.52** | **0.55** | **0.57** | **0.60** | 痩身の中世牛は歩留まりやや低め、肥育で上昇。T1 (`0.55`) は現行 `slaughter.ts` と一致。 |
| **枝肉歩留まり（Sheep / Goats）** | **0.48** | **0.50** | **0.52** | **0.54** | T1 (`0.50`) は現行 `slaughter.ts` と一致。 |
| **可食歩留まり（可食/枝肉）** | **0.78** | **0.78** | **0.80** | **0.82** | 現行 `winterSlaughterPolicy.ts`（牛 `242/310 = 0.781`、羊 `23.5/30 = 0.783`）と一致。 |
| **→ 算出: Cattle 可食肉 (kg)** | **71.8** | **111.5** | **173.3** | **246.0** | 現行固定 `109.8 kg` が T1 にほぼ一致。T0 は現行比 `0.65×`。 |
| **→ 算出: Sheep 可食肉 (kg)** | **7.49** | **10.92** | **17.47** | **24.35** | 現行固定 `10.66 kg` が T1 にほぼ一致。T0 は現行比 `0.70×`。 |
| **→ 算出: Goats 可食肉 (kg)** | **9.36** | **11.70** | **14.56** | **17.71** | 現行固定 `9.0 kg` が T0 にほぼ一致。 |
| **獣脂率 (`tallowShare`)** | **0.029** (`1.00×`) | **0.038** (`1.31×`) | **0.048** (`1.66×`) | **0.050** (`1.72×`) | T0: 現行 0.029（痩身牛・羊、Rogers 希少脂）。T1: 越冬肥育による内部脂増（仮値）。T2: Lawes & Gilbert (1859) 肥育水準（旧定数 0.05 近似）。 |
| **→ 算出: Cattle 獣脂 (kg/頭)** | **5.13** | **9.88** | **18.24** | **25.00** | 現行固定 `255.7 × 0.029 = 7.42 kg`。T0 で **−31%**、T1 で **+33%**。 |
| **→ 算出: Sheep 獣脂 (kg/頭)** | **0.58** | **1.06** | **2.02** | **2.75** | 現行固定 `27.2 × 0.029 = 0.79 kg`。T0 で **−27%**、T1 で **+35%**。 |

### 3.3 羊毛および時代別需要（履物・獣脂蝋燭）のアンカー

| 項目 | Tier 0（中世 c.1300） | Tier 1（近世 c.1500–1700） | Tier 2（農業革命 c.1700–1830） | Tier 3（近代 c.1850+） | 連動対象・根拠 |
| --- | ---: | ---: | ---: | ---: | --- |
| **成羊羊毛 (kg/頭・年)** | **0.70** | **0.85** | **1.30** | **2.00** | **開始時代下限 × 畜産進捗**。`Math.max(ADULT_FLEECE_KG[period], tierFleece(progress))` とすることで、[woolProductionPolicy.ts](../../../src/extensions/economy/generators/woolProductionPolicy.ts) の既存時代値（`highMedieval: 0.70`, `ageOfExploration: 0.85`, `maritimeEra: 0.90`, `preIndustrialEra: 1.30`, `steamEra: 2.00`, `industrialChemistryEra+: 2.50`）をすべて厳密維持しつつ、長期プレイで研究連動上昇する。 |
| **履物 (`footwearPairsPerPerson`)** | **1.0** | **2.0** | **2.0** | **2.5** | **開始時代下限（`resolvedFloorTier`）のみに連動**（畜産研究では増やさない）。[leather-uses.md](../leather-uses.md) §4.1 の設計（中世 1 足、近世 Gregory King 1696 の 2 足）を反映。 |
| **獣脂蝋燭 (`candleKgPerPerson`)** | **1.0** | **2.0** | **2.6** | **2.6** | **開始時代下限（`resolvedFloorTier`）のみに連動**（畜産研究では増やさない）。[candle-demand.md](../candle-demand.md) §2 の 1711 年イングランド課税実績 `2.6 kg/人・年`（Fouquet & Pearson）。 |

> [!NOTE]
> 履物と蝋燭の 1 人あたり消費量は消費者の生活水準・時代慣習で決まるものであり、品種改良の研究だけで倍増するのは因果関係として不自然なため、畜産研究（`techProgress`）とは切り離し、開始時代下限（`resolvedFloorTier`）のみに連動させる。

#### 1300 年地図（`world-2201`）での獣脂収支見込み（Tier 0 一本化のみの効果）

- 現状（牛 `255.7 kg`・羊 `27.2 kg` 固定）：総産出 `142.5k 樽` → 農家留保 ~`11.5k` → 市場流入 `130.9k`（腐敗 `40.6k`、価格比 `0.30`）。
- Tier 0 統一後（牛 `177 kg`・羊 `20 kg`）：総産出約 **`100.5k 樽`**（−29.5%）→ 農家留保 ~`11.5k` → 市場流入約 **`89.0k 樽`**。
- 既存の獣脂需要（蝋燭 `76k` + 革仕上げ `21k` + 石鹸 `1k` = **`98k 樽`**）が市場供給（`89k 樽`）を上回るため、構造的な余剰堆積・大量腐敗は解消へ向かい、価格比は `0.27〜0.30` から目標帯（`0.6〜1.0`）へ回復する見込み（下流の資金制約による未充足分は Phase 2 で解消）。

---

## 4. 畜産・肥育研究ノード、実施肥ストック、世代交代平滑化

### 4.1 既存原則「フラグ駆動の一括倍率を禁止」との整合

[fallow-reduction-fertilizer-rotation.md](../fallow-reduction-fertilizer-rotation.md) §7 および [rural-agtech-investment.md](../rural-agtech-investment.md) では、「購入資材・化学肥料は技術が `adopted` になっただけで一律倍率をかけず、市場の施肥ストックが実際に積み上がって初めて反映する」原則が定められている。一方、無償の農法慣行である `fourCourseRotation` は [agriculturalLandUse.ts](../../../src/extensions/economy/generators/agriculturalLandUse.ts) で既に技術段階（`fourCourseRotationByCell`）経由で反映されている。

本設計はこの原則をそのまま踏襲し、3 段階の駆動源を明確に分ける。

| 推進区間 | 駆動源 | 原則との整合 |
| --- | --- | --- |
| **Tier 0 → 1** | 既存 Era 1 ノード `fourCourseRotation`（+ 世代交代平滑化） | 無償の農法・輪作慣行（既存の `agriculturalLandUse.ts` の `fourCourseRotationByCell` と同一扱い）。 |
| **Tier 1 → 2** | **新設** Era 4 ノード `selectiveLivestockBreeding`（+ 世代交代平滑化） | 購入資材を持たない選抜交配・育種慣行。世代交代上限により一括ジャンプを排除。 |
| **Tier 2 → 3** | **市場の実施肥ストック** `0.5 * (market.fertilizerStock ?? 0) + 0.5 * (market.nitrogenFertilizerStock ?? 0)` | **化学肥料の技術フラグ直読みを禁止**し、リン酸・窒素肥料が実際に市場で購入・蓄積された実績値のみで近代畜産・施肥草地へ移行する。 |

### 4.2 技術ノードの修正・新設（`technologyDefinitions.ts`）

1. **既存 `fourCourseRotation`（Era 1）への待機年数追加**
   - 現行の `fourCourseRotation` は閾値が低く（`known`: `urbanPopulation 8, treasury 15` / `demonstrated`: `12, 30` / `adopted`: `20, 60`）、`minimumYearsAtPreviousStage` が未設定のため、`advanceStage()`（[technologyProgress.ts:1738](../../../src/generators/technologyProgress.ts#L1738)）が 1 回の年次評価で `locked → adopted` まで一気に跳ね上げる。
   - このままだと `highMedieval` の 1300 年校正地図（`world-2201.fmg`、21 国家・総都市人口 ~1,033 ポイント）でも 1 年目に複数国家が Tier 0 から外れてしまう。
   - 対策として `fourCourseRotation` に以下を追加する（既存の `technologyProgress.test.ts` は `setTechnologyProgressForTests` で直接段階設定しているため互換性に影響しないことを事前確認済み）：
     ```ts
     minimumYearsAtPreviousStage: { demonstrated: 5, adopted: 10 }
     ```
   - これにより、1300 年開始の 25 か月計測中は `known` 止まりとなり、全国家が厳密に Tier 0（`0.00`）を保つ。
   - **影響範囲の注意**: `fourCourseRotation` は [agriculturalLandUse.ts](../../../src/extensions/economy/generators/agriculturalLandUse.ts) で作物収量（最大 +12%）・農作業労働（最大 −8%）・休閑削減（最大 +10%）・地力回復にも作用している。待機年数の追加により、これまで 1 年目に四輪作へ到達していた国家の穀物・食料基準も本来の 1300 年水準へ戻るため、Step 3 着手前に待機年数変更単体での 25 か月ベースラインを確認して影響を切り分ける。なお、`heldLongEnough` の既存仕様により `technologyDevelopmentSpeed` を 5 倍以上に上げた場合は待機年数が 0 年になりうる。

2. **新設ノード `selectiveLivestockBreeding`（Era 4）**
   ```ts
   {
     id: "selectiveLivestockBreeding",
     label: "Selective livestock breeding",
     era: 4,
     scope: "state",
     prerequisites: ["fourCourseRotation", "recordReplication", "commercialFinance"],
     known: { min: { urbanPopulation: 24, treasury: 120, printing: 0.25 } },
     demonstrated: { min: { urbanPopulation: 30, treasury: 170, printing: 0.35, administration: 0.35 } },
     adopted: { min: { urbanPopulation: 38, treasury: 220, printing: 0.45, administration: 0.45 } },
     minimumYearsAtPreviousStage: { demonstrated: 4, adopted: 6 }
   }
   ```
   - 前提 3 点はすべて Era 1（冬飼料基盤・血統/収量記録・市場向け肥育資本）。`textiles` / `metallurgy` に依存しないため農業・牧畜国家でも独立に到達できる。

### 4.3 目標値と世代交代レート上限による平滑化

`getFourCourseRotationEffect` 等の戻り値は `0 → 0.35 → 0.75 → 1.0` の階段関数であり、そのまま体重へ掛けると年次評価の 1 回で牛が `177 → 206 kg (+16%)` に一晩で跳ねてしまう。これを防ぐため、**目標進行度（Target）** と **実効進行度（Effective）** を分離し、世代交代速度で滑らかに追従させる。

1. **国家別の農法・品種改良目標 `stateTechTarget ∈ [0, 2]`（`technologyProgress.ts`）**:
   - 連続進捗の段階関数は `adopted` 中の `diffusion ∈ [0, 1]` も活用する：
     - `locked` / `known` → `0`
     - `demonstrated` → `0.25`
     - `adopted` → `0.50 + 0.50 * clamp(entry.diffusion, 0, 1)`（毎年 `diffusion += 0.15` なので約 7 年かけて `0.50 → 1.00` へ滑らかに上昇）
     - `diffused` → `1.0`
   - `t1 = continuousStageEffect("fourCourseRotation", stateId)`
   - `t2 = t1 >= 0.5 ? continuousStageEffect("selectiveLivestockBreeding", stateId) : 0`
   - `stateTechTarget = t1 + t2`（`0..2`）
2. **国家別の実効進行度 `livestockProgressByState[stateId] ∈ [0, 2]`（経済スライスに保持、年次更新）**:
   - **初期値**（地図生成時、または未保存セーブ読み込み時）: `initial = Math.min(2, resolvedFloorTier)`（近世や前工業化期開始の地図は開始時から即座に下限ティアで始まる）。
   - **年次追従**（毎年の技術評価後に 1 回実行）:
     ```ts
     const target = Math.max(Math.min(2, resolvedFloorTier), stateTechTarget);
     const current = livestockProgressByState[stateId] ?? target;
     // 世代交代レート上限: 年あたり最大 +0.04（1 ティア上昇に約 25 年 = 牛 3〜4 世代・羊 6〜8 世代、モデル仮値）
     const next = current < target
       ? Math.min(target, current + LIVESTOCK_MAX_ANNUAL_PROGRESS_GAIN)
       : current; // 一度改良された群れは退行しない
     livestockProgressByState[stateId] = next;
     ```
   - これにより、技術が `demonstrated` や `adopted` へ遷移した年でも、生体重の年変化は **最大 +1.6〜2.0% / 年** に抑えられ、生きた群れの世代交代として自然に移行する。なお、`LIVESTOCK_MAX_ANNUAL_PROGRESS_GAIN` は牛・羊の世代交代という生物学的制約を表すため、意図的に `technologyDevelopmentSpeed` には連動させない（研究を加速しても家畜の世代交代ペースは変わらない）。
3. **市場別の近代施肥上乗せ（Tier 2 → 3）**:
   - 市場 `market` の実施肥ストック `chemFert = 0.5 * clamp(market.fertilizerStock ?? 0, 0, 1) + 0.5 * clamp(market.nitrogenFertilizerStock ?? 0, 0, 1)`。
   - 国家の基盤が Tier 2 に近づいている場合（`stateProgress >= 1.5`）、または開始時代下限が `3` の場合に Tier 2→3 分を加算：
     ```ts
     const fertContribution = stateProgress >= 1.5 ? chemFert : 0;
     const effectiveProgress = Math.max(resolvedFloorTier, Math.min(3, stateProgress + fertContribution));
     ```
   - 施肥ストック自体が `FertilizerInvestment` / `NitrogenFertilizerInvestment` の EWMA で年次緩やかに増減するため、ここでも急激なジャンプは発生しない。

### 4.4 既存の開始時技術シード（`seedTechnologyStartProfile`）との自動整合確認

| 開始 `HistoricalPeriod` | `frontierEra` | `fourCourseRotation` (Era 1) | `selectiveLivestockBreeding` (Era 4) | `periodFloor` | 開始時 `effectiveProgress` | プレイ中の到達先 |
| --- | :---: | --- | --- | :---: | :---: | --- |
| `highMedieval` / `lateMedieval` | なし | `locked` (0) | `locked` (0) | `0` | **`0.00`** (中世 c.1300) | 待機年数＋世代交代で 0 → 1 → 2 → 3 へ滑らかに成長 |
| `ageOfExploration` / `maritimeEra` | 3 | `diffused` (1.0) | `locked` (0) | `1` | **`1.00`** (近世 1500–1700) | Era 4 到達後、世代交代で 1 → 2、施肥で → 3 |
| `preIndustrialEra` | 4 | `diffused` (1.0) | `demonstrated` (0.25) | `2` | **`2.00`** (18 世紀農業革命) | 市場へのリン酸・窒素肥料蓄積で 2 → 3 |
| `steamEra` / `industrialChemistryEra`+ | 5+ | `diffused` (1.0) | `diffused` (1.0) | `3` | **`3.00`** (近代集約畜産) | 上限 3.00 |

- 1300 年イングランド校正地図（`world-2201.fmg` / `world-2203.fmg`）は `historicalPeriod: "highMedieval"`・`fourCourseRotation: "locked"` であり、開始時は `0.00`、かつ `minimumYearsAtPreviousStage: { demonstrated: 5 }` により 25 か月計測の終了まで全国家が `0.00` を維持する。

---

## 5. `MarketSettings`・プリセット統合と二重適用防止

### 5.1 新設する設定項目（`marketSettings.ts`）

| 設定名 | 型・選択肢 | 既定値 | 意味 |
| --- | --- | --- | --- |
| `livestockEraScaling` | `"hybrid" \| "fixed"` | `"hybrid"` | `"hybrid"`: 開始時代を下限とし、国家の畜産・輪作技術（世代交代平滑化）と市場の施肥ストックで体格・歩留まり・獣脂率・牧草収量を、開始時代下限で履物・蝋燭需要を決める。`"fixed"`: 時代・技術補正を一切行わず、`MarketSettings` の設定値そのまま（倍率 1.0）を使う。 |
| `livestockEraFloor` | `"byPeriod" \| "earlyModern" \| "improved" \| "modern"` | `"byPeriod"` | `"hybrid"` 時の開始下限ティア。`"byPeriod"` は地図の `historicalPeriod` に従う。それ以外は `Math.max(periodFloor, presetFloor)` で開始下限を引き上げる。中世体格へ固定したい場合は `livestockEraScaling: "fixed"` を使う。 |

### 5.2 二重適用を構造的に防ぐ合成ルール

`MarketSettings` の手動数値（`cattleLiveWeightKg`, `sheepLiveWeightKg`, `goatLiveWeightKg`, `horseLiveWeightKg`, `camelLiveWeightKg`, `tallowLiveWeightShare`, `footwearPairsPerPerson`, `candleKgPerPerson`）はすべて **「Tier 0（中世 c.1300）基準値」** と定義する。

実効値の算出式（`livestockBodyPolicy.ts` に一本化）：

```ts
const isFixed = settings.livestockEraScaling === "fixed";
const floorTier = isFixed ? 0 : resolveFloorTier(world.options?.historicalPeriod, settings.livestockEraFloor);
const progress = isFixed ? 0 : resolveEffectiveLivestockProgress(stateId, marketId, floorTier);

const tier = interpolateLivestockTierProfile(progress);   // 家畜体格・歩留まり・獣脂・牧草（0..3）
const eraDemand = getEraHouseholdByproductDemand(floorTier); // 履物・蝋燭需要（開始時代下限のみ、型で分離）
const base = LIVESTOCK_TIER_PROFILES[0];                  // Tier 0 基準
const baseDemand = ERA_HOUSEHOLD_BYPRODUCT_DEMAND[0];

// 生体重: ユーザー基準値 × (現在Tier生体重 / Tier0基準生体重)
liveWeightKg[species] = settingsWeight(species) * (tier.liveWeightKg[species] / base.liveWeightKg[species]);

// 枝肉・可食肉: 実効生体重 × 現在Tierの枝肉歩留まり × 可食歩留まり
carcassKg[species]    = liveWeightKg[species] * tier.dressingShare[species];
edibleMeatKg[species] = carcassKg[species] * tier.edibleCarcassShare[species];

// 豚: fixed / Tier 0 時は現行 20.5 kg を維持、hybrid 上位 Tier で成長
edibleMeatKg.Pig = tier.pigEdibleMeatKg;

// 獣脂率: ユーザー基準値 × (現在Tier獣脂率 / Tier0基準獣脂率)、物理上限 0.06 でクランプ
tallowShare = Math.min(0.06, Math.max(0, settings.tallowLiveWeightShare) * (tier.tallowShare / base.tallowShare));

// 需要（履物・蝋燭）: 開始時代下限（ERA_HOUSEHOLD_BYPRODUCT_DEMAND）のみに連動（畜産研究では変わらない）
footwearPairs = settings.footwearPairsPerPerson * (eraDemand.footwearPairsPerPerson / baseDemand.footwearPairsPerPerson);
candleKg      = settings.candleKgPerPerson * (eraDemand.candleKgPerPerson / baseDemand.candleKgPerPerson);
```

#### 全ケースでの検算（二重適用ゼロ・互換性確認）

| ケース | `historicalPeriod` | プリセット / 設定 | 開始時 `progress` | 実効 牛 / 羊 (kg) | 実効獣脂率 | 実効 靴 / 蝋燭 | 判定 |
| --- | --- | --- | :---: | :---: | :---: | :---: | --- |
| 1300 年校正地図（開始〜25か月） | `highMedieval` | `england_1300` (`hybrid`, `byPeriod`) | `0.0` | `177 / 20` | `0.029` | `1.0 / 1.0` | 完全一致 |
| 1300 年地図で四輪作普及後（約25年） | `highMedieval` | `england_1300` (`fourCourse = diffused`) | `1.0` | `260 / 28` | `0.038` | `1.0 / 1.0` | 体格・脂のみ自然成長 |
| 標準近世地図 | `ageOfExploration` | `standard` (`hybrid`, `byPeriod`) | `1.0` | `260 / 28` | `0.038` | `2.0 / 2.0` | 二重適用なし |
| 中世地図に近世プリセット適用 | `highMedieval` | `england_1600` (`hybrid`, `earlyModern`) | `1.0` | `260 / 28` | `0.038` | `2.0 / 2.0` | 二重適用なし |
| 近世地図に近世プリセット適用 | `ageOfExploration` | `england_1600` (`hybrid`, `earlyModern`) | `1.0` | `260 / 28` | `0.038` | `2.0 / 2.0` | 二重適用なし |
| 前工業化期地図 | `preIndustrialEra` | `standard` (`hybrid`, `byPeriod`) | `2.0` | `380 / 42` | `0.048` | `2.0 / 2.6` | 18 世紀基準 |
| 既存単体テスト（未設定時代） | `undefined` | 任意手動値（例: `sheep=40`） | `0.0` | `177 / 40` | `0.029` | `1.0 / 1.0` | 既存テスト維持 |
| 固定実験・丸い数フィクスチャ | 任意 | `livestockEraScaling: "fixed"` | `0.0` | 設定値そのまま | 設定値そのまま | 設定値そのまま | 完全制御可能（豚も 20.5 kg 維持） |

### 5.3 `ECONOMY_PRESETS`（`src/simulation/economyPresets.ts`）の拡張

既存の 3 プリセット（`standard`, `england_1300`, `closed_market`）に加え、1500〜1600 年代基準の **`england_1600`** を追加する。

- `standard`: `livestockEraScaling: "hybrid"`, `livestockEraFloor: "byPeriod"`, `sheepPerRuralPerson: 1.3`, 体重・獣脂・需要は Tier 0 基準値（地図の `historicalPeriod` に自動追随）。
- `england_1300`: `livestockEraScaling: "hybrid"`, `livestockEraFloor: "byPeriod"`, `sheepPerRuralPerson: 2.8`, 体重・獣脂・需要は Tier 0 基準値。
- `england_1600`（新設）: `livestockEraScaling: "hybrid"`, `livestockEraFloor: "earlyModern"`, `sheepPerRuralPerson: 2.5`（モデル仮値、実測で調整）, 体重・獣脂・需要は Tier 0 基準値のまま保持し、`livestockEraFloor: "earlyModern"` により開始時から Tier 1（牛 260 kg・羊 28 kg・獣脂率 0.038・靴 2 足・蝋燭 2.0 kg）を適用（二重適用ゼロ）。
- `closed_market`: `livestockEraScaling: "hybrid"`, `livestockEraFloor: "byPeriod"`, `sheepPerRuralPerson: 1.3`, 輸出オフ。

> [!NOTE]
> `detectEconomyPreset()` は `ECONOMY_PRESETS[id].settings` の全キー一致で判定するため、各プリセットに `livestockEraScaling` と `livestockEraFloor` を明示的に含める。

---

## 6. 牧草・冬飼料供給との同時連動（必須チェック §4.3）

家畜の生体重が Tier 0 → 1 → 2 → 3 で増加する際、飼料供給側を据え置くと牧草地上限・冬干草不足で頭数が崩壊する。以下の 3 経路を同一ポリシーで連動させる。なお、本節の倍率・収量・配分定数はいずれも **モデル仮値（calibration TBD）** として明示管理し、検証計測で調整する。

### 6.1 改良牧草地の乾物収量倍率（`getPastureGrowth` 拡張）

[livestockFeedPolicy.ts](../../../src/extensions/economy/generators/livestockFeedPolicy.ts) の `PASTURE_ANNUAL_DM_KG_PER_HECTARE = 1500` を Tier 0 基準とし、`effectiveProgress` に応じた牧草地改良倍率 `pastureYieldMultiplier(progress)`（モデル仮値）を乗じる。

| Tier | `pastureYieldMultiplier`（仮値） | 温帯満額収量 (`kg DM/ha`) | 利用可能 (`×0.8`) | 牛 1 頭必要牧草 (ha) | 羊 1 頭必要牧草 (ha) | 歴史的背景 |
| :---: | ---: | ---: | ---: | ---: | ---: | --- |
| **0** | **`1.00×`** | 1,500 | 1,200 | `1.35 ha` | `0.152 ha` | 中世粗放牧草・共有地・荒蕪地（現行値完全維持） |
| **1** | **`1.45×`** | 2,175 | 1,740 | `1.36 ha` | `0.147 ha` | 囲い込み牧草地・水引き草地（water meadows）・クローバー混播 |
| **2** | **`2.10×`** | 3,150 | 2,520 | `1.38 ha` | `0.152 ha` | 18 世紀農業革命の人工草地・排水改良・豊富な堆肥還元 |
| **3** | **`2.85×`** | 4,275 | 3,420 | `1.34 ha` | `0.147 ha` | 近代の化学施肥草地（市場の施肥ストック実績連動） |

どの Tier においても 1 頭あたり必要牧草面積（牛 1.34〜1.38 ha、羊 0.147〜0.152 ha）がほぼ一定に保たれるため、家畜が大型化しても既存牧草地の収容頭数が急減せず、面積あたり食肉・獣脂・羊毛生産性が向上する。

### 6.2 耕地内輪作飼料（`floweringForageArea` の直接接続と冬根菜の分離）

[agriculturalLandUse.ts](../../../src/extensions/economy/generators/agriculturalLandUse.ts) は既に `fourCourseRotation` と窒素肥料に応じた実効作付割合 `calculateEffectiveSownShareFromFactors(fourCourse, nitrogen)`（最大 `0.92`、四輪作単体で `0.67 → 0.77`）および耕地内クローバー区画面積 `floweringForageArea[cellId]`（`= currentArea * FOUR_COURSE_CLOVER_LEY_SHARE (0.25) * fourCourseRotation * cloverSuitability`）を算出している。[husbandry.ts](../../../src/extensions/economy/generators/husbandry.ts) は農地モデルと同一の `effectiveSownShare` を共有し、非作付耕地 `nonSownHa = cultivatedHa * (1 - effectiveSownShare)` の内枠にクローバー・冬根菜・裸地休閑を収めることで、穀物作付と飼料コースの耕地二重計上（合計 > 100%）を防ぐ。

1. **耕地内面積の配分（`getArableForageAreas`）**:
   ```ts
   const effectiveSownShare = calculateEffectiveSownShareFromFactors(fourCourse, nitrogen);
   const nonSownHa = Math.max(0, cultivatedHa * (1 - effectiveSownShare));
   const rawLeyHa = Math.min(cultivatedHa, Math.max(0, getFloweringForageArea()[cellId] ?? 0));
   const rawRootHa = rawLeyHa * (FOUR_COURSE_ROOT_AREA_SHARE / FOUR_COURSE_CLOVER_LEY_SHARE);
   const requested = rawLeyHa + rawRootHa;
   const scale = requested > nonSownHa && requested > 0 ? nonSownHa / requested : 1;
   const leyHa = rawLeyHa * scale;
   const rootHa = rawRootHa * scale;
   const bareFallowHa = Math.max(0, nonSownHa - leyHa - rootHa);
   ```
   - `fourCourse = 0, nitrogen = 0`（Tier 0・四輪作未導入）では `effectiveSownShare = 0.67`・`leyHa = rootHa = 0`・`bareFallowHa = 0.33 * cultivatedHa` となり、既存計算とビットレベルで一致する。
   - `fourCourse = 1`（diffused）では `effectiveSownShare = 0.77`・`nonSownHa = 0.23 * cultivatedHa` となり、クローバーと冬根菜は `2:1` 比率のまま非作付枠 `23%` 内に収まり、穀物＋クローバー＋冬根菜＋裸地休閑の合計が常に厳密に `100%` を保つ。
2. **裸地休閑放牧（従来どおり、乾燥地・寒冷地は自然牧草以下でクランプ）**:
   ```ts
   const bareFallowDmKg = bareFallowHa * Math.min(FALLOW_GRAZING_DM_KG_PER_HA, pastureKgPerHa);
   ```
3. **クローバー牧草コース（夏季放牧・採草向け）**:
   - 栽培牧草は自然粗放牧草を上回る収量を持つため、`Math.min(..., pastureKgPerHa)` で頭打ちにせず気温成長係数 `climateFactor = getBasePastureGrowth(world, cellId).annualKgPerHa / PASTURE_ANNUAL_DM_KG_PER_HECTARE` でスケールする：
     ```ts
     const cloverDmKg = leyHa * CLOVER_LEY_DM_KG_PER_HA * climateFactor;
     ```
     （`CLOVER_LEY_DM_KG_PER_HA = 2400` kg DM/ha、モデル仮値）。
   - `getGrazedFallowPastureEquivalentHectares` は `(bareFallowDmKg + cloverDmKg) / pastureKgPerHa` を返す。
4. **冬季根菜飼料コース（蕪・ビート等）**:
   - 牧草の月別配分を人工的に平準化するのではなく、四輪作導入に伴う **耕地内の独立した冬根菜コース**（`rootHa`）から得られる追加の冬飼料（`arableWinterFodderKg`）として分離計算する：
     ```ts
     const arableWinterFodderKg = rootHa * TURNIP_WINTER_DM_KG_PER_HA * climateFactor;
     ```
     （`TURNIP_WINTER_DM_KG_PER_HA = 3200` kg DM/ha、モデル仮値）。
   - `calculateLivestockHayPlan` および月次給餌（`livestockFeed.ts`）において、`arableWinterFodderKg` は **草の成長量が月次必要量を下回る月（冬ギャップ月）の不足量へ比例配分して直接充当** する（干草の乾燥ロス 15%・貯蔵ロスを経由せず、まず冬根菜で冬ギャップを埋め、残りのギャップだけを夏草の干草で補う）。
   - これにより、耕地の二重計上や牧草収量倍率（牧草地側）との重複を避けつつ、物理的に素直な冬飼料ボトルネック解消を実現できる。

### 6.3 高密度草地での干草刈り労働効率

牧草地収量が $M = \text{pastureYieldMultiplier}$ 倍になると、1 t DM の干草を得るための刈り取り面積は $1/M$ に減る一方、反転・積込・運搬の作業量は質量に比例して残る。面積比例作業と質量比例作業を 50% ずつと置く線形モデル（モデル仮値）を採用する：

$$\text{effectiveHayWorkDaysPerTonneDm} = \text{HAY\_WORK\_DAYS\_PER\_TONNE\_DM} \times \left(\frac{0.5}{M} + 0.5\right)$$

- $M = 1.00$（Tier 0）: `3.00` 人日/t DM（現行維持）
- $M = 1.45$（Tier 1）: `2.53` 人日/t DM
- $M = 2.10$（Tier 2）: `2.21` 人日/t DM
- $M = 2.85$（Tier 3）: `2.03` 人日/t DM

冬根菜による干草必要量の圧縮（§6.2）と相まって、家畜大型化時に農村労働力が干草刈りだけで枯渇するのを防ぐ。

---

## 7. 既存モジュールへの接続仕様

### 7.1 屠畜（`src/extensions/economy/generators/slaughter.ts`）

- 固定定数 `LIVE_KG_PER_HEAD`・`MEAT_KG_PER_HEAD` を廃止する。
- `settleSlaughter()` の市場ループ内で所属国家と市場 ID を取得：
  ```ts
  const stateId = getWorldContext().pack.burgs?.[market.centerBurgId]?.state ?? 0;
  const profile = getLivestockBodyProfile(animal.name, stateId, market.i);
  ```
- 各家畜 `animal.name` について：
  - 獣脂: `tallowKg = profile.liveWeightKg * profile.tallowLiveWeightShare`（豚は `0`）。
  - 可食肉: `meatKg += heads * profile.edibleMeatKg * carcass`（`carcass` は既存の `leanFactors`）。
  - 皮革: **現行の `LEATHER_HEADS_PER_ROLL = { Cattle: 1 }` を維持する**（牛皮面積換算は Phase 1 に含めない。近世での靴 2 足化に伴う不足見立ては [leather-uses.md](../leather-uses.md) §4.4 の「羊・山羊・子牛皮の未計上」と整合させる）。
- 農家の獣脂自家留保 `getFarmTallowNeed()`（羊の疥癬塗り薬・馬の荷車油）は現行どおり頭数ベースで維持する（役牛・水車分および農村自家ディップ蝋燭は Phase 2 で扱う）。

### 7.2 牧畜食料カロリー（`herdDiet.ts`）・冬季屠畜（`winterSlaughter.ts`）・飼料損失評価（`livestockFeed.ts`）

- `herdDiet.ts`:
  - `getHerdFoodKcal(herds, meatKept, stateId = 0, marketId?: number)` に任意引数を追加し、可食肉 kg を `getLivestockBodyProfile(species, stateId, marketId).edibleMeatKg` から取得する。
  - `calculateHerdDietShare()` 内でセルごとの `stateId = cells.state?.[cellId] ?? 0` および `marketId = marketCellColumn[cellId]` を渡す。
- `livestockFeed.ts`:
  - `getUnfedValuePerKg()` の可食肉評価も `getLivestockBodyProfile(name, stateId, market.i).edibleMeatKg` を使う。
- `winterSlaughter.ts`:
  - 実験的冬季屠畜モードでも `getLivestockBodyProfile(species, stateId, marketId)` の枝肉・赤身・可食脂を使う。

### 7.3 飼料必要量・牧草計算（`livestockFeedPolicy.ts` / `husbandry.ts` / `livestockFeed.ts` / `livestockFeedState.ts` / `ruralOccupationAllocation.ts`）

- `getAnnualFeedDmKgPerHead(stateId = 0, marketId?: number)`:
  - 引数省略時は `stateId = 0`（開始時代下限のみ）として後方互換を維持。
  - セル単位の呼び出し元は `stateId = world.pack.cells.state?.[cellId] ?? 0` と所属 `marketId` を渡す。
- `getPastureGrowth(world, cellId)`:
  - `cellId` の `effectiveProgress` に応じた `pastureYieldMultiplier` を反映した `{ annualKgPerHa, weights }` を返す（月次重み `weights` は気候そのままを維持し、冬根菜は §6.2 の `arableWinterFodderKg` として別口で扱う）。
- `calculateLivestockHayPlan(annualNeedKg, annualForageKg, growthWeights, arableWinterFodderKg = 0)`:
  - 任意の `arableWinterFodderKg` を受け取り、冬ギャップ月の不足へ比例充当した後に残るギャップから干草収穫計画・備蓄計画を算出する（省略時 0 で既存呼び出しと完全互換）。

### 7.4 羊毛（`woolProductionPolicy.ts` / `woolProduction.ts`）と履物・蝋燭需要（`footwearDemand.ts`）

- **羊毛**: `getSheepAnnualWoolKg(period, stateId, marketId)` を追加し、`adult = Math.max(ADULT_FLEECE_KG[period], tierFleeceKg(effectiveProgress))`（Tier アンカー `0.70 / 0.85 / 1.30 / 2.00`）を返す。全開始時代で既存の `ADULT_FLEECE_KG` と厳密一致しつつ、長期プレイで研究連動上昇する。
- **履物・獣脂蝋燭**: `footwearDemand.ts` は `livestockBodyPolicy.ts` の時代別実効値（`resolvedFloorTier` のみ連動、研究非連動）を参照する。

---

## 8. キャッシュと性能設計

1. **国家・市場別キャッシュ無効化とゼロ文字列割当設計**:
   - `livestockBodyPolicy.ts` は `{ settingsRef, historicalPeriod, policyEpoch, economySliceRef }` の参照・整数比較で鮮度を判定し、変更時に単調増加整数 `cacheVersion`（`getLivestockPolicyVersion()`）をインクリメントして `Map<number, ...>` をクリアする。
   - 同一設定・同一時代で別地図を読み込んだ際も `economySliceRef` の切り替わりと `simulation.ts` の地図リセット・unregister・`economy.initialization` での明示的 `invalidateLivestockBodyPolicyCache()` 呼び出しの両面で即時無効化される。
   - 国家×市場キャッシュおよび `getAnnualFeedDmKgPerHead` のキーは文字列テンプレートではなく整数複合キー `stateId * 65536 + (marketId ?? 0)` を用い、市場の施肥ストック参照も `marketByIdCache` による O(1) 参照とする。
2. **`getLivestockHayPlan` / `getSharedSheep` のキャッシュ**:
   - `getLivestockHayPlan` のメモ化キーに `arableWinterFodderKg` を追加する。
   - `getSharedSheep`（`husbandry.ts`）のキャッシュキーに整数 `getLivestockPolicyVersion()` を含める。
3. **セーブデータ互換性**:
   - 経済スライスに追加する `livestockProgressByState?: Record<number, number>` はオプショナルフィールドとする。旧セーブ読み込み時に未定義であれば `Math.min(2, resolvedFloorTier)` で遅延初期化されるため、既存 `.fmg` ファイルと完全互換。

---

## 9. 実装ステップと検証計画

### 9.1 実装ステップ（Phase 1）

| Step | 内容 | 主な対象ファイル |
| --- | --- | --- |
| **Step 1** | 純粋ポリシーと技術ノードの追加（`livestockHusbandryPolicy.ts`、`fourCourseRotation` 待機年数、`selectiveLivestockBreeding`、`getStateLivestockTechTarget`、`hostCore.ts` re-export） | `src/utils/livestockHusbandryPolicy.ts`, `src/generators/technologyDefinitions.ts`, `src/generators/technologyProgress.ts`, `src/extensions/hostCore.ts` |
| **Step 2** | `MarketSettings` 拡張（`livestockEraScaling`, `livestockEraFloor`）、`ECONOMY_PRESETS` 拡張（`england_1600` 追加）、UI・i18n（ja/en）、`ROUND_FEED_TEST_SETTINGS` 互換対応 | `src/simulation/marketSettings.ts`, `src/simulation/economyPresets.ts`, `src/ui/components/tabs/options/SimulationSettingsTab.tsx`, `src/i18n/locales/{ja,en}.json`, `src/extensions/economy/generators/livestockFeedTestSettings.ts` |
| **Step 3** | 統合ポリシー `livestockBodyPolicy.ts`（世代交代平滑化・施肥ストック統合・キャッシュ）の実装と、屠畜・可食肉（`slaughter.ts`, `herdDiet.ts`, `winterSlaughter.ts`, `livestockFeed.ts`）の一本化 | `src/extensions/economy/generators/livestockBodyPolicy.ts`, `slaughter.ts`, `herdDiet.ts`, `winterSlaughter.ts`, `livestockFeed.ts`, 経済スライス/年次ティック接続 |
| **Step 4** | 牧草・冬根菜飼料連動（`livestockFeedPolicy.ts`, `husbandry.ts`, `livestockFeedState.ts`, `ruralOccupationAllocation.ts`）と羊毛・時代別需要連動（`woolProductionPolicy.ts`, `woolProduction.ts`, `footwearDemand.ts`） | 左記各ファイル |
| **Step 5** | 単体テスト追加・既存テスト通過確認・25 か月計測検証・結果に基づく [settled-questions.md](../settled-questions.md)（羊毛・獣脂行）の更新 | 関連 `*.test.ts` + 25 か月計測スクリプト + `docs/plan/settled-questions.md` |

### 9.2 検証計画

#### A. 単体テスト（`npx vitest run`）
- `src/utils/livestockHusbandryPolicy.test.ts`（新設）：全 `HistoricalPeriod` の下限、線形補間の単調性・境界値、全 Tier の 1 頭必要牧草面積の安定性。
- `src/generators/technologyProgress.test.ts`：`fourCourseRotation` の待機年数、`selectiveLivestockBreeding` の前提・段階進展、`getStateLivestockTechTarget` の `diffusion` 連動。
- `src/simulation/economyPresets.test.ts`：`england_1600` の適用・検出、二重適用なし確認。
- `src/extensions/economy/generators/{livestockBodyPolicy,slaughter,herdDiet,livestockFeedPolicy,husbandry,livestockFeed,woolProduction,footwearDemand}.test.ts`：
  - Tier 0（1300 年）での獣脂・可食肉が牛 `177 kg`・羊 `20 kg` に一致すること。
  - 技術が `adopted` に達しても世代交代レート上限により 1 年で急変せず、複数年かけて滑らかに追従すること。
  - Tier 2→3 が化学肥料の技術フラグだけでは動かず、`Market.fertilizerStock` / `nitrogenFertilizerStock` の蓄積に応じてのみ上がること。
  - `floweringForageArea` のクローバー分と冬根菜分が頭打ち・二重計上なく冬ギャップを減らすこと。
  - 履物・蝋燭需要が開始時代下限にのみ連動し、畜産研究では変動しないこと。
  - `livestockEraScaling: "fixed"` で時代・技術に依存せず設定値固定（豚 20.5 kg 含む）となること。

#### B. 実地図 25 か月計測（1300 年基準＋近世基準の比較）
- 対象地図: `s2201-k2.8-opt2/world-2201.fmg`、`s2203-k2.8-opt2/world-2203.fmg`（`historicalPeriod: "highMedieval"`, 25 か月、`woolExport: "barterAndCoin"`, `byproductExport: "staple"`）。
- 事前ベースライン（Step 2 完了時点、Step 3 着手前）: `fourCourseRotation` 待機年数追加単体で `world-2201` / `world-2203` を 25 か月計測し、穀物・食料・羊毛の基準値変動を Step 3〜4 の効果と切り分けて記録する。
- 確認項目と合格目安：
  1. **1300 年基準（`england_1300` / Tier 0）**:
     - **25 か月計測終了時に全国家の `fourCourseRotation` が `locked`/`known` に留まり、`effectiveProgress = 0.00` を維持していること**。
     - 獣脂の年間市場供給が `131k → ~89k 樽` へ適正化し、腐敗廃棄（現状 31〜48%）が大幅減少、価格比（`P/V`）が現状 `0.27〜0.30` から **`0.6〜1.0` 帯** へ回復すること。
     - 可食肉減少（牛 `109.8 → 71.8 kg`、羊 `10.66 → 7.49 kg`）による `herdDietShare`・町の食べ物充足率（現状 87〜90%）・肉販売額の変動を定量記録し、町の食料充足が大きく悪化しないこと。
     - 羊・牛の頭数、冬の飼料充足率（`1.000` 維持）、羊毛輸出・価格比が 1300 年校正を壊さないこと。
  2. **近世基準（`england_1600` / Tier 1）および長期技術進展プローブ**:
     - `england_1600` 適用時に牛 `260 kg`・羊 `28 kg`・獣脂率 `0.038`・靴 `2 足`・蝋燭 `2.0 kg` で稼働し、牧草収量倍率（`1.45×`）＋輪作飼料により家畜頭数が崩壊せず、冬飼料充足率が維持されること。
     - 牛の乳量固定・馬の牽引力固定の状態で大型化に伴う飼料コスト（購入干草・燕麦、牧草配分）が乳製品供給・耕作労働・農家収支へ過大な圧迫を与えないこと。
     - 複数年シミュレーションで国家の `fourCourseRotation` が `demonstrated` → `adopted` → `diffused` へ進んだ際、世代交代レート上限により飢餓スパイクや頭数クラッシュを起こさず滑らかに Tier 1 へ移行すること。

---

## 10. 未確定事項・将来拡張

1. **近世以降の皮革供給不足への対応（[leather-uses.md](../leather-uses.md) §4.4 との整合）**:
   - Phase 1 では牛 1 頭 = 革 1 ロールを維持する。`england_1600`（靴 2 足/人・年）で皮革が不足する場合、史料どおり羊・山羊・子牛皮の産出追加を採るか、大型牛皮の面積換算 $(W_{\text{cattle}} / 177)^{2/3}$ を併用するかは、Phase 1・2 の計測後に判断する。
2. **乳量（`dairyProductionPolicy.ts`）および役馬牽引力の時代連動**:
   - Phase 1 では 1300 年チーズ需給校正（[dairy-demand.md](../dairy-demand.md)）への波及を抑えるため乳量は現行固定（牛 500 L / 山羊 150 L / 羊 75 L）、馬の牽引力も現行固定とする。近世・近代での乳量増産・重輓馬の牽引効率向上は Phase 1 検証後の独立タスクとして切り分ける。
3. **1300 年での可食肉減少（−30〜35%）の波及**:
   - 現行の `herdDiet.ts` と `slaughter.ts` は 18 世紀スコットランド基準の可食肉を 1300 年地図でも使っていたため、Tier 0 統一で肉供給は約 0.67 倍になる。25 か月計測で湿潤地域の `herdDietShare` や町の肉購入・家計籠（肉魚区分）への影響を確認し、必要であれば `URBAN_MEAT_KG_PER_PERSON_YEAR` や屠畜率（`HERD_MEAT_OFFTAKE.share`）との整合を点検する。
4. **豚の時代別可食肉量・飼料調整定数および蕪の中耕労働（未接続）**:
   - Tier 1〜3 の豚可食肉（`25 / 35 / 48 kg`）および §6 の飼料・労働調整値（`pastureYieldMultiplier`, `CLOVER_LEY_DM_KG_PER_HA`, `TURNIP_WINTER_DM_KG_PER_HA`, `LIVESTOCK_MAX_ANNUAL_PROGRESS_GAIN`, 干草労働の面積/質量 50:50 比率）はいずれもモデル仮値であり、必要に応じて史料確認・Simulation settings 化を検討する。
   - 蕪（冬根菜コース）の中耕・収穫労働は Phase 1 では**未接続**（追加労働ゼロ・無償供給扱い）。史実の蕪中耕は労働集約的であるため、四輪作時代の農村労働バランスを精密化する際に `agriculturalLandUse.ts` の `FOUR_COURSE_LABOR_SAVINGS_MAX` とあわせて再検討する。
5. **Phase 2（下流ボトルネック解消・史料用途追加）との接続**:
   - Phase 1 で獣脂の供給過大（+43%）を解消した後の残余剰・未充足状況を確認したうえで、[goods-balance-and-byproduct-audit.md](goods-balance-and-byproduct-audit.md) §5 Phase 2（農村の自家製ディップ蝋燭、町の資金制約による靴・革の品・蝋燭の未充足解消、造船グリージング・縮絨石鹸・役牛/水車潤滑・農耕牛馬具・鞴）へ進む。

---

## 11. 計測記録

### 11.1 Step 2 ベースライン（`fourCourseRotation` 待機年数追加単体の影響切り分け、2026-12-01）

Step 3（体重・歩留まりの一本化）に入る前に、`fourCourseRotation` への待機年数追加（`{ demonstrated: 5, adopted: 10 }`）単体の影響を、直前の `barterAndCoinV2` 計測と同一条件（`world-2201.fmg` / `world-2203.fmg`, `historicalPeriod: "highMedieval"`, 25 か月, `harvestVariability: 0`, `sheepPerRuralPerson: 2.8`, `sheepTargetRange: "province"`, `horsePastureFeedShare: 0.6`, `woolExport: "barterAndCoin"`, `byproductExport: "staple"`）で比較した。

| 指標（24 か月目 / 2 年目計） | 2201 (`barterAndCoinV2` → Step 2) | 2203 (`barterAndCoinV2` → Step 2) |
| --- | ---: | ---: |
| 牛（百万頭） | `4.05 → 4.18` (+3.14%) | `4.14 → 4.27` (+3.25%) |
| 羊（百万頭） | `23.08 → 23.21` (+0.56%) | `23.66 → 23.79` (+0.52%) |
| 馬（百万頭） | `1.20 → 1.23` (+2.53%) | `1.21 → 1.24` (+2.63%) |
| 冬飼料充足率 / 不足セル数 | `1.000 / 2` → `1.000 / 2` | `1.000 / 0` → `1.000 / 0` |
| 4 穀物収穫（小麦+大麦+燕麦+ライ麦） | `717.7k → 703.6k` (−1.97%) | `643.6k → 651.8k` (+1.28%) |
| 4 穀物直接消費 (`usedAsIs`) | `496.7k → 500.1k` (+0.69%) | `430.8k → 430.9k` (+0.03%) |
| 羊毛供給 / 輸出 / 価格比 (`P/V`) | `7,161 → 7,182` / `4,081 → 4,013` / `0.61 → 0.59` | `7,342 → 7,359` / `4,119 → 4,128` / `0.66 → 0.65` |
| **獣脂供給 / 腐敗 / 価格比 (`P/V`)** | **`130.9k → 123.4k` (−5.8%)** / `40.6k → 37.3k` / `0.30 → 0.32` | **`133.3k → 125.5k` (−5.9%)** / `63.7k → 59.8k` / `0.27 → 0.28` |
| **皮革供給 / 腐敗 / 価格比 (`P/V`)** | **`1,159k → 1,059k` (−8.6%)** / `191k → 168k` / `0.63 → 0.75` | **`1,187k → 1,081k` (−8.9%)** / `274k → 244k` / `0.56 → 0.63` |
| 肉供給 | `496.0k → 470.6k` (−5.1%) | `505.8k → 479.4k` (−5.2%) |
| 商品付加価値 (`goodsVA`) | `396.3k → 409.3k` (+3.28%) | `392.1k → 402.0k` (+2.53%) |
| 金庫 0 の町比率 (`emptyTownShare`, m25) | `6.64% → 8.97%` | `5.01% → 5.34%` |

- **確認されたメカニズム**: 従来は 1300 年地図でも 1 年目に `fourCourseRotation` が発火した国家で耕地面積が縮み、耕地比例の役牛・馬の目標減少による余剰屠畜が発生していた。待機年数の追加で 25 か月間が純粋な 1300 年水準（四輪作なし）に保たれたことで、役牛・馬の余剰屠畜が消えて牛 +3.1〜3.3%・馬 +2.5〜2.6% となり、屠畜副産物の 2 年目供給が獣脂 −5.8〜5.9%・皮革 −8.6〜8.9%・肉 −5.1〜5.2% だけ減少した。穀物消費・冬飼料充足・羊毛校正は維持されている。
- 以後、Step 3〜4 の効果はこの Step 2 ベースラインと比較して評価する。
- 全量出力（Git 管理外 `docs/analytics/raw/livestock-hybrid-20261201/`）の SHA-256:
  - `basket-2201-step2-baseline.json`: `5cd4c05a4064a785ee2e9b3a476f4f29f17cf971fc536033f6d9e3e5baed5b5a`
  - `basket-2203-step2-baseline.json`: `95ad427bf35c9d14bf56dedddd526ae0bd952e1bc81f1a45a71c4508d71954ba`

### 11.2 Step 4 検証（1300 年基準 / Tier 0、Step 2 ベースラインとの比較、2026-12-01）

| 指標（24 か月目 / 2 年目計） | 2201 (Step 2 → Step 4 Tier 0) | 2203 (Step 2 → Step 4 Tier 0) |
| --- | ---: | ---: |
| 牛 / 羊 / 馬（百万頭） | `4.18 / 23.21 / 1.23`（差 `+0.00%`） | `4.27 / 23.79 / 1.24`（差 `+0.00%`） |
| 冬飼料充足率 / 不足セル数 | `1.000 / 2` → `1.000 / 2` | `1.000 / 0` → `1.000 / 0` |
| 主食供給 (`staple25`) | `241.1k → 240.7k` (−0.14%) | `248.0k → 248.5k` (+0.19%) |
| 羊毛供給 / 輸出 / 価格比 (`P/V`) | `7,182 → 7,183` / `4,013 → 4,105` / `0.59 → 0.63` | `7,359 → 7,359` / `4,128 → 4,131` / `0.65 → 0.63` |
| **獣脂供給（需要 79.8k / 80.8k）** | **`123.4k → 84.9k` (−31.2%)** | **`125.5k → 86.1k` (−31.3%)** |
| **獣脂 加工消費 / 腐敗廃棄 (`lost`)** | `44.4k → 41.9k` / **`37.3k → 17.0k` (−54.4%)** | `35.4k → 33.9k` / **`59.8k → 30.7k` (−48.7%)** |
| **獣脂 市場在庫 (m24) / 価格比 (`P/V`)** | `76.8k → 54.0k` / **`0.32 → 0.485`** | `86.2k → 61.0k` / **`0.28 → 0.390`** |
| 皮革供給 / 腐敗 / 価格比 (`P/V`) | `1,059k → 1,059k` / `168k → 182k` / `0.75 → 0.69` | `1,081k → 1,081k` / `244k → 258k` / `0.63 → 0.56` |
| 肉供給 / 肉価格比 (`P/V`) | `470.6k → 328.2k` (−30.3%) / `1.000 → 1.000` | `479.4k → 333.7k` (−30.4%) / `1.000 → 1.000` |
| 都市の肉購入額（購入充足率 / 販売比率） | `124.9k → 124.5k` (`96.7% → 96.4%` / `10.6% → 15.2%`) | `115.6k → 115.5k` (`99.5% → 99.4%` / `9.6% → 13.8%`) |
| 都市主食充足率 (`urbanFood`, 2 年目) | `98.42% → 98.35%` | `99.09% → 99.06%` |
| `herdDietShare`（2201: 全セル平均 / 正値平均 / p50） | `0.0600 → 0.0599` / `0.1102 → 0.1101` / `0.0919 → 0.0919` | （2203 セーブ基準: `0.0590 / 0.1104 / 0.0919`） |
| チーズ供給 / 価格比 (`P/V`) | `76.3k → 76.3k` (+0.0%) / `1.06 → 1.05` | `77.2k → 77.2k` (−0.0%) / `1.11 → 1.12` |
| 商品付加価値 (`goodsVA`) | `409.3k → 376.9k` (−7.91%) | `402.0k → 368.0k` (−8.46%) |

- **評価**:
  1. 1300 年基準の家畜頭数・牧草・冬飼料・羊毛・チーズ・主食は 0% 差で完全に維持された。
  2. 獣脂の市場供給（`84.9k / 86.1k`）は既存需要（`79.8k / 80.8k`）とほぼ均衡（供給 ≒ 需要 × 1.06）し、腐敗廃棄は両地図で約半減（−49〜−54%）、価格比も `0.32 → 0.485` / `0.28 → 0.390` へ**改善（ただし監査目標帯 `0.6〜1.0` は未達）**した。
  3. 依然として価格比が目標帯 `0.6` に届かず 17k〜31k 樽の腐敗が残る原因は供給側ではなく、`Tallow Candles` の生産が需要の 32〜41%（`31.0k / 75.5k`, `24.7k / 77.0k`）で資金制約により止まっている下流ボトルネックにある。これは予定どおり Phase 2（農村の自家製ディップ蝋燭および下流資金制約の解消）で対処する。
  4. 可食肉供給は −30.3〜−30.4% となったが、総供給は都市の年間肉需要（2201: `25.8M kg`, 2203: `23.2M kg`）を依然大きく上回っているため、**都市の肉購入充足率は `96.7% → 96.4%` / `99.5% → 99.4%` とほぼ不変**であり、減少分は農村の自家消費余剰（販売比率 `10.6% → 15.2%` / `9.6% → 13.8%`）が吸収した。肉価格比（在庫を持たず物価水準連動のため `1.000` 固定）、都市主食充足率（`98.4%` / `99.1%`）、および乳カロリーが支配的な `herdDietShare`（`0.0600 → 0.0599`）にも悪化は生じなかった。

### 11.3 Step 4 検証（近世基準 `england_1600` / Tier 1、`world-2201`、2026-12-01）

`world-2201.fmg`（`highMedieval` 生成セーブ、`fourCourseRotation: locked`）に対し `livestockEraFloor: "earlyModern"`, `sheepPerRuralPerson: 2.5`（Tier 1: 牛 260 kg・羊 28 kg・獣脂率 0.038・成羊羊毛 0.85 kg・靴 2 足・蝋燭 2.0 kg・牧草倍率 1.45×）を適用して 25 か月計測した。

| 指標（24 か月目 / 2 年目計） | 2201 Tier 0 → `england_1600` (Tier 1) | 備考 |
| --- | ---: | --- |
| 牛 / 羊 / 馬（百万頭） | `4.18 → 3.75` (−10.2%) / `23.21 → 20.80` (−10.4%) / `1.23 → 1.11` (−10.3%) | 下記注記（冬セーブへの即時段差適用による初冬一回限りの lean cull） |
| 牧草地 (`pastureKeptHa`) / 牧夫 (`herdersAssigned`) | `11.54M → 11.33M` (−1.8%) / `366k → 361k` (−1.5%) | 牧草倍率 1.45× と干草労働効率補正により土地・労働破綻なし |
| 冬飼料充足率 / 不足セル数 | `1.000 / 2` → **`1.000 / 0`** | 2 年目は全セル充足 |
| 羊毛供給 / 輸出 / 価格比 (`P/V`) | `7,183 → 7,561` (+5.3%) / `4,105 → 4,693` (+14.3%) / `0.63 → 0.65` | 羊 −10.4% でも 0.85 kg/頭により増産 |
| 肉供給 / 都市肉購入額 | `328.2k → 346.9k` (+5.7%) / `124.5k → 112.0k` | 大型化により頭数減を上回る増産 |
| 獣脂供給 / 加工消費 / 需要 / 価格比 | `84.9k → 118.8k` (+40.0%) / `41.9k → 52.9k` / `79.8k → 155.3k` / `0.49 → 0.44` | 蝋燭需要 2 倍に連動（加工は下流資金制約で 28%） |
| 皮革供給 / 需要 / 価格比 (`P/V`) | `1,059k → 728k` (−31.3%) / `1,141k → 2,274k` / `0.69 → 1.75` | 靴需要 2 倍化・牛皮 1 頭 1 枚維持により [leather-uses.md](../leather-uses.md) §4.4 どおり逼迫 |
| チーズ供給 / 価格比 (`P/V`) | `76.3k → 65.6k` (−14.0%) / `1.05 → 1.17` | 乳量固定・初冬 cull 後の回復途上の影響（§10-2 で将来対応） |
| 主食供給 (`staple25`) / `goodsVA` | `240.7k → 239.8k` (−0.38%) / `376.9k → 388.3k` (+3.01%) | 安定稼働 |

- **牛・馬・豚まで約 −10% となった原因の確認（6 か月診断プローブ）**:
  - 牛・馬の目標頭数自体は Tier 0 と完全一致（牛 `4.926M`・馬 `1.443M`、羊のみ `sheepPerRuralPerson` 2.8→2.5 で `25.33M → 23.45M`）。
  - 減少の真因は、`world-2201.fmg` が冬に保存された Tier 0 セーブ（干草在庫約 2.6B kg）であるところに、0 か月目で設定を即座に Tier 1（体重 +40〜47%）へ切り替えたため、最初の夏収穫（6 か月目、Tier 1 干草 `4.37B kg`）より前の 2〜3 か月目に干草在庫が枯渇し、694 セルで一回限りの lean cull（牛・馬・羊・豚の一斉間引き）が発火したことである。
  - 6 か月目の Tier 1 干草収穫以降は不足セル 0・lean cull 0 となり、m12 → m24 にかけて牛 `3.55M → 3.75M`・馬 `1.06M → 1.11M`・羊 `19.38M → 20.80M`・豚 `1.08M → 1.19M` といずれも目標頭数へ向かって回復している（この初冬段差ショックこそが、プレイ中の技術進行に年上限 `+0.04` を設けた理由である）。
- 全量出力（Git 管理外 `docs/analytics/raw/livestock-hybrid-20261201/`）の SHA-256:
  - `basket-2201-step4-tier0.json`: `2f96f39816d560fd91f72f383affa906346349a5e648266843991f58e4351b6c`
  - `basket-2203-step4-tier0.json`: `e841612c417c388aa3dc41cdb2bb56008ffab8e660462a5fdd8bd1852caba468`
  - `basket-2201-step4-england1600.json`: `0215f2816385ead5da3d20e0f3cbbe8ee2d5650c2ca7109c7482bc58726cce20`

### 11.4 四輪作・世代交代平滑化・化学肥料・実行時間検証（レビュー対応、2026-12-01）

§11.2〜§11.3 の 1300 年セーブでは `floweringForageArea = 0`・年次平滑化 = 0・化学肥料在庫 = 0 で未通過だった経路を直接検証するため、`world-2201.fmg` 上で 2 つの追加計測と単一プロセス実行時間ベンチマークを実施した。

1. **四輪作普及＋世代交代平滑化プローブ（`probe-2201-fourcourse-smoothing.json`、25 か月）**:
   - 全国家に `fourCourseRotation: diffused`（1.0）・`selectiveLivestockBreeding: adopted`（0.75）を設定し、Tier 0 から 25 か月進行。
   - **世代交代レート上限の平滑化**: `effectiveProgress` が年次ティックごとに **`0.040 → 0.080 → 0.120`**（牛体重 `180.32 → 183.64 → 186.96 kg`、牧草倍率 `1.018 → 1.036 → 1.054`）と滑らかに進み、25 か月を通じて **`cullCells = 0`, `deathCells = 0`**（不足セルは 24/25 か月で `0`、m15 のみ `5`）で §11.3 のような初冬段差ショックは一切発生しなかった。
   - **耕地二重計上の防止（`getArableForageAreas`）**: `totalCultivatedHa = 6.242M ha`・`totalFloweringHa = 265,848 ha`（正値 1,455 セル）に対し、`leyHa = 227,715 ha`・`rootHa = 113,858 ha`・`bareFallowHa = 1,094,093 ha` へ非作付枠内に収まり、全 4,919 セルで **`maxShareSum = 1.000000`, `overflowCells = 0`**。
   - **冬根菜飼料の冬ギャップ充当**: 年間産出 `333.4M kg` に対し、25 か月累計 **`716.4M kg`** が冬季月のみへ直接給餌された（Dec–Jan `80〜86M kg/月`、Feb `65〜70M kg`、Mar `17M kg`、Apr–Sep `0.0M kg`）。
2. **Tier 2→3 化学肥料実在庫プローブ（`probe-2201-tier2-chemfert.json`、13 か月）**:
   - `livestockEraFloor: "improved"`（Tier 2）＋ `fourCourseRotation: diffused` に加え、奇数市場のみ `fertilizerStock = 0.6, nitrogenFertilizerStock = 0.4`、偶数市場を `0` に設定して 13 か月進行。
   - **市場別 Tier 2→3 分岐**: 同一国家内でも偶数市場 `prog = 2.000`（牛 `380 kg`, 牧草 `2.100×`）・奇数市場 `prog = 2.500`（牛 `440 kg`, 牧草 `2.475×`）へ実在庫連動で正しく分岐。
   - **窒素肥料＋四輪作での耕地保存**: 作付割合が `0.77`〜`0.83` へ上昇する条件でも `leyHa = 202,709 ha`・`rootHa = 101,354 ha`・`bareFallowHa = 842,140 ha` へ自動縮尺され、全セルで **`maxShareSum = 1.000000`, `overflowCells = 0`**。冬根菜給餌は 13 か月累計 `379.5M kg`、2 年目冬（m10〜m13）は `shortCells = 0`, `cullCells = 0`。
3. **1 か月実行時間ベンチマーク（キャッシュ整数キー・`marketByIdCache` 最適化後、単一プロセス `world-2201.fmg`）**:
   - `livestockEraScaling: "fixed"`（m2）: **`17,000 ms/月`**（m1 ウォームアップ `22,911 ms`）
   - `livestockEraScaling: "hybrid"`（m3〜m4）: **`16,208 ms` / `16,998 ms/月`**（平均 `16,603 ms/月`、`fixed` とのオーバーヘッド差なし）
- 全量出力（Git 管理外 `docs/analytics/raw/livestock-hybrid-20261201/`）の SHA-256:
  - `probe-2201-fourcourse-smoothing.json`: `4500f03b27f8ea4d5f78d0f9761455723884dfe6a4e373a0d465f199ef65cba6`
  - `probe-2201-tier2-chemfert.json`: `33b3f7882ed688c48ea454f9a69db1dda3180aacd638feb8423ede90769bcfc8`
