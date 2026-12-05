# 技術ツリーの表示と誤った知識の設計

## 状態

**設計のみ・未実装（2026-12-06）。**

二つのことを扱う。

1. 技術グラフ（[technologyDefinitions.ts](/src/generators/technologyDefinitions.ts)）を、マインドマップのような階層の図で見られるようにする。火薬・冶金の技術から銃が取れるようになる、というつながりを図の上で見せる。
2. 「当時は正しいと信じられたが誤っていた知識」を技術グラフに足す。最初の対象は医療で、四体液説・瀉血・水銀による梅毒治療・瘴気説である。

関連設計:

- [技術発展・発見ロードマップ](./technology-development-roadmap.md) — 技術の段階と時代の帯
- [化学・医学の知識・技術蓄積プロセス設計](./chemistry-medicine-knowledge-accumulation.md) — 医療ノード、`burg.medicalCare`、Characters への医療補正（§8.1）
- [技術の維持と退行](./technology-maintenance-regression.md) — 「段階は下げない」という不変条件。本設計もこれを守る
- [辰砂・水銀チェーンの縦切り実装計画](./cinnabar-mercury-vertical-slice.md) — `Cinnabar` / `Mercury` / `MercuryPlant.contamination`
- [キャラクター健康・疾病システム設計](./characters/character-health-and-disease.md) — 病気の一覧（`AFFLICTION_CATALOG`）
- [技術グラフの欠落中間ノード監査](./technology-graph-missing-intermediates.md)

---

## 1. 要約

- **配置（レイアウト）は差し替えられる層に分け、ライブラリを使うかは Phase 0 で実際のグラフに当てて決める。** 技術グラフは、親を複数持つノードが7割あり、時代を2つ以上またぐ線が3割ある密な有向グラフ（DAG）である（§2）。既存の系統図（[hierarchy-tree.ts](/src/controllers/hierarchy-tree.ts)）が使う `d3.tree` は、そのままでは使えない。描画とズームは既存の `d3` で行い、ノードの位置と線の経由点を返す配置の関数だけを、自前の実装と DAG 用のライブラリ（第一候補 `@dagrejs/dagre`）で比べる（§3.2、§3.4）。
- **「何が取れるか」は、既にある解禁の条件から集めて表示する。** 技術の定義に同じことを書き写さない。集める先は、Good の `requiredTechnology` と、軍の兵科の `requiresTechnology` である（§4）。
- **誤った知識は、普通の技術と同じ評価器で広まる。** 評価器の中からは、誤りか正しいかは区別できない。違いは二つだけである。一つは、採用すると実際には害が出ること。もう一つは、置き換える知識（`supersededBy`）が採用されると、実践が少しずつ廃れることである（§5）。
- **段階は下げない。** 廃れても `adopted` / `diffused` の記録は残す。効果の強さだけを「実践の割合」で弱める。[技術の維持と退行](./technology-maintenance-regression.md) の「知識そのものは忘れない」と同じ考え方である（§5.3）。
- **害は既存の入口から入れる。** キャラクターの回復と悪化の補正（`medicalCareScales`、悪化の補正を感染の補正から分ける）、新しい病気の梅毒（`greatPox`）、水銀中毒による健康の低下と死亡のリスクである。Characters は host も Economy も import せず、host が国（`pack.states`）に書いた実践の割合を読む（§6）。
- 最初の4ノード: 四体液説（`humoralTheory`）、瀉血（`therapeuticBloodletting`）、水銀療法（`mercurialTherapy`）、瘴気説（`miasmaTheory`）。これらを置き換える知識として3ノードを足す: 数量的臨床観察（`numericalClinicalMethod`）、細菌説（`germTheory`）、ヒ素系化学療法（`arsenicalChemotherapy`）（§7）。

---

## 2. 現状

