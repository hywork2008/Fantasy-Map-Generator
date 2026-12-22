# 城・建物の建材価値算出 V2-2 校正・検証記録（2026-12-20）

[docs/plan/castle-valuation-from-materials.md](../plan/castle-valuation-from-materials.md) の段階 V2-2 として実施した、`goods-generator.ts` の建材単価是正（判断 7・案 B）および CLI 監査 `src/buildings/materials/castleValuationAudit.cli.test.ts`（`CE_CASTLE_VALUATION_AUDIT=1`）による計測・校正結果を記録する。

---

## 1. `goods-generator.ts` の建材品目是正（判断 7・案 B）

| 品目 | 変更前 | 変更後 | 根拠 |
| :--- | :--- | :--- | :--- |
| `Lime`（50 kg sack） | `value: 2`、`recipes: [{ Stone: 1 }]` | **`value: 0.15`**、**`recipes: [{ Stone: 0.09 }]`** | CaO 収率約 56%（50 kg ≒ 石灰石 90 kg = 0.09 pallet）。`craftDemandCalibration.ts` の 50 kg 労務定義と整合、原価率 60% で黒字維持 |
| `Slaked Lime`（50 kg sack） | `value: 3` | **`value: 0.25`** | `Lime`（0.15）＋消和労務に連動、原価率 60% |
| `Ceramics`（wain） | `value: 4` | **`value: 1.5`** | `Clay`（1）＋焼成労務（約 0.10 SP）＋利幅。下流（`Wine`・`Mead` 等）は原価低下方向で安全 |
| `Reeds`（25 kg bundle） | `value: 1` | **`value: 0.05`** | 25 kg 湿地草束を 2 SP/t 相当へ是正（茅葺き屋根 60 m² ≒ 4.2 SP）。下流（`Ropes`・`Paper`）は原価低下方向 |

`goods-generator.test.ts`（100 テスト）および `castleValuation.test.ts`（6 テスト）はすべて無修正で通過した。

---

## 2. 参照の城 23 城の計測結果（`castle-site-sourced`、`laborDailyWageSp = 0.018`）

### 2.1 校正ベンチマーク 3 城

| 城（参照 JSON） | 石積み体積 | 施工労務（人日・比率） | 資材費 | 労務費 | **合計（SP）** | 史料建築費（SP 換算） | 所見 |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **ハーレック城** (`harlech`) | 16,834 m³ | 439,683 日（**63%**） | 4,686 SP | 7,914 SP | **12,600 SP** | 13,300〜15,400 SP | 史料下限比 −5%。参照データに未配置の郭内木造建物（大広間・礼拝堂等 約 1,000〜1,500 SP）を加味すると史料レンジ中央と一致。労務比率 63% も史料（60〜70%）と整合 |
| **コンウィ城＋町壁** (`conwy`) | 37,816 m³ | 985,145 日（**63%**） | 10,267 SP | 17,733 SP | **27,999 SP** | 23,500〜24,300 SP | 史料上限比 +15%。町壁描画幅 2.4 m（実寸約 1.7 m）による過大分（約 +6,000 m³ ≒ +4,400 SP）を差し引くと約 23,600 SP で一致（一方、町壁の塔 21 基は参照データ未配置） |
| **ガイヤール城** (`gaillard`) | 18,709 m³ | 487,478 日（**63%**） | 5,088 SP | 8,775 SP | **13,862 SP** | 16,200〜19,400 SP | 史料下限比 −14%。岩盤掘削堀の土工および未配置の郭内建物・周辺施設を除いた石積み本体として妥当 |

### 2.2 その他の参照の城（抜粋）

- **小規模城郭**：ボディアム城 `4,148 SP`（5,529 m³）、ケリビュス城 `5,913 SP`（7,726 m³）、ブレッド城 `8,992 SP`（11,729 m³）
- **中規模城郭**：ベッリンツォーナ `10,685 SP`、コーフ城 `11,105 SP`、エディンバラ城 `13,758 SP`、ペイルペルテューズ城 `14,218 SP`
- **大規模城郭**：バンバラ城 `19,037 SP`、ビーストン城 `19,804 SP`、ホーエンツォレルン城 `21,892 SP`、ホーエンヴェルフェン城 `30,099 SP`
- **宮殿級**：シャンボール城 `77,723 SP`、アルハンブラ宮殿 `101,836 SP`、ヴェルサイユ宮殿 `306,743 SP`
- **石壁を持たない参照データ**：ブルタング（土塁要塞）・セビーリャのアルカサル（壁未配置）は `0 SP`

### 2.3 コンウィでの既存 `WALLS_PREMIUM` / `CITADEL_PREMIUM` との比較

コンウィの町を中世規模（人口約 1,500 人・約 300 戸、住宅価値 1,000〜1,500 SP）とした場合、現行 `settlementValuation.ts` の城壁・城塞プレミアム（`+40%`）は **400〜600 SP** にとどまり、建材積算値（**23,600〜28,000 SP**）の約 1/50 である。既存のプレミアム加算は一般都市の簡易倍率であり、実物再調達価値とは尺度が異なるため、判断 4（案 A）どおり V3 ではまず `burg.group === "fort"` のみに建材積算ベースを適用する方針が妥当である。

