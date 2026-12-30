# メッシュなしCEの城の配置バリエーションと自然の要害の立地

作成日: 2026-12-12  
状態: Phase P1〜P5 実装完了（2026-12-12）  
親・関連: [メッシュなしCEの城の手入れ](ce-meshless-castle-overhaul.md)、[自然な起伏](ce-meshless-natural-relief.md)  
対象: メッシュなし（meshless、`src/city-editor/generators/vector/`）のみ。メッシュあり（mesh-first）は対象外。

---

## 1. 目的と背景

現行のメッシュなし CE（`src/city-editor/generators/vector/generation/castle.ts`）では、市壁のある都市に城を生成すると、ほぼすべてが以下の 2 パターンに偏って生成される。

- **3. 城の真ん中あたりで市壁と接している（跨ぎ型）**
- **5. 市壁と接さず、都市の中にある（城内孤立型）**

一方、実在する歴史的都市の城郭を調査すると、実際には **4（市壁の内側に接する）・1（都市と離れた所にある）・2（市壁の外側に接する）** が圧倒的に多く、現行の生成結果と大きく食い違っている。

本設計では以下を実現する。

1. 城と市壁の位置関係を **5つの配置パターン（1〜5）** として明確に定義し、実在する城の頻度順（**4 → 1 → 2 → 3 → 5**）と地形・時代・都市構造に応じた自動選択を導入する。
2. パターン **1（都市と離れた所にある）** において、都市全体の Elevation 設定が平坦（`flat`）でない場合、既存の起伏に好適な高所が無くても**城専用の自然の要害（小高い丘・急峻な丘・崖）**を局所的に生成して配置できるようにする。
3. この局所地形は Elevation 設定に統合するのではなく、**城の立地オプション**として独立させる。FMG 由来都市では FMG の 1 セルが一辺約 40 km と粗いため、**城の周辺だけ FMG セルの標高（`fmgRelief`）から逸脱して局所的な丘・崖を持つことを許容する**。

---

## 2. 史実の調査：実在する城で多い順

中世〜近世ヨーロッパの城壁都市（*Stadtburg*・イングランド/ウェールズの計画都市・フランス/イタリアのシタデル・ドイツの山城と城下町など）の類型論に基づき、5パターンを実在頻度の多い順に整理した。

| 順位 | 番号 | パターン名 | 識別子案（`placementMode`） | 実在頻度（目安） | 軍事・政治・地形上の理由と代表例 |
| :---: | :---: | :--- | :--- | :--- | :--- |
| **1位** | **4** | **市壁の内側に接している**<br>（内接・隅角統合型） | `inner-wall` | 約 35〜45% | 市壁の角や高台に組み込むことで外壁を共用し、外敵防御・市民統制・**市外への直接出入口（裏門）**の確保を両立できる中世城壁都市の王道。<br>例：ロンドン塔、コンウィ城、カーナーヴォン城、カルカソンヌ（コンタル城）、ニュルンベルク城、ヴェローナ（カステルヴェッキオ） |
| **2位** | **1** | **都市と離れた所にある**<br>（独立・分離型） | `detached` | 約 25〜30% | 城は岩山・丘陵・対岸など防御適地を求め、町は市場・水運に適した平地・谷底に発達するため物理的に分離しやすい。自治都市と領主の政治的距離感も影響。<br>例：エディンバラ城、ホーエンザルツブルク城、ハイデルベルク城、ウィンザー城、ウォリック城、リール要塞（近世） |
| **3位** | **2** | **市壁の外側に接している**<br>（外接・突出型） | `outer-wall` | 約 15〜20% | 先にあった城の麓に町と市壁が取り付く形、または既存の市壁の外側に城・近世シタデルを継ぎ足して突出堡塁とする形。市外からの援軍導入・市街地への射界確保に有利。<br>例：トリノのシタデル、アラス要塞、丘端の城の片側に市壁が接続する中世都市群 |
| **4位** | **3** | **城の真ん中あたりで市壁と接している**<br>（跨ぎ型） | `straddling` | 約 5〜10% | 外側が突出堡塁・内側が市内監視拠点となるが、中世では市壁と城の堀が干渉しやすく防御線が複雑化するため、完全な跨ぎより 4 か 2 に寄せることが多い。近世の計画シタデルや橋頭堡型で主に見られる。<br>例：アントワープのシタデル |
| **5位** | **5** | **市壁と接さず、都市の中にある**<br>（城内孤立・中心型） | `interior` | 約 5% 以下 | 最初から市壁と離して市内に置くと、市民反乱時に外部連絡線を断たれて孤立するため避けられる。実例の多くは「元は外縁や単独にあった城が、後の**市壁拡張**で飲み込まれた」結果。<br>例：ノリッジ城、ヨーク（クリフォードズ・タワー）、拡張後のパリ旧ルーヴル城 |

