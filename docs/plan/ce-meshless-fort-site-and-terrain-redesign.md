# CE meshless 砦（`fort`）の敷地・中心配置・地形生成の再設計書

> **2026-12-23 の注意**: 城の場所の決め方は [ce-meshless-natural-fort-terrain.md](./ce-meshless-natural-fort-terrain.md) の §5.1・§13、登城路は §6・§14 に置き換えた。生成の処理は消した。

- 作成日: 2026-12-16
- 状態: 設計確定（2026-12-16、判断 1〜4 確定。ただし実装着手の前に、CE meshless パネル UI 再構成を先行実施する）
- 対象: CE meshless（`src/city-editor/generators/vector/`）の集落群 `fort`（`settlementGroup === "fort"`）における敷地（`site.domain`）・中心配置・山麓街道・要害地形（`strongholdBlueprint.ts`・`strongholdRelief.ts`・`rockMass.ts`）・登城路（`castle.ts`）・城外軍営（`compound/fortCompound.ts`・`compound/siting.ts`）
- 関連設計書:
  - 段状の城（P0〜P4b 完了、次は P5）: [ce-meshless-fort-stepped-castle.md](./ce-meshless-fort-stepped-castle.md)
  - 急峻な要害地形（S 設計。本書の §4.2・§4.3 で配置と `rock-mass.access` の扱いを置き換える）: [ce-meshless-fort-steep-stronghold-relief.md](./ce-meshless-fort-steep-stronghold-relief.md)
  - 集落群別生成（本書の §4.1・§4.4 で `fort` の `site.domain`・`compound-support`・軍営の斜面扱いを改訂する）: [ce-meshless-burg-group-generation.md](./ce-meshless-burg-group-generation.md)
  - 城門アプローチ整合: [ce-meshless-fort-approach-consistency.md](./ce-meshless-fort-approach-consistency.md)
  - 河川と橋の角度規則: [bridge-skew-policy.md](./bridge-skew-policy.md)

---

## 1. 背景と問題の発見

CE meshless で `settlementGroup === "fort"` を生成した保存データ（`temp/001.debug/1216/ce-vector-20261216-205401.json`、seed: `7o2luz`、`archetype: "spur-fort"`、`reliefClass: "upland"`、`castleRiseMeters: 159.6 m`、`targetPopulation: 5000`）を 3D 鳥瞰図で目視確認したところ、地形と道路・城の配置に 3 つの構造的な不具合が確認された。

### 1.1 保存データから特定された 3 つの根本原因

| # | 目視上の不具合 | 保存データ・実装上の正体 | 発生箇所 |
| --- | --- | --- | --- |
| 1 | **山の斜面に円形の都市下書きと不自然な道路網が張り巡らされ、城が端に追いやられている** | 人口 5,000 人の都市と同じ計算で原点 `[0, 0]` 中心・半径 `298.4 m`（直径約 600 m）の円形領域 `site.domain` と `urban.districts[0]`（`compound-support`）が生成され、`landUse` 等で山肌全体に都市領域が描かれている。さらに `input-road:0..2` が円周（半径約 250 m）まで伸び、そこから `auto-road:0..3` が原点ハブ `node:9`（`[0, 0]`）へ集束して山の急斜面を横切っている。城（`feature:castle`）は `strongholdBlueprint.ts` の `covers()` 制約（原点ハブを岩体で覆ってはならない）のため中心に置けず、北西の端（`x: -330..-206, y: -85..161`）へ追いやられている | `generation/input.ts`（`siteDisk`）、`generation/editorInput.ts`、`generation/pipeline.ts`（`auto-road`）、`generation/landUse.ts`、`terrain/strongholdBlueprint.ts`（`covers()`） |
| 2 | **城の南斜面に左右互い違いの巨大な切れ込みが 4 本入っている** | `strongholdBlueprint.ts` が地形生成の段階で、門前台地から麓への尾 `rock-mass.access[2]` に 4 回折り返す巨大なつづら折り（`switchbackLine()`、`y = -189`〜`-656`、幅 `10 m`、勾配 `18%`）を刻み込んでいる。`rockMassHeight()` は `access` に沿って周囲の山肌を 1:1（45°）で切り土・33°で盛り土するため、急斜面に巨大な階段状の溝ができる。しかし実際の登城路 `feature:castle:approach` は手前の `node:4`（`[-185, -173]`）で街道に合流して終わったため、道が 1 本も通らない `access[2]` のつづら折り地形の切れ込みだけが白い雪の斜面に放置された | `terrain/strongholdBlueprint.ts`（`switchbackLine`、`access` 生成）、`terrain/rockMass.ts`（`rockMassHeight` の `cut` / `fill`） |
| 3 | **山の急斜面の途中に軍営の小道と建物が点在している** | `planVectorFort`（`compound/fortCompound.ts`）が、城内収容（1,678 人）を超えた残余守備兵を城外軍営に収容しようとし、`layCampStreets`（`compound/siting.ts`）が斜面の勾配を無視して `compound:camp-street:0..15`（16 本）を山の斜面へ敷設し、兵舎・テントを点在させている | `compound/fortCompound.ts`、`compound/siting.ts`（`campLand`・`layCampStreets`） |

### 1.2 `fort` と `city`（`citadel` 有り）の設計上の位置づけ

