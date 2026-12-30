# CE meshless 砦（`fort`）城内軍事施設カタログ・収容力・3Dモデル作製仕様書

- 作成日: 2026-12-13
- 対象: CE meshless（`src/city-editor/generators/vector/`）の砦（`fort`）城壁内に配置する軍事用施設のカタログ、収容力モデル、フォールバック量塊描画、および Blender による 3D モデル作製仕様
- 位置づけ: **本書単体で完結する独立仕様書**。3D モデル作製担当（Claude + Blender）は本書のみを参照してモデルを設計・書き出しでき、配置エンジン担当（Gemini + CE）は本書のみを参照して施設組み合わせ・収容力計算・フォールバック配置を実装できる契約書として機能する。
- 関連設計書（器・地形・城壁側）: [ce-meshless-fort-structure-and-relief.md](./ce-meshless-fort-structure-and-relief.md)
- 関連規約（MV 登録・`Created by`）: [docs/model-viewer-authoring.md](../model-viewer-authoring.md)

---

## 1. 分担契約（Gemini と Claude の責務境界）

| 担当 | 責務 | 参照・成果物 |
| --- | --- | --- |
| **配置・フォールバック担当（Gemini）** | 城壁内への施設選定・配置・収容力計算、および 3D モデル未登録時の**最低限のフォールバック量塊描画**（直方体＋簡易屋根＋入口方向） | `src/city-editor/generators/vector/` 側の施設配置・収容計算・マニフェスト参照ローダ |
| **3Dモデル作製担当（Claude + Blender）** | 本書 §3〜§5 の仕様に従い、Blender（`bpy` スクリプト）で各施設の 3D モデル（`.glb` + 共有 KTX2 テクスチャ + `manifest.json`）を作製・登録 | `assets-src/fort-facilities/`、`public/models/fort-facilities/`、マニフェスト、MV 登録 |

### 差し替え契約（Drop-in Replacement）

- 配置エンジンは各施設を **施設ID（`fortFacilityId`）＋スロット寸法（幅 `W` × 奥行 `D`）＋回転角（正面 `+Z`）＋基準地盤標高 `Y`（m）** として出力する。
- 描画側は `fortFacilityManifest.json`（仮称）に該当 `fortFacilityId`（および時代・材質バリアント）が存在すれば `.glb` モデルをロードして配置し、存在しなければ §6 のフォールバック量塊を描画する。
- そのため、**3D モデルは 1 施設ずつ段階的に追加・差し替え可能**であり、未作製の施設があっても CE の生成・収容計算・3D 表示は破綻しない。

---

## 2. 収容力モデルと施設組み合わせルール

### 2.1 収容力計算の基本原則

FMG の `fort` 人口（既定 10〜1,000 人、倍率変更時最大 ~2,000 人）を、城壁外の軍営に頼らず**城壁内の軍事施設の組み合わせで収容する**。

- 歴史的な兵舎密度（ローマ補助軍砦の居室 3〜4.5 m²/人、クラック・デ・シュヴァリエの重層ヴォールト兵舎、近世多層兵舎）を踏まえ、共用通路・階段込みの実効床面積単価を **兵舎系 `7 m²/人`**（現行 `12 m²/人` から見直し）、指揮官・士官系 **`14 m²/人`** とする。
- 各施設インスタンスの収容人数は、施設カタログの **標準収容人数（`baseCapacity`）**（または `curtain-barracks` のような可変長施設では長さ比例 `floor(有効長 × 奥行 × 階数 / 7)`）の合算で算出する。

### 2.2 人口帯別の施設組み合わせマトリクス

城壁内には**軍事・兵站施設のみ**を配置する（一般民家・一般商店・教区教会・市場広場は置かない）。