---

## 3. 現行実装の棚卸し（なぜ 3 と 5 に偏るのか）

現行コードの調査結果は以下の通り。

| 箇所 | 現行の挙動 | 3 と 5 に偏る原因 |
| :--- | :--- | :--- |
| `integratedVectorCastleSite()`（`src/city-editor/generators/vector/generation/castle.ts`） | `CASTLE_PROTRUSIONS = [0.3, 0.45, 0.6]` で市壁の輪郭を跨ぐ候補のみ生成し、`out === 0 \|\| out === curtain.length` を弾く。 | 幕壁が一部だけはみ出す **3（跨ぎ）** しか成立しない。市壁の内側に収まって接する **4（内接）** は `out === 0` で除外され、外側に張り出して接する **2（外接）** は `protrusion` の上限 `0.6` のため候補に挙がらない。 |
| `detachedVectorCastleSite()`（同上） | `doc.environment?.relief` が存在し、`DETACHED_MIN_PROMINENCE_METERS = 10`・`DETACHED_MIN_RISE_METERS = 5`・`DETACHED_ADVANTAGE = 5` を満たし、`motte-bailey` でない時のみ発動。 | 既存地形にたまたま条件を満たす孤立丘が無い限り **1（分離）** が選ばれない。緩斜面・平坦地・粗い FMG 標高格子ではほぼ発動しない。 |
| `reserveVectorCastle()`（同上） | `outerWall` がある場合、敷地全体が市壁内側かつ `walls.map(pathSurface)` と非重複の位置のみ許可。`castleSiting()` は `edge` 85% / `central` 15%。 | 統合配置が選ばれなかった場合（`central`、`relationship === "detached"`、二重市壁時の `!inner` ガード、統合配置の失敗フォールバック）はすべて **5（城内孤立）** に落ちる。 |
| `pipeline.ts`（L1359-1389） | `!inner` の時だけ `integratedVectorCastleSite()` を呼ぶ。 | 二重市壁（`innerWall`）の都市では市壁統合が行われず、自動的に **5** になる。 |
| `VectorCitySettingsPanel.ts` / `types/castle.ts` / `types/vector/generation.ts` | 城の位置設定は `position`（`auto \| edge \| central`）と `relationship`（`auto \| integrated \| detached`）の 2 軸、地面設定は `ground`（`natural \| cliff \| slope`）と `groundRiseMeters`。 | 「内接・外接・跨ぎ・分離・城内孤立」の 5 パターンを直接指定できない。また `ground` は城の敷地の人工的な盛土・法面（`VectorEarthwork` の `platform`）であり、城のための自然な丘・崖（`VectorReliefPart`）を作る仕組みが無い。 |

---

## 4. 5つの配置パターンの幾何・生成仕様

### 4.1 配置パターンの型定義

`VectorGenerationSettings.castle` および `CastleSettings` に配置パターン `placementMode`（仮称、既存 `position` / `relationship` との関係は §7 で整理）を導入する。

```ts
export type CastlePlacementMode =
  | "auto"
  | "inner-wall"  // 4. 市壁の内側に接する（1位）
  | "detached"    // 1. 都市と離れた所にある（2位）
  | "outer-wall"  // 2. 市壁の外側に接する（3位）
  | "straddling"  // 3. 城の真ん中あたりで市壁と接する（4位）
  | "interior";   // 5. 市壁と接さず、都市の中にある（5位）
```

