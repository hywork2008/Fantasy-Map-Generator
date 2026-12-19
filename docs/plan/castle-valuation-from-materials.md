# 城・建物の施設・建材量からの価値算出（Castle & Building Valuation from Materials）

| 項目 | 内容 |
| :--- | :--- |
| 作成日 | 2026-12-20 |
| 状態 | 段階 V2-2 完了（2026-12-20、`goods-generator.ts` の建材品目是正と校正・検証を完了し [castle-valuation-v2-2-20261220.md](../analytics/castle-valuation-v2-2-20261220.md) に記録。次は段階 V3 の FMG `settlementValuation.ts` への反映へ進む） |
| 対象 | 共通建材層（`src/buildings/materials/`）・CE meshless（`src/city-editor`）・MV（`src/model-viewer`）・FMG 経済（`src/extensions/economy`） |
| 関連 | [ce-meshless-real-castle-references.md](ce-meshless-real-castle-references.md)（実在の城の参照データ）、[ce-meshless-fort-interior-facilities.md](ce-meshless-fort-interior-facilities.md)（砦の施設カタログ）、[goods-physical-units.md](goods-physical-units.md)（FMG 品目の物理単位）、[labor-per-good.md](labor-per-good.md)（1300 年の賃金基準）、[urban-housing-system.md](urban-housing-system.md)（都市の住宅価値評価）、[model-viewer-materials-guide.md](../model-viewer-materials-guide.md)（MV モデル作製時の建材・内装資材算定作業指示書） |

---

## 0. 結論

- 城や建物の必要資材と価値の算出を、**「層 1：物理的な建材・労務表（`PhysicalMaterialBill`）」**と**「層 2：FMG 単位・価値評価層（`evaluateMaterialBill`）」**の 2 層に明確に分離する。
  - **層 1（物理量）**は、石材（kg）・石灰（kg）・木材/製材（m³）・煉瓦（m³）・釘（kg）・鉄（kg）・鉛（kg）・茅/瓦/ガラス（m²）・土工（m³）および施工労務（人日）を、現地調達の有無に関わらず**実物の物理量そのまま**で出力する。
  - **層 2（評価）**は、物理量を FMG の品目単位へ変換したうえで、**現地調達率（`siteSourcedShare`：堀の掘削岩転用など）**と**労務単価（`laborDailyWageSp`）**および FMG の建材価格を掛けて価値（SP）を算出する。史料による校正は層 2 のパラメータだけで行い、層 1 の物理量を歪めない。
- CE の城は `CastleKitInput`（生成された城）または `VectorCityDocument`（参照の城・手動編集文書）の 3 次元寸法から物理量を積算する。
- MV（Model Viewer）で表示する単体モデル（建物・施設・城郭部品）は、描画軽量化で省略される内部構造（n 階建ての各階の床・階段・小屋組・基礎など）も含めた物理量を、**モデル作製前の構造調査段階で宣言的メタデータ（`ModelMaterialSpec`）として定義**する（§6）。家具や職人の工具は建材（`structure`）とは別に内装用（`furnishings`）として計上し、皮なめし場の皮やパン屋のパンなど建物に固定しない加工対象品・在庫は含めない。
- 進め方は **V1（本書＋作業指示書の確定）→ V2（共通モジュール `src/buildings/materials/` の実装と参照城・生成砦での校正）→ V3（FMG `settlementValuation.ts` への反映）** の順とする。

---

## 1. 目的と範囲

### 1.1 目的

1. CE の城の施設（`CastleKitInput`・`FORT_FACILITY_CATALOG`、および参照の城の `VectorCityDocument`）から、**必要な建材の物理量と施工労務（層 1）**および**FMG 単位数・資産価値（層 2）**を再現性よく算出できるようにする。
2. MV で表示する単体モデルについても、描画時に省略される内部構造を含めた**建材（`structure`）**と、家具・職人の工具などの**内装用（`furnishings`）**を分けて物理量・FMG 単位・価値（SP）を確認できるようにする。
3. 校正済みのモデルを、現在 `burg.group === "fort"` を `null` として除外している FMG の都市価値評価（`src/extensions/economy/generators/settlementValuation.ts`）へ反映できるようにする。

### 1.2 範囲外（本設計では扱わない）

- 城の建設に伴う月次の市場在庫引き落としや建設雇用の動的シミュレーション（将来拡張の入力として、層 1 の `PhysicalMaterialBill` と層 2 の `FmgMaterialBill` をそのまま流用できる形にする）。
- メッシュあり（mesh-first）CE への対応。
- 城の維持費・守備隊給与の算出（本設計は建設・再調達価値のみを扱う）。

---

## 2. 史料の根拠と FMG 通貨・建材単価の基準

### 2.1 通貨・賃金基準

- **通貨基準**（`src/extensions/economy/generators/goods-generator.ts` の `Silver Ingot`：`value: 5`、`unit: "kg"`）：`1 SP ≒ 銀 0.2 kg（200 g）`。1300 年頃のイングランド・ポンド `£1`（240 ペンス × 約 1.35 g ≒ 銀 324 g）は **`£1 ≒ 1.62 SP`** に相当する。
- **賃金基準**（[labor-per-good.md](labor-per-good.md) §10・[wage-multiple-1300.md](wage-multiple-1300.md)）：1300 年の FMG 既定賃金（倍率 5）で働き手 1 人・月 ≒ `0.143 SP`、1 か月 `20.8` 労働日として一般労働者の基準日当は約 `0.0069 SP/人日`。本設計では、1300 年イングランドの石工・人夫の混合平均日当（約 2.7 ペンス/日 ≒ **`0.018 SP/人日`**）を既定の労務日当（`laborDailyWageSp`）とし、**変更可能な設定項目**として切り出すことで、将来の UI 追加と値変更時の即時再計算を容易にする（判断 6・案 B）。