| 人口帯（目標収容人数） | 郭構成目安 | 必須の収容系施設 | 必須・推奨の兵站・防御施設 |
| --- | --- | --- | --- |
| **小規模（10〜80 人）** | 単郭 | `fort.keep-tower`（小）×1、`fort.barracks-small` ×0〜2、`fort.gatehouse`（小）×1 | `fort.well-cistern` ×1、`fort.granary`（小）×1、`fort.guard-post` ×0〜1 |
| **中規模（80〜350 人）** | 単郭〜小型複郭 | `fort.keep-tower`（中）×1、`fort.officers-hall` ×1、`fort.curtain-barracks`（1〜2辺）、`fort.barracks-medium` ×1〜3、`fort.gatehouse` ×1 | `fort.well-cistern` ×1、`fort.stables` ×1、`fort.granary` ×1〜2、`fort.armory-smithy` ×1、`fort.chapel` ×1 |
| **大規模（350〜1,000 人）** | 複郭（内郭＋外郭） | 内郭: `fort.keep-tower`（大）×1、`fort.officers-hall` ×1、`fort.barracks-medium` ×1〜2<br>外郭: `fort.curtain-barracks`（複数辺・2〜3階）、`fort.barracks-large` ×2〜5、`fort.gatehouse` ×2（外門・内門） | `fort.well-cistern` ×2、`fort.stables` ×2〜3、`fort.granary` ×2〜4、`fort.armory-smithy` ×1〜2、`fort.chapel` ×1、`fort.infirmary` ×1、`fort.training-yard`（中庭空地） |
| **超大規模（1,000〜2,000 人）** | 大型複郭 | 上記に加え外郭の `fort.barracks-large`（3階建）・`fort.curtain-barracks` を増設 | `fort.granary`・`fort.stables` を人数比で追加（目安: 250人ごとに穀倉 +1、300人ごとに厩舎 +1） |

※ 高低差プロファイルが断崖・切離し橋型（コルヴィン城型）の場合は、人口帯にかかわらず進入路系（`fort.viaduct-pier` / `fort.drawbridge-span` / `fort.barbican-gate`）を組み合わせる。

---

## 3. 城内軍事施設カタログ（全 16 種）

寸法はすべてメートル表記。`W`（X軸・正面幅）× `D`（Z軸・奥行）× `H`（Y軸・地上高さ、`Y = 0` から屋根頂点まで）。正面（主入口）は **`+Z` 方向** とする。

### 3.1 居住・収容系施設

| 施設ID | 日本語名 | 配置場所 | 標準寸法 `W × D × H` (m) | 階数 | 標準収容人数 | 建築的特徴・備考 |
| --- | --- | --- | --- | --- | --- | --- |
| `fort.keep-tower.small` | 小主塔（ドンジョン） | 内郭中央/高所 | `10 × 10 × 18` | 3〜4 | 20 人 | 厚い石壁・狭間・狭小な高床入口（外階段）・胸壁屋上 |
| `fort.keep-tower.large` | 大主塔（天守・大ドンジョン） | 内郭中央/高所 | `16 × 14 × 26` | 4〜5 | 50 人 | 控え壁（バットレス）・隅小塔・居館兼最終防衛拠点 |
| `fort.officers-hall` | 大広間・指揮部 | 内郭 | `18 × 10 × 11` | 2 | 35 人 | 1階倉庫/控室、2階大広間・司令室。切妻屋根・高窓・煙突 |
| `fort.barracks.small` | 小兵舎 | 内郭/外郭 | `14 × 7 × 7.5` | 2 | 28 人 | 石造基壇＋石または木骨2階。長辺（`+Z`）に複数扉・小窓 |
| `fort.barracks.medium` | 中兵舎 | 外郭/内郭 | `22 × 9 × 10.5` | 2〜3 | 65 人 | 規則的な窓列・外廊下または階段室・切妻屋根 |
| `fort.barracks.large` | 大兵舎（連隊兵舎） | 外郭 | `30 × 11 × 13.5` | 3 | 130 人 | 重厚な石造3階建て・複数階段入口・煙突列。大規模砦の主力収容 |
| `fort.curtain-barracks.module` | 城壁沿い長屋モジュール（多聞櫓・穹窿兵舎） | 城壁内周沿い | `8 × 6 × 8.5`（反復単位） | 2 | 14 人 / モジュール | 背面（`-Z`）が城壁に密着する片流れ屋根（Lean-to）または穹窿構造。`X` 方向に連結可能 |
| `fort.gatehouse.small` | 単塔門楼 | 外郭/内郭門 | `10 × 8 × 14` | 3 | 12 人 | 中央貫通アーチ通路（幅 4.0 m × 高さ 4.5 m）・落とし格子溝・上階番兵室 |
| `fort.gatehouse.twin` | 双塔門楼 | 外郭主門 | `16 × 10 × 17` | 3〜4 | 24 人 | 半円またはD字型の双塔＋中央通路（幅 4.5 m × 高さ 5.0 m）・石落とし（マシクレーション） |

