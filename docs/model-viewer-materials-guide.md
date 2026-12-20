# MV（Model Viewer）3Dモデル作製時の建材・内装資材 算定作業指示書

[docs/model-viewer-authoring.md](model-viewer-authoring.md) に従って MV 用の 3D モデル（建物・施設・城郭部品など）を新規作製、または構造を改訂する時に、AI が参照する作業指示書である。
全体設計と 2 層モデル（層 1：物理量、層 2：FMG 単位・価値評価）は [docs/plan/castle-valuation-from-materials.md](plan/castle-valuation-from-materials.md) を参照する。

---

## 1. 対象範囲と基本方針

### 1.1 対象となるモデル

- **対象**：建物、住居、工房、商業施設、宗教施設、城郭・要塞部品、橋梁、固定設備（建築・土木構造物）。
- **対象外**：船舶、乗り物、兵器、樹木、単独の小物（中身入りの木箱・商品陳列・人物・家畜など）。
- **再利用部品（`basedOn`）**：固定構造や固定設備の部品モデルを再利用する親モデルは、その構造・設備分を含めて算定する。ただし、樽や木箱の中身など加工対象品・在庫は含めない。

### 1.2 3D 実装前の「構造調査」で「物理量」を宣言する

- 3D モデルは表示軽量化のため、**内部構造（n 階建ての各階の床・天井・階段・小屋組・間仕切り・基礎など）を省略**して作ることが多い。また、`low` と `high` の品質ティアでポリゴン構成は変わるが、実在する建物としての必要建材量は同じである。
- したがって、出来上がった 3D メッシュから逆算せず、**3D モデルを作り始める前の「建物の構造調査」の段階で、省略部分も含めた必要資材量を `ModelMaterialSpec` として定義する**。
- **モデル側には FMG の取引単位（pallet / beam 等）や SP 価格を直接書かず、必ず物理量（kg・m³・m²・人日）で記載する**。FMG 単位や SP 価値への換算は共通モジュール（`src/buildings/materials/`）が一元的に行うため、換算係数の調整時に各モデルを書き直す必要がない。

---

## 2. 3 区分の仕分け基準（建材・内装用・対象外）

| 区分 | フィールド | 定義 | 具体例 |
| :--- | :--- | :--- | :--- |
| **1. 建材（躯体・固定構造）** | `structure` | 建物本体と一体に建築・固定される構造材・外装材・建具・造り付け設備（3D で省略した内部の床・階段・小屋組・基礎を含む） | 基礎、石壁・煉瓦壁・木造軸組・漆喰壁、各階の床梁と床板、屋根裏の床、階段、小屋組、屋根材（瓦・茅・鉛板）、扉・鎧戸・窓枠・窓ガラス、造り付けの暖炉・竈・煙突・パン焼き窯・鍛冶炉の石/煉瓦積み、井戸の石枠、固定貯水槽 |
| **2. 内装用（家具・工具・設備）** | `furnishings` | 建物の用途を成立させるための家具・作業設備・職人の工具など。**建材とは合算せず別枠で計上する** | 机・椅子・寝台・長椅子・棚・戸棚、作業台、鍛冶屋の金床・鞴（ふいご）・ハンマー等の工具（`toolsKg`）、織機、粉挽き臼、皮なめし槽の固定木桶、礼拝堂の祭壇・聖具、兵舎の武器架・寝台 |
| **3. 対象外（計上しない）** | **記載しない** | 建物に固定しない加工対象品・仕掛品・商品在庫・消耗品・生物 | 皮なめし場の生皮・鞣し途中の皮、パン屋のパン・小麦粉・薪の在庫、鍛冶屋の鉄在庫や製品武器、市場屋台の陳列商品、倉庫の備蓄穀物・酒樽の中身、厩舎の馬や飼料、人物・家畜 |

### 施設別の仕分け早見例

