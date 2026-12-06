# 技術ツリーの表示と誤った知識の設計

## 状態

**設計中。** Phase 0a（2D の配置の比較、2026-12-06）の後、表示を 3D（`3d-force-graph`）に改めた（§3.6）。Phase 0b（3D の試作）・Phase 0c（ダイアログ・解禁の一覧）・Phase 0d（効果の一行説明）・Phase 1〜4（誤った知識の仕組み・瀉血・梅毒と水銀療法・瘴気説・Economy での水銀）は実装済み（2026-12-06、§3.7〜§3.13）。

二つのことを扱う。

1. 技術グラフ（[technologyDefinitions.ts](/src/generators/technologyDefinitions.ts)）を、3D のつながりの図（`3d-force-graph`）で見られるようにする。火薬・冶金の技術から銃が取れるようになる、というつながりを図の上で見せる。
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

- **技術ツリーは 3D で描く（`3d-force-graph`）。** 技術グラフは、親を複数持つノードが7割あり、時代を2つ以上またぐ線が3割ある密な有向グラフ（DAG）である（§2）。2D で分野を帯に分けると、分野をまたぐ線がほかの分野を横切る。3D では、x 軸を時代に固定し、分野を x 軸の周りの角度に置き、y・z を力学に任せる（§3）。
- **「何が取れるか」は、既にある解禁の条件から集めて表示する。** 技術の定義に同じことを書き写さない。集める先は、Good の `requiredTechnology` と、軍の兵科の `requiresTechnology` である（§4）。
- **誤った知識は、普通の技術と同じ評価器で広まる。** 評価器の中からは、誤りか正しいかは区別できない。違いは二つだけである。一つは、採用すると実際には害が出ること。もう一つは、置き換える知識（`supersededBy`）が採用されると、実践が少しずつ廃れることである（§5）。
- **段階は下げない。** 廃れても `adopted` / `diffused` の記録は残す。効果の強さだけを「実践の割合」で弱める。[技術の維持と退行](./technology-maintenance-regression.md) の「知識そのものは忘れない」と同じ考え方である（§5.3）。
- **害は既存の入口から入れる。** キャラクターの回復と悪化の補正（`medicalCareScales`、悪化の補正を感染の補正から分ける）、新しい病気の梅毒（`greatPox`）、水銀中毒による健康の低下と死亡のリスクである。Characters は host も Economy も import せず、host が国（`pack.states`）に書いた実践の割合を読む（§6）。
- 最初の4ノード: 四体液説（`humoralTheory`）、瀉血（`therapeuticBloodletting`）、水銀療法（`mercurialTherapy`）、瘴気説（`miasmaTheory`）。これらを置き換える知識として3ノードを足す: 数量的臨床観察（`numericalClinicalMethod`）、細菌説（`germTheory`）、ヒ素系化学療法（`arsenicalChemotherapy`）（§7）。

---

## 2. 現状

| 項目 | 現状 |
| --- | --- |
| 図のライブラリ | `d3` v7.9（[package.json](/package.json)）。`d3.tree` / `d3.stratify` は文化・宗教の系統図（[hierarchy-tree.ts](/src/controllers/hierarchy-tree.ts)、`HierarchyTreeDialog`）で使っている。主たる親1本を木にし、`origins[1..]` を補助線（`secondaryLinks`）で描く。`d3.treemap` / `d3.pack` は統計図で使っている。DAG専用のライブラリ（`d3-dag` など）は無い。`three` 0.187 はある（CE・MV が使う）。`3d-force-graph` は無い |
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

## 3. 技術ツリーの表示（3D）

### 3.1 方針