### 4.2 各パターンの幾何学的配置規則

| パターン | 市壁と城の位置関係 | 幕壁・市壁の接続方法 | 堀・空き地・アクセス |
| :--- | :--- | :--- | :--- |
| **`inner-wall`（4. 内接）** | 城の敷地全体が市壁の内側に収まり、城の野側（外側）の 1 辺または隅角 2 辺の幕壁が市壁の線に一致する。 | 市壁の直線辺または隅角に城の幕壁外辺を揃える。城と重なる市壁区間は城の外壁と共有し、城の町側幕壁は `townSideCurtain` 相当の開放幕壁として描く（角に接する場合は市壁の 2 辺が城の 2 辺に接続）。市壁の外形は外へ張り出さず、元の市壁輪郭を保つ。 | 町側に堀（`townSideMoat`）と城前空き地を確保。野側（市壁側）に裏門（postern）を設けられる。 |
| **`detached`（1. 分離）** | 市壁（市壁なしの場合は町の敷地）から完全に離れて市外に独立配置。距離の目安は市壁外縁から `40 m 〜 町半径 × 1.5`（図枠・`DETACHED_MAX_REACH` 内）。 | 市壁とは接続しない。城は独立した閉じた幕壁（および任意で全周の堀）を持つ。 | 最寄りの市外街道または市門から登城路（`gradedRoute`）を引く。自然の要害（§6）がある場合は丘・崖の頂上に配置し、尾根側または緩斜面側から折り返し登城路を接続。 |
| **`outer-wall`（2. 外接）** | 城の本体が市壁の外側へ張り出し、城の町側 1 辺の幕壁が市壁の外側に接する（目安：`protrusion = 0.85〜0.95`、または幕壁の町側辺を市壁線にスナップ）。 | **方式A（共有壁・推奨）**：市壁を城の外側 3 辺へ迂回させ（`union`）、城の町側 1 辺が `townSideCurtain` として町に面する（市壁は城の外側を囲む一体防壁となり、城本体は市壁輪郭から大きく外へ突き出す）。<br>**方式B（独立壁の密着）**：市壁は閉じたままとし、城の町側幕壁を市壁の外側へ密着（または短い連絡壁で接続）させ、連絡門でつなぐ。 | 町側には市壁との境界またはエスプラナード（稜堡式の場合）を設け、野側には独立した救援門と短い接続道を出せる。 |
| **`straddling`（3. 跨ぎ）** | 現行の `integratedVectorCastleSite()` と同様、城の敷地が市壁ラインをほぼ半々に跨ぐ（`protrusion = 0.35〜0.55`）。 | 現行通り、市壁を城の野側幕壁へ迂回させ（`union`）、町側幕壁を `townSideCurtain` として生成する。 | 現行の `townSideMoat`・町側空き地・裏門ルールを維持。 |
| **`interior`（5. 城内孤立）** | 市壁と接せず、都市の内部（中心付近〜内郭内）に独立して配置。市壁から最低 `20 m` 以上離す（ただし小規模都市で収まらない場合は緩和）。 | 市壁とは接続しない。閉じた幕壁と任意で全周の堀を持つ。 | 市内の街路へアプローチ道路を接続。広場・教会（civic）とは重ねない。 |

#### 共通の制約・不変条件

- **水域・城壁規則（`wallWaterViolations`）**：`inner-wall` / `outer-wall` / `straddling` で市壁を城へ接続する際、変更後の市壁および城の幕壁が海・湖などの非河川水域（`riverPathId` を持たない `site.water`）の内側へ `2.0 m` を超えて張り出さないことを候補採用条件に含める。
- **道路・経路保証**：既存通り、入口道路から都市中心への到達性を塞ぐ候補は棄却する（`castleAvoid`）。
- **二重市壁（`innerWall`）**：
  - `inner-wall` / `outer-wall` / `straddling` は外側の市壁と接続する（既存 `pipeline.ts` の `!inner` 制限を緩和し、外側市壁に対して統合可能にする）。
  - `interior` の場合は旧市街（内側市壁）の内側に収めることを優先する（歴史的に「拡張で飲み込まれた城」を自然に表現できる）。