| 施設例 | `structure`（建材）に含める | `furnishings`（内装用）に含める | 含めない（対象外） |
| :--- | :--- | :--- | :--- |
| **パン屋** | 基礎・躯体・2 階の床と階段・小屋組・屋根・造り付けの石/煉瓦窯と煙突 | 捏ね台、パン出し用木べら・職人工具、棚、テーブル・椅子 | 焼き上がったパン、小麦粉袋、薪の山 |
| **皮なめし場** | 建物躯体・庇、排水溝・石敷き床、埋め込み式の石槽 | 固定木桶・鞣し枠、皮削り台、ナイフ等の職人工具 | 干している皮、槽に浸した生皮、樹皮・石灰の在庫 |
| **鍛冶屋** | 建物躯体、石/煉瓦積みの炉・煙突、土間 | 金床、鞴、水桶、ハンマー・鉄床・鋏などの工具 | 鍛造中の剣・蹄鉄、鉄地金や木炭の在庫 |
| **兵舎・主塔** | 基礎、厚壁、各階の床梁・床板・階段、屋根（鉛/瓦）、門扉・落とし格子 | 寝台、長机・長椅子、武器架、灯明台 | 備蓄食糧、個人の装備・鎧、常駐する兵士 |
| **倉庫・穀倉** | 基礎・高床柱、壁・床板・屋根、頑丈な扉と錠前 | 荷揚げ滑車、仕切り板、計量台 | 保管されている穀物・樽の中身・交易品 |

---

## 3. 省略した内部構造の補完手順（物理量の算定）

3D モデルが外観シェルのみの場合、次の手順で実物の体積・面積・質量を積み上げる。

1. **基本諸元を決める**（`structureMeta` に記録）：
   - 建築面積 $A$（m²：`placementEnvelope` または建築本体のフットプリントに整合させる）
   - 外周長 $P$（m）
   - 地上階数 $N$（整数）と、屋根裏に全面床を張るか（`atticFloor: boolean`）
   - 軒高 $H$（m）と基礎深さ $D_{\text{found}}$（一般建物 `0.8 m`、城郭・大型石造 `2.0 m`）
2. **躯体（壁・基礎）**：
   - **石造・煉瓦造の壁**：$V_{\text{wall}} = P \times t_{\text{wall}} \times (H_{\text{masonry}} + D_{\text{found}}) \times 0.85$（開口部控除 0.85。町家・工房の壁厚 $t_{\text{wall}} \approx 0.45\text{–}0.6\text{ m}$、半木骨造の基礎＋腰壁は $H_{\text{masonry}} \approx 0.8\text{–}1.2\text{ m}$、兵舎 $0.65\text{ m}$、主塔・城壁は設計値）。
   - **木造・半木骨造（ハーフティンバー）の軸組**：柱・梁・土台の製材実材積 $A \times N \times 0.08\text{ m}^3$。
   - **石積み 1 m³ あたりの物理量**：`stoneKg: 2,200`、`limeKg: 75`、`woodM3: 0.35`（足場・焼成燃料）、`ironKg: 2`（工具消耗）、`laborPersonDays: 26`。
   - **煉瓦積み 1 m³ あたりの物理量**：`brickM3: 1.0`、`limeKg: 90`、`woodM3: 0.25`、`ironKg: 1`、`laborPersonDays: 16`。
3. **省略されやすい内部構造（必ず加算する）**：
   - **各階の床と天井**：1 階土間を除く上階床の層数は $N_{\text{floors}} = (N - 1) + (\text{atticFloor} ? 1 : 0)$（屋根裏床は半面積ではなく全面 1 層として数える）。1 層あたり製材 $A \times 0.10\text{ m}^3$（城郭の重厚床は `0.12`）。
   - **内壁・間仕切り**：製材 $A \times N \times 0.03\text{ m}^3$（漆喰下地がある場合は延べ壁面積 100 m² あたり `limeKg: 150`）。
   - **階段**：木造階段は 1 層上がるごとに製材 `0.8 m³`（石造螺旋階段は石積み `3〜5 m³`）。
   - **小屋組・屋根**：切妻・寄棟の小屋組製材 $A \times 0.14\text{ m}^3$。屋根実面積は概ね $A_{\text{roof}} = 1.25 A$ とし、葺き材に応じて計上する：
     - **瓦屋根**：`roofTileM2 = A_roof`（屋根瓦は `Brick` と同じ重さあたりの値で数える。`Ceramics` は内装の陶器だけ。[castle-valuation-from-materials.md](plan/castle-valuation-from-materials.md) §9.4 判断 8）
     - **茅葺き屋根**：`reedsM2 = A_roof`（`Reeds`）
     - **鉛屋根**（主塔・礼拝堂など高級石造のみ）：`leadKg = 35 * A_roof`（中世鋳造鉛板は厚さ約 3 mm で 30〜40 kg/m²）
   - **建具・金物**：扉 1 枚あたり製材 `0.15 m³` ＋ 鉄金具 `3 kg`。木造全体の釘は中世の木栓主体構造に合わせ、製材 1 m³ あたり **`nailsKg: 3`**（2〜5 kg/m³）。ガラス窓を持つ高級建築・礼拝堂のみ `glassM2` を計上。
   - **木造施工労務**：製材 1 m³ あたり `laborPersonDays: 8`（屋根葺き・建具取付込み）。