### 2.2 史料の整理（参照の城 24 城のうち会計記録が残る城）

[ce-meshless-real-castle-references.md](ce-meshless-real-castle-references.md) §6.1 の 24 城（および §6.3 の追加城）のうち、建築費の一次史料が残る城を「校正用ベンチマーク」と「部分史料のみ（初期校正には使わない）」に分ける。

#### A. 初期校正のベンチマークに使う 3 城（築城全体の会計簿が残る）

| 城（参照 ID） | 築城時期 | 一次史料 | 史料の建築費 | FMG 換算（SP） | 参照データ上の注意 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **ハーレック城** (`harlech`) | 1283–1289 | イングランド財務府会計簿（Pipe Rolls E 372 / Particulars E 101、A. J. Taylor 集計） | 約 £8,190（主工事）〜£9,500（付帯込み） | **13,300〜15,400 SP** | **城単体**。基準として最も純度が高い |
| **コンウィ城と町の城壁** (`conwy`) | 1283–1287/89 | 同上 | 約 £14,500〜£15,000 | **23,500〜24,300 SP** | 城本体と約 1.3 km の町壁が合算計上。**参照データには町壁の塔（実物 21 基）が含まれておらず、町壁の描画幅（2.4 m）も実寸（約 1.7 m）より太い** |
| **ガイヤール城** (`gaillard`) | 1196–1198 | ノルマンディー財務府会計簿（Norman Exchequer Rolls） | 地域予算 48,878 リーヴル（城本体推定 £10,000〜£12,000） | **16,200〜19,400 SP** | 4 リーヴル・アンジュヴァン ≒ £1。城本体のみの切り分けには推定幅がある |

#### B. 部分史料・別時代史料が残る城（V2 以降の個別検証にのみ参照し、初期校正には使わない）

| 城 | 残存史料の概要 | 初期校正に使わない理由 |
| :--- | :--- | :--- |
| **コーフ城** (`corfe`) | ジョン王・ヘンリー 3 世期の Pipe Rolls（居館 Gloriette 建設費 £275、治世合計 £500 超など） | 築城全体ではなく部分的な増築・改修費のみ（単体施設の妥当性確認には有用） |
| **バンバラ城** (`bamburgh`) | 12〜13 世紀の Pipe Rolls（壁・門・倉庫の改修・維持費） | 同上 |
| **ビーストン城** (`beeston`) | 王領編入後（ヘンリー 3 世・エドワード 1 世期）の工事記録 | 創築時（チェスター伯期）の会計簿が欠落 |
| **エディンバラ城** (`edinburgh`) | スコットランド財務府会計簿（大広間 1511 年頃、ハーフムーン砲台 1573–1588 年など） | 数世紀にわたる増改築の累積で、単一工事の総計が取れない |
| **ベッリンツォーナ** (`bellinzona`) | ミラノ公国（スフォルツァ家）公文書館の 1486–1487 年二重壁（Murata）再建記録 | 参照データのカステルグランデ全体ではなく壁の一部改修記録 |
| **ケーニヒシュタイン要塞** (`konigstein`) | ザクセン選帝侯による 1589 年以降の近世要塞化記録 | 近世要塞であり、かつ参照データ未作成（保留中） |
| **ホーエンツォレルン城** (`hohenzollern`) | 1850–1867 年のプロイセン王室再建予算（ターラー建て） | 19 世紀のネオゴシック再建で中世築城の尺度と異なる |
| **ヴェルサイユ宮殿**・**ノイシュヴァンシュタイン城**（§6.3） | 王室建築会計（Comptes des Bâtiments du Roi 等）・19 世紀建設費記録 | 守りの城ではなく宮殿であり、近世・近代の装飾費が支配的 |

※ ボディアム城（私領城郭で会計簿散逸）、ケリビュス城・ペイルペルテューズ城・ホーエンヴェルフェン城・ボイニツェ城・ブレッド城などは築城当時の会計簿がほぼ残っていない。

### 2.3 FMG の建材・内装品目と物理単位・既定価格

`src/extensions/economy/generators/goods-generator.ts` および [goods-physical-units.md](goods-physical-units.md) の実定義に合わせる。