- **稜堡式城塞（`bastion-citadel`）**：[ce-meshless-castle-overhaul.md](ce-meshless-castle-overhaul.md) §2.4 の規則を維持し、`interior`（5）には置かない（設定で明示された場合は診断 `castle-bastion-inner` を出して `artillery-castle` へ切替）。
- **砦（`fort` 集落群）**：[ce-meshless-burg-group-generation.md](ce-meshless-burg-group-generation.md) に従い、市壁を持たない独立拠点として拠点複合体エンジン側で生成する（本 5 パターン切替の対象外）。

---

## 5. 自動選択（`auto`）の重みと条件分岐

> 2026-12-30の変更: 市壁のある町では、自動で `detached` を選ばない（高所がある時も）。[ce-meshless-walled-city-medieval-fixes.md](ce-meshless-walled-city-medieval-fixes.md) D2。

`placementMode === "auto"` のとき、以下の条件と重みで配置パターンを決定する（決定論的 PRNG `makeRng("${settings.seed}:castle:placementMode")` を使用）。

### 5.1 市壁が無い都市（`wall === "none"`）

市壁が存在しないため、市壁との位置関係（2・3・4）は成立しない。

| 条件 | 選択パターン |
| :--- | :--- |
| Elevation が `flat` 以外（起伏あり / FMG 都市） | `detached`（1. 都市外の高所・要害）70% / `interior`（5. 集落中心・縁）30% |
| Elevation が `flat`（完全平坦） | `detached`（1. 集落の外縁に独立）50% / `interior`（5. 集落内）50% |

### 5.2 市壁がある都市の基本重み（中世〜一般都市）

| パターン | 基本重み | 備考 |
| :--- | :---: | :--- |
| **4. `inner-wall`（内接）** | **40%** | 最も標準的な中世城壁都市の形 |
| **1. `detached`（分離）** | **25%** | 起伏あり・自然の要害を活用しやすい |
| **2. `outer-wall`（外接）** | **20%** | 城下の町や突出シタデル |
| **3. `straddling`（跨ぎ）** | **10%** | 現行の跨ぎ型を適正比率へ抑える |
| **5. `interior`（城内孤立）** | **5%** | 拡張前の旧城などの希少例 |

### 5.3 地形・時代・都市構造による重み補正

基本重みに以下の補正係数を掛けて正規化する。

| 条件 | 重み補正 | 理由 |
| :--- | :--- | :--- |
| **既存の起伏に好適な孤立丘・高所がある**（現行 `detachedVectorCastleSite` 相当の比高あり） | `detached` × **2.0** | 既存の自然地形に城山があるなら自然にそこを選ぶ。 |
| **Elevation が `flat`（完全平坦）** | `detached` × **0.5**、`inner-wall` × **1.2** | 平坦地では自然の要害の丘を作らないため、市壁統合型（4・2）をやや増やす。 |
| **大航海時代以降 ＋ 稜堡式市壁 / `bastion-citadel`** | `outer-wall` × **1.6**、`straddling` × **1.5**、`detached` × **1.2**、`interior` × **0** | 稜堡式シタデルは外接（トリノ型）・跨ぎ（アントワープ型）・分離（リール型）が史実の中心。 |
| **二重市壁（`innerWall` あり）** | `interior` × **3.0**（約 14% 程度へ上昇） | 市壁拡張によって旧来の城が市内に取り込まれた歴史的経緯を再現。 |
| **同心円計画（`layout === "circulade"` / `"bram"`）** | `interior` × **3.0** | 城や教会を中心に同心円状に発展した町を再現。 |

### 5.4 フォールバック順序

選ばれたパターンが水域・道路・図枠制約でどうしても配置できない場合は、生成全体を失敗させず以下の順でフォールバックし、診断（例：`castle-placement-fallback`）を記録する。

