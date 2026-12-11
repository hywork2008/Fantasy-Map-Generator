# Organizations & families UI 拡張と貴族の領地経営・領民感情設計

- **状態**: 決定済み（2026-12-11 初稿・2026-12-12 レビュー指摘反映・前提課題 P1〜P3 整理・§9 決定事項 1〜8 確定）
- **対象**:
  1. `Characters Overview > Organizations & families` の `countries` 一覧への `Form`・`Culture`・貴族制種別表示追加（列幅揃え）、および国家画面での貴族階級別段階一括作製ボタン・件数表示（50 席ずつ段階生成・男爵家・騎士家の無効化）
  2. 中世ヨーロッパ史料に基づく貴族の領地経営アクション（災害対策・公共投資・開墾/干拓・経済特権・税/賦役・治安/司法）と、変化させる FMG 既存要素・変化量、領民の感情・評価モデル、および離反・反抗エスカレーション
  3. 地図右クリック（`MapContextMenu`）から領地（`NobleHolding` / `Province` / `State`）を選び、地域キャラクター一括作製画面（`Characters Overview > Organizations & families` ＋ `RosterPresetPanel`）へ直接遷移する戦争・領地経営準備導線（全陸地領地で有効、陸路国境属性＋対岸領地切替付き）
  4. 統治体制（`FeudalRegime` 11 種および `State.form` / `State.formName`）別の戦争手順・私戦可否と、制度を破って行う宣戦布告・布告なき侵略（敵国隣接領／自国内隣接領）の設計
- **関連実装**:
  - [OrganizationRosterPanel.tsx](../../src/extensions/characters/ui/components/OrganizationRosterPanel.tsx)
  - [organizationRosterNavigation.ts](../../src/extensions/characters/ui/organizationRosterNavigation.ts)
  - [RosterPresetPanel.tsx](../../src/extensions/characters/ui/components/RosterPresetPanel.tsx)
  - [charactersUiState.ts](../../src/extensions/characters/ui/charactersUiState.ts)
  - [build.ts](../../src/extensions/characters/roster/build.ts)
  - [model.ts](../../src/extensions/characters/roster/model.ts)
  - [presets.ts](../../src/extensions/characters/roster/presets.ts)
  - [presetTypes.ts](../../src/extensions/characters/roster/presetTypes.ts)
  - [types.ts](../../src/extensions/characters/roster/types.ts)
  - [rosterProvider.ts](../../src/extensions/nobility/holdings/rosterProvider.ts)
  - [ledgerRefresh.ts](../../src/extensions/nobility/holdings/ledgerRefresh.ts)
  - [regime.ts](../../src/extensions/nobility/holdings/regime.ts)
  - [allocateEuropean.ts](../../src/extensions/nobility/holdings/allocateEuropean.ts)
  - [allocateGaelic.ts](../../src/extensions/nobility/holdings/allocateGaelic.ts)
  - [lordsDues.ts](../../src/extensions/economy/generators/lordsDues.ts)
  - [rightsOwnership.ts](../../src/extensions/economy/generators/rightsOwnership.ts)
  - [domainFiscalPolicy.ts](../../src/extensions/economy/generators/domainFiscalPolicy.ts)
  - [fiscalAuthority.ts](../../src/extensions/economy/generators/fiscalAuthority.ts)
  - [burgDiscontent.ts](../../src/extensions/economy/generators/burgDiscontent.ts)
  - [levees.ts](../../src/extensions/economy/generators/levees.ts)
  - [millCapacity.ts](../../src/extensions/economy/generators/millCapacity.ts)
  - [agriculture.ts](../../src/extensions/economy/context/agriculture.ts)
  - [accounts.ts](../../src/extensions/economy/generators/accounts.ts)
  - [MapContextMenu.tsx](../../src/ui/components/MapContextMenu.tsx)
  - [mapContextMenu.ts](../../src/controllers/mapContextMenu.ts)
  - [mapContextMenuState.ts](../../src/store/mapContextMenuState.ts)
  - [conflictDirector.ts](../../src/extensions/nobility/conflictDirector.ts)
  - [conflictAutonomy.ts](../../src/utils/conflictAutonomy.ts)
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

1. **統治体制と貴族階級の見通し改善・安全な段階一括作製（UI）**:
   `Characters Overview > Organizations & families` の世界ルート（`countries`）から各国の政体（`Form`）・文化（`Culture`）・貴族制種別を列幅をそろえた一覧で把握できるようにし、国家画面へ遷移した後は公爵・辺境伯・伯爵・子爵などの上位階級を階級単位のボタンと件数表示から **1 回あたり最大 50 席まで段階的に** 安全に一括生成できるようにします。一方、件数が過大になりやすい男爵家（`baron`）と騎士家（`knight` / 騎士封・郷紳推計）は件数のみを表示して一括作製ボタンを無効化します。
2. **中世ヨーロッパ史料に基づく領地経営と領民の反応（シミュレーション）**:
   プレイヤーや AI 貴族が自分の保有領地（`NobleHolding`）に対して、堤防・灌漑・排水・穀物倉・開墾・水車・市場特許・賦役・地代・治安討伐・裁判などの領地経営アクションを行えるようにします。各アクションは既存の Economy セル指標（`getFloodProtection()`、`getFieldDrainage()`、`getIrrigationDevelopment()`、`getCultivableArea()`、`simulationContext.forestStock`、`burg.sanitation` / `UrbanWaterSystem`、`burg.security` 等）を動かしつつ、領民の感情（`opinion`）・慣習信頼（`customaryTrust`）・不満（`unrest`）を変化させ、圧政や災害放置で反感を買うと「逃散 → 納税拒否・国王提訴 → 武装蜂起・離反」へ進む仕組みを定義します。
3. **地図右クリックからの領地選択・地域キャラクター一括作製導線（UI 連携）**:
   他国との戦争や国内の領地経営・私戦の前段階として、地図上の領地を右クリックしただけで該当する領地（`NobleHolding` / `Province` / `State`）を解決し、陸路国境の有無（対岸隣国・相手国領地情報）を付与した状態で、領地および領内セルに所在する都市・駐屯軍を含む地理スコープ付きの地域キャラクター一括作製画面（`RosterPresetPanel` 展開済みの `OrganizationRosterPanel`）へ直接遷移できるようにします。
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

- 表示レイアウトは国名ボタンの右横に `[Form (formName)]`・`[Culture]`・`[貴族制]` の補助バッジを並べる形とし、**バッジは自由に詰め並べず列幅をそろえたグリッド／表レイアウト** で描画します（国名ボタンの幅肥大化・スクリーンリーダー読み上げ重複の防止と、将来の政体・貴族制ソート／絞り込み追加への拡張性確保のため。既存の `summarizeRoster()` 席数サマリも右端列として揃えます）。

### 1.3 国家画面（`state:<id>`）の貴族階級ごと一括作製ボタンと人数表示

#### 表示条件（貴族制度がある国家のみ）

国家組織 `state:<id>` を開いたとき、次のいずれかを満たす国家（`hasNobilityHierarchy(state)`）にのみ「貴族階級別（Nobility Tiers）」セクションを表示します。

- `regimeForState(state)` が世俗貴族階層を持つ体制（`englishHonour` / `frenchTerritorial` / `germanImmediate` / `italianFeudal` / `iberianConcejo` / `nordicOfficer` / `hungarianCounty` / `gaelicProvincial` / `episcopal`）である。
- または `state.form === "Monarchy"` かつ、該当国家に世俗の `NobleHolding` または `province:<id>` 領主席が存在する。
- `Republic`・`Anarchy`・`italianCommunal`・`urbanCommunal` ではセクションを表示しません。

#### 階級バケットの分類・集計（`summarizeStateNobilityTiers()`）

選択中の国家に属する現役 `NobleHolding`（`retiredYear === undefined`）と `WorldRoster` の領主席から、以下の 7 階級（＋聖界・代官領主の扱いを含む）を集計して表示します。各行は **`[階級名] : 総数 N 家（生成済 M / 未詳細化 N-M）` ＋ `[この階級を一括作製]` ボタン**（未生成が `BULK_NOBILITY_TIER_STEP_CAP = 50` を超える場合は **`[先頭 50 席を一括作製（残り R 席）]`**）で構成します。

