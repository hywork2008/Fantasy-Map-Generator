# 貴族領地経営・反抗・国内私戦 小規模地図較正計測（2026-12-12）

- **対象設計書**: [nobility-roster-ui-and-domain-governance.md](../plan/nobility-roster-ui-and-domain-governance.md) §8 Phase 6
- **計測スクリプト**: [auditNobilityGovernanceCalibration.mts](../../scripts/auditNobilityGovernanceCalibration.mts)
- **入力地図**: `docs/analytics/raw/nobility-governance-20261212/world-20261212.fmg`（`npm run fmg:small` 生成、`points: "1"`, `culturesSet: "european"`, `initialSettlementPattern: "standard"`, `historicalPeriod: "highMedieval"`, Economy / Nobility / Characters 拡張有効）
  - 規模: `cells.packLand = 2,379`（目安 3,500 以下）、`counts.burgs = 299`（目安 700 以下）、`counts.states = 23`、`counts.provinces = 76`、`economy.markets = 18`、初期現役非王領 `NobleHolding = 197`
- **計測期間**: 4 条件各 **36 か月**

## 1. 4 条件の計測サマリ（36 か月時点）

| 条件 | 所要時間 | 現役領地数（初期→36m） | 農村総人口変化 | 通貨保存則（`govChannelNet` / ops） | 36m 段階分布（`compliant` / `grumbling` / `evasion` / `taxRefusal` / `uprising`） | 平均好感 / 信頼 / 不穏 | 国内私戦（総数 / 決着） | 主君介入（`fined` / `none`） |
| --- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| **1. `peacetime`**（平時） | 303s | 197 → 197 | `5512.91 → 5536.63` (`+0.43%`) | **`0`** (17 ops) | `196 / 1 / 0 / 0 / 0` | `+0.67 / 55.38 / 9.70` | `3 / 2` | `0 / 3` |
| **2. `famine`**（凶作・較正前） | 290s | 197 → 197 | `5512.91 → 5536.63` (`+0.43%`) | **`0`** (17 ops) | `196 / 1 / 0 / 0 / 0` | `+0.67 / 55.38 / 9.70` | `3 / 2` | `0 / 3` |
| **3. `heavy_tax`**（重税・苛政） | 313s | 197 → 197 | `5512.91 → 5536.96` (`+0.44%`) | **`0`** (167 ops) | `98 / 0 / 0 / 99 / 0` | `-44.85 / 27.72 / 16.72` | `3 / 2` | `0 / 3` |
| **4. `border_conflict`**（国境紛争） | 443s | 197 → 767 | `5512.91 → 5525.67` (`+0.23%`) | **`0`** (41 ops) | `761 / 5 / 1 / 0 / 0` | `+0.06 / 54.97 / 10.08` | `10 / 10` | `5 / 5` (50%) |

## 2. 観測された振る舞いと較正結果

1. **通貨保存則の厳守**:
   - `governance.*`・`war.*`・`feud.*` の全口座移動（合計 242 ops）において、**全 4 条件すべて純増減 `govChannelNet = 0`** を達成した。
2. **重税・苛政（`heavy_tax`）のエスカレーションと人口移動**:
   - 苛政（`burdenCorvee = 4`, `customaryRentDelta = +0.10`, `forestAccessPolicy = "enclosed"`, `justicePolicy = "extortive"`）を課した半数 99 領地は、6 か月目 `compliant` → 12 か月目 `grumbling (98)` → 18 か月目 `evasion (98)` → 24 か月目 `taxRefusal (94)` → 36 か月目 `taxRefusal (99)` へと段階的に悪化した。
   - 逃散（`evasion`）によって近隣セルへ農村人口が移動しても、世界全体の農村総人口は保存された（`+0.44%`、平時 `+0.43%` と整合）。
   - `taxRefusal` 24 か月連続悪化で `uprising` へ到達するため、苛政を約 4 年放置すると武装蜂起へ至る現実的なペーシングになっている。
3. **国境紛争（`border_conflict`）の私戦決着と主君介入率**:
   - 開始時に発火させた国内私戦 10 件はすべて 36 か月以内に決着（`10 / 10`）。
   - 違法私戦・違反開戦に対する主君カウンタープレイは `fined: 5` / `none: 5`（介入率 **50%**）、対外領主戦争認可 `lordConflictAuthCount = 2` を確認した。
4. **凶作放置時の基礎不穏度較正（コード反映済み）**:
   - `famine` 条件の観測により、`stepHoldingGovernanceState()`（[governance.ts](../../src/extensions/nobility/holdings/governance.ts)）が `deltaUnrestPerYear > 0` のときのみ `disasterMultiplier` を掛けていたため、`opinion >= 0` の平穏領地では大凶作（`severe`）を救荒・減免なしで放置しても `unrest` が上がらない点が判明した。
   - 較正として、未救荒（`!relievedThisYear`）の `active` に `+4 * trustFactor / 年`、`severe` に `+10 * trustFactor / 年` の基礎不穏度加算を追加し、[governance.test.ts](../../src/extensions/nobility/holdings/governance.test.ts) で検証した。

## 3. 全量観測出力（Git 管理外 `docs/analytics/raw/`）SHA-256 一覧

| ファイル | サイズ (bytes) | SHA-256 |
| --- | --: | --- |
| `docs/analytics/raw/nobility-governance-20261212/calibration-peacetime.json` | 19,003 | `83d00d513b946a5fe360eb19294922ed7863974d5ffe7522e2761ef180846f01` |
| `docs/analytics/raw/nobility-governance-20261212/calibration-famine.json` | 19,000 | `d92c5c778fe776f6943095cc71819464b4267985fc2c9a89d2777b0ab199fd4f` |
| `docs/analytics/raw/nobility-governance-20261212/calibration-heavy_tax.json` | 19,324 | `7006cd200c44ca7a4d30b0ab622ea8c5f5d266642808dcaa72a46d5fb758ce5d` |
| `docs/analytics/raw/nobility-governance-20261212/calibration-border_conflict.json` | 19,265 | `d290b985ebbe6004141fef04b13ea957d6a96d9cf2523e92858fdae15a14c1fa` |