| 項目 | 現状 |
| --- | --- |
| 図のライブラリ | `d3` v7.9（[package.json](/package.json)）。`d3.tree` / `d3.stratify` は文化・宗教の系統図（[hierarchy-tree.ts](/src/controllers/hierarchy-tree.ts)、`HierarchyTreeDialog`）で使っている。主たる親1本を木にし、`origins[1..]` を補助線（`secondaryLinks`）で描く。`d3.treemap` / `d3.pack` は統計図で使っている。DAG専用のライブラリ（`d3-dag` など）は無い |
| 技術グラフの形（2026-12-06 の実測） | 92ノード、前提の線169本。親を複数持つノード64（70%、最大4）。同じ時代の中の線72本（43%）。時代を2つ以上またぐ線53本（31%、最大7）。1つのノードから出る線の最大は10（`recordReplication`）。本設計の7ノードを足すと99ノード・178本と、置き換えの線4本になる |
| 技術の表示 | 技術概要ダイアログ（[TechnologyOverviewDialog.tsx](/src/ui/dialogs/TechnologyOverviewDialog.tsx)、`technologyOverview`）。国ごとの段階を表で見せる。前提のつながりは図にしていない |
| 技術の型 | [technologyTypes.ts](/src/generators/technologyTypes.ts) の `TechnologyDefinition`（`prerequisites`、`era`、`known` / `demonstrated` / `adopted` の閾値、`startStage`、`worldGates`）と `TechnologyProgress`（`stage`、`diffusion`） |
| 評価器 | [technologyProgress.ts](/src/generators/technologyProgress.ts) の `settleTechnologyAnnual()` → `advanceStage()`。段階は上げるだけで下げない |
| 火薬から銃 | `highTempFurnace` → `blackPowder` → `cornedPowder` / `cannonFoundry` → `massFirearms`（`worldGates: ["gunpowderWorld"]`）。[military-generator.ts](/src/generators/military-generator.ts) で、銃兵が `massFirearms ≥ demonstrated`、砲兵が `cannonFoundry ≥ known` を条件にしている。技術の側からはこのつながりが見えない |
| 医療ノード | `apothecaryCompounding` → `surgicalAnatomy` / `hospitalMedicine` → `earlyPublicHealth`（時代1・4）。どれも「正しい」知識として扱っている |
| 医療の効果 | `burg.medicalCare`（0〜100、既定50）→ `medicalCareScales()` が回復を `0.7 + 0.6·care`、感染と悪化を `1.25 − 0.5·care` 倍にする |
| 病気 | `AfflictionKind = fever / flux / pox / plague / wasting / cholera`。梅毒は無い（`pox` は発疹病の総称で、致死率が低い） |
| 水銀 | `Mercury` は時代6の `cinnabarRoastingAndMercuryRecovery` と水銀プラント（`MercuryPlants`）だけが作る。`Cinnabar` は鉱石で、技術の条件は無い。`cinnabarAccess` というシグナルがある |

---

## 3. 技術ツリーの表示

### 3.1 ダイアログ

新しいダイアログ「技術ツリー」（`technologyTree`）を作る。技術概要ダイアログの行と、ツールタブから開く。表の技術概要は残す。ツリーは「つながり」を、表は「国どうしの比較」を見るためのものである。

| 要素 | 内容 |
| --- | --- |
| 国の選択 | 段階の色分けに使う国。初期値は技術概要で選んでいた国 |
| 表示の切り替え | 全体図 / 焦点図 |
| 絞り込み | 分野（農業・冶金・火薬・航海・化学・医療・蒸気・電気・石油・宇宙）、時代、「誤った知識だけ」 |
| ノード | 名前、段階の色（`locked` 灰、`known` 薄い色、`demonstrated` 中間、`adopted` / `diffused` 濃い色）。誤った知識は破線の枠にする。廃れた知識は取り消し線と「廃れた（年）」を付ける |
| 線 | 前提は実線。置き換えは赤の破線の矢印（置き換える知識 → 誤った知識）。取れるもの（§4）は、ノードの右に小さな札で並べる |
| ツールチップ | 閾値の不足（既存の `explainTechnologyGate()` の行）、取れるもの、誤った知識なら「実践の割合」と「置き換える知識」 |

分野は、技術の定義に `domain` を足して持たせる（§8.1）。今は `era` しか無いので、絞り込みのために要る。

### 3.2 全体図（時代を列にした段組み）

- x は `era`（0〜8）の列。同じ時代の中の線が43%あるので、時代の列の中を前提の深さで小さな列に分ける。
- 分野は y の帯に固定しない。分野をまたぐ線が多い（`recordReplication` から10本など）ので、帯に固定すると帯を縦に横切る線が増える。分野はノードの色で見せ、絞り込み（§3.1）で減らす。
- 時代を2つ以上またぐ線（31%）は、間の列に経由点を置いて、ほかのノードの枠の上を通らないようにする。Sugiyama の方式の「ダミーノード」である。
- 描画とズームは d3（`d3.zoom`、`d3.line` で経由点を結ぶ曲線）。約100ノードなので SVG で足りる。

配置の関数の型（純粋な関数。DOM に依存させずにテストする）:

```ts
interface TechLayoutInput {
  nodes: { id: string; era: number; width: number; height: number }[];
  edges: { source: string; target: string }[]; // prerequisites only
}
interface TechLayoutResult {
  nodes: { id: string; x: number; y: number; width: number; height: number }[];
  edges: { source: string; target: string; points: { x: number; y: number }[] }[];
}
type TechLayoutEngine = (input: TechLayoutInput) => TechLayoutResult;
```

- ノードの大きさ（`width` / `height`）は、名前の長さと右に並ぶ解禁の札の数から、描く側が先に測って渡す。
- 置き換えの線（`supersededBy`）は、時代の新しい技術から古い技術へ向かう逆向きの線である。配置の計算には入れない。配置の後に、別の層へ曲線で重ねて描く。
- 配置の関数は、全体図と焦点図で同じものを使う。描く側は `TechLayoutResult` だけを読むので、配置の関数を差し替えても描く側は変わらない。