- `detached` → `outer-wall` → `inner-wall` → `straddling` → `interior`
- `inner-wall` → `straddling` → `outer-wall` → `interior`
- `outer-wall` → `straddling` → `inner-wall` → `detached` → `interior`
- `straddling` → `inner-wall` → `outer-wall` → `interior`
- `interior` → `inner-wall` → `detached`

---

## 6. 城の立地地形オプション（自然の要害）

### 6.1 設計方針

- 都市全体の Elevation 設定（`elevationPreset` / `terrainField` / `fmgRelief`）とは切り離し、**城を建てる立地のオプション**（`castle.siteTerrain`、仮称）を設ける。
- Elevation が `flat` 以外のとき（スタンドアロンの `slope` / `dome` / `valley` / `basin` 等、および **FMG 由来都市**）、城のためだけに局所的な自然地形（小高い丘・急峻な丘・崖）を `VectorRelief.parts` に追加してよい。
- **FMG セル標高からの逸脱の許容**：FMG のセルは一辺約 40 km（解像度次第で数十 km）であり、都市スケールの岩山・城山・河岸段丘は FMG の標高格子には表現されない。したがって、FMG 由来都市であっても、城の周辺（半径 100〜250 m 程度）に限って FMG セルの標高（`fmgRelief` の `lattice`）から逸脱した局所的な丘・崖を生成することを仕様として許容する。
- 一方、スタンドアロンでユーザーが明示的に Elevation を `flat` にしている場合は、`siteTerrain === "auto"` では局所的な丘・崖を生成しない（完全平坦な地図の意図を尊重する）。ユーザーが明示的に `low-hill` 等を選んだ場合のみ生成する（§9 決定事項 2 で確認）。

### 6.2 立地地形の種類（`CastleSiteTerrain`）

```ts
export type CastleSiteTerrain =
  | "auto"       // Elevation と配置パターンに応じて自動決定
  | "natural"    // 既存地形をそのまま使用（局所地形を追加しない）
  | "low-hill"   // 小高い丘（緩斜面・登城しやすい城山）
  | "steep-hill" // 急峻な丘（急斜面・折り返し登城路）
  | "cliff-crag";// 崖・岩山（三方を断崖で守り、片側の尾根・坂から登城）
```

各タイプの地形パラメータ目安：

| タイプ | 周辺地盤からの比高 | 山頂平坦部 | 斜面・崖の形状 | 登城路（`gradedRoute`） |
| :--- | :---: | :--- | :--- | :--- |
| `natural` | +0 m | 既存地形のまま | 追加なし | 既存地形に沿う |
| `low-hill` | +8〜15 m | 城敷地＋余白 10〜15 m | 滑らかなドーム／楕円丘（裾野幅 40〜70 m、勾配 10〜20%） | 緩やかに直登または緩いカーブで接続 |
| `steep-hill` | +15〜26 m | 城敷地＋余白 6〜10 m | 急峻な円錐台／尾根状丘（裾野幅 30〜50 m、勾配 30〜50%） | 勾配制限（`CART_GRADE`）に従い山腹を巻く登城路 |
| `cliff-crag` | +18〜35 m | 城敷地＋余白 4〜8 m | 非対称な岩山（三方は急崖・勾配 70%〜垂直、町側または背面 1 方向に尾根・坂のアクセス面） | 尾根・坂の 1 方向から登城路を取り付ける |

### 6.3 `siteTerrain === "auto"` の解決ルール