### 3.2 兵站・軍事機能系施設

| 施設ID | 日本語名 | 配置場所 | 標準寸法 `W × D × H` (m) | 階数 | 収容人数 | 建築的特徴・備考 |
| --- | --- | --- | --- | --- | --- | --- |
| `fort.stables` | 軍用厩舎 | 外郭（門近く） | `18 × 8 × 6.5` | 1（＋屋根裏乾草置場） | 4 人（馬丁） | 広い両開き扉・片側または両側に馬房の並び・乾草搬入ドーマー |
| `fort.granary` | 穀倉・兵糧庫 | 外郭/内郭 | `14 × 9 × 9.0` | 2 | 0 人 | 湿気防止の石造高床基壇・小さな換気スリット・頑丈な搬入扉・荷揚げ滑車梁 |
| `fort.armory-smithy` | 武器庫・鍛冶場 | 外郭 | `14 × 8 × 7.5` | 1〜2 | 4 人（鍛冶・兵器係） | 鍛冶炉の大煙突・開放庇付きの作業場＋石造施錠武器庫 |
| `fort.chapel` | 城内礼拝堂 | 内郭 | `12 × 7 × 12.5` | 1 | 4 人（従軍聖職者） | 小規模な後陣（アプス）・鐘楼小塔・縦長アーチ窓 |
| `fort.infirmary` | 医務室・救護棟 | 外郭静穏側 | `14 × 8 × 8.0` | 2 | 6 人（衛生員） | 採光の良い窓・独立した清潔な石造棟（大規模砦のみ） |
| `fort.well-cistern` | 井戸・屋根付き貯水槽 | 内郭/外郭中庭 | `5 × 5 × 4.5` | 1 | 0 人 | 石造円形井戸枠または角形貯水槽＋木造柱・切妻/方形屋根＋滑車 |
| `fort.guard-post` | 番所・見張り小屋 | 門内側/連絡路 | `5 × 5 × 5.0` | 1 | 4 人 | 門番の詰所・小窓・庇 |

### 3.3 高低差・進入路系施設（コルヴィン城型・外堀橋・バービカン対応）

| 施設ID | 日本語名 | 配置場所 | 標準寸法 `W × D × H` (m) | 備考 |
| --- | --- | --- | --- | --- |
| `fort.viaduct-pier.module` | 高架橋・石造橋脚モジュール | 深い空堀・峡谷 | `4.5 × 8.0 × (路面0〜脚底-20)` | 路面を `Y = 0` とし、橋脚が `-Y` 方向へ深く伸びる石造アーチスパン。谷底地形に貫入して接地する |
| `fort.stone-bridge.module` | 平地外堀用・固定石橋モジュール | 平地の水堀・空堀 | `4.5 × 8.0 × (路面0〜脚底-6)` | 外堀を跨ぐ低い石造アーチ橋スパン。路面 `Y = 0`、側面胸壁（パラペット）付き。固定石橋型やバービカン連絡橋に使用 |
| `fort.drawbridge-span` | 木造跳ね橋スパン | 城門直前・外堀 | `4.2 × 5.5 × 3.5` | 厚い木製床板・側面の鎖/跳ね木（バランスビーム）機構。路面 `Y = 0`、`+Z` が外側、`-Z` が門側 |
| `fort.barbican-gate` | 外門・橋頭堡（バービカン） | 高架橋・外堀の外側端／平地門前 | `10 × 8 × 11` | 進入路の外側端や城門前庭を守る外門塔・胸壁。中央通路幅 `4.0 m` |