| 表示順 | 階級バケット | 判定条件（`NobleHolding` / `RosterRole`） | ボタン有効/無効 | 表示する件数の内訳 |
| :---: | --- | --- | --- | --- |
| 1 | **公爵家 (`duke`)** | `dignity === "duke"` | **押下可**（1 回最大 50 席） | 現役公爵領数 / 生成済人数 |
| 2 | **辺境伯・方伯・辺境総督家 (`margrave` / `landgrave` / `ban`)** | `dignity === "landgrave"` または `office` が `borderCommand \| ban \| adelantado` | **押下可**（1 回最大 50 席） | 現役辺境伯・方伯・辺境職数 / 生成済人数 |
| 3 | **伯爵家 (`count` / `earl` / `mormaer` / `jarl` / `magnate`)** | `dignity` が `count \| earl \| jarl \| magnate`（辺境職除く）または `office === "mormaer"` | **押下可**（1 回最大 50 席） | 現役伯爵数 / 生成済人数（対象外国家の辺境州領主も含む） |
| 4 | **子爵・城伯家 (`viscount` / `burgrave`)** | `dignity === "viscount"` または `office === "burgrave"` | **押下可**（1 回最大 50 席） | 現役子爵・城伯数 / 生成済人数 |
| 5 | **セイン・城代・旗手・聖界/官職領主 (`thane` / `castellan` / `banneret` / `abbey` / `order` / `sheriff` 等)** | `office` が `thane \| castellan \| bishopTemporal \| abbotTemporal \| orderMaster \| sheriff \| bailli \| seneschal \| ispan \| sysselman` または `dignity === "banneret"`（必要に応じ UI 上で「聖界・騎士団領主」行を分離表示可） | **押下可**（1 回最大 50 席） | 現役席数 / 生成済人数（`episcopal` や `iberianConcejo` の騎士修道会、`englishHonour` / `nordicOfficer` の地方官職も集計漏れなく拾う） |
| 6 | **男爵家 (`baron`)** | `dignity === "baron"` | **常時無効 (`disabled = true`)** | 現役男爵領数 / 生成済人数（例: `171 家 (生成済 0)`） |
| 7 | **騎士家 (`knight` / 騎士封・郷紳推計)** | 個別 `dignity === "knight"` 席数 ＋ `Σ knightFees` ＋ 郷紳推計家数（[lords-share.md](lords-share.md) §2.4 基準） | **常時無効 (`disabled = true`)** | 例: `個別 0 家 · 騎士封 1,850 封 · 郷紳推計 ~6,000 家` |

- 該当階級の総数が `0` の行（例: イングランド型の公爵・子爵、フランス型の現状など）は非表示にするか、件数 `0`・ボタン無効でグレーアウトします（原則として「その体制に存在する階級＋参考として 0 件または推計のある男爵・騎士行」を見せる設計を推奨）。
- **件数過多の保護と段階一括生成（P2 対応）**:
  - `baron` と `knight` は人数が多すぎるため、件数が少ない小国であっても **常に `disabled = true`** とし、ツールチップ／注記で「件数が多すぎるため一括作製は無効です。下の領地一覧から個別に生成してください」と表示します（将来的に段階バッチ生成の仕組みで開放しうる）。
  - 上記 1〜5 の階級では、未詳細化席が `BULK_NOBILITY_TIER_STEP_CAP = 50` を超えてもボタンを完全無効化せず、**1 回の押下で最大 50 席まで段階的に一括生成**（残り席数をボタン／プレビューに表示し、複数回の押下で完了可能）します。生成順は領地人口・保有面積・`holding.id` に基づく決定的な順序に固定します。
