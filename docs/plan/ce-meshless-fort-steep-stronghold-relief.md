# CE meshless 砦（`fort`）の急峻な要害地形と高所の城 オーバーホール設計書

> **2026-12-23 の注意**: 岩体と比高の作り方は、[ce-meshless-natural-fort-terrain.md](./ce-meshless-natural-fort-terrain.md) の §4・§12 に置き換えた。生成の処理と監査 H0〜H6 は消した。岩体を描く部分は、前の保存データのために残る。

- 作成日: 2026-12-14
- 改訂日: 2026-12-15（§16 の判断 1〜6 を推した案で確定、H0〜H5 完了、H6 実施中）
- 状態: 設計確定・H0 完了（§17）・H1 完了（§18）・H2 完了（§19）・H3 完了（§20）・H4 完了（§21）・H5 完了（§22）・H6 実施中（§23、設定・UI・i18n と総合検証の 1 回目まで）
- 対象: CE meshless（`src/city-editor/generators/vector/`）の集落群 `fort`（`settlementGroup === "fort"`）の要害地形（`fortStrongholdRelief`）、城の立地探索、登城路、城壁の地形追従、2D/3D 描画
- 前提の設計書: [ce-meshless-fort-stronghold-terrain.md](./ce-meshless-fort-stronghold-terrain.md)（以下「T 設計」。Phase T0〜T5 実装済み）。本書は T 設計の §4.4（アーキタイプ別の比高）・§4.6（`Relief scale` 連動と上限）・§5.2（要害地点探索）・§5.3（街道・登城路）を置き換え、それ以外（2 段格子、侵食、`fortTerrain` 設定、水系先行の順序、門前土工、`castle-approach-fallback`）は引き継ぐ。
- 関連設計書:
  - 城を立体で構築する（段状の城、本書の §9 を置き換える）: [ce-meshless-fort-stepped-castle.md](./ce-meshless-fort-stepped-castle.md)
  - 城門アプローチと高さの規則 H1〜H6・B1〜B8: [ce-meshless-fort-approach-consistency.md](./ce-meshless-fort-approach-consistency.md)
  - 砦の構造・高低差: [ce-meshless-fort-structure-and-relief.md](./ce-meshless-fort-structure-and-relief.md)
  - 自然な起伏の基盤（`VectorRelief`）: [ce-meshless-natural-relief.md](./ce-meshless-natural-relief.md)
  - 地図の広がりと `frameScale` 不変性: [ce-meshless-widened-frame.md](./ce-meshless-widened-frame.md)
  - 河川と橋の角度規則: [bridge-skew-policy.md](./bridge-skew-policy.md)

---

## 1. 背景と目的

T 設計では「天然の要害」を目標に、砦の周りへ広域の起伏を作る仕組み（`fortStrongholdRelief`、`src/city-editor/generators/vector/relief.ts`）を入れた。しかし、実際に出てくる地形は丘陵程度のなだらかなものばかりで、急峻な地形がほとんど出てこない。

目標とする景観の例は、サンマリノのティターノ山にあるグアイタの塔（Guaita Tower）である。城のすぐ脇が約 200 m の断崖で落ち、反対側の緩い斜面に町と登り道がある。このように「高い所に城があり、少なくとも一方が断崖で、もう一方に登り口がある」地形を、比高の大小を変えながら作れるようにする。

本書の目的は次の 3 点である。

1. 比高の大きな地形（数十 m の丘から 200 m を超える岩山まで）を作れるようにする。比高は、城の頂部から麓の街道交点（`doc.site.center`）までの高低差を指す。
2. 断崖・痩せ尾根・岩峰・台地の崖縁など、急峻な地形を描けるようにする。
3. 高所に城を置き、そこへ実際に登れる道（車道・つづら折り・石段）をつなぐ。

---

## 2. 現状の実測と原因

### 2.1 実測（`buildFortStrongholdLattices` 単体、`elevationRelief = 1`、町の幅 800 m・生成範囲 4,000 m、中心 1.2 km 四方を 5 m 間隔で計測、3 シード）

| アーキタイプ | 高低差 | 最大傾斜 | 30° を超える面積 | 45° を超える面積 |
| --- | --- | --- | --- | --- |
| `spur-fort` | 71〜84 m | 40〜43° | 0.4% | 0% |
| `summit-crag` | 101〜111 m | 37〜40° | 1.0〜1.6% | 0% |
| `ridge-crest` | 95〜110 m | 43〜47° | 0.2〜0.7% | 0〜0.01% |
| `mountain-pass` | 74〜99 m | 54〜56° | 3.8〜4.4% | 1.1〜1.5% |
| `river-bend` | 56〜65 m | 61〜67° | 1.7〜2.1% | 0.4〜1.1% |
| `escarpment-edge` | 67〜83 m | 65〜67° | 2.5〜2.9% | 1.7〜2.0% |
| `coastal-headland` | 85〜96 m | 59〜61° | 2.9〜3.1% | 0.7〜0.9% |
| `lowland-moated` | 8〜11 m | 4.5〜5.2° | 0% | 0% |

さらに、T2 の 40 本評価（[ce-meshless-fort-terrain-t2-20261214.md](../analytics/ce-meshless-fort-terrain-t2-20261214.md)）では、城の候補地の突出度（周囲 60〜180 m の環との差）が 10.95〜18.24 m にとどまっている。

### 2.2 原因

なだらかになる原因は、高さを抑える仕組みが何重にも重なっていることにある。1 つだけ外しても急峻にはならない。

| # | 原因 | 場所 | 効果 |
| --- | --- | --- | --- |
| 1 | アーキタイプの山の高さが `30〜54 m` 程度で設計されている | `buildFortArchetypePlan`（[fortTerrainArchetypes.ts](../../src/city-editor/generators/vector/terrain/fortTerrainArchetypes.ts)） | 最初から丘陵の規模しか作らない |
| 2 | 格子 1 枚ごとの高低差を 110 m に抑え、超えた分は全体を同じ割合で縮める | `clampGridTotalRelief`・`FORT_STRONGHOLD_MAX_TOTAL_RELIEF_METERS` | `Relief scale` を上げても ×1〜×2 で頭打ちになり、形が変わらない |
| 3 | `Relief scale`（`elevationRelief`、既定 1）を `1 + (scale − 1) × 0.65` に弱めて掛ける | `buildFortStrongholdLattices` | ×8 でも実効 ×5.55 |
| 4 | 細かい格子の間隔が約 19 m で、Catmull-Rom 補間を使う | `buildTwoTierFortLattices`（[fortTerrain.ts](../../src/city-editor/generators/vector/terrain/fortTerrain.ts)）・`latticeHeight` | 1〜2 格子より短い断崖を表せず、崖が丸い斜面になる |
| 5 | 熱侵食で、隣り合う格子の傾きを `talusSlope = 1.45`（約 55°）以下にならす | `applyFortTerrainErosion` | 格子の上では 55° を超える崖が残らない |
| 6 | 城の候補地に「城の半径＋75 m の範囲で平均勾配 14% 以下で降りられる方位」を必須とする | `evaluateFortStrongholdSite`（[fortStrongholdSite.ts](../../src/city-editor/generators/vector/terrain/fortStrongholdSite.ts)） | 周囲が急な地点ほど候補から外れる |
| 7 | 麓のハブを城から `38〜108 m` の距離に置き、高低差 `14〜46 m` を最も高く評価する | `computeStrongholdOriginShift` | 城が麓の街道交点より 30 m 前後しか高くならない |
| 8 | 突出度の得点を 48 m で頭打ちにし、城内の高低差を 16 m（複郭 22 m）以内に制限する | `evaluateFortStrongholdSite` | 痩せた頂部・岩峰の上が候補から落ちる |
| 9 | 城門〜麓の上限として定義した `FORT_STRONGHOLD_MAX_GATE_RELIEF_METERS = 80` がどこからも使われていない | `fortTerrainArchetypes.ts` | 意図した「城門〜麓は 80 m まで」が実装されず、代わりに 2 と 7 が高さを決めている |
| 10 | 地形を「地形を作ってから良い地点を探す」順で作る | `applyRelief`（[editorInput.ts](../../src/city-editor/generators/vector/generation/editorInput.ts)） | 高く急な地点は、登り口・平らな頂部・水域の条件を同時に満たしにくく、探索で選ばれない |

根本の問題は 10 である。T 設計は、地形を乱数で作ってから要害の地点を探す。急峻な地形ほど条件を満たす地点が少ないため、探索と上限（6〜8）の調整を重ねるうちに、なだらかな地形へ寄っていった。

---

## 3. 目標と合格基準

### 3.1 景観の目標

- 城の頂部は平らで、城の郭（単郭または複郭）が収まる。
- 城の周り 16 方位のうち、少なくとも 3〜6 割が断崖または急斜面で守られている。
- 少なくとも 1 方位に登り口（尾根の付け根・台地の続き・崖の尾〔tail〕・鞍部）がある。
- 麓から城までの登城路は、車道のつづら折り、騾馬道（らばみち）、石段の徒歩道を組み合わせて実際につながる。
- 比高の大きさは「丘」「高地」「山岳」の 3 段階（§5）から選ばれ、`Relief scale` に比例して変わる。

### 3.2 数値の合格基準（H0 で計測方法を固め、H6 で判定する）

| 指標 | 識別子（新設） | 丘（`hill`） | 高地（`upland`） | 山岳（`mountain`） |
| --- | --- | --- | --- | --- |
| 城の頂部と麓の街道交点の高低差 | `castleRiseMeters` | 25〜70 m | 70〜160 m | 150〜320 m |
| 城の周りで最も高い断崖の高さ | `maxCliffMeters` | 8 m 以上 | 30 m 以上 | 80 m 以上 |
| 城から 300 m 以内で 45° を超える面積 | `steepShare45` | 1〜6% | 4〜15% | 8〜25% |
| 断崖・急斜面で守られた方位の割合 | `defensibleArcShare` | 0.3〜0.7 | 0.4〜0.85 | 0.5〜0.9 |

すべての段階に共通する基準は次のとおりとする。

- `verifyFortApproach` の違反 0 件（現行の 105 本監査 `fortApproachAudit.cli.test.ts` を維持）。
- CS の取り込み監査で `wallWaterViolations === 0`。
- 登城路が全シードでつながる（未接続の診断が 0 件）。
- `frameScale` を変えても同じシードなら地形と城の位置が同じ。
- 生成時間の中央値の増加が 300 ms 以内。
- `VectorRelief` の JSON が 60 KB 以内。
- 3D の地面の頂点数が `RENDER_BUDGET`（1,800,000 floats）以内。

---

## 4. 基本方針

### 4.1 「城の位置を先に決め、それに合わせて地形を作る」構築的生成へ切り替える