- **`fort`（砦・要害）**: 戦争・防衛に特化した軍事拠点であり、城外は都市として未成熟である（FMG でも `burg.group === "fort"` は `city` より人口が少なく設定される）。都市を描くための円形予約地（`site.domain`）や原点ハブに集まる放射状道路は不要であり、むしろ城の位置と自然地形を破壊する有害な遺物になっている。
- **`city`（`citadel` 有り）**: 砦の周囲に都市が発展した、あるいは都市を支配するために城を築いた経済発展の例である。将来、サンマリノのグアイタ塔（Guaita Tower）のように「高台の城が麓の都市を見下ろす構図」を `city` の一類型として実装する際は、`city` 側の設計として都市ドメインと高台の城を両立させる。
- **`fort` で優先すべきこと**: 都市の描画ではなく、**自然の山容の中心に城が据わり、麓の街道から自然な登城路が城門へ結ばれる風景**を破綻なく生成することである。

---

## 2. 基本方針（5 本柱）

1. **城を地図の中心に据える（城中心レイアウト）**:
   - `fort` では都市ハブ `[0, 0]` を前提とせず、城（主郭の山頂 `castlePoint`）を地図の中心 `[0, 0]` 付近（河川・海などの水域制約がある時のみ必要最小限のオフセット）に配置する。
   - 「ハブを岩体で覆ってはならない（`covers()`）」という都市前提の制約を撤廃する。
2. **円形の都市下書き（`site.domain` / `compound-support` / 原点収束 `auto-road`）を廃止する**:
   - `fort` では人口に応じた巨大な都市円盤（`siteDisk([0, 0], cityRadiusMeters)`）を作らない。
   - 外部街道（`input-road`）を原点 `[0, 0]` へ集束させる `auto-road` 骨格を作らず、山塊の麓（谷筋・緩斜面）を迂回・通過する山麓街道として接続する。
   - `landUse` および `compound-support` が山の斜面全体を都市領域として塗りつぶさないようにする。
3. **地形への事前つづら折り切れ込み（`rock-mass.access` の `switchbackLine`）を廃止する**:
   - 地形生成段階で未確定のつづら折りランプを `rock-mass` に刻み込む構造を廃止する。道が通らなかった（あるいはつづら折りに失敗した）地形の切れ込みが山肌に残ることを構造的に不可能にする。
   - `rock-mass` は自然な山容（山頂・崖・自然斜面・登り口側の自然な尾根 `spur`）の表現にとどめる。
   - 登城路（`feature:castle:approach`）の経路探索が確定した後、**実際に採用された登城路の線に沿ってのみ**、最小限の路盤整形（切土・盛土の土工）を適用する。
4. **城外軍営・小道の急斜面展開を禁止する**:
   - 城外に軍営（`barracks`・`tent`）や支援小屋を置く場合、急斜面（勾配 `15%` 超）への `compound:camp-street` 敷設と建物配置を禁止し、門前台地（`gate-plateau`）または山麓街道沿いの平坦地のみに限定する。
5. **既存の安全契約と段状の城（`ce-meshless-fort-stepped-castle.md`）を維持・強化する**:
   - `wallWaterViolations === 0`（海・湖への城壁張り出し禁止）、橋の角度規則（`bridgeSkewPolicy.ts`）、城門アプローチ整合（`verifyFortApproach`）、`frameScale` 不変、保存互換はすべて維持する。
   - 本再設計により、段状の城（P0〜P4b 完了）が地図の中心の自然な山容の上に建つようになり、P5（3D/2D 描画仕上げ）の品質基盤が整う。

---

## 3. 新しい `fort` の空間構造（全体像）

```text
          地図の端（北）
             │
        自然の山肌・森
             │
      ┌──────────────┐
      │   段状の城    │  ← 地図の中心 [0, 0] 付近（主郭・副郭・門郭）
      │ (feature:castle)
      └──────┬───────┘
             │  登城路（feature:castle:approach）
             │  ※実経路確定後にのみ最小限の路盤整形
             ▼
   ──────────●──────────────  ← 山麓街道（山塊の麓・谷筋を迂回通過）
        門前平坦地（必要時のみ軍営・支援小屋。急斜面は配置禁止）
             │
          河川・橋（bridgeSkewPolicy 準拠）
```

| 要素 | 旧設計（都市骨格の流用） | 新設計（`fort` 専用の城中心構造） |
| --- | --- | --- |
| 地図の中心 `[0, 0]` | 都市ハブ（`node:9`）と巨大な円形ドメインの中心 | **城（主郭の山頂 `castlePoint`）** |
| `site.domain` | 人口から計算した直径 400〜600 m の巨大円 | 城郭＋門前平場＋（存在する場合のみ）麓の最小限の平坦敷地。山肌全体を覆わない |
| 外部街道（`input-road` / `auto-road`） | 円周で止まり、原点 `[0, 0]` へ直線収束（山の斜面を横断） | 山塊の麓（緩斜面・谷筋）を迂回して通過・合流。山の斜面を横断しない |
| 岩体の `access` | 地形生成時に `switchbackLine` を `rock-mass` へ事前刻印 | **事前つづら折り刻印を廃止**。登り口側は自然な尾根（`spur`）のみとし、路盤整形は確定した登城路にのみ後付け |
| 城外軍営・`camp-street` | 残余人口がある限り `site.domain` 内の斜面へ最大 16 本展開 | 勾配 `15%` 以下の門前台地・山麓平坦地のみ。超過分は未配置（`compound-camp-room`） |

---

## 4. モジュール別の詳細設計

### 4.1 敷地（`site.domain`）・道路骨格・土地利用（`editorInput.ts`・`input.ts`・`pipeline.ts`・`landUse.ts`）