---

## 3. 独立した検証（部分史料・単体施設・パン屋）

- **コーフ城の Gloriette（独立検証）**：
  - ジョン王期の Pipe Rolls（1201–1202）記録：**£275 ≒ `445 SP`**
  - `FORT_FACILITY_CATALOG` の `fort.officers-hall`（18×10×11 m、2 階建石造居館）：**`504 SP`**（`mat = 234 SP`・`lab = 270 SP`）。校正に使っていない独立史料と **+13%** で一致。
- **その他主要施設（`FORT_FACILITY_CATALOG`）**：
  - `fort.well-cistern`: `30 SP`、`fort.barracks.small`: `212 SP`、`fort.chapel`: `347 SP`、`fort.gatehouse.small`: `459 SP`、`fort.keep-tower.small`: `701 SP`、`fort.gatehouse.twin`: `1,073 SP`、`fort.keep-tower.large`: `2,179 SP`
- **パン屋の例（`BAKERY_MATERIALS`）**：
  - 是正前（旧価格）の約 `140 SP` から、`urban-market` で **`71.3 SP`**（`furnishings` は別枠 **`1.9 SP`**）、`castle-site-sourced` で **`42.9 SP`** まで圧縮された。

---

## 4. 生成砦（`settlementGroup: "fort"`）の計測と V3 回帰近似式

### 4.1 人口帯・時代別の計測平均（各 2 シード平均）

| 時代 | 人口 | 石積み（m³） | 製材（m³） | 土工（m³） | 労務（人日） | 合計（SP） |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `earlyMedieval` | 50 / 150 / 300 / 600 / 1000 | 976〜8,118 | 2,497〜5,823 | 80 | 45k〜258k | **2,420〜10,762 SP** |
| `highMedieval` | 50 / 150 / 300 / 600 / 1000 | 33,665〜66,179 | 421〜1,938 | 80 | 879k〜1,736k | **25,223〜51,065 SP** |
| `lateMedieval` | 50 / 150 / 300 / 600 / 1000 | 41,293〜81,033 | 428〜1,858 | 80 | 1,077k〜2,122k | **30,809〜61,837 SP** |

### 4.2 様式別比較（人口 300・同一敷地を `restyleVectorCastle` で切替）

- `motte-bailey`: **11,158 SP**（`concentric` の約 24%）
- `bastion-citadel`: **33,995 SP**（`concentric` の約 73%）
- `norman-keep`: **38,802 SP**（`concentric` の約 84%）
- `concentric`: **46,449 SP**（基準 100%）

様式間の序列（`motte-bailey < bastion-citadel < norman-keep < concentric`）は建築史の実態と一致した。なお、CE 生成砦の `highMedieval` / `lateMedieval` が実在のハーレック城（12,600 SP）より大きく出る主因は、急斜面地形で基礎スカート（`segmentSkirtMeters`）が 10〜20 m 下方へ延びる区間が石積み体積へそのまま乗るためである。

### 4.3 V3（FMG `settlementValuation.ts`）用の軽量近似式

CE を開いていない FMG 地図上の `burg.group === "fort"` には、急斜面スカートの過大化を避けて**実在城ベンチマーク（ボディアム 4.1k・ケリビュス 5.9k・ハーレック 12.6k〜14k・バンバラ 19k SP）**と**生成砦の人口・様式スケーリング**を統合した次の物理量近似式（層 1 を生成して層 2 で評価）を採用する。

- 基準石積み体積（`highMedieval` 相当、守備隊人口 $P \ge 10$）：
  $$V_{\text{base}}(P) = 2{,}500 + 750\sqrt{P} \quad [\text{m}^3]$$
  - $P = 50 \to 7{,}800\text{ m}^3$（約 `5,900 SP`：ケリビュス・ボディアム級）
  - $P = 200 \to 13{,}100\text{ m}^3$（約 `9,900 SP`：コーフ・ブレッド級）
  - $P = 400 \to 17{,}500\text{ m}^3$（約 `13,200 SP`：ハーレック級）
  - $P = 1{,}000 \to 26{,}200\text{ m}^3$（約 `19,700 SP`：バンバラ・ビーストン級）
- 時代別の物理量倍率：
  - `earlyMedieval`（`motte-bailey` 主体）：石積み `0.15×`・製材 `0.25 × V_base / 5`・土工 `0.30 × V_base`（約 `0.25×` 相当）
  - `highMedieval`：石積み `1.00×`・製材 `0.025 × V_base`
  - `lateMedieval`（`concentric`）：石積み `1.20×`・製材 `0.025 × V_base`
  - `earlyModern` / `renaissance` 以降（`bastion-citadel`）：石積み `0.75×`・土工 `0.40 × V_base`・製材 `0.020 × V_base`
- 評価層は `evaluatePhysicalBill(bill, { profile: "castle-site-sourced", prices, laborDailyWageSp })` を共通利用するため、FMG の石材・木材価格や `laborDailyWageSp` 設定と常に一貫する。