| 品目キー | `Good.name` | FMG 単位 | 1 単位の物理量（層 1 → 層 2 換算） | 既定 `value` | 主な用途 |
| :--- | :--- | :--- | :--- | :---: | :--- |
| `stone` | `Stone` | `pallet` | `1,000 kg`（1 t） | `1` | 基礎・幕壁・塔・主塔・橋脚の石積み |
| `marble` | `Marble` | `pallet` | `1,000 kg`（1 t） | `8` | 高級装飾・宮殿・礼拝堂の石材 |
| `lime` | `Lime` | `sack` | `50 kg` | `2` | 石灰モルタル・漆喰 |
| `wood` | `Wood` | `pile` | `10 m³`（約 6.5 t） | `1` | 足場・丸太柵・粗材・石灰焼成燃料 |
| `timber` | `Timber` | `beam` | `7.5 m³` | `3` | 柱・梁・床板・階段・小屋組・跳ね橋・家具 |
| `brick` | `Brick` | `wain` | 暫定 `1.5 m³`（煉瓦積み体積。`goods-physical-units.md` では個数予定のため V2 で暫定定数化） | `2` | 煉瓦壁・近世稜堡・窯 |
| `firebrick` | `Firebrick` | `wain` | 暫定 `1.5 m³` | `6` | 鍛冶炉・高温窯の耐火部（工業・高温炉向け） |
| `nails` | `Nails` | `keg` | `100 kg` | `3` | 木造の釘・一般建築金物 |
| `ironIngot` | `Iron Ingot` | `wagon` | `1,000 kg`（1 t） | `8` | 城門の落とし格子・大蝶番・補強鉄帯・石工工具消耗・金床 |
| `leadIngot` | `Lead Ingot` | `wagon` | `1,000 kg`（1 t ≒ 1 fother） | `7` | 主塔・塔・礼拝堂の防水鉛屋根 |
| `reeds` | `Reeds` | `bundle` | `25 kg`（`goods-physical-units.md` 準拠。茅葺き約 `35 kg/m²` 換算で **約 `0.71 m²`/bundle**） | `1` | 茅葺き屋根 |
| `ceramics` | `Ceramics` | `wain` | 暫定 `465 kg`（穀物 wain の流用、`goods-physical-units.md` では個数予定。中世平瓦約 `70 kg/m²` 換算で **暫定約 `6.6 m²`/wain**） | `4` | **屋根瓦（瓦は `Ceramics` に一本化）**・内装器 |
| `glass` | `Glass` | `wain` | 暫定 `10 m²`（板ガラス面積） | `6` | 高級建築・礼拝堂の窓ガラス |
| `cloth` | `Cloth` | `wardrobe bolt` | `4,000 kg`（1,000 揃い相当） | `98` | 内装用（寝具・天蓋・祭壇布などごく少量） |
| `copperIngot` | `Copper Ingot` | `wagon` | `1,000 kg`（1 t） | `8.5` | 内装用（銅釜・醸造設備・高級屋根） |
| `tools` | `Tools` | `set` | `500 kg` | `14` | 内装用（工房の職人工具一式） |

### 2.4 既存都市評価とのスケール整合

`src/extensions/economy/generators/settlementValuation.ts`（`getBurgSettlementValue`）では、住宅 1 戸あたり約 **2〜5 SP** で評価される。ただし、**現行の住宅 `unitCost` は資材費のみを含み施工労務を含まない**のに対し、本設計の城・MV モデルの価値は施工労務を含む点に注意が要る。この前提の違いを踏まえたうえで、人口 1,000 人（約 200 戸）の町の住宅資材価値（**600〜1,000 SP**）に対し、ハーレック城（約 **13,300〜15,400 SP**、労務込み）は中世住宅の資材価値の数千戸分（実勢の労務込み住宅 £1〜3 ≒ 1.6〜4.9 SP で見ても約 3,000〜7,000 戸分）に相当する。中世イングランド王国の年間経常歳入（£30,000〜£50,000 ≒ 50,000〜80,000 SP）と比べると、ハーレック城の **6 年間の総工費** が年間経常歳入の約 2〜3 割に当たるという史実の規模感と整合する。

---

## 3. 層 1：施設・構造要素からの幾何体積と物理量の積算

積算の入口は `CastleKitInput`（生成された城）、`VectorCityDocument`（参照の城・手動編集文書）、および `ModelMaterialSpec`（MV 単体モデル、§6）の 3 経路とし、すべて共通の **物理建材・労務表（`PhysicalMaterialBill`）** を出力する。

### 3.1 `CastleKitInput`（生成された城）からの積算規則

`src/buildings/fortresses/castleKit.ts` の実定義に沿って各要素を積算する。