T 設計の「乱数で地形を作る → 要害を探す → 原点をずらす」をやめる。代わりに、最初に **要害の設計図**（`StrongholdBlueprint`、新設）を決める。

- 城の位置
- 頂部の高さ
- 断崖にする方位
- 登り口の方位
- 麓の街道交点の高さ

地形はこの設計図を満たすように組み立てる。これで、「高く急な地形ほど条件を満たす地点が見つからない」という §2.2-10 の問題が構造的になくなる。探索は、設計図どおりにできたかの確認（§7.5）に置き換わる。

### 4.2 地形を「柔らかい格子」と「岩体」の 2 層に分ける

| 層 | 表すもの | 表し方 |
| --- | --- | --- |
| 柔らかい格子（既存） | 山塊・谷・尾根の広がり、侵食で刻まれた支谷 | 既存の 2 段 `VectorReliefLatticePart` ＋ `noise`。侵食をかける |
| 岩体（新設） | 断崖・平らな頂部・段丘状の郭・崖の尾・首の堀の鞍部 | 新しい解析部品 `rock-mass`（§6）。格子の間隔によらず崖の縁を鋭く表す。侵食はかけない |

格子だけで断崖を表そうとすると、間隔（約 19 m）・補間・熱侵食（§2.2-4・5）に必ずならされる。断崖は「縁の線と、そこから下る面」として解析的に持つ。既存の門前土工 `platform`（`VectorEarthwork`、`edge: "cliff" | "slope"`、`ramp`）が同じ考え方で既に動いているので、その自然地形版として設計する。

### 4.3 高さの上限は「地形の上限」ではなく「登れるかどうか」で決める

全体の高低差を一律に縮める上限（110 m）は廃止する。高さを決めるのは次の 2 つとする。

- 比高の段階（§5）
- 登城路が予算内でつながるか（§8）

### 4.4 既存の契約は守る

- `VectorRelief`（`version: 1`）に新しい部品の種類を足すだけとし、既存の保存文書はそのまま読める。
- `fortTerrain`（既定 `"auto"`）、水系先行、門前土工、`castle-approach-fallback`、`verifyFortApproach` の仕組みはそのまま使う。

---

## 5. 比高の段階と `Relief scale`

### 5.1 比高の段階（`FortReliefClass`、新設）

| 段階 | 識別子 | `castleRiseMeters` の基準値（×1） | 山塊の高低差の上限 | 主な断崖の高さ | 登城路の構成（§8） |
| --- | --- | --- | --- | --- | --- |
| 丘 | `hill` | 25〜70 m | 160 m | 8〜30 m | 車道のみ |
| 高地 | `upland` | 70〜160 m | 320 m | 30〜100 m | 車道（つづら折り）＋必要なら石段の徒歩道 |
| 山岳 | `mountain` | 150〜320 m | 600 m | 80〜220 m | 車道は門前台地または外郭まで、そこから騾馬道・石段 |

山岳の上限 320 m・断崖 220 m は、グアイタの塔の約 200 m の断崖を含められる値として決めた。

段階は次の順で決める。

1. 利用者が段階を明示していれば、それを使う（判断 2）。
2. FMG 由来の砦（`settings.descriptor` あり）では、FMG の標高・周辺の起伏・バイオームから決める（§10）。
3. 単独起動では、アーキタイプごとの重み（§7.2）で抽選する。

### 5.2 `Relief scale`（`elevationRelief`、1〜8、既定 1）

- 弱める係数 0.65 を廃止し、段階の基準値に比例して掛ける。
- 高さの上限は次の 2 つだけとする。
  - 段階の上限: `castleRiseMeters` が 400 m、山塊の高低差が 800 m。
  - 登城路の予算（§8.3）で、登れる高さを超えた分は設計図を作る段階で丸める。
- 上限で丸めた時は、生成の診断 `fort-relief-capped`（新設）を出し、設定パネルの `Relief scale` 欄に実効値を表示する（例: 「城の比高 約 240 m（上限）」）。上限で効きが止まっていることを利用者が分かるようにする。

### 5.3 現在の定数の扱い

| 定数 | 扱い |
| --- | --- |
| `FORT_STRONGHOLD_MAX_TOTAL_RELIEF_METERS`（110） | 廃止する。山塊の上限は段階ごとの値（§5.1）にする |
| `FORT_STRONGHOLD_MAX_GATE_RELIEF_METERS`（80、未使用） | 廃止する。車道で登る高さの上限 `CART_LEG_MAX_RISE_METERS`（§8.3）に置き換える |
| `strongholdScale` の係数 0.65 | 廃止する |

---

## 6. 岩体の部品 `rock-mass`

### 6.1 型（`VectorReliefRockMassPart`、`src/city-editor/types/vector/relief.ts` に追加）

```ts
interface VectorReliefRockMassPart {
  kind: "rock-mass";
  id: string;
  /** Brow ring of the summit (cliff top). Closed, counter-clockwise, at most 96 points. */
  brow: Point[];
  /** Absolute summit level in metres. */
  summitMeters: number;
  /** Optional lower terraces inside or beside the summit (multi-ward shoulders), each with its own brow and level. */
  terraces?: { brow: Point[]; levelMeters: number }[];
  /** Face profile per brow edge run; edges not listed use `defaultFace`. */
  faces: { from: number; to: number; face: RockFace }[];
  defaultFace: RockFace;
  /** Access ramps: along each line the summit falls to the ground at `gradePercent` instead of the face. */
  access?: { line: Point[]; widthMeters: number; gradePercent: number }[];
  /** Seeded roughness of the brow and the face (metres), applied deterministically. */
  roughness?: { browMeters: number; faceMeters: number; seed: number };
}

type RockFace =
  | { kind: "cliff"; batterDegrees: number; talusRunMeters: number; talusDropShare: number }
  | { kind: "steep"; slopeDegrees: number }
  | { kind: "slope"; runMeters: number };
```

### 6.2 高さの合成

現行の `naturalHeightFunction` は全部品の和である。`rock-mass` は和ではなく **「地面と比べて高い方」** で合成する。

```text
ground(p)  = Σ lattice + noise + preset          (既存)
rock(p)    = rock-mass の高さ（頂部・段丘の内側は level、外側は面の断面で下がる）
natural(p) = max(ground(p), rock(p))
```

合成の順序は次のとおりとする。

- `rock-mass` は和の部品のあとに評価する。
- その後に `castle-landform`（要害地形の上では作らない）と `earthworks`（門前の `platform`・`ditch`）を評価する。
- 頂部の内側は `summitMeters` で平らになるため、§2.2-8 の城内高低差の問題は作り方の上で起きない。

### 6.3 面の断面

`brow` から外へ距離 `d` の点の高さは、面の種類で決める。

- `cliff`: 傾き `tan(batterDegrees)`（既定 75〜85°）で下がり、崖錐（`talusRunMeters`）の区間で緩む。地面に当たった所で終わる。崖錐が受け持つ高さの割合は `talusDropShare` で決める。
- `steep`: 一定の傾き（40〜60°）。
- `slope`: `runMeters` で地面へ滑らかにつなぐ（既存の `platform` の `slope` と同じ）。
- `access`: その線の近くでは面の代わりに勾配 `gradePercent` で下がる。崖に切れ目ができ、そこが崖の尾・登り口になる。

### 6.4 部品の数と検証

- 1 文書の `rock-mass` は 4 個以内、`brow` は 1 個あたり 96 点以内、`terraces` は 3 個以内とする。
- `validVectorRelief`（`src/city-editor/generators/vector/validation/environment.ts`）に型と上限の検査を足す。
- `share.ts` の共有経路に通す。
- この部品を持たない古い文書は、そのまま通る。

### 6.5 高さの評価の速度

- `brow` の外接矩形と、面の最大の届く距離（頂部の高さ÷傾き＋崖錐）で、遠い点を早めに除外する（`platformHeight` と同じ方法）。
- 縁までの距離は、点数 96 以内の線分の走査で求める。
- 呼び出し回数の多い `vectorTerrain`・道路の勾配検査・3D の地面では、既存のキャッシュ（`invalidateVectorTerrain`）を使う。
- H1 で、1 回あたり 2 µs 以内を目標に計測する。

---

## 7. 地形の組み立て

### 7.1 組み立ての順序

```mermaid
flowchart TD
  A["1. 水系（川・海岸）と街道の入口を確定（既存）"] --> B["2. 城の大きさを確定（castleM2・単郭/複郭）"]
  B --> C["3. 段階・アーキタイプを決定（§5.1・§7.2）"]
  C --> D["4. 要害の設計図 StrongholdBlueprint を決定（§7.3）"]
  D --> E["5. 設計図に合わせた山塊を格子に作り、侵食をかける（§7.4）"]
  E --> F["6. 岩体 rock-mass を置く（頂部・断崖・段丘・登り口）"]
  F --> G["7. 確認（§7.5）。不合格なら設計図を変えて最大 3 回やり直す"]
  G --> H["8. 登城路・街道（§8）→ 城壁・門前土工（§9）→ 検証"]
```

### 7.2 アーキタイプの再定義

既存の 8 種は、設計図の型として作り直す。「天然の要害」の幅を広げるため、急峻な型を 4 種追加する（判断 3）。

| アーキタイプ | 断崖の方位 | 登り口 | 既定の段階の重み（丘 / 高地 / 山岳） | 実在の類型 |
| --- | --- | --- | --- | --- |
| `spur-fort` | 先端と両側（3 方） | 付け根の鞍部（首の堀） | 20 / 55 / 25 | 尾根突端城（*Spornburg*） |
| `summit-crag` | 全周の 6〜8 割 | 1 本の尾根またはつづら折り | 10 / 45 / 45 | 山頂の岩峰の城 |
| `ridge-crest` | 長軸の両側 | 稜線の一端 | 10 / 50 / 40 | 痩せ尾根の連郭 |
| `mountain-pass` | 谷に面した側 | 山側の棚 | 0 / 50 / 50 | 峠を扼す城 |
| `river-bend` | 川に面した側 | 湾曲の首 | 30 / 55 / 15 | 嵌入曲流の岩岬 |
| `escarpment-edge` | 低地側の一方 | 台地側（背後） | 25 / 50 / 25 | 崖縁の城 |
| `coastal-headland` | 海側の 3 方 | 地峡 | 25 / 50 / 25 | 海崖の岬 |
| `lowland-moated` | なし | 全周 | 100 / 0 / 0 | 低地の水城（変更なし） |
| `crag-and-tail`（新） | 3 方 | 長い尾（tail）。町や軍営を置ける緩斜面 | 20 / 60 / 20 | 岩峰と尾（エディンバラ城の城岩） |
| `cuesta-crest`（新） | 片側（急崖） | 反対側の緩い背面（流れ盤） | 0 / 40 / 60 | ケスタの頂（ティターノ山・グアイタの塔） |
| `mesa`（新） | 全周 | 1〜2 本の切り通し・石段 | 20 / 60 / 20 | 凝灰岩台地の城郭都市（オルヴィエート型） |
| `pinnacle`（新） | 全周の 8〜9 割 | 細い岩稜・橋・石段 | 0 / 30 / 70 | 孤立した岩塔の城 |