### 3.3 焦点図（マインドマップ）

- ノードを1つ選ぶと、その前提をたどった祖先と、後続をたどった子孫だけを抜き出した部分のグラフを作る。これを全体図と同じ配置の関数で並べる。選んだノードが真ん中の列に来る。
- 親が複数あるので、左へたどると同じ祖先（`recordReplication`・`basicMetallurgy` など）に何本もの枝から着く。`d3.tree` で木にすると、祖先を複製して描くか、長い補助線を引くことになる。そのため `d3.tree` は使わない。部分のグラフも DAG のまま並べ、祖先は1つだけ描く。
- 前提が多い技術（例: `massFirearms` の前提は `cornedPowder`・`cannonFoundry`・`commercialFinance`）では、深さの既定を左右とも3段にし、「もっと見る」で広げる。

例として、`massFirearms` を選んだ時の焦点図:

```text
highTempFurnace ─┬─ blackPowder ─┬─ cornedPowder ──┐
recordReplication┘               └─ cannonFoundry ─┼─ massFirearms ─┬─ [兵科] 銃兵（demonstrated から）
                                   commercialFinance┘                 └─ （後続の技術）
```

### 3.4 配置をライブラリにするかの決め方（Phase 0 の最初に行う）

自前の実装は、§3.2 の段組みと経由点、交差を減らす並べ替えを全部書くことになる。これは DAG 用のライブラリが既にしていることである。そこで、Phase 0 の最初に、同じ `TechLayoutEngine` の型で2つを作り、今の99ノードで比べる。

| 候補 | 特徴 |
| --- | --- |
| 自前（重心法） | 依存を足さない。経由点と交差の削減を自分で書いて保守する |
| `@dagrejs/dagre` | Sugiyama の方式の段組み、経由点、ノードの大きさを考えた配置を持つ。小さい。第一候補 |
| `elkjs` | 配置の質と細かい設定は最もよい。大きく、Web Worker で動かす前提 |
| `d3-dag` | d3 と書き方が近い。版ごとの API の変わり方を確かめる必要がある |

比べる目安（実際のグラフで測る）:

1. 線が、ほかのノードの枠の上を通らないこと（0本）。
2. 線の交差の数。
3. `massFirearms` などの焦点図が、ひと目で読めること（スクリーンショットで確かめる）。
4. 配置にかかる時間（99ノードで、ダイアログを開いた時に待たせないこと）。
5. 足す依存の大きさと、PWA のオフラインのキャッシュへの影響。

自前が 1 を満たし、2 と 3 でライブラリと大きく変わらなければ、自前にする。そうでなければライブラリを足す。どちらを選んでも、描く側と `TechLayoutResult` は変えない。

---

## 4. 「何が取れるか」の集め方

解禁の条件は今、コードの中の3か所にある。技術の定義に `unlocks` として書き写すと、二重に持つことになり、ずれる。そこで、表示の時に集める。

| 出どころ | 取れるもの | 集め方 |
| --- | --- | --- |
| 軍の兵科（`military-generator.ts` の既定の兵科の `requiresTechnology`） | 兵科（銃兵、砲兵、ライフル兵など）と、要る段階 | host から読める。純粋な関数 `listMilitaryTechnologyUnlocks()` を出す |
| 軍の兵科の組み合わせの条件（`military-generator.ts` の航空の条件。`unit.type` が aviation の兵科に、`internalCombustionEngine ≥ adopted` と `electrolyticIndustry ≥ demonstrated` の両方を求める） | 航空の兵科 | 条件が関数の中に直に書かれている。条件を定数（例: `AVIATION_TECHNOLOGY_GATES`）に出し、`military-generator.ts` と `listMilitaryTechnologyUnlocks()` の両方がそれを読むようにする。v1 で拾う |
| Good の `requiredTechnology`（Economy の `goods-generator.ts`） | 作れる Good | Economy の中にある。host が Economy を import しないように、host 側に「解禁の一覧を返す関数」の登録口を作り、Economy が登録する（§8.3） |
| host の効果の関数（`getFourCourseRotationEffect` など、`technologyProgress.ts` の `get…Effect`） | 文章の効果（収量、橋の斜角の上限など） | 関数からは集められない。技術の定義に、短い英語の説明 `effectSummary` を書く（多言語化のキー）。数値は書かない |

橋の斜角の上限は、[bridgeSkewPolicy.ts](/src/utils/bridgeSkewPolicy.ts) の段階の表から集められる。これを集めるかは後で決める（§11）。

---

## 5. 誤った知識の仕組み

### 5.1 どう扱うか