1. **都市円盤の生成抑止**:
   - `settlementGroup === "fort"` の独立生成（standalone）および FMG 引き継ぎ（`descriptor` 有り）において、人口に応じた巨大な都市円 `siteDisk([0, 0], cityRadiusMeters)` を「市街地ドメイン」として扱わない。
   - `frame.townExtentMeters`（地図の基準サイズ）は城郭の規模・比高段階（`FortReliefClass`）に応じた山塊と麓の街道が収まる大きさ（例: `800〜1200 m` 程度、既定の `frameScale` 契約は維持）として独立に決める。
2. **山麓街道の配線**:
   - `input-road` は地図外周から原点 `[0, 0]` へ向かうのではなく、城（中心 `[0, 0]`）の山塊を避けた**麓の通過点（山麓ハブ / 谷筋の合流点 `foothillHub`）**へ向けて配線する。
   - `foothillHub` は、城中心 `[0, 0]` から登り口方位（`accessBearing`）側の山麓（岩体の裾野の外側、かつ河川・海を避けた緩斜面）に置く。
   - 複数の `input-road` がある場合は、`rerouteApproachesOnRelief` により山塊の等高線・谷筋に沿って `foothillHub` へ迂回接続させ、山の斜面を横切る `auto-road` を発生させない。
   - `auto-road` の中心ハブ収束（`node:9` `[0, 0]` への放射状接続）は `fort` ではスキップする。
3. **`site.domain` と `landUse` の再定義**:
   - `fort` 生成完了後の `site.domain`（および `urban.domain` / `urban.districts`）は、巨大な円ではなく「城郭区画（`feature:castle`）＋門前平場＋（配置された場合のみ）軍営敷地の最小包絡」とする（あるいは `landUse.ts` で `fort` の `site.domain` を市街地・空き地テクスチャで塗らないよう明示分岐する）。
   - これにより、3D 鳥瞰図で山の斜面に円形の黄色い都市下書きが浮かび上がる現象を完全に解消する。

### 4.2 要害設計図と城中心配置（`strongholdBlueprint.ts`・`strongholdRelief.ts`）

1. **城中心配置（`castlePoint` ≈ `[0, 0]`）**:
   - `buildStrongholdBlueprint` において、`castlePoint` の探索起点を `[0, 0]`（水域と重なる場合のみ、`WATER_CLEARANCE_METERS` を満たす最近傍の陸地へ最小オフセット）とする。
   - 旧設計の「`hub` から `spec.distance[0..1]` だけ離して `covers(castle, access)` を避ける」探索ループを廃止し、代わりに**中心の城からどの方向へ登り口（`accessBearing`）と麓の合流点（`foothillHub`）を下ろすか**を 16 方位から最適選定する。
   - 選定基準:
     - 登り口方位に河川・海を跨がずに降りられる十分な距離（`townHalf` 内の余白）があること。
     - 既存の外部街道（FMG 引き継ぎ時）や谷筋の方向と整合すること。
     - `gateReachable`（段状の城 §8.2）を満たすこと。
2. **山塊（`massif`）の中心整合**:
   - `strongholdRelief.ts` の二層格子（広域・細密格子）の主峰・尾根の中心を `castlePoint`（`[0, 0]` 付近）に揃え、城が地図の中央に堂々とそびえる構図にする。
   - 河川（`through` 等）がある場合は、川が地図中央の城と干渉しないよう、川筋の側方（山麓側）へ流路または `castlePoint` を最小限オフセットし、城壁・登城路の河川横断と `wallWaterViolations` を防ぐ。

### 4.3 `rock-mass.access` のつづら折り切れ込み廃止と実経路連動の路盤整形（`rockMass.ts`・`strongholdBlueprint.ts`・`castle.ts`）

1. **事前つづら折り刻印の廃止**:
   - `strongholdBlueprint.ts` の `access` 配列から、`switchbackLine()` による長い尾（`tail`、今回の `access[2]` 相当）の生成を廃止する。
   - `rock-mass` が地形として持つのは、以下の自然な地形要素のみとする:
     - 最小化した主郭の頂部（`brow`、段状の城 §9.1 のまま）。
     - 周囲の崖面と両側の自然斜面（`faces`）。
     - 登り口方位の自然な尾根（`spur` 的な緩やかな張り出し。人工的な 45° の切土溝やジグザグの段差を持たない）。
     - 必要最小限の門前台地（`gate-plateau`）のみ（急崖に突き刺さる不自然な長方形の箱にならないよう、法面を自然斜面へ馴染ませる）。
2. **実経路確定後の路盤整形（`road-grade` / 切土・盛土土工）**:
   - 登城路（`feature:castle:approach`）は、自然の山肌・尾根の上で `gradedRoute`（勾配上限内の経路探索、必要なら自然なつづら折りを含む）により、いちばん下の城門から `foothillHub`（山麓街道）まで探索・確定する。
   - 経路が確定した後、**実際に `doc.paths["feature:castle:approach"]` として採用されたポリラインに沿ってのみ**、路幅（例: `5〜6 m`）＋緩やかな法面（`slope`）の路盤整形を適用する。
   - つづら折り探索が失敗して別ルートや石段へフォールバックした場合、失敗した候補経路は地形に一切書き込まれないため、**道のない切れ込みが山肌に残ることは絶対に起きない**。
3. **保存互換（`rockMass.ts`）**:
   - 既存の保存データに含まれる `rock-mass.access` の読み込み・評価コード自体は互換性のため残すが、新規生成する `fort` の `rock-mass` にはつづら折り `tail` を出力しない。

### 4.4 人口上限の適合と軍営・支援区画の急斜面除外（`castleChoice.ts`・`compound/fortCompound.ts`・`compound/siting.ts`・`compound/supportHuts.ts`）

