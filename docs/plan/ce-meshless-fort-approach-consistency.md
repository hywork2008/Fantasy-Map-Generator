# CE meshless 砦の城門アプローチ・立地地形・バービカンの整合 設計書

- 作成日: 2026-12-13
- 対象: CE meshless（`src/city-editor/generators/vector/`）の砦（`fort`）と、立地地形を持つ城の城門アプローチ（`FortApproachMode`）。2D（`src/city-editor/renderers/`）と 3D（`src/city3d/`）の両方
- 関連設計書:
  - 砦の構造・高低差・城門アプローチの導入: [ce-meshless-fort-structure-and-relief.md](./ce-meshless-fort-structure-and-relief.md) §4.1〜§4.3（本書はその §4 の規則を補い、食い違う所は本書を優先する）
  - 城の立地地形（`CastleSiteTerrain`）: [ce-meshless-castle-placement-variants.md](./ce-meshless-castle-placement-variants.md) §6.4
  - 砦の施設カタログ（`fort.barbican-gate`・`fort.viaduct-pier.module` など）: [ce-meshless-fort-interior-facilities.md](./ce-meshless-fort-interior-facilities.md)
  - 河川と橋の角度: [bridge-skew-policy.md](./bridge-skew-policy.md)

---

## 1. 背景と報告された不具合

CE meshless で集落群（`settlement`）を `fort` にして砦を作ると、次の見た目の破綻が出る。

| # | 設定 | 症状 |
| --- | --- | --- |
| 1 | 既定（城の立地地形 `castle.siteTerrain` = `auto`、城門アプローチ `castle.approachMode` = `auto`） | 2D では城門の前に門楼と小さな張り出しがあり、道は真っすぐ出て街道に合流する。3D では堀の外に橋が架かり、その先にバービカンが立つ。**2D と 3D で別の物が描かれる** |
| 2 | 同上 | 3D のバービカンが堀の縁から離れて立ち、**バービカンの横を回って橋のたもとへ行ける**（バービカンが関所になっていない） |
| 3 | 同上 | 3D のバービカンが、進入路の曲がった先の**街道の上にかぶさる** |
| 4 | `castle.siteTerrain` = `auto`（`cliff-crag` に解決）、`castle.approachMode` = `crag-viaduct` | 高架橋が城門の高さのまま外へ伸び、外側の地面は尾根を下って低いため、**高架橋の外端のバービカンが地面から十数 m の塔になる**。地面の道は塔の根元に突き当たり、入口の高さが合わない |
| 5 | 立地地形と城門アプローチの全組み合わせ | 平地（`natural`）に断崖用の高架橋（`crag-viaduct`）を選べるなど、**現実に成り立たない組み合わせ**がそのまま作られる |

`crag-viaduct` は本来「城門の前に谷（峡谷・深い空堀）があり、谷の向こう側も城門とほぼ同じ高さの地面がある」所の形式である。地形を城門アプローチに合わせるのか、城門アプローチを地形に合わせるのか、の規則が無いことが 4・5 の根本の原因である。

## 2. 原因（コードの調査結果）