1. **Elevation が `flat`**（スタンドアロンで `elevationPreset === "flat"` かつ `terrainField` なし）：`natural`（局所地形を追加しない）。
2. **Elevation が `flat` 以外**（スタンドアロン起伏あり、または FMG 由来都市）：
   - まず既存の `VectorRelief` 上に十分な比高（比高 10 m 以上）を持つ好適な自然の高所があるかを探索し、あれば `natural`（既存の高所をそのまま利用）を優先する。
   - 好適な高所が無い場合：
     - **`detached`（1. 分離）** のとき：`low-hill`（40%） / `steep-hill`（30%） / `cliff-crag`（20%） / `natural`（10%）のように高確率で自然の要害を生成する（ただし `motte-bailey` 様式は低地・人工モットが前提のため `natural` にする）。
     - **`outer-wall`（2. 外接）**・**`inner-wall`（4. 内接）** のとき：市壁との接続部で極端な段差が起きない範囲で、低確率（例：15〜20%）で `low-hill` を城の下へ緩やかに盛り上げる（城が町の端のわずかな高台に立つ表現）。`cliff-crag` は自動では選ばない。
     - **`straddling`（3. 跨ぎ）**・**`interior`（5. 城内孤立）**：原則 `natural`（町本体や市壁との段差破綻を防ぐ）。

### 6.4 局所地形の生成方式（`VectorRelief` への組み込み）

- **自然地形（`parts`）と人工土台（`earthworks`）の分離**：
  - 現行の `castle.ground`（`natural | cliff | slope`）と `groundRiseMeters` は、城の敷地の直下を平らに均して盛土・切土する人工土台（`VectorEarthwork` の `platform`）である。
  - 新設する `castle.siteTerrain` の丘・崖は、都市の自然地形（`VectorRelief.parts`）に局所的な地形パーツ（例：既存の `PointTerrainPart` の丘・尾根、または城用の非対称岩山プリミティブ `castle-hill` / `castle-crag`）として追加する。
  - これにより、城を配置する前の地盤自体が自然な丘・崖になり、その頂上に城と登城路（`gradedRoute`）が自然に載る。3D メッシュの崖・岩肌表現も既存の `VectorRelief` / `terrain.ts` の勾配判定とそのまま連携できる。
- **町・河川・水域への干渉防止**：
  - 局所丘・崖の候補地点は、`detached` 探索時に「町の市壁・敷地から裾野半径ぶん離れた陸地」「水域（川・海・湖）と幹線道路を避けた地点」を選ぶ。
  - さらに、丘の高さ関数には市壁境界および水域境界の手前で 0 に減衰する距離減衰（または `smoothstep` クランプ）を掛け、**川の水面が持ち上がったり、市壁や市街地が不自然に傾いたりしない**ことを保証する。
  - 城が `detached` かつ FMG 都市で `fmgRelief` が `high - low < 1e-6` のため `doc.environment.relief` が `undefined` になっている場合でも、FMG の平地セルであれば `source: "fmg"`（または基準標高 2 m の `offset` パーツ）をベースに局所丘パーツだけの `VectorRelief` を生成してよい。

### 6.5 既存の `castle.ground` / `groundRiseMeters` との関係

- `siteTerrain`（自然の要害の丘・崖）が適用された城はすでに自然の高所の上にあるため、既存の `groundRiseMeters` が未指定（`auto`）の場合は追加の人工盛土（`platform` の嵩上げ）を 0 m とし、平坦な天端の整地（cut/fill）のみ行う（二重にそびえ立つ不自然な段差を防ぐ）。
- ユーザーが明示的に `ground` や `groundRiseMeters` を指定した場合は、その値を尊重して天端の人工加工として重ねる。

---

## 7. 設定・UI・後方互換性

### 7.1 型定義と既存設定とのマッピング

`CastleSettings`（`src/city-editor/types/castle.ts`）および `VectorGenerationSettings.castle`（`src/city-editor/types/vector/generation.ts`）に以下を追加する。

```ts
placementMode?: CastlePlacementMode; // "auto" | "inner-wall" | "detached" | "outer-wall" | "straddling" | "interior"
siteTerrain?: CastleSiteTerrain;     // "auto" | "natural" | "low-hill" | "steep-hill" | "cliff-crag"
```

既存の `position`（`auto | edge | central`）と `relationship`（`auto | integrated | detached`）は、保存済み文書・共有レシピ（`share.ts`）・既存テストとの後方互換のため当面残し、`placementMode` が未指定（または `"auto"`）のときに以下のように読み替える。

