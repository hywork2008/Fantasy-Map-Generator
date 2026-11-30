# 家畜体格・歩留まり・飼料の時代×研究ハイブリッド設計（Livestock Era & Technology Hybrid Policy）

## 状態

- 2026-12-01 設計作成（[goods-balance-and-byproduct-audit.md](goods-balance-and-byproduct-audit.md) §4.2「案3: ハイブリッド方式」採択に基づく Phase 1 詳細設計）。
- 実装前。次に進めるべき作業は §9 の Step 1〜5 に沿った実装および 25 か月検証計測。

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

本設計は [bridge-skew-policy.md](../bridge-skew-policy.md) と一貫する **ハイブリッド方式（開始時代を下限とし、国家の農業・畜産技術習得で上位段階へ引き上がる）** により、家畜生体重・枝肉・可食肉・獣脂率・牧草/冬飼料供給・羊毛・履物/蝋燭需要を一つのポリシーへ一本化する。

---

## 2. アーキテクチャとモジュール責務

`src/generators/technologyProgress.ts` は `src/extensions/` を直接 import しない境界原則を持つ。そのため、[bridgeSkewPolicy.ts](../../../src/utils/bridgeSkewPolicy.ts) と同一の 4 層構成を採る。

```mermaid
flowchart LR
  P["src/utils/livestockHusbandryPolicy.ts<br/>純粋ポリシー（Tier表・時代下限・補間）"]
  T["src/generators/technologyProgress.ts<br/>国家別進捗 getStateLivestockProgress(stateId)"]
  H["src/extensions/hostCore.ts<br/>経済拡張への re-export"]
  B["src/extensions/economy/generators/livestockBodyPolicy.ts<br/>MarketSettings合成・種別プロファイル・キャッシュ"]
  P --> T --> H --> B
  P --> B
  B --> F["livestockFeedPolicy.ts / husbandry.ts / livestockFeed.ts"]
  B --> S["slaughter.ts / herdDiet.ts / winterSlaughter.ts"]
  B --> W["woolProductionPolicy.ts / footwearDemand.ts"]
```

| モジュール | 責務 |
| --- | --- |
| `src/utils/livestockHusbandryPolicy.ts`（新設） | `HistoricalPeriod` 別の開始下限ティア、Tier 0〜3 の基準プロファイル（生体重・歩留まり・獣脂率・牧草収量倍率・冬根菜係数・羊毛・履物・蝋燭）、連続進行度 `progress ∈ [0, 3]` の線形補間関数、技術ノード ID 定数。外部状態を持たない純粋関数群。 |
| `src/generators/technologyDefinitions.ts` | Era 4（前工業化期）に **`selectiveLivestockBreeding`（選択的品種改良・肥育畜産）** ノードを追加。既存の Era 1 `fourCourseRotation`、Era 6 `phosphateFertilizer` / `syntheticAmmonia` と接続。 |
| `src/generators/technologyProgress.ts` | `getSelectiveLivestockBreedingEffect(stateId)` および `getStateLivestockProgress(stateId)`（`Math.max(periodFloor, techProgress)`）を公開。`getTechnologyProgressVersion()`（配列参照同一性チェック用）も提供。 |
| `src/extensions/hostCore.ts` | `getStateLivestockProgress` / `getSelectiveLivestockBreedingEffect` を経済拡張へ re-export。 |
| `src/extensions/economy/generators/livestockBodyPolicy.ts`（新設） | `MarketSettings`（`livestockEraScaling`, `livestockEraFloor`, 基準体重, `tallowLiveWeightShare`, `footwearPairsPerPerson`, `candleKgPerPerson`）と `getStateLivestockProgress(stateId)` を合成し、国家ごとの実効 `LivestockBodyProfile`・`AnnualFeedDmKg`・`PastureFeedBonus`・`HouseholdByproductDemand` をキャッシュ付きで返す単一の窓口。 |

---

## 3. 畜産発展段階（Tier 0〜3）と史料アンカー

### 3.1 4 段階の定義と開始時代下限

| Tier | ID | 開始時 `HistoricalPeriod` の下限 | 対応する歴史像と主な史料 |
| --- | --- | --- | --- |
| **0** | `medieval` | `classicalAntiquity`, `lateAntiquity`, `earlyMedieval`, `highMedieval`, `lateMedieval`（未設定も 0） | 1220–1350 年イングランド。冬根菜なし・粗放放牧・小型痩身（La Poutré 2017; Thomas, Holmes & Morris 2013; Rogers Vol. 1）。 |
| **1** | `earlyModern` | `ageOfExploration`, `maritimeEra` | 1500–1700 年イングランド。低地地方からの蕪・クローバー輪作と囲い込み・水引き草地の普及期。1600 年羊は 1300 年比 +60%（Broadberry et al. 2015）、Gregory King (1696) 羊枝肉 28 lb・牛枝肉 360–370 lb（スコットランド基準牛 310 lb / 羊 30 lb に近接）。 |
| **2** | `improved` | `preIndustrialEra` | 1700–1830 年農業革命・選択的品種改良期。Robert Bakewell（ディシュリー・レスター羊・ロングホーン牛）、Holderness / Shorthorn 改良種、スミスフィールド市場の大型化・肥育（Overton 1996; Clark 1991; Lawes & Gilbert 1859 肥育脂率）。 |
| **3** | `modern` | `steamEra`, `industrialChemistryEra`, `petroleumEra`, `rocketryEra` | 1850 年以降の近代集約畜産。改良大型品種・化学肥料草地・配合飼料による高歩留まり・高収量。 |

### 3.2 家畜体格・歩留まり・獣脂率の Tier 表

各 Tier の数値は `progress ∈ [0, 3]` 上のアンカー点とし、区間内（例: `progress = 0.35` や `1.75`）は線形補間する。急激なジャンプによる飼料ショック・大量餓死を防ぐため、連続補間を原則とする。