---

## 4. 物理量フィールドと FMG 品目の対応（参考）

モデル側には左列の**物理量フィールド**のみを記載する。FMG 単位・既定価格への変換は共通モジュールが行う。

| `PhysicalMaterialBill` フィールド | 対応する FMG 品目 | FMG 1 単位の物理量 | 既定 `value`（SP） |
| :--- | :--- | :--- | :---: |
| `stoneKg` | `Stone` (`pallet`) | `1,000 kg` | `1` |
| `marbleKg` | `Marble` (`pallet`) | `1,000 kg` | `8` |
| `limeKg` | `Lime` (`sack`) | `50 kg` | `2` |
| `woodM3` | `Wood` (`pile`) | `10 m³` | `1` |
| `timberM3` | `Timber` (`beam`) | `7.5 m³` | `3` |
| `brickM3` | `Brick` (`wain`) | 暫定 `1.5 m³` | `2` |
| `firebrickM3` | `Firebrick` (`wain`) | 暫定 `1.5 m³` | `6` |
| `nailsKg` | `Nails` (`keg`) | `100 kg` | `3` |
| `ironKg` | `Iron Ingot` (`wagon`) | `1,000 kg` | `8` |
| `leadKg` | `Lead Ingot` (`wagon`) | `1,000 kg` | `7` |
| `reedsM2` | `Reeds` (`bundle`) | `25 kg`（約 `0.71 m²`、茅葺き 35 kg/m² 換算） | `1`（※） |
| `roofTileM2` | `Brick` の値段（`wain`） | `465 kg`（約 `6.6 m²`、平瓦 70 kg/m² 換算） | `2`（`Brick` の値） |
| `ceramicsKg` | `Ceramics` (`wain`) | `465 kg`（内装の陶器） | `3` |
| `glassM2` | `Glass` (`wain`) | 暫定 `10 m²` | `6` |
| `clothKg` | `Cloth` (`wardrobe bolt`) | `4,000 kg` | `98` |
| `copperKg` | `Copper Ingot` (`wagon`) | `1,000 kg` | `8.5` |
| `toolsKg` | `Tools` (`set`) | `500 kg` | `14` |
| `earthworkM3` | （土工：掘削・盛土） | 労務＋工具消耗へ換算 | — |
| `laborPersonDays` | （施工労務：人日） | 設定値 `laborDailyWageSp`（既定 `0.018 SP/人日`） | — |

※ `Lime`・`Ceramics`・`Reeds` の FMG 既定単価・レシピは、判断 7（案 B）に従い段階 V2-2 で `goods-generator.ts` 側を是正する予定である（[castle-valuation-from-materials.md](plan/castle-valuation-from-materials.md) §4.2・§9）。

---

## 5. 記載先・記載例・バリアントの扱い

### 5.1 記載先

- 中世建物・施設系：`MedievalModel`（`src/buildings/medieval/modelKit.ts`）の `materials` フィールドに設定する。
- 複数品質ティア（`low` / `high`）：同じ建物の品質違いは実物の建材量が変わらないため、原則として `MedievalModel.materials`（`family` 単位）に 1 つ定義して共有する。
- 別 AI 版（`Created by` バリアント）：階数や構造材が大きく異なる独自設計にした場合のみ、`ModelVariant.materials` または `ModelMaterialResolver` で上書きする。
- `presentation`（パラメトリックモデル）：間口・階数・地域様式を切り替える場合は `ModelMaterialResolver`（`(variantId, values) => ModelMaterialSpec`）で選択値に応じた物理量を返す。