---

## 4. Blender 3D モデル作製仕様（Claude 向け独立リファレンス）

3D モデルの作製は、本リポジトリで実績のある Blender（`bpy` スクリプト）→ `.glb` + 共有 KTX2 テクスチャ + `manifest.json` パイプライン（`docs/plan/town-wall-period-variants.md` の方式）を踏襲する。

### 4.1 座標系・原点・寸法契約

- **単位**: `1 = 1 m`（Blender 書き出し時に glTF 標準の Y-up へ変換され、Three.js 上で `+Y` が上、`+Z` が正面、`+X` が右となること）。
- **原点 `(0, 0, 0)`**:
  - **通常建物（§3.1, §3.2）**: フットプリントの底面中心を `(0, 0, 0)`、地面接地レベルを **`Y = 0`** とする。
  - **進入橋モジュール（`fort.viaduct-pier.module`, `fort.drawbridge-span`）**: 路面中心を **`Y = 0`** とし、橋脚・桁下構造を `-Y` 側へ伸ばす。
- **向き**:
  - 主入口（扉・門の正面）は **`+Z` 方向**（城内の中庭・通路側を向く）。
  - `fort.curtain-barracks.module` は **`-Z` 面が城壁に密着**し、**`+Z` 面が中庭側（入口・窓）**、屋根は `-Z` 側が高く `+Z` 側へ下がる片流れ（または水平胸壁）とする。`X` 方向の左右端（`±W/2`）は隣モジュールと隙間なく連続する切妻/端面とする。
- **フットプリント厳守**:
  - 壁体の外寸は §3 の `W × D` 以内に収める。屋根の軒の出・控え壁・煙突等の突出は各辺 `+0.4 m` 以内を許容する。

### 4.2 傾斜・段差対応の基礎スカート（Foundation Skirt）

砦は丘・岩盤・段差のある郭に建つため、わずかな地盤勾配で建物が宙に浮くのを防ぐ規約を設ける。

- すべての地上建物（§3.1, §3.2）は、`Y = 0` の壁面下端から **`Y = -2.0 m` まで石造の基礎スカート（垂直またはわずかに広がる石積み台座）** を一体で伸ばす。
- 入口扉の敷居は `Y = 0`（または小さな石段を `Y = 0`〜`-0.6 m` へ伸ばす）とし、平地ではスカートが地中に隠れ、傾斜地では基礎石垣として自然に見えるようにする。
- `fort.viaduct-pier.module` の橋脚は `Y = 0`（路面）から **`Y = -20.0 m`** まで石造ピアを伸ばし、CE 側の地形標高にかかわらず谷底へ確実に貫入させる（あるいは `height` パラメータ付きの複数長バリアントを用意してもよい）。

### 4.3 時代・材質バリエーションと共有テクスチャ

- 既存の市壁パイプライン（`src/buildings/fortifications/fortificationManifest.json`）で焼き付け済みの共有 KTX2 石積みテクスチャ（`masonry` / `roman-ashlar` / `late-roman-mixtum` / `high-medieval-rubble` 等）を最大限再利用し、ファイルサイズとドローコールを抑える。
- 新規に必要となる共通材質（例: `fort-timber` 梁・扉材、`fort-roof-slate` / `fort-roof-tile` 屋根材、`fort-plaster` 漆喰）も、施設ごとに個別焼き付けせず `textures/` 配下の共有 KTX2 としてまとめる。
- まず **中世盛期〜後期（`high-medieval` / `late-medieval`、石造）** を基準セットとして全種作製し、その後必要に応じて時代差分（古典古代・木造初期・近世）をバリアント展開する。

### 4.4 LOD・ポリゴン数・法線・品質基準