1. **`fort` 選択時の人口上限クランプ（FMG の `fort` 人数に適合）**:
   - 現行の独立生成では都市向け既定値 `targetPopulation = 5000` のまま `settlementGroup = "fort"` に切り替えると 5,000 人分の守備兵と都市円が生成されてしまう。
   - `settlementGroup === "fort"` の場合、生成に使用する実効守備兵数（`garrison` / `coreTargetPopulation`）の上限を FMG の `fort` 人口上限（既存の `FORT_MAX_POPULATION = 1000`、時代背景に応じた目安範囲）へ適合・クランプする（FMG 引き継ぎで人口倍率により 1,000 人を超える `fort` が渡された場合も最大 `2,000` 人を上限とする）。
   - これにより、5,000 人の巨大軍営が山腹に溢れ出す異常自体を入口で防ぐ。
2. **急斜面ブロックの除外**:
   - `campLand(doc, gate)` および `layCampStreets` で、地形の勾配（`terrain.heightAt` による局所勾配）を参照し、平均勾配または最大勾配が `CAMP_MAX_GRADE = 0.15`（15%、約 8.5°）を超える斜面領域を軍営・`camp-street` の候補から除外する。
   - これにより、山の急斜面の途中に `compound:camp-street` や兵舎・テントが無理やり張り付く不具合を防ぐ。
3. **配置先の限定**:
   - 城外軍営は、門前台地（`gate-plateau`）および `foothillHub` 周辺の山麓平坦地（街道沿い）のみに配置する。
   - 収容上限を超えた分は急斜面へ溢れさせず、既存の診断 `compound-camp-room`（未配置計上）で安全に打ち切る。
4. **支援区画（`compound-support`）のポリゴン**:
   - `compoundSupportDistrict(doc)` が巨大な円形 `site.domain[0]` をそのまま返す挙動を改め、`fort` では実際に使用した城郭＋門前・山麓軍営の領域のみを返す（あるいは城外施設が 0 件なら空にする）。

---

## 5. 段状の城（`ce-meshless-fort-stepped-castle.md`）との関係

| 項目 | 整合の取り方 |
| --- | --- |
| 主郭・副背骨・段の生成（P1〜P4b） | 城が地図中心 `[0, 0]` 付近に移るだけで、`CastleTier`・`CastleSpine`・副背骨（`flank-1` / `flank-2`）・`platform` 土工の仕組みはそのまま機能する。むしろ地図の端で背骨や尾が切れる問題（§8）が大幅に軽減される |
| 主背骨の参照元 | 旧 `castle.ts` は `rock.access` の線を主背骨 `baseSpine` の入力にしていた（`castle.ts` L517）。新設計では `rock.access` のつづら折り尾を廃止するため、主背骨は「主郭中心 → `accessBearing` 方向の自然斜面（門前台地・`foothillHub` 方向）」から直接生成する |
| P5（3D/2D 描画仕上げ）との順序 | 本再設計（R0〜R5）で「城中心・円形都市下書き廃止・つづら折り切れ込み廃止」を先に完了させることで、P5 の 3D 目視確認を正しい山城の風景で行える |

---

## 6. 計測指標と合格基準

既存の `fortReliefH6Audit.cli.test.ts` および再現ケース（`7o2luz` 相当）に以下の指標を追加し、定量的に改善を検証する。

| 指標 | 識別子（新設） | 合格基準 |
| --- | --- | --- |
| 城の地図中心からの距離 | `castleCenterOffsetMeters` | 水域干渉の無いケースで `<= 80 m`（水域回避時でも最小オフセット） |
| 未接続の `rock-mass.access` 残存数 | `orphanAccessLegs` | **0 件**（新規生成で `access` つづら折り尾を刻まない） |
| 急斜面（> 18%）を横断する非登城路 | `steepNonApproachRoads` | **0 本**（`auto-road` / `compound:camp-street` が山腹を横切らない） |
| 急斜面（> 15%）上の城外軍営建物 | `steepCampBuildings` | **0 棟** |
| 円形都市ドメインの残存 | `hasCircularTownDraft` | `false`（`fort` で人口比例の巨大円盤ドメインを持たない） |
| 既存基準の維持 | `castleOffRock`, `wallWaterViolations`, `fortApproach` 違反, 文書検証違反 | すべて **0 件**、`multiBranchRate`・`summitAreaShare` 維持 |

---

## 7. 実装計画（Phase R0〜R5）

| 段階 | 内容 | 主な対象ファイル | 完了の基準 |
| --- | --- | --- | --- |
| **R0** | 再現テスト固定と計測指標追加 | `fortReliefH6Audit.cli.test.ts`、単体テスト追加 | `7o2luz` 相当ケースの再現と §6 の 5 指標のベースライン取得 |
| **R1** | `rock-mass.access` の事前つづら折り切れ込み廃止＋確定登城路への後付け路盤整形 | `strongholdBlueprint.ts`、`strongholdRelief.ts`、`rockMass.ts`、`castle.ts` | `orphanAccessLegs === 0`。南斜面の不自然な切れ込みが完全に消える。`castleOffRock === 0` 維持 |
| **R2** | 城中心配置への移行と山麓街道の迂回・合流 | `strongholdBlueprint.ts`、`strongholdRelief.ts`、`editorInput.ts`、`castle.ts` | 水域非干渉時に `castleCenterOffsetMeters <= 80 m`。街道が山の斜面を横切らず麓を通過して登城路と結ばれる |
| **R3** | `fort` の円形都市ドメイン（`site.domain` / `compound-support` / `landUse`）・原点収束 `auto-road` の廃止 | `editorInput.ts`、`input.ts`、`pipeline.ts`、`landUse.ts`、`supportHuts.ts` | `hasCircularTownDraft === false`、`steepNonApproachRoads === 0`。3D 鳥瞰図から円形の都市下書きが消える |
| **R4** | `fort` 人口上限の FMG 適合（`FORT_MAX_POPULATION`）と軍営・`camp-street` の急斜面禁止・平坦地限定 | `editorInput.ts`、`castleChoice.ts`、`fortCompound.ts`、`siting.ts` | `fort` 選択時に人口が FMG の `fort` 上限へ適合し、`steepCampBuildings === 0`。急斜面に小道・兵舎が張り付かない |
| **R5** | 総合検証・3D 目視確認と段状の城 P5 への合流 | 監査一式、`fortApproachAudit.cli.test.ts`、`docs/plan/ce-meshless-fort-stepped-castle.md` | §6 の全基準合格、3D 鳥瞰図で城中心の自然な山城を確認後、段状の城 P5 へ移行 |

