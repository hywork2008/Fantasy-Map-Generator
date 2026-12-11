# Organizations & families UI 拡張と貴族の領地経営・領民感情設計

- **状態**: Draft（2026-12-11 設計初稿・2026-12-11 領主開戦・体制別戦争手順・地図右クリック導線を追記）
- **対象**:
  1. `Characters Overview > Organizations & families` の `countries` 一覧への `Form`・`Culture`・貴族制種別表示追加、および国家画面での貴族階級別一括作製ボタン・件数表示（男爵家・騎士家の無効化）
  2. 中世ヨーロッパ史料に基づく貴族の領地経営アクション（災害対策・公共投資・開墾/干拓・経済特権・税/賦役・治安/司法）と、変化させる FMG 既存要素・変化量、領民の感情・評価モデル、および離反・反抗エスカレーション
  3. 地図右クリック（`MapContextMenu`）から国境のある領地（`NobleHolding` / `Province`）を選び、地域のキャラクター一括作製画面（`Characters Overview > Organizations & families` ＋ `RosterPresetPanel`）へ直接遷移する戦争準備導線
  4. 統治体制（`FeudalRegime` 11 種および `State.form` / `State.formName`）別の戦争手順・私戦可否と、制度を破って行う宣戦布告・布告なき侵略（敵国隣接領／自国内隣接領）の設計
- **関連実装**:
  - [OrganizationRosterPanel.tsx](../../src/extensions/characters/ui/components/OrganizationRosterPanel.tsx)
  - [organizationRosterNavigation.ts](../../src/extensions/characters/ui/organizationRosterNavigation.ts)
  - [RosterPresetPanel.tsx](../../src/extensions/characters/ui/components/RosterPresetPanel.tsx)
  - [charactersUiState.ts](../../src/extensions/characters/ui/charactersUiState.ts)
  - [build.ts](../../src/extensions/characters/roster/build.ts)
  - [presets.ts](../../src/extensions/characters/roster/presets.ts)
  - [rosterProvider.ts](../../src/extensions/nobility/holdings/rosterProvider.ts)
  - [regime.ts](../../src/extensions/nobility/holdings/regime.ts)
  - [allocateEuropean.ts](../../src/extensions/nobility/holdings/allocateEuropean.ts)
  - [allocateGaelic.ts](../../src/extensions/nobility/holdings/allocateGaelic.ts)
  - [lordsDues.ts](../../src/extensions/economy/generators/lordsDues.ts)
  - [rightsOwnership.ts](../../src/extensions/economy/generators/rightsOwnership.ts)
  - [MapContextMenu.tsx](../../src/ui/components/MapContextMenu.tsx)
  - [mapContextMenu.ts](../../src/controllers/mapContextMenu.ts)
  - [mapContextMenuState.ts](../../src/store/mapContextMenuState.ts)
  - [conflictDirector.ts](../../src/extensions/nobility/conflictDirector.ts)
  - [activeConflict.ts](../../src/generators/activeConflict.ts)
  - [warCasusBelli.ts](../../src/generators/warCasusBelli.ts)
  - [frontierAnalysis.ts](../../src/generators/frontierAnalysis.ts)
  - [states-generator.ts](../../src/generators/states-generator.ts)
- **関連設計・資料**:
  - [medieval-european-nobility-holdings.md](medieval-european-nobility-holdings.md)
  - [marshal-player-unauthorized-war.md](marshal-player-unauthorized-war.md)
  - [character-generation-presets.md](character-generation-presets.md)
  - [lords-domain.md](lords-domain.md)
  - [lords-share.md](lords-share.md)
  - [river-levee-and-flood-damage.md](river-levee-and-flood-damage.md)
  - [frontier-expansion.md](frontier-expansion.md)
  - [civic-conditions.md](../simulation/civic-conditions.md)
  - [nobility-land-area-and-cell-ratio.md](../nobility-land-area-and-cell-ratio.md)

## Overview

本設計書は次の 4 つの要求を一貫したデータモデル上で結び付けます。

1. **統治体制と貴族階級の見通し改善・安全な一括作製（UI）**:
   `Characters Overview > Organizations & families` の世界ルート（`countries`）から各国の政体（`Form`）・文化（`Culture`）・貴族制種別を一目で把握できるようにし、国家画面へ遷移した後は公爵・辺境伯・伯爵・子爵などの上位階級を階級単位のボタンと件数表示から安全に一括生成できるようにします。一方、件数が過大になりやすい男爵家（`baron`）と騎士家（`knight` / 騎士封・郷紳推計）は件数のみを表示して一括作製ボタンを無効化します。
2. **中世ヨーロッパ史料に基づく領地経営と領民の反応（シミュレーション）**:
   プレイヤーや AI 貴族が自分の保有領地（`NobleHolding`）に対して、堤防・灌漑・排水・穀物倉・開墾・水車・市場特許・賦役・地代・治安討伐・裁判などの領地経営アクションを行えるようにします。各アクションは既存の Economy セル指標（`floodProtectionByCell`、`fieldDrainageByCell`、`irrigationDevelopmentByCell`、`cultivableAreaByCell`、`forestCover`、`burg.sanitation`、`burg.security` 等）を動かしつつ、領民の感情（`opinion`）・慣習信頼（`customaryTrust`）・不満（`unrest`）を変化させ、圧政や災害放置で反感を買うと「逃散 → 納税拒否・国王提訴 → 武装蜂起・離反」へ進む仕組みを定義します。
3. **地図右クリックからの国境領地選択・地域キャラクター一括作製導線（UI 連携）**:
   他国と戦争を行う前段階として、地図上の国境付近を右クリックしただけで該当する「国境のある領地」を特定し、その領地と配下（領主・家臣・領内都市・駐屯軍）をスコープ設定した状態で地域キャラクター一括作製画面（`RosterPresetPanel` 展開済みの `OrganizationRosterPanel`）へ直接遷移できるようにします。
4. **領主の行動としての宣戦布告・布告なき侵略と統治体制別戦争手順（軍事・制度シミュレーション）**:
   統治体制（`FeudalRegime` 11 種および非封建政体 `State.form` / `State.formName`）ごとに「正規の宣戦布告手順（紋章官の挑戦状 *diffidatio*・猶予期間・評議会/君主裁可）」「辺境襲撃（*cabalgada* / *creach*）や国内私戦（*Fehde* / *guerre privée*）の合法性」を定義したうえで、**制度上は禁じられている手順を破って行う布告なき越境侵略・国内隣接領主への私戦**も、相応の名誉毀損・主君カウンタープレイ・外交エスカレーションのリスク付きで実行可能にします。

---

## §1. Organizations & families UI 改修

### 1.1 現状の課題