| LOD | 想定表示距離 | 三角形数目安（1施設あたり） | 表現内容 |
| --- | --- | --- | --- |
| **LOD0** | 近景（〜120 m） | 小施設 800〜2,500 / 大施設 2,500〜6,000 | 窓・狭間の凹み（貫通なし・奥を暗く）、扉枠、控え壁、煙突、屋根瓦/スレートの段差、棟飾り |
| **LOD1** | 中景（120〜350 m） | LOD0 の 30〜45% | 主要シルエット・屋根・煙突・控え壁を維持し、小凹み・装飾を簡略化 |
| **LOD2** | 遠景（350 m〜） | 100〜400 | 外形ブロック＋屋根シルエット＋基本マテリアルのみ |

- **法線**: すべて外向き（CCW）、裏面の透け禁止、NaN/無限大禁止。
- **テクスチャ**: PBR（Color / ORM / Normal）の KTX2、UV は実寸スケール（例: `tileMeters = 2.0 m`）を揃えて施設間で石積みの大きさが矛盾しないようにする。
- **貫通通路のある施設**（`fort.gatehouse.*` / `fort.barbican-gate`）: 通路開口部（幅 `4.0〜4.5 m` × 高さ `4.5〜5.0 m`）を実際に貫通させ、内部壁面・アーチ天井を塞がないこと。

### 4.5 ファイル配置・マニフェスト・MV 登録

- Blender ソーススクリプト: `assets-src/fort-facilities/`
- 出力アセット: `public/models/fort-facilities/`（`.glb` および `textures/*.ktx2`）
- マニフェスト: `src/buildings/fortifications/fortFacilityManifest.json`（既存 `fortificationManifest.json` と同じスキーマ規約：`version`, `materials`, `parts[fortFacilityId]` に `footprint: [W, D]`, `height`, `baseCapacity`, `foundationDepthMeters`, `lods: { lod0, lod1, lod2 }`, `connectors` 等を記載）
- **MV（Model Viewer）登録**: [docs/model-viewer-authoring.md](../model-viewer-authoring.md) に従い、`author`（`Created by`）に**実際に作製した AI モデル名**（`src/buildings/authors.ts` の `AUTHORS` 記載名）を明記し、個別確認できるように登録する。

---

## 5. フォールバック描画仕様（Gemini 向け）

3D モデルが未作製または未ロードの `fortFacilityId` に対して、CE の 3D 描画層は以下の最小限フォールバック量塊を描画する。

1. **基本形状**: `W × D × H` の直方体ボディ＋基礎スカート（`Y = 0`〜`-2.0 m`、暗灰色石材色）＋施設種別に応じた簡易屋根（切妻 / 片流れ / 胸壁フラット）。
2. **識別用の配色と目印**:
   - 主塔・門楼・番所: 灰石色（`#8e887e`）＋胸壁
   - 兵舎・城壁沿い長屋・指揮部: 暖石色（`#9c9284`）＋赤茶/スレート屋根（`#7d4a3a` / `#4e5861`）
   - 厩舎・穀倉・武器庫: 木石混成色（`#7a654d`）＋切妻屋根
   - 礼拝堂: 明石色（`#aba496`）＋小尖塔
   - 井戸・貯水槽: 石枠（`#7f7b74`）＋小屋根
   - 進入橋・跳ね橋: 石造橋脚（`#847e75`）＋木造床板（`#7a5f43`）
3. **差し替えの透明性**: フォールバックも `.glb` モデルと完全に同じ `(x, y, z)` 原点・回転角（`+Z` 正面）・`W × D` フットプリントを使うことで、モデル差し替え時に配置エンジン側の変更を一切不要にする。

---

## 6. 作製優先順位と受入チェックリスト

### 優先フェーズ（Blender 3D モデル作製）