新しい 4 種は、`fortTerrain` の選択肢と自動抽選の重み（T 設計 §3.2 の表）に加える。内陸・標準の重みは次の案とし、H2 で調整する。

| アーキタイプ | 重み |
| --- | --- |
| `spur-fort` | 17 |
| `summit-crag` | 13 |
| `ridge-crest` | 11 |
| `mountain-pass` | 9 |
| `escarpment-edge` | 8 |
| `crag-and-tail` | 12 |
| `cuesta-crest` | 10 |
| `mesa` | 6 |
| `pinnacle` | 4 |
| `lowland-moated` | 10 |

### 7.3 要害の設計図（`StrongholdBlueprint`、新設）

設計図で決める値は次のとおりとする。

| 項目 | 決め方 |
| --- | --- |
| 城の位置 `castlePoint` | 麓の街道交点（`doc.site.center`）から距離 `R` の位置に置く。`R` は段階で決め、丘 120〜250 m、高地 200〜400 m、山岳 280〜500 m とする。方位は次の範囲から選ぶ: 街道の入口の方位を避けた範囲（川・海岸がある時は同じ岸・水域から 6 m 以上離れる範囲）。`vectorTownExtent(doc)` の内側に収め、`frameScale` に依存させない |
| 頂部の高さ `summitMeters` | 麓の街道交点の高さに `castleRiseMeters`（段階の基準値 × `Relief scale`、§5.2 の上限で丸める）を足す |
| 頂部の形 `brow` | 城の郭の外形（`buildFortCurtainPolygon` が作る輪郭の予定）を、壁の外の余地（3〜8 m）だけ広げ、乱れ（`roughness`）を足す。複郭なら一段低い段丘（`terraces`）を足す。段丘は内郭より 8〜30 m 低くする |
| 断崖の方位 | アーキタイプの表（§7.2）に従う。水域がある時は水側を断崖にする |
| 登り口の方位 `accessBearing` | 麓の街道交点に向く側から選ぶ（`crag-and-tail`・`cuesta-crest` は尾・背面の向き） |
| 門前台地 `gatePlateau` | 登り口の上端に置く、緩い（8% 以下）平場。軍営（`camp`）と門前支援小屋（`supportHuts`）、外郭を置く。高地・山岳では、頂部より「段階の値（高地 10〜30 m、山岳 20〜60 m）」と「比高 − `CART_LEG_MAX_RISE_METERS`」の大きい方だけ低い位置にする。車道は門前台地までしか登らないので、比高 320 m の山岳では門前台地は頂部より 160 m 低くなる（H2 で訂正、§19） |

### 7.4 山塊（柔らかい格子）

- 既存の `FortTerrainOp` で、城の下に山塊、麓の街道交点の周りに谷・平地、外縁に周りの山並みを作る。山塊の高さは、頂部の高さから断崖の高さを引いた値に合わせる。
- 山塊は設計図で決めた高さに合わせて作るので、「格子 1 枚ごとに縮める」処理は要らない。段階の上限（§5.1）を超えた時だけ、城から遠い所の高さを下げる。
- 熱侵食の `talusSlope` は格子の層だけにかける。断崖は `rock-mass` が受け持つので、今の値でよい。
- 麓の街道交点の周り（半径 60 m）は 3% 以下の勾配に整える。今の「原点をずらして麓を合わせる」処理（`computeStrongholdOriginShift`・`shiftFortRelief`）は要らなくなり、廃止する。

### 7.5 確認

組み立てた地形に対して次を確かめる。満たさない時は、設計図の方位・距離・段階を変えて最大 3 回やり直す。それでも満たさない時は、段階を 1 つ下げる。

1. 頂部の内側の高低差 1 m 以内（作り方で保証されるが、ほかの部品との干渉を確かめる）。
2. 水域の離隔（`FORT_STRONGHOLD_WATER_CLEARANCE_METERS` = 6 m）と、同じ岸の条件。
3. 登城路の事前見積もり（§8.3）が予算内。
4. 守られた方位の割合（`defensibleArcShare`）が段階の範囲内。

既存の `evaluateFortStrongholdSite` は、この確認と計測（§12）に使う関数として残す。勾配 14% の必須条件と、高低差 14〜46 m を最も高く評価する重みは外す。

---

## 8. 登城路

### 8.1 道の種類

| 種類 | 勾配の上限 | 道の幅 | 使う所 | 既存の実装 |
| --- | --- | --- | --- | --- |
| 車道 | 10%（`CART_GRADE`） | 既存の街道 | 麓の街道交点から門前台地まで | `gradedRoute`・ヘアピン（`HAIRPIN_*`） |
| 騾馬道 | 18%（新設 `MULE_GRADE`） | 3 m | 門前台地から外郭・城門まで（山岳） | `gradedRoute` の `limit` 引数 |
| 石段の徒歩道 | 歩く区間 15%、それを超える区間は石段 | 2〜3 m | 崖の切れ目・岩稜を登る最後の区間 | 道の種類 `lane` と石段（`LANE_STAIR_GRADE` = 0.15、`reliefStreets.ts`） |

### 8.2 段階ごとの構成

| 段階 | 構成 |
| --- | --- |
| 丘 | 車道で城門まで（現行どおり）。城門アプローチの型は現行の組み合わせ表に従う |
| 高地 | 車道のつづら折りで門前台地まで。門前台地から城門まで 30 m 以上ある時は騾馬道または石段 |
| 山岳 | 車道で門前台地まで（`CART_LEG_MAX_RISE_METERS` まで）。そこから騾馬道で外郭の門、さらに石段で内郭へ |

### 8.3 予算

| 項目 | 予算 |
| --- | --- |
| 車道で登る高さ（`CART_LEG_MAX_RISE_METERS`） | 160 m（10% で約 1.6 km。ヘアピンを使い、城から 600 m 四方に収める） |
| 騾馬道・石段で登る高さ | 160 m |
| 登城路の合計の長さ | 2.5 km 以内 |
| 探索の範囲 | `gradedRoute` の `bounds` を「麓の街道交点・門前台地・城を含む矩形＋120 m」とし、`maxExpansions` を車道 120,000・騾馬道 40,000 にする（H4 で計測して決める） |

設計図を作る段階（§7.3）で、まっすぐ登る距離と予算から登れる高さを見積もる。足りない時は、門前台地を高くするか、`castleRiseMeters` を丸める。

H2 の実装では、比高の上限を `min(STRONGHOLD_MAX_RISE_METERS, CART_LEG_MAX_RISE_METERS + FOOT_LEG_MAX_RISE_METERS)`（320 m）とし、門前台地の深さを §7.3 の式で決める。これで、車道で登る高さは常に 160 m 以内に収まる。

### 8.4 道と地形の整合

- 登り口（`access`）の線は、設計図の段階で車道・騾馬道の通り道として予約する。
- 車道が `rock-mass` の断崖を横切ることは禁止する。勾配の検査は `reliefRoutes.ts` の既存の最急勾配の計測（`steepest`）で行う。
- 石段の区間は既存の石段の描画を使う。
- 山頂を避ける迂回（`rerouteApproachesOnRelief` の `avoidZone`）は、街道が頂部・断崖を貫かないために残す。対象は「頂部の `brow` ＋断崖の届く範囲」に広げる。

---

## 9. 城壁・城内・城外

- **城壁を崖縁に沿わせる**: `buildFortCurtainPolygon`（[fortCurtain.ts](../../src/city-editor/generators/vector/generation/fortCurtain.ts)）は、`rock-mass` があれば `drawToBrow` の探索の代わりに `brow` を直接使う。壁の外面は崖縁から内側へ 2〜4 m 下げる（崖の上に壁の基礎を置くため）。
- **複郭**: 内郭を頂部（`summitMeters`）に、外郭を段丘（`terraces`）または門前台地に置く。`buildFortMultiWardPlan` の `heightAt` による配置は、段丘の位置を優先する。内郭と外郭の間の坂は、既存の内部の坂（`INNER_RAMP_MAX_GRADE` = 20%）で足りない時は石段にする。
- **城門アプローチ**: 型は登り口の地形で決める。
  - 首の堀の鞍部 → `crag-viaduct` または `barbican-moat`
  - 尾・背面 → `graded-ramp`
  - 細い岩稜 → `crag-viaduct`（橋脚の高さは 30 m 以内）

  門前土工（`platform`・`ditch`）と H1〜H6・B1〜B8 は既存の仕組みのまま使う。
- **城外**: 軍営（`camp`）・門前支援小屋（`supportHuts`）・軍営の通り（`compound:camp-street:*`）は門前台地に置く。勾配 8% を超える土地と断崖の届く範囲には置かない。
- **樹木**: 断崖・45° を超える斜面には森林を置かない。既存の森林生成（`forest.ts`）に傾きの除外を足す。

---

## 10. 水辺と FMG 由来の砦

### 10.1 川と海

- **川**:
  - 新しい川沿いの型として、川に面した側を断崖にする（`river-bend`・`mountain-pass`）。
  - 崖の下と川の間に 4 m 以上の岸を残し、川床の単調な下り（`monotonicDownstream`）を守る。
  - 城壁は崖の上にとどまるので、AGENTS.md の「水辺の都市と城壁」の規則（非河川水域へ 2.0 m を超えて入り込まない、川に沿って水中を走らない）を満たす。
  - 橋は `bridgeSkewPolicy.ts` の角度の上限に従う。断崖の谷を渡る高い橋は作らない。
- **海**:
  - `coastal-headland` は海側を断崖にする。崖の下端は汀線から海側に置き（崖が海に直接落ちる）、海の中の高さは既存の処理で 0 m 以下に抑える。
  - 城壁の離隔は、`brow` を汀線から 6 m 以上内側に置くことで保証する。

### 10.2 FMG 由来の砦（`settings.descriptor` あり）

FMG の 17×17 の格子（`fmgRelief`）は土台として残す。その上に、設計図に従って山塊の差分（平均 0）と `rock-mass` を重ねる。

段階は FMG から次のように決める。

| FMG の条件（城の地点の周り） | 段階 |
| --- | --- |
| 17×17 の格子の高低差が 25 m 未満、かつ平均の標高が 100 m 未満 | 丘（`lowland-moated` の重みを上げる） |
| どちらでもない | 高地 |
| 平均の標高が 350 m 以上、または格子の高低差が 80 m 以上 | 山岳 |