| 旧 `position` | 旧 `relationship` | 読み替え先の `placementMode` |
| :--- | :--- | :--- |
| `auto` | `auto` | `auto`（§5 の重み付き自動選択） |
| `central` | 任意 | `interior`（5） |
| `edge` | `detached` | `detached`（1） |
| `edge` | `integrated` | `inner-wall` / `outer-wall` / `straddling` から自動選択（既定は `inner-wall` 優先） |
| `auto` | `integrated` | 同上（市壁統合 3 種のいずれか） |
| `auto` | `detached` | `detached`（1）または `interior`（5） |

また、`VectorGenerationSettings.castle.placement`（生成結果として確定した配置の記録、現行は `"detached"` のみ）を確定後の `CastlePlacementMode`（`"inner-wall" | "detached" | "outer-wall" | "straddling" | "interior"`）として保存できるように拡張し、スタイル変更（`restyleVectorCastle`）や再描画で配置がぶれないようにする。

### 7.2 UI 変更案（`VectorCitySettingsPanel.ts`）

メッシュなし CE の城設定セクション（`VectorCitySettingsPanel.ts`）を以下のように整理する。

- **配置（`castlePlacementMode`）**：`Auto` / `Inner wall (4)` / `Detached (1)` / `Outer wall (2)` / `Straddling (3)` / `Interior (5)`（※表示ラベルは i18n で日本語・英語を整備）。
  - 旧来の `castlePosition` と `castleRelationship` の 2 ドロップダウンは、`castlePlacementMode` 1 つに統合した方がユーザーにとって直感的で矛盾（`central` + `integrated` 等）も起きない。
- **立地地形（`castleSiteTerrain`）**：`Auto` / `Natural` / `Low hill` / `Steep hill` / `Cliff / Crag`。
- 既存の `castleSize`、`castleForm`、`castleGround`（人工土台の縁）、`castleGroundRise`、`castleMoat`、`castleStyle` は維持する。

### 7.3 バリデーション・レシピ共有

以下のファイルに新フィールドの許可・検証を追加する。

- `src/city-editor/generators/vector/generation/wallShape.ts`（`isVectorGenerationSettings` のキー一覧と値チェック）
- `src/city-editor/generators/vector/generation/castleChoice.ts`（`vectorCastleChoice` の受け渡し）
- `src/city-editor/types/vector/relief.ts` および `src/city-editor/generators/vector/validation/`（城用の局所地形パーツを追加する場合のスキーマ検証）

---

## 8. 実装フェーズと検証計画

| Phase | 作業内容 | 主な対象ファイル | 完了条件・検証 |
| :---: | :--- | :--- | :--- |
| **P1** | 型定義・設定マッピング・バリデーション・`auto` 選択ロジック（重みと条件分岐・フォールバック） | `types/castle.ts`, `types/vector/generation.ts`, `castleChoice.ts`, `wallShape.ts`, `castle.ts` | 単体テストで重み分布（4 > 1 > 2 > 3 > 5）・条件補正・旧設定互換・バリデーション通過を確認 |
| **P2** | 市壁接続 3 パターン（**4: `inner-wall`**, **2: `outer-wall`**, **3: `straddling`**）と **5: `interior`** の幾何実装、二重市壁対応、`townSideCurtain` / `townSideMoat` 整合 | `castle.ts`, `pipeline.ts` | 4 パターンすべてで市壁・幕壁・堀・道路到達性・`wallWaterViolations` が破綻しないことをテストで確認 |
| **P3** | **1: `detached`** の拡充と、**城の立地地形（`low-hill` / `steep-hill` / `cliff-crag`）**の局所 `VectorRelief` 生成・FMG 標高逸脱許容・登城路接続 | `types/vector/relief.ts`, `relief.ts`, `castle.ts`, `pipeline.ts`, `terrain.ts` | `flat` 時は生成しないこと、起伏あり・FMG 都市では城周辺のみ自然な丘・崖が生成され川・市壁が歪まないこと、登城路が勾配制限内で接続することをテスト確認 |
| **P4** | UI（`VectorCitySettingsPanel.ts`）・i18n・レシピ共有・3D 描画（崖法面・城壁接地）の接続確認 | `VectorCitySettingsPanel.ts`, `i18n` ファイル群, `share.ts` | UI から全 5 パターン＋全 4 立地地形を選んで生成・スタイル切替・再読込が通ること |
| **P5** | 複数シード・FMG 都市での分布と品質の検証（海岸・河川・二重市壁・大航海時代を含む） | 検証テスト / 観測スクリプト | 5 パターンの出現率が目標順（4 → 1 → 2 → 3 → 5）に沿うこと、`castle-unplaced` 率が悪化しないこと、`wallWaterViolations` 0 件 |