| Phase | 対象施設 | 理由 |
| --- | --- | --- |
| **M1（コア収容＋シルエット）** | `fort.keep-tower.small` / `large`, `fort.barracks.small` / `medium` / `large`, `fort.curtain-barracks.module`, `fort.gatehouse.small` / `twin` | 砦のシルエットと 10〜1,000 人収容の 80% 以上を担う中核セット |
| **M2（高低差・進入路・外堀）** | `fort.viaduct-pier.module`, `fort.stone-bridge.module`, `fort.drawbridge-span`, `fort.barbican-gate` | コルヴィン城型の高架橋・跳ね橋および平地外堀の固定石橋・バービカンの要 |
| **M3（兵站・中庭ディテール）** | `fort.officers-hall`, `fort.stables`, `fort.granary`, `fort.armory-smithy`, `fort.chapel`, `fort.infirmary`, `fort.well-cistern`, `fort.guard-post` | 城内が「生きた軍事拠点」に見えるための兵站・生活インフラ群 |

### 受入チェックリスト（モデル1種ごと）

1. 原点 `(0, 0, 0)` が底面中心・地面レベル（橋は路面レベル）にあり、正面入口が `+Z` を向いている。
2. 地上建物に `Y = -2.0 m` までの基礎スカート（橋脚は `-20.0 m`）が付与され、傾斜・谷底で浮かない。
3. フットプリントが §3 の `W × D` 契約（突出許容 `+0.4 m` 以内）に収まっている。
4. `fort.curtain-barracks.module` は `X` 方向に複数連結した時に隙間・重なり破綻が無い。
5. `fort.gatehouse.*` / `fort.barbican-gate` は中央通路が所定寸法で貫通している。
6. LOD0 / LOD1 / LOD2 が所定の三角形目安に収まり、法線反転・NaN が無い。
7. マニフェスト検査テストおよび MV 上での 3D・正面図・上面図表示に破綻が無く、`Created by` が正しく設定されている。

---

## 7. 作製の記録（Phase F5、2026-12-31）

HY の依頼で、CE meshless の既定の砦（`settlementGroup: "fort"`、人口 800、中世後期）に出る城の要素を Blender の詳細モデルに替えた。7 つのシード（人口 800 が 5 つ、300 と 60 が 1 つずつ）で作った城の要素を数え、出る物をすべて対象にした。

### 7.1 作った物

| 物 | 部品 | 作り |
| --- | --- | --- |
| 城内の建物 14 種 | §3.1・§3.2 の施設（門楼を除く）と、3 階建ての `fort.curtain-barracks.module-3` | 1 棟が 1 つの部品。§3 の寸法。高さ `H` は棟までで、煙突と飾りだけがそれを越える |
| 円塔・角塔 | `fort.drum-tower.*`・`fort.square-tower.*` | 裾・2 m の階・頭に分け、CE が塔の高さまで積む。高さ 16 m 以上の円塔は瓦の円錐屋根 |
| 門楼（外門・内門・バービカンの外門） | `fort.gatehouse.passage`・`storey`・`head` | 通路は貫通し、落とし格子を上げ、扉を開いた姿。城壁の高さより 4 m 高く積む |
| 跳ね橋 | `fort.drawbridge-span` | 板・桁・鎖・石の橋台 |
| 石の城壁 | `fort.curtain-loop`（矢狭間）と、CE が線に沿って作る壁 | 市壁の幕壁（`townWallCurtain.ts`）と同じ作り。高さの違う壁どうしの角も留めでつなぐ |

- 史料と根拠はスクリプトの冒頭に書いた。比率は推定を含む。
- 材質は市壁の石積み（`masonry`・`high-medieval-rubble`）と木（`timber`）を共用し、瓦（`roof-tile`）・スレート（`roof-slate`）・漆喰（`lime-plaster`）を足した。屋根は小さい瓦が多いので、石を並べて焼く代わりに numpy で高さから計算する（`surfaces.py`）。
- 軒下・窓の奥・壁の根元の陰は、頂点の色に焼き込む。
- LOD0 の三角形は、大主塔が 13,251、大兵舎が 10,448 で、§4.4 の目安（6,000）を超える。大主塔は 1 棟だけで、LOD0 は 150 m より近い時にだけ描く。上限は `fortFacilityManifest.ts` の `FORT_FACILITY_TRIANGLE_BUDGETS`。
- 作り直しは `npm run assets:fort`（全部で約 20 秒）。

### 7.2 CE での描き方