この表は、現行の `fmgStrongholdReliefScale` の境界値を引き継いでいる。

FMG の格子で既に高低差がある時は、その分を `castleRiseMeters` に含めて数える（二重に高くしない）。

---

## 11. 描画

### 11.1 3D

- **地面の格子**: `renderData.ts` は地図の幅を最大 384 分割した格子（地図の幅 4 km なら約 10 m 間隔）で地面を作る。`rock-mass` の `brow` と崖の下端の線をまたぐ格子は、建物の切り土と同じ仕組み（`refined`）で 1〜2 m まで細かくする。これで崖の縁がぎざぎざにならない。
- **頂点数**: 細分は崖の線の近くに限るので、崖の線 1 km あたり 3 万頂点程度の増加を見込む。H5 で `RENDER_BUDGET` 内に収まることを計測する。
- **色**: 傾き 1:1 を超える面を灰色の岩にする既存の着色（`renderData.ts` の `rock`）をそのまま使う。断崖の面に地層の縞（高さに応じた明暗）を加えるかは、H5 で目視して決める（任意）。

### 11.2 2D

- 断崖の区間では等高線（`contours`）が重なって黒い帯になる。そこで、`rock-mass` の断崖の区間では等高線を省き、代わりに崖記号（`brow` に沿った短いけばの列）を描く。描画は `documentSvg.ts` に足す。
- 登城路の石段の区間は、既存の石段の記号で描く。

---

## 12. 計測

T0 のハーネス（`fortTerrainMetrics.ts`・`fortTerrainAudit.cli.test.ts`）に次の指標を足す。

- `castleRiseMeters`（城の頂部と麓の街道交点の高低差）
- `maxCliffMeters`（`brow` に沿って測った断崖の高さの最大）
- `steepShare45`・`steepShare60`（城から 300 m 以内で 45°・60° を超える面積の割合）
- `defensibleArcShare`（既存の指標を、断崖を数えるように拡張）
- `accessRouteLengthMeters`・`accessRouteKinds`（車道・騾馬道・石段の長さ）
- `terrainRenderFloats`（3D の地面の floats 数）
- `reliefJsonChars`・`generationMs`

計測の対象は「11 アーキタイプ × 3 段階 × 3 シード」と `lowland-moated`（丘のみ）の 3 シードを合わせた 102 本とする（H2 で訂正、§19）。全量出力が 2 MB を超える時は `docs/analytics/raw/` へ出力し、記録の md と SHA-256 の一覧をコミットする。

---

## 13. 設定・UI・保存互換

- **段階の設定**（判断 2 で確定）: `fortRelief`（`"auto" | FortReliefClass`、新しい地図での既定値 `"auto"`）を `GenerationSettings` と `VectorGenerationSettings` に足す。CE meshless の設定パネル（`VectorCitySettingsPanel.ts`）の「砦の地形（`fortTerrain`）」の下に置き、`fortTerrain` が有効な時だけ使えるようにする。mesh-first（`CityEditorPage.ts`）には出さない。
- **`Relief scale` 欄の表示**: 実効の `castleRiseMeters` と、上限で丸めたかどうかを表示する（§5.2）。
- **i18n**: `src/i18n/locales/editors.ja.json`・`editors.en.json` に、新しいアーキタイプ 4 種、段階 3 種、表示文を足す。
- **保存互換**:
  - `rock-mass` を持たない既存の文書は、そのまま読める。
  - 既存の文書を開き直しても、地形は保存された `VectorRelief` のまま変わらない（T 設計の判断 3 を引き継ぐ）。
  - 生成し直すと新しい地形になる。
  - 共有レシピ（`decodeVectorShare`）には `fortRelief` を足す。

---

## 14. リスクと対策

| # | リスク | 対策 |
| --- | --- | --- |
| 1 | `max` 合成が既存の和の前提（`reliefHeightFunction` を使う所）と食い違う | 合成を `naturalHeightFunction` の 1 か所に閉じ込め、呼び出し側は変えない。`fortStrongholdSite.ts` の `part.kind === "preset"` のように部品の種類で分岐する所を H1 で洗い出す |
| 2 | 車道のつづら折りの探索が遅い・つながらない | 予算（§8.3）を設計図の段階で見積もり、範囲を限った探索にする。つながらない時は騾馬道・石段へ切り替え、それでも駄目なら段階を下げる |
| 3 | 断崖の周りで 3D の頂点数が予算を超える | 細分を崖の線の近くに限り、超える時は既存の段階的な粗化（間隔 2 倍・4 倍）に任せる。H5 で最大の山岳ケースを計測する |
| 4 | 城門アプローチの監査（105 本）が退行する | 登り口の形を設計図で決めるので、門前の地面は今より平らになる見込み。H4 で全件を再監査する |
| 5 | 城外の軍営が門前台地に収まらない | 門前台地の面積を、軍営の必要面積（`fortCompound.ts`）から設計図の段階で決める。足りない時は尾・背面に沿って伸ばす |
| 6 | 新しいアーキタイプで選択肢が増え、`castle.approachMode`・`castle.siteTerrain` との組み合わせ表が崩れる | 組み合わせ表（approach-consistency §5）に新しい 4 種の行を足し、`resolveFortTerrainArchetype` の絞り込みに入れる |
| 7 | `frameScale` で地形が変わる | 設計図の距離・格子の範囲を `vectorTownExtent(doc)` と `rangeExtentMeters` だけから決める（既存の規則を守る）。H6 で `frameScale` 1・2 の一致を検査する |

---

## 15. 実装の段階（H0〜H6）

| 段階 | 内容 | 主な対象 | 完了の基準 |
| --- | --- | --- | --- |
| **H0** | 計測の拡張とベースライン | [fortTerrainMetrics.ts](../../src/city-editor/generators/vector/validation/fortTerrainMetrics.ts)・[fortReliefH0Audit.cli.test.ts](../../src/city-editor/generators/vector/validation/fortReliefH0Audit.cli.test.ts) | §12 の指標で現行の 8 アーキタイプ × 3 シードを計測し、記録を `docs/analytics/` に残す。**完了（2026-12-14、§17）** |
| **H1** | `rock-mass` の部品と `max` 合成 | `types/vector/relief.ts`・`relief.ts`・`validation/environment.ts`・`share.ts` | 単体テストで次を確かめる: 頂部の平ら・面の断面・登り口・評価の速度（2 µs 以内）・検証・保存と読込。**完了（2026-12-14、§18）** |
| **H2** | 比高の段階・設計図・山塊の組み立て、新しいアーキタイプ 4 種 | `fortTerrainArchetypes.ts`・`fortTerrain.ts`・新設 `strongholdBlueprint.ts`・`relief.ts`・`generationSettings.ts` | 102 本で §3.2 の地形の指標（`castleRiseMeters`・`maxCliffMeters`・`steepShare45`・`defensibleArcShare`）を満たす。110 m の上限と 0.65 の係数を外す（結果は §19） |
| **H3** | 生成の流れの差し替え（設計図 → 地形 → 確認）と原点ずらしの廃止 | `editorInput.ts`・`fortStrongholdSite.ts`・`castle.ts` | 単独・川・海・FMG の各経路で城が設計図の位置に建ち、`frameScale` 1・2 で一致する。**完了（2026-12-14、§20）** |
| **H4** | 登城路（車道・騾馬道・石段）、城門アプローチ、城壁の崖縁追従、複郭の段丘 | `reliefRoutes.ts`・`fortApproach.ts`・`fortCurtain.ts`・`castle.ts`・`fortCompound.ts` | 登城路が全件つながる。`fortApproachAudit.cli.test.ts` で違反 0 件。新しい 4 種を組み合わせ表に入れる。**完了（2026-12-14、§21）** |
| **H5** | 描画（3D の崖の細分、2D の崖記号）、樹木の除外 | `renderData.ts`・`documentSvg.ts`・`forest.ts` | 山岳の最大ケースで `RENDER_BUDGET` 内に収まり、2D/3D の目視で崖の縁が鋭く、等高線が潰れない。**完了（2026-12-14、§22。3D の目視は H6 へ）** |
| **H6** | 設定・UI・i18n と総合検証 | `VectorCitySettingsPanel.ts`・`editors.{ja,en}.json`・CS の取り込み監査 | §3.2 の全基準を満たす。`wallWaterViolations === 0`。生成時間・JSON・描画の予算内。**実施中（2026-12-15、§23。設定・UI・i18n と総合検証の 1 回目は済み。§3.2 の地形の基準と残った不具合が未了）** |

---

## 16. 確定した判断（2026-12-14）

判断 1〜6 は、すべて推した案 A で確定した。

| # | 判断 | 確定した案 | 採らなかった案 |
| --- | --- | --- | --- |
| 1 | 断崖の表し方 | **A: 解析部品 `rock-mass` を新設し、`max` で合成する** | B: 細かい格子を 129×129 にし、崖の区間だけ侵食を止める（JSON が約 4 倍、崖の縁は約 9 m 間隔のまま） |
| 2 | 比高の段階を利用者が選べるようにするか | **A: `fortRelief`（`auto`・`hill`・`upland`・`mountain`、既定 `auto`）を足す** | B: 設定は足さず `Relief scale` だけで調整する（自動抽選で山岳が出ても、利用者が丘に固定できない） |
| 3 | 新しいアーキタイプ 4 種（`crag-and-tail`・`cuesta-crest`・`mesa`・`pinnacle`）を足すか | **A: 足す** | B: 既存の 8 種の中で岩体の形を変えて表す（選択肢は増えないが、グアイタの塔のような片側だけの断崖が `escarpment-edge` と区別できない） |
| 4 | 110 m の上限の扱い | **A: 廃止し、段階の上限と登城路の予算で決める** | B: 上限を 600 m に上げるだけにする（縮める処理が残り、形が変わらない問題は残る） |
| 5 | 山岳の登城路 | **A: 車道は門前台地まで、そこから騾馬道・石段** | B: 城門まで車道で登らせる（高さ 300 m で約 3 km のつづら折りになり、地図に収まらない例が出る） |
| 6 | 自動抽選の既定の段階 | **A: §7.2 の重み（高地が中心、山岳は 2〜7 割）** | B: 既定は高地に固定し、山岳は明示した時だけ |

---

## 17. H0 の結果（2026-12-14）

記録は [ce-meshless-fort-relief-h0-20261214.md](../analytics/ce-meshless-fort-relief-h0-20261214.md)（全量 JSON 26 KB、SHA-256 `7f755f0563d316dfbc779a724dc9989b60d15f56cbb108697a5b4ad4de1adf1a`）。

### 実装