| 要素（型） | 体積・面積の算出式 | 充填率・資材種別 | コード整合・重複補正 |
| :--- | :--- | :--- | :--- |
| **幕壁・内郭壁** (`KitWall`) | 各区間の延長 $L_i \times \text{thicknessMeters} \times (\text{heightMeters} + \text{skirt}_i)$ | `material === "stone"` → 石積み `1.0`。<br>`material === "timber"` → 木造 `0.60` | `segmentSkirtMeters[i]` 優先、無ければ `skirtMeters ?? 0`。**壁線が塔の平面（円または正方形）の内部を通る長さ（弦の長さ $L_{\text{overlap}}$）× 壁厚 × $\min(H_{\text{wall}}, H_{\text{tower}})$ の重複体積を差し引く**（壁の端の塔では $r$、中間では最大 $2r$） |
| **塔** (`KitTower`) | 底面積 $A \times (\text{heightMeters} + \text{skirtMeters})$。<br>`drum` / `gun` は $\pi r^2$、`square` / `watch` は $(2r)^2$ | `watch`（木造物見塔）→ 木造 `0.25`。<br>`drum` / `square` / `gun` → 石積み `0.55` ＋ 各階床の製材 $0.08 \times A \times N$ | 階数 $N = \max(1, \lfloor H / 4.0 \rfloor)$。`drum` / `square` の石造塔は屋上防水の鉛板 `35 kg/m²` × $A \times 0.6$（胸壁内側の屋根面積）を加算 |
| **稜堡** (`KitBastion`) | 多角形面積 $A$、外周長 $P$、高さ $H$ | 外周被覆（石積みまたは煉瓦）：$P \times 2.0 \times H$。<br>内部盛土（土工）：$\max(0, A \times H - V_{\text{revet}})$ | `bastion-citadel` で使用 |
| **郭内建物** (`KitBuilding`) | 多角形面積 $A$、外周長 $P$、高さ $H$、階数 $N$（`FORT_FACILITY_CATALOG` があれば `storeys`、無ければ $\max(1, \lfloor H / 3.5 \rfloor)$） | 下表（3.1.1）の区分別ルールを適用 | `fortFacilityId` があれば `ModelMaterialSpec` 登録済みの施設はその宣言値を優先し、未登録時のみ幾何積算を使う |
| **城門** (`KitGate`) | 壁の開口部は幕壁と相殺せず、門扉・落とし格子・補強枠を固定加算 | `material === "stone"` → 石積み `+15 m³`・製材 `+4 m³`・鉄 `+400 kg`。<br>`timber` → 製材 `+3 m³`・鉄 `+100 kg` | 独立した門楼（`fort.gatehouse.*`）は建物側で別途積算 |
| **外堡** (`KitOutwork`) | `outline` の周長 $P$ から通路開口幅（`passages.length × widthMeters`）を引いた有効延長 $P_{\text{eff}} \times \text{thickness} \times (\text{height} + \text{skirt})$ | `castleKit.ts` の定数 `OUTWORK` に一致させる：<br>`barbican` → 厚 `1.4 m`・高 `6.0 m`・石積み `1.0`。<br>`ravelin` → 厚 `3.0 m`・高 `3.5 m`・外皮石積み `0.35` ＋ 土工 `0.65` | **`KitOutwork.widthMeters` は壁厚ではなく通路幅**（`castleKit.ts` L539–570） |
| **モット** (`KitMotte`) | 円錐台体積 $\frac{\pi H}{3}(R^2 + Rr + r^2)$ | 土工 `1.0` | 盛土体積として計上 |
| **橋・高架・階段** (`KitBridge`) | 長さ $L = \|\text{to} - \text{from}\|$、幅 $W$、橋脚高 $H_{\text{pier}}$ | `viaduct` → 石積み $L \times W \times (2.5 + 0.35 \times H_{\text{pier}})$。<br>`stone-arch` → 石積み $L \times W \times 2.2$。<br>`drawbridge` → 製材 $L \times W \times 0.45$ ＋ 鉄 `+300 kg`。<br>`ramp` / `stair` → `material` に応じ石積みまたは土工 | `pierFloorMeters` から $H_{\text{pier}}$ を算出 |

#### 3.1.1 `KitBuilding`（`FORT_FACILITY_CATALOG` 対応）の区分別ルール

| 区分 | 該当する `fortFacilityId` / `kind` | 石積み（m³） | 製材（m³） | 屋根・固有加算 |
| :--- | :--- | :--- | :--- | :--- |
| **重厚石造（主塔・門楼）** | `fort.keep-tower.*`・`fort.gatehouse.*`・`fort.barbican-gate`・`fort.guard-post` / `keep` | $A \times (H + \text{skirt}) \times 0.45$ | $A \times N \times 0.12$ | `roof === "battlements"` は鉛板 `35 kg/m²` × $A \times 0.7$。門楼は鉄 `+500 kg` |
| **石造居館・礼拝堂** | `fort.officers-hall`・`fort.chapel` / `hall`・`chapel`・`residence` | $P \times 0.9 \times (H + \text{skirt}) \times 0.85$ | $A \times (N \times 0.10 + 0.18)$ | `chapel` は鉛板 `35 kg/m²` × $A \times 1.1$（または瓦 `1.25 A`） |
| **石壁＋木造兵舎・兵站** | `fort.barracks.*`・`fort.curtain-barracks.module`・`fort.granary`・`fort.infirmary`・`fort.armory-smithy` / `barracks`・`service` | $P \times 0.65 \times (H + \text{skirt}) \times 0.85$ | $A \times (N \times 0.10 + 0.15)$ | 屋根瓦 `1.25 A`（m²）。`armory-smithy` は炉の石/煉瓦 `+6 m³`（金床・工具は `furnishings`） |
| **軽構造・木造主体** | `fort.stables` / `timber-keep` | `stables`: 基礎のみ $P \times 0.5 \times 1.5$。<br>`timber-keep`: `0` | $A \times (N \times 0.18 + 0.22)$ | 屋根茅または瓦 `1.25 A`（m²） |
| **井戸・貯水槽** | `fort.well-cistern` / `roof === "well"` | 石枠・貯水槽 `35 m³` | 上屋 `3 m³` | 岩盤・井戸掘削として土工 `80 m³` |

### 3.2 `VectorCityDocument`（参照の城・手動編集文書）からの積算規則

参照の城（`src/city-editor/data/references/castles/*.json`）のように `FortressPlan` を持たない文書では次を読む。