誤った知識は、その時代の人にとっては正しい知識だった。だから、普通の技術と同じように需要と学術と年数で広まり、評価器はそれが誤りだと知らない。違うのは次の3点である。

1. **採用すると実際に効果が出る。** 害のこともあれば、理屈は誤りでも役に立つこともある（§5.2）。
2. **置き換える知識が採用されると、実践が廃れる。** ただし、すぐには消えない。瀉血は、数量的な観察（Louis、1835年）で効かないと示された後も、数十年続いた。
3. **段階は残る。** 廃れても「その国はかつて採用していた」という記録は残る。

### 5.2 誤り方の種類

技術の定義に `validity` を足す。値は3つ。

| 値 | 意味 | 例 |
| --- | --- | --- |
| `"sound"`（既定） | 今の知識から見ても正しい | 既存のすべての技術 |
| `"erroneous"` | 理屈も実践も誤っていて、実践すると害が出る | 瀉血、水銀療法 |
| `"wrongButUseful"` | 理屈は誤りだが、実践が結果として役に立つ | 瘴気説（「悪い空気」を追い出そうとして、下水・換気・ゴミの除去が進んだ） |

四体液説は `"erroneous"` とする。四体液説そのものには直接の効果を持たせない。瀉血の前提になることで害につながる。

### 5.3 実践の割合と廃れ

`TechnologyProgress` に任意のフィールドを2つ足す（§8.2）。

- `supersededYear?: number` — 置き換える知識の1つが条件を満たした最初の年。
- `abandonment?: number` — 0〜1。その国で実践をやめた割合。

実践の割合は次のとおり。

```text
practiceShare = adoptedShare × (1 − abandonment)
adoptedShare  = getTechnologyAdoptionShare({ id, minimum: "adopted" }, stateId)
              = 0（adopted より前）、0.75（adopted）、1（diffused）
```

`adoptedShare` は、軍の兵科の解禁で使っている既存の関数（`getTechnologyAdoptionShare()`）をそのまま使う。新しい割合の式は作らない。

廃れの進み方（毎年、`settleTechnologyAnnual()` の段階の評価の後）:

```text
置き換える知識（supersededBy）のどれかが条件の段階以上
  → abandonment += ABANDONMENT_RATE × 速さ × (1 − inertia)
inertia = 0.5 × 文化の学問への関心の低さ（1 − getCultureKnowledgeValue(国の主な文化)）
          + 0.5 × 医療の学術の厚さ（Academy の medicine）    ← §11 で決める
```

- 文化の学問への関心は、既存の [cultureKnowledgeValue.ts](/src/utils/cultureKnowledgeValue.ts) の `getCultureKnowledgeValue()`（0〜1、`culture.knowledgeValue` が無ければ文化の種類の既定値）を使う。国の主な文化は `state.culture` である。
- 医療の学術の厚さは、技術のシグナルの `medicine`（`TechnologySignals.medicine`）を使う。

- `ABANDONMENT_RATE` の初期値は 0.05/年（ほぼ20年で廃れ切る）。Options の Simulation settings で変えられるようにする（`technologyErroneousAbandonmentRate`）。
- 「速さ」は、既存の技術の発展速度（`getTechnologyDevelopmentSpeed()`）を使う。
- 学術の厚さで遅らせる理由: 史実では、伝統的な医学教育を受けた医師の団体ほど、古い療法を長く守った。学術がある国ほど新しい知識を早く知り、一方で古い療法を長く守る。この二つの向きを分けて持つ。新しい知識を早く知る方は、置き換える知識の閾値が受け持つ。
- `abandonment` は減らさない。置き換える知識の記録は段階を下げないので、戻る理由が無い。

**段階を下げない理由:** `advanceStage()` は段階を下げないことを不変条件としている（[technology-maintenance-regression.md](./technology-maintenance-regression.md) §3.3）。廃れを段階の後退で表すと、`stageOf()` で前提を判定している後続の技術も止まってしまう。誤った知識を前提にした正しい知識（例: 瀉血の手技 → 外科の手技）があり得るので、記録は残し、効果だけを弱める。

### 5.4 前提に使えるか

誤った知識は、ほかの技術の前提にしてよい。誤った理屈から正しい実践が育つことは史実にある（錬金術 → 蒸留・化学、瘴気説 → 公衆衛生）。

ただし v1 では、**既存の正しい技術の `prerequisites` は変えない。** 例えば `earlyPublicHealth` に `miasmaTheory` を足すと、既存の地図の進み方が変わり、golden の記録（[`src/simulation/__golden__`](/src/simulation/__golden__)）が一斉に変わる。誤った知識どうしの前提（四体液説 → 瀉血）と、新しい正しい知識の前提（細菌説 → ヒ素系化学療法）だけを使う。

---

## 6. 効果の入れ方

### 6.1 方針