[fortTerrainMetrics.ts](../../src/city-editor/generators/vector/validation/fortTerrainMetrics.ts) に次の関数を追加した。

| 関数 | 内容 |
| --- | --- |
| `sampleStrongholdReliefMetrics` | 城の比高 `castleRiseMeters`、断崖 `maxCliffMeters`（60°）と急斜面 `maxSteepDropMeters`（45°）の高さ、断崖の方位割合 `cliffArcShare`、45°・60° を超える面積 `steepShare45`・`steepShare60` |
| `accessRouteMetrics` | 登城路を勾配で車道・騾馬道・石段に分けた長さ |
| `evaluateStrongholdReliefMetrics` | 生成した文書から上の 2 つを測る。門前土工を除いた地面で測る |

単体テスト 3 件を [fortTerrainMetrics.test.ts](../../src/city-editor/generators/vector/validation/fortTerrainMetrics.test.ts) に追加した（片側が断崖の台地、なだらかな丘、勾配の分類）。

計測は [fortReliefH0Audit.cli.test.ts](../../src/city-editor/generators/vector/validation/fortReliefH0Audit.cli.test.ts) で行う（環境変数 `CE_FORT_RELIEF_H0_OUT`）。

### ベースライン（8 アーキタイプ × 3 シード、`Relief scale` 1）

- **城の比高**: 平均 3.7〜67.7 m。高地の基準 70 m に届いたのは 24 本中 3 本。
- **断崖（60°）**: 平均 0〜24.4 m。30 m 以上は 1 本。
- **45° を超える面積**: 平均 0〜3.1%。
- **山岳の段階**: 基準に届いた例はない。
- **既存の検査**: 生成エラー・文書の検証・城門アプローチ・`wallWaterViolations` はすべて 0 件。

### 後の段階へ引き継ぐ事柄

1. **城が麓より低い例**: `summit-crag` で、城が麓の街道交点より 48.8 m 低い例があった。H3 で設計図を先に決めることで解消を確かめる。
2. **`castle-landform` の扱い**: 全例に城の立地地形 `castle-landform` が入っており、計測した断崖の多くはこれによる。H1・H2 で、`rock-mass` に置き換えるかどうかを決める。
3. **海岸の砦の城門アプローチ**: `coastal-headland` では城門アプローチの形が得られず、`checkFortApproach` が検査していない。H4 で原因を調べる。
4. **登城路の勾配の測り方**: 今は地面に沿って測るため、橋・堀を渡る区間を石段として数えている。H4 で道の路面に沿って測るように直す。
5. **守られた方位の割合**: 今の `defensibleArcShare` は判定が緩く、断崖の割合と食い違う。H2 からは `cliffArcShare` を併せて合格基準に使う。

次は **H1**（`rock-mass` の部品と `max` 合成）。

---

## 18. H1 の結果（2026-12-14）

### 実装

| 変更 | 内容 |
| --- | --- |
| 型（[relief.ts](../../src/city-editor/types/vector/relief.ts)） | 岩体 `VectorReliefRockMassPart`（`kind: "rock-mass"`）と面の型 `VectorRockFace`（`cliff`・`steep`・`slope`）を §6.1 のとおり追加し、`VectorReliefPart` に加えた |
| 高さの評価（新設 [rockMass.ts](../../src/city-editor/generators/vector/terrain/rockMass.ts) の `rockMassHeight`） | 頂部（`brow` の内側は `summitMeters`）、辺ごとの面、段丘、登り口、乱れを評価する。詳しくは下の箇条書き |
| 合成（[relief.ts](../../src/city-editor/generators/vector/relief.ts)） | `naturalReliefHeight` を新設した。加える部品の和を先に求め、そのあと岩体を「高い方」で重ねる。`naturalHeightFunction`・`reliefHeightFunction` はこれを使い、門前土工はその上にかかる。`reliefPartHeight` は岩体に対して 0 を返すので、和の部品を個別に読む既存の呼び出し（`civic.ts`）は変わらない |
| 平行移動（[fortStrongholdSite.ts](../../src/city-editor/generators/vector/terrain/fortStrongholdSite.ts)） | `shiftFortRelief` が岩体の `brow`・段丘・登り口も動かす |
| 検証（[environment.ts](../../src/city-editor/generators/vector/validation/environment.ts)） | `validVectorRelief` に岩体の検査（`validRockMass`・`validRockFace`）を追加した。上限は §6.4 のとおり。登り口は 4 本・64 点まで、`gradePercent` は 0 を超え 100 以下 |

`rockMassHeight` の評価の詳細は次のとおり。

- **辺ごとの面**: 面の種類が変わる所は、外周に沿って前後 10 m で混ぜる（`FACE_BLEND_METERS`）。
- **登り口**: 線の始点から `gradePercent` で下り、横は 1:1 で下る。頂部より高くはならない。
- **乱れ**: 崖縁は内側にだけ下がる（波長 14 m）。面の凹凸は崖縁と崖の下端で 0 になり、頂部と地面とのつながりを崩さない。どちらも外周に沿って周期的で、継ぎ目がない。
- **早めの除外**: 外接矩形と、面が届く最大の距離（落差 × 係数 ＋ 固定分）で、遠い点を早めに除外する。

保存の経路について: 文書の保存と読込は `validateVectorDocument` を通るので、検証を足せば足りた。共有レシピ（`share.ts`）は地形を運ばないため、変更は要らなかった。

### 検証

- **単体テスト**: [rockMass.test.ts](../../src/city-editor/generators/vector/terrain/rockMass.test.ts) の 9 件。確かめた事柄は次のとおり。
  - 頂部が平ら。
  - 崖の傾きと崖錐。
  - 辺ごとの面と、その混ぜ合わせ。
  - 登り口の勾配と横の 1:1。
  - 段丘。
  - 崖縁が内側にだけ下がること、乱れが毎回同じになること。
  - 「高い方」の合成と門前土工。
  - 評価の速度。
  - 文書の検証、保存と読込、平行移動、不正な値の拒否。
- **関連テスト**: `relief.test.ts`・`terrain.test.ts`・`fortStrongholdSite.test.ts`・`castle.test.ts` を合わせた 5 ファイル 48 件がすべて合格した。岩体を持たない文書の地形は変わらない。
- **評価の速度**（96 点の崖縁、辺の一部が `steep`、登り口と乱れあり、100 万回の平均）:
  - 岩体から ±150 m の範囲で 1.22 µs、±400 m の範囲で 0.22 µs。目標の 2 µs 以内に収まった。
  - テストの上限は、遅い CI を見込んで 4 µs とした。

### H2 へ引き継ぐ事柄

1. **H0 の観測 2**: 今の城の立地地形 `castle-landform` を、岩体に置き換えるか残すかを、H2 で設計図を組み立てる時に決める。
2. **段丘の扱い**: 岩体の段丘は既定の面（`defaultFace`）で下がる。段丘ごとの面が要るかどうかは、H2 で複郭の設計図を作る時に判断する。

次は **H2**（比高の段階・設計図・山塊の組み立て、新しいアーキタイプ 4 種）。

---

## 19. H2 の結果（2026-12-14）

記録は [ce-meshless-fort-relief-h2-20261214.md](../analytics/ce-meshless-fort-relief-h2-20261214.md)（全量 JSON 83 KB）。

### 実装

| 変更 | 内容 |
| --- | --- |
| 段階と新しいアーキタイプ（[generationSettings.ts](../../src/city-editor/types/generationSettings.ts)） | 比高の段階 `FortReliefClass`（`FORT_RELIEF_CLASSES` = `hill`・`upland`・`mountain`）を足した。`FORT_TERRAIN_ARCHETYPES` に `crag-and-tail`・`cuesta-crest`・`mesa`・`pinnacle` を足し、`editors.{ja,en}.json` に名前を足した |
| 設計図（新設 [strongholdBlueprint.ts](../../src/city-editor/generators/vector/terrain/strongholdBlueprint.ts)） | `resolveFortReliefClass`（明示 → アーキタイプの重み §7.2 で抽選、`lowland-moated` は常に丘）と `buildStrongholdBlueprint`。段階の値は `FORT_RELIEF_CLASS_SPECS` にまとめた。詳しくは下の箇条書き |
| 地形（新設 [strongholdRelief.ts](../../src/city-editor/generators/vector/terrain/strongholdRelief.ts)） | `buildStrongholdRelief` が、設計図 → 柔らかい格子（2 段の格子、侵食あり）→ 岩体の順に組み立て、`VectorRelief` を返す。110 m の上限と 0.65 の係数は使わない |
| 岩体（[rockMass.ts](../../src/city-editor/generators/vector/terrain/rockMass.ts)・[relief.ts](../../src/city-editor/types/vector/relief.ts)・[environment.ts](../../src/city-editor/generators/vector/validation/environment.ts)） | 登り口に `startMeters`（始点の高さ）と `sideDegrees`（横の斜面の角度、既定 45°）、段丘に `face`（段丘ごとの面）を足し、検証も足した。登り口の始点の後ろ側には盛り土を作らない。登り口の上に岩がかぶる所は、1:1 の切り通しで削る |
| 旧来の組み立て（[fortTerrainArchetypes.ts](../../src/city-editor/generators/vector/terrain/fortTerrainArchetypes.ts)） | 新しい 4 種は `legacyPlanArchetype` で近い既存の型に読み替える（`cuesta-crest` → `escarpment-edge`、ほかの 3 種 → `summit-crag`）。生成の流れを差し替える H3 までの措置で、110 m の上限と 0.65 の係数はこの旧来の組み立てにだけ残る |

設計図（`buildStrongholdBlueprint`）が決める事柄は次のとおり。

- **比高**: 段階の値 × `Relief scale` とし、320 m で丸める。丸めた時は `capped` を立てる（H6 の診断 `fort-relief-capped` の元）。
- **断崖の高さ**: 比高に対する割合（丘 0.3〜0.6、高地 0.35〜0.65、山岳 0.4〜0.65）で決め、段階の断崖の範囲（§5.1）に収める。
- **城の位置と登り口の向き**: 麓の街道交点からの距離 5 通り × 方位 16 通り × 登り口の向きを、優先の順に調べる。次の規則をすべて守る最初の組を採り、無ければ破った規則が最も少ない組を採る。
  - 城が町の範囲に入る。
  - 城が水域から離れる。
  - 麓の街道交点と城の間、および登り口が川を渡らない。
  - 登り口が海に入らない。
  - 登り口の終わりが生成範囲に入る。
  - 麓の街道交点が岩体の斜面と登り口の盛り土に埋まらない。