1. **幕壁**（`doc.paths` のうち `role === "wall"`）：区間延長 $L$、幅 $W = \text{leftMeters} + \text{rightMeters}$、既定壁高（内郭 `11 m`、外郭・町壁 `8 m`、単郭 `10 m`）。壁上の塔との重複体積は 3.1 と同様に差し引く。
2. **塔・主塔・門楼**（`doc.placements` のうち `display.provenance === "massing"` かつ町屋 `reference:house:*` 以外）：面積 `120 m²` 未満を塔（充填率 `0.55`）、`120 m²` 以上を主塔・門楼（充填率 `0.45`）として積算する。`reference:house:*` は除外する。
3. **門**（`doc.connections.gates`）：門 1 基あたり `KitGate` と同じ固定加算を適用する。

### 3.3 幾何体積 → 層 1（物理的な建材・労務表）の換算定数

ここは**物理法則・建築実測に基づく実量のみ**を扱い、市場調達率や価格調整は混ぜない。

| 構造体積 1 m³ あたり | 石材 (`stoneKg`) | 石灰 (`limeKg`) | 煉瓦 (`brickM3`) | 粗材/足場 (`woodM3`) | 製材 (`timberM3`) | 釘 (`nailsKg`) | 鉄 (`ironKg`) | 労務 (`laborPersonDays`) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **石積み 1 m³**（砂岩・石灰岩、モルタル 20%） | `2,200 kg` | `75 kg` | `0` | `0.35 m³` | `0` | `0` | `2 kg`（工具消耗） | `26 人日` |
| **煉瓦積み 1 m³** | `0` | `90 kg` | `1.0 m³` | `0.25 m³` | `0` | `0` | `1 kg` | `16 人日` |
| **木造・製材 1 m³**（床・小屋組・木柵） | `0` | `0` | `0` | `0.20 m³`（端材・仮設） | `1.0 m³` | `3 kg` | `2 kg` | `8 人日` |
| **土工 1 m³**（堀掘削・モット・稜堡盛土） | `0` | `0` | `0` | `0.05 m³`（土留め等） | `0` | `0` | `0.5 kg`（鶴嘴等消耗） | `1.5 人日` |

- 石灰 `75 kg/m³`（`1.5 sack`）は、モルタル比 20%（0.2 m³/m³）× 石灰：砂 ≒ 1：3 の実量である。
- 石積み労務 `26 人日/m³` は、ハーレック城の主工事費 £8,190 のうち労務比率 65%（A. J. Taylor の分析：現金支出の 60〜70% が賃金）を石工・人夫の混合平均日当 2.7 ペンス（£0.01125/日）で割った延べ約 47 万人日を、参照データの石積み約 18,300 m³ で割った値（約 25.8 人日/m³）に基づく。
- 木造の釘 `3 kg/m³` は、中世の木造・半木骨造が木栓（ダボ・ほぞ）を主体とし釘の使用量が近代（10 kg/m³ 前後）より少ない実態（2〜5 kg/m³）に合わせる。
- 屋根の鉛板は `35 kg/m²`（厚さ約 3 mm の中世鋳造鉛板）を別途加算する。

---

## 4. 層 2：FMG 単位への変換と価値評価（史料校正層）

### 4.1 物理量 → FMG 単位の純粋変換

層 1 の `PhysicalMaterialBill` を §2.3 の物理単位表で割り、**総必要 FMG 単位数（`totalMaterials: FmgMaterialBill`）**を出す。これは「城や建物を建てるのに物理的に必要な資材の総量」を表す。

### 4.2 価値（SP）の評価式（現地調達率と労務単価）

史料の築城会計簿（A. J. Taylor の分析）では、石材・石灰石・粗材の大半は王領・領主領の石切場や城の堀の掘削岩・近隣森林から現地調達されており、現金支出の **60〜70% が労務費（人件費）**、残りが輸送・金属・購入資材である。
これを再現するため、評価層では品目ごとに**現地調達率 $s_g \in [0, 1]$**（`siteSourcedShare`）を適用し、市場購入分の建材費と施工労務費を合算する。

$$
V_{\text{materials}} = \sum_{g} q_g \cdot (1 - s_g) \cdot p_g
$$

$$
V_{\text{labor}} = L_{\text{days}} \cdot w_{\text{day}}
$$

$$
V_{\text{total}} = V_{\text{materials}} + V_{\text{labor}}
$$

- **現地調達率の既定プロファイル（`ValuationProfile`）**：
  - **`castle-site-sourced`（城郭・砦の既定）**：`stone: 0.90`（堀の掘削岩・現地石切場）、`lime: 0.90`（現地石灰窯）、`wood: 0.80`（領主林）、その他（`timber`・`brick`・`nails`・`ironIngot`・`leadIngot`・`ceramics`・`glass`・`reeds`）は `0.0`（全量市場調達）。
  - **`urban-market`（都市の町家・工房の既定）**：基本は全品目 `0.0`（市場購入）。
- **建材単価の扱い（判断 7・案 B）**：
  - FMG の `goods-generator.ts` では現在 `Lime` が `50 kg = 2 SP`（`40 SP/t`、レシピ `{ Stone: 1 }`）、`Ceramics` が陶器全般の `4 SP/wain`、`Reeds` が `1 SP/bundle` となっており、建築資材として桁違いに高い。
  - 評価層での独自上書きは行わず、**`goods-generator.ts` 側の価格とレシピ自体を是正する**（判断 7・案 B）。評価モジュール（V2-1）は常に渡された FMG 価格表をそのまま使う純粋関数とし、`goods-generator.ts` の是正は経済全体への影響計測を伴うため段階 V2-2 の校正と合わせて（または独立の経済修正として）実施する。
