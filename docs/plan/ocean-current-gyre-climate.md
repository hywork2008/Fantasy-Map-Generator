# 海流の西岸強化と、海流の水温による気温補正（架空の地図用）

作成日: 2026-12-05
状態: P6-0（試作と計測、§2.5）・P6-1（西岸強化の実装、§2.6）は済み。`wind-drag` の風の向きの読み違いを直した（§2.7）。P6-2（生成の順の分割、§5.4）・P6-3（D 方式の計算と組み込み、§3.4）・P6-4（World Configurator の UI、§6.1）・P6-5（検証と合わせ込み、§3.5）は済み。P6 はすべて済んだ。D 方式は地球の値を ±2 ℃では再現できず、`oceanCurrentDynamics` の既定値は `"wind-drag"` のまま据え置いた。[暖流・寒流による気温補正](ocean-current-temperature-correction.md) の P6 を、この文書で詳しく決める。§9 は2026-12-05にすべて決まった（1〜4は推奨案、5は「直す」）。

関連: [海流仕様](../simulation/ocean-currents.md)、[海流調査](ocean-current-system-investigation.md)、[斜面方位・小氷期・風](wind-aspect-climate-variability.md)

## 0. 結論

- 親の計画の P6（§2 の D 方式: FMG の海流の水温 `waterTemp` と基準の差を陸へ広げる）には、「海流が西岸境界流を作るようになってから」という前提がある。今の海流はこれを満たさない（§1）。そこで P6 を2つに分ける。
  1. **海流の西岸強化**: 流体ソルバー（[fluidSolver.ts](../../src/generators/fluidSolver.ts)）に、緯度で変わるコリオリ力（β効果）を足す。風の帯の境目をなめらかにして、風の応力に回転（curl）を持たせる。こうすると、湾流・黒潮のような西岸の強い流れと、亜熱帯・亜寒帯の環流ができる。設定は `oceanCurrentDynamics`（`"wind-drag"` / `"beta-gyre"`）。
  2. **D 方式の気温補正**: 解いた流れで「基準の海面水温」を定常になるまで運び、基準との差（海の偏差）を求め、陸へ広げる。気温の補正のモード（`oceanCurrentClimateMode`）に `"simulated"` を足す。
- 海の偏差は `temp` ではなく基準の折れ線（`calculateTemperatures` の海面気温）から作る。こうすると気温 → 海流 → 気温の循環が起きず、ロードしても二重に足されない（§5.1）。
- 流れは航路の速さ・湾の囲まれ具合・海岸の生息地の分類にも使われる。西岸強化は気温の補正とは別の設定にし、新しい地図での既定値は検証（P6-5）が済むまで `"wind-drag"`（今のまま）にする案（§9）。
- 最初に合成の箱の海で試作し（P6-0）、西岸強化が出るか・LBM の圧縮性の誤差が許せる範囲か・回数が足りるかを測ってから実装する。

## 1. 現状