1. **世界ルート（`countries`）に統治体制・文化が出ない**:
   [OrganizationRosterPanel.tsx](../../src/extensions/characters/ui/components/OrganizationRosterPanel.tsx#L289-L308) と [organizationRosterNavigation.ts](../../src/extensions/characters/ui/organizationRosterNavigation.ts#L19-L38) では、`group.kind === "countries"` の各行に国家名ボタン（`getRosterOrganizationLabel(o)`）と席数サマリ（`summarizeRoster()`）だけが表示され、`state.form`・`state.formName`・`culture.name`・`regimeForState(state)` が遷移前には分かりません。
2. **国家画面（`state:<id>`）に貴族階級別の一括作製UIが無い**:
   国家画面へ遷移すると、`territories` 配下に個別の `holding:<id>`（イングランド型では数百件）がフラットに並び、爵位別の人数確認や特定階級だけの一括生成を行えません。
3. **プロファイル分断による領地台帳の未反映**:
   新規世界の既定プロファイル `master-20261022-v1` では、[build.ts](../../src/extensions/characters/roster/build.ts#L206-L208) が `if (!reference)` のときだけプロバイダー（`buildNobilityRoster()`）を呼ぶため、経済側で `ensureHoldingsLedger()` により生成された `NobleHolding` 階層が組織一覧へ表示されません。

### 1.2 `Countries` 一覧への `Form`・`Culture`・貴族制表示の追加

`OrganizationRosterPanel` の `group.kind === "countries"` の各行（`o.id` が `state:<id>` に一致する行）で、`pack.states[o.stateId]` と `pack.cultures[state.culture]` を参照し、国名ボタンに続けて以下のバッジ／ラベルを表示します。

| 表示要素 | 参照元 | 表示例（日本語 UI 時） | 備考 |
| --- | --- | --- | --- |
| **政体 (`Form`)** | `state.form` および `state.formName` | `君主制（王国）` / `共和制（自由都市）` | [generatedNames.ts](../../src/i18n/generatedNames.ts) 経由で表示時翻訳し、`lint:i18n` 規約に従う |
| **文化 (`Culture`)** | `pack.cultures[state.culture]?.name` | `English` / `French` / `German` | 文化名は固有名としてそのまま表示（未定義時はハイフン） |
| **貴族制種別** | `regimeForState(state)` | `イングランド型（Honour）`、`フランス型`、`ドイツ型`、`ケルト型` など | `null` の場合は `非封建／台帳対象外`（時代 `historicalPeriod` が中世外のときはその旨を補足） |

- 表示レイアウトは国名ボタンの右横に `[Form (formName) · Culture · 貴族制]` の補助テキストまたはバッジを並べ、その右に既存の `summarizeRoster()` 席数サマリを維持します。

### 1.3 国家画面（`state:<id>`）の貴族階級ごと一括作製ボタンと人数表示

#### 表示条件（貴族制度がある国家のみ）

国家組織 `state:<id>` を開いたとき、次のいずれかを満たす国家（`hasNobilityHierarchy(state)`）にのみ「貴族階級別（Nobility Tiers）」セクションを表示します。

- `regimeForState(state)` が世俗貴族階層を持つ体制（`englishHonour` / `frenchTerritorial` / `germanImmediate` / `italianFeudal` / `iberianConcejo` / `nordicOfficer` / `hungarianCounty` / `gaelicProvincial` / `episcopal`）である。
- または `state.form === "Monarchy"` かつ、該当国家に世俗の `NobleHolding` または `province:<id>` 領主席が存在する。
- `Republic`・`Anarchy`・`italianCommunal`・`urbanCommunal` ではセクションを表示しません。

#### 7 階級バケットの分類・集計（`summarizeStateNobilityTiers()`）

選択中の国家に属する現役 `NobleHolding`（`retiredYear === undefined`）と `WorldRoster` の領主席から、以下の 7 階級バケットを集計して表示します。各行は **`[階級名] : 総数 N 家（生成済 M / 未詳細化 N-M）` ＋ `[この階級を一括作製]` ボタン** で構成します。

| 表示順 | 階級バケット | 判定条件（`NobleHolding` / `RosterRole`） | ボタン有効/無効 | 表示する件数の内訳 |
| :---: | --- | --- | --- | --- |
| 1 | **公爵家 (`duke`)** | `dignity === "duke"` | **押下可**（上限内） | 現役公爵領数 / 生成済人数 |
| 2 | **辺境伯・方伯家 (`margrave` / `landgrave`)** | `dignity === "landgrave"` または `office === "borderCommand"` | **押下可**（上限内） | 現役辺境伯・方伯数 / 生成済人数 |
| 3 | **伯爵家 (`count` / `earl` / `mormaer` / `jarl` / `magnate`)** | `dignity` が `count \| earl \| jarl \| magnate`（`borderCommand` 除く）または `office === "mormaer"` | **押下可**（上限内） | 現役伯爵数 / 生成済人数（対象外国家の辺境州領主も含む） |
| 4 | **子爵・城伯家 (`viscount` / `burgrave`)** | `dignity === "viscount"` または `office === "burgrave"` | **押下可**（上限内） | 現役子爵・城伯数 / 生成済人数 |
| 5 | **セイン・城代・旗手家 (`thane` / `castellan` / `banneret`)** | `office` が `thane \| castellan` または `dignity === "banneret"` | **押下可**（上限内） | 現役席数 / 生成済人数 |
| 6 | **男爵家 (`baron`)** | `dignity === "baron"` | **常時無効 (`disabled = true`)** | 現役男爵領数 / 生成済人数（例: `171 家 (生成済 0)`） |
| 7 | **騎士家 (`knight` / 騎士封・郷紳推計)** | 個別 `dignity === "knight"` 席数 ＋ `Σ knightFees` ＋ 郷紳推計家数（[lords-share.md](lords-share.md) §2.4 基準） | **常時無効 (`disabled = true`)** | 例: `個別 0 家 · 騎士封 1,850 封 · 郷紳推計 ~6,000 家` |

- 該当階級の総数が `0` の行（例: イングランド型の公爵・子爵、フランス型の現状など）は非表示にするか、件数 `0`・ボタン無効でグレーアウトします（原則として「その体制に存在する階級＋参考として 0 件または推計のある男爵・騎士行」を見せる設計を推奨）。
- **件数過多の保護**:
  - `baron` と `knight` は人数が多すぎるため、件数が少ない小国であっても **常に `disabled = true`** とし、ツールチップ／注記で「件数が多すぎるため一括作製は無効です。下の領地一覧から個別に生成してください」と表示します。
  - 上記 1〜5 の階級でも、未生成の対象席数が安全上限 `BULK_NOBILITY_TIER_HARD_CAP = 50` を超える場合は一括ボタンを無効化し、誤って数百人規模を一括生成しないようにします。
- **押下時の処理**:
  該当階級の未詳細化 `roleIds` をまとめた `RosterSelection` を既存のプレビュー確認（`setPreview()`）へ渡し、承認後は 25 席ごとの中断可能バッチ（`materialize`）で生成します。既存の重複排除・メモ用／シミュレーション参加モード設定（`simulate`）をそのまま継承します。

#### 台帳連携・前提整合（[nobility-land-area-and-cell-ratio.md](../nobility-land-area-and-cell-ratio.md) 調査からの引き継ぎ）

1. **`master-20261022-v1` 世界での階級別表示・生成**:
   `master-20261022-v1` でも経済側で `ensureHoldingsLedger()` が作成した `NobleHolding` は存在するため、国家画面の階級集計は `ensureHoldingsLedger()` と `roster` の双方を参照し、ボタン押下時に未登録の `holding:<id>` 組織・役職をオンデマンドで `roster` へ登録してから `materialize` できるようにします（`referenceGeneration` に含まれる既存人物・初期資金は変更しない）。
2. **領地生成側の前提バグ改善**:
   現行の `allocateEuropeanHoldings()` では、`germanImmediate` 初期中世の `duke` 判定不発（`area + c.areaKm2 > 15000` と `>= 15000` の衝突）、`englishHonour` での Earl/Baron 均等割当、および仏独型の男爵未生成が起きるため（[nobility-land-area-and-cell-ratio.md](../nobility-land-area-and-cell-ratio.md) §4）、Phase 1〜2 の進行に合わせて順次解消します。

### 1.4 地図右クリックからの「国境のある領地」選択・地域キャラクター一括作製画面への導線

#### 1. 目的と想定ワークフロー

他国との戦争（§6）を始めるには、自国および隣接する相手国の国境領主・家臣・駐屯軍指揮官が生成されている必要があります。既存の `MapContextMenu`（`src/ui/components/MapContextMenu.tsx`）には都市向けの City Editor や州向けの Region Editor への右クリック導線がありますが、キャラクター一括作製画面への直接導線がありません。そこで地図上の国境付近を右クリックするだけで該当する「国境のある領地」を解決し、地域のキャラクター一括作製画面へ直接遷移する導線を追加します。

```mermaid
flowchart LR
  Click["地図上で右クリック (MapContextMenu)"] --> Resolve["resolveBorderTerritoryAtCell() でセル・領地・国境隣国を解決"]
  Resolve -->|国境あり| EnableBtn["メニュー項目有効: 地域のキャラクター一括作製"]
  Resolve -->|内陸領地・無主地| DisableBtn["メニュー項目無効 (内陸・非国境をツールチップ案内)"]
  EnableBtn -->|CustomEvent| Event["fmg:open-region-roster-bulk-create"]
  Event --> Reg["未登録なら台帳オンデマンド登録 + presetQuery と navigation 設定"]
  Reg --> Dialog["CharactersOverviewDialog (Organizations & families + RosterPresetPanel 展開)"]
  Dialog --> Counterpart["国境領地バナーから隣国側国境領地へも 1 クリック切替"]
```

#### 2. 右クリック地点の領地・国境解決（`resolveBorderTerritoryAtCell()`）

[mapContextMenu.ts](../../src/controllers/mapContextMenu.ts) の `handleMapContextMenu()` にて、`clientToMapPoint()` と `findCell(mapX, mapY)`（町アイコン・ラベル上の右クリックでは `targetBurg` の `burg.cell` へフォールバック）から対象セル `cellId` と所属国家 `stateId = pack.cells.state[cellId]` を取得し、次の優先順で対象領地組織を解決します。

1. **領地台帳（`NobleHolding`）の優先解決**:
   `simulationContext.extensions.nobility`（host から extension モジュールを直接 import せず、`simulationContext` の保存スライスまたは軽量リゾルバ経由で参照し、`lint:architecture` 境界を順守）の現役台帳（`retiredYear === undefined`、同一 `stateId`）から `cellId` を保有する `NobleHolding` を探します。
   - **通常型（連続セル保有）**: `cellIds.includes(cellId)` を満たす領地（`holderKind !== "crown"` を優先し、王領のみなら王領）を採用し、`organizationId = "holding:" + holding.id` とします。
   - **`englishHonour` 等の持分共有セル（`shares`）**: 同一セルを複数領主が共有する場合、国境セル上または該当セル上の持分 `basisPoints` が最大（同率時は上位 `dignity`）の世俗領地（`holderKind === "character"`）を主対象とし、共有している他領地 ID 一覧を `coHolderHoldingIds` として保持します。
2. **領地台帳対象外国家での州フォールバック**:
   該当国家に有効な `NobleHolding` が存在しない場合、`provinceId = pack.cells.province[cellId]` が有効であれば `organizationId = "province:" + provinceId` とします。
3. **極小国家フォールバック**:
   州も持たない単一都市・小国（`provinceId === 0` かつ `stateId > 0`）では `organizationId = "state:" + stateId` とします。

続いて、対象領地が「**国境のある領地**」であるかを次の基準で判定します（既存の `holding.frontier` は `threatenedProvinceIds` 由来で平時の友好国・中立国境を含まない場合があるため、地理的隣接を直接確認します）。

- **陸路国境（`borderKind: "land"`）**: 対象領地のセル集合 `territoryCells` のいずれかのセル `c` について、隣接セル `n`（`pack.cells.c[c]`）のうち陸地（`cells.h[n] >= 20`）かつ別国家（`cells.state[n] > 0 && cells.state[n] !== stateId`）に属するセルが 1 つ以上存在する。
- **海路国境（`borderKind: "sea"`、補助）**: 領内に港湾都市（`burg.port > 0`）を含み、`analyzeSeaFrontiers()`（[frontierAnalysis.ts](../../src/generators/frontierAnalysis.ts)）の海上到達範囲に別国家が存在する。
- **隣接他国と対岸領地の収集（`borderNeighborStates`）**: 接している隣国ごとに `{ stateId, name, relation, borderKind, counterpartOrgIds }` をまとめ、その隣国側の隣接セル `n` を保有する `holding:<id>` / `province:<id>` を `counterpartOrgIds` として記録します。これにより、自国側の国境領地だけでなく「向かい合う敵対・隣国側の領主」も同じ導線から即座に作製できます。

#### 3. `MapContextMenuState`・`MapContextMenu.tsx` の項目仕様

[mapContextMenuState.ts](../../src/store/mapContextMenuState.ts) の `MapContextMenuState` に以下のフィールドを追加します。

```ts
export interface BorderNeighborSummary {
  stateId: number;
  name: string;
  relation: string;
  borderKind: "land" | "sea";
  counterpartOrgIds: string[];
}
```

- `targetCellId: number | null`
- `targetStateId: number | null`
- `targetTerritoryOrgId: string | null`
- `targetTerritoryName: string | null`
- `borderKind: "land" | "sea" | null`
- `borderNeighborStates: BorderNeighborSummary[]`
- `coHolderHoldingIds: string[]`

[MapContextMenu.tsx](../../src/ui/components/MapContextMenu.tsx) には、Characters 拡張が有効なときに次のメニュー項目を追加します（表示文言は `src/i18n/locales/*.json` の `mapContextMenu.*` キーで定義）。

| 右クリック地点の状態 | メニュー項目の状態 | 表示ラベル・ツールチップ例 |
| --- | --- | --- |
| **国境のある領地**（`borderNeighborStates.length > 0`） | **有効（押下可）** | ラベル: `{領地名} の地域キャラクターを一括作製（国境: {隣国名…}）`<br>tooltip: 所属国・領主種別・隣接国と現行外交関係（`Enemy` / `Rival` / `Neutral` 等） |
| **内陸領地**（`targetTerritoryOrgId != null && borderNeighborStates.length === 0`） | **無効（`disabled`）** | ラベル: `{領地名} の地域キャラクターを一括作製`<br>tooltip: 「他国と国境を接する領地でのみ利用できます（内陸領地）」 |
| **無主地・海域**（`targetStateId === 0 || targetStateId === null`） | **無効または非表示** | 海域・無主地では非表示（または `disabled` で領地なしを案内） |

#### 4. 疎結合イベントと一括作製画面の自動設定

`lint:architecture` のレイヤー規約（host の `controllers/` / `ui/` から `extensions/` を無秩序に結合しない）を守るため、メニュー押下時は [mapContextMenu.ts](../../src/controllers/mapContextMenu.ts) の `triggerOpenBorderRegionBulkCreate()` から以下の `CustomEvent` を発火します。

```ts
document.dispatchEvent(
  new CustomEvent("fmg:open-region-roster-bulk-create", {
    detail: {
      organizationId: targetTerritoryOrgId,
      stateId: targetStateId,
      cellId: targetCellId,
      borderKind,
      borderNeighborStates,
      coHolderHoldingIds
    }
  })
);
```

`src/extensions/characters/index.ts` が本イベントを受信すると、次の順で状態を整えてダイアログを開きます。

1. **台帳の同期・オンデマンド登録**: `roster` を読み込み、対象の `holding:<id>` または `province:<id>` が未登録（`master-20261022-v1` 等）であれば §1.3 と共通のオンデマンド登録ヘルパで `roster.organizations` / `roster.roles` / `roster.slots` を補完します。
2. **`useCharactersUiState`（[charactersUiState.ts](../../src/extensions/characters/ui/charactersUiState.ts)）の設定**:
   - `setActiveTab("organizations")`
   - `setRosterNavigation({ organizationId, slotId: undefined, roleId: undefined, includeChildren: true })`
   - `setPresetOpen(true)`（`RosterPresetPanel` を最初から展開状態にする）
   - `setPresetQuery({ ...currentQuery, organizationId, stateIds: undefined, descendants: true })`（[RosterPresetPanel.tsx](../../src/extensions/characters/ui/components/RosterPresetPanel.tsx) の範囲を当該領地＋配下に自動固定）
   - 新設する一時コンテキスト `borderRosterContext` に `{ organizationId, borderKind, borderNeighborStates, coHolderHoldingIds }` を格納
3. **ダイアログ表示**: `api.openDialog("charactersOverview")` を呼び出して表示します。
4. **「国境領地モード」補助バナー（`OrganizationRosterPanel` / `RosterPresetPanel`）**:
   `borderRosterContext` が設定されている間、パネル上部にコンパクトな補助バナーを表示します。
   - 現在の領地が接している他国名・現行外交関係・`borderKind`（陸路／海路）を表示。
   - **隣接相手国の国境領地（`counterpartOrgIds`）へ 1 クリックで切り替えるボタン**を並べ、自国の国境領主と相手国の国境領主の双方を連続で一括生成できるようにします（切替時は `organizationId` と `presetQuery.organizationId` を同時に更新）。
   - `englishHonour` 等の持分共有セルから開いた場合は `coHolderHoldingIds` の切替チップも並べ、同じ国境セルに権益を持つ伯・男爵をまとめて生成できるようにします。

---

## §2. 中世ヨーロッパ史料に基づく「領主が領民にさせたこと」と住民の反応

中世ヨーロッパの領主（公・伯・男爵・城代・修道院・司教領主）が領民（農奴 *villein / serf*・自由農 *freeholder*・特許市民）に課した労働・開発・統治行為と、住民の感情・反応を史料に基づき 6 領域へ整理します。

| 領域 | 中世ヨーロッパ史料の具体例 | 領民への負担・恩恵 | 歴史上の住民反応（支持／反感・反抗） |
| --- | --- | --- | --- |
| **1. 賦役・労働強制**<br>(*Corvée*, *Trinoda necessitas*) | 直営地での週役・季節雇役（*week-work*, *boon-work*）、城砦修繕（*burh-bot*）、橋梁・道路修繕（*brycg-bot*）、軍役（*fyrd*） | 農繁期の労働時間を領主に奪われ、自家圃場の収穫が落ちる。金納化（*commutation*）は負担減 | 慣習の範囲を超えた賦役増徴・金納化の撤回は激しい反発を招いた（1381 年イングランド農民一揆、1524–25 年ドイツ農民戦争「十二箇条」）。 |
| **2. 開墾・干拓・入植**<br>(*Assarting*, *Rodung*, *Polder*) | 森林伐採・荒地開墾（*essartage*）、低湿地排水（フランドルの干拓、イングランド Fenland）、新設開拓村（*villes neuves*, *Lokator* 植民） | 労働は重いが耕地が増え食料安定。特権付与型（数年の免税・自由身分）は入植者を強く惹きつけた | 特権付き入植は定住増・高い信頼を生む。逆に農民の入会林・放牧地を囲い込む強制開墾・森林囲い込みは強い反感と暴動の原因になった。 |
| **3. 災害対策・公共投資・救荒** | 河川堤防・水門整備（*wateringues*）、南欧の灌漑水路（*acequia*）、領主穀物倉の備蓄放出、凶作時の地代減免（*remission*）、都市の暗渠・井戸 | 洪水・旱魃・飢饉による餓死と農地喪失を防ぐ直接の恩恵 | 凶作時に穀物倉を開放し地代を減免する領主は高い信頼を得る。逆に飢饉中の穀物売り惜しみや増税（1315–17 年大飢饉、1358 年ジャックリーの乱前の防衛放棄＋重税）は即座に暴動へ繋がった。 |
| **4. 経済特権・課税**<br>(*Banalités*, *Taille*, *Charter*) | 水車独占（*suit of mill*、使用料 1/13〜1/32・平均 1/16）・パン窯・圧搾機強制、臨時課税（*taille* / *tallage*）、市場特許・都市自治憲章、森林法（*Forest law*） | 独占使用料と臨時課税は農村・町の実質所得を削る。自治憲章・市場特許は商業を活性化 | 過度な使用料・任意の臨時課税（*arbitrary tallage*）・狩猟林囲い込みによる薪炭採取禁止は強い怨嗟を生む。自治憲章の付与は都市民の強い支持と人口流入を生む。 |
| **5. 司法・身分統制** | 荘園裁判所（*manorial court*）の運営、相続税（*heriot*）・婚姻税（*merchet*）、罰金（*amercement*）、農奴解放（*manumission*） | 公平な紛争解決は治安を守るが、罰金目的の濫訴は搾取になる | 公正な裁判と身分解放は高い忠誠を得る。罰金濫用や逃亡農奴の苛烈な追及は逃散（*flight*）と反抗を誘発する。 |
| **6. 軍事動員・防衛・徴発** | 城塞の避難所開放、盗賊・傭兵団討伐、戦時の食糧・荷車徴発（*purveyance*）、農民徴募（*levy*） | 侵略や盗賊から守られる利益と、徴発・兵役損耗の負担が表裏一体 | 領民を守り抜いた領主は慣習信頼を大きく高める。防衛に失敗して略奪されながら身代金や軍税だけを強要すると（1358 年フランス）、即座に貴族への反乱が起きた。 |

---

## §3. 領地経営の状態モデルと領民感情・評価の計算式

### 3.1 保存データ構造（`NobleHoldingGovernanceState`）

既存の `NobleHolding`（領地台帳）とは別に、各 `holdingId` に 1 対 1 で対応する領地統治状態を `simulation.extensions.nobility.holdingGovernance[holdingId]` に保持します。`crown` 以外の `NobleHolding`（および初期値を持つ対象外国家の州領主）が対象です。

```ts
export type RebellionStage =
  | "compliant"   // 従順・安定
  | "grumbling"   // 不満・怠業
  | "evasion"     // 逃散・生産低下
  | "taxRefusal"  // 納税拒否・国王提訴
  | "uprising";   // 武装蜂起・離反危機

export interface HoldingProject {
  id: string;
  actionId: GovernanceActionId;
  targetCellId?: number;
  targetBurgId?: number;
  laborMode: "paid" | "corvee";
  remainingMonths: number;
  totalMonths: number;
  spentPurse: number;
}

export interface NobleHoldingGovernanceState {
  holdingId: number;
  /** 領民の短期〜中期の好感度 (-100..+100、初期 0) */
  opinion: number;
  /** 慣習法遵守・救荒・防衛実績による長期信頼度 (0..100、初期 55) */
  customaryTrust: number;
  /** 反抗・不穏度 (0..100、初期 10。state.religiousUnrest 等と同じく高いほど危険) */
  unrest: number;
  /** 賦役水準 (0=金納免除, 1=軽, 2=標準[既定], 3=重, 4=過酷) */
  burdenCorvee: 0 | 1 | 2 | 3 | 4;
  /** 世界設定 lordsRentIncomeShare (既定 0.16) に対する領地固有の上乗せ/減免 (-0.08..+0.12、既定 0) */
  customaryRentDelta: number;
  /** 水車使用料の領地固有設定 (null=世界設定 millMultureShare 0.0625、または 0.042 / 0.0625 / 0.083) */
  millMultureOverride: number | null;
  /** 森林・入会地政策 */
  forestAccessPolicy: "open" | "customary" | "enclosed";
  /** 荘園裁判の運用方針 */
  justicePolicy: "fair" | "standard" | "extortive";
  /** 領主穀物倉の備蓄量 (wain 換算) */
  granaryReserveWains: number;
  /** 反抗段階（ヒステリシス付き状態機械） */
  rebellionStage: RebellionStage;
  /** 現在の stage が降格条件を満たし続けている連続月数 */
  calmMonthsInStage: number;
  /** 進行中の公共事業・開墾事業 */
  activeProjects: HoldingProject[];
  /** 再実行クールダウン（解除される年*12+月） */
  cooldownUntilMonth: Partial<Record<GovernanceActionId, number>>;
}
```

### 3.2 月次・年次更新式（`tickHoldingGovernance()`）

#### 1. `opinion`（好感度）と `customaryTrust`（慣習信頼度）の自然推移

- `opinion` は毎年末に `0` に向かって `10%` 自然減衰します（`opinion *= 0.9`）。ただし領主が詳細化済みで性格 `compassion < 30` または `greed >= 75` の場合、負の `opinion` の自然回復速度は半分（`5%`）になります。
- 継続方針（政策タブ設定）による毎年の `opinion` / `customaryTrust` 変動：
  - `burdenCorvee`: `0`（`opinion +4`, `trust +2`）、`1`（`opinion +2`, `trust +1`）、`2`（`0`）、`3`（`opinion -5`, `trust -3`）、`4`（`opinion -12`, `trust -8`）
  - `customaryRentDelta`: `-0.04` あたり `opinion +4, trust +2`、`+0.04` あたり `opinion -6, trust -4`（`+0.08` 超で `opinion -14, trust -9`）
  - `forestAccessPolicy`: `"open"`（`opinion +3`）、`"customary"`（`0`）、`"enclosed"`（`opinion -6, trust -4`）
  - `justicePolicy`: `"fair"`（`opinion +3, trust +2`）、`"standard"`（`0`）、`"extortive"`（`opinion -7, trust -5`）

#### 2. `unrest`（不満・不穏度）の計算

長期信頼度 `customaryTrust` は、負の感情が「反抗行動（`unrest`）」へ転化する際の緩衝・増幅係数 `trustFactor` として機能します。

```text
trustFactor = 1.3 - 0.6 * (customaryTrust / 100)   // 信頼 100 → 0.7倍、信頼 0 → 1.3倍
```

毎年の基礎変化量 `deltaUnrestPerYear` は次で算出します（月次ティックでは `1/12` を加算）。

1. **好感度由来**:
   `opinion < 0` のとき `+(-opinion / 15) * trustFactor`、`opinion >= 0` のとき `-(opinion / 25)`。
2. **災害・飢饉増幅**:
   所属国家の災害状態 `DisasterStage`（[climateDisasters.ts](../../src/extensions/economy/generators/climateDisasters.ts)）が `active` のとき正の `unrest` 増加量を `1.5` 倍、`severe` のとき `2.0` 倍にします（当該年に領主が「穀物倉の救荒放出」または「凶作時の地代半減」を実行済みなら `1.0` 倍に抑制し、追加で `unrest -8`）。
3. **防衛失敗・略奪ペナルティ**:
   領地セルが敵軍の通過・略奪・占領被害を受けたとき、即座に `customaryTrust -12`、`opinion -15`、`unrest +15` を適用します。
4. **治安・充足による沈静**:
   領内 burg 平均治安 `security >= 60` かつ深刻な食糧不足がない年は追加で `unrest -3`。

#### 3. 領主の能力・性格と未詳細化席の扱い

- 詳細化済み `Character` がいる場合、事業費用には `stewardship` 係数 `clamp(1.2 - 0.02 * stewardship, 0.75, 1.15)`、恩赦・特権・和解による `opinion` 増加には `diplomacy` 係数 `clamp(0.8 + 0.02 * diplomacy, 0.8, 1.25)` を掛けます。
- **未詳細化席の契約維持**: `holderCharacterId` が無い未詳細化 Holding は能力値 `10`・性格値 `50` 相当（係数はすべて `1.0`）として計算し、NPC を作らなくても世界の統治シミュレーションが成立する [medieval-european-nobility-holdings.md](medieval-european-nobility-holdings.md) の契約を維持します。

---

## §4. 貴族の領地経営アクション一覧（変化要素と変化量）

以下の 16 種のアクションを定義します。事業系アクションでは **「賃金雇用（`paid`）」** と **「賦役動員（`corvee`）」** を選べるものがあり、`paid` は領主財布（`Character.wealth` または `lordPurses`）から市場の農村世帯・職人へ資金を払うため資金消費が大きい代わりに領民の支持を得られ、`corvee` は資金支出を約 65〜75% 抑えられる代わりに該当セルの農作業労働（`cropLaborCoverage`）を削り `opinion` と `customaryTrust` を下げます。

### 4.1 災害対策・公共投資（5 種）

| # | ID / アクション名 | 前提・対象 | 資金・期間（標準 1 セルあたり目安） | 変化させる FMG 既存要素と変化量 | 住民感情・信頼・不満の変化 |
| :---: | --- | --- | --- | --- | --- |
| 1 | `build_levee`<br>**河川堤防・水門の築造/補修** | 河川あり（`fl > 0`）または洪水危険度 `>= 0.30` の領地セル | `paid`: 領主財布 `35`、6 か月（石材・木材を市場から購入）<br>`corvee`: 財布 `10`、6 か月、農村労働 `-8%` | 対象セルの `floodProtectionByCell` **`+0.20`**（上限 `0.85`）。洪水による農業被害軽減 | `paid`: `opinion +10`, `trust +6`, `unrest -4`<br>`corvee`: `opinion -4`, `trust +2`, `unrest +3`（洪水危険セルなら反発半減） |
| 2 | `build_irrigation`<br>**灌漑水路・溜池の整備** | 乾燥度・水ストレスあり、または耕地ありのセル | `paid`: 領主財布 `30`、6 か月<br>`corvee`: 財布 `9`、6 か月、農村労働 `-8%` | `irrigationDevelopmentByCell` **`+0.15`**（上限 `1.0`）、`irrigationConveyanceEfficiency` **`+0.08`**。旱魃時の収穫低下を緩和 | `paid`: `opinion +8`, `trust +5`, `unrest -3`<br>`corvee`: `opinion -5`, `trust +1`, `unrest +4` |
| 3 | `dig_drainage`<br>**農地排水溝の掘削** | 湿潤・低平な耕地セル | `paid`: 領主財布 `24`、4 か月<br>`corvee`: 財布 `7`、4 か月、農村労働 `-6%` | `fieldDrainageByCell` **`+0.18`**（上限 `1.0`）。過湿年の麦・牧草収量維持 | `paid`: `opinion +7`, `trust +4`, `unrest -2`<br>`corvee`: `opinion -4`, `trust +1`, `unrest +3` |
| 4 | `granary_relief`<br>**領主穀物倉の備蓄と救荒放出** | 備蓄購入（平時）、放出（凶作・`DisasterStage` が `watch` 以上） | 備蓄購入: 市場の穀物を領主財布で買い `granaryReserveWains` へ積立<br>放出: 費用 `0`（現物放出）、即時 | 放出対象市場・セルの当該年の食糧不足（shortfall）を **`35%〜50%` 軽減**。貧窮死・飢餓離散を抑止 | 平時備蓄: `trust +2`<br>凶作放出: **`opinion +22`**, **`trust +14`**, **`unrest -15`** |
| 5 | `urban_sanitation_roads`<br>**都市排水・井戸・橋梁道路整備** | 領地内に `burg` を持つセル | `paid`: 領主財布 `28`、4 か月<br>`corvee`: 財布 `8`、4 か月 | `burg.sanitation` **`+8〜+12`**（`UrbanWaterSystem` 排水維持に上乗せ）、領内移動路の損耗回復（橋梁は [bridgeSkewPolicy.ts](../../src/utils/bridgeSkewPolicy.ts) 準拠） | `paid`: `opinion +9`, `trust +5`, `unrest -4`<br>`corvee`: `opinion -5`, `trust 0`, `unrest +4` |

### 4.2 開墾・干拓・入植（3 種）

| # | ID / アクション名 | 前提・対象 | 資金・期間・条件 | 変化させる FMG 既存要素と変化量 | 住民感情・信頼・不満の変化 |
| :---: | --- | --- | --- | --- | --- |
| 6 | `chartered_assart`<br>**特権付き開墾・新村植民 (*Villes neuves*)** | `forestCover >= 0.25` かつ未開墾適地が残るセル | 領主財布 `20`（道具・初期食料支援）＋ **3 年間の地代半減**、12 か月 | 対象セルの `forestCover` **`-0.08`**、`cultivableAreaByCell` **`+6%〜+10%`**、農村人口流入 **`+4%〜+8%`**（他セル・過剰人口からの移入）、`agTechStock` **`+0.05`** | **`opinion +15`**, **`trust +10`**, **`unrest -8`**（歴史上の自由身分・免税入植の再現） |
| 7 | `forced_reclamation`<br>**強制開墾・沼沢干拓 (*Corvée*)** | `forestCover >= 0.20` または未開墾湿地のあるセル | 領主財布 `6`、9 か月、農村労働 **`-12%`**（期間中） | `forestCover` **`-0.10`**、`cultivableAreaByCell` **`+6%〜+10%`**。ただし期間中の既存耕地の `cropLaborCoverage` 低下 | **`opinion -14`**, **`trust -8`**, **`unrest +12`**（過酷な労働動員＋入会地喪失への反発） |
| 8 | `agtech_patronage`<br>**農具・牛馬・肥培投資の助成** | 領地内の農村セル | 領主財布 `22`（市場の `Tools`・役畜を購入して貸与）、3 か月 | 所属市場の `agTechStock` **`+0.10`**、対象セルの `soilFertility` **`+0.04`**、領主威信 `prestige +2` | `opinion +8`, `trust +5`, `unrest -3` |

### 4.3 経済特権・施設（3 種）

| # | ID / アクション名 | 前提・対象 | 資金・期間・条件 | 変化させる FMG 既存要素と変化量 | 住民感情・信頼・不満の変化 |
| :---: | --- | --- | --- | --- | --- |
| 9 | `grant_market_charter`<br>**市場特許・定期市の開設/自治憲章** | 領内に `burg` がある（クールダウン 5 年） | 領主財布 `30`（または王への特許料 `15`）、即時〜3 か月 | 領内市場の取引活性・`craftSaleToll` 領主取り分発生、対象町の商業人口成長 **`+3%〜+5%`**。自治憲章時は町の自由度上昇 | 市場開設: `opinion +10`, `trust +6`, `unrest -5`<br>自治憲章付与: **`opinion +20`**, **`trust +12`**, **`unrest -12`** |
| 10 | `set_banality_mill`<br>**水車独占（*Suit of Mill*）と使用料設定** | 領内に水車または `burg` がある | 資金 `0`（設定変更、年 1 回変更可） | `millMultureOverride` を選択：<br>・寛容 (`1/24` = `0.042`)<br>・慣習 (`1/16` = `0.0625`)<br>・重率 (`1/12` = `0.083`)<br>※領主の水車収入が約 `0.67倍 / 1.0倍 / 1.33倍` に変動 | 寛容: 年 `opinion +5`, `trust +3`<br>慣習: `0`<br>重率: 年 **`opinion -10`**, **`trust -7`**, **`unrest +8`** |
| 11 | `levy_extra_tallage`<br>**臨時課税・御用金 (*Taille / Aid*)** | 平時または戦時（クールダウン 2 年） | 資金 `0`（領内農村・町財布から年間地代の **50% 相当** を即時徴収） | 領主財布へ一時現金収入（`postRuralCash` / `postBurgCash` → 領主）。農村・町の購買力と貯蓄が一時減少 | 通常時: **`opinion -18`**, **`trust -12`**, **`unrest +15`**<br>防衛戦時（敵対国境あり）: `opinion -8`, `trust -3`, `unrest +6` |

### 4.4 税・賦役・森林方針（3 種）

| # | ID / アクション名 | 選択肢 | 変化させる FMG 既存要素と変化量 | 住民感情・信頼・不満の変化（年あたり / 切替時） |
| :---: | --- | --- | --- | --- |
| 12 | `set_rent_and_remission`<br>**地代水準の改定・凶作時地代減免** | `customaryRentDelta` (`-0.08..+0.12`) または 1 年限りの「凶作時地代半減 (*Remission*)」 | 実効地代率 `clamp(lordsRentIncomeShare + customaryRentDelta, 0.04, 0.35)` に比例して `lordsDues.ts` の月次地代収入が増減 | 減免（`-0.04` 毎）: 年 `opinion +4`, `trust +2`<br>増徴（`+0.04` 毎）: 年 `opinion -6`, `trust -4`<br>凶作時地代半減: 当該年 **`opinion +18`**, **`trust +10`**, **`unrest -14`** |
| 13 | `set_corvee_commutation`<br>**賦役水準の決定・金納化 (*Commutation*)** | `burdenCorvee` (`0` 金納免除〜`4` 過酷) | `0`（金納化）は直営地・公共事業の労働動員を不可にする代わり農家の自作労働を最大化。`3〜4` は直営地収益 `+10%〜+20%`、農村余暇・生産効率低下 | `0`: 年 `opinion +4`, `trust +2`<br>`3`: 年 `opinion -5`, `trust -3`, `unrest +4`<br>`4`: 年 **`opinion -12`**, **`trust -8`**, **`unrest +10`** |
| 14 | `set_forest_policy`<br>**森林法・入会地規制** | `"open"`（開放）/ `"customary"`（慣習）/ `"enclosed"`（狩猟囲い込み） | `"open"`: 農村の薪炭・豚放牧余裕増、森の伐採圧微増<br>`"enclosed"`: 領主の狩猟威信 `prestige +1/年`・林産収入増、農村の薪炭・家畜餌悪化 | `"open"`: 年 `opinion +3`<br>`"enclosed"`: 年 **`opinion -6`**, **`trust -4`**, **`unrest +5`** |

### 4.5 治安・司法・防衛（2 種）

| # | ID / アクション名 | 前提・対象 | 資金・期間 | 変化させる FMG 既存要素と変化量 | 住民感情・信頼・不満の変化 |
| :---: | --- | --- | --- | --- | --- |
| 15 | `patrol_and_fortify`<br>**盗賊討伐・城砦避難所の整備** | 領内いずれかのセル・`burg`（クールダウン 1 年） | 領主財布 `18`（＋家政騎士・守備兵の稼働）、3 か月 | 領内 `burg.security` **`+8〜+15`**（上限 `100`）、隊商襲撃リスク低下、領主 `prestige +2` | `opinion +10`, `trust +8`, `unrest -6` |
| 16 | `set_manorial_justice`<br>**荘園裁判方針（公正裁定 vs 罰金濫用）** | 常時（年 1 回変更可） | 資金 `0`（`"fair"` は裁判維持費として領主地代収入の `5%` 相当を支出、`"extortive"` は罰金収入として年間地代の `+12%` を徴収） | `"fair"`: 領内 `burg.security` **`+3/年`**（上限 `85`）<br>`"extortive"`: 領主へ罰金現金流入、`burg.security` **`-2/年`** | `"fair"`: 年 `opinion +3`, `trust +2`, `unrest -2`<br>`"extortive"`: 年 **`opinion -7`**, **`trust -5`**, **`unrest +6`** |

---

## §5. 反感・評価低下から「離反・反抗」へのエスカレーション設計

### 5.1 5 段階の状態機械（ヒステリシス付き）

`unrest`（0〜100）および極端な `opinion` を入力として、以下の 5 段階を遷移します。一度悪化した段階は、昇格閾値より **10 ポイント低い降格閾値** を **12 か月連続** で下回らない限り降格しません（ヒステリシス）。

| 段階 | 昇格条件 | 降格条件（12 か月継続） | 領地・経済・政治への具体的影響 |
| --- | --- | --- | --- |
| 1. **`compliant`**（従順・安定） | 初期状態 | — | 通常稼働。さらに `opinion >= +40 && customaryTrust >= 70` のときは「名君ボーナス」（地代回収 `100%`、農村移入 `+15%`、戦時防衛士気向上）。 |
| 2. **`grumbling`**（不満・怠業） | `unrest >= 25` または `opinion <= -20` | `unrest < 15 && opinion > -10` | **怠業**: 賦役効率 `-15%`、地代回収 **`-5%`**、領内 `burg.security` `-2/年`。`corvee` 事業の工期が `+25%` 延長。 |
| 3. **`evasion`**（逃散・生産低下） | `unrest >= 45` または `opinion <= -45` | `unrest < 35 && opinion > -30` | **逃散（*Flight*）**: 毎年農村人口の **`2%〜6%`** が近隣の低不満領地・自治都市・隣国セルへ流出（`cells.pop` 移動）。地代回収 **`-15%`**、開墾・`corvee` 事業停止、`prestige -3/年`。 |
| 4. **`taxRefusal`**（納税拒否・提訴） | `unrest >= 65` または `opinion <= -65` | `unrest < 55 && opinion > -45` | **不払いと国王提訴**: 地代・使用料回収 **`-50%`**（水車独占無効化）。領民代表が国王・上位領主へ訴状を送り、主君の `Solidarity -10〜-20`、国王による権利調査（*quo warranto*：罰金または権利剥奪リスク）、国家の `state.civilUnrest` への波及が発生。 |
| 5. **`uprising`**（武装蜂起・離反） | `unrest >= 85`（または `taxRefusal` が 2 年連続悪化） | 解決イベントのみ | **武装反乱**: 地代・税収 **`0%`**、領内 `burg.security -25`、直営地・水車・領主館への襲撃被害。反乱規模に応じた局地反乱勢力（一時的な敵対部隊／封鎖状態）が発生。 |

### 5.2 `uprising`（武装蜂起）の 3 つの決着ルート

`uprising` に達した領地は、領主または国家の対応によって次の 3 パターンのいずれかで決着します。

1. **武力鎮圧（Suppression）**:
   領主の家政騎士・私兵、または国家の野戦軍を派遣して鎮圧。鎮圧に成功しても領地人口が `3%〜8%` 損耗し、当該年の農業生産が低下、`customaryTrust` が **`-25`** 低下したまま `unrest = 45`（`evasion` 段階）から再開するため、事後の融和策なしには再発します。
2. **譲歩・和解（自由憲章 *Charter of Liberties* の付与）**:
   領主が「賦役金納化（`burdenCorvee = 0`）＋地代減免（`customaryRentDelta <= -0.04`）＋罰金方針撤廃（`justicePolicy = "fair"`）＋一時賠償（市場・農村へ資金返還）」を受け入れることで和解。即座に `unrest = 20`（`grumbling` 以下）へ落ち着き、以後 5 年間は当該領地の特権を領主が一方的に撤回できなくなります。
3. **鎮圧失敗・放置による離反（Defection / Commune Independence）**:
   領主が 12 か月以内に鎮圧も譲歩も行えず、国家軍の支援も入らない場合（または領主側が敗北した場合）、領地は次のように離反します。
   - **国境に接する領地（`holding.frontier === true` かつ隣接する敵対・非敵対他国がある場合）**: 隣接国への保護要請・寝返りが発生し、該当セルの `cells.state`（および `NobleHolding` の所属国家）が隣国へ移ります（国境離反）。
   - **内陸領地・都市中心の領地（`seatBurgId > 0`）**: 領主は追放・死亡扱いとなり、該当都市・周辺セルが自治共同体（`holderKind: "commune"`、`tenure: "urbanJurisdiction"`）へ転換するか、国王直轄（`crown`）へ没収されて再分配されます。

---

## §6. 領主の行動としての宣戦布告・布告なき侵略と統治体制別戦争手順

本章では、プレイヤーまたは AI が領主（`NobleHolding` 保有者または辺境州領主）として行う **「敵国・隣国への宣戦布告 / 布告なき侵略」** および **「自国内の隣接領主への私戦（*Fehde* / *Guerre privée*）」** について、統治体制ごとの制度的根拠と、あえて制度を破った場合の挙動を設計します。

### 6.1 史料調査：統治体制ごとの戦争手順・私戦可否と「制度を破る行為」

中世〜近世初頭の歴史上、領主が単独で戦争を起こせるか否かは統治体制ごとに大きく異なり、また「制度上は禁止されていても領主が法を破って軍事行動に出る」事例が政治・外交の転換点になりました。以下に、FMG の `FeudalRegime`（11 種）と非封建政体（`State.form` / `State.formName`）の史料整理を示します。

#### 表 A：中世ヨーロッパ統治体制（`FeudalRegime` 11 種）の戦争手順と制度逸脱

| `FeudalRegime` | 正規の戦争手順・根拠法 | 国内隣接領主への私戦 | 敵国・隣国への領主開戦 | 歴史上の「制度を破った行為」と帰結 |
| --- | --- | --- | --- | --- |
| **`germanImmediate`**<br>（ドイツ・帝国直属領型） | **フェーデ権（*Fehderecht*）**。1356 年金印勅書第 17 章で、正当な法的救済が得られない場合の自助行為として、**書面による挑戦状（*Absagebrief* / *diffidatio*）＋ 3 日間の事前猶予**を義務付け。1495 年**永久帝国平和令（*Ewiger Landfriede*）**により帝国最高法院（*Reichskammergericht*）設置と引き換えに全面禁止。 | **後期中世以前は猶予付きで合法**（*Fehde*）。1495 年相当の平和令後は違法。 | 対外公式戦は皇帝・帝国議会承認が原則。**辺境伯（`office === "borderCommand"`）**は防衛・反撃裁量が大きい。 | ・3 日猶予や挑戦状を省いた奇襲（*Raubritter* 盗賊騎士扱い）<br>・1495 年以降も私戦を強行した諸侯・騎士（ゲッツ・フォン・ベルリヒンゲン、フランツ・フォン・ジッキンゲン）→ **帝国アハト刑（*Reichsacht*：法外追放と領地没収対象化）** |
| **`frenchTerritorial`**<br>（フランス領域諸侯型） | **私戦（*guerre privée*）の段階的制限**。12 世紀までは大諸侯の独自開戦が慣習だったが、フィリップ 2 世〜ルイ 9 世が**王の 40 日休戦（*Quarantaine-le-Roi*）**（一族報復前の 40 日冷却期間）と**王の保証休戦（*asseurement*）**を課し、1258 年には王領内の私戦を禁止。対外・公式開戦は紋章官（*herald*）による *diffidatio* を要する。 | 初期〜盛期は 40 日猶予後に可、**後期中世は王権により禁止**。 | ブルゴーニュ・アキテーヌ・フランドル等の大諸侯（`duke` / 大伯）は事実上独自交戦。小領主は王権の許可を要する。 | ・*Quarantaine-le-Roi* 破りや王領内での私戦（アルマニャック派 vs ブルゴーニュ派の内戦）<br>・休戦中に傭兵団（*Routiers* / *Écorcheurs*）を黙認・雇って行った無布告越境略奪 → 王権による叛逆罪訴追・没収・鎮圧 |
| **`englishHonour`**<br>（イングランド王権集中＋辺境特例） | 本土は**「国王の平和（*King's Peace*）」**により私戦を重罪・反逆（*treason / felony*）として全面禁圧。対外戦は国王大権＋議会（*Parliament*）の軍税承認が正規手順。**唯一の制度的特例**がウェールズ辺境領主（*Marcher Lords*：`office === "borderCommand"`）で、王権特権（*jura regalia*）として私戦・築城が合法視された。スコットランド国境では報復追撃（*hot trod*）が慣習化。 | **本土は厳禁**。<br>**辺境伯（`borderCommand`）のみ合法**（エドワード 1 世の *Quo Warranto* 等で一部規制）。 | 本土領主は国王命令のみ。辺境領主は対外襲撃・防衛の独自権限を持つ。 | ・マグナ・カルタ第 61 条の抵抗権発動やバロン戦争<br>・薔薇戦争期の偽装封建制（*bastard feudalism*：私兵団 *livery and maintenance* による私戦）<br>・英蘇国境 *Border Reivers* の無布告越境掠奪 → 叛逆罪・私権剥奪（*attainder*） |
| **`italianFeudal`**<br>（南イタリア・シチリア型） | 1231 年**メルフィ憲法（*Liber Augustalis*）**が私戦（*faida*）・決闘・無許可築城をすべて禁じ、武力行使を国王独占とした。 | **全面禁止**。 | **国王命令のみ**。 | ・シチリアの晩鐘（1282 年）やナポリのバロン陰謀（1485 年 *Congiura dei Baroni*）による蜂起・外国軍引き入れ → 王軍討伐・処刑・領地没収 |
| **`italianCommunal`**<br>（イタリア都市コムーネ型） | 大評議会（*Consiglio Maggiore*）またはシニョーレの決議 → 執政長官（*Podestà*）や民兵隊長（*Capitano del Popolo*）が市民軍・傭兵契約（*condotta*）を動員し開戦布告。 | 都市間の対立・同盟抗争は日常的。同一国家（連邦・宗主）内でも自治都市の独自抗争が多発。 | **評議会・執政決議により自律開戦可**。 | ・傭兵隊長（*Condottiere*）が「解雇された独立傭兵団」を装って行う無布告越境侵攻（トスカーナ〜ロンバルディアの代理戦争）<br>・亡命派閥（*fuorusciti*）を使った夜襲政変 |
| **`urbanCommunal`**<br>（自由都市・ハンザ都市同盟型） | 市参事会（*Rat*）または同盟会議（*Hansetag*）の議決によるフェーデ宣言・海上封鎖・私掠認可。 | 都市法域外への攻撃はフェーデ宣言が必要。 | 市参事会決議で海上封鎖・対諸侯フェーデが可能（皇帝・国王の承認は事後・形式化しがち）。 | ・近隣の貴族城塞を「盗賊騎士の巣窟」として無布告で先制破却<br>・宣戦布告なき商船拿捕・報復掠奪（*Kaperkrieg*） → 帝国平和令違反・賠償請求 |
| **`iberianConcejo`**<br>（イベリア都市民兵・騎士修道会型） | 正規遠征は国王召集（*fonsado*）。一方レコンキスタ辺境では自治体民兵（*Concejo*）や騎士修道会（`holderKind === "order"`）による越境騎兵襲撃（**カバルガダ *cabalgada***）が地域法典（*Fueros*）で公認（戦利品の 1/5 は王税 *quinto real*）。貴族間私戦は *Siete Partidas* 等で制限しつつ公式挑戦（*desafío*、9 日猶予）が残存。 | 9 日猶予の *desafío* により一部限定容認（時代とともに王権が禁止）。 | **辺境の *cabalgada*（小〜中規模越境襲撃）は慣習的に合法**。本格征服は国王承認。 | ・王命や休戦協定を無視した独自遠征・貢納強要（エル・シッド型の辺境軍事行動・*parias* 私収） → 国王からの追放（*ira regia*）と領地没収 |
| **`nordicOfficer`**<br>（北欧官吏・ティング型） | 地方民会（*Thing*）同意と王命による海軍動員（*Leidang*）が正規。官吏（*Sysselman*）は徴税・司法官であり独自開戦権を持たない。私闘・血讐（*blodhevn*）は 13 世紀の王法（ノルウェー 1274 年マグヌス改定律等）で厳禁。 | **違法**（早期の血讐のみ非公式残存）。 | **不可**（王と民会の承認必須）。 | ・内乱期の地方豪族による私兵動員、バルト海での海賊団（*Vitalienbrüder*）黙認・越境略奪 → 王の平和違反として追放・討伐 |
| **`hungarianCounty`**<br>（ハンガリー城県・マグナート型） | 1222 年**金印勅書（*Aranybulla*）**により貴族は防衛戦のみ義務を負い、対外遠征は国王の資金負担と貴族会議同意を要する。国境総督（*Bán*：`office === "ban"`）は国境防衛裁量を保持。また王が憲章に背いた際の**抵抗権（*ius resistendi*）**を明文化。 | 王法上は禁止（ただし弱体王権下で事実上頻発）。 | *Bán* は国境防御・反撃可。対外侵攻は王の遠征令が必要。 | ・13〜14 世紀の「小王（*kiskirályok*）時代」（チャーク・マーテー等）における大マグナートの県職私物化、国内私戦、隣国との独自外交・侵攻 |
| **`gaelicProvincial`**<br>（ケルト・スコットランド型） | 地方王・大伯（*Mormaer*）や氏族長の軍事権が強く、上王権（High King）の中央統制は緩い。家畜・財宝略奪遠征（**クレアハ *Creach***）と氏族間の報復戦が伝統的慣習として広く行われた。 | **慣習上ほぼ許容**（氏族間抗争・*Creach*）。 | 上王・国王の承認なしでも大伯・氏族長による越境襲撃が常態化。 | ・王命による停戦期間中の越境襲撃（*Border Reivers*）<br>・ヘブリディーズ諸島領主（*Lord of the Isles*）による王権無視の対外同盟・侵攻 → 爵位剥奪（*forfeiture*） |
| **`episcopal`**<br>（司教領・聖界諸侯型） | 聖職者の直接流血忌避の原則から守護代官（*Vogt* / *Advocatus*）や家臣騎士（*Ministerialis*）が軍事指揮を代行。正当戦争論（*bellum iustum*）・教会法上の破門・異端討伐・帝国フェーデ手続に基づく開戦が正規。 | 帝国・王国法に準じる（守護代官を通じたフェーデ宣言が必要）。 | 聖職領主の単独領土拡張戦は教会法・皇帝権の制約を受ける（防衛・破門執行は可）。 | ・武装司教の直接出陣や、教区境界紛争での無布告軍事占拠、守護代官による主君領の無断私戦 → 教皇庁譴責・王権による世俗領（*regalia*）差し押さえ |

#### 表 B：非ヨーロッパ・その他 FMG 政体（`State.form` / `EXCLUDED_FORM_NAMES`）の戦争手順と逸脱

`regimeForState(state)` が `null` となる非ヨーロッパ封建政体・近代/古典政体・特殊政体（[states-generator.ts](../../src/generators/states-generator.ts) および [regime.ts](../../src/extensions/nobility/holdings/regime.ts)）でも、州領主（`province:<id>`）や特殊君主国が戦争を起こす際のルールを整合させます。

| 政体区分（`State.form` / `formName`） | 正規の開戦手順 | 国内隣接領の交戦 | 制度を破る行為と歴史的典型 |
| --- | --- | --- | --- |
| **集権君主制・専制帝国**<br>(`Monarchy` 一般・`Tsardom`・`Despotate`・`Satrapy`) | 君主・皇帝の勅命のみが正規。地方総督・辺境司令官は防衛のみ許可。 | 不可（反乱扱い） | ビザンツ辺境軍管区（*Thema*）将軍や地方総督の独断越境・既成事実化、敗戦・不服従による反乱 |
| **武家政権** (`Shogunate`) | 将軍の追討令・御教書が正規。私戦（私闘・国人領主間合戦）は幕法（喧嘩両成敗・惣無事令）で禁制。 | 幕府盛期は厳禁（衰微期は事実上放任） | 御教書なき私戦・境界侵略・下剋上 → 改易・追討令の対象 |
| **遊牧汗国** (`Khanate` / `Khaganate` / `Horde` / `Ulus` / `Beylik`) | 大遠征はクリルタイ（*Kurultai*）とハーンの裁可が正規。一方、部族長による越境略奪（*alaman* / *ghazwa*）は辺境慣習として半ば許容。 | 血讐は慣習上存在（大ヤサ等で部族間抗争を規制） | クリルタイ決議・平和協定に反した無許可略奪・内紛 → ハーンによる部族粛清・分割 |
| **イスラム王朝** (`Caliphate` / `Emirate`) | カリフ／アミールの軍令・ジハード布告が正規。 | 禁止（反乱・異端鎮圧を除く） | 辺境のガーズィー（*Ghazi*）戦士団や地方総督による休戦中の無断越境襲撃（*razzia*）→ 成果が大きければ事後追認、政治的危機なら処罰 |
| **共和制・貿易会社** (`Republic` / `Trade Company`) | 元老院・議会・総裁会決議が正規。`Trade Company` は特許状（*Charter*）により遠隔地での限定交戦権を保有。 | 不可（派閥内戦は違法） | 現地総督・艦隊司令官の議会無視独走、私掠免状（*Letter of Marque*）を逸脱した無布告海戦・植民地占領 |
| **同盟・連邦** (`Union` / `Confederation` / `League`) | 連邦会議・同盟議会の合意形成と共同布告が正規。 | 構成邦間の武力解決は盟約違反 | 構成領邦の単独越境開戦（同盟を意図せぬ全面戦争へ巻き込む既成事実化） |
| **神権制** (`Theocracy`) | 最高聖職者・宗教会議の聖戦宣告・破門執行が正規。 | 禁止（異端審問・懲戒を除く） | 騎士団や辺境領主による異教徒との休戦破り（例: ルノー・ド・シャティヨンの隊商襲撃がヒッティーンの戦いを招いた史実） |
| **無政府・評議会** (`Anarchy`) | 中央の武力独占が存在しないため、各共同体・評議会・武装団が自律的に交戦・略奪を実行。 | 制約なし（地域間抗争あり） | 制度的処罰主体がないため「制度違反」ペナルティなし（近隣共同体の報復・防衛同盟のみ発動） |

---

### 6.2 領主の開戦アクション 4 類型（手続き 2 軸 × 対象 2 軸）

§4 の領地経営アクション（16 種）に続く「軍事・開戦アクション（4 種）」を定義します。プレイヤー（領主 PC）または AI 領主が、自領から **隣接する対象** に対して実行できます。

| # | ID / アクション名 | 対象軸 | 手続き軸 | 特徴・メリット | 代償・リスク |
| :-: | --- | --- | --- | --- | --- |
| 17 | `declare_foreign_war`<br>**対外・正規宣戦布告** | **敵国・隣国の隣接領** | **正規宣戦**<br>（紋章官 *diffidatio* ＋猶予期間＋必要に応じ主君承認） | ・大義名分（[warCasusBelli.ts](../../src/generators/warCasusBelli.ts) の 6 種＋領地境界紛争）が立ち、占領地の法的帰属が承認されやすい<br>・主君・同調領主の援軍を得やすい<br>・名誉・`solidarity` 毀損が最小 | ・`noticeDays`（3〜40 日）の猶予中に相手国が軍を動員・防衛配置する<br>・`requires_liege_approval` / `council_vote` 体制では君主・評議会に却下されうる |
| 18 | `launch_undeclared_invasion`<br>**対外・布告なき侵略／越境襲撃** | **敵国・隣国の隣接領** | **無布告強行**<br>（猶予ゼロ・無許可） | ・**「限定的越境襲撃（*border_raid*：*cabalgada* / *creach*）」**（略奪収入＋相手領地の `unrest +15` が主目的）と **「本格無布告侵略（*undeclared_invasion*）」**（領土・城砦占領目的）の 2 段階を選択<br>・猶予ゼロで奇襲が成立し、不許可となる体制でも強行可能 | ・体制が許容しない場合、**制度違反（`institutionalViolation`）** となり主君・同僚の `solidarity` 急落、名誉低下<br>・主君の処罰イベント（罰金・権利剥奪・討伐）<br>・*border_raid* のつもりが相手国の報復で全面国家間戦争へ拡大する危険 |
| 19 | `declare_domestic_feud`<br>**国内私戦・公式挑戦状** | **自国内の隣接領主** | **正規フェーデ**<br>（挑戦状・猶予期間） | ・`germanImmediate`（平和令前）・`frenchTerritorial`（初期〜盛期）・`gaelicProvincial`・`englishHonour` 辺境では合法手続きとして境界セルや賠償を争える<br>・合法手続なら主君の即時討伐を受けにくい | ・`forbidden_by_law` 体制（イングランド本土・メルフィ憲法下の南伊・後期仏・1495 年以降独・集権君主制）でも「違法強行」として選択可能だが、即座に王の平和違反となる |
| 20 | `launch_domestic_raid`<br>**国内・無布告襲撃／私有地侵略** | **自国内の隣接領主** | **無布告強行**<br>（奇襲略奪・占拠） | ・猶予期間なしに隣領の直営地・水車・村落を襲撃し、現金・穀物を略奪しつつ領有紛争を既成事実化 | ・ほぼ全封建・中央集権体制で重大な法違反（盗賊騎士・反逆罪・帝国アハト刑対象）。対象領主の訴えにより主君の強制介入確率が跳ね上がる |

> **設計原則（制度を破る自由の保証）**: 統治体制が私戦や独自開戦を禁じている（`forbidden_by_law`）場合でも、UI 上でアクションを消滅・完全封鎖はしません。代わりに **「制度違反・反逆罪リスク（違法強行）」** の警告バッジと「予想される主君関係悪化・罰金/没収確率・外交代償」を明示したうえでプレイヤーが意図的に法を破れるようにします（`Anarchy` や辺境特例を除き、完全無傷の無布告開戦はさせない）。

---

### 6.3 統治体制別の戦争ルール判定テーブル（`getWarProcedureRule()`）

純粋関数 `getWarProcedureRule(state, holding, historicalPeriod)` は、国家の `FeudalRegime`（または `State.form` / `State.formName`）、`holding.office`（`borderCommand` / `ban` / `orderMaster` 等）、`holding.dignity`、および時代 `historicalPeriod` から、以下のルールオブジェクトを返します。

```ts
export type ForeignWarPermission =
  | "autonomous"              // 領主・評議会の判断のみで正規宣戦可
  | "requires_liege_approval" // 主君（または議会）の承認が必要
  | "council_vote"            // 都市評議会・同盟会議等の議決が必要
  | "forbidden_by_law";       // 制度上は領主単独の対外宣戦不可（強行時は違法）

export type DomesticFeudPermission =
  | "legal_with_notice" // 挑戦状＋猶予で合法
  | "frontier_only"     // 辺境職（borderCommand / ban 等）のみ合法
  | "forbidden_by_law"; // 制度上禁止（強行時は王の平和違反）

export interface WarProcedureRule {
  formalForeignPermission: ForeignWarPermission;
  formalDomesticPermission: DomesticFeudPermission;
  /** 正規布告から実力行使開始までの猶予日数 */
  noticeDays: number;
  /** 小〜中規模の対外越境襲撃（border_raid）が慣習上許容されるか */
  raidTolerated: boolean;
  /** 制度違反時の制裁強度係数 */
  violationSeverity: "low" | "medium" | "high" | "severe";
}
```

| 体制／条件 | `formalForeignPermission` | `formalDomesticPermission` | `noticeDays` | `raidTolerated` | `violationSeverity` | 時代補正（`historicalPeriod`） |
| --- | --- | --- | :-: | :-: | :-: | --- |
| `germanImmediate`（通常諸侯・平和令前） | `requires_liege_approval`（大公・`duke` は `autonomous`） | `legal_with_notice` | `3` | `false` | `medium` | `lateMedieval` 以降は永久平和令相当で国内私戦が `forbidden_by_law`、違反強度 `high` へ移行 |
| `germanImmediate`（`borderCommand`） | `autonomous` | `legal_with_notice` | `3` | `true` | `low` | 同上（対外辺境裁量は維持） |
| `frenchTerritorial`（初期〜盛期） | `requires_liege_approval`（`duke` 相当大諸侯は `autonomous`） | `legal_with_notice` | `40` | `false` | `medium` | `lateMedieval` 以降は王権集権化により国内私戦が `forbidden_by_law`、違反強度 `high` |
| `englishHonour`（本土領主） | `forbidden_by_law` | `forbidden_by_law` | `7` | `false` | `severe` | 本土は一貫して王権独占（反逆罪） |
| `englishHonour`（`borderCommand` 辺境伯） | `autonomous`（防衛・限定侵攻） | `frontier_only` | `3` | `true` | `low` | *Marcher Lords* の特権反映 |
| `italianFeudal` | `forbidden_by_law` | `forbidden_by_law` | `7` | `false` | `severe` | 1231 年メルフィ憲法モデル |
| `italianCommunal` / `urbanCommunal` | `council_vote` | `legal_with_notice`（都市間抗争） | `3` | `false` | `medium` | 評議会/シニョーレ無視は `high` |
| `iberianConcejo`（一般） | `requires_liege_approval` | `legal_with_notice` | `9` | `false` | `medium` | `lateMedieval` は王権強化で国内 `forbidden_by_law` |
| `iberianConcejo`（辺境・`orderMaster`） | `autonomous`（限定侵攻） | `frontier_only` | `3` | `true` | `low` | レコンキスタ *cabalgada* 公認（戦利品 1/5 王納） |
| `nordicOfficer` | `forbidden_by_law` | `forbidden_by_law` | `7` | `false` | `high` | `earlyMedieval` のみ氏族血讐を `low` 緩和 |
| `hungarianCounty`（一般 / `ban`） | 一般: `requires_liege_approval`<br>`ban`: `autonomous` | 一般: `forbidden_by_law`<br>`ban`: `frontier_only` | `7` | `ban`: `true`<br>他: `false` | `medium` | 王の憲章違反時は抵抗権により対抗減罰 |
| `gaelicProvincial` | `autonomous` | `legal_with_notice` | `1` | `true` | `low` | 氏族 *Creach* 慣習により違反ペナルティ最小 |
| `episcopal` | `requires_liege_approval` | `legal_with_notice`（守護代官経由） | `3` | `false` | `high` | 聖職者直率・無布告は教会譴責重加 |
| 非封建: `Khanate` / `Khaganate` / `Horde` / `Ulus` | `requires_liege_approval`（クリルタイ） | `legal_with_notice` | `1` | `true` | `low` | 辺境襲撃の常態化を反映 |
| 非封建: `Shogunate` / `Tsardom` / `Caliphate` / 一般 `Monarchy` | `forbidden_by_law` | `forbidden_by_law` | `7` | `false` | `severe` | 集権君主・幕法モデル（独走時は叛逆リスク大） |
| 非封建: `Republic` / `Union` / `Theocracy` | `council_vote` / `requires_liege_approval` | `forbidden_by_law` | `7` | `false` | `high` | 同盟規約・議会・聖戦規範違反 |
| 非封建: `Anarchy` | `autonomous` | `legal_with_notice` | `0` | `true` | `low` | 中央法規範なし |

---

### 6.4 制度違反時の主君カウンタープレイ・外交エスカレーション・領民感情との連動

領主が宣戦布告または無布告侵略を実行すると、制度適合性（合法 vs `institutionalViolation`）、規模、主君・相手国の性格に応じて次の連鎖が起きます。

#### 1. 主君・中央政府のカウンタープレイ（4 段階分岐）

対外無布告侵略や違法な国内私戦に対し、主君（`ruler`）または評議会は即座〜次月ティックで `ruler.honor`・`ruler.boldness`・`getWarPreference(ruler)`・`getSolidarity(ruler, actor.i)` および `violationSeverity` に基づき以下の 4 段階のいずれかを発動します。

1. **黙認・事後追認（Tacit Approval / Retroactive Pardon）**:
   弱体な王権（`ruler.boldness < 40`）で高戦果、好戦君主（`getWarPreference(ruler) >= 60`）が敵対国（`Enemy` / `Rival`）への越境襲撃を歓迎した場合、または *cabalgada* / *Creach* 公認体制では、王取り分（例: 戦利品の `20%` を王庫へ納付）と引き換えに合法化（`origin: "lord_declared"` へ昇格）します。
2. **停戦命令・罰金・権利調査（*Cease & Desist / Quo Warranto*）**:
   標準的な反応。主君が停戦を命じ、領主財布から王庫へ罰金（`holding` 年間地代の `25%〜50%`、通貨保存則に従い口座間移動）を徴収します。領主が停戦命令を拒否して戦闘を続けた場合、下記 3〜4 へ昇格します。
3. **法外追放・帝国アハト刑・領地没収宣告（*Outlawry / Reichsacht / Forfeiture*）**:
   `violationSeverity` が `high` / `severe` かつ `ruler.honor >= 55` の場合、領主に `outlawedUntilYear` フラグを付与し、同国内の他領主が **合法的にその反逆領地を攻撃・接収できる**（`formalDomesticPermission` を当該対象に対してのみ免除する）状態にします。
4. **国王軍による討伐／相手国への謝罪・身柄引渡要求**:
   全面違法侵略で相手国との望まない戦争危機を招いた場合、主君は「軍を率いて追認・参戦」するか、「領主を反逆者として逮捕・討伐し、相手国へ賠償金を支払って国交を修復する」かを選択します。

#### 2. 対外無布告侵略の外交エスカレーション

1. **局地国境紛争（*Border Incident*）で留まる場合**:
   `border_raid`（略奪のみ）かつ相手国君主が穏健（`getWarPreference(targetRuler) < 45`）な場合、相手国は全面国家間戦争（全野戦軍の首都進軍）には突入せず、被害を受けた相手国の国境領主（`counterpartOrgIds`）と現地駐屯連隊のみが報復反撃・国境防衛を行います。
2. **全面国家間戦争へ拡大する場合**:
   本格侵略（`undeclared_invasion`：城砦・都市の包囲占領）、大被害、または `Ally` / `Friendly` との休戦破りを行った場合、相手国は外交関係を即座に `Enemy` へ切り替え、正規の応戦認可を発行します。休戦・同盟を無布告で破った攻撃側国家は近隣諸国からの外交評価（`Solidarity` / 警戒度 `threatWeight`）が悪化します。

#### 3. §3〜§5（領地経営・領民感情）との双方向連動

- **戦禍・防衛失敗**: 敵領主または反逆領主の襲撃・略奪を受けたセル・都市は、§3.2 で定義した防衛失敗ペナルティ（`customaryTrust -12`, `opinion -15`, `unrest +15`）を受けます。領主が防衛戦や城砦避難所（`patrol_and_fortify`）で撃退に成功した場合は逆に `customaryTrust +10`, `opinion +12` を得ます。
- **攻勢側の国内負担**: 大義なき無布告侵略や違法私戦を続けながら戦費捻出のために §4 の `levy_extra_tallage` や重賦役（`burdenCorvee = 3..4`）を課すと、領民の不満が急上昇して §5 の「逃散 → 納税拒否・国王提訴 → 武装蜂起」へ直結します。特に `taxRefusal` 段階での国王提訴は、違法私戦と重なると主君の没収介入（*Quo Warranto*）を誘発します。
- **戦利品・辺境恩賞の還元**: *cabalgada* や正当な辺境防衛戦に勝利し、獲得した戦利品の一部を領民の救荒（`granary_relief`）や免税へ還元すると、`opinion` と `customaryTrust` が回復します。

---

### 6.5 既存戦争システム・[marshal-player-unauthorized-war.md](marshal-player-unauthorized-war.md) との棲み分けとデータモデル

#### 1. 軍務卿の独走戦争との明確な役割分担

- **[marshal-player-unauthorized-war.md](marshal-player-unauthorized-war.md)（中央軍務官の独走 `origin: "marshal_usurpation"`）**:
  首都に駐在する中央軍務官（Marshal / Minister of War / General）が、君主の意に反して**国家の野戦軍（`state.military`）**の服従を取り付け、敵首都へ進軍させる宮廷クーデター寄りの政治劇。
- **本設計（領主の開戦 `origin: "lord_declared" | "lord_unauthorized"` および `DomainFeud`）**:
  国境や地方の領地（`NobleHolding` / 辺境州）を保有する**封建領主・辺境伯・騎士修道会・都市執政**が、自領の騎士封（`knightFees`）と家政兵・領内駐屯兵を動員して、**隣接する他国領地または国内隣接領主**へ宣戦布告・無布告侵略・越境襲撃を行う地方封建政治の力学。

#### 2. 対外戦争の拡張（`ConflictAuthorization`）

[conflictDirector.ts](../../src/extensions/nobility/conflictDirector.ts) および [activeConflict.ts](../../src/generators/activeConflict.ts) が扱う `ConflictAuthorization` を以下のように拡張します（すべて追加フィールドは optional としてセーブ互換を維持）。

```ts
export type ConflictOrigin =
  | "player"
  | "marshal_usurpation"
  | "lord_declared"      // 領主による正規宣戦布告（猶予・承認あり）
  | "lord_unauthorized"; // 領主による布告なき侵略・越境襲撃（制度違反または局地独走）

export interface ConflictAuthorization {
  origin: ConflictOrigin;
  startedAt: { year: number; month: number; day: number };
  actorCharacterId?: number;
  actorHoldingId?: number;
  warMode?: "formal" | "undeclared_invasion" | "border_raid";
  /** 正規布告時の残り猶予日数（0 になるまで実力行使・占領を開始しない） */
  noticeRemainingDays?: number;
  institutionalViolation?: boolean;
}
```

- `isPlayerConflictAuthorized()`（`conflictDirector.ts`）および `hasPlayerAuthorization()`（`activeConflict.ts`）は、`origin` が `"player" | "marshal_usurpation" | "lord_declared" | "lord_unauthorized"` のいずれかであれば進行中紛争とみなします。
- `lord_unauthorized` または `border_raid` 段階では、`marshal-player-unauthorized-war.md` が提案する `marshalUsurpationOrders.ts`（`regimentMayTakeAiOrder()`）の述語設計を拡張し、**攻撃側領主の保有領地セルから動員された部隊・同調領主の部隊（`allegiance === "lord"` / `actorHoldingId` 紐付き）のみが越境攻撃し、王冠忠誠の野戦軍は主君が追認するまで動かない**ように制御します。

#### 3. 国内私戦の独立データモデル（`DomainFeud`）

自国内の隣接領主同士の私戦は国家間外交 `state.diplomacy`（`"Enemy"` 等）を汚染しないよう、独立した拡張スライス `simulation.extensions.nobility.domainFeuds: DomainFeud[]` として管理します。

```ts
export interface DomainFeud {
  id: string;
  stateId: number;
  attackerHoldingId: number;
  defenderHoldingId: number;
  mode: "formal_feud" | "undeclared_raid";
  legalStatus: "legal" | "violation";
  casusBelli: CasusBelliCategory | "border_dispute";
  /** 挑戦状の残り猶予日数（0 で戦闘・襲撃開始） */
  noticeRemainingDays: number;
  startedAt: { year: number; month: number; day: number };
  /** -100..+100（攻撃側優位で正） */
  warScore: number;
  /** 移動した略奪金額（通貨保存則上の記録） */
  plunderTotal: number;
  crownInterventionStage: "none" | "warned" | "fined" | "outlawed" | "suppressed";
  resolvedYear?: number;
}
```

- **決着ルート**:
  1. **講和・賠償**: `warScore` や戦力差に応じて、敗者領主財布から勝者領主財布への賠償金支払い、または隣接境界セル（上限 1〜2 セル、あるいは `englishHonour` では対象セル上の持分 `basisPoints` 一部）の割譲。
  2. **主君の強制停戦・没収**: §6.4 のカウンタープレイにより停戦、または反逆領主（`outlawed`）の領地を勝者または王領（`crown`）へ接収。
  3. **年代記への記録**: 対外宣戦は `states[0].diplomacy` 年代記グループ（`"War declaration (lord)"` / `"Border raid (lord)"`）へ、国内私戦は国家の履歴または領地統治ログへ記録し、後の関係史・*casus belli*（`feud` カテゴリの復讐戦）に引き継ぎます。

---

## §7. 経済・通貨保存則・AI 領主・UI 導線との整合

1. **通貨保存則の厳守（`lint:money-writes` 準拠）**:
   領主財布（`Character.wealth` または `lordPurses`）から支払う公共投資・備蓄購入・賠償・罰金徴収・臨時課税、ならびに **§6 の略奪戦利品・王税納付（*quinto real*）・違約罰金・賠償金** は、すべて [accounts.ts](../../src/extensions/economy/generators/accounts.ts) の `postLordPurseCash()` / `postCharacterCash()` / `postMarketCash()` / `postBurgCash()` / `postRuralCash()`（および王庫移動ヘルパ）を用いた口座間移動として処理し、無からお金を生成・消滅させません。
2. **1 セル 1 都市制約（`cells.burg`）との整合**:
   すべての領地経営アクションと私戦・境界移動は `NobleHolding`（`cellIds` / `shares` / `seatBurgId`）を主語として設計しているため、`cells.burg` の 1 セル 1 都市制約を変更せずに農村セルの事業・襲撃と都市セルの事業（衛生・市場特許・水車）を両立できます。
3. **プレイヤー UI 導線**:
   - プレイヤーキャラクターが領地を持つ貴族であるとき、[PlayerCharacterPanel.tsx](../../src/extensions/nobility/ui/components/PlayerCharacterPanel.tsx) に「領地経営（Domain Governance）」セクション／サブダイアログへの導線を設け、保有 `NobleHolding` ごとの `opinion`・`customaryTrust`・`unrest`・`rebellionStage`・進行中事業、および各アクション実行時の「費用・必要期間・FMG 指標変化・領民感情予測」を事前表示します。
   - さらに同ダイアログ内の「**軍事・開戦（War & Feuds）**」タブから、自領に隣接する敵国・隣国領地および自国内隣接領地を一覧表示し、§6.3 の `getWarProcedureRule()` に基づく「正規宣戦（猶予日数・承認要否）／無布告襲撃／無布告侵略／国内私戦」と「制度上の可否・違法強行警告・想定される主君ペナルティ」をプレビュー確認したうえで実行できるようにします。
4. **AI 領主の自律選択**:
   プレイヤー以外の保有貴族（未詳細化席含む）は年 1 回、性格値（`compassion` / `greed` / `honor` / `boldness`、未詳細化はすべて `50`）と領地状況（`DisasterStage`、洪水危険度、森林率、`unrest`）に基づいて §4 の 16 アクションから最大 1 つを選びます。慈悲深い領主は救荒や特権開墾・減免を優先し、強欲・冷酷な領主は臨時課税・重賦役・罰金濫用を選びやすくして自然に逃散・反乱リスクが高まるようにします。
   また軍事面では、`boldness >= 70` かつ `honor < 40` または辺境職（`borderCommand` / `ban` / `orderMaster`）にある AI 領主は、体制が許容する場合（`conflictAutonomy === "autonomous"` 時の対外越境襲撃、または世界設定で有効な場合の国内私戦）に限り §6 の開戦アクションを候補に加えます。`conflictAutonomy === "playerDirected"` のときは、既存の戦争ポリシーに従い AI 領主による勝手な対外戦争発火を抑止します。

---

## §8. 実装フェーズ計画と検証方針

| Phase | スコープ | 関連ファイル・テスト |
| --- | --- | --- |
| **Phase 1**<br>UI 拡張・地図右クリック導線（単独実施可） | `OrganizationRosterPanel` の `countries` 行へ `Form`・`Culture`・貴族制種別表示を追加。国家画面に貴族階級別ボタン＋件数表示を追加し、`baron`/`knight` 常時無効化＋`BULK_NOBILITY_TIER_HARD_CAP` 安全弁・i18n・`master-20261022-v1` での台帳連携を実装。あわせて **§1.4 の地図右クリック（`MapContextMenu`）からの国境領地判定・`fmg:open-region-roster-bulk-create` 発火・`RosterPresetPanel` 自動展開・国境領地補助バナー** を実装 | [OrganizationRosterPanel.tsx](../../src/extensions/characters/ui/components/OrganizationRosterPanel.tsx), [organizationRosterNavigation.ts](../../src/extensions/characters/ui/organizationRosterNavigation.ts), [RosterPresetPanel.tsx](../../src/extensions/characters/ui/components/RosterPresetPanel.tsx), [MapContextMenu.tsx](../../src/ui/components/MapContextMenu.tsx), [mapContextMenu.ts](../../src/controllers/mapContextMenu.ts), [mapContextMenuState.ts](../../src/store/mapContextMenuState.ts), `src/i18n/locales/*.json`, ユニットテスト |
| **Phase 2**<br>領地割当修正と統治状態基盤 | `germanImmediate` 初期中世 `duke` 境界・`englishHonour` 重み付け修正。`NobleHoldingGovernanceState` の保存・セーブ移行（`extensionStateSlices.ts`）・月次/年次ティック（`tickHoldingGovernance()`）実装 | [allocateEuropean.ts](../../src/extensions/nobility/holdings/allocateEuropean.ts), `src/extensions/nobility/holdings/governance.ts`（新規）, `src/runtime/extensionStateSlices.ts` |
| **Phase 3**<br>16 アクションと Economy 接続 | 16 種アクションの費用記帳・工期進行・Economy カラム（堤防・灌漑・排水・開墾・`agTechStock`・`sanitation`・`security`・地代・水車・通行税）接続、プレイヤー UI、AI 領主選択 | `src/extensions/nobility/holdings/governanceActions.ts`（新規）, [lordsDues.ts](../../src/extensions/economy/generators/lordsDues.ts), [PlayerCharacterPanel.tsx](../../src/extensions/nobility/ui/components/PlayerCharacterPanel.tsx) |
| **Phase 4**<br>反抗 5 段階と離反イベント | ヒステリシス付き 5 段階遷移、逃散（`cells.pop` 移動）、不払い・国王提訴、`uprising` 鎮圧/和解/離反（`cells.state` 遷移または `commune` 化）実装 | `src/extensions/nobility/holdings/governanceRebellion.ts`（新規）, `src/extensions/nobility/simulation.ts` |
| **Phase 5**<br>領主の宣戦布告・無布告侵略・国内私戦 | `getWarProcedureRule()` 実装、`ConflictOrigin`（`lord_declared` / `lord_unauthorized`）拡張、`DomainFeud` スライスと私戦解決、猶予日数タイマー・主君カウンタープレイ・外交エスカレーション・略奪口座移動・`PlayerCharacterPanel` 開戦 UI 実装 | `src/extensions/nobility/holdings/warProcedureRules.ts`（新規）, `src/extensions/nobility/holdings/domainFeuds.ts`（新規）, [conflictDirector.ts](../../src/extensions/nobility/conflictDirector.ts), [activeConflict.ts](../../src/generators/activeConflict.ts), [PlayerCharacterPanel.tsx](../../src/extensions/nobility/ui/components/PlayerCharacterPanel.tsx) |
| **Phase 6**<br>小規模地図較正計測 | `npm run fmg:small`（`packLand <= 3,500`、`burgs <= 700`）の地図で 36 か月計測（平時・凶作・重税・国境紛争の 4 条件）を行い、通貨保存則・人口移動量・反乱発生率・私戦介入率を観測・較正 | 計測スクリプト・解析レポート（2 MB 超全量出力は `docs/analytics/raw/`） |

---

## §9. 決めること（未確定事項）と次に進めるべき作業

### 決めること（推奨案付き）

1. **`Countries` 行の表示形式**:
   国名ボタン内のテキストに含めるか、ボタン横のバッジ／補助テキストとして表示するか。
   - **推奨**: ボタンは国名のまま維持し、ボタン右横に `Form (formName) · Culture · 貴族制` のバッジを並べる（ボタン幅の肥大化とスクリーンリーダーの読み上げ重複を防ぐため）。
2. **`baron` / `knight` 以外の一括作製上限（安全弁）**:
   伯爵や城代などが非常に多い大国での一括作製上限をいくつにするか。
   - **推奨**: `BULK_NOBILITY_TIER_HARD_CAP = 50` とし、未詳細化席が 50 を超える階級ボタンは無効化して個別選択を促す。
   - **対案（レビュー追記）**: 既存の `OrganizationRosterPanel` にはプレビュー確認（`setPreview`）と 25 席ごとの中断可能バッチ生成があり、かつ現行 UI には階級別フィルタが無いため、51 名以上の大国でボタンを完全無効化すると下の領地一覧から 1 件ずつ手動生成するしかなくなる。**対案 A（段階バッチ化）**: 未生成席数が 50 を超えてもボタンを完全無効化せず、「先頭（または上位規模）50 席を段階一括作製（残り N 席）」として複数回に分けて安全に生成できるようにする。**対案 B（確認警告＋上位ハード上限）**: `50` は確認ダイアログでの強警告閾値とし、真の無効化上限は `200` 程度に設定する。
3. **`englishHonour` など複数領主が 1 セルを共有する場合の公共投資効果**:
   同一セルを複数領主が持分（`basisPoints`）で共有するとき、1 人の領主が行った堤防・灌漑・開墾をセル全体へどう反映するか。
   - **推奨**: 物理インフラ（`floodProtectionByCell` 等）への加算量は「投資主の持分比 `basisPoints / 10000` に応じて案分（ただし最低 0.25 保証）」とし、`opinion` / `customaryTrust` の上昇は投資主の `NobleHolding` のみに付与する。
   - **対案（レビュー追記）**: 「最低 0.25 保証」は小持分領主が複数人で順番に投資すると合計寄与が 1.0 を超える過剰加算（エクスプロイト）を生み、一方で満額費用の投資に対して 0.25 倍しか効かないなら投資動機が破綻する。また `floodProtection`・`fieldDrainage`・`irrigationDevelopment` は `AgTechInvestment` の年次 EWMA で上書き・減衰されるため、1 回限りの加算ではなく `levees.ts` と同様に毎年の持続 floor 寄与にする必要がある。**対案 A（費用・効果の双方を持分比例）**: 費用とインフラ効果（持続 floor 寄与）の双方を `basisPoints / 10000` に比例させ最低保証を廃止し、セル合計上限を通常セルと一致させる（`opinion` / `customaryTrust` は投資主のみフル付与）。**対案 B（共同事業／筆頭領主主導）**: 物理インフラは分割不能財として満額効果を与え、費用は投資主全額負担または同セル他領主との協調出資とする。
4. **武装蜂起（`uprising`）で隣国へ離反する条件**:
   どの条件下で他国への領土離反を許すか。
   - **推奨**: `holding.frontier === true` かつ隣接セルに別国家（非滅亡）が存在する場合のみ隣国への離反（`cells.state` 遷移）を発動し、内陸領地では「領主追放＋`commune` 自治化または王領没収」とする（飛び地発生を防ぐため）。
   - **対案（レビュー追記）**: 設計書 §1.4 自身が指摘する通り、現行の `holding.frontier` は `threatenedProvinceIds` 由来（州単位かつ敵対度依存）であり、友好・中立隣国との実国境を取りこぼす一方、脅威州の内陸領地が誤って `true` になりうる。また `englishHonour` の共有セル・首都セル・複数隣国からの選定・`Ally` / `Friendly` 国家への無断編入の扱いも未定義である。よって `holding.frontier` 依存を廃止し、**「① 排他保有または単独過半（`basisPoints > 5000`）、② 国家首都セルを含まない、③ 実際に非滅亡他国セルと陸路隣接している」** セル集合のみを離反対象とし、共有セルで単独過半に満たない場合は領主追放＋王領回収/再配分へフォールバックする。離反先が `Ally` / `Friendly` の場合は相手国の受諾判断（拒否時は `commune` 自治化）を挟む。
5. **Phase 1 と Phase 2〜5 の着手順序**:
   - **推奨**: UI 拡張である **Phase 1（§1.2〜§1.4）を先行して単独実装** し、テストと実画面確認を終えてから Phase 2（領地統治シミュレーション）→ Phase 5（領主開戦・国内私戦）へ進む。
   - **対案（レビュー追記）**: UI 先行の方向性自体は妥当だが、現行の `allocateEuropean.ts` の階級割当バグと `ledgerRefresh.ts` の全置換仕様（セル数 1 つでも変わると全 `NobleHolding` が強制引退・ID 再採番される）、および `holding:<id>` の配下に都市（`burg:<id>`）や駐屯軍（`regiment`）が属していない構造のままでは、Phase 1 の実画面確認時に階級内訳が不自然になったり §1.4 が領主 1 名しか拾えなかったりする。**対案（細分化）**: Phase 1 で §1.4 の地理スコープ解決（領内セル上の `burg` / 駐屯連隊を含める解決）と `RosterSelection.roleIds` 拡張を含めて完結させ、続く Phase 2 の最優先タスクとして `allocateEuropean.ts` の修正と全欧州体制の差分追従（`reconcile`）を統治状態実装より前に片付ける。
6. **地図右クリックの国境判定に海路国境を含めるか・内陸領地時の挙動**:
   - **推奨**: 陸路国境を主対象としつつ、港湾都市（`burg.port > 0`）を領内に持ち他国港と海路で接する場合は `海路国境` として有効化する。内陸領地では「他国と国境を接する領地でのみ利用できます」として無効化（`disabled`）し、混乱を防ぐ（国内私戦用に内陸領地を開く需要が高ければ、別メニュー「この領地の組織を開く」を Phase 5 時に追加する）。
   - **対案（レビュー追記）**: `analyzeSeaFrontiers()` は `SeaRouteGraph` 上の全到達可能港を拾うため遠方の外洋国家まで「海路国境」になり過剰ヒットしやすく、右クリック毎の全港探索コストと `threatWeight <= 0`（中立・友好国）除外の問題もあるうえ、FMG は渡海侵攻（naval invasion）が未実装である。また内陸領地を無効化すると §2〜§5 の領地経営や §6 の国内私戦の準備導線として使えず、Phase 5 で別メニューを増やす手戻りが生じる。**対案 A（全領地有効化＋国境情報付与）**: 領地解決できた全陸地（内陸含む）で「地域キャラクターを一括作製」を有効にし、国境領地のみ「国境: 隣国名」表示と対岸切替バナーを付与する。**対案 B（海路国境の制限／見送り）**: Phase 1 は陸路国境のみに絞るか、海路を含める場合は近海・海峡のホップ数／距離上限で厳格に制限する。
7. **`playerDirected` モード時の AI 領主による国内私戦・越境襲撃の扱い**:
   - **推奨**: 対外戦争については既存の `conflictAutonomy === "playerDirected"` 契約を厳守し、AI 領主がプレイヤーの意図せず他国へ開戦しないようにする（プレイヤー操作時のみ発動）。国内私戦（`DomainFeud`）についても、既定では `autonomous` 時またはプレイヤー関与時に限定し、`playerDirected` 下での不意の通知・領地変動を抑える。
   - **対案（レビュー追記）**: 既存 `playerDirected` 契約を守る方向は妥当だが、`isPeaceMode()`・`historyModeForcesAutonomousConflict()` の扱いと、`playerDirected` 下での「AI 領主からプレイヤー領主への先制私戦」の可否が曖昧である。**対案（境界条件の明文化）**: `isPeaceMode()` では対外・国内とも全面停止、`historyModeForcesAutonomousConflict()` 中は `autonomous` 相当で稼働とし、`playerDirected` 下の国内私戦は「プレイヤー起点とそれへの AI 応戦・報復のみ許可（AI 同士や AI→プレイヤーの先制私戦は禁止）」とするか、独立した世界設定キー（例: `domesticFeudsPolicy`）で制御する。
8. **国内私戦（`DomainFeud`）での領地境界変更（セル移動）の上限**:
   - **推奨**: 1 回の私戦講和で割譲できるのは、両領地が接する境界セルのうち最大 `1〜2` セル（`englishHonour` では当該セル上の持分 `basisPoints` の一部移譲）に制限し、王国の領地台帳構造や税収基盤が急激に崩壊しないようにする。
   - **対案（レビュー追記）**: FMG は縮尺により 1 セル面積が `55〜1,480 km²`（約 27 倍）も異なり、標準ランダム地図では伯領が 1〜3 セルしかないことも多いため、固定 `1〜2` セル割譲では 1 回の私戦で領地が消滅・分断しうる。また本拠都市（`seatBurgId`）・首都セル・飛び地化防止および `extensionStateSlices.ts` のアーカイブ検証整合（排他重複禁止・`basisPoints <= 10,000`）のガードが不足している。**対案 A（相対比率＋下限・連結性ガード）**: 割譲上限を「敗者保有セル数の最大 25%（敗者残存セル 2 以上が残る場合のみ最低 1・上限 3 セル）」とし、首都・`seatBurgId` セル・分断を招く関節点セルを除外する（1 セル領地は賠償金または持分移譲のみ）。**対案 B（賠償金・権利移譲主軸）**: 標準講和は賠償金や水車/市場権（`townRights`）移譲を主とし、セル移動は `warScore >= 75` かつ十分大きな領地または `outlawed` 没収時に限定する。

### 次に進めるべき作業

- 上記「決めること」1〜8 の方針を確認したうえで、**Phase 1**（[OrganizationRosterPanel.tsx](../../src/extensions/characters/ui/components/OrganizationRosterPanel.tsx) への `Countries` の `Form`・`Culture`・貴族制表示追加、国家画面の 7 階級一括作製ボタン＋件数表示＋`baron`/`knight` 常時無効化、および [MapContextMenu.tsx](../../src/ui/components/MapContextMenu.tsx) からの国境領地解決・地域キャラクター一括作製画面への導線、i18n 訳語追加、関連ユニットテスト）の実装に進む。