- **労務単価 $w_{\text{day}}$（判断 6・案 B）**：
  - 既定値 **`laborDailyWageSp = 0.018`**（SP/人日、1300 年史料の混合平均約 2.7 ペンス/日）。
  - 層 1（`PhysicalMaterialBill`）と層 2（`evaluatePhysicalBill`）を分離し、`laborDailyWageSp` を独立した設定パラメータとして受け取る設計にする。これにより、後から UI に設定欄を追加し、物理量の再積算なしで値変更に応じた再計算を即座に行える。

#### 目標パラメータでの石積み 1 m³ の内訳確認（`castle-site-sourced`、`goods-generator.ts` の石灰単価是正後［目安 `0.15 SP/sack`］）

- **施工労務**：`26 人日 × 0.018 SP = 0.468 SP`（**約 64%** — 史料の 60〜70% と一致）
- 購入石材（10%）：`2.2 pallet × (1 - 0.90) × 1 SP = 0.220 SP`（約 30%）
- 購入石灰（10%）：`1.5 sack × (1 - 0.90) × 0.15 SP = 0.023 SP`（約 3%）
- 購入粗材（20%）：`0.035 pile × (1 - 0.80) × 1 SP = 0.007 SP`（約 1%）
- 工具消耗鉄：`0.002 wagon × 8 SP = 0.016 SP`（約 2%）
- **合計**：約 **`0.734 SP/m³`**（労務が 64%、資材が 36%）

---

## 5. 実在 3 城による校正ベンチマーク（V2-2 の基準）

※ 以下の 3 城は「検証」ではなく、**層 2 のパラメータ（`siteSourcedShare`・`laborDailyWageSp`）を合わせるための校正ベンチマーク**である。真の妥当性検証は V2-2 において、部分史料が残る城（コーフ城の Gloriette 等）および生成砦の人口帯・様式別の分布を用いて行う。

| 城（参照 JSON） | CE 参照データから積算した概算石積み体積 | 史料建築費（SP 換算） | 参照データ側の前提・誤差要因 |
| :--- | :---: | :---: | :--- |
| **ハーレック城** (`harlech.json`) | 約 18,300 m³（§3.2 既定壁高 8 m / 11 m 時。<br>外郭 6 m・内郭 12 m なら約 17,800 m³） | **13,300〜15,400 SP** | 壁高は仮定値。郭内木造建物の実測は未配置 |
| **コンウィ城＋町壁** (`conwy.json`) | 約 41,200 m³（描画幅 2.4 m そのまま）<br>約 34,000 m³（町壁厚 1.7 m 補正時） | **23,500〜24,300 SP** | **町壁の塔（実物 21 基）が参照データに未配置**。描画幅の太さによる過大評価と塔欠落による過小評価が打ち消し合うため、補正の扱いを V2-2 で明示的に検証する |
| **ガイヤール城** (`gaillard.json`) | 約 19,000 m³ | **16,200〜19,400 SP**（城本体推定） | 外郭・中郭の掘削堀（岩盤掘削土工）が大きく、土工分を加味する必要がある |

### 段階 V2-2 の校正で確認する項目

1. **参照 3 城での層 2 パラメータ校正**：ハーレック城を最優先基準とし、コンウィ（塔 21 基欠落・壁厚の注記付き）・ガイヤール（岩盤堀の土工込み）との整合を確認する。
2. **独立した検証（部分史料・生成砦）**：
   - コーフ城の Gloriette（£275 ≒ 445 SP）など、単体施設の史料と `FORT_FACILITY_CATALOG` 施設の算出値を比較する。
   - 生成砦（`fort`）の人口 50・200・500・1,000 人および様式別（`motte-bailey`・`norman-keep`・`concentric`・`bastion-citadel`）の分布を計測し、`docs/analytics/` に記録する。

---

## 6. MV 単体モデルの建材・内装資材仕様（`ModelMaterialSpec`）

MV（Model Viewer）で表示する単体モデル（建物・工房・城郭部品など）の建材総量と価値を扱うための設計である。モデル作製時の具体的な算定手順・仕分け基準・検算例は別途 [docs/model-viewer-materials-guide.md](../model-viewer-materials-guide.md) に定める。

### 6.1 基本原則：構造調査に基づく「物理量」の宣言

- 3D モデルは表示軽量化のため、n 階建ての各階の床・天井・階段・間仕切り・小屋組・基礎といった内部構造を省略して作られることが多い。また、`low` と `high` の品質ティアでポリゴン構成は変わるが、実在する建物としての必要建材量は同じである。
- そのため、3D メッシュの体積から逆算せず、**モデル作製前の構造調査段階で、省略部分も含めた物理量（kg・m³・m²・人日）を `ModelMaterialSpec` として宣言**する。
- **FMG 単位数や SP 価格はモデル側に直接書かない**。換算係数を V2 以降で調整しても全モデルを書き直さずに済むよう、物理量のみを宣言し、FMG 単位・SP への変換は共通モジュール（§7）が一元的に行う。
- `ModelMaterialSpec` が未定義の既存モデルには、`placementEnvelope`・`size` や §3 の幾何積算によるフォールバック概算を返し、MV 上で `source: "declared"` か `"estimated"` かを区別する。