| 項目 | Tier 0（中世 c.1300） | Tier 1（近世 c.1500–1700） | Tier 2（農業革命 c.1700–1830） | Tier 3（近代 c.1850+） | 根拠・現行値との対比 |
| --- | ---: | ---: | ---: | ---: | --- |
| **Cattle 生体重 (kg)** | **177** (`1.00×`) | **260** (`1.47×`) | **380** (`2.15×`) | **500** (`2.82×`) | T0: 390 lb (La Poutré 2017)。T1: 現行スコットランド基準 `255.7 kg`（枝肉 310 lb）〜King 1696（枝肉 360–370 lb）帯。T2: 18 世紀改良種（枝肉 ~460 lb）。T3: 近代肉牛。 |
| **Sheep 生体重 (kg)** | **20** (`1.00×`) | **32** (`1.60×`) | **44** (`2.20×`) | **55** (`2.75×`) | T0: 44 lb (La Poutré 2017)。T1: +60% (Broadberry et al.)、King 1696 枝肉 28 lb ≒ 12.7 kg 相当。T2: Bakewell 改良種。T3: 近代肉羊（旧定数 500 kg DM/年 ≒ 55 kg 相当）。 |
| **Goats 生体重 (kg)** | **25** (`1.00×`) | **30** (`1.20×`) | **35** (`1.40×`) | **40** (`1.60×`) | T0: 現行 25 kg。山羊は羊・牛ほど肥育品種改良幅が大きくない（モデル値）。 |
| **Horses 生体重 (kg)** | **300** (`1.00×`) | **360** (`1.20×`) | **450** (`1.50×`) | **550** (`1.83×`) | T0: 14 hands 中世馬 (Exeter Warhorse Project 2022)。T1–T2: 重輓馬（Shire / Suffolk Punch 等）の大型化。 |
| **Camels 生体重 (kg)** | **657** (`1.00×`) | **657** (`1.00×`) | **657** (`1.00×`) | **657** (`1.00×`) | 乾燥地帯の役畜であり欧州農業革命による大型化対象外。 |
| **Pig 可食肉 (kg/頭)** | **16.0** (`1.00×`) | **20.5** (`1.28×`) | **31.5** (`1.97×`) | **45.5** (`2.84×`) | T1 が現行 `EXPERIMENTAL_CARCASS_PROFILES.Pig`（枝肉 29.2 kg・可食 20.5 kg）と一致。T0 は中世森林放牧の小型晩熟豚。豚脂はラードとして肉に含め、獣脂は全 Tier で `0`。 |
| **枝肉歩留まり（Cattle）** | **0.52** | **0.55** | **0.57** | **0.60** | 痩身の中世牛は歩留まりやや低め、肥育で上昇。T1 (`0.55`) は現行 `slaughter.ts` と一致。 |
| **枝肉歩留まり（Sheep / Goats）** | **0.48** | **0.50** | **0.52** | **0.54** | T1 (`0.50`) は現行 `slaughter.ts` と一致。 |
| **可食歩留まり（可食/枝肉）** | **0.78** | **0.78** | **0.80** | **0.82** | 現行 `winterSlaughterPolicy.ts`（牛 `242/310 = 0.781`、羊 `23.5/30 = 0.783`）と一致。 |
| **→ 算出: Cattle 可食肉 (kg)** | **71.8** | **111.5** | **173.3** | **246.0** | 現行固定 `109.8 kg` が T1 にほぼ一致。T0 は現行比 `0.65×`。 |
| **→ 算出: Sheep 可食肉 (kg)** | **7.49** | **12.48** | **18.30** | **24.35** | 現行固定 `10.66 kg` は T1 帯。T0 は現行比 `0.70×`。 |
| **→ 算出: Goats 可食肉 (kg)** | **9.36** | **11.70** | **14.56** | **17.71** | 現行固定 `9.0 kg` が T0 にほぼ一致。 |
| **獣脂率 (`tallowShare`)** | **0.029** (`1.00×`) | **0.038** (`1.31×`) | **0.048** (`1.66×`) | **0.050** (`1.72×`) | T0: 現行 0.029（痩身牛・羊、Rogers 希少脂）。T1: 越冬肥育による内部脂増。T2: Lawes & Gilbert (1859) 肥育水準（旧定数 0.05 近似）。 |
| **→ 算出: Cattle 獣脂 (kg/頭)** | **5.13** | **9.88** | **18.24** | **25.00** | 現行固定 `255.7 × 0.029 = 7.42 kg`。T0 で **−31%**、T1 で **+33%**。 |
| **→ 算出: Sheep 獣脂 (kg/頭)** | **0.58** | **1.22** | **2.11** | **2.75** | 現行固定 `27.2 × 0.029 = 0.79 kg`。T0 で **−27%**、T1 で **+54%**。 |

### 3.3 羊毛・需要（履物・獣脂蝋燭）の Tier 連動表

| 項目 | Tier 0（中世 c.1300） | Tier 1（近世 c.1500–1700） | Tier 2（農業革命 c.1700–1830） | Tier 3（近代 c.1850+） | 根拠・備考 |
| --- | ---: | ---: | ---: | ---: | --- |
| **成羊羊毛 (kg/頭・年)** | **0.70** | **0.90** | **1.30** | **2.00**〜**2.50** | 既存の [woolProductionPolicy.ts](../../../src/extensions/economy/generators/woolProductionPolicy.ts) の時代アンカーと完全一致。`Math.max(periodFleece, progressFleece)` で連動。 |
| **履物 (`footwearPairsPerPerson`)** | **1.0** (`1.00×`) | **2.0** (`2.00×`) | **2.0** (`2.00×`) | **2.5** (`2.50×`) | [leather-uses.md](../leather-uses.md) §4.1 の設計（中世 1 足・近世 Gregory King 1696 の 2 足）を実装へ反映。 |
| **獣脂蝋燭 (`candleKgPerPerson`)** | **1.0** (`1.00×`) | **2.0** (`2.00×`) | **2.6** (`2.60×`) | **2.6** (`2.60×`) | [candle-demand.md](../candle-demand.md) §2 の 1711 年イングランド課税実績 `2.6 kg/人・年`（Fouquet & Pearson）。T0→T1 で獣脂供給 ~2 倍と完全同期。 |
| **牛皮面積換算（§7.4 で検討）** | **1.00** ロール/頭 | **1.29** ロール/頭 | **1.66** ロール/頭 | **2.00** ロール/頭 | $(W_{\text{cattle}} / 177)^{2/3}$ の表面積則。近世以降の靴需要 2 倍化に大判牛皮が追随する。Phase 1a では任意設定とし、§7.4 に仕様を明記。 |