- 効果の基準値と判定は、新しい `src/utils/medicalDoctrinePolicy.ts` に一本化する。[bridgeSkewPolicy.ts](/src/utils/bridgeSkewPolicy.ts) と同じ層の作りで、純粋な関数と定数だけを置く。
- host の `technologyProgress.ts` に `getStateMedicalDoctrine(stateId)` を足す。これは、国ごとの実践の割合を返す。
- **Characters は host のモジュールを import しない。** Characters は blob URL で読み込まれるので、host を直に import すると別の実体になり、技術の状態を共有できない（[charactersContext.ts](/src/extensions/characters/charactersContext.ts) の冒頭のコメント）。そこで、host が年ごとの技術の評価（`settleTechnologyAnnual()`）の最後に、国へ書き出す。

  ```ts
  // src/types/models.ts — State
  /** Practice shares (0..1) of medical doctrines, written by settleTechnologyAnnual(). Missing = 0. */
  medicalDoctrine?: { bloodletting: number; mercurialTherapy: number; miasma: number };
  ```

  Characters は、`resolveCharacterMedicalCare()` と同じ順番（町の国 → 国籍の国 → 無ければ 0）で `pack.states[i].medicalDoctrine` を読む。`burg.medicalCare` を Economy が書き、Characters が pack から読むのと同じ形である。
- Economy は、Economy の中で既に host の技術の関数を import している（`hospitalInstallations.ts` など）。Economy の側はその形のままでよい。
- Economy がオフでも、技術の評価器は動く。ただし、医療の需要の圧力（`medicineDemandPressure`）などの Economy のシグナルが0になるので、誤った知識は開始時の段階（§7.2）のままになる。廃れは、置き換える知識が採用された時だけ進む。

### 6.2 瀉血（`therapeuticBloodletting`）

今の `medicalCareScales()` は `{ recoveryScale, infectionScale }` を返す。`infectionScale` は、新しい感染の確率と、病気の悪化の確率の両方に使われている。瀉血は病気の人にする治療なので、悪化だけに効かせたい。そこで、戻り値に `escalationScale` を足して分ける。

```text
// 分けた直後は、escalationScale = infectionScale（今の値と同じ。既存の地図を変えない）
s = practiceShare(therapeuticBloodletting)
recoveryScale   ×= 1 − 0.15 × s
escalationScale ×= 1 + 0.10 × s
infectionScale  は変えない
```

- 重い症状（`severe` / `critical`）ほど害を大きくするかは、後で決める（§11）。史実では、失血が重い病人をさらに弱らせた。
- 病院（`burg.medicalCare` が 50 より大きい町）では、瀉血の実践は家庭より多かった。v1 では町ごとに差をつけない。

### 6.3 梅毒（`greatPox`）と水銀療法（`mercurialTherapy`）

**新しい病気 `greatPox`（梅毒）** を `AFFLICTION_CATALOG` に足す。

| 項目 | 値（出発点） | 理由 |
| --- | --- | --- |
| `sanitationWeight` | 0.1 | 衛生にほとんど関係しない |
| 感染の圧力 | 都市の人口、港、戦争中（兵の移動）で上げる | 性感染症。近世には軍と港を通じて広まった |
| `deathRiskMultiplier` | 0.7 | 慢性で長く続く。急には死なないが、末期には命を奪う |
| 回復 | 自然な回復はごく低い | 当時は治らない病気だった |
| 出てくる時期 | §11 で決める | 史実ではヨーロッパで1495年に流行が始まる。架空の世界では、時代2（火薬の時代）以降の開始とするか、全期間とするかを選ぶ |

**水銀療法** の効果（梅毒の人だけ）:

```text
m = practiceShare(mercurialTherapy) × 水銀の手に入りやすさ
悪化の確率 ×= 1 − 0.25 × m      ← 見かけの症状が引く（当時の人が「効いた」と考えた理由）
健康の低下 += MERCURY_TOXICITY_DRAIN × m   （毎年、梅毒の間ずっと）
回復の確率 は変えない           ← 実際には治していない
```

- 治療を受ける人の健康は、梅毒そのものより速く下がることがある。歯が抜ける、よだれが止まらない、腎臓を傷める、という水銀中毒である。

**健康の低下だけでは死亡が増えない。** 今の `diseaseDeathRiskFor()` は、病気の間は `severity` だけで死亡のリスクを決め、`character.health` を見ない。`health` が低い時のリスク（`CHRONIC_LOW_HEALTH_DEATH_RISK`）は、病気でない時だけに掛かる。さらに `health` は下限1で止まる。このまま悪化だけを減らすと、重い段階に進む人が減り、治療を受けるほど死ににくくなる。これは意図と逆である。

そこで、水銀中毒の死亡のリスクを独立の項として足す。