---

## 8. 確定した設計判断（2026-12-16）

判断 1〜3 はすべて推奨案 **A**、判断 4 は FMG の `fort` 人口上限適合で確定した。

| # | 判断事項 | 確定した案 | 採らなかった案 |
| --- | --- | --- | --- |
| 1 | `fort` 時の外部街道（`input-road`）の扱い | **A**: 山塊の麓（谷筋・緩斜面）に設けた山麓合流点（`foothillHub`）で街道同士を迂回・合流させ、そこから登城路 1 本を城門へ伸ばす | B: 外部街道を 1 本だけ直接登城路の起点にし、他の街道は引かない |
| 2 | `fort` の `site.domain` の扱い | **A**: `site.domain` 自体を城郭＋門前平場＋（存在時のみ）山麓軍営の最小領域へ縮小し、周囲は自然の山肌・森林・草原とする | B: `site.domain` は内部計算用の円のまま残し、`landUse` と道路生成側だけ `fort` 分岐で無視する |
| 3 | 段状の城（`ce-meshless-fort-stepped-castle.md`）P5 との実施順 | **A**: 本設計の R0〜R5 を先に完了してから、段状の城の P5（3D/2D 描画仕上げ）へ進む | B: R1（つづら折り切れ込み削除）だけ先行し、P5 と並行して R2〜R4 を進める |
| 4 | `fort` の人口上限の扱い | **確定**: `settlementGroup === "fort"` の時は上限を FMG の `fort` 人口上限（`FORT_MAX_POPULATION = 1000`、FMG 倍率拡張時でも最大 `2000`）に自動で合わせる。城内収容を基本とし、城外軍営も門前・山麓の平坦地のみに限定し急斜面へ溢れさせない | B: 人口に合わせて城郭や門前平場を強制拡大する |

---

## 9. 理想の山城との照合と追加の段階 N1〜N5（2026-12-17）

### 9.1 理想像

| 型 | 実例 | 地形と城の関係 |
| --- | --- | --- |
| 起伏に合わせて城の部品が上下に散らばる | モン・サン＝ミシェル修道院（フランス）、ホッホオスターヴィッツ城・ホーエンヴェルフェン城（オーストリア） | 頂の丸い岩山。頂に主郭、斜面の岩棚ごとに建物・門・小郭が高さを変えて載り、登城路が山を巻いて門を次々にくぐる |
| 崖下に城下町を見下ろす | グアイタの塔（サンマリノ） | 片側が絶壁の稜線上に塔、崖下に町。本書 §1.2 のとおり `city` の一類型として扱い、`fort` の範囲外とする |

### 9.2 設計書の妥当性

- 本書（R0〜R5）は、都市の下書き・つづら折りの切れ込み・急斜面の軍営という**不要物を取り除く**設計であり、理想像に対して妥当である。ただし理想像の核である「山の形」と「部品の散らばり」は本書の範囲外で、段状の城（[ce-meshless-fort-stepped-castle.md](./ce-meshless-fort-stepped-castle.md) §1.4・§9.1）に任されている。
- 段状の城 §9.1 は「メサ以外は頂を平らにせず、両側の斜面に段を載せる」と定めるが、岩体（`rock-mass`）の形の作り方は「崖縁（`brow`）を小さくする」ことしか定めていなかった。崖縁の外は一様な勾配の面（`faces`）で落ちるため、崖縁を小さくしても**平らな頂と 70〜83° の一枚壁の柱**（高さ 200 m 超）になり、理想の「頂の丸い岩山」にはならない。
- 城は 1 本の城壁（`steppedCastleCurtain`）で囲める連続した段の集まりに限られる。このため部品は頂から 1 本の帯として下るだけで、ホッホオスターヴィッツ城のように門・小郭が登城路沿いに離れて立つ形は作れない。

### 9.3 実装の状態（2026-12-17、`feature/stepped-casle-by-gemini`）

`summit-crag`・`spur-fort`・`crag-and-tail`・`ridge-crest` の独立生成を 3D で確かめた結果。

| 項目 | 状態 |
| --- | --- |
| R1〜R3（つづら折り尾の廃止・城中心・円形下書き廃止） | 実装済み。`fortSiteRedesign.test.ts` は通る |
| 頂の形 | 平らな頂と一枚壁の柱（`summit-crag` 山岳で比高 309 m、崖縁から 50 m で 216 m 落ちる） |
| 両斜面の段（副背骨 `flank-1` / `flank-2`） | 計画（`planCastleTiers`）では作られるが、選ばれる敷地は主背骨だけの帯になる。仮の敷地（`site.domain`）が登城側にしか無く、その内側の敷地に加点（+1.5）されていたため |
| 門前台地（`gate-plateau`） | 麓の手前に四角い台地が残る（[生成過程](../ce-meshless-fort-generation-process.md) §5.2 の論点のまま）。N2 で廃止（§9.6） |
| 段の間の通り道 | 離れた段（間に隙間がある段）には石段が無い。`steppedCastle.test.ts` の石段の数の検査は変更前から失敗している |