#### 1300 年地図（`world-2201`）での獣脂収支見込み（Tier 0 一本化のみの効果）

- 現状（牛 `255.7 kg`・羊 `27.2 kg` 固定）：総産出 `142.5k 樽` → 農家留保 ~`11.5k` → 市場流入 `130.9k`（腐敗 `40.6k`、価格比 `0.30`）。
- Tier 0 統一後（牛 `177 kg`・羊 `20 kg`）：総産出約 **`100.5k 樽`**（−29.5%）→ 農家留保 ~`11.5k` → 市場流入約 **`89.0k 樽`**。
- 既存の獣脂需要（蝋燭 `76k` + 革仕上げ `21k` + 石鹸 `1k` = **`98k 樽`**）が市場供給（`89k 樽`）を上回るため、構造的な余剰堆積・大量腐敗は解消へ向かい、価格比は `0.27〜0.30` から目標帯（`0.6〜1.0`）へ回復する見込み（下流の資金制約による未充足分は Phase 2 で解消）。

---

## 4. 畜産・肥育研究ノードとハイブリッド合成式

### 4.1 技術ノード構成（2 段階 + 近代化学肥料連動）

既存の技術ツリー（[technologyDefinitions.ts](../../../src/generators/technologyDefinitions.ts)）には Era 1 に `fourCourseRotation`、Era 6 に `phosphateFertilizer` / `syntheticAmmonia` が存在する一方、18 世紀の農業革命・品種改良に相当する Era 4 畜産ノードが未定義である。以下の 3 段リレーを構成する。

| 推進区間 | 対象ノード | Era | 既存／新設 | 歴史的役割 |
| --- | --- | :---: | --- | --- |
| **Tier 0 → 1** | `fourCourseRotation` | 1 | 既存 | 裸地休閑をクローバー・飼料用蕪に置き換え、冬飼料ボトルネックを打破。越冬肥育と 1500〜1600 年代体格を実現。 |
| **Tier 1 → 2** | `selectiveLivestockBreeding` | 4 | **新設** | 血統管理・選抜交配・囲い込み肥育牧場（Bakewell 以降の農業革命）。体格・枝肉歩留まり・脂肪率を 18 世紀肥育水準へ引き上げ。 |
| **Tier 2 → 3** | `phosphateFertilizer` + `syntheticAmmonia` | 6 | 既存 | 化学肥料による改良牧草・飼料作物の高収量化と近代大型品種への移行。 |