```text
// CharacterAffliction に足す
treatment?: { kind: "mercurial"; sinceYear: number }

// diseaseDeathRiskFor() — 病気の項に足す（ほかの病気の値は変えない）
risk += MERCURY_TOXICITY_DEATH_RISK_PER_YEAR
        × min(1, 治療の年数 / MERCURY_TOXICITY_RAMP_YEARS)
        × multiplier
```

- 治療の年数とともに中毒のリスクが上がる。長く治療するほど、中毒で死ぬ人が増える。
- この項で死んだ時の理由は「水銀中毒で死亡」にする（`diseaseDeathReason()` に分岐を足す）。
- 数値は、§9 の検査を満たすように決める。検査は「梅毒の人の、治療ありの累積の死亡が、治療なしより低くならないこと」である。
- 病気の時に低い `health` のリスクも足すという案もある。しかし、それはすべての病気の死亡を変え、校正をやり直すことになるので採らない。
- 「水銀の手に入りやすさ」は、`Mercury` が無い時代には `Cinnabar` で代える。史実でも、辰砂の燻蒸は16世紀の梅毒治療に使われた。

| 時期 | 材料 | 読むシグナル |
| --- | --- | --- |
| `cinnabarRoastingAndMercuryRecovery` より前 | `Cinnabar`（燻蒸） | `cinnabarAccess` |
| それ以後 | `Mercury`（軟膏・塩化水銀） | `cinnabarAccess` と、水銀プラントの有無 |

辰砂も水銀も無い国は、水銀療法を `adopted` にできない（閾値に `cinnabarAccess` を入れる）。Economy の経済の中で材料をどれだけ消費するかは、Phase 4 で決める（§10）。

### 6.4 瘴気説（`miasmaTheory`）— 誤りだが役に立つ

- 町の衛生の目標を、少し引き上げる。具体的には、`earlyPublicHealth` が病院のある町の `municipalSanitation` の目標を +0.1 するのと同じ場所で、+0.05 × 実践の割合を足す。
- 細菌説（`germTheory`）が採用されて瘴気説が廃れても、**すでに整えた下水や換気は残る**。効果は衛生の目標の引き上げだけなので、廃れると目標は元に戻る。ただし、施設そのものは維持の処理で決まる。
- 誤った面として、水を介する病気（`cholera`）を軽く見る。瘴気説はコレラを「空気」のせいにしたので、水源を守る動機を弱めた（ロンドン、Snow、1854年）。水の安全（`waterSecurity`）を求める上水の判断を遅らせるかは、後で決める（§11）。

### 6.5 四体液説（`humoralTheory`）

直接の効果は持たせない。瀉血の前提、および、細菌説に置き換えられる理屈として置く。図の上では「なぜ瀉血をしたか」の説明になる。

---

## 7. ノードの一覧

### 7.1 定義（閾値は出発点。数値は実装の時に既存の医療ノードと並べて合わせる）

| id | 呼び名 | `validity` | era | 前提 | 置き換える知識（`supersededBy`） | 主な閾値 |
| --- | --- | --- | --- | --- | --- | --- |
| `humoralTheory` | 四体液説 | erroneous | 0 | — | `germTheory ≥ adopted` | 開始時の段階で与える（§7.2） |
| `therapeuticBloodletting` | 瀉血 | erroneous | 0 | `humoralTheory` | `numericalClinicalMethod ≥ adopted` | 開始時の段階で与える。あとから得る国は `medicineDemandPressure` |
| `mercurialTherapy` | 水銀療法 | erroneous | 2 | `humoralTheory`、`apothecaryCompounding` | `arsenicalChemotherapy ≥ adopted` | `medicineDemandPressure`、`cinnabarAccess`、梅毒の圧力（新しいシグナル `venerealDiseasePressure`） |
| `miasmaTheory` | 瘴気説 | wrongButUseful | 1 | `humoralTheory` | `germTheory ≥ adopted` | `urbanSanitationPressure`、`epidemicPressure` |
| `numericalClinicalMethod` | 数量的臨床観察 | sound | 4 | `hospitalMedicine`、`experimentalNaturalPhilosophy` | — | `hospitalInstallations`、`medicine`（Academy）、`experimentRecord` |
| `germTheory` | 細菌説 | sound | 5 | `earlyPublicHealth`、`precisionInstrumentMaking`（顕微鏡） | — | `medicine`、`epidemicPressure`、`hospitalTrialYears` |
| `arsenicalChemotherapy` | ヒ素系化学療法 | sound | 6 | `organicChemistryAndDyes`、`germTheory` | — | `medicine`、`venerealDiseasePressure` |

史実の年（目安）: 四体液説は古代〜19世紀、瀉血は古代〜19世紀後半、水銀療法は1496年〜1910年代、瘴気説は古代〜1880年代、数量的臨床観察は1835年、細菌説は1860〜80年代、ヒ素系化学療法（Salvarsan）は1910年。

### 7.2 開始時の段階