技術ツリーは、`3d-force-graph`（[vasturiano/3d-force-graph](https://github.com/vasturiano/3d-force-graph)）を使い、3D で描く。

- **分野をまたぐ線が、ほかの分野を横切らない。** 2D で分野ごとに帯を分けると、分野をまたぐ線（`recordReplication` から10本など）が、ほかの分野の帯を縦に横切る。3D では、分野を時間の軸の周りの角度に置くので、分野をまたぐ線は円柱の内側か周りを通る（§3.3）。
- **時代の流れは x 軸に固定する。** 力学の配置に任せきると、古い技術と新しい技術が混ざって並び、発展の順が見えなくなる。そこで、x だけは [ranks.ts](/src/ui/technologyTree/layout/ranks.ts) の `assignTechnologyRanks()` の位置に固定し、y・z を力学に任せる（`fx` だけを決める）。
- 置き換えの線（`supersededBy`、新しい技術 → 古い誤った知識）は時間を逆に向く。3D では、ほかの線と重ならない別の色と動き（線の上を流れる粒）で見せる。

| 項目 | 内容 |
| --- | --- |
| 版 | `3d-force-graph` 1.80.2（2026-11-05。1.80.3 は出てから2週間たっていない）と `three-spritetext` 1.10.0。`three` を `>=0.179 <1` で求めるので、プロジェクトの `three` 0.187 を共用する。間接の依存のうち出てから2週間たっていなかった4つは、[package.json](/package.json) の `overrides` で前の版に固定した（`three-forcegraph` 1.43.6、`three-render-objects` 1.45.0、`d3-force-3d` 3.0.6、`float-tooltip` 1.8.0）。固定は、それぞれの次の版が2週間を過ぎたら外してよい |
| 読み込み | ダイアログを開いた時に動的 import（`import("3d-force-graph")`）で読む。地図の画面の初めの読み込みは増やさない |
| オフライン | PWA は実行時だけキャッシュする（[vite.config.ts](/vite.config.ts) の `injectionPoint: undefined`）。オフラインで開けるのは、一度オンラインで開いた後である |
| WebGL | 地図（deck.gl）とは別の WebGL の文脈を1つ使う。ダイアログを閉じたら `_destructor()` と renderer の `dispose()`・`forceContextLoss()` で必ず返す。ダイアログを最小化したら `pauseAnimation()` する |
| 名前の文字 | `three-spritetext` の文字の板（sprite）で描く（依存は `three` だけ）。約100個の名前を常に出すと重なって読めないので、§3.4 の規則で出し分ける |

### 3.2 ダイアログ

新しいダイアログ「技術ツリー」（`technologyTree`）を作る。技術概要ダイアログの行と、ツールタブから開く。表の技術概要は残す。ツリーは「つながり」を、表は「国どうしの比較」を見るためのものである。

| 要素 | 内容 |
| --- | --- |
| 国の選択 | 段階の色分けに使う国。技術概要の行の「技術ツリーで見る」（`#technologyOverviewShowInTree`）から開くと、その行の国と技術になる。ツールタブから開くと、前に選んだ国、無ければ段階の合計が最も高い国になる。「分野の色だけ」を選ぶと段階の色分けを外す |
| 絞り込み | 分野（`domain`）、時代、「誤った知識だけ」（Phase 1 で足す）。絞り込んだ外のノードは消さずに薄くする（形が変わると、どこを見ていたか分からなくなるため） |
| ノード | 球。色は段階（`locked` 灰、`known` 薄い色、`demonstrated` 中間、`adopted` / `diffused` 濃い色）。誤った知識は八面体にする。廃れた知識は半透明にする |
| 前提の線 | 細い線と、向きの矢印（`linkDirectionalArrowLength`）。色は元の分野の色 |
| 置き換えの線 | 赤。置き換える知識から誤った知識へ、粒が流れる（`linkDirectionalParticles`） |
| 時代の目盛り | x 軸に沿って、時代の境目に薄い輪と、時代の名前の文字の板を置く |
| 横の欄 | 選んだ技術の名前、段階、閾値の不足（既存の `explainTechnologyGate()` の行のうち、今の段階より先の段階のもの）、取れるもの（§4）、前提と後続の一覧（名前を押すとそのノードへ移る）。誤った知識なら「実践の割合」と「置き換える知識」。3D の中の小さな文字を読まなくても、ここで全部読めるようにする |

分野は、技術の定義に `domain` を足して持たせる（§8.1）。今は `era` しか無いので、分野の角度（§3.3）と絞り込みのために要る。

### 3.3 配置

- **x（時間）**: `fx = rank × X_STEP`。`rank` は `assignTechnologyRanks()` の値で、時代のまとまりの中で前提の深さの順に並ぶ。すべての前提の線は、x の正の向きに進む。
- **y・z（分野）**: 分野ごとに、x 軸の周りの角度 `θ(domain)` を決める。分野の数で 360° を等分し、関係の深い分野（冶金と火薬、化学と医療、蒸気と電気など）を隣り合わせにする。自前の力を1つ足し、各ノードの (y, z) を、半径 `R`・角度 `θ(domain)` の点へ弱く引く。
- **力学**: 前提の線のばね（`d3-force-3d` の link）と、ノードどうしの反発（charge）は `3d-force-graph` の既定を使い、強さだけを合わせる。置き換えの線は、配置の力に入れない（表示だけの線にする）。
- **初めの位置を決める**: 力学は初めの位置が乱数だと、開くたびに形が変わる。初めの (y, z) を `θ(domain)` と、ノードの id から作る決まった小さなずれで置く。こうすると、同じ技術グラフなら毎回同じ形に落ち着く。
- **止める**: 落ち着いたら（`cooldownTicks` か `cooldownTime` の上限で）力学を止める。カメラの回転だけは続けられる。

配置の初めの位置と力の目標は、純粋な関数 `buildTechTree3dLayout(graph, domainOrder)`（[tree3dLayout.ts](/src/ui/technologyTree/layout/tree3dLayout.ts)）にする。各ノードの `fx`・初めの `x, y, z`・`targetY, targetZ` と、時代の x の範囲（`eraBands`）を返す。分野へ引く力は `createDomainForce()`。DOM と WebGL に依存させずにテストする。

### 3.4 名前の出し分けと焦点

- 常に出す名前: 時代の目盛り、選んだノード、その前提と後続（[technologyGraph.ts](/src/ui/technologyTree/layout/technologyGraph.ts) の `extractFocusSubgraph()` で、既定は前後3段）。
- マウスを乗せたノードは、名前をツールチップで出す。
- カメラに近いノード（距離の上限以内）は、名前を出す。遠いノードは球だけにする。
- **焦点**: ノードを押すと、カメラがそのノードの方へ移る（`cameraPosition(…, 1000ms)`）。焦点の部分グラフに入らないノードと線を薄くする。背景を押すか、横の欄の一覧で「すべての技術」を選ぶと全体に戻る。Esc は FMG のダイアログ共通の「閉じる」なので使わない。横の欄の一覧（`#technologyTreePick`）からも焦点の技術を選べる。

例として、`massFirearms` を選んだ時は、`highTempFurnace` → `blackPowder` → `cornedPowder` / `cannonFoundry` → `massFirearms`、`recordReplication`、`commercialFinance` が濃く残る。さらに、横の欄の「取れるもの」に「銃兵（`demonstrated` から）」が出る。

### 3.5 取れるもの（§4）の見せ方

- 横の欄に一覧で出す。
- 選んだノードの周りに、取れる兵科と Good を小さな衛星の球（`unlock` の種類）として出す。常に全部出すと、Good だけで数十個になって見えなくなるので、選んだ時だけ出す。

### 3.6 経緯（Phase 0a の 2D の比較）

初めは 2D の段組み（Sugiyama の方式）で描く予定だった。Phase 0a（2026-12-06）では、自前の段組みと `@dagrejs/dagre` 3.1.3 を、同じ時代の列で比べた。全体図（92ノード・169本）の結果は次のとおり。

- 線の交差: 自前 347、`@dagrejs/dagre` 509。
- 高さ: 705 と 1643。
- 配置の時間: 11 ms と 56 ms。
- 線がノードの上を通る数: どちらも0。ただし `@dagrejs/dagre` は、列の中の線の引き方をそろえる前は51だった。

自前の方が良かったが、どちらも横 8866 × 縦 705〜1643 と、とても横長だった。また、2D で分野を帯に分ければ、分野をまたぐ線がほかの分野の帯を横切る（この時点では `domain` が無く、測ってはいない）。そこで、3D で描くことに改め、2D の配置と比べたコードは消した。残したのは、時代の位置（`assignTechnologyRanks()`）と焦点の部分グラフ（`extractFocusSubgraph()`）だけである。

`@dagrejs/dagre` で列を固定する時の注意も残しておく。内部で列の番号を2倍にし、根のノードを足すので、`ranker: "none"` では落ちる。`ranker` に関数を渡して `rank × 2` を入れる。

### 3.7 Phase 0b の結果（2026-12-06）

作ったもの:

| ファイル | 中身 |
| --- | --- |
| [technologyTypes.ts](/src/generators/technologyTypes.ts) | 分野の一覧 `TECHNOLOGY_DOMAINS`（12）と、`TechnologyDefinition.domain`（任意。評価器は読まない） |
| [technologyDefinitions.ts](/src/generators/technologyDefinitions.ts) | 92の技術すべてに `domain` を付けた（テストで確かめる） |
| [tree3dLayout.ts](/src/ui/technologyTree/layout/tree3dLayout.ts) | `buildTechTree3dLayout()`・`createDomainForce()` |
| [techTree3dView.ts](/src/ui/technologyTree/techTree3dView.ts) | `3d-force-graph` の表示。ダイアログから動的 import で読む |
| [TechnologyTreeDialog.tsx](/src/ui/dialogs/TechnologyTreeDialog.tsx) | ダイアログ（`technologyTree`）。ツールタブの「Technology tree」から開く |
| [domainColors.ts](/src/ui/technologyTree/domainColors.ts) | 分野の色 |

分野と、x 軸の周りの並び（関係の深い分野を隣に置く。学術は農業の隣に戻る）:

農業（`agriculture`）→ 土木（`construction`）→ 医療（`medicine`）→ 化学（`chemistry`）→ 石油（`petroleum`）→ 宇宙（`aerospace`）→ 電気（`electricity`）→ 機械・蒸気（`machinery`）→ 冶金（`metallurgy`）→ 軍事（`military`）→ 航海（`navigation`）→ 学術（`scholarship`）

ブラウザ（Chromium、SwiftShader）で確かめたこと:

- 全体: 時代が長い軸に沿って並び、時代の境目に輪、上に時代の名前が出る。初めのカメラは斜めから見る。
- `massFirearms` を選ぶと、カメラが移り、`blackPowder` → `cornedPowder` / `cannonFoundry` → `massFirearms` の前提の鎖だけが明るく残って名前が出る。横の欄に時代・分野・前提・後続が出る。
- 開いて閉じるのを3回繰り返しても、キャンバスは1つで、エラーは出なかった。

分かったこと:

- **描画先の要素に React の子を置かない。** 初めは「読み込み中」の表示を同じ要素の中に置いていた。`3d-force-graph` と後片付け（`replaceChildren()`）が中身を書き換えるので、React が `removeChild` で落ち、画面全体が消えた。描画先（`.technology-tree__mount`）を専用の要素に分けた。
- **Esc はダイアログを閉じる。** 焦点を外す操作は、背景を押すか「すべての技術」を選ぶ形にした（§3.4）。

Phase 0c に持ち越すこと:

- 分野の分かれ方が、全体の図ではまだ弱い。分野をまたぐ線のばね（今は 0.03）と、分野へ引く力（今は 0.06）を合わせる。
- 名前は、カメラに近いノード（距離 260 以内）と焦点の部分グラフだけに出している。全体の図では名前が出ないので、主な技術（後続の多いものなど）の名前を常に出すかを決める。
- `vite build` で、`3d-force-graph` が別のチャンクに分かれることを確かめる（開発サーバーでは動的 import で読まれることを確かめた）。

### 3.8 Phase 0c の結果（2026-12-06）

作ったもの:

| ファイル | 中身 |
| --- | --- |
| [technologyUnlocks.ts](/src/generators/technologyUnlocks.ts) | `TechnologyUnlock`、航空の条件の定数 `AVIATION_TECHNOLOGY_GATES`、`listMilitaryTechnologyUnlocks()`、登録口 `registerTechnologyUnlockProvider()`（登録を外す関数を返す）と `listTechnologyUnlocks(militaryUnits)` |
| [military-generator.ts](/src/generators/military-generator.ts) | 航空の条件を `AVIATION_TECHNOLOGY_GATES` から読む（振る舞いは同じ） |
| [goodTechnologyUnlocks.ts](/src/extensions/economy/generators/goodTechnologyUnlocks.ts) | Good の条件の定数（`GOOD_MANUFACTURE_TECHNOLOGY_MINIMUM`、国ごとの条件 `STATE_TECHNOLOGY_GATED_GOODS`）と `listGoodTechnologyUnlocks()`。`isGoodManufacturableInState()` も同じ定数を読む（振る舞いは同じ） |
| [economy/index.tsx](/src/extensions/economy/index.tsx) | `init()` で Good の一覧を登録し、外す時に登録も外す。Economy が無効の時は空を返す |
| [technologyTreeState.ts](/src/store/technologyTreeState.ts) | ツリーの国と、開いた時に焦点を当てる技術 |
| [TechnologyTreeDialog.tsx](/src/ui/dialogs/TechnologyTreeDialog.tsx) | 国の選択（`#technologyTreeState`）、分野（`#technologyTreeDomain`）・時代（`#technologyTreeEra`）の絞り込み、段階・閾値の不足・兵科・Good の横の欄。時間が進むと段階を読み直す |
| [techTree3dView.ts](/src/ui/technologyTree/techTree3dView.ts) | `setAppearance()`（段階の色・絞り込み）。主な技術の名前を常に出す。焦点を外すと全体に戻る |

Good の条件は2段ある。世界のどこかの国が `requiredTechnology` を `demonstrated` にすると、Good が世界の品目に現れる（`isGoodEnabled()`）。国が作れるのは、その国が `adopted` にしてから（`isGoodManufacturableInState()`）。ツリーは国ごとの図なので、横の欄には `adopted` を出す。`Liquor` は `requiredTechnology` を持たず、国の `distillation` が `known` で作れる。これも一覧に出す。

決めたこと:

- **主な技術の名前**: 後続が4つ以上の技術（14個。`recordReplication`・`commercialFinance`・`standardMachineWorks` など）は、全体の図でも名前を大きめに出す（`selectLandmarks()`）。
- **力の強さ**: 分野をまたぐ線のばねを 0.03 から 0.01 に、分野へ引く力を 0.06 から 0.15 に、反発を -45 から -30 にした。分野の色だけで見ると、航海・医療・電気などがまとまって見える。
- **段階の色**: `locked` は灰（`#7a8494`）、`known` は分野の色を3割、`demonstrated` は6割、`adopted` / `diffused` は分野の色そのもの。`diffused` は球を少し大きくする。絞り込みで外れたノードは、ほぼ透明（不透明度 0.06）にし、`locked` の灰と見分けられるようにした。
- **効果の一行説明は 0c から外した。** 92 の技術それぞれの効果の関数を読んで書く作業なので、Phase 0d に分けた（§10。結果は §3.13）。

ブラウザ（Chromium、SwiftShader）で確かめたこと:

- 国を選ぶと、早い時代の技術に色が付き、後の時代は灰になる。
- `massFirearms` を選ぶと、横の欄に「段階: Demonstrated」、`adopted` の閾値の不足、「兵科: 🔫 musketeers — Demonstrated から ✓」が出る。前提の各技術にも、その国の段階が付く。
- `electrolyticIndustry` を選ぶと、兵科に「✈️ aviation — Demonstrated から」が出る（航空の条件の2つめ）。
- Economy を有効にした地図で `highTempFurnace` を選ぶと、Good に「Firebrick — Adopted から ✓」が出る。
- 分野の絞り込み（冶金）で、冶金のノードだけが残り、ほかはほぼ透明になる。
- 技術概要の行から「技術ツリーで見る」を押すと、その行の国と技術でツリーが開く。
- `vite build` で、`3d-force-graph` は別のチャンク（`techTree3dView-*.js`、236 kB）に分かれ、`index.html` からは読まれない。

### 3.9 Phase 1 の結果（2026-12-06）

作ったもの:

| ファイル | 中身 |
| --- | --- |
| [technologyTypes.ts](/src/generators/technologyTypes.ts) | `TechnologyDefinition.validity` / `supersededBy`、`TechnologyProgress.supersededYear` / `abandonment`、世界の条件の型 `TechnologyWorldGate`（`erroneousKnowledgeWorld` を足した） |
| [technologyDefinitions.ts](/src/generators/technologyDefinitions.ts) | `humoralTheory`・`therapeuticBloodletting`・`numericalClinicalMethod`（リストの最後に足した。前からある技術の評価の順は変わらない）。`getActiveTechnologyDefinitions()` は世界の条件を表で受ける |
| [technologyProgress.ts](/src/generators/technologyProgress.ts) | 古典古代・古代末期は `adopted` で始める。行を作る時の「もう置き換えられている」の判定、毎年の廃れ（`settleSupersededKnowledge()`）、`getStateMedicalDoctrine()`、国への書き出し、`currentTechnologyWorldGates()` |
| [medicalDoctrinePolicy.ts](/src/utils/medicalDoctrinePolicy.ts) | 医療の補正（`baseMedicalCareScales()`・`applyMedicalDoctrine()`）、実践の割合、廃れの遅さと進み方。純粋な関数と定数だけ |
| [erroneousKnowledgeSettings.ts](/src/simulation/erroneousKnowledgeSettings.ts) | 二つの世界の設定（§8.4） |
| [characterHealth.ts](/src/extensions/characters/characterHealth.ts) | `escalationScale` を分け、病気の人にだけ教えを掛ける。`resolveCharacterMedicalDoctrine()`（町の国 → 国籍の国） |
| [SimulationSettingsTab.tsx](/src/ui/components/tabs/options/SimulationSettingsTab.tsx) | 「誤った知識」のチェックと、廃れの速さ（%/年） |
| 技術ツリー（[techTree3dView.ts](/src/ui/technologyTree/techTree3dView.ts)・[TechnologyTreeDialog.tsx](/src/ui/dialogs/TechnologyTreeDialog.tsx)） | 誤った知識は八面体で、廃れるほど透ける。置き換える知識から誤った知識へ、赤い線と流れる粒。横の欄に「誤った知識」の説明、今も実践している割合、置き換える知識・置き換えた誤った知識 |

`State.medicalDoctrine` は、Phase 1 では `bloodletting` だけを書く。水銀療法と瘴気説は、そのノードを足す Phase 2・3 で書き始める。

確かめたこと:

- **設定がオフの地図は変わらない。** golden の Node の検査（`goldenParity.node.test.ts`）は、Phase 1 の前（`HEAD`）から既に記録と合っていなかった（`simulation.cells` など、技術と関係の無い所を含む）。そこで、`HEAD` と Phase 1 の作業の両方で同じ検査を走らせ、0日・30日・365日の地図を書き出して、節ごとの hash（`hashArchiveBytes()`）を比べた。すべての節が一致した。golden の記録は、この Phase では更新していない。
- **新しい地図（設定オン）**: ブラウザで、開始時に瀉血が全国で `diffused`、最初の年の評価の後に各国の `medicalDoctrine` が `{ bloodletting: 1 }` になった。2年進めてもエラーは出なかった。
- **ツリーの表示**: 表示の確認のために、ある国の `numericalClinicalMethod` を `adopted`、瀉血の `abandonment` を 0.6 に書き換えて開いた。瀉血の八面体が透け、数量的臨床観察から赤い線が伸び、横の欄に「今も実践している割合 40%」と置き換える知識が出た。
- テスト: 設定オフで行も教えも無いこと、中世の開始で瀉血が `diffused` で実践1、古典古代で `adopted`、置き換える知識の採用で毎年廃れて段階は下がらないこと、後から入る時に廃れ切った状態で入ること、オフに戻すと国から教えが消えること。

### 3.10 Phase 2 の結果（2026-12-06）

作ったもの:

| ファイル | 中身 |
| --- | --- |
| [technologyDefinitions.ts](/src/generators/technologyDefinitions.ts) | 水銀療法（`mercurialTherapy`、時代2、誤った知識）、細菌説（`germTheory`、時代5）、ヒ素系化学療法（`arsenicalChemotherapy`、時代6、サルバルサン）。どれも世界の条件 `erroneousKnowledgeWorld` の後ろにあり、リストの最後に足した。細菌説は、ヒ素系化学療法の前提なので Phase 3 から前に出した |
| [medicalDoctrinePolicy.ts](/src/utils/medicalDoctrinePolicy.ts) | 人の交わり（`contactMobility()`）、梅毒の圧力（`venerealDiseasePressure()`）、水銀の手に入りやすさ（`mercuryAvailability()`）、水銀中毒の死亡の危険（`mercuryToxicityDeathRisk()`）と定数 |
| [technologyProgress.ts](/src/generators/technologyProgress.ts) | 国の信号 `venerealDiseasePressure`（国でいちばん圧力の高い町）。`State.medicalDoctrine` に `mercurialTherapy`（実践の割合 × 水銀の手に入りやすさ）と `arsphenamine` を書き、`State.contactMobility` を書く。設定がオフなら両方を消す |
| [characterHealth.ts](/src/extensions/characters/characterHealth.ts) | 梅毒（`greatPox`）。成人だけがかかり、国に `contactMobility` が無い世界では候補に入らない。水銀療法（`CharacterAffliction.treatment`）の開始、健康の減り、悪化の緩和、水銀中毒の死亡の項と死因「Died of mercury poisoning」。サルバルサンで回復が上がる |

数値の出発点:

| 項目 | 値 |
| --- | --- |
| 梅毒の圧力 | 町の大きさ（3000人で0、10万人で1、対数）×（0.25 ＋ 0.75 × 人の交わり）、港は ×1.3 |
| 人の交わり（`contactMobility`） | 国が最後に `adopted` にした技術の時代で、0, 0.15, 0.5, 0.75, 0.85, 1…。戦争中は ＋0.2 |
| 梅毒そのもの | 選ばれやすさ 0.4、死亡 ×0.7、自然の回復 ×0.05、悪化 ×0.4 |
| 水銀療法 | 治療の始まりは年に「実践の割合」の確率。治療中は悪化 ×0.75、健康 −12/年、死亡の危険 0.02/年（5年かけて上がる）× 体の弱さ |
| 水銀の手に入りやすさ | Economy が無い時は 1。ある時は max(辰砂の在庫の割合 × 2, 水銀の工場があれば 1) |
| サルバルサン | 梅毒の回復 ×(1 ＋ 4 × 採用の割合) |

確かめたこと:

- **§9 の確かめ**: 10万人の港町で、中等症の梅毒の600人を30年追った（乱数は固定）。治療しない時の死者235人に対し、水銀療法を全員に行う時は319人。水銀は病状を抑えるが、命は救わない。
- **設定がオフの地図は変わらない。** Phase 1 と同じく、`HEAD`（Phase 1 の後）と Phase 2 の作業で golden の検査を走らせ、0日・30日・365日の節ごとの hash が全て一致した。
- **ブラウザ（新しい地図、大航海時代の開始、Economy あり）**: 最初の年の評価の後、各国の `contactMobility` が 0.50〜0.95 になり、2年目に人物の中に梅毒が出た。水銀療法は開始時に全国で `diffused` だが、この地図はどの国の市場にも `Cinnabar` の在庫が無く、`medicalDoctrine` に `mercurialTherapy` が出なかった（下の「残ったこと」）。ツリーでは水銀療法が八面体で出て、ヒ素系化学療法から赤い線が伸びた。
- テスト: 設定オフでは `contactMobility` を書かず梅毒にかからないこと、子どもはかからないこと、戦争中は人の交わりが高いこと、Economy の下で水銀の割合が辰砂と工場で決まること、水銀中毒の死因、サルバルサンで回復が増えること、圧力・人の交わり・水銀の手に入りやすさの関数。

残ったこと:

- Economy がある地図では、辰砂の在庫が無い国は水銀療法を実践しない（`mercuryAvailability()` が 0）。開始時に `diffused` で置かれても同じである。ツリーの横の欄の「今も実践している割合」は、水銀の手に入りやすさを掛ける前の割合を出している。辰砂の流通は Phase 4 で決める時に合わせて見直す。


### 3.11 Phase 3 の結果（2026-12-06）

作ったもの:

| ファイル | 中身 |
| --- | --- |
| [technologyDefinitions.ts](/src/generators/technologyDefinitions.ts) | 瘴気説（`miasmaTheory`、時代1、`wrongButUseful`）。前提は四体液説、置き換える知識は細菌説。開始は `known`、閾値は `urbanSanitationPressure`（Economy が無くても値がある）と学術・国庫 |
| [medicalDoctrinePolicy.ts](/src/utils/medicalDoctrinePolicy.ts) | `miasmaMunicipalTargetBonus()`（＋0.05 × 実践）、`miasmaOutfallExportMultiplier()`（×(1 ＋ 0.5 × 実践)、出口が無ければ1） |
| [urbanWaterTech.ts](/src/extensions/economy/generators/urbanWaterTech.ts) | `evolveWaterTechStocks()` の自治体の衛生の目標に足す |
| [urbanWaterSystem.ts](/src/extensions/economy/generators/urbanWaterSystem.ts) | 下流への汚れに掛ける。実践は町の国の `State.medicalDoctrine.miasma` から読む |

`State.medicalDoctrine.miasma` の書き出しは、Phase 1 の仕組み（`MEDICAL_DOCTRINE_TECHNOLOGIES`）のままで、ノードを足しただけで始まった。

§6.4 の初版にあった「`earlyPublicHealth` が病院のある町の `municipalSanitation` の目標を ＋0.1 する」という処理は、コードに無かった。そこで、目標の式（`evolveWaterTechStocks()`）に直に足した。

確かめたこと:

- **設定がオフの地図は変わらない。** `HEAD`（Phase 2 の後）と Phase 3 の作業で golden の検査を走らせ、0日・30日・365日の節ごとの hash が全て一致した。
- **ブラウザ（新しい地図、大航海時代の開始、Economy あり）**: 瘴気説は開始時に全国で `diffused`（時代の前線より前）。最初の年の評価の後、各国の `medicalDoctrine` が `{ bloodletting: 1, miasma: 1 }` になった。川へ出せる町288の下流への汚れの平均は 0.365 から 0.522 に、全602の町の上流からの汚れの平均は 0.081 から 0.099 に、自治体の衛生の平均は 0 から 0.020 に上がった（1年でほかの値も動くので、全部が瘴気説の分ではない）。ツリーの横の欄に「誤りだが役に立つ」と、置き換える知識の細菌説が出た。
- テスト: 実践が無い時に効果がちょうど0・1であること、実践で目標と下流への汚れが上がること、出口の無い町は変わらないこと、瘴気説が開始時に `known` で、`diffused` で実践1になること。

残ったこと:

- 大航海時代より後の開始では全国で実践1から始まり、下流への汚れが1.5倍になる。細菌説が採用されるまで続く。強すぎないかは、長い期間の観測で見る。


### 3.12 Phase 4 の結果（2026-12-06）

作ったもの:

| ファイル | 中身 |
| --- | --- |
| [mercurialTherapySupply.ts](/src/extensions/economy/generators/mercurialTherapySupply.ts) | 薬種商の年ごとの水銀（§6.3 の「Economy での材料」）。記録 `mercurialTherapySupply`（[chemistryTypes.ts](/src/extensions/economy/generators/chemistryTypes.ts) の `MercurialTherapySupplyRow`）。水銀プラントの後に走る（[simulation.ts](/src/extensions/economy/simulation.ts)） |
| [markets-generator.ts](/src/extensions/economy/generators/markets-generator.ts) | `addMercurialTherapyDemand()`。記録の量を取引の需要に足す |
| [technologyProgress.ts](/src/generators/technologyProgress.ts) | `getStateMercurialPractice()`（手に入りやすさを掛ける前の実践の割合）。水銀の手に入りやすさを記録から読む |
| [medicalDoctrinePolicy.ts](/src/utils/medicalDoctrinePolicy.ts) | 患者の割合・1人の量、`mercuryAvailability()` の `supplyCoverage`、薬学の人物の健康の上限の下げ |
| [characterHealth.ts](/src/extensions/characters/characterHealth.ts) | `resolveApothecaryMercuryDrag()`。病気でない時の健康の上限から引く。乱数は引かない |
| [extensionStateSlices.ts](/src/runtime/extensionStateSlices.ts)・[annualGates.ts](/src/extensions/economy/context/annualGates.ts) | 記録の保存の検査、年に一度の門 |

確かめたこと:

- **設定がオフの地図は変わらない。** `HEAD`（Phase 3 の後）と Phase 4 の作業で golden の検査を走らせ、0日・30日・365日の節ごとの hash が全て一致した。
- **ブラウザ（新しい地図、大航海時代の開始、Economy あり、3年）**: 24国・36の市場で、年に約1400人の患者の記録ができた。ところが、世界のどの市場にも辰砂が無く、材料の足りた割合は全国で0だった。この地図の辰砂の鉱床2つは、道・川・港から離れていて（`accessibility` 0.35）、鉱山は作られない（生成時は0.5以上。下の「残ったこと」）。
- 既存の探鉱の命令（`economy.mines.prospect`、0.35以上を開く）で鉱山を開いて同じ3年を進めると、辰砂は2つの市場に溜まった（9 → 15単位）が、ほかの市場へは運ばれなかった。3年目に、鉱山の市場を持つ国が足りた割合1、もう一国が0.06になり、その国々の `medicalDoctrine.mercurialTherapy` が1と0.06になった。
- テスト: 設定オフで何もせず何も書かないこと、在庫の辰砂で燻蒸して取引に需要を出すこと、薄い在庫では一部だけ足りること、記録から手に入りやすさを読むこと（在庫が無くても記録が決める）、患者の数、薬学の人物だけ健康の上限が下がること。

残ったこと:

- **辰砂が運ばれない。** 世界の需要は年に約0.07単位（70 kg）と小さく、辰砂の値（1 t で8）も安いので、商人の取引の採算に乗らない。史実の水銀は、少数の鉱山（Almadén、Idrija）から遠くまで運ばれた高価な品だった。辰砂を顔料（朱）として値を上げる、少量で高価な品を運ぶ取引を作る、などは取引の側の課題である。
- **辰砂の鉱山が開かない地図がある。** 鉱床が道から離れていると、生成時に鉱山が作られず、探鉱の命令を実行しない限り開かない。鉱山の側の課題で、水銀療法に限らない。
- 薬学・調剤の人物が、この地図の3年の間にいなかった。曝露はテストだけで確かめた。
- ツリーの横の欄の「今も実践している割合」は、手に入りやすさを掛ける前の値のまま（§3.10）。

### 3.13 Phase 0d の結果（2026-12-06）

作ったもの:

| ファイル | 中身 |
| --- | --- |
| [en.json](/src/i18n/locales/en.json)・[ja.json](/src/i18n/locales/ja.json) | `dialogs.technologyTree.effects.<id>`。99の技術すべての一行の説明 |
| [TechnologyTreeDialog.tsx](/src/ui/dialogs/TechnologyTreeDialog.tsx) | 横の欄の名前の下に出す（`#technologyTreeEffect`） |
| [technologyEffects.test.ts](/src/i18n/technologyEffects.test.ts) | 英語と日本語の両方で、技術の id と説明のキーが過不足なく一致し、空でなく、数字を含まないこと |

決めたこと:

- **キーは定義に書かず、id から決める。** §8.1 の `effectSummaryKey` は、99の定義すべてに同じ形のキーを書き写すだけになるので、足さなかった。名前のキー（`dialogs.technology.catalog.<id>`）と同じ決め方である。説明の抜けはテストで見つける。
- **書いた中身は、コードが今していることだけ。** 効果を読む関数が無い技術（`thermodynamics`・`highPressureChemicalApparatus` など）は「それ自体の効果は無い」と書き、次の段階を添えた。中世の基礎（`threeFieldAgriculture` など、開始の時に持つもの）も同じ。効果の関数はあっても、どこからも読まれていない `stagingAndOrbitalInsertion` は「今はまだ世界の何にも使われていない」と書いた。
- **段階は書かない。** 「`demonstrated` で銃兵」などの段階は、解禁の一覧（軍の兵科・Good）が段階つきで出すので、一行の説明には書かない。説明は解禁の一覧と同じことを言うこともあるが、Economy が無い地図では Good の一覧が出ないので、両方に残す。
- 誤った知識の説明は、害と、置き換える知識を書く（`therapeuticBloodletting`・`mercurialTherapy`・`miasmaTheory`）。

残ったこと:

- 説明はコードを読んで手で書いたので、効果を変えた時は説明も直す必要がある。テストは抜けと数字だけを見て、中身の正しさは見ない。

---

## 4. 「何が取れるか」の集め方

解禁の条件は今、コードの中の3か所にある。技術の定義に `unlocks` として書き写すと、二重に持つことになり、ずれる。そこで、表示の時に集める。

| 出どころ | 取れるもの | 集め方 |
| --- | --- | --- |
| 軍の兵科（`military-generator.ts` の既定の兵科の `requiresTechnology`） | 兵科（銃兵、砲兵、ライフル兵など）と、要る段階 | host から読める。純粋な関数 `listMilitaryTechnologyUnlocks()` を出す（済み、§3.8） |
| 軍の兵科の組み合わせの条件（`military-generator.ts` の航空の条件。`unit.type` が aviation の兵科に、`internalCombustionEngine ≥ adopted` と `electrolyticIndustry ≥ demonstrated` の両方を求める） | 航空の兵科 | 条件が関数の中に直に書かれている。条件を定数 `AVIATION_TECHNOLOGY_GATES` に出し、`military-generator.ts` と `listMilitaryTechnologyUnlocks()` の両方がそれを読む（済み、§3.8） |
| Good の `requiredTechnology`（Economy の `goods-generator.ts`）と、国ごとの条件（`Liquor` → `distillation`） | 作れる Good | Economy の中にある。host が Economy を import しないように、host 側に「解禁の一覧を返す関数」の登録口を作り、Economy が登録する（§8.3。済み、§3.8） |
| host の効果の関数（`getFourCourseRotationEffect` など、`technologyProgress.ts` の `get…Effect`） | 文章の効果（収量、橋の斜角の上限など） | 関数からは集められない。技術の id ごとに、一行の説明を多言語化のキー `dialogs.technologyTree.effects.<id>` に書く。数値は書かない（済み、§3.13） |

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
          + 0.5 × 医療の学術の厚さ（Academy の medicine）    ← 入れる（§11.2、2026-12-06）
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

- 重い症状ほど害を大きくする（§11.3、2026-12-06 に決めた）。史実では、失血が重い病人をさらに弱らせた。`s` に症状の重さの重み（`BLOODLETTING_SEVERITY_WEIGHT`。`mild` 0.5、`moderate` 1、`severe` 1.5、`critical` 2）を掛ける。`critical` は悪化の先が無いので、回復だけに効く。
- 病院（`burg.medicalCare` が 50 より大きい町）では、瀉血の実践は家庭より多かった。v1 では町ごとに差をつけない。

### 6.3 梅毒（`greatPox`）と水銀療法（`mercurialTherapy`）

**新しい病気 `greatPox`（梅毒）** を `AFFLICTION_CATALOG` に足す。

| 項目 | 値（出発点） | 理由 |
| --- | --- | --- |
| `sanitationWeight` | 0.1 | 衛生にほとんど関係しない |
| 感染の圧力 | 人の交わり（国の時代と戦争）× 町の大きさ（港で上げる）。下の式 | 性感染症。近世には軍と港を通じて広まった |
| `deathRiskMultiplier` | 0.7 | 慢性で長く続く。急には死なないが、末期には命を奪う |
| 回復 | 自然な回復はごく低い | 当時は治らない病気だった |
| 出てくる時期 | 全時代（§11.1、2026-12-06） | 古い時代は人の行き来も不特定多数との接触も少ないので、その分だけ感染しにくい。ただし古い時代でも、退廃的な大都市では起こり得る |
| かかる人 | 成人だけ | 性感染症なので、子どもは新しくかからない |

**感染の圧力**（`venerealDiseasePressure`、0〜1）は、二つの掛け算にする。

```text
pressure = cityFactor(町の人口) × (CITY_FLOOR + (1 − CITY_FLOOR) × contactMobility) × (港なら PORT_FACTOR)
cityFactor     = 町の人口の対数で 0〜1（数千人の町はほぼ0、10万人で1）
CITY_FLOOR     = 0.25   ← 人の交わりが最も少ない時代でも、大都市にはこれだけの圧力が残る
contactMobility（国ごと、0〜1）= 国が採用した技術の最も新しい時代で決める値 + 戦争中なら 0.2
                 時代0: 0、時代1: 0.15、時代2: 0.5（傭兵の軍。1495年の流行）、時代3: 0.75（遠洋の交易）、
                 時代4: 0.85、時代5以降: 1（鉄道・汽船）
```

- 古い時代の村はほぼ0、古い時代のローマのような大都市は 0.25 前後、近世の大きな港町は1に近い。
- `contactMobility` は host が年ごとの技術の評価で計算し、国に書き出す（`State.contactMobility`。設定がオフなら書かない）。Characters は、町の人口と港を pack から読んで掛ける。梅毒は、`contactMobility` のある国（設定がオンの世界）でだけかかる。こうすると、設定がオフの世界の病気の抽選は今と変わらない。
- 技術のシグナルの `venerealDiseasePressure` は、国の町のうち最も高い値を使う（水銀療法・ヒ素系化学療法の閾値）。
- 式と定数は [medicalDoctrinePolicy.ts](/src/utils/medicalDoctrinePolicy.ts) に置き、host と Characters が同じ関数を使う。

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

**Economy での材料（Phase 4、2026-12-06）**

薬種商は、水銀療法を実践する国の町ごとに、梅毒の患者の分の水銀を買う。

```text
患者（町・年）= 町の人口 × 0.01 × 梅毒の圧力 × 国の水銀療法の実践の割合（手に入りやすさを掛ける前）
1人・1年に要る量 = 水銀 0.1 kg（軟膏と丸薬）、または辰砂 0.05 kg（燻蒸）
```

- 毎年、町の市場の在庫から、まず `Mercury`（1単位 34.5 kg のフラスコ）、足りない分を `Cinnabar`（1単位 1 t）で使う（[mercurialTherapySupply.ts](/src/extensions/economy/generators/mercurialTherapySupply.ts)、水銀プラントの後）。国ごと・市場ごとの患者と、材料が足りた患者を、Economy の記録 `mercurialTherapySupply` に残す。
- 同じ量を、市場の取引の需要（`strategicDemandByMarket`。農具の需要と同じ口）に足す。辰砂の鉱山の無い国にも、商人が運ぶ。`Mercury` が世界に出てから（`cinnabarRoastingAndMercuryRecovery`）は `Mercury` を求める。
- **水銀の手に入りやすさ**は、前の年の記録で、材料が足りた患者の割合にする（`mercuryAvailability()` の `supplyCoverage`）。記録の無い最初の年は、今までどおり在庫（`cinnabarAccess`）と水銀プラントで決める。Economy が無ければ1。
- **治療する人の曝露**: 水銀療法を実践する国に住む、実践の付いた薬学・調剤の専門（`learning.medicine.apothecary`）を持つ人物は、病気でない時の健康の上限が、最大25（水銀療法の割合 × 25）下がる。死亡の項は足さない。上限は、衛生の悪い町の分（最大20）と合わせても55までなので、病気でない時の死亡のリスク（`CHRONIC_LOW_HEALTH_THRESHOLD` の20未満）には届かない。命より暮らしを削る害である。辰砂・水銀チェーンの設計書は「水銀プラントの汚染を人物の病気につながない」と決めているが、これはプラントの話で、治療の曝露は別である（§11 の8、2026-12-06）。
- 設定がオフの時、記録も取引の需要も書かない。オフにすると記録を消す。

### 6.4 瘴気説（`miasmaTheory`）— 誤りだが役に立つ

瘴気説は、病気を汚物や沼から出る悪い空気のせいにした。だから町は臭う汚物を片付け、下水に投資した（Chadwick の衛生改革、ロンドンの大下水道）。誤りが出たのは投資の量ではなく向きである。汚水溜めを廃して下水を川へ流し、その川から下流の町が飲み水を取った。ロンドンでは1848〜54年のコレラがかえって悪化した（Snow、1854年）。§11.4（2026-12-06 決定）。

効果は Economy の上下水道（[urbanWaterSystem.ts](/src/extensions/economy/generators/urbanWaterSystem.ts)）に入れる。どちらも、国の実践の割合（`State.medicalDoctrine.miasma`）`m` に比例する。

| 面 | 効果 | 場所 |
| --- | --- | --- |
| 役に立つ面 | 町の自治体の衛生（`municipalSanitation`）の目標に ＋0.05 × `m` | `evolveWaterTechStocks()` |
| 誤った面 | 川へ出せる町（`hasDownstreamOutfall`）の下流への汚れ（`downstreamPollutionExport`）を ×(1 ＋ 0.5 × `m`) | `computeUrbanWaterSystem()` |

- 下流の汚れは、既にある川の汚れの受け渡し（`upstreamPollutionImport`）で下流の町の `waterContamination` と飲み水（`drinkingWaterSecurity`）を悪くし、水の安全（`waterSecurity`）を下げる。
- 自分の町の汚れは、自治体の衛生が上がる分だけ下がる（下水の容量が増える）。害を受けるのは下流の町である。
- 細菌説（`germTheory`）が採用されると瘴気説は廃れ、両方の効果が消える。ただし、すでに上がった `municipalSanitation` は、ほかの値と同じ速さでゆっくり戻る。
- 瘴気のある場所（沼地・低地）を避ける面は、町の立地の話なので扱わない（§12）。
- Economy が無い地図では、上下水道の計算が無いので効果は無い。ノードは同じように広まる。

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
| `miasmaTheory` | 瘴気説 | wrongButUseful | 1 | `humoralTheory` | `germTheory ≥ adopted` | `urbanSanitationPressure`（`epidemicPressure` は Economy が無いと0なので使わない） |
| `numericalClinicalMethod` | 数量的臨床観察 | sound | 4 | `hospitalMedicine`、`experimentalNaturalPhilosophy` | — | `hospitalInstallations`、`medicine`（Academy）、`experimentRecord` |
| `germTheory` | 細菌説 | sound | 5 | `earlyPublicHealth`、`precisionInstrumentMaking`（顕微鏡） | — | `medicine`、`epidemicPressure`、`hospitalTrialYears` |
| `arsenicalChemotherapy` | ヒ素系化学療法 | sound | 6 | `organicChemistryAndDyes`、`germTheory` | — | `medicine`、`venerealDiseasePressure` |

史実の年（目安）: 四体液説は古代〜19世紀、瀉血は古代〜19世紀後半、水銀療法は1496年〜1910年代、瘴気説は古代〜1880年代、数量的臨床観察は1835年、細菌説は1860〜80年代、ヒ素系化学療法（Salvarsan）は1910年。

### 7.2 開始時の段階

| 開始の時代（Historical period） | `humoralTheory` | `therapeuticBloodletting` | `miasmaTheory` |
| --- | --- | --- | --- |
| 古典古代・古代末期 | `adopted` | `adopted` | `known` |
| 中世以降 | `diffused` | `diffused` | `known` |

開始の時代は、既存の開始時の段階の仕組み（`startStage` と、早い時代用の `EARLY_PERIOD_START_STAGE`）で与える。大航海時代より後の開始では、ほかの技術と同じく時代の前線（`HISTORICAL_PERIOD_FRONTIER_ERA`）で決まり、瘴気説（時代1）と水銀療法（時代2）は `diffused` で始まる。

途中まで進んだ地図で、誤った知識のノードが初めて評価に入る時。これは、新しい版で古い地図を開いた時と、§8.4 の設定（`technologyErroneousKnowledge`）を後からオンにした時の両方である。どちらも同じ初期化を通す。

- `seedTechnologyStartProfile()` は、生きている国に足りない行を毎年足す。そのため、新しいノードは開始時の段階で入る。
- 行を足す時に、置き換える知識が既に条件の段階にあれば、`abandonment = 1`、`supersededYear` をその年にして入れる（もう廃れている）。
- 設定をオフにすると、火薬の世界の条件と同じく、行を消す（`worldGates` の `erroneousKnowledgeWorld`。§8.4）。オンに戻した時は、上の初期化で行を作り直す。置き換える知識が既に採用されていれば、廃れ切った状態で入る。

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
```

効果の一行説明は、当初 `effectSummaryKey` を定義に足す案だった。名前（`dialogs.technology.catalog.<id>`）と同じく id から決まるキー `dialogs.technologyTree.effects.<id>` にしたので、定義には足さない（§3.13）。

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
  readonly technologyId: string;
  readonly minimum: TechnologyStage;
  readonly kind: "good" | "militaryUnit";
  readonly label: string; // Good name or military unit name
  readonly icon?: string; // military unit emoji
}
export function registerTechnologyUnlockProvider(provider: () => readonly TechnologyUnlock[]): () => void;
export function listTechnologyUnlocks(militaryUnits: readonly MilitaryUnit[]): TechnologyUnlock[];
```

Economy は、起動の時に Good の `requiredTechnology` から一覧を作る関数を登録する。軍の兵科は登録せず、呼ぶ側が地図の兵科（`options.military`）を渡す。兵科は Military Options で地図ごとに変えられるためである。効果の説明は解禁の一覧に入れず、横の欄の一行説明（§3.13）で出す。

### 8.4 設定

| 識別子 | 呼び名 | 場所 | 新しい地図 | キーの無い地図 |
| --- | --- | --- | --- | --- |
| `fmg-technology-erroneous-knowledge` | 誤った知識 | Options の Simulation settings（世界の設定。`.fmg` に保存） | オン（`NEW_WORLD_SETTING_DEFAULTS`） | オフ（今までの進み方を変えない） |
| `fmg-technology-erroneous-abandonment-rate` | 誤った知識の廃れの速さ | 同上 | 0.05/年 | 0.05/年 |

設定は [erroneousKnowledgeSettings.ts](/src/simulation/erroneousKnowledgeSettings.ts) にある。地図ごとに違う値を持つので、`options` ではなく世界の設定（`worldSettings`）にした。

オフにすると、火薬の世界の条件と同じ外し方をする。誤った知識と、それを置き換えるためだけの新しいノード（`numericalClinicalMethod` など）に、世界の条件 `erroneousKnowledgeWorld` を付ける。`currentTechnologyWorldGates()` がこれを読み、評価器・技術概要・技術ツリーが同じ値を使う。オフの国からは `state.medicalDoctrine` を消す。

---

## 9. 検証

- 時代の位置（`assignTechnologyRanks()`）: すべての前提の線が時間の正の向きに進むこと（実装済みのテスト [technologyGraph.test.ts](/src/ui/technologyTree/layout/technologyGraph.test.ts)）。
- 3D の配置の初めの位置と目標（`buildTechTree3dLayout()`）: 同じ技術グラフなら毎回同じ値になること、`fx` が時代の順に並ぶこと、分野の角度の目標が分野ごとに分かれること。
- 技術ツリーのダイアログ: 開いて閉じるのを繰り返しても、WebGL の文脈が残らないこと（ブラウザで確かめる）。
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
| 0a | 2D の配置の比較。**済み（2026-12-06）。その後 3D に改めたので、時代の位置と焦点の部分グラフだけを残した（§3.6）** | なし |
| 0b | 3D の試作。`3d-force-graph` を動的 import で読み、今の技術グラフを x＝時代・分野の角度で描く。`buildTechTree3dLayout()` とテスト、`domain` の割り当て。見た目と操作（回転・焦点・名前の出し分け）を確かめる。**済み（2026-12-06、§3.7）** | 0a |
| 0c | 技術ツリーのダイアログ（国の選択・絞り込み・横の欄）、解禁の一覧（軍の兵科・航空の条件の定数化・Good）。既存の技術だけを見せる。これで「火薬・冶金 → 銃」が図に出る。**済み（2026-12-06、§3.8）** | 0b |
| 0d | 効果の一行説明。各技術の `get…Effect` などの効果を読み、一行の説明（英語と日本語。数値は書かない）を書いて横の欄に出す。**済み（2026-12-06、§3.13）** | 0c |
| 1 | `validity` / `supersededBy` / `abandonment`、設定、`medicalDoctrinePolicy.ts`、`state.medicalDoctrine` の書き出し、`escalationScale` の分離。`humoralTheory`・`therapeuticBloodletting`・`numericalClinicalMethod`。瀉血の害。ツリーで誤った知識を見せる（八面体・置き換えの線・実践の割合）。**済み（2026-12-06、§3.9）** | 0c（図で確かめるため） |
| 2 | `greatPox`、`venerealDiseasePressure`、`mercurialTherapy`（辰砂の燻蒸）、水銀中毒の死亡の項、`germTheory`（`arsenicalChemotherapy` の前提なので 3 から移した）、`arsenicalChemotherapy`。**済み（2026-12-06、§3.10）** | 1 |
| 3 | `miasmaTheory`、自治体の衛生の目標と、下流への汚れ（`germTheory` は Phase 2 で足した）。**済み（2026-12-06、§3.11）** | 1 |
| 4 | Economy: 水銀療法で消費する `Cinnabar` / `Mercury` の量、薬種商の需要、治療する人の水銀の曝露。**済み（2026-12-06、§3.12）** | 2 |

Phase 0a〜0d は、誤った知識が無くても単独で役に立つ。最初に出す。Phase 1 は 0d を待たずに始められる。

---

## 11. 決めること

1. ~~梅毒（`greatPox`）が出てくる時期~~ → 全時代。人の交わりが少ない古い時代は感染しにくく、ただし大都市では起こり得る（2026-12-06、§6.3）。
2. ~~廃れの遅さ（`inertia`）に、Academy の医療の学術（`medicine`）を入れるか~~ → 入れる。文化と学術を半々にする（2026-12-06）。
3. ~~瀉血の害を、症状の重さで変えるか~~ → 重いほど強くする（2026-12-06、§6.2）。
4. ~~瘴気説が、水の安全への投資を遅らせるか~~ → 遅らせない。投資は増やし、その下水が川を汚して下流の町の飲み水を悪くする（2026-12-06、§6.4）。
5. ~~配置を自前にするかライブラリにするか~~ → 3D（`3d-force-graph`）にした（§3.6、2026-12-06）。
6. 解禁の一覧に、橋の斜角の上限（[bridgeSkewPolicy.ts](/src/utils/bridgeSkewPolicy.ts)）を入れるか。
7. 誤った知識をほかの分野にも広げるか。候補: 錬金術（`alchemy`、誤りだが蒸留・化学の前提になった）、占星術による暦の決定（農業）、天動説（航海。誤りだが実用には足りた）。v1 は医療だけにする。
8. ~~治療する人の水銀の曝露をどう扱うか~~ → 薬学・調剤の人物の健康の上限を下げる（2026-12-06、§6.3）。

---

## 12. 採らなかった案

- **段階を下げて廃れを表す。** 後続の技術の前提の判定まで止まるので採らない（§5.3）。
- **誤った知識を、正しい知識の「マイナスの効果」として持たせる**（例: `hospitalMedicine` の効果を時代によって下げる）。誤りが一つの技術として見えず、何に置き換わったかを図に出せないので採らない。
- **`Mercury` に、時代1から作れる手工業のレシピを足す。** [辰砂・水銀チェーン](./cinnabar-mercury-vertical-slice.md) は、二つの供給の経路を作らないと決めている。近世は `Cinnabar` の燻蒸で代える（§6.3）。
- **`d3.tree` で焦点図を木にする。** 70%のノードが親を複数持つので、祖先の複製か長い補助線が増える。
- **2D の段組み（自前の Sugiyama の方式、`@dagrejs/dagre`）で描く。** Phase 0a で比べて自前の方が良かったが、横に長すぎ、分野を帯に分ければ分野をまたぐ線がほかの分野を横切る（§3.6）。
- **3D で、力学に配置を任せきる**（`dagMode` も時代の固定も使わない）。古い技術と新しい技術が混ざり、発展の順が見えなくなる。
- **瘴気説で、水の安全への投資を減らす。** 史実では、瘴気説は上下水道への投資を増やした。誤りは投資の向き（下水を川へ流した）に出たので、そちらで表す（§6.4）。
- **瘴気説で、沼地や低地への投資や居住を避ける。** 町の立地の話で、技術の効果の外にある。
- **3D で、`dagMode('lr')`（前提をたどった段数で並べる）を使う。** 段数は時代とずれる（時代0の根から深い技術ほど先へ行く）。時代の位置は `assignTechnologyRanks()` で決める。
- 初版は「DAG 用のライブラリは足さない」と決めていた。2026-12-06 のレビューで比べることに改め、その後 3D に改めた。