#### 新設ノード `selectiveLivestockBreeding` の定義案（`technologyDefinitions.ts` `ERA_4`）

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
  minimumYearsAtPreviousStage: { demonstrated: 3, adopted: 4 }
}
```

- 前提 3 点（`fourCourseRotation` / `recordReplication` / `commercialFinance`）はすべて Era 1 であり、冬飼料の確保・血統や収量の記録・市場向け肥育資本という史実の成立条件に一致する。
- `factoryOrganization`（同 Era 4）と同等の要求水準としつつ、`textiles` / `metallurgy` には依存させないため、重工業の薄い農業・牧畜国家でも独立に到達できる。

### 4.2 進行度 `progress ∈ [0, 3]` の合成規則

国家 `stateId` の実効畜産進行度 `getStateLivestockProgress(stateId)` は、以下の単一関数で定義する。

1. **段階→効果量変換**（既存の `getFourCourseRotationEffect` 等と同一ラダー）:
   - `locked` / `known` → `0`
   - `demonstrated` → `0.35`
   - `adopted` → `0.75`
   - `diffused` → `1.0`
2. **技術到達度 `techProgress ∈ [0, 3]`**:
   - `t1 = stageEffect("fourCourseRotation", stateId)` (`0..1`)
   - `t2 = stageEffect("selectiveLivestockBreeding", stateId)` (`0..1`)
   - `t3 = 0.5 * stageEffect("phosphateFertilizer", stateId) + 0.5 * stageEffect("syntheticAmmonia", stateId)` (`0..1`)
   - `techProgress = t1 + (t1 >= 0.75 ? t2 : 0) + (t2 >= 0.75 ? t3 : 0)`
     （上位段階は前段が `adopted` 以上で初めて加算されるため、技術ツリー上の前提と単調性が常に保たれる。）
3. **開始時代の下限 `periodFloor ∈ {0, 1, 2, 3}`**:
   - `classicalAntiquity` 〜 `lateMedieval`（または未設定）→ `0`
   - `ageOfExploration` / `maritimeEra` → `1`
   - `preIndustrialEra` → `2`
   - `steamEra` 以降 → `3`
4. **ハイブリッド合成**:
   ```ts
   effectiveProgress = Math.max(periodFloor, stateId > 0 ? techProgress : 0);
   ```

### 4.3 既存の開始時技術シード（`seedTechnologyStartProfile`）との自動整合確認

[technologyProgress.ts](../../../src/generators/technologyProgress.ts) の `HISTORICAL_PERIOD_FRONTIER_ERA` による初期技術状態と照合すると、**開始時代ごとの下限と技術初期状態が完全に矛盾なく噛み合う**。

| 開始 `HistoricalPeriod` | `frontierEra` | `fourCourseRotation` (Era 1) | `selectiveLivestockBreeding` (Era 4) | 化学肥料 (Era 6) | `periodFloor` | `techProgress` | **`effectiveProgress`（開始時）** | プレイ中の到達先 |
| --- | :---: | --- | --- | --- | :---: | :---: | :---: | --- |
| `highMedieval` / `lateMedieval` | なし | `locked` (0) | `locked` (0) | `locked` (0) | `0` | `0.00` | **`0.00`** (中世 c.1300) | 研究で 0 → 1 → 2 → 3 へ連続成長 |
| `ageOfExploration` / `maritimeEra` | 3 | `diffused` (1.0) | `locked` (0) | `locked` (0) | `1` | `1.00` | **`1.00`** (近世 1500–1700) | Era 4 到達で 1 → 2 → 3 へ成長 |
| `preIndustrialEra` | 4 | `diffused` (1.0) | `demonstrated` (0.35) | `locked` (0) | `2` | `1.35` | **`2.00`** (18 世紀農業革命) | Era 6 化学肥料で 2 → 3 へ成長 |
| `steamEra` / `industrialChemistryEra`+ | 5+ | `diffused` (1.0) | `diffused` (1.0) | `locked`〜`diffused` | `3` | `2.00`〜`3.00` | **`3.00`** (近代集約畜産) | 上限 3.00 |

- 既知の 1300 年イングランド校正地図（`world-2201.fmg` / `world-2203.fmg`）は `historicalPeriod: "highMedieval"`・`fourCourseRotation: "locked"` であることを実ファイルで確認済み。開始時は正確に `effectiveProgress = 0.00` となる。

---

## 5. `MarketSettings`・プリセット統合と二重適用防止

### 5.1 新設する設定項目（`marketSettings.ts`）

既存の `ruralRestDays: "byPeriod" | "custom"` と揃えた、直感的な 2 設定を追加する。

| 設定名 | 型・選択肢 | 既定値 | 意味 |
| --- | --- | --- | --- |
| `livestockEraScaling` | `"hybrid" \| "fixed"` | `"hybrid"` | `"hybrid"`: 開始時代を下限とし、国家の畜産・輪作技術で体重・歩留まり・獣脂率・飼料収量・履物/蝋燭需要を引き上げる。`"fixed"`: 時代・技術補正を行わず、`MarketSettings` の設定値そのまま（倍率 1.0）を使う。 |
| `livestockEraFloor` | `"byPeriod" \| "medieval" \| "earlyModern" \| "improved" \| "modern"` | `"byPeriod"` | `"hybrid"` 時の開始下限ティアの決め方。`"byPeriod"` は地図の `historicalPeriod` に従う。プリセットで明示指定した場合は `Math.max(periodFloor, presetFloor)` とする（ただし `medieval` は `0` のため `byPeriod` と同等）。 |

### 5.2 二重適用を構造的に防ぐ合成ルール

`MarketSettings` の手動数値（`cattleLiveWeightKg`, `sheepLiveWeightKg`, `goatLiveWeightKg`, `horseLiveWeightKg`, `camelLiveWeightKg`, `tallowLiveWeightShare`, `footwearPairsPerPerson`, `candleKgPerPerson`）はすべて **「Tier 0（中世 c.1300）基準値」** と定義する。

実効値の算出式（`livestockBodyPolicy.ts` に一本化）：

```ts
// fixed モードでは progress = 0（倍率 1.0）として扱う
const progress = settings.livestockEraScaling === "fixed"
  ? 0
  : Math.max(resolveFloorTier(world.options?.historicalPeriod, settings.livestockEraFloor), stateTechProgress);

const tier = interpolateTierProfile(progress); // Tier 0..3 の線形補間
const base = LIVESTOCK_TIER_PROFILES[0];       // Tier 0 基準

// 生体重: ユーザー基準値 × (現在Tier生体重 / Tier0基準生体重)
liveWeightKg[species] = settingsWeight(species) * (tier.liveWeightKg[species] / base.liveWeightKg[species]);

// 枝肉・可食肉: 実効生体重 × 現在Tierの枝肉歩留まり × 可食歩留まり
carcassKg[species]    = liveWeightKg[species] * tier.dressingShare[species];
edibleMeatKg[species] = carcassKg[species] * tier.edibleCarcassShare[species];

// 豚: 体重設定がないため Tier 補間値をそのまま使用（fixed 時は Tier 0）
edibleMeatKg.Pig = tier.pigEdibleMeatKg;

// 獣脂率: ユーザー基準値 × (現在Tier獣脂率 / Tier0基準獣脂率)、物理上限 0.06 でクランプ
tallowShare = Math.min(0.06, Math.max(0, settings.tallowLiveWeightShare) * (tier.tallowShare / base.tallowShare));