| 開始の時代（Historical period） | `humoralTheory` | `therapeuticBloodletting` | `miasmaTheory` |
| --- | --- | --- | --- |
| 古典古代・古代末期 | `adopted` | `adopted` | `known` |
| 中世以降 | `diffused` | `diffused` | `known` |

開始の時代は、既存の開始時の段階の仕組み（`startStage` と、早い時代用の `EARLY_PERIOD_START_STAGE`）で与える。

途中まで進んだ地図で、誤った知識のノードが初めて評価に入る時。これは、新しい版で古い地図を開いた時と、§8.4 の設定（`technologyErroneousKnowledge`）を後からオンにした時の両方である。どちらも同じ初期化を通す。

- `seedTechnologyStartProfile()` は、生きている国に足りない行を毎年足す。そのため、新しいノードは開始時の段階で入る。
- 行を足す時に、置き換える知識が既に条件の段階にあれば、`abandonment = 1`、`supersededYear` をその年にして入れる（もう廃れている）。
- 設定をオフにしても、行は消さない。効果を0にするだけにする。オンに戻した時は、残っている行をそのまま使う。

### 7.3 図（医療の分野、新しいノードを太字で表す）

```mermaid
flowchart LR
  rec[recordReplication]
  dist[distillation]
  apo[apothecaryCompounding]
  hosp[hospitalMedicine]
  drain[urbanCoveredDrainage]
  eph[earlyPublicHealth]
  enp[experimentalNaturalPhilosophy]
  pim[precisionInstrumentMaking]
  ocd[organicChemistryAndDyes]
  hum["**humoralTheory** 誤り"]
  blood["**therapeuticBloodletting** 誤り"]
  merc["**mercurialTherapy** 誤り"]
  mia["**miasmaTheory** 誤りだが有用"]
  ncm["**numericalClinicalMethod**"]
  germ["**germTheory**"]
  ars["**arsenicalChemotherapy**"]

  rec --> apo
  dist --> apo
  apo --> hosp
  drain --> hosp
  hosp --> eph
  drain --> eph
  hum --> blood
  hum --> merc
  apo --> merc
  hum --> mia
  hosp --> ncm
  enp --> ncm
  eph --> germ
  pim --> germ
  ocd --> ars
  germ --> ars
  ncm -. 置き換え .-> blood
  germ -. 置き換え .-> hum
  germ -. 置き換え .-> mia
  ars -. 置き換え .-> merc
```

---

## 8. データモデル

### 8.1 `TechnologyDefinition` に足すもの（すべて任意）

```ts
/** Knowledge-validity class; omitted means "sound". */
readonly validity?: "sound" | "erroneous" | "wrongButUseful";
/** Technologies whose adoption makes this one's practice decline (erroneous/wrongButUseful only). */
readonly supersededBy?: readonly { readonly id: string; readonly minimum: TechnologyStage }[];
/** Display grouping for the tree dialog. */
readonly domain?: TechnologyDomain;
/** i18n key of a one-line effect summary for the tree dialog (no numbers). */
readonly effectSummaryKey?: string;
```

`validity` が `"sound"` の定義に `supersededBy` を書いたら、定義の検査のテストで失敗させる。

### 8.2 `TechnologyProgress` に足すもの（任意）

```ts
/** First year any supersededBy entry met its minimum stage. */
supersededYear?: number;
/** 0..1 share of practitioners that have abandoned this practice. Never decreases. */
abandonment?: number;
```

古いセーブでは無いので、0として読む。

### 8.3 解禁の一覧の登録口（host）

```ts
export interface TechnologyUnlock {
  technologyId: string;
  minimum: TechnologyStage;
  kind: "good" | "militaryUnit" | "effect";
  label: string; // display name (good name, unit name, or i18n key)
}
export function registerTechnologyUnlockProvider(provider: () => readonly TechnologyUnlock[]): void;
export function listTechnologyUnlocks(): readonly TechnologyUnlock[];
```

Economy は、起動の時に Good の `requiredTechnology` から一覧を作る関数を登録する。軍の兵科は host が自分で登録する。

### 8.4 設定

| 識別子 | 呼び名 | 場所 | 新しい地図 | キーの無い地図 |
| --- | --- | --- | --- | --- |
| `technologyErroneousKnowledge` | 誤った知識 | Options の Simulation settings | オン | オフ（今までの進み方を変えない） |
| `technologyErroneousAbandonmentRate` | 誤った知識の廃れの速さ | 同上 | 0.05/年 | 0.05/年 |

オフにすると、誤った知識のノードを評価器から外し、効果も0にする。火薬の世界の条件（`worldGates`）と同じ外し方にするかは、実装の時に決める。

---

## 9. 検証