### 5.2 記載例（中世 2 階建て半木骨造のパン屋：6 m × 8 m = 48 m²）

§3 の式で積み上げた具体例：
- 基礎＋腰壁の石積み（外周 $P = 28\text{ m}$、壁厚 $0.45\text{ m}$、基礎深さ $0.6\text{ m}$＋腰壁高 $0.5\text{ m}$、開口控除 $0.85$）：$28 \times 0.45 \times 1.1 \times 0.85 \approx \mathbf{11.8\text{ m}^3}$（丸めて `12 m³`）
- 造り付けパン焼き窯・煙突の煉瓦積み：`3.0 m³`
- 木造製材：軸組 `7.7`＋2 階床 `4.8`＋階段 `0.8`＋間仕切り `2.9`＋小屋組 `6.7`＋建具 `0.6` ＝ **`23.5 m³`**
- 瓦屋根：$48 \times 1.25 = \mathbf{60\text{ m}^2}$

```ts
import type { ModelMaterialSpec } from "@/buildings/materials/types";

export const BAKERY_MATERIALS: ModelMaterialSpec = {
  structure: {
    stoneKg: 26_400,     // 基礎・腰壁の石積み 12 m³ × 2,200 kg/m³
    brickM3: 3.0,        // 造り付けパン焼き窯と煙突 3 m³
    limeKg: 1_450,       // 石積み・煉瓦モルタル（1,170 kg）＋漆喰壁（280 kg）
    woodM3: 9.7,         // 足場・仮設・端材（石 4.2 + 煉瓦 0.75 + 木造 4.7）
    timberM3: 23.5,      // 軸組・2階床梁/床板・階段・間仕切り・小屋組・扉/鎧戸
    roofTileM2: 60,      // 瓦屋根（48 m² × 1.25）
    nailsKg: 70,         // 木造用釘（23.5 m³ × 3 kg/m³、木栓主体）
    ironKg: 85,          // 扉蝶番・窯の鉄扉・石工工具消耗
    laborPersonDays: 548 // 石積み 312 + 煉瓦 48 + 木造 188
  },
  furnishings: {
    timberM3: 2.2,       // 捏ね台・パン棚・長机・椅子・2階寝台（パン・小麦粉は含めない）
    ironKg: 35,          // 焼型・火かき棒・鉄鍋
    toolsKg: 25          // パン職人道具一式
  },
  structureMeta: {
    storeys: 2,
    atticFloor: false,
    footprintM2: 48,
    wallMaterial: "stone-plinth-and-timber-frame",
    roofKind: "gable-tile",
    basisNote: "6x8m 2-storey half-timbered bakery with 1.1m stone plinth+foundation, built-in brick oven, timber upper floor/stairs/roof truss; excludes bread, flour, and firewood stock."
  }
};
```

※ 現行の `goods-generator.ts` の単価のままでは `Lime`・`Ceramics`・`Reeds` が建材として高額になるため、段階 V2-2 で `goods-generator.ts` 側の価格・レシピを是正したうえで最終校正する（判断 7・案 B）。モデル側は物理量のみを記載しているため、単価是正時に各モデルを書き直す必要はない。

---

## 6. 検算・テストチェックリスト

モデル作製完了前に、単体テストおよびセルフチェックで以下を確認する。

- [ ] **非負・有限値**：`structure`・`furnishings` のすべての数値が有限かつ `>= 0` であること。
- [ ] **寸法の整合**：`structureMeta.footprintM2` が `placementEnvelope`（`width × depth`）または `size[0] × size[1]` と大きく食い違わないこと（目安 ±30% 以内）。
- [ ] **省略された内部構造**：$N \ge 2$ または `atticFloor: true` の建物で、上階の床・階段・小屋組の `timberM3` が計上されていること。
- [ ] **3 区分の分離**：家具・工具が `structure` ではなく `furnishings` に置かれ、皮・パン・小麦粉・備蓄穀物・商品在庫などの加工対象品が含まれていないこと。
- [ ] **物理量での記載**：FMG 単位や SP 金額ではなく、物理量フィールド（`kg`・`m³`・`m²`・`laborPersonDays`）で記載されていること。