// 需要（履物・蝋燭）: ユーザー基準値 × (現在Tier需要 / Tier0基準需要)
footwearPairs = settings.footwearPairsPerPerson * (tier.footwearPairs / base.footwearPairs);
candleKg      = settings.candleKgPerPerson * (tier.candleKg / base.candleKg);
```

#### 全ケースでの検算（二重適用ゼロ・互換性確認）

| ケース | `historicalPeriod` | プリセット / 設定 | 開始時 `progress` | 実効 牛 / 羊 (kg) | 実効獣脂率 | 実効 靴 / 蝋燭 | 判定 |
| --- | --- | --- | :---: | :---: | :---: | :---: | --- |
| 1300 年校正地図 | `highMedieval` | `england_1300` (`hybrid`, `byPeriod`) | `0.0` | `177 / 20` | `0.029` | `1.0 / 1.0` | 完全一致 |
| 1300 年地図で四輪作普及後 | `highMedieval` | `england_1300` (`fourCourse = diffused`) | `1.0` | `260 / 32` | `0.038` | `2.0 / 2.0` | 自然成長 |
| 標準近世地図 | `ageOfExploration` | `standard` (`hybrid`, `byPeriod`) | `1.0` | `260 / 32` | `0.038` | `2.0 / 2.0` | 二重適用なし |
| 中世地図に近世プリセット適用 | `highMedieval` | `england_1600` (`hybrid`, `earlyModern`) | `1.0` | `260 / 32` | `0.038` | `2.0 / 2.0` | 二重適用なし |
| 近世地図に近世プリセット適用 | `ageOfExploration` | `england_1600` (`hybrid`, `earlyModern`) | `1.0` | `260 / 32` | `0.038` | `2.0 / 2.0` | **二重適用なし** |
| 前工業化期地図 | `preIndustrialEra` | `standard` (`hybrid`, `byPeriod`) | `2.0` | `380 / 44` | `0.048` | `2.0 / 2.6` | 18 世紀基準 |
| 既存単体テスト（未設定時代） | `undefined` | 任意手動値（例: `sheep=40`） | `0.0` | `177 / 40` | `0.029` | `1.0 / 1.0` | **既存テスト維持** |
| 固定実験・丸い数フィクスチャ | 任意 | `livestockEraScaling: "fixed"` | `0.0` | 設定値そのまま | 設定値そのまま | 設定値そのまま | 完全制御可能 |

### 5.3 `ECONOMY_PRESETS`（`src/simulation/economyPresets.ts`）の拡張

既存の 3 プリセット（`standard`, `england_1300`, `closed_market`）に加え、1500〜1600 年代基準の **`england_1600`** を追加する。

- `standard`: `livestockEraScaling: "hybrid"`, `livestockEraFloor: "byPeriod"`, `sheepPerRuralPerson: 1.3`, 体重・獣脂・需要は Tier 0 基準値（地図の `historicalPeriod` に自動追随）。
- `england_1300`: `livestockEraScaling: "hybrid"`, `livestockEraFloor: "byPeriod"`, `sheepPerRuralPerson: 2.8`, 体重・獣脂・需要は Tier 0 基準値（`highMedieval` / `lateMedieval` で 1300 年イングランド校正を再現し、長期プレイでは研究で発展）。
- `england_1600`（新設）: `livestockEraScaling: "hybrid"`, `livestockEraFloor: "earlyModern"`, `sheepPerRuralPerson: 2.5`（1600 年代イングランドの毛織物国内加工拡大・羊頭数帯の仮値、実測で調整）, 体重・獣脂・需要は Tier 0 基準値のまま保持し、`livestockEraFloor: "earlyModern"` により開始時から Tier 1（牛 260 kg・羊 32 kg・獣脂率 0.038・靴 2 足・蝋燭 2.0 kg）を適用（二重適用ゼロ）。
- `closed_market`: `livestockEraScaling: "hybrid"`, `livestockEraFloor: "byPeriod"`, `sheepPerRuralPerson: 1.3`, 輸出オフ。

> [!NOTE]
> `detectEconomyPreset()` は `ECONOMY_PRESETS[id].settings` の全キー一致で判定するため、各プリセットに `livestockEraScaling` と `livestockEraFloor` を明示的に含める。

---

## 6. 牧草・冬飼料供給との同時連動（必須チェック §4.3）

家畜の生体重が Tier 0 → 1 → 2 → 3 で `1.0× → 1.5〜1.6× → 2.15〜2.2× → 2.75〜2.82×` に増加する際、飼料供給側を据え置くと牧草地上限・冬干草不足で頭数が崩壊する。以下の 3 経路を同一の `effectiveProgress` に連動させる。

### 6.1 改良牧草地の乾物収量倍率（`getPastureGrowth` 拡張）

[livestockFeedPolicy.ts](../../../src/extensions/economy/generators/livestockFeedPolicy.ts) の `PASTURE_ANNUAL_DM_KG_PER_HECTARE = 1500` を Tier 0 基準とし、国家の畜産進行度に応じた牧草地改良倍率 `pastureYieldMultiplier(progress)` を乗じる。

| Tier | `pastureYieldMultiplier` | 温帯満額収量 (`kg DM/ha`) | 利用可能 (`×0.8`) | 牛 1 頭必要牧草 (ha) | 羊 1 頭必要牧草 (ha) | 歴史的背景 |
| :---: | ---: | ---: | ---: | ---: | ---: | --- |
| **0** | **`1.00×`** | 1,500 | 1,200 | `1.35 ha` | `0.152 ha` | 中世粗放牧草・共有地・荒蕪地（現行値完全維持） |
| **1** | **`1.45×`** | 2,175 | 1,740 | `1.36 ha` | `0.168 ha` | 囲い込み牧草地・水引き草地（water meadows）・クローバー混播 |
| **2** | **`2.10×`** | 3,150 | 2,520 | `1.38 ha` | `0.159 ha` | 18 世紀農業革命の人工草地・排水改良・豊富な堆肥還元 |
| **3** | **`2.85×`** | 4,275 | 3,420 | `1.34 ha` | `0.147 ha` | 近代の化学施肥草地・改良牧草品種 |

**検算結果**: どの Tier においても **1 頭あたりの必要牧草面積（ha/頭）がほぼ一定（牛 1.34〜1.38 ha、羊 0.147〜0.168 ha）に保たれる**。これにより、技術習得で家畜が大型化しても既存牧草地の収容頭数が急減せず、かつ肥育によって 1 ha あたりの肉・獣脂・羊毛生産性が史実どおり 2〜3 倍へ向上する！

### 6.2 耕地内輪作飼料（クローバー・蕪）の牧草台帳への接続

現在 [agriculturalLandUse.ts](../../../src/extensions/economy/generators/agriculturalLandUse.ts) は `fourCourseRotation` に応じたクローバー牧草面積 `floweringForageArea` を算出しているが、[husbandry.ts](../../../src/extensions/economy/generators/husbandry.ts) の `getGrazedFallowPastureEquivalentHectares` は裸地休閑（`FALLOW_GRAZING_DM_KG_PER_HA = 900`）しか数えていない。

これを拡張し、休閑・輪作コースの乾物収量を `fourCourseRotation` 進捗（および `progress` の Tier 1 分 `p1 = clamp(progress, 0, 1)`）に連動させる：

```ts
// Tier 0: 裸地休閑 900 kg DM/ha（Grosseteste c.1240）
// Tier 1+: ノーフォーク四輪作のクローバー＋蕪コース 3,200 kg DM/ha（乾燥地・寒冷地は cloverSuitability で減衰）
const fallowCourseHa = getCellCultivatedHectares(world, cellId) * (1 - DEFAULT_ANNUAL_SOWN_SHARE);
const fodderCourseDmPerHa =
  FALLOW_GRAZING_DM_KG_PER_HA +
  (ARABLE_FODDER_COURSE_DM_KG_PER_HA - FALLOW_GRAZING_DM_KG_PER_HA) * p1 * cloverSuitability;