- **丘の登り口**: 丘では、登り口の長さ（比高 ÷ 12%）が城までの距離を超える。そのため、登り口は横（街道交点の方位から 50〜110°）へ出す。
- **面**: アーキタイプの規則（§7.2）で辺ごとに決める。そのうえで次の 2 つを足した。
  - 丘では、登り口の方位から ±100° の崖を 40° の土手にする。
  - 高地・山岳の急斜面（`steep`）は、岩の急斜面の下に長い崖錐が続く形（`cliff`、崖錐の割合 0.5）にする。
- **崖錐**: 長さを断崖の高さ × 0.6 ＋ 10 m とした。崖錐の上の方だけが 45° を超える。
- **段丘**:
  - 複郭の外郭（`lower-ward`）は頂部より 5〜15 m 低くし、断崖と同じ面で下がる。
  - 門前台地（`gate-plateau`）は §7.3 の式の深さに置き、登り口の横と同じ角度で下がる。
- **登り口**: 頂部（または外郭）から門前台地までと、門前台地から麓まで。
  - 勾配は段階の値（丘 12%、高地 20%、山岳 28%、`crag-and-tail` は 0.75 倍）とする。
  - 横の斜面は、丘 44°、高地 33°、山岳 36° とする。
  - 登り口は、H4 の登城路が通る尾根の目印である。

山塊（`buildStrongholdRelief`）の組み立ては次のとおり。

- **城の下の山**: 高さは「比高 − 断崖 ÷ 0.8 − 5 m」とする。半径は段階ごとの係数（丘 2.2、高地 2.0、山岳 1.5 × 高さ）で決め、`pinnacle`・`summit-crag`・`mesa` は 0.5〜0.6 倍に絞る。
- **周りの地形**: 尾の肩、城の背後と谷の向かいの山並みを置く。山並みは、幅を高さの 1.2 倍にして斜面を 30° 前後に抑える。登り口が麓と反対へ出る時は、背後の山並みを置かない。
- **やり直し**: ほかの地形が加わって崖縁の下の地面が断崖の下端より 3 m 以上高くなった時は、城の下の山を低くして 1 回だけ組み直す。

### 計測（102 本: 11 アーキタイプ × 3 段階 × 3 シード ＋ `lowland-moated` 3 本）

[fortReliefH2Audit.cli.test.ts](../../src/city-editor/generators/vector/validation/fortReliefH2Audit.cli.test.ts) で計測した。条件は、合成した敷地（町の幅 800 m、生成範囲 4,000 m）、`Relief scale` 1 である。`river-bend` には川を、`coastal-headland` には海を置いた。§12 の「108 本」は `lowland-moated` を 3 段階に数えていたので、102 本に直す。

| 段階 | `castleRiseMeters` 平均（基準） | `maxCliffMeters` 平均（基準） | `steepShare45` 平均（基準） | `guardedArcShare` 平均（基準） | 4 指標とも満たす |
| --- | --- | --- | --- | --- | --- |
| 丘 | 47.1 m（25〜70）33/33 | 32.3 m（8 以上）33/33 | 2.1%（1〜6）30/33 | 0.58（0.3〜0.7）29/33 | 27/33 |
| 高地 | 116.5 m（70〜160）33/33 | 81.9 m（30 以上）33/33 | 6.8%（4〜15）29/33 | 0.78（0.4〜0.85）27/33 | 23/33 |
| 山岳 | 234.4 m（150〜320）33/33 | 163.6 m（80 以上）33/33 | 11.6%（8〜25）27/33 | 0.79（0.5〜0.9）31/33 | 25/33 |

比高・断崖は、H0（比高の平均 3.7〜67.7 m、断崖の平均 0〜24.4 m）から全件で基準に入った。そのほかの結果は次のとおり。

- **文書の検証**: 全 102 本で違反 0 件。
- **設計図の規則**: 全件で守れた（`feasible`）。
- **登り口の勾配**: 最大の勾配は全件で段階の値（28% 以下）に収まった。
- **JSON と生成時間**: JSON は最大 26.5 KB、生成時間は平均 9 ms、最大 47 ms だった。
- **`lowland-moated`**: 比高 2.9〜5.7 m、断崖 0 m で、低地の平城のままだった。

### 満たさなかった例と扱い

- **`steepShare45` の不足（13 本）**: すべて下側に外れた。原因は次の 2 つで、どちらも上側に外れた例は無い。
  - 崖の割合が高い `pinnacle`・`summit-crag`・`mesa`（山岳 5.6〜7.8%）。崖がほぼ垂直なので、45° を超える面積が小さい。
  - 比高が低めの高地の `mountain-pass`・`summit-crag`（1.9〜3.5%）。
  - 対策の候補は次の 2 つで、H6 の総合判定までに決める。
    - 面積の範囲を城の大きさに合わせる。
    - この 3 種の下限を別に置く。
- **`guardedArcShare` の超過（12 本）**: 多くが複郭（外郭の段丘も断崖で下がる）で、基準を 0.02〜0.06 超えた。H4 で外郭の門の側を緩い面にする時に併せて直す。
  - `coastal-headland` の丘の 1 本（0.13）は、海側の断崖が登り口と同じ側に寄った例である。H3 で実際の海岸線を使う時に確かめる。

### 決めた事柄

1. **守られた方位の指標**: 既存の `defensibleArcShare` は、高い要害では登り口の側も含めてほぼ 1 になる（平均 0.94〜0.97）。そのため、§3.2 の範囲の判定には使えない。
   - 「崖縁から外へ 20 m で 20 m 以上下がる方位の割合」（`guardedArcShare`、32 方位）で判定する。
   - 今は監査の中で計算している。H6 で `fortTerrainMetrics.ts` に移す。
2. **`castle-landform` の扱い（H0 の観測 2）**: 新しい地形は城の立地地形 `castle-landform` を作らない。岩体が置き換える。
   - H3 で生成の流れを差し替える時に、要害地形の経路では `castle-landform` を作らないようにする。
3. **段丘ごとの面（H1 の引き継ぎ 2）**: 足した（上の表の「岩体」）。外郭の段丘が既定の面のまま谷まで下がると、裾が麓の街道交点を埋めたためである。
4. **新しい 4 種の自動抽選**: 自動抽選の重み（§7.2）にはまだ入れない。旧来の組み立てで読み替えた形が自動で出るのを避けるためで、H3 で新しい流れと一緒に入れる。明示して選んだ時は、H3 までは読み替えた旧来の形になる。
5. **FMG 由来の砦（§10.2）の段階**: FMG の標高から段階を決める処理は、生成の流れを差し替える H3 で入れる。

## 20. H3 の結果（2026-12-14）

記録は [ce-meshless-fort-relief-h3-20261214.md](../analytics/ce-meshless-fort-relief-h3-20261214.md)（全量 JSON 24 KB）。

### 実装

| 変更 | 内容 |
| --- | --- |
| 生成の流れ（[editorInput.ts](../../src/city-editor/generators/vector/generation/editorInput.ts)） | 砦の地形は `applyFortStrongholdRelief` だけで作る。城の半径（区画の面積の平方根 × 0.72、`STRONGHOLD_CURTAIN_REACH`）と複郭かどうか（`supportsFortMultiWard`）を設計図に渡す。地形を作った後の要害地点の探索（`evaluateFortStrongholdSite`）と原点ずらしはやめた。単独の砦では、崖縁の届く距離 ＋ 24 m の円を避けて街道を引き直す（`rerouteApproachesOnRelief` の `avoidZone`） |
| 地形の入口（[relief.ts](../../src/city-editor/generators/vector/relief.ts)） | `fortStrongholdRelief` が `buildStrongholdRelief` を呼ぶ。結果（`FortStrongholdReliefResult`）は設計図（`blueprint`）を返す。`elevationPreset` の形、または FMG の 17×17 の格子を土台の部品（`baseParts`）として先頭に置く |
| FMG 由来の砦（§10.2） | 段階は `fmgStrongholdReliefClass` が FMG の格子から決める（平均 350 m 以上か高低差 80 m 以上は山岳、平均 100 m 未満かつ高低差 25 m 未満は丘、ほかは高地）。山塊は細かい格子の平均 0 の差分だけにして（`overlay`）、FMG の高さの帯を保つ。比高は FMG の土台を含む地面から数えるので、二重に高くならない |
| 城の配置（[castle.ts](../../src/city-editor/generators/vector/generation/castle.ts)） | 岩体（`strongholdRock`）があれば、崖縁の重心を最優先の候補（`BLUEPRINT_SITE_SCORE`）とし、登り口の方へ向ける。この候補は FMG の町の範囲（`site.domain`）の外でも置ける。岩体がある時は城の立地地形 `castle-landform` を作らない（§19 の決めた事柄 2） |
| 設計図（[strongholdBlueprint.ts](../../src/city-editor/generators/vector/terrain/strongholdBlueprint.ts)） | 城の位置の規則を 3 つ足した。既にある道から城の半径 ＋ 50 m 離す（`roadLines`、FMG の道は動かせないため）。川の水面の多角形（`riverPolygons`）からも離す。崖縁が段階の距離より広い時は、麓の街道交点を覆わない距離も試す |
| 山塊（[strongholdRelief.ts](../../src/city-editor/generators/vector/terrain/strongholdRelief.ts)） | 背後と谷の向かいの山並みを全段階に置く（丘は比高の 0.4〜0.7 倍と 0.2〜0.4 倍、`lowland-moated` は 6〜14 m と 4〜10 m のうねり）。川の谷は平滑化の後に掘り、川床が下流へ下がり続けるようにした |
| 自動抽選（[fortTerrainArchetypes.ts](../../src/city-editor/generators/vector/terrain/fortTerrainArchetypes.ts)） | 内陸の重み（`ARCHETYPE_WEIGHTS_INLAND`）を §7.2 の値にし、新しい 4 種を入れた。川と海の組み合わせ表は H4 で直す |
| 削除 | 旧来の組み立て（`buildFortArchetypePlan`・`legacyPlanArchetype`・`buildFortStrongholdLattices`）、110 m の上限 `FORT_STRONGHOLD_MAX_TOTAL_RELIEF_METERS`・門の上限 `FORT_STRONGHOLD_MAX_GATE_RELIEF_METERS`、原点ずらし（`computeStrongholdOriginShift`・`shiftFortRelief`）、`fmgStrongholdReliefScale` |

### 計測（45 本: 15 通り × 3 シード、`frameScale` 1・2）

[fortReliefH3Audit.cli.test.ts](../../src/city-editor/generators/vector/validation/fortReliefH3Audit.cli.test.ts) で、単独（内陸 10 通り）・川・海・FMG（平ら・起伏）の各経路を生成の流れ全体で測った。