---

## 9. 決定事項（2026-12-12 確定）

1. **パターン 2（`outer-wall`：市壁の外側に接する）の市壁のつなぎ方 → 案A 採用**
   - 市壁を城の外側 3 辺へ迂回させて共有壁とする（城の町側 1 辺が `townSideCurtain` として町に面する）。
2. **Elevation が `flat` のときにユーザーが明示的に `siteTerrain: "low-hill"` 等を選んだ場合 → 案A 採用**
   - `auto` のときは `flat` を尊重して平坦（`natural`）のままにし、明示指定時のみ城用の局所丘・崖を生成する。
3. **FMG 由来都市での `flat` 判定 → 案A 採用**
   - FMG セルは広大なため、FMG 由来都市はセル標高差が小さい平地であっても `siteTerrain: "auto"` で城用の丘・崖の生成対象とする（水域直近を除く）。
4. **UI の旧設定（`position` / `relationship`）の扱い → 案A 採用**
   - メッシュなし CE の設定パネル（`VectorCitySettingsPanel.ts`）では旧 2 項目を新しい 1 項目 `castlePlacementMode`（5 パターン＋`Auto`）へ置き換え、内部データ読み込みの後方互換のみ維持する。

---

## 10. 追記：登城路・土台・地形追従型不定形城壁（2026-12-12 実装）

実機確認のフィードバックを受け、以下の 3 点を追加実装した。

1. **登城路の城貫通防止と城門接続（`ascentRoute`）**
   - `ascentRoute()` の障害物・交差禁止対象に城自身の外壁・土台領域（`castleBody`）を追加し、登城路が城の中や土台を横切って埋まる不具合を解消。城の外周を回りながら必ず城門の正面（`out`）へ接続するようにした。
   - 荷車勾配（`CART_GRADE = 0.1`）で迂回しきれない急峻な地形では、城を避けたまま階段・急坂相当（勾配 22% / 35%）で結ぶ段階フォールバックを追加。
2. **城の土台（`terrace`）を外壁の下だけに縮小（`vectorCastleAssembly`）**
   - 従来の `terrace: site`（敷地境界全体＝外壁より 8 m 以上外側まで張り出す土台）を廃止し、外壁の外縁（`offsetRing(ring, CASTLE_WALL_METERS / 2)`）のみに限定。`groundRange` / `baseMeters` も外壁輪郭基準へ改め、外周を回る登城路と土台が干渉しないようにした。
3. **崖・尾根・等高線に沿う不定形城壁（`terrainCastlePolygon` / `summitPolygon`）**
   - Guaita Tower（サンマリノ）、Hohenwerfen（オーストリア）、Hohenzollern（ドイツ）、Bamburgh（イングランド）のような地形追従型の城を実現するため、`detached` の石造城郭（`motte-bailey`・`bastion-citadel` 以外）において正方形限定を撤廃。
   - `steep-hill` / `cliff-crag` では細長い岩尾根型（`ridge`: 6 角形）や不規則多角形クラウン型（`crown`: 5〜7 角形）、既存自然起伏上の高所では等高線トレース型（`contour`: 7 角形）を生成。
   - `VectorReliefCastleLandformPart` に `summitPolygon` を追加し、丘・崖の山頂天端と城の外壁輪郭を一致させた。