- **押下時の処理と `RosterSelection` 拡張（P2 対応）**:
  - 現行の [RosterSelection](../../src/extensions/characters/roster/types.ts#L141-L149) には `roleIds` が存在せず、かつ `OrganizationRosterPanel`（[OrganizationRosterPanel.tsx](../../src/extensions/characters/ui/components/OrganizationRosterPanel.tsx#L144-L146)）は `target.slotIds` 指定時に `limit: 25` の中断可能バッチ分割ループをバイパスして 1 回で全生成する仕様になっています。
  - そのため Phase 1a では `RosterSelection` に **`roleIds?: string[]`**（または `nobilityTier?: NobilityTierBucket` ＋ `maxSlots?: number`）を追加し、`selectedRoles()`（[model.ts](../../src/extensions/characters/roster/model.ts#L77-L82)）・`summarizeRoster()`・`materialize` コマンドに組み込みます。これによりプレビュー確認（`setPreview()`）から `limit: 25` の中断可能バッチループをそのまま使って最大 50 席を 2 バッチで安全に生成できます。既存の重複排除・メモ用／シミュレーション参加モード設定（`simulate`）をそのまま継承します。

#### 台帳連携・前提整合（[nobility-land-area-and-cell-ratio.md](../nobility-land-area-and-cell-ratio.md) 調査からの引き継ぎ）

1. **`master-20261022-v1` 世界での階級別表示・生成と `build` 再実行時の維持**:
   `master-20261022-v1` でも経済側で `ensureHoldingsLedger()` が作成した `NobleHolding` は存在するため、国家画面の階級集計は `ensureHoldingsLedger()` と `roster` の双方を参照し、未登録の `holding:<id>` 組織・役職をオンデマンドで `roster` へ登録してから `materialize` できるようにします。また `OrganizationRosterPanel` マウント時に走る `command({ action: "build" })`（[build.ts](../../src/extensions/characters/roster/build.ts#L206-L208)）でオンデマンド登録した `holding:<id>` が消えたり除外されたりしないよう、参照世界では `buildWorldRoster()` 側（または専用同期ステップ）が既存の `referenceGeneration` 人物・初期資金を一切変更せずに台帳組織を保持し、階級一括生成・地域一括生成は `referenceSeats` 制約を受けない通常生成経路（`household-funded-v1` 相当）で処理します。
2. **領地生成側の前提バグ改善と台帳 ID 維持（P1 対応）**:
   現行の `allocateEuropeanHoldings()` では、`germanImmediate` 初期中世の `duke` 判定不発（`area + c.areaKm2 > 15000` と `>= 15000` の衝突）、`englishHonour` での Earl/Baron 均等割当、および仏独型の男爵未生成が起きるため（[nobility-land-area-and-cell-ratio.md](../nobility-land-area-and-cell-ratio.md) §4）、Phase 2 の冒頭で解消します。さらに現行の `refreshStateHoldings()`（[ledgerRefresh.ts](../../src/extensions/nobility/holdings/ledgerRefresh.ts#L41-L47)）は `gaelicProvincial` 以外の全 10 体制で国家セル数が 1 セルでも変化すると全 `NobleHolding` を引退させて新 ID で作り直すため、**Phase 2 の最優先前提として全欧州体制の ID 維持差分更新（`reconcile`）を実装します**（P1 解消）。

### 1.4 地図右クリックからの領地選択・地域キャラクター一括作製画面への導線

#### 1. 目的と想定ワークフロー

他国との戦争（§6）や国内の領地経営・私戦（§3〜§6）を行う前段階として、地図上の領地を右クリックするだけで該当する領地組織（`NobleHolding` / `Province` / `State`）を解決し、領主だけでなく領内の都市や駐屯軍も含めた地域のキャラクター一括作製画面へ直接遷移する導線を `MapContextMenu`（`src/ui/components/MapContextMenu.tsx`）へ追加します。**メニュー項目は領地が解決できた全陸地（内陸領地を含む）で有効** とし、**国境情報（`borderKind: "land"` と隣国・対岸領地リスト）は属性として付与** します。

```mermaid
flowchart LR
  Click["地図上で右クリック (MapContextMenu)"] --> Resolve["resolveTerritoryAtCell() で領地・陸路国境・領内都市/軍を解決"]
  Resolve -->|陸地・領地あり| EnableBtn["メニュー項目有効: {領地名} の地域キャラクターを一括作製"]
  Resolve -->|海域・無主地・Characters無効| DisableBtn["メニュー項目非表示または無効"]
  EnableBtn -->|CustomEvent| Event["fmg:open-region-roster-bulk-create"]
  Event --> Reg["未登録なら台帳オンデマンド登録 + 地理スコープ計算 + presetQuery 設定"]
  Reg --> Dialog["CharactersOverviewDialog (Organizations & families + RosterPresetPanel 展開)"]
  Dialog -->|陸路国境あり| Counterpart["国境領地バナーから隣国側国境領地へ 1 クリック切替"]
```

#### 2. 右クリック地点の領地・陸路国境解決（`resolveTerritoryAtCell()`）

[mapContextMenu.ts](../../src/controllers/mapContextMenu.ts) の `handleMapContextMenu()` にて、`clientToMapPoint()` と `findCell(mapX, mapY)`（町アイコン・ラベル上の右クリックでは `targetBurg` の `burg.cell` へフォールバック）から対象セル `cellId` と所属国家 `stateId = pack.cells.state[cellId]` を取得し、次の優先順で対象領地組織を解決します。

1. **領地台帳（`NobleHolding`）の優先解決**:
   `simulationContext.extensions.nobility`（host から extension モジュールを直接 import せず、`simulationContext` の保存スライスまたは軽量リゾルバ経由で参照し、`lint:architecture` 境界を順守）の現役台帳（`retiredYear === undefined`、同一 `stateId`）から `cellId` を保有する `NobleHolding` を探します。
   - **通常型（連続セル保有）**: `cellIds.includes(cellId)` を満たす領地（`holderKind !== "crown"` を優先し、王領のみなら王領）を採用し、`organizationId = "holding:" + holding.id` とします。
   - **`englishHonour` 等の持分共有セル（`shares`）**: 同一セルを複数領主が共有する場合、該当セル上の持分 `basisPoints` が最大（同率時は上位 `dignity`）の世俗領地（`holderKind === "character"`）を主対象とし、共有している他領地 ID 一覧を `coHolderHoldingIds` として保持します。
2. **領地台帳対象外国家での州フォールバック**:
   該当国家に有効な `NobleHolding` が存在しない場合、`provinceId = pack.cells.province[cellId]` が有効であれば `organizationId = "province:" + provinceId` とします。
3. **極小国家フォールバック**:
   州も持たない単一都市・小国（`provinceId === 0` かつ `stateId > 0`）では `organizationId = "state:" + stateId` とします。

続いて、対象領地が他国と接しているかを **陸路国境限定** で判定します（既存の `holding.frontier` は `threatenedProvinceIds` 由来で友好・中立国境を含まないため使わず、また海路国境は `analyzeSeaFrontiers()` が遠洋港まで過剰ヒットし毎クリック探索コストも高く渡海侵攻自体が未実装であるため、Phase 1 では対象外とし将来の渡海侵攻実装時に距離上限付きで追加します）。

- **陸路国境（`borderKind: "land"`）**: 対象領地のセル集合 `territoryCells` のいずれかのセル `c` について、隣接セル `n`（`pack.cells.c[c]`）のうち陸地（`cells.h[n] >= 20`）かつ別国家（`cells.state[n] > 0 && cells.state[n] !== stateId`）に属するセルが 1 つ以上存在する。
- **隣接他国と対岸領地の収集（`borderNeighborStates`）**: 接している隣国ごとに `{ stateId, name, relation, borderKind: "land", counterpartOrgIds }` をまとめ、その隣国側の隣接セル `n` を保有する `holding:<id>` / `province:<id>` を `counterpartOrgIds` として記録します。これにより、国境領地では自国側だけでなく「向かい合う敵対・隣国側の領主」も同じ導線から即座に作製でき、内陸領地でも通常スコープとして領地経営・国内私戦向けのキャラクターを一括生成できます。

#### 3. `MapContextMenuState`・`MapContextMenu.tsx` の項目仕様

[mapContextMenuState.ts](../../src/store/mapContextMenuState.ts) の `MapContextMenuState` に以下のフィールドを追加します。

```ts
export interface BorderNeighborSummary {
  stateId: number;
  name: string;
  relation: string;
  borderKind: "land";
  counterpartOrgIds: string[];
}
```

- `targetCellId: number | null`
- `targetStateId: number | null`
- `targetTerritoryOrgId: string | null`
- `targetTerritoryName: string | null`
- `borderKind: "land" | null`
- `borderNeighborStates: BorderNeighborSummary[]`
- `coHolderHoldingIds: string[]`

[MapContextMenu.tsx](../../src/ui/components/MapContextMenu.tsx) には、Characters 拡張が有効なとき（`enabledExtensions.characters` を購読して判定）のみ次のメニュー項目を追加します（表示文言は `src/i18n/locales/*.json` の `mapContextMenu.*` キーで定義）。

| 右クリック地点の状態 | メニュー項目の状態 | 表示ラベル・ツールチップ例 |
| --- | --- | --- |
| **陸路国境のある領地**（`targetTerritoryOrgId != null && borderNeighborStates.length > 0`） | **有効（押下可）** | ラベル: `{領地名} の地域キャラクターを一括作製（国境: {隣国名…}）`<br>tooltip: 所属国・領主種別・隣接国と現行外交関係（`Enemy` / `Rival` / `Neutral` 等） |
| **内陸領地**（`targetTerritoryOrgId != null && borderNeighborStates.length === 0`） | **有効（押下可）** | ラベル: `{領地名} の地域キャラクターを一括作製`<br>tooltip: 所属国・領主種別（領地経営・国内勢力・駐屯部隊の作製に対応） |
| **無主地・海域**（`targetStateId === 0 || targetStateId === null`） | **非表示（または `disabled`）** | 海域・無主地では非表示（または `disabled` で領地なしを案内） |

#### 4. 疎結合イベントと地理スコープによる一括作製画面の自動設定

`lint:architecture` のレイヤー規約（host の `controllers/` / `ui/` から `extensions/` を無秩序に結合しない）を守るため、メニュー押下時は [mapContextMenu.ts](../../src/controllers/mapContextMenu.ts) の `triggerOpenRegionRosterBulkCreate()` から以下の `CustomEvent` を発火します。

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

`src/extensions/characters/index.ts` が本イベントを受信すると、次の順で状態を整えてダイアログを開きます。ここで重要な点として、現行の `WorldRoster`（[build.ts](../../src/extensions/characters/roster/build.ts#L43)・[rosterProvider.ts](../../src/extensions/nobility/holdings/rosterProvider.ts#L192)）では `burg:<id>` の `parentId` が `state:<id>`、連隊 `state:<id>:military:regiment:<id>` の `parentId` が `state:<id>:military` であるため、**`holding:<id>` に `descendants: true` を指定しただけでは領主 1 名しか拾えず、領内都市も駐屯軍も含まれません**。また `defaultPresetQuery()` の初期 `presets` は `["state-heads"]` であり、そのまま継承すると領地組織に対して 0 件になります。そのため以下を同時に行います。

1. **台帳の同期・オンデマンド登録**: `roster` を読み込み、対象の `holding:<id>` または `province:<id>` が未登録（`master-20261022-v1` 等）であれば §1.3 と共通のロジックで `roster.organizations` / `roster.roles` / `roster.slots` を補完・保持します。
2. **地理スコープの解決（`resolveRegionOrganizationScope()`）**: 対象領地が持つセル集合 `territoryCells` に位置する都市（`burg:<id>` およびその配下の市場 `market:<id>`・ギルド `guild:<id>:*`・商会 `company:<id>`）と、駐屯セル `regiment.cell` が `territoryCells` に含まれる連隊（`state:<id>:military:regiment:<id>`）を収集し、`scopedOrganizationIds: string[]` としてまとめます。
3. **`PresetQuery` / `useCharactersUiState`（[charactersUiState.ts](../../src/extensions/characters/ui/charactersUiState.ts)）の設定**:
   - `PresetQuery` に任意フィールド `organizationIds?: string[]`（および地域一括作製用のプロファイル独立モード／通常生成互換）を追加し、`previewPreset()`（[presets.ts](../../src/extensions/characters/roster/presets.ts#L20)）が `organizationId` の親子関係だけでなく `organizationIds` のリストを直接スコープに含められるようにします。
   - `setActiveTab("organizations")`
   - `setRosterNavigation({ organizationId, slotId: undefined, roleId: undefined, includeChildren: true })`
   - `setPresetOpen(true)`（`RosterPresetPanel` を最初から展開状態にする）
   - `setPresetQuery({ ...currentQuery, profile: "household-funded-v1", presets: ["organization"], organizationId, organizationIds: scopedOrganizationIds, stateIds: undefined, descendants: true, depth: "leaders" })`（`state-heads` 固定による 0 件化と `master-20261022-v1` による `referenceSeats` 除外を回避し、領主・都市指導者・部隊指揮官を確実にプレビュー対象にする）
   - 新設する一時コンテキスト `regionRosterContext` に `{ organizationId, scopedOrganizationIds, borderKind, borderNeighborStates, coHolderHoldingIds }` を格納
4. **ダイアログ表示**: `api.openDialog("charactersOverview")` を呼び出して表示します。
5. **「地域・国境領地モード」補助バナー（`OrganizationRosterPanel` / `RosterPresetPanel`）**:
   `regionRosterContext` が設定されている間、パネル上部にコンパクトな補助バナーを表示します。
   - 領内スコープに含まれる組織（領地・領内都市・駐屯連隊）の件数を表示。
   - 陸路国境がある場合（`borderNeighborStates.length > 0`）は、接している他国名・現行外交関係・**隣接相手国の国境領地（`counterpartOrgIds`）へ 1 クリックで切り替えるボタン**を並べ、自国の国境領主・駐屯軍と相手国の国境領主・駐屯軍の双方を連続で一括生成できるようにします（切替時は `organizationId` と `presetQuery.organizationIds` を再解決して同時に更新）。
   - `englishHonour` 等の持分共有セルから開いた場合は `coHolderHoldingIds` の切替チップも並べ、同じセルに権益を持つ伯・男爵をまとめて生成できるようにします。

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

### 3.1 保存データ構造（`NobleHoldingGovernanceState`）と既存制度との棲み分け

- **P1（台帳 ID 維持）との接続**: 本設計の `holdingGovernance[holdingId]` は、Phase 2 の最優先前提として全欧州体制に実装する台帳の差分追従更新（`reconcile`）によって領地境界変更後も `holdingId` が保持されることを前提とします。
- **既存 `domainFiscalPolicy` / `fiscalAuthority` / `burgDiscontent` との棲み分け**:
  既存の [domainFiscalPolicy.ts](../../src/extensions/economy/generators/domainFiscalPolicy.ts)・[fiscalAuthority.ts](../../src/extensions/economy/generators/fiscalAuthority.ts)（`burg.domainFiscalPolicy`、`domainLevyRate`、城壁等工事）および [burgDiscontent.ts](../../src/extensions/economy/generators/burgDiscontent.ts)（都市不満度による製造減・都市成人流出）との二重管理・二重ペナルティを避けるため、役割を次のように分離・統合します。
  1. `NobleHoldingGovernanceState` は **封建領地・農村セル単位** の領民感情（`opinion` / `customaryTrust` / `unrest`）と農業インフラ・賦役・地代・裁判を所管します。
  2. `burgDiscontent` が担当する都市成人流出・工房製造低下は都市側に残し、領地の `rebellionStage` による人口移動・回収減は農村側（および水車・領主税収）に限定して二重計上を防ぎます。ただし領地の `taxRefusal` / `uprising` は領内都市の `burgDiscontent` へ限定的加算として波及させます。
  3. [PlayerCharacterPanel.tsx](../../src/extensions/nobility/ui/components/PlayerCharacterPanel.tsx) にある既存の領地財政操作（`domainFiscalPolicy` / `domainLevyRate`）は、Phase 3 で新設する「領地経営」パネルと統合し、領主操作画面を一本化します。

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

> **Economy 指標との接続契約（年次上書き・共有セル・費用スケール）**:
> 1. **年次持続下限（floor）＋ `max` 合成**: `getFloodProtection()`（`floodProtectionByCell`）・`getFieldDrainage()`（`fieldDrainageByCell`）・`getIrrigationDevelopment()`（`irrigationDevelopmentByCell`）は毎年 `AgTechInvestment` の EWMA で上書き・減衰され、`burg.sanitation` も `UrbanWater.settleAnnual()` で毎年再計算されます。そのため堤防・灌漑・排水・都市衛生は 1 回限りの加算ではなく、[levees.ts](../../src/extensions/economy/generators/levees.ts#L138-L161) と同様に **領地事業が保持する持続下限値（floor）として毎年のティックで再適用** します。同一セルに複数投資・複数領主の事業が重なる場合は加算ではなく **`max`** を採り、重複投資による上限突破（エクスプロイト）を防ぎます。
> 2. **共有セル（`englishHonour` 等）の協調出資**: 1 セルを複数領主が共有する場合、物理インフラ（堤防・灌漑・排水・都市衛生）は分割不能財として **満額の floor 効果** を与えます。費用は投資主が負担しつつ、同一セルの他持分領主へ「持分比（`basisPoints / 10000`）に応じた拠出」を要請可能とし（AI 領主は性格 `compassion` / `greed` / 好感度で応諾を判定）、`opinion` / `customaryTrust` の上昇は出資した領主にのみ付与します。
> 3. **森林実在庫・耕地接続**: 開墾（#6, #7）は潜在森林容量 `pack.cells.forestCover` ではなく実立木量 `simulationContext.forestStock` と `getCultivableArea()` を参照・更新します。
> 4. **費用スケーリング**: 下表の費用（`35`, `30` 等）は標準セル 1 つあたりの基準値であり、実装時は貨幣スケール（`nominal()`）および領地の対象セル人口・年間地代に応じたスケーリングを掛けます。
> 5. **地代・水車使用料の領地単位化**: [lordsDues.ts](../../src/extensions/economy/generators/lordsDues.ts#L237)（`lordsRentIncomeShare`）と [millCapacity.ts](../../src/extensions/economy/generators/millCapacity.ts#L525)（`millMultureShare`）は現行では市場全体へ一律税率を適用しているため、Phase 3 でセル／町ごとの実効税率・減免・不払い分（引き落とさず農村財布／市場へ留保）を計算できるように拡張します。

### 4.1 災害対策・公共投資（5 種）

| # | ID / アクション名 | 前提・対象 | 資金・期間（標準 1 セルあたり目安） | 変化させる FMG 既存要素と変化量 | 住民感情・信頼・不満の変化 |
| :---: | --- | --- | --- | --- | --- |
| 1 | `build_levee`<br>**河川堤防・水門の築造/補修** | 河川あり（`fl > 0`）または洪水危険度 `>= 0.30` の領地セル | `paid`: 領主財布 `35`、6 か月（石材・木材を市場から購入）<br>`corvee`: 財布 `10`、6 か月、農村労働 `-8%` | `getFloodProtection()` の領主堤防下限（floor）を **`+0.20`**（上限 `0.85`、年次維持＋`max` 合成）。洪水による農業被害軽減 | `paid`: `opinion +10`, `trust +6`, `unrest -4`<br>`corvee`: `opinion -4`, `trust +2`, `unrest +3`（洪水危険セルなら反発半減） |
| 2 | `build_irrigation`<br>**灌漑水路・溜池の整備** | 乾燥度・水ストレスあり、または耕地ありのセル | `paid`: 領主財布 `30`、6 か月<br>`corvee`: 財布 `9`、6 か月、農村労働 `-8%` | `getIrrigationDevelopment()` の下限 **`+0.15`**（上限 `1.0`）、`irrigationConveyanceEfficiency` **`+0.08`**（年次 floor＋`max`）。旱魃時の収穫低下を緩和 | `paid`: `opinion +8`, `trust +5`, `unrest -3`<br>`corvee`: `opinion -5`, `trust +1`, `unrest +4` |
| 3 | `dig_drainage`<br>**農地排水溝の掘削** | 湿潤・低平な耕地セル | `paid`: 領主財布 `24`、4 か月<br>`corvee`: 財布 `7`、4 か月、農村労働 `-6%` | `getFieldDrainage()` の下限 **`+0.18`**（上限 `1.0`、年次 floor＋`max`）。過湿年の麦・牧草収量維持 | `paid`: `opinion +7`, `trust +4`, `unrest -2`<br>`corvee`: `opinion -4`, `trust +1`, `unrest +3` |
| 4 | `granary_relief`<br>**領主穀物倉の備蓄と救荒放出** | 備蓄購入（平時）、放出（凶作・`DisasterStage` が `watch` 以上） | 備蓄購入: 市場の穀物を領主財布で買い `granaryReserveWains` へ積立<br>放出: 費用 `0`（現物放出）、即時 | 放出対象市場・セルの当該年の食糧不足（shortfall）を **`35%〜50%` 軽減**。貧窮死・飢餓離散を抑止 | 平時備蓄: `trust +2`<br>凶作放出: **`opinion +22`**, **`trust +14`**, **`unrest -15`** |
| 5 | `urban_sanitation_roads`<br>**都市排水・井戸・橋梁道路整備** | 領地内に `burg` を持つセル | `paid`: 領主財布 `28`、4 か月<br>`corvee`: 財布 `8`、4 か月 | `UrbanWaterSystem` の設備維持・排水能力加算経由で `burg.sanitation` **`+8〜+12`** 相当を下支え、領内移動路の損耗回復（橋梁は [bridgeSkewPolicy.ts](../../src/utils/bridgeSkewPolicy.ts) 準拠） | `paid`: `opinion +9`, `trust +5`, `unrest -4`<br>`corvee`: `opinion -5`, `trust 0`, `unrest +4` |

### 4.2 開墾・干拓・入植（3 種）

| # | ID / アクション名 | 前提・対象 | 資金・期間・条件 | 変化させる FMG 既存要素と変化量 | 住民感情・信頼・不満の変化 |
| :---: | --- | --- | --- | --- | --- |
| 6 | `chartered_assart`<br>**特権付き開墾・新村植民 (*Villes neuves*)** | `forestStock >= 0.25` かつ未開墾適地が残るセル | 領主財布 `20`（道具・初期食料支援）＋ **3 年間の地代半減**、12 か月 | 対象セルの `forestStock` **`-0.08`**、`getCultivableArea()` **`+6%〜+10%`**、農村人口流入 **`+4%〜+8%`**（他セル・過剰人口からの移入）、`agTechStock` **`+0.05`** | **`opinion +15`**, **`trust +10`**, **`unrest -8`**（歴史上の自由身分・免税入植の再現） |
| 7 | `forced_reclamation`<br>**強制開墾・沼沢干拓 (*Corvée*)** | `forestStock >= 0.20` または未開墾湿地のあるセル | 領主財布 `6`、9 か月、農村労働 **`-12%`**（期間中） | 対象セルの `forestStock` **`-0.10`**、`getCultivableArea()` **`+6%〜+10%`**。ただし期間中の既存耕地の `cropLaborCoverage` 低下 | **`opinion -14`**, **`trust -8`**, **`unrest +12`**（過酷な労働動員＋入会地喪失への反発） |
| 8 | `agtech_patronage`<br>**農具・牛馬・肥培投資の助成** | 領地内の農村セル | 領主財布 `22`（市場の `Tools`・役畜を購入して貸与）、3 か月 | 所属市場の `agTechStock` **`+0.10`**、対象セルの `soilFertility` **`+0.04`**、領主威信 `prestige +2` | `opinion +8`, `trust +5`, `unrest -3` |

### 4.3 経済特権・施設（3 種）

| # | ID / アクション名 | 前提・対象 | 資金・期間・条件 | 変化させる FMG 既存要素と変化量 | 住民感情・信頼・不満の変化 |
| :---: | --- | --- | --- | --- | --- |
| 9 | `grant_market_charter`<br>**市場特許・定期市の開設/自治憲章** | 領内に `burg` がある（クールダウン 5 年） | 領主財布 `30`（または王への特許料 `15`）、即時〜3 か月 | 領内市場の取引活性・`craftSaleToll` 領主取り分発生、対象町の商業人口成長 **`+3%〜+5%`**。自治憲章時は町の自由度上昇 | 市場開設: `opinion +10`, `trust +6`, `unrest -5`<br>自治憲章付与: **`opinion +20`**, **`trust +12`**, **`unrest -12`** |
| 10 | `set_banality_mill`<br>**水車独占（*Suit of Mill*）と使用料設定** | 領内に水車または `burg` がある | 資金 `0`（設定変更、年 1 回変更可） | `millMultureOverride` を選択：<br>・寛容 (`1/24` = `0.042`)<br>・慣習 (`1/16` = `0.0625`)<br>・重率 (`1/12` = `0.083`)<br>※[millCapacity.ts](../../src/extensions/economy/generators/millCapacity.ts#L525) の水車収入が約 `0.67倍 / 1.0倍 / 1.33倍` に変動 | 寛容: 年 `opinion +5`, `trust +3`<br>慣習: `0`<br>重率: 年 **`opinion -10`**, **`trust -7`**, **`unrest +8`** |
| 11 | `levy_extra_tallage`<br>**臨時課税・御用金 (*Taille / Aid*)** | 平時または戦時（クールダウン 2 年） | 資金 `0`（領内農村・町財布から年間地代の **50% 相当** を即時徴収） | 領主財布へ一時現金収入（`postRuralHouseholdCash` / `postBurgCash` → 領主）。農村・町の購買力と貯蓄が一時減少 | 通常時: **`opinion -18`**, **`trust -12`**, **`unrest +15`**<br>防衛戦時（敵対国境あり）: `opinion -8`, `trust -3`, `unrest +6` |

### 4.4 税・賦役・森林方針（3 種）

| # | ID / アクション名 | 選択肢 | 変化させる FMG 既存要素と変化量 | 住民感情・信頼・不満の変化（年あたり / 切替時） |
| :---: | --- | --- | --- | --- |
| 12 | `set_rent_and_remission`<br>**地代水準の改定・凶作時地代減免** | `customaryRentDelta` (`-0.08..+0.12`) または 1 年限りの「凶作時地代半減 (*Remission*)」 | 実効地代率 `clamp(lordsRentIncomeShare + customaryRentDelta, min(lordsRentIncomeShare, 0.04), max(lordsRentIncomeShare, 0.35))`（改定していない時は `lordsRentIncomeShare` のまま。世界設定を 0.04〜0.35 の外にした時は、その値を範囲の端として扱う）に比例して `lordsDues.ts` の月次地代収入が増減 | 減免（`-0.04` 毎）: 年 `opinion +4`, `trust +2`<br>増徴（`+0.04` 毎）: 年 `opinion -6`, `trust -4`<br>凶作時地代半減: 当該年 **`opinion +18`**, **`trust +10`**, **`unrest -14`** |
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
| 4. **`taxRefusal`**（納税拒否・提訴） | `unrest >= 65` または `opinion <= -65` | `unrest < 55 && opinion > -45` | **不払いと国王提訴**: 地代・使用料回収 **`-50%`**（水車独占無効化。不払い分は引き落とさず農村財布・市場に留める）。領民代表が国王・上位領主へ訴状を送り、主君の `Solidarity -10〜-20`、国王による権利調査（*quo warranto*：罰金または権利剥奪リスク）、領内都市の `burg.discontent` への波及が発生（負債クーデター専用の `state.civilUnrest` は変更しない）。 |
| 5. **`uprising`**（武装蜂起・離反） | `unrest >= 85`（または `taxRefusal` が 2 年連続悪化） | 解決イベントのみ | **武装反乱**: 地代・税収 **`0%`**、領内 `burg.security -25`、直営地・水車・領主館への襲撃被害。反乱規模に応じた領地封鎖・鎮圧判定イベント（必要に応じ一時反乱部隊と連動）が発生。 |

### 5.2 `uprising`（武装蜂起）の 3 つの決着ルート

`uprising` に達した領地は、領主または国家の対応によって次の 3 パターンのいずれかで決着します。

1. **武力鎮圧（Suppression）**:
   領主の家政騎士・私兵、または国家の野戦軍を派遣して鎮圧。鎮圧に成功しても領地人口が `3%〜8%` 損耗し、当該年の農業生産が低下、`customaryTrust` が **`-25`** 低下したまま `unrest = 45`（`evasion` 段階）から再開するため、事後の融和策なしには再発します。
2. **譲歩・和解（自由憲章 *Charter of Liberties* の付与）**:
   領主が「賦役金納化（`burdenCorvee = 0`）＋地代減免（`customaryRentDelta <= -0.04`）＋罰金方針撤廃（`justicePolicy = "fair"`）＋一時賠償（市場・農村へ資金返還）」を受け入れることで和解。即座に `unrest = 20`（`grumbling` 以下）へ落ち着き、以後 5 年間は当該領地の特権を領主が一方的に撤回できなくなります。
3. **鎮圧失敗・放置による離反（Defection / Commune Independence・2 段階導入）**:
   領主が 12 か月以内に鎮圧も譲歩も行えず、国家軍の支援も入らない場合（または領主側が敗北した場合）、領地は段階に応じて次のように離反します。
   - **第 1 段階（Phase 4 初期実装：国内決着のみ）**:
     `seatBurgId > 0` かつ自治化可能な領地は領主追放・死亡扱いとして自治共同体（`holderKind: "commune"`、`tenure: "urbanJurisdiction"`）へ転換し、その他は国王直轄（`crown`）へ没収して再分配します。
   - **第 2 段階（P1 台帳 ID 維持の解消後・設定で開放する隣国離反）**:
     `holding.frontier`（州単位・敵対度依存）には依存せず、**① 排他保有または単独過半の持分（`basisPoints > 5000`）を持つ、② 国家首都セルを含まない、③ 実際に非滅亡の他国セルと陸路隣接している** セル集合に限り隣国への保護要請・離反対象とします（共有セルで単独過半に満たない場合は第 1 段階の王領没収／追放へフォールバック）。候補の隣国が複数ある場合は外交関係・文化・宗教の近さで 1 国を選び、その隣国が `Ally` / `Friendly` 等である場合は相手国君主の受諾判断を挟みます（拒否時は `commune` 自治化へフォールバック）。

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
| 18 | `launch_undeclared_invasion`<br>**対外・布告なき侵略／越境襲撃** | **敵国・隣国の隣接領** | **無布告強行**<br>（猶予ゼロ・無許可） | ・**「限定的越境襲撃（*border_raid*：*cabalgada* / *creach*）」**（略奪収入＋相手領地の `unrest +15` が主目的）と **「本格無布告侵略（*undeclared_invasion*）」**（領土・城砦占領目的）の 2 段階を選択<br>・猶予ゼロで奇襲が成立し、不許可となる体制でも強行可能<br>・`raidTolerated === true` の体制・職位における `border_raid` は慣習容認（`institutionalViolation: false`）として扱う | ・`raidTolerated === false` 体制や `undeclared_invasion` の場合、**制度違反（`institutionalViolation: true`）** となり主君・同僚の `solidarity` 急落、名誉低下<br>・主君の処罰イベント（罰金・権利剥奪・討伐）<br>・*border_raid* のつもりが相手国の報復で全面国家間戦争へ拡大する危険 |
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

- `isPlayerConflictAuthorized()`（`conflictDirector.ts`）および `hasPlayerAuthorization()`（`activeConflict.ts`）は、`origin` が `"player" | "marshal_usurpation" | "lord_declared" | "lord_unauthorized"` のいずれかであり、かつ **正規布告の猶予日数 `noticeRemainingDays === 0`（または未設定）** のときに実力行使可能な進行中紛争とみなします（`noticeRemainingDays > 0` の間は挑戦状送達・動員待機中として戦闘・占領・反応層の攻撃行軍を抑止します）。
- **防御側レコードの扱い**: `marshal-player-unauthorized-war.md` と同様に、防御側 → 攻撃側の `ConflictAuthorization` は通常の応戦認可（`origin: "player"`）として記録し、防御側の正規軍が適切に迎撃できるようにします。一方、`warMode === "border_raid"` で相手国君主が穏健（局地国境紛争止まり）の場合は、全面応戦の `Enemy` 化を発動させず相手国の現地領主・駐屯部隊の局地反撃に留めます。
- **領主が動かす兵力の実体と命令制御**: 現行の `state.military` 連隊は `NobleHolding` に直接紐付いていないため、対外越境戦（`lord_declared` / `lord_unauthorized`）では領地の `knightFees`＋家政兵から一時領主連隊（`allegiance: "lord"`、`actorHoldingId` 付与）を動員する（または領内駐屯セルの連隊を割り当てる）方式とし、`marshalUsurpationOrders.ts`（`regimentMayTakeAiOrder()`）の述語拡張によって**王冠忠誠の野戦軍は主君が追認するまで動かさない**ように制御します。国内私戦（`DomainFeud`）の解決は国家野戦軍を動かさず、`knightFees`・家政兵・領地規模・領主 `martial` に基づく専用戦力解決で行います。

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
  1. **講和・和解金（*Sühne*）・権利移譲（標準）**: `warScore` や戦力差に応じて、敗者領主財布から勝者領主財布への和解賠償金支払い、または対象セル上の水車・市場権（`townRights`）の移譲で決着します（`playerDirected` 下の AI 同士私戦は必ずこのルートで決着し、セルを動かしません）。
  2. **条件付き境界セル割譲（P1 解消後・ガード付き）**: 台帳 ID 維持の差分更新（P1）を実装した後、`warScore >= 75` または法外追放（`outlawed`）による没収時に限り境界セル移動を許可します。ただし 1 回の講和で割譲できるのは **「敗者保有セル数の最大 25%（敗者側に 2 セル以上が残る場合のみ最低 1 セル・上限 3 セル）」** とし、**国家首都セル・本拠都市（`seatBurgId`）セル・領地を分断する関節点セルを除外**します（1 セル領地は賠償金または `englishHonour` の持分 `basisPoints` 一部移譲のみ）。セル移動時は `extensionStateSlices.ts` のアーカイブ整合検証（排他セル重複なし、`basisPoints` 合計 `<= 10,000`）を必ず維持します。
  3. **主君の強制停戦・没収**: §6.4 のカウンタープレイにより停戦、または反逆領主（`outlawed`）の領地を勝者または王領（`crown`）へ接収します。
  4. **年代記への記録**: 対外宣戦は `states[0].diplomacy` 年代記グループ（`"War declaration (lord)"` / `"Border raid (lord)"`）へ、国内私戦は国家の履歴または領地統治ログへ記録し、後の関係史・*casus belli*（`feud` カテゴリの復讐戦）に引き継ぎます。

---

## §7. 経済・通貨保存則・AI 領主・UI 導線との整合

1. **通貨保存則の厳守（`lint:money-writes` 準拠）**:
   領主財布（`Character.wealth` または `lordPurses`）から支払う公共投資・備蓄購入・賠償・罰金徴収・臨時課税、ならびに **§6 の略奪戦利品・王税納付（*quinto real*）・違約罰金・賠償金** は、すべて [accounts.ts](../../src/extensions/economy/generators/accounts.ts) の `postLordPurseCash()` / `postCharacterCash()` / `postMarketCash()` / `postBurgCash()` / `postRuralHouseholdCash()`（および `postStateCash()`）を用いた口座間移動として処理し、無からお金を生成・消滅させません。
2. **1 セル 1 都市制約（`cells.burg`）との整合**:
   すべての領地経営アクションと私戦・境界移動は `NobleHolding`（`cellIds` / `shares` / `seatBurgId`）を主語として設計しているため、`cells.burg` の 1 セル 1 都市制約を変更せずに農村セルの事業・襲撃と都市セルの事業（衛生・市場特許・水車）を両立できます。
3. **プレイヤー UI 導線**:
   - プレイヤーキャラクターが領地を持つ貴族であるとき、[PlayerCharacterPanel.tsx](../../src/extensions/nobility/ui/components/PlayerCharacterPanel.tsx) に既存の領地財政操作（`domainFiscalPolicy` / `domainLevyRate`）と統合した「領地経営（Domain Governance）」セクション／サブダイアログを設け、保有 `NobleHolding` ごとの `opinion`・`customaryTrust`・`unrest`・`rebellionStage`・進行中事業、および各アクション実行時の「費用・必要期間・FMG 指標変化・領民感情予測」を事前表示します。
   - さらに同ダイアログ内の「**軍事・開戦（War & Feuds）**」タブから、自領に隣接する敵国・隣国領地および自国内隣接領地を一覧表示し、§6.3 の `getWarProcedureRule()` に基づく「正規宣戦（猶予日数・承認要否）／無布告襲撃／無布告侵略／国内私戦」と「制度上の可否・違法強行警告・想定される主君ペナルティ」をプレビュー確認したうえで実行できるようにします。
4. **AI 領主の自律選択と `conflictAutonomy` 3 値契約（P3 対応）**:
   - **領地経営**: プレイヤー以外の保有貴族（未詳細化席含む）は年 1 回、性格値（`compassion` / `greed` / `honor` / `boldness`、未詳細化はすべて `50`）と領地状況（`DisasterStage`、洪水危険度、森林率、`unrest`）に基づいて §4 の 16 アクションから最大 1 つを選びます（共有セルの協調出資要請への応諾も性格で判定）。慈悲深い領主（`compassion >= 60` または `honor >= 65`。未詳細化の `50` は中立として扱う）は救荒や特権開墾・減免を優先し（地代減免は干ばつが `active` / `severe` の時だけで、前回の減免から 2 年空ける）、中立の領主は平時の投資を 3 年に 1 度程度にとどめ、強欲・冷酷な領主は臨時課税・重賦役・罰金濫用を選びやすくして自然に逃散・反乱リスクが高まるようにします。
   - **軍事・私戦（`conflictAutonomy` 3 値表）**: 現行の戦争自律度（[conflictAutonomy.ts](../../src/utils/conflictAutonomy.ts#L3-L7)）は `peace` / `playerDirected`（新しい地図での既定値） / `autonomous` の 3 値であり、さらに年代記モード中は `historyModeForcesAutonomousConflict()` により `autonomous` と同等に動作します。既存の `isPeaceMode()`・`mayAdvanceAutonomousConflict()` 契約を壊さず、新しい設定キーは作らずに以下の表で統一制御します。

| `conflictAutonomy` | AI 領主の対外開戦・越境襲撃 | AI 同士の国内私戦（`DomainFeud`） | AI 領主からプレイヤー領主への先制私戦 |
| --- | --- | --- | --- |
| `peace` | 全面停止 | 全面停止 | 全面停止 |
| `playerDirected`（既定） | 禁止（プレイヤー操作時のみ発動） | 許可。ただし **賠償金と略奪のみで決着し、セルは動かさない** | 禁止（プレイヤーの攻撃に対する報復・応戦のみ許可） |
| `autonomous` / 年代記モード中 | 体制許容時・性格条件を満たす場合に許可 | 許可（ガード付きセル割譲含む） | 許可 |

---

## §8. 実装フェーズ計画と検証方針

| Phase | スコープ | 関連ファイル・テスト |
| --- | --- | --- |
| **Phase 1a**<br>UI 一覧拡張・段階一括作製（単独実施可） | `OrganizationRosterPanel` の `countries` 行へ列幅をそろえた `Form`・`Culture`・貴族制種別バッジを追加。国家画面に 7 階級（＋聖界/官職）件数＋ 50 席段階一括作製ボタン（残り R 席表示、`baron`/`knight` 常時無効）を追加。P2 対応として `RosterSelection`（`roleIds` / 階級フィルタ）拡張・`limit: 25` バッチ・決定的順序、`master-20261022-v1` での `ensureHoldingsLedger()` 保持、i18n・ユニットテストを実装 | [OrganizationRosterPanel.tsx](../../src/extensions/characters/ui/components/OrganizationRosterPanel.tsx), [organizationRosterNavigation.ts](../../src/extensions/characters/ui/organizationRosterNavigation.ts), [types.ts](../../src/extensions/characters/roster/types.ts), [model.ts](../../src/extensions/characters/roster/model.ts), [build.ts](../../src/extensions/characters/roster/build.ts), `src/i18n/locales/*.json`, ユニットテスト |
| **Phase 1b**<br>地図右クリック導線・地理スコープ解決 | `MapContextMenu` から全陸地領地で「地域キャラクターを一括作製」を有効化（陸路国境属性＋対岸切替、Characters 拡張無効時は非表示）。`fmg:open-region-roster-bulk-create` 発火、領内都市・駐屯軍を束ねる地理スコープ解決（`PresetQuery.organizationIds`）・`RosterPresetPanel` 自動展開（`presets: ["organization"]`, `household-funded-v1`）・補助バナーを実装 | [MapContextMenu.tsx](../../src/ui/components/MapContextMenu.tsx), [mapContextMenu.ts](../../src/controllers/mapContextMenu.ts), [mapContextMenuState.ts](../../src/store/mapContextMenuState.ts), [RosterPresetPanel.tsx](../../src/extensions/characters/ui/components/RosterPresetPanel.tsx), [presets.ts](../../src/extensions/characters/roster/presets.ts), [presetTypes.ts](../../src/extensions/characters/roster/presetTypes.ts), `src/extensions/characters/index.ts`, ユニットテスト |
| **Phase 2**<br>**P1 解消（台帳 ID 維持・割当修正）**＋統治状態基盤 | **最優先前提**: `ledgerRefresh.ts` に全欧州体制の ID 維持差分更新（`reconcile`）を実装し（P1 解消）、`allocateEuropean.ts` の `germanImmediate` 初期中世 `duke` 境界・`englishHonour` 重み付け・男爵生成を修正。その上で `NobleHoldingGovernanceState` の保存・セーブ移行（`extensionStateSlices.ts`）・月次/年次ティック（`tickHoldingGovernance()`）を実装 | [ledgerRefresh.ts](../../src/extensions/nobility/holdings/ledgerRefresh.ts), [allocateEuropean.ts](../../src/extensions/nobility/holdings/allocateEuropean.ts), `src/extensions/nobility/holdings/governance.ts`（新規）, [extensionStateSlices.ts](../../src/runtime/extensionStateSlices.ts) |
| **Phase 3**<br>16 アクションと Economy 接続 | 16 種アクションの費用記帳・工期進行・Economy カラム（年次 floor `max` 合成・共有セル協調出資・`forestStock`・`agTechStock`・`UrbanWaterSystem`・`security`・`lordsDues` / `millCapacity` 拡張）接続、既存 `domainFiscalPolicy` UI と統合したプレイヤー UI、AI 領主選択 | `src/extensions/nobility/holdings/governanceActions.ts`（新規）, [lordsDues.ts](../../src/extensions/economy/generators/lordsDues.ts), [millCapacity.ts](../../src/extensions/economy/generators/millCapacity.ts), [PlayerCharacterPanel.tsx](../../src/extensions/nobility/ui/components/PlayerCharacterPanel.tsx) |
| **Phase 4**<br>反抗 5 段階と離反イベント（2 段階） | ヒステリシス付き 5 段階遷移、逃散（`cells.pop` 移動）、不払い（農村・市場留保）と国王提訴・`burg.discontent` 波及、`uprising` 鎮圧/和解/離反（第 1 段: `commune` 自治化・王領没収、第 2 段: P1 解消前提の地理判定＋相手国受諾判定付き隣国離反）実装 | `src/extensions/nobility/holdings/governanceRebellion.ts`（新規）, `src/extensions/nobility/simulation.ts` |
| **Phase 5**<br>領主の宣戦布告・無布告侵略・国内私戦 | `getWarProcedureRule()` 実装、`ConflictOrigin`（`lord_declared` / `lord_unauthorized`）拡張、`DomainFeud` スライスと私戦解決（賠償金・`townRights` 移譲主軸＋ガード付き境界セル移動）、`conflictAutonomy` 3 値制御、猶予日数タイマー・主君カウンタープレイ・外交エスカレーション・略奪口座移動・`PlayerCharacterPanel` 開戦 UI 実装 | `src/extensions/nobility/holdings/warProcedureRules.ts`（新規）, `src/extensions/nobility/holdings/domainFeuds.ts`（新規）, [conflictDirector.ts](../../src/extensions/nobility/conflictDirector.ts), [activeConflict.ts](../../src/generators/activeConflict.ts), [PlayerCharacterPanel.tsx](../../src/extensions/nobility/ui/components/PlayerCharacterPanel.tsx) |
| **Phase 6**<br>小規模地図較正計測 | `npm run fmg:small`（`packLand <= 3,500`、`burgs <= 700`）の地図で 36 か月計測（平時・凶作・重税・国境紛争の 4 条件）を行い、通貨保存則・人口移動量・反乱発生率・私戦介入率を観測・較正 | 計測スクリプト・解析レポート（2 MB 超全量出力は `docs/analytics/raw/`） |

---

## §9. 前提課題（P1〜P3）・決定事項（確定）と次に進めるべき作業

### 設計上の前提課題（コード検証済み）

| # | 問題 | 根拠 | 対処する Phase |
| :---: | --- | --- | --- |
| **P1** | **領地台帳（`NobleHolding`）の ID がセル変動で維持されない**: `refreshStateHoldings()` は `gaelicProvincial` 以外の全 10 体制で国家セルが 1 つでも変わると全現役領地を引退させ新 ID で作り直すため、統治状態・私戦・離反先紐付けが失われる。 | [ledgerRefresh.ts#L41-L47](../../src/extensions/nobility/holdings/ledgerRefresh.ts#L41-L47) | **Phase 2 冒頭**（全欧州体制の差分追従 `reconcile` を実装） |
| **P2** | **25 席ごとの中断可能バッチがそのままでは動かない**: `RosterSelection` に `roleIds` は無く、また `slotIds` 指定時は `OrganizationRosterPanel` の `limit: 25` 分割ループが無効化されて 1 回で全生成される。 | [types.ts#L141-L149](../../src/extensions/characters/roster/types.ts#L141-L149), [OrganizationRosterPanel.tsx#L144-L146](../../src/extensions/characters/ui/components/OrganizationRosterPanel.tsx#L144-L146) | **Phase 1a**（`RosterSelection` に `roleIds`／階級指定を追加し `limit: 25` で段階生成） |
| **P3** | **戦争の自律度（`conflictAutonomy`）は 3 値**: `peace` / `playerDirected`（新しい地図での既定値） / `autonomous` の 3 値に加え、年代記モードの強制切替がある。 | [conflictAutonomy.ts#L3-L7](../../src/utils/conflictAutonomy.ts#L3-L7) | **Phase 5**（3 値＋年代記モード表で統一制御） |

### 決定事項（確定 — 2026-12-12 レビュー合意）

1. **`Countries` 行の表示形式 — 決定: 列幅をそろえたバッジ表示**:
   ボタンは国名のまま維持し、ボタン右横に `Form (formName)`・`Culture`・`貴族制` の補助バッジを **列幅をそろえたグリッド／表レイアウト** で並べる（ボタン幅肥大化と読み上げ重複の防止、および将来の並べ替え・絞り込み追加への拡張性確保のため）。
2. **`baron` / `knight` 以外の一括作製上限 — 決定: 50 席ずつの段階一括作製＋P2 修正**:
   未生成が 50 を超えてもボタンを完全無効化せず、**1 回の押下で先頭 50 席（領地規模・ID 等の決定的順序）まで生成し「残り N 席」を表示する段階一括生成** を採用する。あわせて P2 を解消し、階級フィルタ付き `RosterSelection` で `limit: 25` の中断可能バッチ生成を効かせる（`baron` / `knight` は引き続き常時無効とし、将来的に同じ段階方式で開放可能にする）。
3. **複数領主が 1 セルを共有する場合の公共投資効果 — 決定: 分割不能財の満額下限（年次 floor＋`max` 合成）＋協調出資**:
   [levees.ts#L140-L143](../../src/extensions/economy/generators/levees.ts#L140-L143) と同様に物理インフラ（堤防・灌漑・排水・都市衛生）を **毎年かけ直す持続下限（floor）** として実装し、同一セル内の重なりは加算ではなく **`max`** を採る（重複投資エクスプロイト防止）。費用は投資主が全額払い、同セルの他持分領主へ持分に応じた拠出を要請可能（AI 応諾は性格判定）とし、`opinion` / `customaryTrust` は出資した領主のみに付与する。
4. **武装蜂起（`uprising`）で隣国へ離反する条件 — 決定: 地理判定＋2 段階導入**:
   `holding.frontier` 依存を廃止し、**「① 排他保有または単独過半の持分（`basisPoints > 5000`）、② 国家首都セルを含まない、③ 実際に非滅亡他国セルと陸路隣接している」** セル集合のみを対象とする（候補複数時は外交関係・文化・宗教の近さで 1 国を選定し、相手国に受諾判断を挟む）。実装は **2 段階** とし、Phase 4 初期は「`commune` 自治化または王領没収」のみ実装し、P1 解消後に隣国離反を設定で開放する。
5. **実装着手の順序 — 決定: Phase 1a → Phase 1b → P1＋割当修正 → 統治状態以降**:
   - **Phase 1a**: §1.2 列幅揃え表示 ＋ §1.3 階級別件数・50 席段階一括作製（P2 修正含む）
   - **Phase 1b**: §1.4 地図右クリック導線（地理スコープ解決含む）
   - **Phase 2 冒頭**: 台帳の ID を保つ差分更新（P1 解消）と `allocateEuropeanHoldings()` の不具合修正
   - その後に `NobleHoldingGovernanceState`（§3）→ Economy 接続（§4）→ 反抗・離反（§5）→ 開戦・私戦（§6）へ進む。
6. **地図右クリックの国境判定と内陸領地時の挙動 — 決定: 全陸地領地で有効化＋陸路国境限定**:
   領地（`NobleHolding` / `Province` / `State`）が解決できた **全陸地（内陸含む）** で「地域キャラクターを一括作製」を有効化し、**陸路国境の有無は属性** として表示・対岸切替バナーを付与する（§2〜§6 の領地経営・国内私戦でも同一導線を使うため）。海路国境は Phase 1b では含めず、将来の渡海侵攻実装時に海峡距離上限付きで追加する。
7. **`playerDirected` モード時の AI 領主行動 — 決定: 3 値表で境界明文化（新規設定キーは作らない）**:
   [§7.4 の 3 値挙動表](#7-経済通貨保存則ai-領主ui-導線との整合)の通り、`peace` は全面停止、`autonomous` / 年代記モード中は全面許可、既定の `playerDirected` 下では「AI 対外開戦禁止・AI→プレイヤー先制私戦禁止（報復のみ許可）・AI 同士私戦は賠償金と略奪のみでセルを動かさない」を仕様として固定し、新しい世界設定キーは作らない。
8. **国内私戦（`DomainFeud`）のセル割譲上限 — 決定: 賠償金・権利移譲主軸＋ガード付きセル移動**:
   標準講和は和解賠償金（*Sühne*）と `townRights`（水車・市場権）移譲を主軸とし、セル移動は **P1 解消後** かつ `warScore >= 75` または `outlawed` 没収時に限定する。その際の割譲上限は「敗者保有セル数の最大 25%（敗者側に 2 セル以上残る場合のみ最低 1・上限 3 セル）」とし、首都・`seatBurgId` セル・分断を招く関節点セルを除外する（1 セル領地は賠償金または持分 `basisPoints` 移譲のみ）。

### 次に進めるべき作業

- 確定した **Phase 1a**（[OrganizationRosterPanel.tsx](../../src/extensions/characters/ui/components/OrganizationRosterPanel.tsx) の `Countries` 列幅揃え `Form`・`Culture`・貴族制バッジ表示、国家画面の階級別件数＋ 50 席段階一括作製ボタン＋`baron`/`knight` 常時無効化、P2 `RosterSelection` 拡張による `limit: 25` 中断可能バッチ対応、`master-20261022-v1` 世界での `ensureHoldingsLedger()` 保持、i18n 訳語追加、関連ユニットテスト）の実装に進む。