- **城の位置**: 生成できた 44 本の全件で、城が岩体の上に建った（城の区画のうち崖縁の内側の割合 0.95 以上、城と崖縁の重心の距離 21.3 m 以下）。
- **`frameScale` 1・2**: 44 本の全件で、地形の部品が一致し、城の重心のずれは 0 m だった。
- **文書の検証・水中の城壁（`wallWaterViolations`）**: 全件で 0 件。
- **生成時間**: 町全体で平均 169 ms、最大 494 ms。
- **生成できなかった 1 本**: 川の 1 本（`h3-river-river-bend-250-2`）が道の帯の裏返り（`width-fold`）で止まった。H2 のコミットでも同じシードで止まるので、H3 の変更によるものではない。

単独で組み立てる H2 の監査も再実行した。4 指標とも満たす本数は、丘 28/33（`lowland-moated` を除く）、高地 23/33、山岳 25/33 で、H2 の時（丘 27/33、高地 23/33、山岳 25/33）から下がっていない。

### H4 へ引き継ぐ事柄

1. **川と海の自動抽選**: `river-bend`・`coastal-headland` を含む組み合わせ表に、新しい 4 種を入れる。
2. **登城路**: 設計図の登り口（`access`）に沿う登城路はまだ無い。単独の砦は崖縁を避けて街道を引き直すだけで、FMG の砦は街道を引き直さない。
3. **複郭の外郭**: FMG の複郭の試験では、外郭の城壁の高さの差（`walls[1].baseMeters`）がまだ門前土工（`laidCastleSiteTerrain`）の 5〜8 m で決まる。設計図の外郭の段丘（`lower-ward`）に合わせる。
4. **`width-fold`**: 川を渡る道の形で `pathSurface` が裏返る例を、道の経路を作り直す時に調べる。
5. **FMG の町の範囲**: 設計図の城は FMG の町の範囲（`site.domain`）の外に建つことがある。小さな町の範囲（半径 235 m など）では、段階の距離（200〜400 m）に城が収まらないためである。外に建つ城の扱い（範囲を広げるか、段階を下げるか）は H6 の総合検証で決める。

次は **H4**（登城路（車道・騾馬道・石段）、城門アプローチ、城壁の崖縁追従、複郭の段丘）。

---

## 21. H4 の結果（2026-12-14）

記録は [ce-meshless-fort-relief-h4-20261214.md](../analytics/ce-meshless-fort-relief-h4-20261214.md)（全量 JSON 38 KB）。

### 実装

| 変更 | 内容 |
| --- | --- |
| 登り口の線（[strongholdBlueprint.ts](../../src/city-editor/generators/vector/terrain/strongholdBlueprint.ts)） | 尾の勾配（`tailGrade`）を丘 10%・高地 18%・山岳 28% にした（§8.1 の車道・騾馬道・石段の徒歩道）。外郭の段丘へは頂部から 35% の坂（`WARD_RAMP_GRADE`）で下りる |
| つづら折り（`switchbackLine`） | 門前台地への登りと尾は、町の四角に収まらない時、方位の左右へ最大 75° 振った 100 m の区間（`SWITCHBACK_LEG_METERS`）を交互に置く。区間の間には方位に沿った 30 m の踊り場（`SWITCHBACK_LANDING_METERS`）を挟む。踊り場が無いと、ヘアピンの内側で隣の区間の切り通しが削り合い、数 m の段差ができる |
| 城の位置の規則（`tailFits`） | 外郭の段丘の先が町の四角に入り、その先に、門前台地と尾を 75° のつづら折りで下りるだけの奥行きがあること |
| 登城路（[castle.ts](../../src/city-editor/generators/vector/generation/castle.ts) の `strongholdAscentRoute`） | 門から城壁に直角に出て、頂部を渡って登り口の線を下りる。尾の途中で、地面が道の高さまで上がった所（`strongholdWayUp`）から、`gradedRoute` で麓の街道へ下りる。勾配は車道 10% → 騾馬道 18% → 徒歩 35% の順に試す。格子の一歩は 4 m おきに地面を読み、60% を超える段差を渡らない。経路を直線化して崖の角を切った時は、直線化を弱める |
| 道の帯の検査（`approachFolds`） | 登城路の線は全体を 6 m の半径で丸め、帯が裏返る（`width-fold`・`self-intersection`）時はその案を捨てる |
| 地図の端 | 登城路は町を切り抜く地図（`cropVectorCityToMap`）の内側だけを通る。外へ出ると、切り抜きで城ごと消えるためである |
| 城門アプローチ（[fortApproach.ts](../../src/city-editor/generators/vector/generation/fortApproach.ts)） | 自動の時、登り口の地形（`StrongholdAccessKind`）で型を引く。崖縁から 40 m 下りた所の左右 30 m を読み、両側が 18 m を超えて落ちれば細い岩稜（`ridge`、`crag-viaduct` 75・`graded-ramp` 25）、両側とも 6 m 未満なら尾・背面（`tail`、`graded-ramp` 70・`barbican-moat` 30）、ほかは首の鞍部（`neck`、`crag-viaduct` 45・`barbican-moat` 40・`graded-ramp` 15） |
| 城壁の崖縁追従（[fortCurtain.ts](../../src/city-editor/generators/vector/generation/fortCurtain.ts) の `buildBrowCurtainPolygon`） | 設計図の岩の上では、城壁の外面を崖縁から 3 m 内側（`BROW_CURTAIN_SETBACK_METERS`）に置く形を最初に試す。門の側は城門アプローチの奥行き（`reserveDepthMeters`）だけ崖縁から下げ、首の堀・バービカン・高架の橋台を頂部に置く。区画が求めた面積の 1.8 倍を超える時と、二郭の城は従来の形にする |
| 門の位置（`precinctSideToward`） | 辺の外向きを区画の巻き方で決める。崖縁に沿う区画は門の側が凹むので、重心からの向きでは外向きを取り違えるためである |
| 組み合わせ表（[fortTerrainArchetypes.ts](../../src/city-editor/generators/vector/terrain/fortTerrainArchetypes.ts)） | 川・海・川と海の重みに新しい 4 種を入れた。`elevationPreset` の絞り込みは `valley` に `mesa`、`slope` に `cuesta-crest`、`dome` に `crag-and-tail`・`pinnacle`、`basin` に `pinnacle` を足した。`siteTerrain: "low-hill"` には `crag-and-tail`、`approachMode: "crag-viaduct"` には `mesa`・`pinnacle` を足した。岩体が無い時の城の立地地形（`applyCastleSiteLandform`）にも 4 種を入れた |
| 計測（[fortReliefH4Audit.cli.test.ts](../../src/city-editor/generators/vector/validation/fortReliefH4Audit.cli.test.ts)） | 登城路のつながり・勾配の内訳・崖を登る所・崖縁沿いの城壁・城門アプローチの違反を測る |

### 計測（45 本: 15 通り × 3 シード）

- **登城路**: 生成できた 44 本の全件でつながった。道の種類の長さの割合は、車道 49%・騾馬道 33%・歩く道 12%・石段 4%。長さは平均 1,040 m、最長 2,131 m で、§8.3 の予算 2.5 km 以内。
- **崖を登る所**: 2 本に残った。海の 1 本と FMG・平らの 1 本で、門から 62 m の、頂部から登り口へ渡る所。
- **城門アプローチ**: 違反 0 件。`fortApproachAudit.cli.test.ts` の 105 本でも違反 0 件。
- **文書の検証・水中の城壁（`wallWaterViolations`）**: 全件で 0 件。
- **生成時間**: 平均 253 ms、最大 1,134 ms。
- **生成できなかった 1 本**: H3 と同じ `h3-river-river-bend-250-2`（`width-fold`）。
- **単独の地形（H2 の監査）**: 4 指標とも満たす本数は、丘 27/33・高地 27/33・山岳 28/33。H3 の時は 28/33・23/33・25/33。

### H5 以降へ引き継ぐ事柄

1. **複郭の外郭の段丘**: 二郭の城は、まだ外郭の段丘（`lower-ward`）に外郭を置かない。
   - 崖縁に沿う区画は頂部だけを囲むので、二郭の城では従来の形にしている。
   - 頂部と段丘を合わせた輪郭を外郭にし、内郭を頂部の崖縁に沿わせるには、`buildFortMultiWardPlan` に内郭の輪郭を渡せるようにする。
   - FMG の複郭の試験の `walls[1].baseMeters` は、引き続き門前土工で決まる。
2. **崖縁沿いの城壁の割合**: 崖縁に沿ったのは 3 本。設計図の崖縁は城の半径に 6 m の余裕を足して描くので、崖縁の内側は求めた区画の 1.7〜2.5 倍になる。
   - 崖縁を区画に合わせて狭くするか、城の区画を崖縁まで広げるかを H6 で決める。
3. **門の前の崖**: 頂部から登り口へ渡る所に、崖を登る段差が 2 本残る。H5 の描画の細分の時に、登り口の始まりの断面を確かめる。
4. **`width-fold`**: `h3-river-river-bend-250-2` は、取り込んだ街道 `fmg-road:4:3` が 180° 折り返す 3 点のまま広場の配置（`vectorCivicOffset`）に届いて止まる。取り込みの `importedRoad` の折り返しの除去（`withoutSpikes`）を通れば直る形なので、後の段階のどこかで元の形に戻っている。
5. **FMG の町の範囲**: §20 の 5 のとおり、H6 で決める。

次は **H5**（描画: 3D の崖の細分、2D の崖記号、樹木の除外）。

---

## 22. H5 の結果（2026-12-14）

記録は [ce-meshless-fort-relief-h5-20261214.md](../analytics/ce-meshless-fort-relief-h5-20261214.md)（全量 JSON 23 KB）。

### 実装

| 変更 | 内容 |
| --- | --- |
| 3D の崖の細分（[renderData.ts](../../src/city-editor/renderers/vector/renderData.ts)） | 岩体（`rock-mass`）がある時、自然の地面が 1.5 を超える傾き（`CLIFF_CELL_GRADE`）で横切る格子の升を、建物の切り土と同じ仕組み（`refined`）で約 1 m まで細かくする。細かくした升の点は、補間ではなくその場の傾きで土と岩の色を決める |
| 2D の等高線と崖記号（[renderData.ts](../../src/city-editor/renderers/vector/renderData.ts)・[documentSvg.ts](../../src/city-editor/renderers/vector/documentSvg.ts)） | 崖の升とその隣の升では等高線の点を省き、線を分ける。代わりに、頂部と段丘の崖縁に沿って 4 m おきに、外へ向かう短いけば（`cliffHachures`）を描く。けばは、8 m 外で 4 m 以上下がる所だけに置き、下がる高さに応じて 2.5〜12 m の長さにする |
| 樹木の除外（新設 [steepGround.ts](../../src/city-editor/generators/vector/terrain/steepGround.ts) の `vectorSteepGround`） | 岩体の面の帯を作る。崖縁の重心から各点を通る向きに、地面が 45°（`STEEP_GROUND_GRADE`）より緩むまで外へ読む。登り口の線は区間ごとに左右を読み、盛り土の脇の斜面も帯に入れる。頂部の平らな所は帯の穴にする |
| 森林への適用 | 周りの森林（`raiseVectorForest`、[forest.ts](../../src/city-editor/generators/vector/generation/forest.ts)）は、田畑に加えてこの帯も除く。景観の森林（`rebuildVectorLandscape`、[landscape.ts](../../src/city-editor/generators/vector/landscape.ts)）は、この帯を障害物に加える |
| 計測（[fortReliefH5Audit.cli.test.ts](../../src/city-editor/generators/vector/validation/fortReliefH5Audit.cli.test.ts)） | 地面の頂点数、崖の上の等高線、崖記号、45° を超える所の森林、描画時間を測る |