- `castlePlacement.ts` の `placeCastle` が、城の入力（`CastleKitInput`）から部品の位置を決める。`castleCurtain.ts` が石の城壁を作り、`castleMeshes.ts` の `createCastle` がまとめて描く。描画の呼び出しは材質ごとに 1 回。
- 部品を読み込むまでと、読み込めない所（テストなど）では、前の簡易モデル（`castleKit.ts`）を描く。
- 配置・収容人数・保存データは変えていない。前に保存した砦も新しいモデルで描く。
- 町の城（`citadel`）、散らばった城の出城、交易所の柵も同じ仕組みで描く。町の城だけの部品は §8。
- 建物の床から下は 2 m まで部品が持ち、それより深い所は石積みの基礎を CE が足す。起伏の上の建物に付ける無地の台座は、砦の建物には描かない（石積みを隠すため。`castleSurfaces.ts`）。

### 7.3 残した物

- 簡易モデルのままの物は §8.3。
- 時代差: 石の砦はどの時代も中世後期の形で描く。
- §3 の `fort.gatehouse.small`・`twin`、`fort.viaduct-pier.module`、`fort.stone-bridge.module` は、配置側が出さないので作っていない。

### 7.4 確認

- `fortFacilityManifest.test.ts`（ファイルの一致、材質、三角形の上限、§3 の寸法）、`castlePlacement.test.ts`（塔に隙間がない、門と建物の向き、通路の空き、木の城は前のまま）。
- MV の「Fort and castle parts (Blender)」で部品を 1 つずつ見られる。CE の 3D 画面で、シード `elbxny` などの砦を見た。

---

## 8. 町の城の部品（2026-12-31）

§7 で簡易モデルのまま残した、町の城（`citadel`）の建物と城壁まわりを Blender の部品に替えた。6 つの町（中世初期・盛期・後期、大航海時代）の城に出る物と大きさを数えてから作った。

### 8.1 作った物

| 城の様式（`FortressPlan["style"]`） | 部品 |
| --- | --- |
| `norman-keep` | 主塔 `castle.great-keep`（20 × 16 m）、大広間 `castle.great-hall`（24 × 11 m）、厨房 `castle.kitchen`（8 × 10 m）、礼拝堂 `fort.chapel` |
| `concentric` | 大広間、礼拝堂 |
| `bastion-citadel` | 司令官の館 `castle.governors-house`、兵舎 `castle.barracks`、稜堡と `castle.cannon`・`castle.sentry-box` |
| `motte-bailey` | 木の塔 `castle.timber-keep`、長屋 `castle.timber-hall`、厩舎 `castle.timber-stables`（城壁沿いの棟にも使う） |
| 石の様式の城壁沿いの棟 | `fort.curtain-barracks.module` |
| 砲塔（`gun`） | `fort.drum-tower.head-gun` |

- 様式と部品の対応は `castleAssembly.ts` の `STYLE_PARTS`。厨房は、`norman-keep` の前殿（`norman-forebuilding`）の敷地に置く。敷地が主塔から離れて置かれるため、前の階段は主塔の部品の中に作った。
- 建物の正面は中庭へ向ける。城壁沿いの棟は城壁と反対側へ向ける。小さい城で敷地が縮む時は、高さも同じ割合で縮める。
- 茅葺きの材質 `thatch` を足した。

### 8.2 CE が計画に合わせて作る物

- 稜堡（`castleBastions.ts`）: 傾いた石の壁、飾り帯、砲眼のある厚い胸壁、土の床。大砲は砲眼ごとに 1 門、先端に見張り台。稜堡のある城の城壁とラヴリンも同じ胸壁にする（銃眼と矢狭間を付けない）。
- 木の城壁: 市壁の丸太の柵（`townPalisade.ts`）と、市壁の物見櫓・櫓門。3.6 m より低い柵は通路のない柵と門にする。
- 橋・斜路・階段・高架橋（`castleSolids.ts` の `addCastleBridge`）: 石のアーチと橋脚、欄干。木の橋は板と桁と手すり。
- 裏門（`postern`）: 石の枠と木の戸。
- 丘の木橋の下に出ていた無地の台座は描かない（`castleSurfaces.ts`）。