```

- `ARABLE_FODDER_COURSE_DM_KG_PER_HA = 3200`（モデル初期値；自然牧草 1,500 の約 2.1 倍、休閑雑草 900 の約 3.5 倍）。
- `p1 = 0`（Tier 0・1300 年基準）では `900 kg DM/ha` のままで既存挙動と **100% 一致**。
- `p1 = 1`（四輪作普及）では、耕地の輪作コースが家畜飼料として機能し、Overton (1996) の「耕地上の飼料作物が家畜密度と堆肥循環を押し上げた」メカニズムを再現する。

### 6.3 冬根菜による冬ギャップ軽減と干草刈り労働の安定化

体重が 2 倍になると冬に要る乾物トン数も 2 倍になるため、干草だけで越冬させると干草刈り労働（`HAY_WORK_DAYS_PER_TONNE_DM = 3`）が 2 倍に膨張する。

- **冬根菜の季節平準化（`winterFodderFlatShare`）**:
  - `getPastureGrowth` の月次成長重み `weights[0..11]` に対し、`p1`（四輪作・蕪）および `progress` に応じて、飼料供給の一定割合 `winterFodderFlatShare`（Tier 0: `0.00` → Tier 1: `0.15` → Tier 2: `0.25` → Tier 3: `0.30`）を周年均等（`1/12`）とブレンドする：
    ```ts
    effectiveWeights[m] = baseWeights[m] * (1 - flatShare) + (1 / 12) * flatShare;
    ```
  - 物理的意味：蕪・ビート等の根菜飼料やサイレージは晩秋〜冬に畑や貯蔵穴から直接給餌できるため、夏草の乾燥ロス（15%）と冬ギャップを圧縮する。
- **高密度草地での刈り取り労働効率**:
  - 草地乾物密度が `M = pastureYieldMultiplier` 倍になると、同じ 1 t の干草を刈る面積は `1 / M` になる。刈り取り・反転・運搬の労働日数を `HAY_WORK_DAYS_PER_TONNE_DM / Math.sqrt(M)`（Tier 0: `3.0` → Tier 1: `2.49` → Tier 2: `2.07` → Tier 3: `1.78` 人日/t DM）とすることで、家畜大型化時に農村労働力が干草刈りだけで枯渇するのを防ぐ。

---

## 7. 既存モジュールへの接続仕様

### 7.1 屠畜（`src/extensions/economy/generators/slaughter.ts`）

- 固定定数 `LIVE_KG_PER_HEAD`・`MEAT_KG_PER_HEAD` を廃止する。
- `settleSlaughter()` の市場ループ内で所属国家を取得：
  ```ts
  const stateId = getWorldContext().pack.burgs?.[market.centerBurgId]?.state ?? 0;
  ```
- 各家畜 `animal.name` について `getLivestockBodyProfile(animal.name, stateId)` を呼び出し：
  - 獣脂: `tallowKg = profile.liveWeightKg * profile.tallowLiveWeightShare`（豚は `0`）。
  - 可食肉: `meatKg += heads * profile.edibleMeatKg * carcass`（`carcass` は既存の `leanFactors`）。
- 農家の獣脂自家留保 `getFarmTallowNeed()`（羊の疥癬塗り薬・馬の荷車油）は現行どおり頭数ベースで維持する（役牛・水車分および農村自家ディップ蝋燭は Phase 2 で扱う）。

### 7.2 牧畜食料カロリー（`src/extensions/economy/generators/herdDiet.ts`）と冬季屠畜（`winterSlaughter.ts`）

- `herdDiet.ts`:
  - `getHerdFoodKcal(herds, meatKept, stateId = 0)` に任意の `stateId` 引数を追加し、可食肉 kg を `getLivestockBodyProfile(species, stateId).edibleMeatKg` から取得する。
  - `calculateHerdDietShare()` 内でセルごとの `stateId = cells.state?.[cellId] ?? 0` を渡す。
  - `HERD_MEAT_OFFTAKE` は外部テスト互換のため残す場合、既存の固定参照（`slaughter.test.ts` 等）との整合を確認のうえ、`getHerdMeatOfftake(species, stateId)` ヘルパーへ移行する。
- `livestockFeed.ts`:
  - `getUnfedValuePerKg()` の可食肉評価も `getLivestockBodyProfile(name, stateId).edibleMeatKg` を使う。
- `winterSlaughter.ts`:
  - 実験的冬季屠畜モードでも `getLivestockBodyProfile(species, stateId)` の枝肉・赤身・可食脂を使う（既存の `EXPERIMENTAL_CARCASS_PROFILES` は Tier 1 基準値の参照定数またはフォールバックとして整理）。

### 7.3 飼料必要量・牧草計算（`livestockFeedPolicy.ts` / `husbandry.ts` / `livestockFeed.ts` / `livestockFeedState.ts` / `ruralOccupationAllocation.ts`）

- `getAnnualFeedDmKgPerHead(stateId = 0)`:
  - `stateId` 省略時は `0`（時代下限のみ）として後方互換を維持。
  - セル単位の呼び出し元（`husbandry.ts`, `livestockFeed.ts`, `livestockFeedState.ts`, `ruralOccupationAllocation.ts`, `winterSlaughter.ts`）は `const stateId = world.pack.cells.state?.[cellId] ?? 0;` を渡す。
- `getPastureGrowth(world, cellId)`:
  - `cellId` の `stateId` に応じた `pastureYieldMultiplier` と `winterFodderFlatShare` を反映した `{ annualKgPerHa, weights }` を返す（`livestockEraScaling === "fixed"` または Tier 0 では従来とビットレベルで同一の計算）。
- `getGrazedFallowPastureEquivalentHectares(world, cellId)`:
  - §6.2 の四輪作クローバー・蕪飼料コースを加味する。

### 7.4 羊毛・需要（履物・獣脂蝋燭）・牛皮面積換算

- **羊毛（`woolProductionPolicy.ts` / `woolProduction.ts`）**:
  - `getSheepAnnualWoolKg(period, stateId)` を追加し、`adult = Math.max(ADULT_FLEECE_KG[period], tierFleeceKg(progress))` とする。
  - これにより、`highMedieval` 開始時は `0.70 kg/頭` のまま、プレイ中に四輪作・品種改良が進むと `0.90 → 1.30 → 2.00 kg/頭` へ連動上昇する。
- **履物・獣脂蝋燭（`footwearDemand.ts`）**:
  - `getFootwearAnnualLotsPerPerson(goodName, stateId)` および `getCountrysideAnnualLotsPerPerson(goodName, stateId)` に任意の `stateId` を渡し、`livestockBodyPolicy.ts` の実効 `footwearPairsPerPerson`・`candleKgPerPerson` を使う。
  - 呼び出し元（町の工房・需要計算）から町の所属 `stateId` を渡す。
- **牛皮面積換算（`hideYieldByWeight` の扱い）**:
  - Tier 1 以降で `footwearPairsPerPerson` が `1 → 2 足/人・年` へ増える際、牛 1 頭が常に 1 ロール（中世牛皮サイズ）のままだと、近世以降に構造的な皮革不足が生じる（[leather-uses.md](../leather-uses.md) §4.4 で既知）。
  - 対策として、牛皮 1 ロールを「中世標準牛皮 1 枚相当の面積」と定義し、大型牛の屠畜皮革出力を $(W_{\text{cattle}} / 177)^{2/3}$ 倍（Tier 0: `1.00`、Tier 1: `1.29`、Tier 2: `1.66`、Tier 3: `2.00`）とする設計を推奨する。
  - **Tier 0（1300 年）では正確に `1.00` となるため 1300 年校正への影響はゼロ**。実装時に `slaughter.ts` へ組み込むか、まず Phase 1a では `1.00` 固定のまま近世テストで需給を見てから有効化するかは §10 の確認項目とする。

---

## 8. キャッシュと性能設計

`getAnnualFeedDmKgPerHead` や `getPastureGrowth` はセル単位・月次ループ内のホットパスである。

1. **国家別キャッシュ無効化キー**:
   - `technologyProgress.ts` の `progress` 配列は年次評価・ロード・リセット時のみ丸ごと差し替わる不変参照（[technologyProgress.ts:130](../../../src/generators/technologyProgress.ts#L130)）。
   - `livestockBodyPolicy.ts` は `{ settingsRef, historicalPeriod, techProgressArrayRef }` をキャッシュ世代とし、いずれかが変化したときのみ `Map<stateId, ResolvedStateLivestockPolicy>` をクリアする。
   - 国家数は通常 5〜40 程度であるため、月次ループ中の実効計算コストは `Map.get(stateId)` の O(1) のみとなり、パフォーマンス劣化は実質ゼロ。
2. **`getPastureGrowth` のキャッシュ**:
   - 現行は `temperatures` 配列をキーとする `WeakMap` キャッシュ（セル気温ごと）。
   - ここに `progress`（または量子化した `stateId` ごとの `(yieldMultiplier, flatShare)`）を掛け合わせる計算は軽量だが、`getLivestockHayPlan` のメモ化キーに `annualForageKg` と `growth.weights` が既に入っているため、技術が進んだ年にのみ `hayPlans` が自動再計算される。
3. **`getSharedSheep` のキャッシュ（`husbandry.ts`）**:
   - 既存のキー（`JSON.stringify(getAnnualFeedDmKgPerHead())`）を、国家ごとの進捗バージョン（例: `getLivestockPolicyCacheKey()`）へ置き換える。

---

## 9. 実装ステップと検証計画

### 9.1 実装ステップ（Phase 1）

| Step | 内容 | 主な対象ファイル |
| --- | --- | --- |
| **Step 1** | 純粋ポリシーと技術ノードの追加（`livestockHusbandryPolicy.ts`、`selectiveLivestockBreeding`、`getStateLivestockProgress`、`hostCore.ts` re-export） | `src/utils/livestockHusbandryPolicy.ts`, `src/generators/technologyDefinitions.ts`, `src/generators/technologyProgress.ts`, `src/extensions/hostCore.ts` |
| **Step 2** | `MarketSettings` 拡張（`livestockEraScaling`, `livestockEraFloor`）、`ECONOMY_PRESETS` 拡張（`england_1600` 追加）、UI・i18n（ja/en）、`ROUND_FEED_TEST_SETTINGS` 互換対応 | `src/simulation/marketSettings.ts`, `src/simulation/economyPresets.ts`, `src/ui/components/tabs/options/SimulationSettingsTab.tsx`, `src/i18n/locales/{ja,en}.json`, `src/extensions/economy/generators/livestockFeedTestSettings.ts` |
| **Step 3** | 統合ポリシー `livestockBodyPolicy.ts` の実装と、屠畜・可食肉（`slaughter.ts`, `herdDiet.ts`, `winterSlaughter.ts`, `livestockFeed.ts`）の一本化 | `src/extensions/economy/generators/livestockBodyPolicy.ts`, `slaughter.ts`, `herdDiet.ts`, `winterSlaughter.ts`, `livestockFeed.ts` |
| **Step 4** | 牧草・冬飼料連動（`livestockFeedPolicy.ts`, `husbandry.ts`, `livestockFeedState.ts`, `ruralOccupationAllocation.ts`）と羊毛・需要連動（`woolProductionPolicy.ts`, `woolProduction.ts`, `footwearDemand.ts`） | 左記各ファイル |
| **Step 5** | 単体テスト追加・既存テスト通過確認・25 か月計測検証 | 関連 `*.test.ts` + 25 か月計測スクリプト |

### 9.2 検証計画

#### A. 単体テスト（`npx vitest run`）
- `src/utils/livestockHusbandryPolicy.test.ts`（新設）：全 `HistoricalPeriod` の下限、線形補間の単調性・境界値、全 Tier の 1 頭必要牧草面積の安定性。
- `src/generators/technologyProgress.test.ts`：`selectiveLivestockBreeding` の前提・段階進展、`getStateLivestockProgress` の下限保証と技術上乗せ。
- `src/simulation/economyPresets.test.ts`：`england_1600` の適用・検出、二重適用なし確認。
- `src/extensions/economy/generators/{slaughter,herdDiet,livestockFeedPolicy,husbandry,livestockFeed,woolProduction,footwearDemand}.test.ts`：
  - Tier 0（1300 年）での獣脂・可食肉が牛 `177 kg`・羊 `20 kg` に一致すること。
  - `fourCourseRotation` 進展時に生体重・獣脂・肉・牧草収量・輪作飼料が整合的に上昇し、牧草キャパシティが崩壊しないこと。
  - `livestockEraScaling: "fixed"` で時代・技術に依存せず設定値固定となること。

#### B. 実地図 25 か月計測（1300 年基準＋近世基準の比較）
- 対象地図: `s2201-k2.8-opt2/world-2201.fmg`、`s2203-k2.8-opt2/world-2203.fmg`（いずれも `historicalPeriod: "highMedieval"`、25 か月、`woolExport: "barterAndCoin"`, `byproductExport: "staple"`）。
- 確認項目と合格目安：
  1. **1300 年基準（`england_1300` / Tier 0）**:
     - 獣脂の年間市場供給が `131k → ~89k 樽` へ適正化し、腐敗廃棄（現状 31〜48%）が大幅減少、価格比（`P/V`）が現状 `0.27〜0.30` から **`0.6〜1.0` 帯** へ回復すること。
     - 可食肉減少（牛 `109.8 → 71.8 kg`、羊 `10.66 → 7.49 kg`）による `herdDietShare`・町の食べ物充足率（現状 87〜90%）・肉販売額の変動を定量記録し、町の食料充足が大きく悪化しないこと。
     - 羊・牛の頭数、冬の飼料充足率（`1.000` 維持）、羊毛輸出・価格比が 1300 年校正を壊さないこと。
  2. **近世基準（`england_1600` / Tier 1）および技術進展プローブ**:
     - `england_1600` 適用時に牛 `260 kg`・羊 `32 kg`・獣脂率 `0.038`・靴 `2 足`・蝋燭 `2.0 kg` で稼働し、牧草収量倍率（`1.45×`）＋四輪作飼料により家畜頭数が崩壊せず、冬飼料充足率が維持されること。
     - 途中で国家の `fourCourseRotation` を `demonstrated` → `adopted` → `diffused` へ進めたとき、飢餓スパイクや頭数クラッシュを起こさず滑らかに Tier 1 へ移行すること。

---

## 10. 未確定事項・確認ポイント

1. **牛皮面積換算（$(W_{\text{cattle}} / 177)^{2/3}$）の採用タイミング**:
   - Tier 0（1300 年）では `1.00` のため影響なし。Tier 1 以降で履物需要が `2 足/人・年` に増えたときの皮革需給を均衡させるには面積換算が合理的だが、「牛 1 頭 = 皮 1 枚」の直感とトレードオフがある。Phase 1 から面積換算を入れるか、近世計測を見て判断するか。
2. **乳量（`dairyProductionPolicy.ts`）の Tier 連動**:
   - 本設計（Phase 1）では、1300 年のチーズ需給校正（[dairy-demand.md](../dairy-demand.md)）への波及を抑えるため乳量は現行固定（牛 500 L / 山羊 150 L / 羊 75 L）を維持し、近世・近代での乳量増産（Tier 1: 1.5× / Tier 2: 2.4× / Tier 3: 4.0×）は Phase 1 検証後の拡張として切り分ける。
3. **1300 年での可食肉減少（−30〜35%）の波及**:
   - 現行の `herdDiet.ts` と `slaughter.ts` は 18 世紀スコットランド基準の可食肉（牛 109.8 kg・羊 10.66 kg）を 1300 年地図でも使っていたため、Tier 0 統一で肉供給は約 0.67 倍になる。25 か月計測で湿潤地域の `herdDietShare` や町の肉購入・家計籠（肉魚区分）への影響を確認し、必要であれば `URBAN_MEAT_KG_PER_PERSON_YEAR` や屠畜率（`HERD_MEAT_OFFTAKE.share`）との整合を点検する。
4. **Phase 2（下流ボトルネック解消・史料用途追加）との接続**:
   - Phase 1 で獣脂の供給過大（+43%）を解消した後の残余剰・未充足状況を確認したうえで、[goods-balance-and-byproduct-audit.md](goods-balance-and-byproduct-audit.md) §5 Phase 2（農村の自家製ディップ蝋燭、町の資金制約による靴・革の品・蝋燭の未充足解消、造船グリージング・縮絨石鹸・役牛/水車潤滑・農耕牛馬具・鞴）へ進む。