### 9.4 追加の段階

| 段階 | 内容 | 状態 |
| --- | --- | --- |
| **N1** | 岩山の形: 崖縁の外に丸い頂（`rock-mass.crown`）を足し、崖を岩の帯と岩棚（`cliff.bandMeters`・`ledgeRunMeters`）に分ける。地形の性格を決める崖（断崖縁の崖、海・川に面する崖、`cuesta-crest` の急崖、`mesa`・`pinnacle`）は一枚壁のまま。段の敷地選びで、両斜面に段を持つ敷地を優先する | 2026-12-17 実施 |
| N2 | 門前台地（`gate-plateau`）の廃止。登城路の路盤整形（`road-grade`）と最下段の門郭で置き換える | 2026-12-17 実施（§9.6） |
| N3 | 離れた段をつなぐ通り道（段状の城 §7 の `corridor`）。翼壁で囲む石段・坂を段の間に作る | 2026-12-18 実施（§9.8） |
| N4 | 散らばった城: 頂の主郭と、登城路沿いの門・小郭・塔を別々の囲いとして置き、登城路が順にくぐる（ホッホオスターヴィッツ型）。1 本の城壁で全体を囲む制約を外す | 2026-12-18 実施（[ce-meshless-fort-scattered-castle.md](./ce-meshless-fort-scattered-castle.md) §11〜§15、[記録](../analytics/ce-meshless-fort-scattered-castle-n4-4-20261218.md)） |
| N5 | 3D の描き分け: 急な面を岩の色で塗り、岩の帯の縁を細かい網目で描く | 未着手 |

N1 の値:

| 値 | 丘 | 高地 | 山岳 |
| --- | --- | --- | --- |
| 岩の帯の高さ（`CLIFF_BAND_METERS`） | 14 m | 26 m | 38 m |
| 岩棚の幅（`CLIFF_LEDGE_RUN_METERS`） | 6 m | 9 m | 12 m |

- 帯の高さは外周に沿って 0.6〜1.4 倍、岩棚の幅は 0.25〜1.5 倍に変わる（波長 45 m）。岩棚の勾配は 20°。
- 丸い頂は比高の 10%（3〜24 m）を、端の勾配が 32° になる長さで落ちる。`mesa`・`pinnacle`・`lowland-moated` には付けない。
- `summit-crag` 山岳の 1 枚の崖（60° 以上が続く落差）の最大は 80 m 以上から 25〜80 m になる。`escarpment-edge` は 80 m 以上のまま（`strongholdRelief.test.ts`）。

### 9.5 川谷が岩山を削る不具合の修正（2026-12-17）

- 症状: `river-bend` などで川が岩体（`rock-mass`）の裾をかすめると、城の段の床が麓近くの高さで計画され、3D では山の上半分が削られて城の建物が宙に浮いた（`temp/001.debug/1216/ce-vector-20261217-223516.json`、seed `933va1`。岩体の頂 140.7 m に対し、段の床 9〜23 m、最終の地面 2〜4 m）。
- 原因: [生成過程](../ce-meshless-fort-generation-process.md) §2 [6]・§3 のとおり、川谷（`riverCorridor`）が岩体と土工を合成した後の地面を削っていた。岩体の裾が川の上に掛かると川床の深さ（`deepest`）が大きくなり、1:6 の谷の斜面（`bank.runMeters = deepest × 6`）が岩体全体を川の方へ引き下げていた。
- 修正（`vectorTerrain` の `buildTerrain`）: 岩体のある文書では、合成の順を「柔らかい地面 → 川谷 → 岩体（`max`）→ 川の幅から 6 m の峡谷（`ROCK_GORGE_RUN_METERS`）→ 土工 → 海岸」に改めた。川床も岩体を除いた地面から決める。岩体の無い文書の地面は変わらない。
- 修正前に保存した地図は、段の床が低い高さで保存されているため、生成し直す必要がある。
- 再発防止: `fortSiteRedesign.test.ts` に seed `933va1` の `river-bend` を足し、段の床が地面の高さと一致することを確かめる。

### 9.6 N2 門前台地の廃止（2026-12-17）

- 変更（`strongholdBlueprint.ts` の `buildStrongholdBlueprint`）: 岩体（`rock-mass`）の段丘（`terraces`）に門前台地（`gate-plateau`）を出さない。段丘は多郭（`multiWard`）の外郭（`lower-ward`）だけになる。`StrongholdTerrace.role` は `"lower-ward"` だけにした。
- 登り口側の地形は岩体の自然な斜面（`faces` の `steep` / `slope`）のままとし、登城路（`feature:castle:approach`）は確定した線にだけ路盤整形（`road-grade`、`gradeCastleApproach`）を掛ける。段状の城では最下段の門郭（`gate-ward`）の先端に城門が開く（`lowestTierEnd`、変更なし）。
- 段階ごとの「頂から城門までの落差」は残し、名を `FortReliefClassSpec.plateauDrop` から `gateDrop` に改めた（丘 0 m、高地 10〜30 m、山岳 20〜60 m）。台地は作らず、`gateReachable` で最下段の城門の位置を見積もるのにだけ使う。乱数の引く順は変えていないので、城の位置と登り口の方位は N2 の前と同じ所を選ぶ。
- 保存互換: N2 の前に保存した地図の岩体は門前台地を段丘として持ったまま読み込み・評価される（`rockMass.ts` は変更なし）。
- 再発防止: `strongholdRelief.test.ts` で、`crag-and-tail` 高地・多郭の段丘が `["lower-ward"]` だけであることを確かめる。

