# FMG の港モデルの見直し: 港を独立した存在にし、生成の順序を固定する

状態: 設計。H0(計測)・H1(港の読み取りモデル)・H2(川を海岸で終え、渡河を描いた川で求める)・H2b(川の描画幅)実装済み 2026-12-02(§12〜§15)。2026-10-17 作成、2026-12-02 改訂(§2.1、§4.1、§5.1、§6.4、§7.1、§11、§12 を追加。§9・§10 に決定を反映)
前身: [estuary-port-pair-relocation.md](estuary-port-pair-relocation.md)(取り下げ。§1〜§2 の事例と原因、§10 の取り下げ理由を参照)
関連: [waterfront-town-proximity.md](waterfront-town-proximity.md)、[river-vessels-and-downstream-trade.md](river-vessels-and-downstream-trade.md)、[bridge-skew-policy.md](bridge-skew-policy.md)、[fmg-settlements-and-perpendicular-crossings.md](fmg-settlements-and-perpendicular-crossings.md)、[simulation-channel-server.md](simulation-channel-server.md) §16

## 1. 目的

FMG では、港に関わる値が別々の段階で、別々の基準によって決まる。後から 1 つを直すと、別の所で不整合が出る。本設計では、港を都市から独立した存在(Harbour)にし、次の 4 つを 1 か所で、1 つの形(描いた海岸と、物理幅の川)に基づいて決める。

- 港の位置
- 港が面する水域
- 港に入れる船の種類
- 航路の端点

都市の位置、港、陸の道、航路は、この順に 1 回ずつ決める。後から都市を動かして直す処理(`repairDualPortPlacements` など)は不要にする。

## 2. 現状の構造(2026-10-17 時点のコード、2026-12-02 に再確認)

| 値 | 決まる所 | 基準 |
| --- | --- | --- |
| 港の有無 `burg.port`(水域の feature id) | `BurgsGenerator.shiftSteps` → `collectPortCandidates` / `selectPorts` / `promoteToPortSteps` | セル(`cells.haven`、`cells.harbor`、川の流量) |
| 港の種類 `seaPort` / `riverPort`、`waterAccess.port` | `updateBurgWaterAccess`、`getBurgPorts`(航路があるかどうかからも推定する) | セルの隣接 + フラグ |
| 都市の位置(海港) | `getCloseToEdgePoint`(haven との境界の辺へ寄せる) → `settledShorePort` | セルの辺 → 描いた海岸 |
| 都市の位置(河川港・河口) | `shiftTowardsRiverBankSteps` / `riverBankSteps` → `dualPortPlacementTask`(地図の準備後、読み込み時にも走る) | 物理幅の川と描いた海岸 |
| 描いた海岸 | `coastlineFractal`(`portCoastPlacement: "pinned"` のときは、港のセルの辺を固定する) | 港の選択に依存する |
| 海の航路 | `routes-generator` の `generateSeaRoutes`。セルの graph の上で、陸から水へは haven を通らなければならない | セル |
| 航路の端点 | `getPortAnchorPosition`(都市のセルと haven の共有辺の中点から、少し水側) | セル |
| 川の航路 | `riverLaneFrom` / `alongRiverToBurg`(`navigation: "river"`、group は同じ `searoutes`) | 川のセルの列 + 都市の位置 |
| 都市を動かした後の航路 | `reconnectRelocatedBurgSeaRoutes`(端点を付け替えるだけ) | — |
| 都市を動かした後の陸の道 | `reconnectRelocatedBurgLandRoutes`(旧位置から新位置へ直線を足す)、または `generateWorldLandConnections` で陸の道を全部作り直す | 直線 / 全体の再生成 |
| 道の川の交差の位置 / 橋の長さ | `resolveRiverCrossingsForRoutes` | 位置: FMG の川の**折れ線**(`Rivers.addMeandering`)/ 長さ: 物理幅(`Rivers.getWidth`) |
| 船の種類 | 航路の `navigation`(`"river"` か、なし)。`seaRouteGraph` は川の航路を除く。経済の利用側は未調査 | 航路単位 |