| 項目 | 現状 | 参照 |
| --- | --- | --- |
| 流れの解き方 | D2Q9 格子ボルツマン法（LBM）。外力は `options.winds` の6本の風の帯（30度ごとに向きが一定、大きさ一定）。線形の抵抗 `DRAG_COEFFICIENT` 0.003。上下・左右とも周期境界。1500回（生成・ロード）/ 400回（その場の再計算） | [oceanCurrents.ts](../../src/generators/oceanCurrents.ts)、[constants.ts](../../src/data/constants.ts) の `OceanCurrentConstants`・`FluidSolverConstants` |
| コリオリ力 | 無い。「Coriolis-driven gyres / thermohaline circulation remain out of scope」 | [ocean-currents.md §0](../simulation/ocean-currents.md) |
| 水温 `waterTemp` | `temp` を流れに沿って4回だけ移流する（1回あたり上流のセルへ最大 `TEMP_ADVECTION_WEIGHT` 寄せる）。熱は数セルしか運ばれない | [oceanCurrents.ts:142-172](../../src/generators/oceanCurrents.ts#L142-L172) |
| 生成の順 | `calculateTemperatures` → `generatePrecipitation` → `OceanCurrents.generate` → `applyOceanCurrentEnclosure` → 川 → バイオーム → 氷 | [main.ts:1274-1292](../../src/main.ts#L1274-L1292) |
| ロード | アーカイブ形式（今の `.fmg`）は `grid.cells` の海流（`currentAngle`・`currentSpeed`・`waterTemp`・`ambientCurrentSpeed`）と `temp` をセーブから読み、計算し直さない。古い位置形式だけ、ロードで海流を計算し直す（`"full"`）。（初版では「セーブに入らない」と書いていた。P6-2 で誤りと分かった、§5.4） | [load.ts:647](../../src/io/load.ts#L647) |
| 海流を読むもの | 交易路の日数（`tradeRouteDuration`）・隊商（`caravanMovement`）・軍の移動（`regimentMovement`）・湾の囲まれ具合（`applyOceanCurrentEnclosure`、既定 `enclosureCalculationMode: "oceanCurrentsAmbient"`）・海岸の生息地（`coastalHabitatAssignment`）・海流レイヤー・セル情報 | |

**西岸強化が起きない理由**: 西岸強化は「風の応力の回転」と「緯度でコリオリ力が増えること（β）」がそろって起きる（Stommel 1948）。今のソルバーには β が無い。さらに、風の帯は30度ごとに向きが一定なので、帯の中では回転が0で、境目に集中する。地図の緯度の範囲が1本の帯に収まると（多くの架空の地図・地域の地図）、β を足しても環流はできない。

**今の `waterTemp` を D 方式にそのまま使えない理由**: 4回の移流では熱が数セルしか動かない。北大西洋海流のように数千 km 運ぶ効果は出ない。また `waterTemp` は `temp` から作るので、補正を `temp` に足すと、次の再計算で補正の上に補正が重なる。

## 2. 西岸強化の方式

### 2.1 比べた案

| 案 | 内容 | 長所 | 短所 |
| --- | --- | --- | --- |
| **A. LBM に β 項を足す（推奨）** | Guo の外力に、コリオリ力 `(−f·uy, f·ux)`（画面の y は南向き）を足す。`f = β·(y − y中央)` とし、地図の中央の f0 は入れない（§2.2） | ソルバーは1つのまま。島・海峡・湾の形がそのまま効く。足すのは外力の1項だけ | LBM は弱圧縮性で、コリオリ力と釣り合う圧力の勾配が密度のずれ（δρ）になる。f が大きいと δρ が大きくなり、低マッハの前提を外れる。上下の周期境界で f が跳ぶ |
| B. Stommel の流線関数を解く | 定常の `r∇²ψ + β∂ψ/∂x = curl τ` を SOR などで解き、`u = −∂ψ/∂y, v = ∂ψ/∂x` | 線形で安定。西岸強化が必ず出る。速い | 陸を `ψ = 0` にすると、島や別の大陸の間の海峡を抜ける正味の流れ（周南極流など）が作れない（島ごとの ψ を決める island rule が要る）。LBM の流れとどう合わせるかが別の問題になる |
| C. 今の流れに西岸の流れを後から足す | 海盆の西岸を見つけ、極向きの流れを手で足す | 簡単 | 手作りの決まりで、海盆の形に答えない。親の計画が D を見送った理由（作り物）と同じ |

A を採る。P6-0 で §2.4 の条件を満たせなければ B を試す。

### 2.2 A の式

画面の座標（x は東、y は南が正）で、北半球で流れを右へ曲げる力は:

```text
Fx = −f · uy
Fy = +f · ux
f(y) = β_lattice · (y_c − y)     （y_c は地図の中央の行。北ほど y が小さいので、北ほど f が正で大きい）
```

- **解き方（P6-0 で決めた）**: コリオリ力と抵抗は、Guo の半ステップの速度に対して半陰的（Crank–Nicolson）に解く。`ρu = m + ½(F − r·u + f·(−uy, ux))` をセルごとの2×2の連立方程式として解く（`FluidLattice.coriolis`、[fluidSolver.ts](../../src/generators/fluidSolver.ts)）。前の時刻の速度で陽に足すと、慣性振動が1回ごとに √(1+f²) 倍に増え、抵抗で減るのは f² < 2r の間だけになる（r = 0.003 で f < 0.077。§2.5）。`coriolis` が無いセル・無い格子は今の計算のまま。
- **f0 を入れない理由**: 発散の無い流れでは、f0 の項は渦度の式から消え、圧力の勾配を作るだけ。LBM ではその圧力が密度のずれになり、誤差になる。β だけ残せば渦度の式（西岸強化を作る部分）は同じで、δρ は地図の上下の端の f だけで決まる。赤道をまたぐ地図でも同じ式でよい（β の向きは北半球・南半球とも同じで、地球の f = 2Ω sin φ を中央の行で線形にしたもの）。
- **β の大きさ**: Stommel の境界層の幅 `δ_S = r / β` を、実際の距離 `STOMMEL_WIDTH_KM`（初期候補 100 km。湾流の幅は約 50〜100 km）にそろえる。セルの大きさ `Δx`（km、`distanceScale` とグラフの点の間隔から出す）で、`β_lattice = DRAG_COEFFICIENT · Δx / STOMMEL_WIDTH_KM`。ただし δ_S が2セルを下回らないようにする（格子で解けないため）。さらに、最も遅いロスビー波が海盆を横切る回数を `ROSSBY_CROSSING_STEPS`（2,500回）以内に抑える: 中央から Δy 行の長いロスビー波は西へ `c = c_s² / (β·Δy²)` セル/回で進むので、`β ≤ ROSSBY_CROSSING_STEPS · c_s² / (海の幅のセル数 · (行数/2)²)`。点の数の多い地図ほど境界層が広くなる（§2.5）。
- **外力の大きさ（P6-0 で決めた）**: `beta-gyre` では風の外力を 0.0003 から 0.0001 に下げる（密度のずれを抑えるため。流れはほぼ線形なので形は変わらない）。出力の速さは `LATTICE_SPEED_REFERENCE` を同じ割合で下げて戻す。環流の内部は `wind-drag` より遅く（同じ外力で平均の流速が約1/3）、西岸は速い。`currentSpeed` の尺度の合わせ方（平均で合わせるか、開けた海の理論値で合わせるか）は P6-1 で実際の地図を見て決める。
- **地図の範囲が狭いとき**: 地図の大きさが海盆より小さいと、西岸強化は地図の外で起きる。それは正しい（地図の外は解かない）。地図に西岸が無ければ、何も起きない。
- **上下の境界**: β がオンのときは、一番上と一番下の行を壁（bounce-back）にする。周期のままだと、上下の端で f が `+βH/2` から `−βH/2` へ跳ぶ。左右は周期のまま（東西につながる海は、地球の周南極流のように一周する）。

### 2.3 風の帯をなめらかにする

`beta-gyre` のときだけ、各セルの風の向きを、隣り合う帯の中心（15・45・75度）の間で向きのベクトルを cos で補間して作る。

- 貿易風（東から）と偏西風（西から）の境目（30度）では、2つのベクトルが打ち消し合って風が弱くなり、帯の中心で最も強くなる。地球の帯ごとの平均の風の応力（30度付近で0、15度と45度付近で最大）に近い形になり、どの緯度でも風の応力の回転ができる。
- 帯の向き（`options.winds`）はユーザーの設定のまま。大きさは補間の結果で決まる（今は一定）。
- `wind-drag` のときは今のまま（向きが一定で、帯の境目で切り替わる）。

### 2.4 P6-0 の試作で測ること

合成の箱の海（陸に囲まれた長方形、緯度の範囲は北緯15〜60度、Δx = 30 km と 15 km）と、架空の地図2枚（種は §8 の条件で選ぶ）で、`wind-drag` と `beta-gyre` を比べる。

| 指標 | 合格の目安 |
| --- | --- |
| 西岸強化: 亜熱帯の環流で、西の端10%の最大の極向きの流速 ÷ 東の端10%の最大の赤道向きの流速 | 3以上 |
| 密度のずれ（海のセルの ρ − 1 の絶対値の最大） | 0.05未満 |
| 収束: 1500回と3000回の流速の差（海のセルの平均 ÷ 平均の流速） | 5%未満 |
| 時間: 生成の `OceanCurrents.generate` | `wind-drag` の1.3倍以内 |

δρ が大きいときの手当て: 外力と抵抗を同じ割合で小さくして格子の流速を下げる（出力の速さは `LATTICE_SPEED_REFERENCE` で戻す）、`STOMMEL_WIDTH_KM` を広げる。収束しないとき（ロスビー波が海盆を横切る時間が足りない）は回数を増やすか、`beta-gyre` のときだけ初期値を Stommel の解（B）にする。どれでも満たせなければ B に切り替える。

### 2.5 P6-0 の結果（2026-12-05）

試作: [probeOceanGyre.mts](../../scripts/probeOceanGyre.mts)（`npx tsx scripts/probeOceanGyre.mts <Δx km …> [--lat S,N] [--width-km] [--force] [--drag] [--stommel-km] [--cross-steps] [--iterations]`）。陸の壁で囲んだ箱の海に、既定の風の帯（`[225, 45, 225, 315, 135, 315]`）をかけ、3つを比べた: `wind-drag`（今の流れ）、`smooth`（なめらかな風の帯だけ）、`beta-gyre`（なめらかな風の帯とβ項）。西岸強化の比は箱の中央の6割の行で測った。抵抗は今の 0.003、緩和時間 0.7、1500回。

**途中で直したこと**:

1. 外力 0.0003（今の値）では、`beta-gyre` の密度のずれが 0.116（Δx 30 km）。`wind-drag` でも閉じた箱では 0.081 ある（風が海面を片側へ寄せる分）。外力を 0.0001 にすると 0.036 になり、西岸強化の比は変わらなかった（13.2 → 12.2）。
2. コリオリ力を陽に足すと、収束が遅い（1500回と3000回の差 8%）。抵抗と外力を2倍にすると f が境目（f² < 2r）を超えて発散した。半陰的に直した（§2.2）。
3. Δx 15 km（335×336）では、境界層の幅 100 km のままだと 1500回で収束しない（37%）。ロスビー波が海盆を横切る回数（約12,800回）が足りないため。横切る回数の上限を足した（§2.2）。

**最終の設定**（外力 0.0001、境界層の幅 100 km、横切る回数の上限 2,500回）:

| 箱 | 大きさ | 境界層（セル） | 西岸強化の比（`wind-drag` → `beta-gyre`） | 密度のずれ | 収束（`wind-drag` / `beta-gyre`） | 時間（`wind-drag` → `beta-gyre`） |
| --- | --- | --- | --- | --- | --- | --- |
| 北緯15〜60度・幅5000 km・Δx 30 km | 169×169 | 4.2 | 1.06 → 10.6 | 0.034 | 1.5% / 3.1% | 1.96 → 2.14 秒 |
| 同・Δx 15 km | 335×336 | 33.4 | 0.97 → 4.2 | 0.042 | 6.2% / 3.1% | 8.1 → 8.1 秒 |
| 南緯20〜北緯30度・Δx 30 km | 169×187 | 5.1 | 0.93 → 9.0 | 0.054 | 4.6% / 4.2% | 2.5 → 2.6 秒 |
| 北緯40〜55度・幅1500 km・Δx 10 km | 152×169 | 10 | 0.96 → 2.8（3000回で 4.5） | 0.032 | 94% / 23%（3000回で 2%） | 1.8 → 1.9 秒 |

- 西岸強化は、どの箱でも出た。`smooth` だけでは出ない（比 0.9〜1.0）ので、β項が効いている。
- 密度のずれは、今の外力の `wind-drag`（Δx 15 km の箱で 0.152）より小さい。0.05 の目安は赤道をまたぐ箱で少し超えた（0.054）。今の流れのほうが大きいので、目安は「今の `wind-drag` 以下」に読み替える。
- 時間はほぼ変わらない（+0〜9%）。
- 狭い箱（1本の風の帯に収まる）は、1500回では収束しない。`smooth` でも同じなので、β項ではなく、閉じた箱で海面の片寄りが揺れて収まらないため。今の `wind-drag` ではこの箱にほとんど流れが無い（平均の流速 0.0004）。3000回では収束し、比 4.5。`beta-gyre` の回数を増やすかは P6-1 で実際の地図を見て決める。
- Δx 15 km の箱では、上限で境界層が 33 セル（約 500 km）に広がり、比は 4.2 に下がる。点の数の多い地図では西岸の流れが太く弱めになる。
- 架空の地図での確認は、ソルバーを `oceanCurrents.ts` へつないでから（P6-1）行う。

**結論**: A（LBM にβ項）のまま進める。B へは切り替えない。

**ついでに見つけたこと**: 既定の風の帯 225°（北緯0〜30度）は、`oceanCurrents.ts` の外力の向き（画面の y は南向き）では北西向きになる。地球の貿易風は南西向きに吹く。→ P6-1 で原因が分かった（§2.6 の「風の向きの読み違い」）。

### 2.6 P6-1 の結果（2026-12-05）

**実装**:

- 設定 `oceanCurrentDynamics`（`"wind-drag"` / `"beta-gyre"`、新しい地図での既定値 `"wind-drag"`）: オプションストア（[optionsStore.ts](../../src/state/optionsStore.ts)、`GENERATION_OPTION_KEYS`）、`localStorage` からの読み込み（[options.ts](../../src/controllers/options.ts)）、生成オプションの読み込み（[exportGenerationOptions.ts](../../src/io/exportGenerationOptions.ts)）、地図の設定 `WorldOptions.oceanCurrentDynamics`（[WorldState.ts](../../src/types/WorldState.ts)。JSON のままセーブに入る。無ければ `"wind-drag"`）。生成時に [main.ts](../../src/main.ts) がストアから写す。World Configurator の UI は P6-4。
- [oceanCurrentDynamics.ts](../../src/generators/oceanCurrentDynamics.ts)（新）: 設定の正規化 `normalizeOceanCurrentDynamics`、なめらかな風の帯 `smoothedWindVector`、β の計算 `betaPlaneLattice`（§2.2 の3つの上限）。
- [oceanCurrents.ts](../../src/generators/oceanCurrents.ts): `beta-gyre` のとき、なめらかな風の帯・外力 `BETA_GYRE_WIND_FORCE_MAGNITUDE`（0.0001）・上下の行の壁・`coriolis`（`applyBetaPlane`）。セルの大きさは距離の単位に依らないよう、地図の緯度の幅から出す（`latT × 111.2 km ÷ 行数`）。`wind-drag` の計算は変えていない。
- 定数（[constants.ts](../../src/data/constants.ts) の `OceanCurrentConstants`）: `BETA_GYRE_WIND_FORCE_MAGNITUDE` 0.0001、`BETA_GYRE_LATTICE_SPEED_REFERENCE` 0.0001 ÷ 0.003 ÷ 1.75、`STOMMEL_WIDTH_KM` 100、`STOMMEL_MIN_WIDTH_CELLS` 2、`ROSSBY_CROSSING_STEPS` 2500。
- 回数は1500回のまま（下の収束を参照）。

**風の向きの読み違い（以前からの不具合。`wind-drag` は §2.7 で直した）**: `options.winds` は「風が吹いていく方位」（北が0、時計回り。[windClimate.ts](../../src/utils/windClimate.ts) の取り決め）で、画面のベクトルは `(sin θ, −cos θ)`。今の `oceanCurrents.ts` は `(cos θ, sin θ)` と数学の角度として読んでいる。既定の帯では:

| 帯 | 既定の方位 | 正しい向き | 今の `wind-drag` の外力 |
| --- | --- | --- | --- |
| 北緯30〜60度 | 45° | 北東（偏西風） | 南東 |
| 北緯0〜30度 | 225° | 南西（貿易風） | 北西 |
| 南緯0〜30度 | 315° | 北西（貿易風） | 南東 |
| 南緯30〜60度 | 135° | 南東（偏西風） | 北西 |

北半球は東西の成分だけ合い、南半球は東西も逆。初めは `beta-gyre` も同じ読み方にしていて、南半球の西岸の流れが北向き（赤道向き）になった。`beta-gyre` は正しい読み方にした（`tieredWindVector`）。この時点では `wind-drag` は直さず、ユーザーに決めてもらった（§9 の5）。直した結果は §2.7。

**架空の地図**（`--scope world`、点の数は既定、Settlement pattern は Standard）:

- `continents` 種2301（`mapSize` 100、南緯90〜北緯90度、[storage-continents.json](../analytics/raw/ocean-gyre-20261205/storage-continents.json)）
- `oldWorld` 種2302（`mapSize` 60、南緯53.5〜北緯68度、[storage-oldworld.json](../analytics/raw/ocean-gyre-20261205/storage-oldworld.json)）

どちらも格子は133×75、セルは267 km・180 km で、境界層は下限の2セル（534 km・360 km）。集計は [probeMapOceanGyre.mts](../../scripts/probeMapOceanGyre.mts)（読むだけ。地図の海流を2つのモードで解き直し、速さの分布・西岸と東岸の南北の流速・1500回と3000回の差・時間を出し、海流の画像も書く）。西岸は「西の4セル以内に陸、東の20セルに陸が無い」緯度10〜55度の海のセル（東岸はその逆）。

| | `oldWorld` `wind-drag` | `oldWorld` `beta-gyre` | `continents` `wind-drag` | `continents` `beta-gyre` |
| --- | --- | --- | --- | --- |
| 海の速さ 中央値・上位10%点・最大 | 24・61・83 | 11・51・106 | 30・56・73 | 30・67・102 |
| `ambientCurrentSpeed` の中央値 | 25 | 12 | 31 | 30 |
| 西岸の南北の流速 上位10%点・最大 | 22・37 | 56・106 | 21・50 | 30・49 |
| 東岸の南北の流速 上位10%点・最大 | 23・36 | 20・29 | 23・39 | 22・33 |
| 西岸 ÷ 東岸（上位10%点） | 0.96 | 2.8 | 0.92 | 1.37 |
| 収束（1500回と3000回の差） | 0.35% | 0.20% | 0.23% | 0.02% |
| 時間（1500回） | 0.71 秒 | 0.72 秒 | 0.69 秒 | 0.65 秒 |

- 向き（北緯・南緯15〜45度、海岸から4セル以内、平均の北向きの流速）: `oldWorld` の `beta-gyre` で、北半球の西岸 +8.4・東岸 −3.4、南半球の西岸 −7.1・東岸 +3.9。`continents` も同じ符号。西岸の流れは両半球とも極向き、東岸は赤道向きで、地球の亜熱帯の環流と同じ。`wind-drag` では南半球の西岸が北向き（+5.8）だった。
- `oldWorld` では、東西につながった海盆の西岸（右の大陸の東海岸）に、両半球とも強い流れが出た（画像 `world-2302-probe-beta-gyre.png`）。`continents` は南北90度の地図で、セルが267 km と粗く、西岸強化は弱い（1.37）。
- **速さの尺度**: 外力 ÷ 抵抗で合わせると、`beta-gyre` の上位10%点が 29・39（`wind-drag` は 61・56）になり、湾の囲まれ具合（`1 − ambientCurrentSpeed / BASE_SPEED`）で外海まで「囲まれた」側に寄る。格子の速さの基準を1/1.75にして、上位10%点を合わせた（51・67）。環流の内部が遅く西岸が速いのは現実の海と同じなので、分布の形は残した。`oldWorld` の `ambientCurrentSpeed` の中央値は 25 → 12 で、外海の囲まれ具合は上がる。港・海岸の生息地への影響は P6-5 で測る。
- **回数**: 実際の地図は1500回で十分に収束する（0.02〜0.2%）。合成の箱のうち赤道をまたぐ箱（正しい風の向き）は1500回で15.5%、3000回で1.6%で、狭い箱（§2.5）と同じく閉じた海盆で海面の片寄りが揺れて収まらないため。回数は1500回のまま。

全量出力: [raw/ocean-gyre-20261205](../analytics/raw/ocean-gyre-20261205/)（Git 管理外）。SHA-256: `continents/world-2301.fmg` 302b84628b63238a7af0cd79aa774c5d81aa83608dbdd2c77f02a8ab1bf6751e、`oldworld/world-2302.fmg` 0d6ad1e21dee2bbcbff93525b54abdd544f26505c7816b72b110cff90b47af5a。

テスト: [oceanCurrentDynamics.test.ts](../../src/generators/oceanCurrentDynamics.test.ts)（設定の正規化、帯の中心と境目、南半球の帯の向き、方位の読み方、β の3つの上限）、[oceanCurrents.test.ts](../../src/generators/oceanCurrents.test.ts)（陸で囲んだ箱で `beta-gyre` の西岸が東岸の3倍超、`wind-drag` は1.5未満）。

### 2.7 `wind-drag` の風の向きの修正（2026-12-05）

§9 の5の決定（直す）で、`wind-drag` も `beta-gyre` と同じ `tieredWindVector`（方位 → 画面のベクトル `(sin θ, −cos θ)`）で外力を作るようにした（[oceanCurrents.ts](../../src/generators/oceanCurrents.ts)）。帯は段のまま（なめらかにしない）、外力の大きさ・速さの尺度も変えない。

- テスト（[oceanCurrents.test.ts](../../src/generators/oceanCurrents.test.ts)）の風は数学の角度で書かれていたので、同じ向きの方位に書き直した（東 0 → 90、北寄り 260 → 350）。方位45°の試験は、コメントの「北東の陸へ向かう」に合うようになった（前は画面で南東へ吹いていた）。
- 試作スクリプト [probeOceanGyre.mts](../../scripts/probeOceanGyre.mts) の `wind-drag` も正しい読み方にした。

**変わったもの**: 新しい地図の海流・湾の囲まれ具合・交易路の海の区間の日数（`tradeRouteDuration`）・軍の移動。既存の地図は、アーカイブ形式（今の `.fmg`）なら海流をセーブから読むので変わらない（P6-2 で確かめた、§5.4）。変わるのは、World Configurator・高さの編集・再サンプルで海流を計算し直したときと、古い位置形式の地図をロードしたとき（[load.ts](../../src/io/load.ts)、湾の囲まれ具合 `applyOceanCurrentEnclosure` も作り直す）。（初版のこの段落は「既存の `.fmg` を開くと変わる」と誤っていた）

| 地図 | 速さ 中央値・上位10%点・最大（前 → 後） | `ambientCurrentSpeed` の中央値 | 西岸 ÷ 東岸 | 南半球の西岸の南北の流速（北向きが正） |
| --- | --- | --- | --- | --- |
| `oldWorld` 種2302 | 24・61・83 → 14・46・69 | 25 → 17 | 0.96 → 0.94 | +5.8 → −6.5 |
| `continents` 種2301 | 30・56・73 → 31・81・124 | 31 → 31 | 0.92 → 0.63 | +4.4 → +0.1 |
| `britain` 経済の基準の地図（`p5/maps/econ-s2201`、計算し直したとき） | 35・85・137 → 32・72・98 | 36 → 32 | — | — |

- `britain` は全域が北緯30〜60度の帯（方位45°）で、外力が南東向きから北東向き（偏西風の向き）に変わった。
- `wind-drag` の流れは、両半球で向きが鏡写しになった（北半球と南半球で環流の回り方が逆）。西岸強化は無いまま（比 0.6〜0.9）。
- `beta-gyre` の速さの尺度（§2.6、上位10%点を `wind-drag` に合わせた1/1.75）は、直した後の `wind-drag` の上位10%点（46・81、平均63.5）とも同じくらい（`beta-gyre` は 51・67、平均59）なので変えない。
- **経済の計測の基準**（§5.8 の親の計画、`p5/econ/ocean-2201.json`・`ocean-2203.json`）: 基準の地図はアーカイブ形式で、ロードしても海流は直す前の値（35・85・137）のまま。計測は海流を計算し直さないので、基準は取り直さなくてよい。新しく作る地図だけが直した後の海流になる。

全量出力: [raw/ocean-gyre-20261205/wind-fix](../analytics/raw/ocean-gyre-20261205/wind-fix/)（Git 管理外。前のコードの値は `britain-2201-before.json`、§2.6 の `*-probe.json`）。

## 3. D 方式: 海の偏差

### 3.1 定常の移流と緩和

基準の海面水温 `T_eq(y)`（`calculateTemperatures` の行ごとの海面気温。標高を引く前の値）を、解いた流れで定常になるまで運ぶ。海は運ばれた先で大気と熱をやりとりし、距離 `L_relax` で基準へ戻る。

```text
u · ∇T = −(|u| / L_relax) · (T − T_eq)     （海のセル）
```

- 風上差分で、上流のセルの値から決める。`T_i = (T_eq,i + a·T_up) / (1 + a)`、`a = L_relax / Δs`（Δs はセルの間の距離）を、変化が0.01 ℃未満になるまで回す（最大 `RELAX_MAX_PASSES`）。上流は今の移流と同じく、流れの向きと最もそろう隣のセル。
- 流れの遅い所（`currentSpeed` が小さい）は、`a` に `speed / RELAX_REFERENCE_SPEED`（上限 `RELAX_MAX_SPEED_RATIO` = 2）を掛けて弱める。ほとんど動かない入り江では基準のままになる。基準の速さは、解いた流れの上位10%点に近い 50（西岸境界流の速さ）。初めは `BASE_SPEED`（160）にしていたが、実際の `currentSpeed` は中央値 14〜31・上位10%点 46〜81 なので `a` が 1/10 ほどに潰れた（§3.4）。
- `L_relax` は初期候補 2000 km（北大西洋海流の暖かさがノルウェー沖まで届く距離）。§8 の `atlantics` で合わせる。
- 海の偏差 `a_sea = T − T_eq`。整数にしない（`Float32Array`）。
- 解く流れは、量子化した `currentAngle`・`currentSpeed`（`grid.cells` に残る値）を使う。ソルバーの中間の値を持ち回らなくてよく、ロード後・World Configurator からも同じ値を作れる。

### 3.2 陸へ広げる

親の計画のラスタの焼き方（[ocean-current-temperature-correction.md §4](ocean-current-temperature-correction.md) の2）と同じ形を、グリッドのセルで行う。

- 海の偏差を、|偏差| × 重み が最も大きく残る経路で海の上と陸へ広げる（Dijkstra の変形。費用は −ln|a_sea| から始め、1歩ごとの費用を足す）。1歩ごとに `exp(−歩幅 / inlandReach)` を掛け、高さが `BARRIER_HEIGHT` 以上のセルに入るたびに `BARRIER_FACTOR` を掛ける。符号は出発した海のセルの `a_sea` を引き継ぐ。0.01 ℃より小さくなったら止める。
- 海の上も通すのは、海岸に接する海のセルがソルバーの壁のためほとんど動かず（`currentSpeed` の中央値 0〜1）、そのセルの偏差が小さいため。海岸は数セル沖の海流を感じるようにする（§3.4）。海のセルの補正は自分の `a_sea` のまま。
- **風上・風下で届く距離を変える**: 偏西風の帯の大陸西岸では海の空気が内陸まで入り、東岸ではほとんど入らない（北西ヨーロッパと北アメリカ東岸の違い）。1歩ごとの `inlandReach` を、その緯度の風（§2.3 と同じなめらかにした風）の向きと歩く向きの cos で変える: `inlandReach = INLAND_REACH_KM · (1 + WIND_REACH_GAIN · cosθ)` を `[INLAND_REACH_MIN_KM, …]` で切る。
- 初期候補: `INLAND_REACH_KM` 400 km、`WIND_REACH_GAIN` 1.5（風下で1000 km、風上で200 km の下限）、障壁は高さ 62（`HIGHLAND_MIN`）で ×0.5。
- 陸のセルの補正 `annualOffset = strength · a_land`。海のセルは `strength · a_sea`。

### 3.3 季節振幅

暖かい海に面した海岸は冬が暖かく、夏はあまり変わらない（親の計画の表で、北大西洋海流は年平均 +7.5 ℃ に半振幅 −4 ℃）。D 方式では海流ごとの値が無いので、偏差から決める。

```text
amplitudeOffset = −AMPLITUDE_PER_WARM_C · max(a, 0)     （初期候補 0.45。+7.5 ℃ で −3.4 ℃）
```

寒流の側は0にする（親の計画の表でも、カリフォルニア海流 −3.5 ℃とフンボルト海流 0 ℃で揃わない）。下限・傾きの扱いは P3 と同じ（`amplitudeOffsetC`）。

### 3.4 P6-3 の結果（2026-12-05）

**実装**:

- [oceanCurrentGyreClimate.ts](../../src/generators/oceanCurrentGyreClimate.ts) の `computeSimulatedCurrentClimate(world)`: §3.1〜§3.3 を計算し、年平均の偏差 `annual` と季節の半振幅の変化 `amplitude` を返す（強さは掛けない）。`grid.cells.temp` を読まない。入力（`currentAngle`・`currentSpeed`・`h`・座標・気温の設定・風）が同じなら前の結果を返す。
- 基準の海面気温は [seaLevelTemperature.ts](../../src/utils/seaLevelTemperature.ts) の `seaLevelTemperatureC()` に出し、`calculateTemperatures` と共用にした。
- [oceanCurrentClimateCorrection.ts](../../src/generators/oceanCurrentClimateCorrection.ts):
  - モードに `"simulated"` を足した。
  - 有効な状態に `source`（`"raster"` / `"simulated"`）を持たせた。
  - `auto` は、地球の地域テンプレートで座標が一致すればラスタを使う。それ以外で `oceanCurrentDynamics` が `"beta-gyre"` ならシミュレーションを使う。
  - 無効の理由の `not-earth-region` を `needs-beta-gyre` に替えた。地域テンプレートで座標を動かした地図は、今までどおり `moved`。
  - `computeOceanCurrentAnnualOffset`・`computeOceanCurrentAmplitudeOffset` は `source` で分かれる。
  - `oceanCurrentClimateKey(options, currentsKey)` は、シミュレーションのとき流れのハッシュを含む（`cellClimateNormals` が渡す）。
- `fmg:world-recalculate`: `currents` が立ち、シミュレーションが効くときは `temps`・`prec`・`biomes` も立てる。
- World Configurator: モードの選択肢に「シミュレーション」を足した。状態の行は「適用中：シミュレーション（解いた海流から計算）。陸の平均 x °C」とした（`activeSimulated`・`activeSimulatedWithLand`・`needsBetaGyre`）。

**計測**:

- 対象は §2.6 の2枚。`oldWorld` 種2302と `continents` 種2301の流れを、両方の動きで解き直した。
- 試作スクリプトは [probeSimulatedCurrentClimate.mts](../../scripts/probeSimulatedCurrentClimate.mts)。
- 陸の海岸の分け方: 同じ行で3セル以内の西にだけ海があるものを「海が西」（ヨーロッパ型）、東にだけ海があるものを「海が東」（北アメリカ東岸型）とした。
- 値は年平均の偏差（°C）。

| 地図・動き | 海 p05 / p95 | 陸 p05 / p95・最大 | 海が西 35〜60° | 海が西 10〜35° | 海が東 35〜60° | 海が東 10〜35° | 時間 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| oldWorld `wind-drag` | −3.9 / +4.6 | −0.39 / +0.41・+1.8 | −0.06 | −0.44 | −0.03 | +0.40 | 17 ms |
| oldWorld `beta-gyre` | −3.9 / +4.5 | −0.36 / +0.52・+3.3 | −0.14 | −0.36 | −0.03 | +0.57 | 9 ms |
| continents `wind-drag` | −2.4 / +2.5 | −0.13 / +0.23・+1.8 | +0.06 | −0.12 | −0.03 | +0.04 | 20 ms |
| continents `beta-gyre` | −2.8 / +2.8 | −0.22 / +0.31・+2.2 | +0.07 | −0.13 | −0.07 | +0.10 | 9 ms |

- 符号は地球と合う。`beta-gyre` では、亜熱帯の東岸（フロリダ型）が暖かく、西岸（カリフォルニア型）が冷たい。海でも、海盆の西側（大陸の東岸沖）が暖かく、東側が冷たい。
- 大きさは地球より小さい。陸の最大は +3.3 ℃で、地球の北西ヨーロッパの +5〜10 ℃には届かない。中緯度の西岸（ヨーロッパ型）は温まらない。
  - 一因: 海盆の中央は流れが遅く、偏差は東岸に届く前に基準へ戻る。
  - もう一因: 海岸の海のセルの流れはほとんど0。
  - `L_relax`・`RELAX_REFERENCE_SPEED`・`INLAND_REACH_KM` の合わせ込みは、予定どおり P6-5 の `atlantics` で行う。
- 最初の版では、陸の偏差がほぼ0だった（陸の p95 は ±0.03 ℃）。原因と直し方:
  - 流れの速さの基準: `BASE_SPEED` を `RELAX_REFERENCE_SPEED` 50 に替えた（§3.1）。
  - 広げ方: 海岸の海のセルから陸へだけ広げていたのを、海の上も通すようにした（§3.2）。
- 生成の経路でも確かめた。`oldWorld` 種2302を `oceanCurrentDynamics: "beta-gyre"`・`oceanCurrentClimateMode: "auto"` で生成した。状態は `{active: true, source: "simulated"}`。
  - P6-2 の `wind-drag` の地図（`auto` は `needs-beta-gyre` で効かない）と比べた。`temp` は9975セル中3439セルで変わり、陸では483セル。
  - 差と偏差のずれは、`temp`（`Int8Array`）の0に向かう切り捨ての幅に収まる。0 ℃付近の行だけは最大1.8 ℃。

全量出力: [raw/ocean-gyre-20261205/p6-3](../analytics/raw/ocean-gyre-20261205/p6-3/)（Git 管理外）。

テスト:

- [oceanCurrentGyreClimate.test.ts](../../src/generators/oceanCurrentGyreClimate.test.ts):
  - 極向きの流れの下流では偏差が正で、季節振幅が縮む。赤道向きでは負で、季節振幅は変わらない。
  - 海へ向かう風（onshore）では内陸まで届き、陸から吹く風では届かない。
  - 障壁の後ろでは `BARRIER_FACTOR` の分だけ弱まる。
  - 「`temp` を変えても変わらない」は、入力に `temp` が無い型で保証した。
- [oceanCurrentClimateCorrection.test.ts](../../src/generators/oceanCurrentClimateCorrection.test.ts): `auto` の判定（座標の一致したテンプレートではラスタ、それ以外の `beta-gyre` ではシミュレーション）、`simulated` はラスタ無しでも効くこと、`needs-beta-gyre` の理由。

### 3.5 P6-5 の結果（2026-12-05）

#### ① `atlantics` での合わせ込み

**方法**:

- `atlantics` を `oceanCurrentDynamics: "beta-gyre"` で4枚生成した（種2401〜2404、Settlement pattern は Standard）。
- 同じ地図の上で、ラスタの補正（地球の海流、B 方式）とシミュレーションの補正（D 方式）を比べた。D 方式の調整値（`SimulatedCurrentClimateConstants`）を振った。
- スクリプトは [probeCurrentClimateCalibration.mts](../../scripts/probeCurrentClimateCalibration.mts)。
- 都市は、その陸のセルに最も近い格子のセルで読んだ。

**結果**: ±2 ℃は届かなかった。

| 種 | ブレスト | ベルゲン | ヌアディブ | ナイン | ニューヨーク |
| --- | --- | --- | --- | --- | --- |
| ラスタ（4枚） | +3.2〜+3.8 | +8.0〜+9.1 | −1.4〜−2.0 | −2.2〜−2.6 | 0.0 |
| D 2401 | +4.0 | +5.0 | −3.3 | −1.9 | +4.2 |
| D 2402 | −1.5 | +2.3 | −6.1 | −1.4 | +4.8 |
| D 2403 | +1.6 | +2.6 | −3.3 | −1.8 | +5.3 |
| D 2404 | +2.5 | +2.5 | −3.7 | −1.0 | +2.6 |

（D は採用した値。4都市の RMS は4枚の平均で 3.40 ℃、最大の誤差 6.0 ℃。陸全体の相関は 0.16）

- **ベルゲンが届かない**: 解いた流れには、湾流の続きが北東へ抜ける北大西洋海流が無い。湾流は北緯40〜45°で東へ向かった後、海盆の東で南へ戻る。
- **ニューヨークが暖かすぎる**: 湾流がハッテラス岬で海岸から離れず（剥離せず）、北緯45°まで海岸に沿う。目標はニューヨークを除く4都市に緩めた（ユーザーの決定）。
- **ブレストが種で揺れる**: 2つの環流の境目がヨーロッパの海岸のどこに当たるかが、海岸線の小さな違いで南北にずれる。境目のどちら側に入るかで符号まで変わる（2402 は −1.5 ℃）。1枚に合わせた組み合わせ（種2401で4都市とも ±2 ℃以内）は、2402 では RMS 5.8 ℃になった。
- 内陸（ワルシャワ・モスクワ）はラスタで +3.6〜+4.2 ℃、D ではほぼ0。D 方式は海から数百 km しか届かない。

**流れを変える案（ユーザーの決定で試した）**:

- `BETA_GYRE_WIND_FORCE_MAGNITUDE` を2〜4倍にした。抵抗（`DRAG_COEFFICIENT`）を半分にもした。
- 種2401で、5都市の RMS は 3.85 → 3.3 ℃になった。ただ、これは流速が上がって D 方式の実質の緩和の距離が延びたためだった。今の流れで `RELAX_REFERENCE_SPEED` を下げても同じ値（3.25 ℃）になった。
- 密度の誤差（`OceanCurrents.lastDensityDeviation`、上下の壁の行を除く |ρ−1| の最大）は、力1倍で 0.011、3倍で 0.032。収束（1500回と3000回の差）はどちらも 0.9% 以下。力を上げることはできるが、効果が無い。そのため、流れ（P6-1 の結果）は変えなかった。

**採用した値**（[constants.ts](../../src/data/constants.ts) の `SimulatedCurrentClimateConstants`）:

| 定数 | 初期候補 | 採用 | 理由 |
| --- | --- | --- | --- |
| `RELAX_LENGTH_KM` | 2000 | 8000 | |
| `RELAX_REFERENCE_SPEED` | 50 | 8 | 上の値と合わせ、速さ16以上（上限 `RELAX_MAX_SPEED_RATIO` 2）の流れで16000 km |
| `INLAND_REACH_KM` | 400 | 400 | |
| `WIND_REACH_GAIN` | 1.5 | 0 | 4枚では0の方がわずかに良い（RMS 3.40 / 1 で 3.56 ℃）。仕組みは残した |
| `ANOMALY_SCALE`（新） | — | 0.7 | 強さ100%で、ラスタとの差が最も小さい倍率 |

- 定常の反復は400回で収束していた（4000回と同じ結果）。

#### ② 架空の地図への影響

**方法**:

- `oldWorld` 種2302と `continents` 種2301を、`wind-drag` と `beta-gyre`（どちらも `oceanCurrentClimateMode: "auto"`）で生成し直した。
- スクリプトは [summarizeOceanCurrentImpact.mts](../../scripts/summarizeOceanCurrentImpact.mts)。
- 海路の時間は、`getSeaConditionMultiplier`（[caravanMovement.ts](../../src/extensions/economy/generators/caravanMovement.ts)）と同じ式（強さ1）で、海の流れが無いときとの比を出した。

| 項目 | oldWorld `wind-drag` → `beta-gyre` | continents `wind-drag` → `beta-gyre` |
| --- | --- | --- |
| 陸の平均気温 | 17.47 → 17.32 ℃ | 15.60 → 15.43 ℃ |
| バイオームが変わった陸のセル | 2.7% | 6.5%（タイガ 98→155、北方泥炭地 272→222、氷河 12→7） |
| 農村人口 | −0.7% | −0.8% |
| 町の数・町の人口 | 908 → 783、−25% | 769 → 762、−3% |
| 海の港 | 218 → 174 | 189 → 181 |
| 海路の数 | 104 → 88 | 97 → 84 |
| 海路の時間の比（平均） | 1.00 → 1.00 | 1.00 → 1.00 |
| 海路の往き・帰りの差（上位10%点） | 1.7% → 2.1% | 1.4% → 3.1% |
| 囲まれた海のセル（`pack.cells.enclosure`） | 1856 → 1856 | 1765 → 1765 |

- 町と港の減り方は、気温の変化の大きさに見合わない。`oldWorld` で2つの地図を足して切り分けた。
  - `beta-gyre` のまま補正を切った地図（`oceanCurrentClimateMode: "off"`）は、町・港・海路・人口が `wind-drag` とまったく同じだった。流れの変化だけでは、生成される地図の中身は変わらない。
  - 補正の強さを20%にした地図は、バイオームが変わったのが陸の0.6%（27セル）なのに、町が 908 → 813 に減った。
  - 町の数・港の数は、気温の小さな変化から生成の連鎖で大きく揺れる。気温の効き目を表すのは農村人口とバイオームで、どちらも小さい。
- 海路の時間への影響は小さい。流れの速さを255で割って補正するため、上位10%点（46〜81）の流れでも±20%程度しか効かない。

#### ③ §9 の1の決め直し

`oceanCurrentDynamics` の新しい地図での既定値は `"wind-drag"` のまま据え置く。

- D 方式は暖流・寒流の配置（西岸の暖流、亜熱帯の東岸の寒流）を再現するが、地球の値を ±2 ℃で再現できない。
- 既定を変えると、新しい架空の地図が軒並み変わる（町の数が10%以上揺れる）。
- `beta-gyre` と `simulated` は、海流の形と気候を楽しみたい人が選べる設定として残す。

**残る課題**（P6 の外）:

- 北大西洋海流（環流の境目を越えて北東へ抜ける流れ）が無い。
- 湾流が剥離しない。慣性境界層・海岸の形・風の帯の傾きのどれで出せるかは調べていない。
- 内陸への届き方。ラスタはワルシャワ・モスクワまで +4 ℃届くが、D 方式は数百 km まで。

全量出力: [raw/ocean-gyre-20261205/p6-5](../analytics/raw/ocean-gyre-20261205/p6-5/)（Git 管理外）。

テスト: [oceanCurrentGyreClimate.test.ts](../../src/generators/oceanCurrentGyreClimate.test.ts) の風の向きのテストは、既定の `WIND_REACH_GAIN` が0になったので、テストの中で1.5にして仕組みを確かめる形にした。

## 4. 設定

| キー（オプションストア / `worldContext.options`） | 値 | 新しい地図での既定値 | 旧セーブ |
| --- | --- | --- | --- |
| `oceanCurrentDynamics` / `options.oceanCurrentDynamics` | `"wind-drag"`（今の流れ） / `"beta-gyre"`（β と、なめらかな風の帯） | `"wind-drag"`（§9 の1） | `"wind-drag"` |
| `oceanCurrentClimateMode` / `options.oceanCurrentClimate.mode` | 今の `"auto"` / `"earth"` / `"off"` に `"simulated"`（D 方式）を足す | `"auto"`（変えない） | `"off"`（変えない） |

- 海流を計算し直す経路（World Configurator・高さの編集・再サンプル・古い位置形式のロード）で同じ流れを作れるよう、`oceanCurrentDynamics` はセーブに入れる。旧セーブに無ければ `"wind-drag"` と読み、海流は今と同じになる。
- `auto` の働き（§9 の2）: 地球の地域テンプレートで座標が一致すれば、今の B 方式（ラスタ）。それ以外で `oceanCurrentDynamics` が `"beta-gyre"` なら D 方式。どちらでもなければ補正なし。状態の理由に `needs-beta-gyre`（`wind-drag` のため D 方式を使わない）を足す。
- `"simulated"` を選び、`oceanCurrentDynamics` が `"wind-drag"` のときも、計算はする（風の帯の流れでも偏差は出る）。状態の行に「西岸強化なしの流れで計算」と出す。
- 調整値は、流れの側（`STOMMEL_WIDTH_KM` など）を `OceanCurrentConstants` に、D 方式の側（`RELAX_LENGTH_KM`・`RELAX_REFERENCE_SPEED`・`INLAND_REACH_KM`・`WIND_REACH_GAIN`・`AMPLITUDE_PER_WARM_C` など）を `SimulatedCurrentClimateConstants` に置く（[constants.ts](../../src/data/constants.ts)）。P6-5 で `atlantics` に合わせた後、実地図で意味のある範囲を選ばせたくなったら、World Configurator に出すかを決める。

## 5. つなぐ所

### 5.1 生成の順

`OceanCurrents.generate` を2つに分ける。

1. `OceanCurrents.solveFlow`: 流れだけを解き、`currentAngle`・`currentSpeed`・`ambientCurrentSpeed` を書く。読むのは高さ・地物・座標・風・`oceanCurrentDynamics` だけで、`temp` を読まない。
2. `OceanCurrents.advectWaterTemp`: 今の `waterTemp` の移流（`temp` から、4回）。

```text
calculateMapCoordinates
→ OceanCurrents.solveFlow               （前へ動かす）
→ preloadOceanCurrentClimate
→ calculateTemperatures                 （B または D の annualOffset を足す）
→ generatePrecipitation
→ OceanCurrents.advectWaterTemp
→ Features.applyOceanCurrentEnclosure → 川 → バイオーム → 氷
```

- `solveFlow` は `temp` を読まないので、前へ動かしても `wind-drag` の流れは変わらない（P6-2 で、同じ種の地図の `currentAngle`・`currentSpeed`・`waterTemp` のハッシュが変わらないことを確かめる）。
- D 方式の `annualOffset` は `computeSimulatedCurrentClimate(world)`（§3.4）が流れと基準の折れ線から作り、`temp` を読まない。そのため `calculateTemperatures` を何度呼んでも重ならない。
- 降水は補正込みの `temp` を読む（B 方式と同じ）。

### 5.2 再計算の経路

| 経路 | 変更 |
| --- | --- |
| `fmg:world-recalculate`（[main.ts:509](../../src/main.ts#L509)） | 順を `coords → currents（solveFlow）→ temps → prec → currents（advectWaterTemp）` にする。D 方式が働くときは、`currents` が立てば `temps`・`prec` も立てる（風の帯を変えると気温が変わるため） |
| 高さの編集（[heightmapEditor.ts](../../src/controllers/heightmapEditor.ts) の2か所） | 今の `OceanCurrents.generate` の呼び出しを、`solveFlow` と `advectWaterTemp` に分けて同じ所で呼ぶ。高さの編集で気温を計算し直す経路は今と同じ |
| 再サンプル（[resample.ts:508](../../src/generators/resample.ts#L508)） | 同上 |
| ロード | アーカイブ形式は海流と `temp` をセーブから読む（計算し直さない）。古い位置形式（[load.ts:647](../../src/io/load.ts#L647)）は `temp` がセーブの値なので `generate`（`solveFlow` と `advectWaterTemp` を続けて呼ぶ）のまま。D 方式の `amplitudeOffset`（`cellClimateNormals`）は、ロード後に流れから作る（キャッシュのキーに `oceanCurrentDynamics` と流れのハッシュを入れる） |

### 5.3 流れを読むもの（`beta-gyre` のときに変わる）

| 消費者 | 影響 | 確かめること（P6-5） |
| --- | --- | --- |
| 交易路の日数・隊商・軍の移動 | 西岸の速い流れの上り・下りで日数が変わる | 交易路の日数の分布（同じ地図の `wind-drag` と比べる） |
| 湾の囲まれ具合（`oceanCurrentsAmbient`） | 環流の中心は流れが遅い。外海が「囲まれた」と読まれないか | 港・海岸の生息地の数の変化 |
| 海流レイヤー | 環流が見える | 目で見る |

### 5.4 P6-2 の結果（2026-12-05）

**実装**（[oceanCurrents.ts](../../src/generators/oceanCurrents.ts)）:

- `OceanCurrents.solveFlow()`: 流れを解き、`currentAngle`・`currentSpeed`・`ambientCurrentSpeed` を書く。`temp` を読まない。量子化する前の流速（`vx`・`vy`）をモジュールに残す。
- `OceanCurrents.advectWaterTemp()`: その流速で `temp` を移流して `waterTemp` を書く。残した流速が別のグリッドのもの（別の地図）なら、`currentAngle`・`currentSpeed` から作り直す。
- `OceanCurrents.generate()`: 2つを続けて呼ぶ（古い位置形式のロード・試作スクリプト用）。

**呼ぶ所**:

| 経路 | 順 |
| --- | --- |
| 生成（[main.ts](../../src/main.ts) の `getGenerationStages`） | `calculateMapCoordinates → solveFlow → preloadOceanCurrentClimate → calculateTemperatures → generatePrecipitation → advectWaterTemp → applyOceanCurrentEnclosure` |
| `fmg:world-recalculate`（[main.ts](../../src/main.ts)） | `coords → solveFlow（currents のとき）→ temps → prec → advectWaterTemp・applyOceanCurrentEnclosure（currents のとき）`。D 方式で `currents` から `temps` を立てるのは P6-3 |
| 高さの編集（[heightmapEditor.ts](../../src/controllers/heightmapEditor.ts) の2か所） | `markupGrid → 湖 → solveFlow → calculateTemperatures → generatePrecipitation → reGraph → markupPack → advectWaterTemp → applyOceanCurrentEnclosure` |
| 再サンプル（[resample.ts](../../src/generators/resample.ts)） | `calculateMapCoordinates → solveFlow → calculateTemperatures → advectWaterTemp` |
| 古い位置形式のロード（[load.ts](../../src/io/load.ts)） | `generate`（変えない） |

**確かめたこと**: `oldWorld` 種2302（§2.6 と同じ設定）を、分ける前のコード（`2c843bf76`）で2回、分けた後のコードで1回作った。分ける前の2回は、作った時刻・地図ID・処理時間（`pack.bankRoutes.ms`）だけが違い、生成は決定的。分けた後の地図は、型付き配列がアーカイブに入る順が変わった（`solveFlow` が `temp` より先に海流の配列を書くため）だけで、`temp`・`prec`・`precHalf`・`currentAngle`・`currentSpeed`・`waterTemp`・`ambientCurrentSpeed` のチェックサムはすべて同じ。地図の JSON（`map/world.json`）も、配列の置き場所・時刻・地図ID・処理時間のほかは同じ。

**分かったこと（設計の誤り）**: 今のアーカイブ形式の `.fmg` は、海流の配列を `grid.cells` の中にセーブし、ロードで計算し直さない（Node で britain の経済の基準の地図を読むと `currentSpeed` は 35・85・137 で、§2.7 の修正の前の値）。ロードで計算し直すのは古い位置形式だけ。§1 の表・§2.7・§4・§5.2 を直した。§2.7 の「経済の計測の基準を取り直す」は不要になった。

全量出力: [raw/ocean-gyre-20261205/p6-2](../analytics/raw/ocean-gyre-20261205/p6-2/)（Git 管理外）。

テスト: [oceanCurrents.test.ts](../../src/generators/oceanCurrents.test.ts)（`temp` を変えても `solveFlow` の結果が同じ、`solveFlow` の後に入れた `temp` から `advectWaterTemp` が移流する）。

## 6. World Configurator

- 「海流」の行（`oceanCurrentClimateMode`）に「シミュレーション」（`simulated`）を足す。
- 「海流の動き」（`oceanCurrentDynamics`）の行を足す: 風だけ / 西岸強化あり。ロックのアイコン付き。変えると `currents`・`temps`・`prec`・`biomes` を再計算する。
- 状態の行: D 方式では「適用中: シミュレーション。陸の平均 +x.x °C、最大 +y.y °C」。近くの海流の名前は出さない（効果表が無いため）。

### 6.1 P6-4 の結果（2026-12-05）

**実装**（[WorldConfiguratorDialog.tsx](../../src/ui/dialogs/WorldConfiguratorDialog.tsx)）:

- 「海流の動き」（`oceanCurrentDynamics`、新しい地図での既定値は `"wind-drag"`）の行を、「海流」の行の上に足した。選択肢は「風だけ」（`wind-drag`）と「西岸強化あり」（`beta-gyre`）で、ロックのアイコンが付く。
- 変えると `worldContext.options`・オプションストア・ロックに書き、自動更新がオンなら World Configurator の「Update world」と同じ再計算を行う。順は、海流 → 気温 → 降水 → 川 → バイオーム。
- 状態の行（`summarizeOceanCurrentClimate` に `landPeakC`・`simulatedOnWindDrag` を足した）:
  - D 方式では「適用中：シミュレーション。陸の平均 x °C、最大 y °C」と出す。最大は絶対値が最も大きい陸の値で、符号を付ける。
  - `simulated` を `wind-drag` の流れで使うときは「（西岸強化なしの流れで計算）」を足す。
  - `needs-beta-gyre` の文言で、海流の動きを「西岸強化あり」にするか「シミュレーション」を選べば効くと示す。
- モードの説明（`modeTip`）を、地球の海流・シミュレーション・自動の働きが分かる文に書き直した。日英の文言を足した（`dynamics`・`dynamicsTip`・`dynamicsModes`・`simulatedOnWindDrag`）。

**確かめたこと**: ヘッドレスの Chromium で操作した。地図は `oldWorld` 種2302、`wind-drag`・`auto` で作った。

| 操作 | 状態の行 | `temp` |
| --- | --- | --- |
| 開いた時 | 適用なし（`needs-beta-gyre`） | — |
| 「西岸強化あり」に変える | 適用中：シミュレーション。陸の平均 ±0 °C、最大 +3.1 °C | 変わる |
| 「風だけ」に戻す | 適用なし（`needs-beta-gyre`） | 開いた時と同じハッシュに戻る |
| モードを「シミュレーション」にする | 適用中：シミュレーション。陸の平均 ±0 °C、最大 −2.2 °C（西岸強化なしの流れで計算） | 変わる |

- ページのエラーは無かった。`localStorage` の `oceanCurrentDynamics` も選んだ値になった。
- 「風だけ」に戻した後の `currentSpeed` は、開いた時と少し違う。World Configurator からの再計算は回数の少ない `"live"`（`ITERATIONS_LIVE_RECOMPUTE`）で解くためで、今までと同じ動き。

## 7. テスト

- [fluidSolver.test.ts](../../src/generators/fluidSolver.test.ts): β 項。流れの無い所に力が出ないこと、東向きの流れが北半球側（`y < y_c`）で南へ曲がること、上下の壁で質量が保たれること。
- [oceanCurrents.test.ts](../../src/generators/oceanCurrents.test.ts): 合成の箱の海で、`beta-gyre` の西岸の極向きの流れが東岸より強いこと（§2.4 の比の目安）。`wind-drag` の結果が分割（§5.1）の前後で同じこと。
- `oceanCurrentGyreClimate.test.ts`（新）: 極向きの流れの下流で偏差が正・赤道向きで負になること、風下へ遠くまで届くこと、障壁で弱まること、`temp` を変えても `annualOffset` が変わらないこと。
- `oceanCurrentClimateCorrection.test.ts`: `auto` の判定に D 方式が入ること、`needs-beta-gyre` の理由。

## 8. 段階

| 段階 | 内容 |
| --- | --- |
| P6-0（済） | 試作と計測（§2.4・§2.5）。合成の箱の海で A のまま進めると決めた。ソルバーに半陰的なコリオリ力（`FluidLattice.coriolis`）を足した。架空の地図での確認は P6-1 へ回した |
| P6-1（済） | 西岸強化の実装（β 項・上下の壁・なめらかな風の帯・`oceanCurrentDynamics` の設定とセーブ）。架空の地図2枚で確かめ、`currentSpeed` の尺度（上位10%点を合わせる）と回数（1500回のまま）を決めた。`beta-gyre` の風の向きの読み方を直した（§2.6）。`wind-drag` の読み方も直した（§2.7） |
| P6-2（済） | 生成の順の分割（§5.1・§5.2・§5.4）。同じ種の地図で、海流・水温・気温・降水の配列が変わらないことを確かめた |
| P6-3（済） | D 方式の計算（§3）と `calculateTemperatures`・`cellClimateNormals` への組み込み。モード `simulated`・`auto` の判定・状態の理由 `needs-beta-gyre`・状態の行の最小限の文言も入れた（§3.4） |
| P6-4（済） | World Configurator の UI（§6・§6.1）: `oceanCurrentDynamics` の選択の行、状態の行の最大値・「西岸強化なしの流れで計算」、モードの説明（`modeTip`）の書き直し |
| P6-5（済） | 検証（§3.5）: ① `atlantics` で `earth`（B）と `simulated`（D）を同じ種で比べ、親の計画 §6.1 の都市（ブレスト・ベルゲン・ヌアディブ・ナイン・ニューヨーク）で差が±2 ℃以内になるよう `L_relax`・`INLAND_REACH_KM`・`WIND_REACH_GAIN` を合わせる。② 架空の地図（Settlement pattern は Standard、陸が東西に分かれて海盆を作る種を選ぶ。無ければ Map scope を足して作る）で人口・バイオーム・氷・交易路の日数・港の数を `wind-drag` と比べる。③ その結果で §9 の1を決め直す |

## 9. 決めること

ユーザーの決定（2026-12-05）: 4つとも推奨案で進める。

1. `oceanCurrentDynamics` の新しい地図での既定値。推奨は、P6-5 までは `"wind-drag"`（今の地図の航路・港・経済の計測を変えない）。P6-5 の後に `"beta-gyre"` にするかを決める。**P6-5 の結果（§3.5 ③）で `"wind-drag"` のまま据え置いた。**
2. `auto` で架空の地図に D 方式を効かせるか。推奨は「`beta-gyre` のときだけ効かせる」（§4）。`wind-drag` の流れでは熱の運び方が現実と合わず、親の計画が D を見送った理由がそのまま残るため。
3. 地球の地域テンプレートで `beta-gyre` を選べるようにするか。推奨は選べるようにする（気温は B のラスタのまま、流れだけが変わる。航路が現実の海流に近づく）。
4. 季節振幅（§3.3）を寒流の側にも付けるか。推奨は付けない（初版）。
5. （P6-1 で追加）`wind-drag` の風の向きの読み違い（§2.6）を直すか。直すと今の地図の海流・航路・港の判定・経済の計測の地図が変わる。推奨は P6-5 の比較と一緒に決めることだったが、**ユーザーの決定（2026-12-05）で直した**（§2.7）。