N2 の前後の比較（独立生成 9 枚。`orphanAccessLegs`・`hasCircularTownDraft`・文書検証・`wallWaterViolations` は全件で 0 / `false` のまま）:

| seed・地形 | 段の数 | 登城路の長さ | 登城路の最大勾配 | 変化 |
| --- | --- | --- | --- | --- |
| `7o2luz` `spur-fort` 高地（人口 5,000、段無し） | 0 → 0 | 318 → 1,183 m | 52 → 71% | 台地の緩い法面が無くなり、つづら折りが長くなった。城外軍営の急斜面の建物（`steepCampBuildings`）が 17 → 35 棟（R4 の急斜面禁止が未実装のため） |
| `h6-standalone-spur-fort-0` 高地 | 7 → 6 | 467 → 272 m | 68 → 24% | 改善 |
| `h6-standalone-summit-crag-0` 山岳 | 9 → 9 | 322 → 298 m | 118 → 70% | 改善 |
| `h6-standalone-crag-and-tail-0` 高地 | 7 → 7 | 933 → 479 m | 53 → 81% | 途中に短い急区間 |
| `n2-a` `ridge-crest` 山岳（段無し） | 0 → 0 | 421 → 786 m | 65 → 60% | つづら折りが長くなった |
| `n2-b` `summit-crag` 高地 | 7 → 7 | 745 → 762 m | 55 → 103% | 城門の先 20〜30 m で急に落ちる |
| `n2-c` `spur-fort` 山岳（段無し） | 0 → 0 | 439 → 810 m | 68 → 80% | つづら折りが長くなった |
| `n2-d` `pinnacle` 高地（段無し） | 0 → 0 | 337 → 298 m | 76 → 27% | 改善 |
| `933va1` `river-bend` 高地 | 6 → 6 | 576 → 243 m | 63 → 240% | 城門の先 20〜35 m で 26 m 落ちる |

残った問題（次の作業）:

- **城門の前の段差**（§9.7 で修正）: `933va1` と `n2-b` では、最下段の門郭が 32° の自然斜面に盛土で載り、谷側の先端に開いた城門の前で地面が急に落ちる。城門前の平場（`feature:castle:approach-platform`）が城門の高さ（`castleCurtainBaseLevel`）の盛土になり、その法面（`runMeters` 4〜14 m）が 20 m を超える落差を受け持つためである。N2 の前は門前台地がこの落差を隠していた（台地の方が門郭より高く、道は一度登ってから下りていた）。直し方の候補は、城門を等高線沿いの側面に開いて登城路を斜面に沿って出す、城門前の平場を地面より大きく盛らない、のいずれか。
- 段の無い城（人口が多い・`ridge-crest` など）の登城路の延長と、城外軍営の急斜面への展開は R4（軍営の急斜面禁止）で扱う。

### 9.7 城門の前の段差の修正（2026-12-17）

§9.6 の「城門の前の段差」に、挙げた 2 つの直し方を両方入れた。

1. **登城路を斜面に沿って出す**（`castle.ts` の `strongholdAscentRoute`）: 岩体の自然な斜面を下る登城路（`way.natural`）で、城門の直進区間（城門の構えが求める長さ）が 25%（`ASCENT_STRAIGHT_MAX_FALL`）より急に落ちる時は、直進を城壁の外 4 m（`ASCENT_GATE_CLEAR_METERS`）で止める。その先は勾配付きの経路探索（`gradedRoute`）が等高線に沿って向きを選ぶ。落ちない地面では直進の長さを変えない。
2. **城門前の平場を盛り過ぎない**（`fortApproach.ts` の `buildFortApproachPlatform`）: 平場（`feature:castle:approach-platform`）の地面（`groundAt`）を渡すと、高架橋・外枡形の無い城門前では、平場が地面より 3 m（`APPROACH_PLATFORM_MAX_FILL_METERS`）を超えて盛られないよう城門側へ縮める。縮めても超える時は平場を置かない。
3. **城門から下る路盤の盛土**（`castle.ts` の `gradeCastleApproach`）: 1 と 2 だけでは、盛土の門郭の床（擁壁の高さまで地面より高い）と城壁の外の地面との落差が城門の前に残った。このため、路盤整形（`road-grade`）の高さを、城門の高さから 30%（`APPROACH_GATE_DESCENT_GRADE`）で下る線より下げないようにした。道そのものが 30% より急に下る所では、盛土が 10 m（`APPROACH_GATE_MAX_FILL_METERS`、擁壁の高さ）を超えない最も緩い勾配に上げる。城門から 60 m は 2 m おきに路盤の線を取り、曲がり角で路盤の端が盛土から外れないようにした。
   - 路盤整形に `maxFillMeters`（任意、0〜15 m）を足した。路盤が地面より高くなってよい量で、無い時は従来どおり 1.5 m。文書検証（`validation/environment.ts`）も対応した。

結果（独立生成 12 枚、城門から 60 m の最大勾配 / 登城路全体の最大勾配）:

| seed・地形 | §9.6（N2 のみ） | 修正後 |
| --- | --- | --- |
| `933va1` `river-bend` 高地 | 240% / 240% | 30% / 66% |
| `n2-b` `summit-crag` 高地 | 103% / 103% | 44% / 61% |
| `n2-e` `spur-fort` 高地 | 89% / 89% | 43% / 57% |
| `h6-standalone-summit-crag-0` 山岳 | 66% / 70% | 50% / 67% |
| `h6-standalone-crag-and-tail-0` 高地 | 22% / 81% | 30% / 81% |
| そのほか 7 枚 | 0〜22% / 24〜89% | 0〜34% / 24〜84% |