### 8.3 残した物

- イスラーム・ローマの様式（`islamic-qalat`・`ancient-castra`・`late-roman-walled-town`）の建物は簡易モデルのまま。城壁・塔・門は中世後期の石の部品で描くので、様式に合わせた部品が要る。
- 大主塔 `castle.great-keep` の LOD0 は 16,788 三角形で、§4.4 の目安を大きく超える。1 つの城に 1 棟だけなので、上限（`FORT_FACILITY_TRIANGLE_BUDGETS`）を上げた。§9 の天守で 22,000 にした。
- 高架橋・石橋・斜路・階段は、既定の砦と 6 つの町には出なかった。形は単体で描いて確かめた。

---

## 9. 日本の城の部品（2026-12-31）

HY の依頼で、日本の様式（`japanese-shiro`）の城を、慶長ごろ（1600 年前後）の近世城郭の形で作った。4 つの町と 2 つの単独の砦を生成して、出る物と大きさを数えた。

### 9.1 Blender の部品（`assets-src/fort-facilities/shiro.py`）

| 部品 | 内容 |
| --- | --- |
| `shiro.tenshu`（16 × 16 × 33 m） | 五重の天守と天守台。千鳥破風・唐破風、花頭窓、最上階の廻縁と高欄、金の鯱。入口は天守台の門 |
| `shiro.small-tenshu`（9 × 9 × 19 m） | 三重の小天守と天守台 |
| `shiro.corner-yagura` | 二重の隅櫓。石落としと狭間 |
| `shiro.gate-passage`・`shiro.gate-yagura` | 櫓門。下は石垣と門扉、上は渡櫓 |
| `shiro.tamon-yagura`・`shiro.nagaya`・`shiro.kura`・`shiro.goten` | 多聞櫓、長屋、なまこ壁の土蔵、書院造の御殿 |
| `shiro.bansho`・`shiro.yashiro`・`shiro.well` | 番所、城内の社、瓦屋根の井戸 |
| `shiro.loophole-*` | 土塀の矢狭間・鉄砲狭間 |

- 史料: 姫路城・松本城・松江城の天守、名古屋城の隅櫓、金沢城・彦根城の多聞櫓と長屋、二条城二の丸御殿、江戸城の櫓門。比率は推定を含む。
- 屋根は、反りと隅の跳ね上げのある入母屋と腰屋根を、寸法から作る関数（`irimoya`・`skirt`）で作る。
- 材質は本瓦（`kawara`）、白漆喰（`shikkui`）、打込接の石垣（`ishigaki`）を足した。

### 9.2 CE が作る物（`castleShiro.ts`）

- 石垣: 下へ反って広がる石積み。隅櫓の台も同じ曲線で、城壁の向きにそろえる。
- 土塀: 石垣の外側の縁に、漆喰の壁と瓦屋根、狭間、控え柱。市壁と接する所と門では切る。
- 石垣の高さは外側 5 m・内側 7 m（`CURTAIN_HEIGHT`、`HONMARU_WALL_RISE_METERS`）。前は西洋の城と同じ 10 m と 14 m だった。
- 単独の砦では、施設の種類を日本の建物に置き換える（`SHIRO_FACILITY_PARTS`）。大きい敷地には長屋や蔵を並べて置く。
- 天守の入口は、近くの建物でふさがらない側に向ける。この向きの決め方（`openSide`）は、ほかの様式の独立した建物にも使う。

### 9.3 残した物

- 枡形の外の高麗門と、二の丸の馬出は作っていない。枡形は 2D の図だけに出る。
- 渡櫓の敷地には土蔵を置く。大天守と小天守は、計画が離して置くことがあるため、つながない。
- 城の外の市壁と町家は、町の文化の設定で決まる。城の様式だけを日本にした町では、西洋の市壁と町家が並ぶ。
- 天守の LOD0 は 21,370 三角形。1 つの城に 1 棟だけ。