- 配置の関数（`TechLayoutEngine`）: すべてのノードが自分の時代の列に入ること、前提の線が左から右へ向くこと（同じ時代の中も含む）、線の経由点がほかのノードの枠に入らないこと、ノードの枠どうしが重ならないこと。同じ検査を、自前とライブラリの両方に通す。
- `medicalCareScales()`: `escalationScale` を分けた直後に、既存の地図の結果が変わらないこと。
- 誤った知識の評価: 置き換える知識が採用されると、`abandonment` が毎年増え、段階は下がらないこと。置き換える知識が無い間は、`abandonment` が0のままであること。
- `medicalDoctrinePolicy.ts`: 実践の割合が0なら、今の `medicalCareScales()` と同じ値を返すこと（既存の地図を変えない）。
- 水銀療法: 梅毒の人の悪化は減るが、健康の低下が増えること。梅毒と水銀中毒を合わせた累積の死亡が、治療なしより低くならないこと（同じ人の集まりを、固定の乱数で、治療ありとなしで比べる）。
- 実地の確認: 小さな地図で、Settlement pattern を Standard にし、開始の時代を中世にして、瀉血が `diffused` で始まること、時代4で数量的臨床観察が出た国から廃れること、を技術ツリーで見る。
- golden: 新しいノードを足す Phase では `src/simulation/__golden__` の記録が変わる。設定をオフにした時に記録が変わらないことを確かめてから更新する。

---

## 10. 実装の順番

| Phase | 内容 | 依存 |
| --- | --- | --- |
| 0a | 配置の関数の型（`TechLayoutEngine`）と検査。自前と `@dagrejs/dagre` で今のグラフを並べ、§3.4 の目安で比べて、どちらにするかを決める | なし |
| 0b | 技術ツリーのダイアログ（全体図・焦点図）、`domain` と `effectSummaryKey`、解禁の一覧（軍の兵科・航空の条件の定数化・Good）。既存の技術だけを見せる。これで「火薬・冶金 → 銃」が図に出る | 0a |
| 1 | `validity` / `supersededBy` / `abandonment`、設定、`medicalDoctrinePolicy.ts`、`state.medicalDoctrine` の書き出し、`escalationScale` の分離。`humoralTheory`・`therapeuticBloodletting`・`numericalClinicalMethod`。瀉血の害 | 0b（図で確かめるため） |
| 2 | `greatPox`、`venerealDiseasePressure`、`mercurialTherapy`（辰砂の燻蒸）、水銀中毒の死亡の項、`arsenicalChemotherapy` | 1 |
| 3 | `miasmaTheory`、`germTheory`、衛生の目標への効果 | 1 |
| 4 | Economy: 水銀療法で消費する `Cinnabar` / `Mercury` の量、薬種商の需要、治療する人の水銀の曝露 | 2 |

Phase 0a・0b は、誤った知識が無くても単独で役に立つ。最初に出す。

---

## 11. 決めること

1. 梅毒（`greatPox`）が出てくる時期: 時代2以降に限るか、全期間か。
2. 廃れの遅さ（`inertia`）に、Academy の医療の学術（`medicine`）を入れるか。入れると「学術のある国ほど古い療法を長く守る」になる。史実に近いが、遊ぶ人には分かりにくい。
3. 瀉血の害を、症状の重さで変えるか。
4. 瘴気説が、水の安全への投資を遅らせるか（§6.4）。
5. 配置を自前にするかライブラリにするか（§3.4 の比較の結果で、Phase 0a で決める）。
6. 解禁の一覧に、橋の斜角の上限（[bridgeSkewPolicy.ts](/src/utils/bridgeSkewPolicy.ts)）を入れるか。
7. 誤った知識をほかの分野にも広げるか。候補: 錬金術（`alchemy`、誤りだが蒸留・化学の前提になった）、占星術による暦の決定（農業）、天動説（航海。誤りだが実用には足りた）。v1 は医療だけにする。

---

## 12. 採らなかった案

- **段階を下げて廃れを表す。** 後続の技術の前提の判定まで止まるので採らない（§5.3）。
- **誤った知識を、正しい知識の「マイナスの効果」として持たせる**（例: `hospitalMedicine` の効果を時代によって下げる）。誤りが一つの技術として見えず、何に置き換わったかを図に出せないので採らない。
- **`Mercury` に、時代1から作れる手工業のレシピを足す。** [辰砂・水銀チェーン](./cinnabar-mercury-vertical-slice.md) は、二つの供給の経路を作らないと決めている。近世は `Cinnabar` の燻蒸で代える（§6.3）。
- **`d3.tree` で焦点図を木にする。** 70%のノードが親を複数持つので、祖先の複製か長い補助線が増える（§3.3）。DAG のまま並べる。
- **分野を y の帯に固定する。** 分野をまたぐ線が帯を縦に横切り、交差が増える（§3.2）。分野は色と絞り込みで見せる。
- 初版は「DAG 用のライブラリは足さない」と決めていた。2026-12-06 のレビューで、グラフが密なことを確かめ、§3.4 の比較で決めることに改めた。