### 6.2 3 区分の境界（建材・内装用・対象外）

| 区分 | フィールド | 対象 |
| :--- | :--- | :--- |
| **建材（躯体・固定構造）** | `structure` | 基礎・壁・各階の床梁と床板・階段・小屋組・屋根・建具・造り付け炉/窯/煙突など、建物本体と一体に建築・固定される資材（3D で省略した内部構造を含む） |
| **内装用（家具・工具・設備）** | `furnishings` | 机・椅子・寝台・棚・作業台・金床・鞴・織機・祭壇・職人工具（`Tools`）など、建物の用途を成立させる家具・備品・工具。建材とは別枠で計上し、内訳と合算の両方を見られるようにする |
| **対象外（含めない）** | — | 皮なめし場の皮、パン屋に並ぶパン・小麦粉、鍛冶屋の仕掛品・鉄在庫、倉庫の備蓄穀物・酒樽の中身、市場の商品、人物・家畜など、**建物に固定しない加工対象品・在庫・消耗品・生物** |

### 6.3 対象モデルの区分と再利用部品（`basedOn`）の扱い

- **対象**：建物、工房、城郭・要塞部品、橋梁、固定施設（`kind` が建築・構造物に属するモデル）。
- **対象外（本設計の範囲外）**：船舶、乗り物、兵器、樹木、単独の小物（中身入り木箱・商品陳列など）。
- **再利用部品（`basedOn`）**：固定構造・設備の部品モデルを再利用している親モデルは、部品側の `ModelMaterialSpec` を合算できるが、樽や木箱の中身など加工対象品・在庫は合算しない。

---

## 7. モジュール構成と型仕様

### 7.1 置き場所と共通型（段階 V2）

CE・MV・FMG 経済の 3 者から参照されるため、置き場所は `src/city-editor/` ではなく共通層の **`src/buildings/materials/`** とする。

- `src/buildings/materials/types.ts`：共通型（`BuildingGoodKey`・`PhysicalMaterialBill`・`FmgMaterialBill`・`ModelMaterialSpec`・`ValuationProfile`・`MaterialValuationResult`）
- `src/buildings/materials/valuation.ts`：層 1 → 層 2 の変換・価格評価（`physicalToFmgUnits`・`evaluatePhysicalBill`・`DEFAULT_FMG_BUILDING_PRICES`）
- `src/buildings/materials/castleValuation.ts`：`CastleKitInput`・`VectorCityDocument` からの物理量積算（`estimateCastleKitPhysicalBill`・`estimateDocumentCastlePhysicalBill`・`evaluateCastleKit`・`evaluateDocumentCastle`）

```ts
export type BuildingGoodKey =
  | "stone"
  | "marble"
  | "lime"
  | "wood"
  | "timber"
  | "brick"
  | "firebrick"
  | "nails"
  | "ironIngot"
  | "leadIngot"
  | "reeds"
  | "ceramics"
  | "glass"
  | "cloth"
  | "copperIngot"
  | "tools";

/** Layer 1: Physical quantities & construction labor (independent of FMG unit conversions or market prices). */
export interface PhysicalMaterialBill {
  stoneKg?: number;
  marbleKg?: number;
  limeKg?: number;
  woodM3?: number;
  timberM3?: number;
  brickM3?: number;
  firebrickM3?: number;
  nailsKg?: number;
  ironKg?: number;
  leadKg?: number;
  reedsM2?: number;
  ceramicsM2?: number;
  glassM2?: number;
  clothKg?: number;
  copperKg?: number;
  toolsKg?: number;
  earthworkM3?: number;
  laborPersonDays?: number;
}

/** Layer 2: FMG catalog units (unified across CE and MV). */
export type FmgMaterialBill = Partial<Record<BuildingGoodKey, number>>;

export interface ModelMaterialSpec {
  /** Building shell & fixed internal structure (including floors/stairs/trusses omitted in 3D). */
  structure: PhysicalMaterialBill;
  /** Furniture, fixtures, and artisan tools — tracked separately from structure. */
  furnishings?: PhysicalMaterialBill;
  structureMeta: {
    storeys: number;
    atticFloor?: boolean;
    footprintM2: number;
    wallMaterial?: string;
    roofKind?: string;
    basisNote?: string;
  };
}

export type ModelMaterialResolver = (
  variantId: string,
  presentationValues?: Readonly<Record<string, string>>
) => ModelMaterialSpec;
```

- `MedievalModel`（`src/buildings/medieval/modelKit.ts`）および `ModelVariant`（`src/buildings/modelVariants.ts`）に任意の `materials?: ModelMaterialSpec | ModelMaterialResolver` を追加する。
- `FmgMaterialBill` を `Partial<Record<BuildingGoodKey, number>>` に統一することで、CE の城積算と MV 単体モデルの合流が型レベルでそのまま成立する。

### 7.2 段階 V3：FMG `settlementValuation.ts` への反映方針

`src/extensions/economy/generators/settlementValuation.ts` への反映時には、次の 2 点を整理する。

1. **`burg.group === "fort"` の評価対応**：
   - CE の保存データ（またはキャッシュ済み `PhysicalMaterialBill`）があれば層 2 で評価し、CE を開いていない地図上の `fort` は V2-2 の校正で得た回帰近似式（守備隊人口・時代・立地 → `PhysicalMaterialBill`）で評価する。