| # | 原因 | 場所 |
| --- | --- | --- |
| 1 | 3D は城の部品（`vectorCastleAssembly` → `createCastleAssembly`）で描き、城門アプローチの計画（`FortApproachPlan`、以下 `approachPlan`）に橋（`viaduct`）か外バービカン（`outerBarbican`）がある時は、城の様式が描く門前のバービカン（`plan.defensiveGates` の `kind === "barbican"`）を消して `approachPlan` のものに置き換える。2D（`renderVectorDocument` が描く `vectorRenderData` の面）は城を地物の部品（`feature:castle:piece:*`）として描くだけで、`approachPlan` の橋・跳ね橋・外バービカンも様式のバービカンも描かない（堀は地形の土工 `earthworks` として描かれる）。2026-12-13 の初版は 2D の描画を mesh-first の [castleSvg.ts](../../src/city-editor/renderers/castleSvg.ts) と書いたが、誤りだったので A0 で直した | 2D: [renderData.ts](../../src/city-editor/renderers/vector/renderData.ts)、3D: [castleAssembly.ts:360-403](../../src/city-editor/generators/vector/generation/castleAssembly.ts#L360-L403) |
| 2 | 外バービカンは橋の外端（`outerAbutment`）から外へ向けた長方形で、`outerAbutment` は堀の外縁からさらに `lipMargin = 2.5 m` 外にある。堀の外縁とバービカンの間に 2.5 m の通り道が残り、袖壁も無い | [fortApproach.ts:466-477, 616-632](../../src/city-editor/generators/vector/generation/fortApproach.ts#L466-L477) |
| 3 | 外バービカンの向きは城門から真っすぐ外へ出る向き（`outward`）に固定。進入路は直線区間（`straightMeters`）の先で曲がるが、外バービカンの奥行は直線区間で切られない（様式のバービカンにはこの切り詰めがある）。重なりの検査 `polygonClearOfObstacles` は「ほかの道」（`otherRoadLines`）だけを見て、進入路自身とその合流先の街道を見ない | [fortApproach.ts:616-632](../../src/city-editor/generators/vector/generation/fortApproach.ts#L616-L632) |
| 4 | 道がバービカンのどこから入りどこへ抜けるかの規則が無い。通り口（`passages`）は長方形の両端の点にすぎず、道がそこを通るかを誰も確かめない | 同上 |
| 5 | `crag-viaduct` の橋の外端の高さ `fromMeters` は `max(城門の高さ − 最大2.5 m, min(城門の高さ, 外の地面))` で、外の地面がいくら低くても城門の高さ近くにとどまる。外バービカンの土台はこの高さに置かれ、地面まで基礎スカート（`computeFoundationSkirtDepth`）で埋めるので巨大な塔になる | [fortApproach.ts:560-564, 621](../../src/city-editor/generators/vector/generation/fortApproach.ts#L560-L564) |
| 6 | `cliff-crag` の地形（`castle-landform`）は三方を崖、進入方向（`approachRadians`）を「登れる尾根」にする。尾根は頂上から地面まで下る斜面で、`crag-viaduct` が要る「城門の高さで続く尾根」ではない。また `approachRadians` は最寄りの道の方角から決まり、城門の向き（`outward`）と一致する保証が無い | [relief.ts:86-95](../../src/city-editor/generators/vector/relief.ts#L86-L95)、[castle.ts:1450-1461](../../src/city-editor/generators/vector/generation/castle.ts#L1450-L1461) |
| 7 | 城門アプローチを明示した時は地形に関係なくそのまま使う（`resolveFortApproachMode`）。城の立地地形を明示した時も同様（`resolveCastleSiteTerrain` の「Decision 2（案A）」）。両方を明示して成り立たない時の規則が無い。立地地形が `auto` の時だけ、`crag-viaduct` → `cliff-crag`、`graded-ramp` → `steep-hill` / `low-hill` に地形を寄せる処理がある | [fortApproach.ts:119-146](../../src/city-editor/generators/vector/generation/fortApproach.ts#L119-L146)、[castlePlacementMode.ts:152-183](../../src/city-editor/generators/vector/generation/castlePlacementMode.ts#L152-L183) |

## 3. 基本方針

1. **元データを一つにする**: 城門の前の構造物（堀・橋・跳ね橋・バービカン・登城路）は `approachPlan` だけを正とし、2D と 3D の両方がそこから描く。様式のバービカンを消すかどうかの判定も一か所にまとめる。
2. **名前ではなく、測った地形で可否を決める**: 「`cliff-crag` だから高架橋」ではなく、城門の高さ・橋の両端の地面の高さ・谷の深さ・バービカンの敷地の起伏を測って、成り立つかを判定する。
3. **地形を先に合わせ、それでも駄目なら城門アプローチを替える**: 城の立地地形の大枠（平地・丘・崖）は保ったまま、城門の前の一帯だけを城門アプローチに合う形（§6）に整える。整えても規則（§7・§8）を満たせない時は、成り立つ城門アプローチへ順に替える（§5.3）。**規則を破った構造物は描かない**（橋の角度の規則と同じ考え方）。
4. **規則は自動検査にする**: §7・§8 の規則は数値で書き、検査関数（§10）で違反を数える。目で見る確認は最後の補助にとどめる。

## 4. 城門アプローチの型と成立条件

史実の城門の形と、その形が成り立つ地形の条件を次のとおりとする。数値は §7・§8 の検査の閾値になる。

| `FortApproachMode` | 史実の形 | 成立条件（測った地形） |
| --- | --- | --- |
| `crag-viaduct` | 尾根の先端に立つ城（尾根城）で、尾根の付け根を深く断ち切った堀（首の堀）を、石の橋脚の橋と城門前の跳ね橋で渡る。城の立つ岩と谷の向こうの尾根がほぼ同じ高さで向き合う | 谷の両側の縁の高さの差が `3 m` 以下。谷底が低い方の縁より `8 m` 以上低い。橋の外端の地面が橋面との差 `0.5 m` 以下 |
| `drawbridge-moat` | 城壁の前を掘った堀を、城門前の跳ね橋（外寄りは固定の橋）で渡る | 堀の両側の縁の高さの差が `1.5 m` 以下。橋の勾配が `8 %` 以下 |
| `stone-bridge-moat` | 堀をアーチの石橋で渡り、門楼で守る | `drawbridge-moat` と同じ |
| `barbican-moat` | 堀の外側の縁にバービカンを据え、橋のたもとを囲い込む（橋頭堡型）。道はバービカンの外門から入り、内門から橋へ出る | `drawbridge-moat` の条件に加え、バービカンの敷地の起伏が `1.5 m` 以下 |
| `barbican-flat` | 堀の無い城門の前に、城壁から張り出した囲いの前庭（前庭型）。外門を正面または側面に開き、道を折る | 城門前の敷地の起伏が `1.5 m` 以下。前庭の床が城門の敷居と `0.5 m` 以内 |
| `graded-ramp` | 丘・岩山の斜面を、切通しやつづら折りで登る登城路 | 城門と麓の高さの差が `4 m` 以上（無ければ登城路にならない）。勾配が荷車の上限（`CART_GRADE` = `10 %`）以下の経路がある |

### 4.1 バービカンの型

`approachPlan` の外バービカン（`outerBarbican`）は、次の 3 型のどれかとして置く。型ごとに「どこに接するか」「どこを道が通るか」が決まる。

| 型 | 使う城門アプローチ | 接する所 | 内門 | 外門 |
| --- | --- | --- | --- | --- |
| 橋頭堡型（`bridgehead`） | `barbican-moat`、`crag-viaduct` | 堀（谷）の外側の縁。内側の面が縁に沿い、橋の外端を内に含む | 橋の外端 | 内門と向かい合う正面、または側面 |
| 門前型（`gate-front`） | 様式のバービカン（城門アプローチの構造物が無い時） | 門楼・城壁の外面 | 城門 | 正面 |
| 前庭型（`forecourt`） | `barbican-flat` | 門楼・城壁の外面。囲壁の両端が城壁に取り付く | 城門 | 正面または側面（側面の時は道が直角に折れる） |

現在の型 `FortApproachOuterBarbican["kind"]` の `"barbican-gate"` は橋頭堡型、`"forecourt"` は前庭型にあたる。名前の付け替えは保存データの互換に関わるので、新しい型名は足さず、`kind` の意味を本書の型に合わせる（§12 判断 3）。

## 5. 立地地形と城門アプローチの組み合わせ

### 5.1 組み合わせ表

- ◯: そのまま成り立つ。
- △: 城門の前の地形を §6 の形に整えれば成り立つ。
- ×: 成り立たない。選ばれた時は §5.3 で替える。

| 城の立地地形 ＼ 城門アプローチ | `crag-viaduct` | `drawbridge-moat` | `stone-bridge-moat` | `barbican-moat` | `barbican-flat` | `graded-ramp` |
| --- | --- | --- | --- | --- | --- | --- |
| `natural`（既存の地形のまま） | × | ◯ | ◯ | ◯ | ◯（堀が無い時） | × |
| `low-hill`（小高い丘） | △ 首の堀 | △ 門前の平場 | △ 門前の平場 | △ 門前の平場 | △ 門前の平場 | ◯ |
| `steep-hill`（急峻な丘） | △ 首の堀 | △ 首の堀 | △ 首の堀 | △ 首の堀 | × | ◯ |
| `cliff-crag`（崖・岩山） | △ 首の堀 | △ 首の堀 | △ 首の堀 | △ 首の堀 | × | ◯（今の登れる尾根） |

理由:

- `natural` × `crag-viaduct`: 平地には向き合う高い岸が無い。深い空堀に水平の石橋を架ける形は `stone-bridge-moat`・`drawbridge-moat` の範囲で表す。
- `natural` × `graded-ramp`: 登る高さが無い。
- `steep-hill`・`cliff-crag` × `barbican-flat`: 城門の前に前庭を置く平地が無い。斜面に前庭を置くと土台が高い塔になる（不具合 4 と同じ形）。
- 丘・崖の上の堀の形は、城壁を斜面ごと囲む堀ではなく、尾根の付け根を断つ首の堀として作る。

### 5.2 どちらを合わせるか（解決の順）

城の立地地形（`castle.siteTerrain`、新しい地図の既定 `auto`）と城門アプローチ（`castle.approachMode`、既定 `auto`）の明示の有無で、次のとおり決める。

| 立地地形 | 城門アプローチ | 決め方 |
| --- | --- | --- |
| `auto` | `auto` | 立地地形を今の重み（`fort` は `low-hill` 35・`steep-hill` 30・`cliff-crag` 20・`natural` 15）で引き、城門アプローチをその行の ◯・△ の中から引く（× は重み 0） |
| `auto` | 明示 | **地形を城門アプローチに合わせる**: その列で ◯ の地形を優先し、無ければ △ の地形から引く。`crag-viaduct` は `cliff-crag`、`graded-ramp` は今の規則（市壁と一体の配置なら `low-hill`、ほかは `steep-hill`）を保つ |
| 明示 | `auto` | **城門アプローチを地形に合わせる**: その行の ◯・△ から引く |
| 明示 | 明示 | ◯・△ ならそのまま使い、§6 で地形を整える。× なら**立地地形を優先し**、城門アプローチを §5.3 の順で替える（§12 判断 1） |

両方を明示して × になる組み合わせは、設定パネル（`VectorCitySettingsPanel`）の城門アプローチの選択肢に「この立地地形では使えません」と示し、選べなくする（§12 判断 2）。保存済みの地図に × の組み合わせが残っていた時は、§5.3 で替えて診断を出す。

### 5.3 替える順（フォールバック）

組み合わせが × の時、または ◯・△ でも測った地形・道・水域のせいで §7・§8 を満たせない時は、次の順に試す。各段で、立地地形の行の × の型は飛ばす。

| 元の城門アプローチ | 替える順 |
| --- | --- |
| `crag-viaduct` | `barbican-moat` → `drawbridge-moat` → `graded-ramp` → 城門アプローチ無し |
| `barbican-moat` | `drawbridge-moat` → `stone-bridge-moat` → `barbican-flat` → 城門アプローチ無し |
| `drawbridge-moat` | `stone-bridge-moat` → `barbican-flat` → 城門アプローチ無し |
| `stone-bridge-moat` | `drawbridge-moat` → `barbican-flat` → 城門アプローチ無し |
| `barbican-flat` | 城門アプローチ無し |
| `graded-ramp` | 城門アプローチ無し |

「城門アプローチ無し」は、様式の門楼と門前型のバービカン（あれば）だけを描く今の動作である。

替えた時は診断を出す。

- `castle-approach-incompatible`（警告）: 明示の組み合わせが × で替えた。`detail` に元の型と替えた型を書く。
- `castle-approach-fallback`（警告）: ◯・△ だが測った地形などで成り立たず替えた。`detail` に満たせなかった規則の番号（§7・§8）を書く。
- 今ある `castle-approach-{ditch,bridge,barbican}-unplaced` は、替えた後の型で欠けた部分を言う時だけに使う。

## 6. 城門の前の地形を整える（地形を合わせる）

城の立地地形の形（`castle-landform`）に、城門の前の一帯の形（以下、前面の形）を足す。前面の形は城門アプローチで決める。

| 前面の形 | 使う組み合わせ | 形 |
| --- | --- | --- |
| 登れる尾根（今の形） | `graded-ramp` | 進入方向の扇形を、頂上から麓へなだらかに下る尾根にする（今の `cliff-crag` の処理） |
| 首の堀（`neck`） | △ 首の堀 | 進入方向へ、頂上と同じ高さ（差 `1 m` 以内）の尾根を「堀の幅＋バービカンの奥行＋`6 m`」以上伸ばし、その先で麓へ下ろす。城門と尾根の間を堀として掘る。堀の深さは `crag-viaduct` で `8 〜 18 m`、ほかで `3.5 〜 6 m` |
| 門前の平場（`apron`） | △ 門前の平場 | 城門の前を、城門の敷居の高さで「堀の幅＋バービカンの奥行＋`4 m`」以上の平らな台地に広げ、その外を麓へ下ろす |

あわせて、**城門の向きと進入方向をそろえる**。

- 今は進入方向（`approachRadians`）を最寄りの道の方角から先に決め、城門は別に決めている。整えた後は、首の堀・門前の平場・登れる尾根の向きと城門の外向き（`outward`）のずれを `20°` 以内にする。
- 決める順は「進入方向 → 地形の形 → 城門の位置」とし、城門を進入方向に面した城壁の辺に置く。

形の値は地形の部品（`VectorReliefCastleLandformPart`）に足す。保存データの検査（`validation/environment.ts`）も合わせて直す。前面の形を持たない古い保存データは、今の形のまま読む。

## 7. 橋と高さの規則

| 番号 | 規則 | 閾値 |
| --- | --- | --- |
| H1 | 橋の内端の橋面は城門の敷居と同じ高さ | 差 `0.1 m` 以下 |
| H2 | 橋の外端の橋面は、そこで接する地面（またはバービカンの内門の床）と同じ高さ | 差 `0.5 m` 以下 |
| H3 | 橋の勾配 | `8 %` 以下 |
| H4 | 橋脚の底は谷底・堀底の地面より下に入る（設計書 1 §4.2 の規則） | `-2.0 m` 以上入る |
| H5 | 道が地面から城門・橋・バービカンへ入る所で、床と地面の差 | `0.5 m` 以下 |
| H6 | 川を渡る時の橋と川の角度 | `src/utils/bridgeSkewPolicy.ts` に従う |

今の `fromMeters` の決め方（原因 5）は H2 を破る。外の地面が低い時に橋面を城門の高さに保つのではなく、§6 で外の地面を橋面の高さに整え、それでも H2・H3 を満たせなければ §5.3 で替える。

## 8. バービカンの規則

| 番号 | 規則 | 閾値・内容 |
| --- | --- | --- |
| B1 接続 | 橋頭堡型は内側の面が堀（谷）の外側の縁に、門前型・前庭型は門楼・城壁の外面に接する | すき間 `0.3 m` 以下 |
| B2 回り込み禁止 | 橋頭堡型は橋の外端をバービカンの中に含む。外門を通らずに橋へ乗れる経路が無い | 内側の面が縁に沿う長さが「橋の幅＋両側 `2 m`」以上 |
| B3 通り口 | 進入路の中心線は外門と内門の両方を通り、バービカンの中では二つの門を結ぶ線から外れない | 門の中心から `0.5 m` 以内 |
| B4 外門の先の道 | 外門を出た道は、外門の面に直角な向きで直線のまま伸びてから曲がる | 向きのずれ `15°` 以下、直線 `6 m` 以上 |
| B5 道との重なり | バービカンの足元は、自分の進入路（二つの門の間）以外のどの道の帯（道幅を含む）とも重ならない。合流先の街道も含む | 重なり `0 m²` |
| B6 高さ | 床の起伏が小さく、基礎スカートで塔のように持ち上げない | 足元の起伏 `1.5 m` 以下、基礎スカート `2.5 m` 以下、外門の床と道の差 `0.5 m` 以下（H5） |
| B7 向き | バービカンの軸（内門→外門）は、中を通る進入路の向きとそろう | ずれ `10°` 以下 |
| B8 大きさ | 奥行は直線区間（`straightMeters`）から外門の先の `6 m`（B4）を引いた長さを超えない。足りなければ奥行を詰め、最小の奥行（`6 m`）を切るなら §5.3 | — |

B3〜B5 のために、外バービカンの置き方を「`outerAbutment` から `outward` へ長方形を置く」から次に改める。

1. 進入路の中心線を先に引く（今の `ascentRoute` などの結果）。
2. 内門を橋の外端（橋頭堡型）または城門（前庭型）に置く。
3. 外門を進入路の中心線上、内門から奥行の位置に置く。外門の先の道が B4 を満たすように、必要なら道の直線区間を延ばす。
4. 二つの門を結ぶ軸で長方形を作り、B1・B2 を満たすように内側の面を縁・城壁に合わせる。
5. B5・B6 を検査し、駄目なら奥行を詰めるか §5.3 で替える。

### 8.1 城門から出る道の規則（A5 で追加）

| 番号 | 規則 | 閾値・内容 |
| --- | --- | --- |
| R1 城壁に沿わない | 城門から出る道は、門楼を抜けた先（城門から `8 m` より先）で城壁（`feature:castle:curtain`）の外面に沿って走らない | 道の端と城壁の外面の間が `0.5 m` を切る長さが `1 m` 以下 |

## 9. 2D と 3D の一致

- 城門の前の構造物を決める関数を一つ作り（仮称 `resolveFortGateWorks(plan, approachPlan)`）、様式のバービカンを消すかどうか（今の `suppressStyleBarbican`）もここで決める。3D（`castleAssembly.ts`）と 2D（`renderData.ts` の城の面）の両方がこの結果だけを描く。
- 2D に、`approachPlan` の橋（石の部分と跳ね橋の部分を描き分ける）と外バービカン（内門・外門の位置を示す）を描く処理を足す。堀は今の土工の描画のままとする。
- 一致の検査（§10 の `approach-2d3d-mismatch`）: 3D に置いた外構と城門アプローチの橋の一つ一つについて、2D の城の面（地面の部品 `pieceRole === "ground"` と道を除く）と橋の面が、外構の内側の 1 m 格子の点・橋の中心線の 1 m おきの点の `60 %` 以上を覆うこと。A0 では輪郭のずれ（ハウスドルフ距離）ではなく、この覆う割合で測る。

## 10. 自動検査

### 10.1 検査関数

[src/city-editor/generators/vector/validation/fortApproach.ts](../../src/city-editor/generators/vector/validation/fortApproach.ts) に置いた（A0）。`src/city-simulator/core/ceImportVerify.ts` の `wallWaterViolations` と同じく、違反ごとに種類・規則の番号・場所・測った値を返す。

- `checkFortApproach(geometry)`: 規則の本体。地面の高さの関数と点・線だけを読むので、単体テストで規則を確かめられる。
- `fortApproachGeometry(doc, drawn2d?)`: 生成した文書から `checkFortApproach` が読む形を作る。2D の面は描画側（`vectorRenderData`）から渡す（生成側から描画側を読まないため）。
- `verifyFortApproach(doc, drawn2d?)`: 上の二つをまとめたもの。城門アプローチの計画が無い城（砦でない・モット・市壁と一体の城）では空を返す。
- 閾値は `FORT_APPROACH_LIMITS`、§5.1 の × は `fortApproachCompatible` にまとめた。B8 は置き方の規則なので検査せず、結果を B4・B5 で測る。H6 は橋の角度の規則（`bridgeSkewPolicy.ts`）の側で測る。H4 の違反は `approach-bridge-pier-shallow` とした。

| 違反の種類 | 規則 |
| --- | --- |
| `approach-incompatible-combination` | §5.1 の × の組み合わせが出来上がった |
| `approach-gate-off-sector` | §6 の城門の向きのずれ |
| `approach-bridge-end-level` | H1・H2 |
| `approach-bridge-grade` | H3 |
| `approach-entry-step` | H5 |
| `approach-barbican-gap` | B1 |
| `approach-barbican-bypass` | B2 |
| `approach-road-misses-passage` | B3・B4 |
| `approach-barbican-road-overlap` | B5 |
| `approach-barbican-raised` | B6 |
| `approach-barbican-skew` | B7 |
| `approach-road-along-curtain` | R1（A5 で追加） |
| `approach-2d3d-mismatch` | §9 |

### 10.2 組み合わせの一斉検査

- 立地地形 5 通り（`auto` を含む）× 城門アプローチ 7 通り（`auto` を含む）× シード数本の砦を生成し、違反を数える観測 [fortApproachAudit.cli.test.ts](../../src/city-editor/generators/vector/validation/fortApproachAudit.cli.test.ts) を足した（A0）。ほかの観測（`castleC0.cli.test.ts` など）と同じく、環境変数 `CE_FORT_APPROACH_OUT`（書き出す JSON）がある時だけ走る。`CE_FORT_APPROACH_SEEDS` で組み合わせごとのシード数を変える（既定 3、計 105 本）。人口はシードの順に 80・250・600 人。

  ```sh
  CE_FORT_APPROACH_OUT=$PWD/docs/analytics/ce-meshless-fort-approach-a0-20261213.json \
    npx vitest run src/city-editor/generators/vector/validation/fortApproachAudit.cli.test.ts
  ```

- 105 本で約 30 秒（1 本 0.1〜0.4 秒）。出力は約 110 KB なので `docs/analytics/` に置く（2 MB を超えるなら `docs/analytics/raw/`）。
- 単体テスト [fortApproach.test.ts](../../src/city-editor/generators/vector/validation/fortApproach.test.ts) は、作った点と線で規則が違反を見付けることだけを確かめる。生成した砦で違反 0 件を確かめる単体テストは、A2〜A4 で直した組み合わせから足す。

### 10.3 目で見る確認

数値の検査で拾えない違和感（形の不自然さ、構造物の釣り合い）は、各段階の終わりに代表の組み合わせを Playwright で 2D と 3D の両方を撮り、人が確かめる。撮る視点は城門の正面・斜め上・真上の 3 つに固定する。画像から自動で合否を決めることはしない。

## 11. 実装の段階

| 段階 | 内容 | 完了の条件 |
| --- | --- | --- |
| A0: 検査を先に作る | `verifyFortApproach` と一斉検査のスクリプトを作り、今の違反数を記録する（`docs/analytics/` の記録 md） | 不具合 1〜5 がそれぞれ違反として数えられる。**完了（2026-12-13、§14）** |
| A1: 2D と 3D を一本にする | `resolveFortGateWorks` を作り、2D に橋・外バービカンを描く | `approach-2d3d-mismatch` が 0。**完了（2026-12-13、§15）** |
| A2: バービカンの置き方 | §8 の手順で外バービカンを置き直す。`lipMargin` によるすき間をなくす | B1〜B8 の違反が、地形に起因しないものについて 0。**完了（2026-12-13、§16）** |
| A3: 前面の地形と城門の向き | §6 の首の堀・門前の平場を地形の部品に足し、城門を進入方向に置く。`fromMeters` の決め方を H2 に合わせる | H1〜H5 と `approach-gate-off-sector` の違反が 0。**完了（2026-12-13、§17）** |
| A4: 組み合わせ表と替える順 | §5 の表・解決の順・替える順・診断・設定パネルの表示（日本語・英語の文言）を入れる | `approach-incompatible-combination` が 0。替えた時に診断が出る。**完了（2026-12-13、§18。`castle-approach-fallback` は §13 へ見送り）** |
| A5: 仕上げ | 一斉検査で全違反 0、代表の組み合わせの撮影確認、設計書 1 §4.1 の表から本書へのリンク | 一斉検査で 0 件、撮影確認で人の了承。**一斉検査 0 件・2D と 3D の確認済み、人の了承待ち（2026-12-13、§19）** |

## 12. 確定した判断

2026-12-13、4 点とも本書の推した案に決めた。

1. **両方を明示して × の時は、立地地形を優先する**（城門アプローチを §5.3 の順で替える）。立地地形は城の場所全体を決める大きな選択で、それを黙って変えると利用者の意図から最も遠くなるため。
2. **× の選択肢は設定パネルで選べなくする**（選んでも替えられて別の物が出るので、選べる意味が無い）。
3. **外バービカンの `kind` の値（`"barbican-gate"`・`"forecourt"`）は変えず**、意味だけを §4.1 の型に合わせる（保存データの互換のため）。
4. **`natural` × `crag-viaduct` は × とする**。深い空堀に高い石の橋脚を見せる表現は `stone-bridge-moat`・`drawbridge-moat` の範囲で表す。

## 13. 見送り

- 傾いた高架橋（城門と外の地面の高さの差を、`8 %` を超える勾配の橋で結ぶもの）は作らない。差が大きい時は `graded-ramp` にする。
- 城壁の全周を囲む堀と、城門前だけの堀の切り替えは本書の対象外とする（今の `hasWetMoat` の動作を保つ）。
- mesh-first の CE の城門アプローチは対象外とする。
- 測った地形などで §7・§8 を満たせない時に城門アプローチを替えること（§5.3 の後半、診断 `castle-approach-fallback`）（§18）。城門アプローチは、敷地の選び方（通路を確保する距離）・城の立地地形の部品の平場・登城路の直線区間を決める前に決まるので、計画の段で替えるには地形と登城路を敷き直す必要がある。A3 の後の一斉検査（280 本）で §7・§8 の違反は 0 本で、欠けた構造物は今の `castle-approach-{ditch,bridge,barbican}-unplaced` で言えているため、必要になった時に作る。
- `graded-ramp` の城門の前の小さな平場（§19）。城門のすぐ前の様式のバービカンを平らな地面に置くための平場（`RAMP_FRONT`）が、急な丘（`steep-hill`）では斜面から小さな高まりとして見える。登城路は平場を使わずに城壁沿いへ曲がるので、バービカンの土台を斜面に合わせるか、登城路を平場の上へ通すかを決める必要がある。
- 城門の前の平場の先で麓へ下りる登城路の勾配（§17）。崖（`cliff-crag`）では高さ 20 m 前後を 20〜30 m で下りるので、`gradedRoute` がつづら折りを見つけられずに直線で下りる。麓の広さ（`baseRadiusMeters`）を進入方向へ伸ばすか、平場の脇の斜面でつづら折りを作るかは、H・B の規則の外の課題として残す。

## 14. A0 の結果（2026-12-13）

記録は [ce-meshless-fort-approach-a0-20261213.md](../analytics/ce-meshless-fort-approach-a0-20261213.md)。

- 105 本のうち違反が 0 件の砦は 9 本。2D の違反（§9）を除いても 0 件は 28 本だけ。
- 報告された不具合 1〜5 は、それぞれ次の違反として数えられた。

| 不具合 | 違反 | 違反のある砦 |
| --- | --- | --- |
| 1 2D と 3D で別の物 | §9 `approach-2d3d-mismatch` | 72 本（橋を持つ砦のすべて。`barbican-flat` の前庭と `graded-ramp` の様式のバービカンは、2D の城の面が 60 % 以上覆っていて数えられなかった。形まで合っているかは A1 で確かめる） |
| 2 バービカンの横を回れる | B1 `approach-barbican-gap`、B2 `approach-barbican-bypass` | 各 38 本（城門アプローチの外バービカンのすべてで、すき間はちょうど `lipMargin` の 2.5 m） |
| 3 バービカンが道にかぶさる・道が通り口で曲がる | B3・B4 `approach-road-misses-passage`、B5 `approach-barbican-road-overlap`、B7 `approach-barbican-skew` | B4 35 本、B3 11 本、B7 9 本、B5 1 本 |
| 4 高架橋の外端が塔になり入口の高さが合わない | B6 `approach-barbican-raised`、H5 `approach-entry-step`、H2 `approach-bridge-end-level`、§6 `approach-gate-off-sector` | B6 39 本、H5 44 本、H2 14 本、§6 18 本。`crag-viaduct` は 19 本すべてが違反 |
| 5 成り立たない組み合わせ | §5.1 `approach-incompatible-combination` | 12 本（`natural` × `crag-viaduct`・`graded-ramp` が各 3 本、丘・崖 × `barbican-flat` が 6 本） |

- 明示した城門アプローチ・立地地形が別の型に替わった砦は無かった（今は替える処理が無いため）。
- `low-hill` × `graded-ramp` は 3 本とも 0 件、`natural`・`auto` × `drawbridge-moat`・`stone-bridge-moat` は §9 を除けば 0 件。
- `steep-hill`・`cliff-crag` はどの城門アプローチでも全数が違反。H2（橋の外端が地面に合わない）と B6・H5（バービカンが斜面で持ち上がる）が主で、§6 の地形の形がまだ無いことによる。

次は A1（2D と 3D を一本にする）。

## 15. A1 の結果（2026-12-13）

### 変えたこと

- 城門の前の構造物を決める関数 `resolveFortGateWorks(plan, ring, gatePoint, options)` を [castleAssembly.ts](../../src/city-editor/generators/vector/generation/castleAssembly.ts) に置いた。平面の座標と絶対の高さで、外構（`FortGateOutwork`、城門アプローチの外バービカンは `source: "plan"`、様式のバービカン・ラヴリンは `source: "style"`）と城門アプローチの橋（`FortGateBridge`、石の部分と跳ね橋）を返す。様式のバービカンを消す判定（`suppressStyleBarbican`）もここに移した。
- 3D の `castleAssemblyInput` は、この結果を城の部品の座標（`toGround`）と城の床からの高さに直すだけにした。3D の形は変わらない。
- `vectorCastleAssembly` の戻り値に `gateWorks`（上の結果）を足した。
- 2D は [castleGateWorks.ts](../../src/city-editor/renderers/vector/castleGateWorks.ts) の `castleGateWorkSurfaces` で `gateWorks` を描く（`renderData.ts`）。外構は中庭（`gate-work-court`）と、通り口を開けた厚さ 1.6 m の壁（`gate-work`）。橋は石（`viaduct`・`stone-arch`）と木（`drawbridge`）で色を分けた甲板。どれも `hidden3d` で、3D は城の部品が描く。
- 生成（`layVectorCastleWorks`）は、様式の外構を城の地物の部品（`feature:castle:piece:*`）に入れるのをやめた。外構は堀の向こう、城の敷地の外に立つことがあり、部品は敷地の中に限られるため。
- 2026-12-13 より前に保存した文書は、様式の外構を城の部品として持っている。2D はその部品を描かず、`gateWorks` を描く。部品を見分けるため、`vectorCastleAssembly` は城門アプローチを除いて求めた様式の外構の輪郭（`legacyOutworkOutlines`）も返し、頂点がすべて `0.05 m` 以内で重なる部品を外す（`isLegacyOutworkPiece`）。

### 一斉検査

A0 と同じ条件の 105 本で、§9 `approach-2d3d-mismatch` は 72 本から 0 本になった。ほかの違反の数は A0 と同じ（B1・B2 各 38 本、B4 35 本、B6 39 本、H5 44 本、H2 14 本、§6 18 本、§5.1 12 本など）。違反 0 件の砦は 9 本から 28 本になった。

### 単体テスト

`fortCompound.test.ts` の城門アプローチ 6 型の生成テストに、2D の城の面で `verifyFortApproach` の §9 が 0 件であることを足した。

### 目で見た確認

`barbican-moat`・`crag-viaduct`・`barbican-flat`・`stone-bridge-moat` の 4 本の 2D を、城門の周り 80 m で描いて確かめた。2D に橋（石の甲板と城門前の跳ね橋）と外バービカン（通り口の開いた囲い）が出る。外バービカンが堀の縁から離れて立つこと（B1・B2）と、`barbican-flat` で道が外門を出てすぐ曲がること（B4）も 2D で見えるようになった。

次は A2（バービカンの置き方）。

## 16. A2 の結果（2026-12-13）

### 変えたこと

[fortApproach.ts](../../src/city-editor/generators/vector/generation/fortApproach.ts) の `buildFortApproachPlan`:

- 外バービカンの場所を、橋（`viaduct`）を作る前に決めるようにした。
- 橋頭堡型（`kind: "barbican-gate"`、`barbican-moat`・`crag-viaduct`）は、堀の外側の縁（城門から `lipMargin + 堀の幅`）に内側の面を置く。橋の外端（`stoneFrom`）はその内門になり、橋は縁からさらに 2.5 m 外の地面ではなく、バービカンの中に下りる（B1・B2）。`outerAbutment` はバービカンの外門になる。
- 奥行は、城門から出る道の直線区間（`straightMeters`）から、外門の先の直線 `BARBICAN_EXIT_STRAIGHT_METERS`（6 m）を引いた所までに詰める（B4・B8）。最小の奥行 `BARBICAN_MIN_DEPTH_METERS`（6 m）を切る時は置かず、今までどおり `missing` に `barbican` を入れる。前庭型（`forecourt`、`barbican-flat`）も同じ規則にした（今までは直線区間の 1 m 手前まで伸びた）。
- ほかの道の中心線から 3 m 以内に入るバービカンは置かない（`polygonClearOfRoads`、B5）。今までは中心線と交わるかだけを見ていた。
- `crag-viaduct` の橋の長さは、直線区間からバービカンと外門の先の分（12 m）を引いた残りで決める。
- `barbican-moat` の城門から出る道の直線区間の目安（`desiredApproachStraightMeters`）を 30 m から 36 m にした。幅 16 m までの堀の縁に 9 m のバービカンを置き、その先を 6 m 真っすぐにするため。

[castleAssembly.ts](../../src/city-editor/generators/vector/generation/castleAssembly.ts) の `resolveFortGateWorks`:

- 様式のバービカンは、城門から出る道（`approachLine`、新しい引数）の外門より先の部分が近づく時は奥行を詰め、詰め切れなければ置かない。崖の登城路が城門の前でつづら折りに戻ってきて、バービカンを横切っていた（B3・B5）。

検査（`validation/fortApproach.ts`）の直し:

- 道の同じ点が続く所（長さ 0 の区間）の向きを 90° と測っていたので外した。範囲の端にちょうど接するだけの区間も外した。

### 一斉検査

記録は [ce-meshless-fort-approach-a2-20261213.json](../analytics/ce-meshless-fort-approach-a2-20261213.json)（59 KB、SHA-256 `077e5593b33004b7494196218488f46dfa0404fb202b980d01eeecde756922a8`）。A0 と同じ条件の 105 本。

| 規則 | A0 | A1 | A2 |
| --- | --- | --- | --- |
| B1 バービカンと堀の縁のすき間 | 38 | 38 | 0 |
| B2 回り込み | 38 | 38 | 0 |
| B3 通り口 | 11 | 11 | 0 |
| B4 外門の先の道 | 35 | 35 | 0 |
| B5 道との重なり | 1 | 1 | 0 |
| B7 バービカンの向き | 9 | 9 | 0 |
| B6 持ち上がったバービカン | 39 | 39 | 39 |
| H5 入口の段差 | 44 | 44 | 43 |
| H2 橋の外端の高さ | 14 | 14 | 14 |
| H3 橋の勾配 | 3 | 3 | 3 |
| §6 城門の向き | 18 | 18 | 18 |
| §5.1 成り立たない組み合わせ | 12 | 12 | 12 |
| §9 2D と 3D | 72 | 0 | 0 |
| 違反 0 件の砦 | 9 | 28 | 39 |

- 外バービカンは、`barbican-moat`・`crag-viaduct`・`barbican-flat` の 55 本すべてで置けた（`missing` の `barbican` は 0 本）。様式のバービカンは `graded-ramp` の 1 本で、道が戻ってくるため置かなくなった。
- seed を 8 本（280 本）にしても、B1〜B5・B7 は 0 本。残る違反は、B6・H5・H2・H3・§6 がすべて丘・崖（`low-hill`・`steep-hill`・`cliff-crag`）の砦、§5.1 が成り立たない組み合わせを明示した砦で、`natural` の砦の違反は §5.1 だけだった。これらは A3・A4 で直す。

### 単体テスト

`fortCompound.test.ts` の城門アプローチ 6 型の生成テストに、B1〜B5・B7 の違反が 0 件であることを足した。

### 目で見た確認

`barbican-moat`・`crag-viaduct`・`barbican-flat` の 3 本の 2D を城門の周り 90 m で描いた。橋頭堡型のバービカンは橋の外端に接し、道は外門から真っすぐ出てから曲がる。2D には堀が描かれない（地形の土工は地面の起伏としてだけ出る）ので、堀の縁との接し方は検査の数で確かめた。3D の撮影は A5 で行う。

次は A3（城門の前の地形と城門の向き）。

## 17. A3 の結果（2026-12-13）

### 変えたこと

[castle.ts](../../src/city-editor/generators/vector/generation/castle.ts) の `applyCastleSiteLandform`・`raiseVectorCastle`:

- 砦（`fort`）の城の立地地形の部品（`castle-landform`）に、城門の前の平場（`front`）を足した。§6 の首の堀・門前の平場にあたる。頂上と同じ高さで、城門から進入方向へ「城門から出る道の直線区間の目安（`desiredApproachStraightMeters`）− 4 m」伸び、幅は確保する通路の幅（`reserveWidthMeters`）の半分＋4 m。長さは麓の幅の 60 %（`FRONT_MAX_FOOT_SHARE`）までにした。外門の先の直線の最後の 4 m（`FRONT_EXIT_ON_SLOPE_METERS`）は斜面に出てよいことにして、その分だけ麓へ下りる距離を残した。
- 進入方向（`approachRadians`）は、最寄りの道の方角そのものではなく、その道に面した城の敷地の辺の外向きにした（`precinctSideFacing`）。城門はその辺の中央に開く（`precinctSideToward`）。決める順は §6 のとおり「進入方向 → 地形の形 → 城門の位置」になった。
- 平場の起点（`origin`）は城壁の城門の位置とした（`settleCastleFront`）。敷地の辺から測ると、城壁と敷地の辺の間の数 m が頂上から下りてしまい、城門のすぐ前のバービカンが窪みに立っていた。
- 城門から出る道の直線区間（`castleApproachLeg`）は、曲線の道でも最初の区間の線から 0.25 m 以内の所までとした。今までは向きの差 5.7° 以内なら直線に数えたので、その先に置いた橋頭堡型のバービカンの外門が道から 0.6 m 外れた（B3）。

[relief.ts](../../src/city-editor/generators/vector/relief.ts):

- 地形の高さを、城の立地地形の形（`castleLandformBodyHeight`）と平場（`castleLandformFrontHeight`）の高い方にした。平場の先は、まっすぐな下りを主にした形で麓へ下ろす（なめらかな S 字だけの形より、いちばん急な所が 2 割ゆるい）。
- 保存データの検査（`validation/environment.ts`）は `front` があれば値を確かめる。`front` の無い古い保存データは今までの形で読む。

[fortApproach.ts](../../src/city-editor/generators/vector/generation/fortApproach.ts):

- 橋頭堡型のバービカンは、堀がある時か水堀がある時だけ置く。堀を掘れなかった時に、野原の中に一つだけ立っていた（B1）。
- バービカンは、外門より先の城門から出る道からも 3 m 離す。道が城門の前に戻ってくる時に、バービカンを横切っていた（B3・B5）。

試して戻したこと: 平場の先の下りを麓の外まで延ばして勾配をゆるめる形は、ほかの道を持ち上げた（`steep-hill` で 18 か所、`cliff-crag` で 13 か所）ので戻した。

### 一斉検査

記録は [ce-meshless-fort-approach-a3-20261213.json](../analytics/ce-meshless-fort-approach-a3-20261213.json)（33 KB、SHA-256 `e62994aad097c28bca8fc14d6f4380d742f7a2f8f1223183bec6056ddf0481db`）。A0 と同じ条件の 105 本。

| 規則 | A0 | A1 | A2 | A3 |
| --- | --- | --- | --- | --- |
| B1〜B5・B7 | 38 | 38 | 0 | 0 |
| B6 持ち上がったバービカン | 39 | 39 | 39 | 0 |
| H5 入口の段差 | 44 | 44 | 43 | 0 |
| H2 橋の外端の高さ | 14 | 14 | 14 | 0 |
| H3 橋の勾配 | 3 | 3 | 3 | 0 |
| §6 城門の向き | 18 | 18 | 18 | 0 |
| §5.1 成り立たない組み合わせ | 12 | 12 | 12 | 12 |
| §9 2D と 3D | 72 | 0 | 0 | 0 |
| 違反 0 件の砦 | 9 | 28 | 39 | 93 |

（B1〜B5・B7 の行は、どれか一つでも違反した砦の数。）

- seed を 8 本（280 本）にしても、違反は §5.1 の 32 本だけで、違反 0 件の砦は 248 本。§5.1 は A4 で直す。
- 外バービカンを置けなかった砦が 105 本のうち 2 本ある（`steep-hill` の `barbican-moat` と `crag-viaduct` が 1 本ずつ）。道の直線区間が短く、奥行 6 m を取れなかった。今までどおり `missing` に `barbican` が入り、診断 `castle-approach-barbican-unplaced` が出る。

### 残った課題: 平場の先の登城路の勾配

平場が麓の幅の一部を使うので、その先の登城路は今までより短い距離で麓へ下りる。橋または外バービカンの外端より先の登城路で、いちばん急な所の勾配を、丘・崖の 3 種×城門アプローチ 5 種×seed 3 本の 45 本で測った（直線区間の直しの前に測った値）。

| 立地地形 | 平場なし（中央値・最大・0.35 を超える本数） | 平場あり（同） |
| --- | --- | --- |
| `low-hill` | 0.18・0.36・1/15 | 0.25・0.71・4/15 |
| `steep-hill` | 0.25・0.37・1/15 | 0.32・0.89・7/15 |
| `cliff-crag` | 0.00・2.67・5/15 | 1.76・3.15・14/15 |

- 平場なしの `cliff-crag` の中央値が 0 なのは、`crag-viaduct` などの橋が城門の高さのまま麓の地面まで伸びていた（H2・H3 の違反）ためで、登城路がゆるかったわけではない。
- 崖では高さ 20 m 前後を 20〜30 m で下りるので、`gradedRoute` がつづら折りを見つけられず、直線で下りている。ほかの道は持ち上げていない（45 本とも 0 か所）。
- H・B の規則の外の課題として §13 に残した。

### 単体テスト

`fortCompound.test.ts` の城門アプローチ 6 型の生成テストで、違反 0 件を確かめる規則に H1〜H5 と §6 を足した。足した時、`crag-viaduct`（`cliff-crag`）で H5 7.8 m・B6、`graded-ramp`（`steep-hill`）で H5 0.9 m が出た。どちらも平場の起点を敷地の辺に置いていたための窪みで、起点を城門に移して直した。

次は A4（組み合わせ表と替える順）。

## 18. A4 の結果（2026-12-13）

### 変えたこと

[fortApproach.ts](../../src/city-editor/generators/vector/generation/fortApproach.ts):

- §5.1 の表（`INCOMPATIBLE`）と判定 `fortApproachCompatible` を、検査（`validation/fortApproach.ts`）から生成の側へ移した。検査は同じ関数を読む。
- §5.3 の替える順（`FALLBACK`）と、替えた先を決める `compatibleFortApproachMode` を足した。
- `resolveFortApproachMode` は、明示の城門アプローチをその立地地形で成り立つ時だけそのまま使い、× の時は §5.3 の順で替える（無ければ城門アプローチ無し）。立地地形は替えない（§12 判断 1）。自動の時の重みは、もともと × の型を引かない。

[castlePlacementMode.ts](../../src/city-editor/generators/vector/generation/castlePlacementMode.ts) の `resolveCastleSiteTerrain`:

- 立地地形が `auto` で城門アプローチを明示した時、§5.2 のとおりその列の ◯ の地形を選ぶ。`drawbridge-moat`・`stone-bridge-moat`・`barbican-moat` と、水堀の無い `barbican-flat` は `natural` にした。`crag-viaduct`（`cliff-crag`）と `graded-ramp`（市壁と一体の配置なら `low-hill`、ほかは `steep-hill`）は今までどおり。水堀のある `barbican-flat` はどの地形でも成り立たないので、地形は今までどおり引き、城門アプローチの側を替える。

[castle.ts](../../src/city-editor/generators/vector/generation/castle.ts) の `raiseVectorCastle`:

- 明示の城門アプローチを替えた時、診断 `castle-approach-incompatible`（警告、`entityId` は `feature:castle:approach`）を出す。`reason` に「立地地形/元の型/替えた型」を書く（例: `natural/crag-viaduct/barbican-moat`。城門アプローチ無しは `none`）。市壁と一体の城は今までどおり `castle-approach-unavailable` を出す。

設定パネル（[VectorCitySettingsPanel.ts](../../src/city-editor/components/vector/VectorCitySettingsPanel.ts)）:

- 城門アプローチ（`castleApproachMode`）の選択肢のうち、選んだ立地地形（`castleSiteTerrain`）と城の水堀（`castleMoat`）で成り立たないものを選べなくし、「（この立地地形では使えません）」と添える。立地地形が `auto` の時は、水堀がある時の `barbican-flat` だけを選べなくする。立地地形・水堀を変えると選択肢も変わる。すでに選ばれていた型が × になった時は値を残し、生成の時に替えて診断を出す（§5.2 の保存済みの地図と同じ扱い）。
- 文言は日本語・英語の両方に足した（`cityEditor.vector.settings.castleApproachUnavailable`、`cityEditor.vector.generation.diagnostics.castle-approach-incompatible`）。

一斉検査（`fortApproachAudit.cli.test.ts`）は、砦ごとに `castle-approach-` で始まる診断も記録するようにした。

### 一斉検査

記録は [ce-meshless-fort-approach-a4-20261213.json](../analytics/ce-meshless-fort-approach-a4-20261213.json)（32 KB、SHA-256 `131d9e43693c7c62ad65eee37e04a85703ee75b7d279f08ca67090801a0a204c`）。A0 と同じ条件の 105 本。

- 違反 0 件の砦は 105 本すべて（A3 は 93 本。§5.1 の 12 本が 0 本になった）。seed 8 本の 280 本でも全件 0。
- 替えた 12 本はすべて `castle-approach-incompatible` を出した。

| 明示の組み合わせ | 替えた先 | 本数 |
| --- | --- | --- |
| `natural` × `crag-viaduct` | `barbican-moat` | 3 |
| `natural` × `graded-ramp` | 城門アプローチ無し | 3 |
| `steep-hill` × `barbican-flat` | 城門アプローチ無し | 3 |
| `cliff-crag` × `barbican-flat` | 城門アプローチ無し | 3 |

- 立地地形が `auto` で城門アプローチを明示した 18 本は、`crag-viaduct` が `cliff-crag`、`graded-ramp` が `steep-hill`、ほかの 4 型が `natural` になった。
- 構造物が欠けた診断は、`castle-approach-barbican-unplaced` が 4 本、`castle-approach-ditch-unplaced` が 2 本（どれも規則の違反は無い）。

### 単体テスト

- `generation/fortApproach.test.ts`: 「明示の型をどの地形でもそのまま使う」テストを、「成り立つ時はそのまま、× の時は成り立つ型に替えるか無しにする」に改めた（`natural` × `crag-viaduct` → `barbican-moat` など 4 例を含む）。
- `fortCompound.test.ts`: `natural` × `crag-viaduct` の砦が `barbican-moat` で建ち、診断 `castle-approach-incompatible` が 1 件出て、§5.1 の違反が無いことを足した。
- `VectorCitySettingsPanel.test.ts`: 立地地形と水堀に応じて選択肢が選べなくなることを足した。

次は A5（仕上げ: 代表の組み合わせの 2D・3D の撮影確認と、設計書 1 §4.1 の表から本書へのリンク）。

## 19. A5 の結果（2026-12-13）

### 撮影で見付けた不具合と直し

代表の 5 組（`cliff-crag` × `crag-viaduct`、`low-hill` × `barbican-moat`、`natural` × `barbican-flat`、`steep-hill` × `graded-ramp`、`natural` × `stone-bridge-moat`）を、CE の meshless で Settlement group を `fort`、川を無しにして生成し、Playwright で 2D と 3D を撮った。

- **登城路が城壁の足元に沿って走っていた**（`steep-hill` × `graded-ramp`）。2D では道が城壁の線に重なり、3D では城壁の足元に埋もれていた。数値の検査には、この規則が無かった。
  - 原因: [castle.ts](../../src/city-editor/generators/vector/generation/castle.ts) の `ascentRoute` は、城の本体（道が入れない範囲）を「城壁の内寄せの幅 − 城壁の厚みの半分 − 2 m」だけ敷地を内に寄せた形としていた。呼ぶ側が内寄せの幅に「城壁の内寄せ＋6 m」（直線区間の目安と同じ値）を渡していたので、本体の縁が城壁の 4 m 内側になり、道が城壁の上を通れた。
  - 直し: 本体の縁を、城壁の外面から `ASCENT_CURTAIN_CLEAR_METERS`（4 m、道幅の半分と余裕）外に置いた（新しい引数 `curtainMeters` に城壁の内寄せを渡す）。城門から出る直線区間は本体の縁をまたぐので、直線区間の長さを探す所では本体の縁を交差の判定から外した（`crossesLeg`）。外さないと直線区間が最短まで縮み、外バービカンを置けない砦が 4 本から 10 本に増えた。
  - 検査: R1（`approach-road-along-curtain`、§8.1）を `checkFortApproach` に足した。直す前の一斉検査では 105 本のうち 12 本が R1 の違反だった。
- **`graded-ramp` の城門の前に台地が張り出していた**。A3 の平場（幅は確保する通路の半分＋4 m）が、つづら折りの登城路の使わない台地になっていた。§6 では `graded-ramp` は登れる尾根のままとしているので、平場は城門の前の様式のバービカンが立つだけの大きさ（`RAMP_FRONT`、長さ 10 m・幅の半分 8 m）にした。長さを 2 m まで縮めると、バービカンの外門の床と地面の差（H5）が 0.8〜1.4 m になり、崖では城門の向き（§6）も崩れたので、長さは保った。小さな高まりとしてはまだ見える（§13）。

### 一斉検査

記録は [ce-meshless-fort-approach-a5-20261213.json](../analytics/ce-meshless-fort-approach-a5-20261213.json)（32 KB、SHA-256 `4a0c389231d2e1ade323c12d7f8759437f51c5533e39371527e070f31226992a`）。A0 と同じ条件の 105 本で、R1 を含むすべての規則の違反が 0 本。seed 8 本の 280 本でも 0 本。

- 外バービカンを置けなかった砦は 105 本のうち 1 本（`crag-viaduct`）、280 本のうち 1 本（R1 を直す途中の 105 本では 4 本）。
- 替えた組み合わせの診断 `castle-approach-incompatible` は 105 本で 12 本、280 本で 32 本（すべて §5.1 の × を明示した砦）。

### 2D と 3D の見え方

上の 5 組を、2D では城門の周りに寄せて、3D では城門の外から斜め上に見下ろして確かめた。§10.3 の 3 視点のうち、真上は 2D と同じ向きなので斜め上で代えた。確かめ直す時は、CE の meshless で Settlement group を `fort`、川を無しにし、城の立地地形（`castleSiteTerrain`）と城門アプローチ（`castleApproachMode`）を下の組み合わせにして生成する。

| 組み合わせ | 見え方 |
| --- | --- |
| `cliff-crag` × `crag-viaduct` | 首の尾根の先端に橋頭堡型のバービカンが城門と同じ高さで立ち、谷を橋脚のある橋で渡る。尾根を下る登城路は切通しの中を急に下る（§17） |
| `low-hill` × `barbican-moat` | 堀の外側の縁にバービカン、そこから城門へ橋。道は外門から真っすぐ出てから曲がる |
| `natural` × `barbican-flat` | 城門の前の前庭型。2D と 3D の形がそろう |
| `steep-hill` × `graded-ramp` | 登城路は城壁から離れて斜面を下る。城門の前の小さな高まりが残る（§13） |
| `natural` × `stone-bridge-moat` | 浅い堀を石橋で渡る。堀は地面の起伏としてだけ見え、目立たない |

`natural` × `graded-ramp` は設定パネルで選べないこと（「この立地地形では使えません」）を確かめた。

### 設計書 1 からのリンク

[ce-meshless-fort-structure-and-relief.md](ce-meshless-fort-structure-and-relief.md) §4.1 の表の下に、本書へのリンクと、明示した城門アプローチを必ず出すのは組み合わせ表で成り立つ組み合わせに限ることを追記した。

### 単体テスト

- `validation/fortApproach.test.ts`: R1 が城壁沿いの道を見付けることを足した。
- `fortCompound.test.ts`: 城門アプローチ 6 型の生成テストで、すべての規則の違反が 0 件であることを確かめるようにした。

人の了承を得たら A5 を完了とする。