- 文書検証・`wallWaterViolations`・城門アプローチ整合（`verifyFortApproach`）の違反は全件 0 のまま。
- 再発防止: `fortSiteRedesign.test.ts` の seed `933va1` で、城門から 60 m の登城路の勾配が 50% 未満であることを確かめる。

### 9.8 N3 離れた段をつなぐ通り道（2026-12-18）

#### 入れたもの（`castleTierPlan.ts`・`castle.ts`）

- **通路（`castleTierCorridor` / `castleTierCorridors`）**: 離れた 2 つの段（間が `TIER_APART_METERS` = 1 m 以上）を、両方の外形の最も近い 2 点を結ぶ幅 6 m の帯でつなぐ。帯は両方の段へ 1.5 m 入り込む。値は `TIER_CORRIDOR`（内のり半幅 3 m、勾配 70% まで、長さ 60 m まで）。
  - 保存した段は親の段（`parentN`）を持たないので、通路は段の外形と高さだけから求める。計画の時も読み込んだ時も同じ通路になる。上の段は、接する段があればそれ、無ければ最も近い高い段とする（`castleTierParent` の代わりの規則も同じにした）。
- **段の計画（`planCastleTiers`）**: 生成でも通路を使うようにした（`corridors: false` を外した）。通路が登る高さは、背骨の上の通路の長さの 70% までで、60 m を超える通路と水を越える通路は作らない。副背骨（`flank-1` / `flank-2`）は従来どおり通路を作らず、床の取れない所で止める。
- **城壁（`steppedCastleCurtain`）**: 外周の城壁は、段の床と通路の帯を合わせた形を回る。通路に沿う区間が翼壁になる。通路がほかの段の床に掛かる時は、その段の組み合わせを使わない。区画（`site`）も通路の帯の分だけ広げる。
- **床の高さ（`castleTierLevelAt`）**: 通路の上では、下の段から上の段へ 3 m（`TIER_CORRIDOR.wallStepMeters`）ごとに上がる段々の高さを返す。翼壁は 3 m ごとに段違いになる（傾斜の城壁 `pointBaseMeters` は P5）。
- **石段（`castleTierWorks`）**: 通路ごとに、下の段の縁から上の段の縁までの石段を 1 本足す。3D は既存の石段の部品（`KitBridge` の `kind: "stair"`）で描く。

#### 一緒に直した不具合

- **接する段の境の読み落とし（`castleTierBoundary`）**: 下の段の角が上の段の外形の上に無いと、2 つの段が辺の途中で接していても「接していない」と判定していた。このため石段が欠け、`steppedCastle.test.ts` の石段の数の検査（段の数 − 1 本以上）が N2 の前から失敗していた。外形を 0.5 m ごとに読んで境を探すようにした。同じ 2 つの外形の結果は覚えておく。
- **石段を置く境の選び方**: 下の段が複数の高い段と接する時は、石段の幅（3 m + 0.5 m）が取れる境を持つ最も低い段を親にする。
- **段状の敷地が平らな敷地に負けていた（`reserveVectorCastle`）**: N1 で、仮の敷地（`site.domain`）の内側の加点（+1.5）を段の無い敷地だけにした。このため、背骨 1 本だけの段状の敷地が、仮の敷地の内側の平らな敷地に負けていた。段状の敷地は常にこの加点を受けるようにした。通路でつなぐ段は背骨 1 本の急斜面に出るので、この修正が無いと通路は生成結果にほとんど現れない。
- **建物の重なり判定の高速化（`convexOverlap`）**: 上の修正で人口 5,000 の砦（`fort-b`）が段状になり、生成が 0.9 秒から 2.3 秒に延びた（`fortCompound.test.ts` の 3 秒の上限に近い）。外接矩形が離れた組を先に除くようにして 1.8 秒にした。判定の結果は変わらない。

#### 結果（独立生成 30 枚）

| 項目 | N3 の前 | N3 の後 |
| --- | --- | --- |
| 段状の城 | 20 枚 | 29 枚（`7o2luz` 人口 5,000 だけが平らな城） |
| 通路を持つ城 | 0 枚 | 5 枚（登る高さ 3.6〜5.1 m、長さ 8〜30 m） |
| 石段が欠けた段の境（§9.7 の 12 枚で数えた） | 6 枚で各 1 か所 | 0 |
| 文書検証・`wallWaterViolations`・城門アプローチの違反 | 0 | 0 |

- 平らな城から段状の城に変わった 10 枚のうち、`n3-10`（`pinnacle` 山岳）は城門の前 60 m に 106% の急な区間がある。§9.7 の城門前の盛土で直らない形で、別に調べる。
- 通路が登る高さは今のところ 5 m 程度までで、ホッホオスターヴィッツ城のような 10〜40 m を登る通路は出ていない。段の計画は、床が取れる所では段を接して置き、取れない時だけ通路にするためである。門・小郭を登城路沿いに離して置く形は N4 で扱う。
- 人口 5,000 の砦 `fort-b` は段状になり、守備兵 5,017 人を城内に収めて城外軍営を置かなくなった。`fortCompound.test.ts` の検査を「城外軍営がある、または城内に全員が入る」に改めた。
- 再発防止: `castleTierPlan.test.ts` に、保存した段から通路を読み直すこと（勾配・石段・段々の床の高さ）と、辺の途中で接する段の境を見つけることの検査を足した。