2. **城壁・城塞を持つ一般都市（`town` / `city`）との整合（二重計上の防止）**：
   - 現行の `settlementValuation.ts` は、一般都市に `WALLS_PREMIUM`（+15%）・`CITADEL_PREMIUM`（+25%）を住宅価値へ掛けている。
   - コンウィのように「町＋城壁＋城」を持つ都市で CE の城・市壁評価と `WALLS_PREMIUM` / `CITADEL_PREMIUM` が二重計上されないよう、V3 で切り替える単位（`fort` のみ新式にするか、一般都市の `walls` / `citadel` も建材積算ベースへ置き換えるか）を §9 で決める。

---

## 8. 段階と完了条件

| 段階 | 内容 | 完了条件 |
| :--- | :--- | :--- |
| **V1** | 設計書の作成（本書）、MV 作製作業指示書（[docs/model-viewer-materials-guide.md](../model-viewer-materials-guide.md)）と [docs/model-viewer-authoring.md](../model-viewer-authoring.md) の更新、`docs/plan/CHANGELOG.md` への追記 | **完了（2026-12-20、§9 の判断 1〜7 確定）** |
| **V2-1** | `src/buildings/materials/`（`types.ts`・`valuation.ts`・`castleValuation.ts`）の実装と単体テスト（塔と壁の重複差し引き、`OUTWORK` 定数準拠、`ModelMaterialSpec` の `structure` / `furnishings` 分離、`laborDailyWageSp` の設定化） | **完了（2026-12-20）** |
| **V2-2** | `goods-generator.ts` の建材価格・レシピ見直し（判断 7・案 B：`Lime`・`Slaked Lime`・`Ceramics`・`Reeds`）と校正・検証（参照 23 城、コーフ城 Gloriette 独立検証、生成砦の人口帯・様式別計測、コンウィの `WALLS_PREMIUM` 比較） | **完了（2026-12-20、[castle-valuation-v2-2-20261220.md](../analytics/castle-valuation-v2-2-20261220.md) に記録）** |
| **V3** | FMG `settlementValuation.ts` への反映（`fort` 対応・一般都市の城壁/城塞との整合・既存テスト更新） | `getBurgSettlementValue`・`getStateSettlementValue` の関連テストと `npm run lint` が通る |

---

## 9. 決めること（判断事項）

2026-12-20、利用者の判断で **1〜5 は案 A、6・7 は案 B に確定**した（判断 6 は後から UI で変更して再計算しやすい設定項目とする）。

| # | 判断事項 | 推す案（A） | ほかの案（B） | 状態 |
| :--- | :--- | :--- | :--- | :--- |
| **1** | 建材価格の参照元（V3 反映時） | **A**: 既存の `settlementValuation.ts` と同じ `good.value`（基準価格）を既定とし、市場価格はオプションにする（価格急騰による資産価値の乱高下を防ぐ） | **B**: 最寄り市場の `marketGood.price` を直接使う | **確定（A）** |
| **2** | `fortificationQuality` の扱い | **A**: 物理的な再調達価値（建材＋労務）には**掛けない**（`1.0` 固定）。技師の技量は設計・防御性能の指標であり、同じ形状の建材量や再調達費を 1.5 倍にしない | **B**: 既存の `settlementValuation.ts` と同じく `qualityFactor`（0.5〜1.5×）を掛ける | **確定（A）** |
| **3** | `furnishings`（内装用）の資産価値への合算 | **A**: `structure` と `furnishings` を常に分けて保持・出力し、FMG の建物/城の資産価値（`settlementValuation`）には既定で `structure` のみを使う | **B**: `structure + furnishings` の合算を資産価値とする | **確定（A）** |
| **4** | V3 での一般都市の城壁・城塞との整合 | **A**: V3 の第 1 段階では `burg.group === "fort"` のみに新式を適用し、一般都市の `WALLS_PREMIUM` / `CITADEL_PREMIUM` は既存互換を保つ（V2-2 でコンウィ等の差を記録して将来移行を判断） | **B**: V3 で一般都市の `walls` / `citadel` のプレミアム加算も同時に廃止し、建材積算ベースへ一本化する | **確定（A）** |
| **5** | V2 の範囲での CE / MV UI 表示 | **A**: V2 は計算モジュール・型定義と校正（CLI 監査・テスト）に絞り、CE / MV の UI 表示は校正後に別枠で足す | **B**: V2 の中で MV のメトリクス欄および CE パネルへの表示まで入れる | **確定（A）** |
| **6** | 労務の日当の出どころ | **A**: FMG の賃金（`getSubsistenceWage` の日当換算）× 熟練倍率（`skillWageMultiplier`、`ValuationProfile` に持たせ V2-2 で校正）。ゲームの賃金設定に連動する | **B**: 1300 年の史料の値 `0.018 SP/人日` を既定値とし、**変更可能な設定項目（`laborDailyWageSp`）**として後からの UI 追加と即時再計算を容易にする | **確定（B）** |
| **7** | 建材として単価が合わない品目（`Lime`・`Ceramics`・`Reeds`）の扱い | **A**: `ValuationProfile` に `materialPriceOverrides` を持たせ、建材用途の単価を上書きする。`goods-generator.ts` は本設計では変えない | **B**: `goods-generator.ts` の価格とレシピ自体を直す（経済全体への影響を確認しながら V2-2 で実施） | **確定（B）** |