事例(world-1、Szerhir #11・Khiachaqoh #395)で見えた症状:

1. 都市がセルの外や海のセルの上へ寄り、隣の都市に重なった。
2. 河口の川の交差が、描いた海岸の外(海の上)にあった。
3. 海の航路の端点(セルの辺)と都市の位置(描いた海岸)が食い違い、修復の後に航路が陸を貫いた。
4. 港のフラグを外しても、航路が残った。
5. 川の航路が河口の近くまで下ってから、都市へ折り返した(汽水域で折り返す)。
6. 海の船と川の船の区別が航路にしかなく、外洋の船が川を遡上しないことを保証できない。

どれも、「セルで決めた値」と「描いた形で決めた値」が混ざっていること、そして後から片方だけを直していることから起きている。

### 2.1 追加で確認した原因(2026-12-02)

1. **生成の順序が循環している。** `main.ts` の順序は `Burgs.generate` → `Burgs.shift` → `Routes.generate` → `Burgs.specify`(最終人口)→ 地図の準備後の `dualPortPlacementTask` である。都市の半径 R は最終人口で決まり、最終人口は道の後に決まる。そのため、R に合わせて決めた位置に、後から道を合わせることになる(位置 → 道 → 人口 → R → 位置)。
2. **河川港のフラグがセルの属性だけで決まる。** `updateBurgWaterAccess` は `cells.r[burg.cell]` と流量だけで `port.river` を立て、都市から川までの距離を見ない。セル(30〜50 km)のどこかに川があれば、都市から離れていても河川港になる。`waterfrontIssues` は距離の超過を検出するが、警告するだけでフラグは外さない。
3. **陸の道のつなぎ直しが、失敗したときの扱いを持たない。** 乾いた直線が引けない場合は「セルの道と同じように渡る」扱いになり、`bridgeSkewPolicy` を通らない。`generateWorldLandConnections` が失敗すると都市の移動自体を諦め、成功すると陸の道全体が別の形に変わる。どちらの場合も、陸路が途切れるか、利用者が見ていた道が消える。
4. **川の形の基準が処理ごとに違う。** 河岸への都市の配置と CE の岸は、物理幅の川を Catmull-Rom 曲線の中心線で作った多角形(`RegionalRiverGeometry`)を使う。道の交差の位置は、同じ点列をつないだ**折れ線**の中心線と道の交点で決める(`resolveRiverCrossingsForRoutes`)。橋の長さは物理幅(`Rivers.getWidth`)で求めている。H0 の計測(§12)では、交差の点の約 4 割が物理幅の水面の外にあり、曲線の中心線から最大で約 1 km 離れていた。また、FMG の地図に描く川は描画幅(表示のために太くした幅。小さい川で物理幅の約 7 倍、大河の河口で約 1.7 倍)なので、河岸の都市が川の中にあるように見える。
   - 2026-12-02 訂正: 改訂の当初は「道の交差・橋の長さは描画幅を使う」と書いたが、H0 の調査で誤りと分かった。食い違うのは幅ではなく、中心線(折れ線と曲線)である。
5. **幅の広い川の両岸を、道の graph が区別しない。** セルの graph では、1 つのセルの中の左岸と右岸が同じノードになる。どちらの岸を通るかを、探索の段階で選べない。

## 3. 守るべき条件(不変条件)

| ID | 条件 |
| --- | --- |
| H1 | 都市は 1 セルに 1 つ。都市の中心は、自分のセルの中の描いた陸の上にある |
| H2 | 港は必ず 1 つの水域に面する。岸壁の点(quay)は、その水域の描いた岸の上で、都市のセルの中、または都市のセルに隣接する水のセルの中にある(生成オプション `harbourQuayScope`。既定 `cellAndAdjacentWater`。`homeCell` は都市のセルの中だけ。§4.2) |
| H3 | 岸壁と都市中心の距離は、CE の都市半径 R を基準とした帯の中に収まる(waterfront-town-proximity.md §3) |
| H4 | 航路は岸壁から岸壁まで。途中はすべて、その航路の種類の水の上にある(海の航路は描いた陸を横切らない。川の航路は川の中にあり、河口の岸壁より海側へ出ない) |
| H5 | 航路は、両端の港が受け入れる船の種類で走る。海の船は川の港に入らない。川の船は海の航路を走らない |
| H6 | 港がなくなれば、その港の航路も消える(航路は港に属する) |
| H7 | 都市の位置・港・航路は、生成の後で動かさない。読み込み時の修復は、H1〜H6 を満たさない港を「無効」にするだけで、都市を動かさない |
| H8 | 陸の道と航路は、都市の中心ではなく、都市の接続点(岸壁と門、§4.1)につながる。最終人口で R が変わっても、接続点は動かない |
| H9 | 川の水面の判定(都市の配置、道の交差、橋の長さ、CE の岸)は、すべて物理幅の川の多角形で行う。描画幅は見た目にだけ使う(§6.4) |
| H10 | 港の有無(`burg.port`、`waterAccess.port.*`)は、有効な Harbour から計算する。セルに川や海があることだけでは港にならない |

これらは機械的に検査できる形で定め、§7 の診断 API の受け入れ条件にする。

## 4. 港のモデル

```ts
interface Harbour {
  i: number;
  burg: number;
  /** sea: open coast; lake; river: on a navigable river; estuary: where a river meets the sea. */
  kind: "sea" | "lake" | "river" | "estuary";
  waterFeature: number;      // ocean/lake feature id (sea, lake, estuary)
  riverId?: number;          // river, estuary
  cell: number;              // the burg cell; the quay lies inside it
  quay: [number, number];    // map units, on the drawn shore or the physical bank
  normal: [number, number];  // unit vector from the quay into the water
  vessels: ("sea" | "river")[]; // sea: ["sea"], river: ["river"], estuary: both (transshipment)
  status: "valid" | "invalid";
  reason?: string;           // why it is invalid (kept for the waterfront report)
}
```

- `pack.harbours` に保存する(H3 から。H1・H2 の間は保存せず、フラグから導く。§13)。都市は `burg.harbours: number[]` だけを持つ。
- `burg.port`、`seaPort`、`riverPort`、`waterAccess.port` は、有効な港から計算した値にする(H10)。保存データとの互換のため、当面は保存時に書き出す。
- 河口の都市は、「海港と河川港の 2 つのフラグ」ではなく、**河口港 1 つ**を持つ。河口港では海の船と川の船が荷を積み替える。これが、外洋の船が川を遡らない根拠になる(H5)。
- 1 つの都市が別々の水域に面する港を 2 つ持つこと(例: 海と、川の上流側の河岸)は許す。ただし、どちらの港も H2 を満たす必要がある。

### 4.1 都市の接続点(門)

都市は、陸の道がつながる「門」を持つ。

```ts
interface BurgGate {
  /** map units, on the reservation circle of radius Rres around the burg centre */
  point: [number, number];
  /** the land route (or registered land connection) that ends here */
  route: number;
}
```

- 門は、予約半径 Rres の円の上に置く。Rres は仮人口に係数 k を掛けた人口から求める(waterfront-town-proximity.md §4.1。k は lab で計測するまで 1.25)。
- 陸の道は門で終わる。門から都市の中心までの短い区間は、都市の側が持つ(保存しない。描画のたびに作る)。
- 最終人口から求めた R が Rres 以下であれば、都市の敷地が縮むだけで、門・岸壁・道・航路は変わらない。R が Rres を超える都市は、G8 で記録する(`radius-overflow`)。この場合も都市は動かさない。CE は Rres の円の外に市街を広げてよい。
- これで、生成の順序の循環(§2.1 の 1)が切れる。人口に合わせて後から都市を寄せる処理(`settledRiverSite`、`settledShorePort`)と、道をつなぎ直す処理(`reconnectRelocatedBurg*`)は不要になる。

### 4.2 岸壁の範囲のオプション(2026-12-02 決定)

描いた海岸は、セルの境界より水の側へ張り出すことが多い(§12.3 の 4)。そのため、岸壁の範囲を生成オプションで選べるようにする。

| `harbourQuayScope` | 岸壁を置ける範囲 | 用途 |
| --- | --- | --- |
| `cellAndAdjacentWater`(既定) | 都市のセルの中と、都市のセルに隣接する水のセルの中の、描いた岸 | 通常の生成 |
| `homeCell` | 都市のセルの中の描いた岸だけ | セルの境界を厳密に守る。港を持てる都市が減る |

- Options → Generation の「港の岸壁の範囲」(`GenerationSettingsTab`)で選ぶ。生成時に `world.options.harbourQuayScope` に記録し、保存・読み込みで引き継ぐ。
- この項目がない保存データ(本オプションより前の地図)は、既定(`cellAndAdjacentWater`)として扱う(`utils/harbourQuayScope.ts`)。
- 隣接する水のセルに岸壁を置いても、都市そのもの(H1)は自分のセルの陸の上に置く。
- 現時点でこのオプションを読むのは H0 の診断(`harbourOffShore`)だけである。G3〜G4(H3 の段階)で港の候補を求めるときに、同じ値を使う。

## 5. 生成の順序

| 段階 | 内容 | 使う形 |
| --- | --- | --- |
| G1 | 都市のセルを選ぶ(現状の配置と、quadtree による間隔) | セル |
| G2 | 描いた海岸と、物理幅の川を確定する。川の多角形は描いた海岸で切る(河口より海側は海として扱う) | 描いた形・物理幅 |
| G3 | 港の候補: 都市のセルの中で、岸の区間を水域ごとに求める。候補の区間がない港は作らない | 描いた形 ∩ セル |
| G4 | 港の選択(今の `selectPorts` の数の制約・文化・国の条件を引き継ぐ)と、岸壁の点の決定。同じ haven を共有する隣の都市とは、それぞれ自分のセルの区間だけを使う | 描いた形 ∩ セル |
| G5 | 都市の位置: 岸壁から法線の逆方向へ、H3 の距離をとる(距離は Rres で計算する)。河川港・河口港は、今の乾いた正方形の判定(`findRiverSettlementSiteSteps`)を使う。ただし、探索範囲は自分のセルの中に限る | 描いた形 ∩ セル |
| G6 | 航路: 岸壁を端点にして引く(§6) | 描いた形 |
| G7 | 陸の道と橋: 門から引く。道の graph は川の両岸を分ける(§5.1)。橋の角度は `bridgeSkewPolicy` | 描いた形・物理幅 |
| G7' | 最終人口(`Burgs.specify`)。R を求め、敷地だけを縮める(§4.1) | — |
| G8 | 検査: H1〜H10。満たさない港は `invalid` にして、その航路を作らない。都市は動かさない | — |

- 今の `portCoastPlacement: "pinned"`(港のセルの辺を固定して海岸を描く)は、海岸が港の選択に依存し、G2 と G3 の順序が循環する。代わりに、G4 で決めた岸壁の点を固定点として海岸を描き直す方式(岸壁の周辺だけを局所的に描き直す)にする。この描き直しは、岸壁の点を動かさないことを条件にする。
- `dualPortPlacementTask`、`settledShorePort`、`settledRiverSite` の寄せ、`reconnectRelocatedBurg*` は不要になる。廃止は段階的に行う(§8)。
- G5 で港の岸に届かない都市は、港を外して内陸の町にする(2026-12-02 決定)。

### 5.1 川の両岸を分けた道の graph

- 物理幅の川が通る陸のセルを、左岸と右岸の 2 つのノードに分ける。分ける線は、そのセルの中の川の中心線である。
- 左岸と右岸を結ぶ辺は、成立を確かめた直交橋(`bridgeSkewPolicy`)か、渡し船だけにする。それ以外の辺は、川の多角形を横切れない。
- 都市のノードは、都市の中心がある側の岸にする。門は、その岸の側にだけ置く。
- 設計の詳細と、実装済みの部品(方向・渡河の履歴を持つ探索、候補の橋)は [fmg-settlements-and-perpendicular-crossings.md](fmg-settlements-and-perpendicular-crossings.md) に従う。本書は、門と岸のノードの対応だけを決める。

## 6. 航路

### 6.1 海の航路

- 経路の探索は、今と同じく水のセルの graph の上で行う(コストと時代による制約はそのまま)。端点だけを変える。
- 端点は岸壁の点にする。岸壁から最初の水のセルの中心までの区間は、描いた水の上を通ることを確かめる。通らなければ、その港からの航路は作らない(H4)。
- 描く線(Catmull-Rom の曲線)が描いた陸をかすめないよう、線を作った後に陸との交差を検査する。交差すれば、交差するセルの区間を中心線の折れ線に戻す。

### 6.2 川の航路

- 川の航路は、川の港(または河口港)の岸壁から岸壁まで、川の中心線に沿う。
- 河口港の岸壁より海側には出ない。今の `alongRiverToBurg` は川のセルの列の最後(海のセル)まで進んでから都市へ戻るので、「汽水域で折り返す」線になる。これを廃止する。
- 河口港どうし(同じ川の、別の河口)を川の航路で結ぶことはしない。

### 6.3 船の種類

- 航路に `vessel: "sea" | "river"` を持たせる(今の `navigation` を置き換える)。両端の港の `vessels` に含まれる種類だけを許す。
- 利用側の監査: `seaRouteGraph`(川を除外済み)、`warRouteFinder`、`warFrontierBurgs`、経済の交易(`extensions/economy/context/trade.ts`、`vesselOwnership.ts`)、`getBurgPorts`、CE のサイト記述子。外洋の船が川の航路を使う経路が残っていないかを H0 で調べる。

### 6.4 川幅: 物理幅に一本化する(2026-12-02 決定、案 A)

コードには、同じ川について 2 つの幅がある。

| 幅 | 計算 | 用途 |
| --- | --- | --- |
| 描画幅 | `riverDisplayOffset` × 2(`Rivers.getRiverBanks`) | 地図全体で川が見えるよう、わざと太くした幅 |
| 物理幅 | `physicalRiverWidth(offset)` = (offset / 1.5)^1.8 | 実際の水面の幅 |

描画幅は物理幅より大きい(小さい川で約 7 倍、大河の河口で約 1.7 倍)。本設計では、判定に使う幅を物理幅だけにする(H9)。

- **判定(物理幅の川の多角形に揃える):** 都市の配置(済み)、CE の岸(済み)、乾いた直線の判定(`burgApproachDryLink`、済み)、橋の長さ(`Rivers.getWidth`、済み)、道の川の交差の位置(`resolveRiverCrossingsForRoutes`。今は折れ線の中心線との交点なので、物理幅の多角形・曲線の中心線との交差に変える)、道の graph の両岸の分割(§5.1)、岸壁の点(G3〜G4)。
- **描画(描画幅のまま):** SVG の `draw-rivers`、WebGL の `deckDataAdapters`、3D の `three-d-renderer`、Region Editor への受け渡し(`region-editor-handshake`)。
- **見た目の食い違いへの対応:** 物理幅で判定すると、FMG の地図では、河岸の都市・道・橋が太く描いた川の中に描かれる。そこで描画の幅を「物理幅と、画面上の最小の太さ(px)の大きい方」にする。拡大すると物理幅に近づき、都市や橋と川の位置が合う。縮小した地図全体の見た目は、今の描画幅とほぼ同じに保つ。画面上の最小の太さは、今の描画幅を、既定の倍率の画面上の太さに換算して決める。描画を変えるのは SVG と WebGL の両方とする。3D と Region Editor は、別の段階で判断する。
- 橋は物理幅の水面の上だけに架ける。描画幅の範囲にあっても、物理幅の水面の外であれば陸として扱う。

## 7. 診断(受け入れ条件)

`/api/sim/channels/:id/diagnostics/settlement` を拡張する。または `/diagnostics/harbours` を新設する。

| 指標 | 内容 | 目標 |
| --- | --- | --- |
| `outsideHomeCell` | H1 を満たさない都市 | 0 |
| `crowdedPairs` | 元のセル中心の距離の 0.5 倍より近い都市の組 | 0 |
| `harbourOffShore` | 岸壁が岸の上にない、またはセルの外にある港 | 0 |
| `portFlagWithoutHarbour` | 有効な Harbour がないのに港のフラグを持つ都市(H10) | 0 |
| `laneCrossesLand` | 描いた陸を横切る海の航路 | 0 |
| `riverLaneBeyondMouth` | 河口港の岸壁より海側へ出る川の航路 | 0 |
| `vesselMismatch` | 端点の港が受け入れない船の種類の航路 | 0 |
| `orphanLanes` | 有効な港を端点に持たない航路 | 0 |
| `crossingsInSea` | 描いた陸の外にある川の交差 | 0 |
| `crossingsOffPhysicalWater` | 物理幅の水面の外にある橋・渡し(H9) | 0 |
| `routeNotAtGate` | 門・岸壁以外で都市に接続する道・航路(H8) | 0 |
| `radiusOverflow` | 最終の R が Rres を超えた都市(§4.1) | 記録する(k の較正に使う) |
| `invalidHarbours` | G8 で無効になった港の数と理由 | 記録する(River-Port Lab の seed 1〜200 で、変更の前後の分布を比べる) |

### 7.1 縮尺の差への対応の選択(2026-12-02)

| 案 | 評価 |
| --- | --- |
| **セルの中に敷地の層を持つ(採用)** | セルの graph は、どの都市・どのセルを通るかだけを決める。岸壁・門・橋の位置は、描いた形と物理幅の川の上で 1 回だけ決める。§4〜§6 がこの案である |
| セルを細かくする | 計算量が二乗で増える。10 km のセルにしても、都市の半径との差は 25 倍以上残るので、根本の解決にならない |
| FMG は位置を持たず、CE に任せる | FMG の描画・経済・航路が位置を必要とするので成り立たない |

## 8. 実装計画

| 段階 | 内容 |
| --- | --- |
| H0 | 診断を §7 まで拡張し、River-Port Lab と保存済みの地図で現状の件数を記録する。§6.3 の利用側の監査(**済み 2026-12-02、§12**) |
| H1 | `Harbour` の型と、今のフラグから計算する読み取り専用のモデル。アーカイブは `pack.harbours` を受け付けて検証する(書き込みは H3 から)(**済み 2026-12-02、§13**) |
| H2 | G2: 川を描いた海岸で終える(新しい地図のみ)。道の川の交差を、描いた川と同じ曲線の中心線で求める(§6.4)(**済み 2026-12-02、§14**) |
| H2b | 川の描画の幅を「物理幅と画面上の最小の太さの大きい方」にする(SVG・WebGL)(**済み 2026-12-02、§15**) |
| H3 | G3〜G5: 新しい港の選択と都市の位置、門と Rres(§4.1)。オプションで切り替え、新しい地図だけに適用する |
| H4 | G6: 岸壁を端点とする航路と、`vessel`。川の航路の折り返しを廃止する |
| H5 | G7: 川の両岸を分けた道の graph(§5.1)と、門から引く陸の道 |
| H6 | G8 の検査と、CE のサイト記述子が港(岸壁)と門を読むようにする |
| H7 | 旧方式(`dualPortPlacementTask`、寄せ、端点の付け替え、道のつなぎ直し)の廃止と、既定の切り替え |

各段階の完了条件は、§7 の該当する指標が 0 になること。H3 以降は新しい地図だけに適用する。

## 9. 既存の保存データ(2026-12-02 決定)

- 読み込み時に、今のフラグと都市の位置から港を作る(H1)。H1〜H10 を満たさない港は `invalid` にし、その航路を表示と経済から外す。**都市は動かさない**(H7)。
- 都市の位置そのものがおかしい保存データ(world-1 の Szerhir のように、セルの外や海の上にあるもの)は、自動では直さない。Tools に「港と都市の再生成」(G3〜G8 を、その地図の上でもう一度走らせる)を用意し、利用者が明示的に実行する。経済の状態(港の施設や船)の引き継ぎ方は、未決事項とする。
- H7 の段階までは、読み込み時の `dualPortPlacementTask` を残す。H7 で、読み込み時の処理を検査だけ(G8)に置き換える。

## 10. 未決事項

決定済み(2026-12-02):

- 岸壁を置けない都市は、港を外して内陸の町にする。港の数が減ってよい。
- 保存データは自動では直さない(§9)。
- 判定に使う川幅は物理幅に一本化する(§6.4、案 A)。
- 岸壁の範囲は「都市のセルと、隣接する水のセル」を既定とし、「都市のセルのみ」を生成オプションで選べるようにする(§4.2、H2)。

未決:

- G4 で岸壁の周辺だけを描き直す方式が、`coastlineFractal` の今の実装で可能かどうか。不可能なら、港のセルの区間は直線の海岸にする(取り下げた設計の §5.1 と同じ)。
- 河口港の積み替えを、経済(交易の費用・時間)にどう反映するか。
- 湖の港と、湖から流れ出る川(`resolveLakePortFeature`)の扱い。湖の港は「湖」の水域に属し、海の船は入らない、を基本とする。
- `invalid` になった港を持つ都市の `type`(Naval)を、文化の既定値に戻すかどうか。
- 0.5、k = 1.25 などの係数は、River-Port Lab の分布で較正する(推定値のままにしない)。
- 2R の上限を小村にも適用するか(下限 150 m を設けるかどうか。waterfront-town-proximity.md §8 の 2)。
- 川の描画の「画面上の最小の太さ」の具体的な値と、3D・Region Editor の川幅をどちらに揃えるか(§6.4)。


## 11. 改訂の記録

- 2026-12-02: `repairDualPortPlacements` の精度の問題を受けて見直した。後から都市を動かす方式では直らないことを確認し(§2.1)、門(§4.1、H8)、物理幅への一本化(§6.4、H9)、港のフラグの計算(H10)、両岸の分割(§5.1)、縮尺の差への対応の選択(§7.1)を追加した。実装計画を H0〜H7 に組み直した。
- 2026-12-02: H0 を実装し、計測結果を §12 に記録した。
- 2026-12-02: H2 の岸壁の範囲を広げ、生成オプション `harbourQuayScope` を追加した(§4.2)。§2.1 の 4 と §6.4 の「道の交差は描画幅」という記述を、「交差の位置は折れ線の中心線、橋の長さは物理幅」に訂正した。

## 12. H0 の計測結果(2026-12-02)

### 12.1 実装

| 物 | 内容 |
| --- | --- |
| `src/services/harbourDiagnostics.ts` | §7 の指標を計算する読み取り専用の関数 `harbourDiagnostics(world, unit)`。従来の `/diagnostics/settlement` の計算(セルの外の都市、寄り過ぎの組、海の上の交差)もここへ移した |
| `GET /api/sim/channels/:id/diagnostics/harbours?detailLimit=50` | シミュレーションのチャンネルサーバーの新しい API(`/debug` の一覧にも追加) |
| River-Port Lab `include: ["harbours"]` | 地図ごとの記録(`map.harbours`)に件数を加える |
| `npx tsx scripts/harbourDiagnostics.mts <file.fmg>...` | 保存済みの .fmg を Node で読み、保存時の状態と、`repairDualPortPlacements` を強制的に再実行した後の状態を計測する |
| `src/services/harbourDiagnostics.node.test.ts` | `tests/fixtures/sim-golden.fmg` の件数を固定する |

指標の定義(現行のデータで測れる近似):

| 指標 | 定義 |
| --- | --- |
| `portFlagWithoutHarbour` | 港のフラグ(`waterAccess.port.*`)があるのに、`waterfrontIssues` が岸までの距離の超過・岸なし・河岸の未配置を出す港(種類別) |
| `harbourOffShore` | 帯の中にある岸壁の点(海・湖: 描いた岸の最寄り点、川: 配置した河岸の点)が、`harbourQuayScope` の範囲の外にある港。`quaysInAdjacentWater` は、隣の水のセルにある岸壁の数(範囲に関係なく数える) |
| `laneCrossesLand` | 描いた航路(描画と同じ点列を Catmull-Rom α=0.5 で曲線にし、50 m ごとに標本を取る)が、両端の都市の半径 + 60 m の外で、描いた陸を 100 m を超えて通る海の航路 |
| `laneTerminalFoldBack` | 航路の最後の区間(haven 側の端点から都市まで)が、航路の進行方向から 90° を超えて折り返すもの |
| `riverLaneBeyondMouth` | 川の航路のセルの列に海のセルが入るもの(セル単位の判定。岸壁ができる H4 以降に、岸壁を基準にした判定に替える) |
| `orphanLanes` / `vesselMismatch` | 端点に港の都市も、他の航路との合流もない航路 / 端点の港が受け入れない種類の航路 |
| `landRouteEndsOffTown` / `landRouteDanglingEnds` / `townsWithoutLandRoad` | 都市のセルで終わるのに都市から半径 + 50 m より遠い陸の道の端 / 都市にも他の道にもつながらない端 / 他の都市がある陸塊の上で、陸の道が 1 本も届かない都市 |
| `crossingsOffPhysicalWater` | 道の川の交差の点が、物理幅の川の多角形(`SettlementGeometrySession`)の外にあるもの |

`routeNotAtGate`(H8)と `radiusOverflow` は、門と予約半径ができる H3 以降に測る。

### 12.2 結果

River-Port Lab、control(現行のアルゴリズム)、seed 1〜200(194 地図、都市 1,824)と、保存済みの世界地図。

| 指標 | Lab 合計 | 発生した地図 | world-102(salt) | world-102(birth) | world-20261130 |
| --- | --- | --- | --- | --- | --- |
| 都市 | 1,824 | — | 411 | 409 | 610 |
| `outsideHomeCell` | 53(2.9%) | 47 | 11 | 7 | 2 |
| `crowdedPairs` | 14 | 13 | 1 | 1 | 4 |
| 港のフラグ 海 / 湖 / 川 | 457 / 15 / 221 | — | 66 / 0 / 49 | 57 / 0 / 45 | 76 / 12 / 43 |
| `portFlagWithoutHarbour` 海 / 湖 / 川 | 23 / 0 / 3 | — | 2 / 0 / 0 | 1 / 0 / 0 | 0 / 1 / 1 |
| `harbourOffShore`(`homeCell`)海 / 湖 / 川 | 260 / 11 / 52 | — | 50 / 0 / 11 | 39 / 0 / 9 | 50 / 7 / 1 |
| うち隣の水のセル(`quaysInAdjacentWater`) | 304 | — | 52 | 39 | 56 |
| `harbourOffShore`(既定 `cellAndAdjacentWater`)合計 | 19 | — | 9 | 9 | 2 |
| 河口(海+川のフラグ)/ 両方とも帯の中 | 124 / 112 | — | 17 / 15 | 14 / 13 | 8 / 8 |
| 海の航路 / 川の航路 | 235 / 24 | — | 71 / 9 | 59 / 10 | 89 / 12 |
| `laneCrossesLand`(陸の上の長さ) | 63(572 km) | 51 | 11(65 km) | 8(47 km) | 6(13 km) |
| `laneTerminalFoldBack` | 25 | 23 | 7 | 4 | 0 |
| `riverLaneBeyondMouth` / `vesselMismatch` / `orphanLanes` | 0 / 0 / 1 | — | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `landRouteEndsOffTown` / `landRouteDanglingEnds` | 0 / 0 | — | 0 / 0 | 0 / 2 | 0 / 3 |
| `townsWithoutLandRoad` | 59 | 49 | 0 | 1 | 0 |
| 川の交差 | 1,425 | — | 331 | 380 | 373 |
| `crossingsInSea` | 56(3.9%) | 46 | 15 | 11 | 7 |
| `crossingsOffPhysicalWater` | 622(44%) | — | 123 | 167 | 162 |

数値の注意:

- Lab の地図は、生成後の map-ready で `dualPortPlacementTask` がすでに走った後の状態である(生成された .fmg の `loadRepairs.dualPortPlacement` は 1)。Lab の 40 地図と保存済みの世界地図で修復を強制的にもう一度走らせても、動いた都市は 0 だった。修復の前の状態は、今の生成の流れでは取り出せないので、記録していない。
- world-1(Huetia)は、この作業環境にチャンネルのデータがないため計測していない。チャンネルサーバーに置けば、同じ API で測れる。
- world-102 の birth と wet-pastoral は同じ地図(シミュレーションの状態だけが違う)で、件数も同じだった。

### 12.3 分かったこと

1. **橋の位置が水面と合わない(44%)。** 交差の点は FMG の折れ線の中心線の上にある(距離 0 m)。一方、物理の水面は曲線の中心線で作られていて、交差の点から最大で約 1 km 離れている(sim-golden で検証。曲線までの距離 0〜970 m、川幅 40〜690 m)。橋の長さは物理幅で正しいが、架ける位置がずれている。H2 で、交差を物理幅の多角形に対して求める。
2. **航路が陸を通る(海の航路の 27%)。** 最も長いのは、航路の端点がセルの中心(または haven の辺)にあり、海岸に寄せた都市まで描画の最後の区間を伸ばしているもの。sim-golden の route 68 は、端点から都市まで 18 km あり、15 km が陸の上だった。90° を超えて折り返す最後の区間も 25 本ある。H4(岸壁を端点にする)で解消する対象である。
3. **港のフラグと岸の距離は、修復の後ではほぼ合っている。** 帯の外の港は、海で 5%、川で 1.4% だった。修復(寄せ)は「岸までの距離」には効いている。その代わりに、上の 2 のような、航路の歪みと陸の横断を生んでいる。
4. **岸壁が都市のセルの外になるのは、ほぼすべて海側の隣のセル(323 件中 304 件)。** 描いた海岸は、セルの境界より水の側に張り出すことが多い。そのため、「岸壁は都市のセルの中」(H2)を厳密に当てはめると、海港の半数以上が無効になる。H2 の範囲を「都市のセルと、隣接する水のセルの、描いた岸の上」に定め直した。厳密な範囲は生成オプションで選べる(§4.2)。
5. **都市がセルの外にある・近すぎるのは、地図の約 4 分の 1 で起きる**(セルの外 47 地図、近すぎる組 13 地図)。生成時の河岸の配置(探索の範囲がセルの 2 倍まで届く)が原因と考えられる。H3 で探索の範囲をセルの中に限る。
6. **陸の道が届かない都市が Lab で 59(3.2%)。** 一方、道の端が浮いている(`landRouteDanglingEnds`)ものは、Lab で 0、世界地図で 0〜3 だった。道が切れているのではなく、最初から道が引かれていない都市が多い。原因(島、渡れない川で取り除かれた道など)の内訳は未調査で、H5 の前に調べる。
7. `riverLaneBeyondMouth` と `vesselMismatch` はセル単位では 0 だった。ただし、「汽水域で折り返す」線は、セルの列ではなく点の並びの問題なので、岸壁ができる H4 で測り直す。

### 12.4 船の種類の利用側の監査(§6.3)

| 利用側 | 川の航路の扱い | 判定 |
| --- | --- | --- |
| `seaRouteGraph`(→ `warRouteFinder`、`warFrontierBurgs`、nobility の戦略・戦闘・防衛、economy の `foodImportNetwork`) | `navigation === "river"` を除く | 問題なし |
| economy `technologyInstruct` | 川の航路を除く | 問題なし |
| `utils/burgPorts.ts`(`getBurgPorts`) | 川と海を区別する | 問題なし |
| economy `marketTradeOpportunities`(交易の距離) | `group === "searoutes"` をすべて `kind: "sea"` にする。川の航路の辺が「海」として数えられ、川の航行のグラフ(`kind: "river"`)と同じ辺で短い方が残る | **要修正**(H4 の `vessel` で分ける) |
| economy `trade-animation` | `group === "searoutes"` をすべて海の航路として描く | **要修正**(表示のみ) |
| economy `vesselOwnership` | 航路を参照しない | 対象外 |
| CE(`approachCommerce`、`urbanGrowth`、`approachBands`)、`burgSiteDescriptor` | 航路は陸の道から除くだけ。サイト記述子は `navigation` から船の種類を決める | 問題なし |

外洋の船が川の航路を使う経路は、経済の交易の距離(`marketTradeOpportunities`)に残っている。
- 2026-12-02: H1 を実装した(§13)。港を保存するのは、港が正本になる H3 からに変更した。

## 13. H1 の実装(2026-12-02)

### 13.1 方針: 保存しない読み取り専用のモデル

H1 の港は、今のフラグ(`burg.port`、`waterAccess.port.*`)と都市の位置から導いた値である。これを `pack.harbours` に保存すると、正本(フラグ)と写し(港)が並び、都市や港のフラグを編集したときに写しが古くなる。これは本設計がなくそうとしている不整合そのものである。そこで H1 では保存せず、必要なときに導く。港が正本になる H3 から `pack.harbours` に書き込む。

アーカイブの側は先に用意した。`pack.harbours` があれば読み込み時に検証する(都市・セル・水域・川の参照、`i` が添字と同じこと、種類・船・状態の値、岸壁の座標)。ない地図(今のすべての地図)はそのまま読む。保存されるデータは変わらないので、既存の .fmg とシミュレーションのゴールデンには影響しない。

### 13.2 導き方(`src/services/harbourModel.ts`)

| 項目 | 導き方 |
| --- | --- |
| 港の数 | 港のフラグを持つ都市ごとに、海+川 → 河口港 1 つ。それ以外は海港・河川港を 1 つずつ。湖のフラグがあれば湖港を加える |
| 岸壁(海・湖) | 描いた岸の最寄り点(`drawnShoreNearBurg`)。法線は都市から岸壁への向き |
| 岸壁(川) | 配置した河岸の点(敷地の正方形から `bankDistanceMeters` だけ岸の側)。法線は川の側 |
| 岸壁(河口) | 海の岸壁(海と川の荷が出会う所)。川の岸壁は `frontages` に残す |
| 水域 | 海・湖の feature id。都市の haven の水域を優先する |
| 船 | 海: 海の船、川: 川の船、河口: 両方、湖: 海の船(今の航路の扱い。§10 で未決) |
| 状態 | 水域ごとの面(`frontages`)を H3(岸までの距離の帯、`waterfrontIssues`)と H2(岸壁の範囲、`harbourQuayScope`)で調べる。1 つでも外れれば `invalid` で、理由は最初に外れた面のもの |

理由の値: `shore-missing`、`shore-distance`、`river-unresolved`、`bank-distance`、`quay-missing`、`quay-outside-scope`。

### 13.3 使い方

| 物 | 内容 |
| --- | --- |
| `deriveHarbours(world, unit, { quayScope? })` | 任意の世界から港の一覧を導く |
| `getHarbours(world, unit)` | 今の世界の一覧。世界の変更(revision)・距離の単位・岸壁の範囲が変わるまでキャッシュする |
| `burgHarbours(world, unit, burgId)` | 1 つの都市の港 |
| `GET /api/sim/channels/:id/harbours[?burg=]` | チャンネルサーバーの API。`/burgs/{id}/context` にも `harbours` を加えた |
| `harbourDiagnostics` | 港の指標(`portFlagWithoutHarbour`、`harbourOffShore`、河口の件数)を、このモデルから数えるようにした。件数は H0 と同じ(Lab の 40 地図と sim-golden で確認)。港の数と、種類 × 状態の内訳(`harbours`、`harbourStatus`)を加えた |

sim-golden では、港 19(河口 4、海 4、川 11)がすべて有効で、`homeCell` にすると海の 2 つが `quay-outside-scope` になる(`src/services/harbourModel.node.test.ts`)。

### 13.4 次の段階への引き継ぎ

- 経済・戦争・CE などの利用側は、まだ今のフラグを読んでいる。利用側を港に切り替えるのは、港が正本になった後(H3〜H6)に行う。
- 新しく生成した 40 地図(Lab の control、seed 1〜40)の港は 126(海 72、河口 26、川 20、湖 8)。無効は、既定の範囲(`cellAndAdjacentWater`)で 4(海 3、河口 1)、`homeCell` で 65(海 41、河口 18、湖 6)だった。
- 2026-12-02: H2 を実装した(§14)。川の描画の幅は H2b に分けた。

## 14. H2 の実装(2026-12-02)

### 14.1 調べて分かったこと

- 地図に描く川(SVG・WebGL)と物理の川の多角形は、どちらも蛇行点を Catmull-Rom 曲線(α 0.1)で結んだ中心線を使う。道の交差だけが、同じ点を**折れ線**で結んだ中心線との交点を使っていた。これが、交差の点の約 4 割が水面の外にあった原因である(§12.3 の 1)。
- 海に流れ込む川の経路は、最後に海のセル(の中心)まで続く。そのため、物理の川の多角形・交差・CE の岸は、描いた海岸より海側まで伸びていた。

### 14.2 変更

| 物 | 内容 |
| --- | --- |
| 道の交差(`riverRouteCrossings.ts`) | 描いた川と同じ曲線の中心線との交点で求める。交差の幅は物理幅(元から)。幅 0 の水源の先端は交差にしない。交差のセルは、交点を含む川のセルにする(従来は中心が最も近いセルで、海岸のすぐ内側の交差が海のセルに付いていた)。曲線は隣のセルにはみ出すので、川のセルの隣のセルを通る道も調べる |
| 川の終わり(`riverCoastCut.ts`、新規) | 海に流れ込む川について、曲線の中心線が描いた陸から最後に出る点(切断点)を、河口のセルと海のセルの間で求める。曲線は元の点で作ってから切断点で分割するので、海岸までは描いた川と完全に同じ形になる |
| 物理の川(`worldRiverGeometry.ts`) | 切断点から川幅 2 本分だけ海側まで残して終える。海岸に斜めに出る川では、片方の岸が中心線より下流で海岸に達するので、ちょうど切断点で切ると、その岸の先の陸が岸のない角になり、河口の港の候補が消えるため。残した部分は描いた海の上にあり、交差には使わない。最後の点の幅は、元の区間の幅を弧長の割合で補間する |
| CE のサイト記述子(`burgSiteDescriptor.ts`) | 物理の川と同じ終わり方にする |
| オプション `world.options.riverMouthAtCoast` | 新しい地図の生成時に `true` を記録する。この値がない保存済みの地図では、川の形もキャッシュの鍵も今までと同じ(H7、§9) |
| 計測(`harbourDiagnostics`) | 交差が海の上かどうかを、セルの高さではなく描いた陸で判定する |

交差を曲線で求める変更は、保存済みの地図にも、道を作り直したとき(読み込み時の道の修復を含む)に効く。描いた川と同じ形に合わせる修正なので、地図の見た目は変わらない。

### 14.3 結果(River-Port Lab、control、seed 1〜200 のうち 3 回とも生成できた 191 地図)

| 指標 | H0 | 交差を曲線にしただけ | H2(曲線+海岸で終える) |
| --- | --- | --- | --- |
| 川の交差 | 1,399 | 1,286 | 1,275 |
| 物理の水面の外の交差(`crossingsOffPhysicalWater`) | 607 | 1 | 1 |
| 描いた海の上の交差(`crossingsInSea`) | 56 | 16 | 1 |
| セルの外の都市(`outsideHomeCell`) | 52 | 52 | 48 |
| 河口(海+川)のうち両方とも帯の中 | 110 / 122 | 110 / 122 | 106 / 122 |
| 海の面が帯の外(`portFlagWithoutHarbour.sea`) | 22 | 22 | 27 |
| 陸を通る航路(`laneCrossesLand`) | 62 | 62 | 66 |

保存済みの世界地図(道を作り直して計測): world-102(salt)は交差 331 → 311、水面の外 123 → 0、海の上 2 → 0。world-20261130 は 373 → 350、162 → 0、3 → 0、ジオメトリの未解決 1 → 0。物理の川全体のジオメトリが作れない川は、海岸で終えることで減った(world-102 90 → 69、world-20261130 83 → 70)。

残る差:

- 河口の港で、海の面が帯の外になるものが 5 増えた(河口の両港は 4 減った)。同じ人口・同じ地図で河口の探索だけを比べると、海岸で終える版と終えない版の結果は一致した(seed 8 の Albrigh、seed 110 の Porvisamo で、人口を 0.15〜2 倍に変えて確認)。差は、探索に使う半径がわずかに違うと成否が入れ替わる、河口の探索の不安定さ(逆に改善した都市もある)から来ていると考える。河口の港の置き方は H3 で作り直す(岸壁を先に決め、都市をそこから置く)ので、それまでこの差を受け入れる。
- 開発の途中の版(切断点でちょうど終え、最後の点の幅も補間しない)では、河口の両港が 10 減った。原因は、岸の位置が最後の区間で十数 m 外へずれ、河口の候補が消えたことだった。川幅 2 本分を海側に残すことと、最後の点の幅の補間で、この差は解消した。
- 2026-12-02: H2b を実装した(§15)。

## 15. H2b の実装(2026-12-02)

### 15.1 描く幅

川の各点の描く半幅を、次の大きい方にする(`riverDrawOffset`、`src/utils/riverShape.ts`)。

- 物理の半幅(`physicalRiverWidth(表示の半幅) / 2`)
- 表示の半幅 ÷ ズーム(ズーム 1 未満は 1 として扱う)

ズーム 1 では、ほぼすべての川で今までと同じ描画幅になる(物理幅が描画幅より広い、表示の半幅が 6 を超える大河だけが少し太くなる)。拡大すると、画面上の太さはズーム 1 のときのまま保たれ、物理幅がそれを超えたところから物理幅で描かれる。都市・道・橋を置いた水面と、描いた川が一致する。

### 15.2 再描画

- 描く幅は、ズームを 4 分の 1 オクターブ(約 1.19 倍)ごとの段階に丸める(`riverDrawZoom`)。段階が変わったときだけ描き直し、移動では描き直さない。
- SVG: ズームの確定時(`invokeActiveZooming`)に、川の層の段階(`#rivers` の `data-draw-zoom`)が今の段階と違えば、`RiversRenderer` で描き直す。川の編集・作成・追加の各画面で描く 1 本も同じ段階で描く。
- WebGL: 川の層の署名に段階を加えた。ズームの確定時の WebGL の更新で、川の層だけが作り直される。
- 3D と Region Editor は今の描画幅のまま(§6.4)。

新しい地図(`riverMouthAtCoast`)では、描く川も物理の川と同じく海岸(+川幅 2 本分)で終える。

### 15.3 確認

ブラウザ(Playwright、Province の地図、seed 8)で、ズーム 1・4・16・64 を SVG と WebGL の両方で撮影して確認した。ズーム 16 でも川は画面上で細いまま描かれ(以前は 16 倍の太さになった)、ズーム 64 では物理幅(数百 m)で描かれた。単体テスト: `src/utils/riverShape.test.ts`。