### 計測（46 本: 23 通り × 2 シード、`Relief scale` 1・3）

- **3D の地面**: 頂点数の最大は 371,176（座標 1,113,528 floats）で、`RENDER_BUDGET`（1,800,000）の 62% に収まった。細分の前の最大は 215,401。
- **2D の等高線**: 崖の上の等高線の点は、21.5%（H5 の前、シード 0 の 22 本）から 0.13% に減った。崖記号は 9,634 本。
- **森林**: 岩の重心から 500 m 四方で、45° を超える所の森林は 9.1% から 4.2% に減った。
- **描画時間**: 平均 838 ms、最大 2,072 ms（H5 の前は平均 361 ms、最大 585 ms）。
- **目視**:
  - 2D: `summit-crag`（`Relief scale` 3）で、崖縁の崖記号・森林の抜けた面・つづら折りの登城路を確かめた。
  - 3D: 目視していない。

### H6 へ引き継ぐ事柄

1. **3D の目視**: 崖の縁の鋭さと岩の色を、CE の 3D 表示で確かめる。
2. **描画時間**: 細分で描画時間が倍ほどになった（最大 2.1 s）。H6 の予算の判定で、細分の閾値（`CLIFF_CELL_GRADE`）と細かさ（約 1 m）を見直す。
3. **岩の近くの急斜面の森林**: `cuesta-crest`・`escarpment-edge` では、崖縁から 200 m ほどの急斜面に森林が残る（岩の近くの 11〜24%）。岩体の面の帯の外にあり、原因は未特定である。
4. **生成時間**: `Relief scale` 3 で 1 分を超える例がある（`pinnacle` 94 s、`escarpment-edge` 59 s）。H5 の前のコードでも同じ構成で 19.5 s かかっており、H5 の変更によるものではない。
5. **`Relief scale` 3 の城の位置**: `pinnacle`（`Relief scale` 3、シード 0）で、城が岩から離れた所に建った。H4 の監査は `Relief scale` 1 だけだったので、H6 の総合検証で `Relief scale` 3 も確かめる。
6. **`width-fold`**: §21 の 4 のとおり。

次は **H6**（設定・UI・i18n と総合検証）。

---

## 23. H6 の結果（2026-12-15、実施中）

記録は [ce-meshless-fort-relief-h6-20261215.md](../analytics/ce-meshless-fort-relief-h6-20261215.md)（全量 JSON 104 KB）。

### 実装

| 変更 | 内容 |
| --- | --- |
| 段階の設定（[generationSettings.ts](../../src/city-editor/types/generationSettings.ts)） | 比高の段階 `fortRelief`（`FortReliefSetting` = `"auto"`・`hill`・`upland`・`mountain`、新しい地図での既定値 `"auto"`）を `GenerationSettings` に足した。読込（[incomingCity.ts](../../src/city-editor/services/io/incomingCity.ts)）は `isFortReliefSetting` で検査する |
| 段階の決め方（[relief.ts](../../src/city-editor/generators/vector/relief.ts)） | §5.1 の順のとおり、明示した段階が FMG の標高から決まる段階（`fmgStrongholdReliefClass`）より勝つ |
| 文書に残す要害（`context.fortStronghold`、[document.ts](../../src/city-editor/types/vector/document.ts)） | `applyFortStrongholdRelief` が、段階・アーキタイプ・設計図の比高（`castleRiseMeters`）と、上限で丸めた時は倍率が求めた比高（`askedRiseMeters`）を書く。文書の検証（`fortStrongholdSummary`）を足した。設計図に `askedRise` を足した |
| 上限の診断（[pipeline.ts](../../src/city-editor/generators/vector/generation/pipeline.ts)） | `askedRiseMeters` がある時、骨格の生成が診断 `fort-relief-capped`（`reason` は「段階/求めた比高/実際の比高」）を出す |
| 設定パネル（[VectorCitySettingsPanel.ts](../../src/city-editor/components/vector/VectorCitySettingsPanel.ts)） | 「砦の地形」（`fortTerrain`）の下に「砦の比高」（`fortRelief`）を置いた。砦の要害地形を作る時だけ使える。`Relief scale` 欄の下に、直前に生成した城の比高と、上限で丸めた時はその旨を表示する |
| i18n（`editors.{ja,en}.json`） | `fortRelief`・`fortReliefHint`・`fortReliefs`（4 種）・`fortReliefRise`・`fortReliefRiseCapped` を足した。新しいアーキタイプ 4 種の名前は H2 で足してある |
| 守られた方位の指標（[fortTerrainMetrics.ts](../../src/city-editor/generators/vector/validation/fortTerrainMetrics.ts)） | §19 の決めた事柄 1 のとおり、`guardedArcShare` を H2 の監査から移した |
| 生成時間（[reliefRoutes.ts](../../src/city-editor/generators/vector/generation/reliefRoutes.ts)・[castle.ts](../../src/city-editor/generators/vector/generation/castle.ts)） | `gradedRoute` が一歩ごとの `crosses` の結果を覚える。登城路（`strongholdAscentRoute`）は地面の読みを 0.25 m の格子で覚え、`raiseVectorCastle` は同じ門から同じ街道への登城路を 1 回だけ探す。§22 の引き継ぎ 4 の 94 s の例が 5.1 s になった |
| 計測（[fortReliefH6Audit.cli.test.ts](../../src/city-editor/generators/vector/validation/fortReliefH6Audit.cli.test.ts)） | 生成の流れ全体で、§3.2 の地形と共通の基準、段階の設定、上限の診断、`frameScale` 1・2、予算を測る |

共有レシピについて: §13 は「共有レシピ（`decodeVectorShare`）に `fortRelief` を足す」としたが、足さなかった。レシピの入力の文書（`recipe.input`）が地形（`environment.relief`）と、求めた設定（`context.requestedSettings`、`fortRelief` を含む）を既に運ぶので、骨格の設定（`VectorGenerationSettings`）に足しても読む所が無いためである。

### 計測（114 本）

- **共通の基準**: 生成エラー・文書の検証・城門アプローチ・`wallWaterViolations` はすべて 0 件。`fortApproachAudit.cli.test.ts` の 105 本も違反 0 件。登城路は全件でつながった。`frameScale` 1・2 の 43 本は地形と城の位置が一致した。
- **予算**: 生成時間の中央値 327 ms（最大 3.2 s）、`VectorRelief` の JSON は最大 28.4 KB、3D の地面は最大 1,331,403 floats（`RENDER_BUDGET` の 74%）。
- **段階の設定**: 明示した段階は 84 本の全件で守られた。上限で丸めた 13 本の全件で `fort-relief-capped` が出た。
- **§3.2 の地形の基準**（`Relief scale` 1、84 本）: 4 指標とも満たすのは、丘 14/28、高地 12/28、山岳 11/28。外れの多くは `steepShare45` と `guardedArcShare` の上回りで、詳しくは記録を見る。
- **描画時間**: 中央値 650 ms、最大 2.4 s で、H5 と同じ程度。細分の閾値は変えていない。

### §20〜§22 の引き継ぎの扱い

| 引き継ぎ | 扱い |
| --- | --- |
| §19・満たさなかった例（`steepShare45` の不足） | 生成の流れ全体では、不足より上回りが多い（下の判断待ち 1） |
| §20 の 5・§21 の 5（FMG の町の範囲） | 範囲は広げない。設計図の城は 114 本中 110 本で町の範囲（`site.domain`）の外に建ち、町の範囲の外であることによる生成・検証・監査の不具合は出ていない（城が岩体から外れた 4 本のうち 2 本は範囲の外、2 本は範囲の中の別の地点に建った） |
| §21 の 2（崖縁沿いの城壁の割合） | 未着手 |
| §22 の 1（3D の目視） | 未着手 |
| §22 の 2（描画時間） | 予算の判定は満たす。細分の閾値は変えていない |
| §22 の 3（岩の近くの急斜面の森林） | 未着手 |
| §22 の 4（生成時間） | 直した（上の表） |
| §22 の 5（`Relief scale` 3 の城の位置） | 確かめた。`Relief scale` 3 の 28 本中 1 本（`escarpment-edge`）で城が岩体から外れた |
| §21 の 4（`width-fold`） | H6 の 114 本では出なかった |

### 残った不具合

1. **城が岩体から外れる（114 本中 4 本）**: 登り口の尾が地図の端で切れ、その高さから街道へ降りる道が見つからないと、どの城門アプローチの型でも城が建たず、岩体から離れた別の地点に城が建つ。設計図（`buildStrongholdBlueprint`）が、尾の終わりから麓までを地図の内側で降りられるかを確かめていないためである。直し方は、城を立体で構築する別の設計書 [ce-meshless-fort-stepped-castle.md](./ce-meshless-fort-stepped-castle.md) の §8 で定める（城を斜面の下へ延ばし、高低差の一部を城の中で受け持つ）。
2. **海の砦の比高が設計図の半分以下（`coastal-headland` の 4 本）**: 原因は未調査。
3. **登城路の崖**: 45° を超える段差が、`Relief scale` 1 で 86 本中 8 本、3 で 28 本中 19 本に残る。

### 判断待ちの事柄

1. **`steepShare45` と `guardedArcShare` の範囲**: 生成の流れ全体では、断崖の長い地形で `steepShare45` が、登り口が 1 方位だけの地形で `guardedArcShare` が、範囲の上限を超える。どちらも景観の目標（§3.1）には反しない。推す案は、2 つを合否の基準から外して参考値にし、断崖の高さ（`maxCliffMeters`）・比高・登城路のつながりで判定する案である。もう 1 つの案は、範囲の上限を、測った値に合わせて広げる案（丘の `steepShare45` は 9% まで、高地・山岳の `guardedArcShare` は 0.97 まで）。

次は **H6 の続き**: 残った不具合 1・2 の修正、判断待ち 1 の決定、3D の目視、崖縁沿いの城壁の割合、岩の近くの森林。
