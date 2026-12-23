# CE meshless 砦（`fort`）の散らばった城（N4）設計書

> **2026-12-23 の注意**: 新しい砦には岩体が無いので、出郭は置かない（[ce-meshless-natural-fort-terrain.md](./ce-meshless-natural-fort-terrain.md) の §14）。出郭の型・描画・置き直しは、前の保存データのために残る。

- 作成日: 2026-12-18
- 状態: 設計確定（2026-12-18、§10 の判断 1〜4 はすべて推した案 A）。N4-0 完了（[記録](../analytics/ce-meshless-fort-scattered-castle-n4-0-20261218.md)）。N4-1 完了（§12）。N4-2 完了（§13、[記録](../analytics/ce-meshless-fort-scattered-castle-n4-2-20261218.md)）。N4-3 完了（§14）。N4-4 完了（§15、[記録](../analytics/ce-meshless-fort-scattered-castle-n4-4-20261218.md)）。**N4 は全段階を終えた**
- 対象: CE meshless（`src/city-editor/generators/vector/`）の集落群 `fort`（`settlementGroup === "fort"`）で、岩体（`rock-mass`）の上に建つ段状の城。登城路（`feature:castle:approach`）、城の組み直し（`layVectorCastleWorks`）、路盤整形（`gradeCastleApproach`）、3D の城の部品（`castleKit.ts`）、2D の描画
- 親の設計書: [ce-meshless-fort-site-and-terrain-redesign.md](./ce-meshless-fort-site-and-terrain-redesign.md) §9.4 の段階 N4
- 関連設計書:
  - 段状の城（段 `CastleTier`・通路 `corridor`・外周の城壁）: [ce-meshless-fort-stepped-castle.md](./ce-meshless-fort-stepped-castle.md)
  - 城門アプローチ整合（規則 H1〜H6・B1〜B8、`verifyFortApproach`）: [ce-meshless-fort-approach-consistency.md](./ce-meshless-fort-approach-consistency.md)
  - 急峻な要害地形（岩体・登り口）: [ce-meshless-fort-steep-stronghold-relief.md](./ce-meshless-fort-steep-stronghold-relief.md)
  - 生成の流れ: [ce-meshless-fort-generation-process.md](../ce-meshless-fort-generation-process.md)

---

## 1. 背景と目的

### 1.1 理想像

ホッホオスターヴィッツ城（オーストリア）は、頂の主城へ至る登城路が岩山を巻き、その途中に 14 の門が並ぶ。門は 1 つずつ別の構えで、岩と崖の間で道が細くなる所に建ち、門の左右の袖壁が岩肌と崖の縁に取り付いて、道の外を回り込めないようにする。いくつかの門は小さな郭（門の内側の小さな囲い）を持つ。頂の主城と途中の門・小郭は、1 本の城壁でまとめて囲まれていない。

ホーエンヴェルフェン城（オーストリア）も、麓から主城までの登り道に外門・中門と小さな郭が散らばり、主城の城壁はそれらを含まない。

### 1.2 今の実装で作れないもの

[再設計書](./ce-meshless-fort-site-and-terrain-redesign.md) §9.2・§9.8 のとおり、今の城は次の形に限られる。

1. 城の構成要素は、外周の城壁（`feature:castle:curtain`、`steppedCastleCurtain`）が回る 1 つの区画の中にしか置けない。段（`CastleTier`）は互いに接するか、翼壁で囲む通路（`castleTierCorridor`）でつながる必要がある。区画が 1 つの輪にならない段の組み合わせは、`steppedFortSites` の `pushSubset` が捨てる。
2. 登城路（`strongholdAscentRoute`）は、城門から麓の山麓合流点（`foothillHub`）まで、門も囲いも無い 1 本の道である。城門の前の構え（城門アプローチ `FortApproachMode` の堀・橋・外バービカン）は、城門の直前だけにある。
3. 通路が登る高さは今のところ 5 m 程度までで（N3 の結果）、登城路の途中の高低差（数十〜百 m）は防御の無い道が受け持つ。

### 1.3 目的

登城路の途中に、主城とは別の囲いを持つ構え（本書では「出郭」と呼ぶ）を順に置き、登城路がそれらを下から順にくぐって主城の城門に至る形を作る。

- 主城（頂の主郭と段）は今の外周の城壁 1 本のまま残し、その外に出郭を散らす。これにより「1 本の城壁で全体を囲む」形をやめる（§10 の判断 1）。
- 出郭は登城路の上に建つ。登城路は先に決め、出郭は決まった道の上の地形が許す所に置く（判断 2）。
- 文書の城壁と城門（`doc.paths` の `role === "wall"` と `doc.connections.gates`）は今の 1 本と 1 つのままとし、文書の検証・城門アプローチの検査・CS の取り込みを変えない（判断 3）。

---

## 2. 出郭（`CastleOutpost`）

### 2.1 種類

| 種類（`kind`） | 呼び名 | 形 | 置く所 |
| --- | --- | --- | --- |
| `gate` | 関門 | 道をまたぐ門塔 1 つと、左右の袖壁。床は門塔の下だけ | 道の両側の地面が道より大きく上がる・下がる所（岩と崖の間で道が細くなる所） |
| `ward` | 小郭 | 道を囲む小さな郭。閉じた城壁に、道の入る門と出る門が 1 つずつ。中に番所 1 棟 | 道の勾配が緩く、道の両側に床が取れる所（つづら折りの曲がり角、等高線に沿う区間） |
| `tower` | 物見塔 | 道の脇の塔 1 基。囲いは持たない | 関門・小郭の間が長い区間で、道の山側にある小さな高まり |

道がくぐる門の数は、関門と小郭（各 2 門）の門と、主城の城門の和である。

### 2.2 型（案）

```ts
interface CastleOutpost {
  id: string;                    // feature:castle:outpost:<k>:<kind>（k は城門から近い順に 0, 1, …）
  kind: "gate" | "ward" | "tower";
  /** 床の外形（関門は門塔の下、小郭は郭の床、物見塔は塔の基壇）。 */
  outline: Point[];
  levelMeters: number;           // 床の高さ（関門・小郭は登城路の高さ）
  /** 登城路の上の位置（城門からの道のりの距離）。物見塔は最も近い道の点。 */
  atMeters: number;
}
```

- 保存は、段と同じく `platform` の土工（`VectorEarthwork`、`ownerId: "feature:castle"`）とする（判断 3）。id の接頭辞 `feature:castle:outpost:` で段（`feature:castle:tier:`）と分ける。`atMeters` は保存せず、読む時に登城路から求め直す。
- 袖壁・小郭の城壁・門・塔は保存しない。段の境の壁と同じく、`laidCastlePlan` が床と登城路から毎回組み直す（[段状の城](./ce-meshless-fort-stepped-castle.md) §6.3）。
- 新しい呼び名（出郭・関門・小郭・物見塔）は、実装で識別子が決まった時に [docs/glossary.md](../glossary.md) に足す。

---

## 3. 出郭を置く範囲

### 3.1 対象の城

次をすべて満たす城だけに出郭を置く。それ以外の城は今と同じになる。

1. `fort` の城で、岩体（`strongholdRock`）があり、段状の城である（段の土工 `feature:castle:tier:*` がある）。
2. 比高の段階（`FortReliefClass`）が高地（`upland`）または山岳（`mountain`）。丘（`hill`）には置かない。
3. 登城路が岩体の自然な斜面を下る（`StrongholdWayUp.natural`）。N2 の前に保存した、門前台地とつづら折りの尾を持つ文書には置かない。

### 3.2 登城路の守る区間

出郭は登城路のうち、次の区間（守る区間）にだけ置く。

- 上端: 主城の城門から、城門アプローチの構え（`castleApproachExclusion` の範囲、城門の前の平場 `feature:castle:approach-platform`、外バービカン）の先 20 m。
- 下端: 道の地面が「山麓合流点の高さ ＋ 城門までの高低差の 35%」まで下がる所、または城門から道のりで 450 m の所の近い方。麓の平地に関門を置かないためである。

### 3.3 数と間隔

| 段階 | 関門・小郭の数 | うち小郭 | 物見塔 | 隣の出郭との間（道の高低差 / 道のり） |
| --- | --- | --- | --- | --- |
| 高地 | 0〜2 | 0〜1 | 0〜1 | 8 m 以上 / 25 m 以上 |
| 山岳 | 0〜4 | 0〜2 | 0〜2 | 10 m 以上 / 30 m 以上 |

- 出郭の総数は 6 まで（3D の部品数と生成時間の上限、§8）。
- 候補が無い時は 0 とし、今の城と同じになる。出郭を置くために登城路・段・岩体を変えることはしない。

---

## 4. 出郭の置き方（`planCastleOutposts`）

登城路が決まり、城の組み直し（`layVectorCastleWorks`）が路盤整形（`gradeCastleApproach`）を掛けた後に、守る区間を 2 m おきに読んで候補を数え、決まった順で選ぶ（道の高さは路盤整形の後の高さで読む。§5.2）。乱数は使わない（乱数の引く順を変えないため、城の位置・登り口の方位・登城路は N4 の前と同じになる）。

### 4.1 関門

道の点 `p` で、道に直角な向きに地面を左右 12 m まで 1 m おきに読む。

- **成り立つ条件**:
  - 門塔の下（道に沿って 8 m、道に直角に 6 m）の床が、切り土 4 m・盛り土 4 m 以内で取れる。道の勾配が門塔の下で 55%（石段）以下。門は石段の踊り場に建ってよい（N4-0 で、25%・3 m では急な岩山の石段に関門が置けなかったため改めた。値は `CASTLE_OUTPOST_GATE`）。
  - 左右それぞれ、12 m 以内で「地面が道より 4 m 以上高い」（山側）か「6 m 以上低い」（谷側）所に届く。届いた所が袖壁の端になる。片側が届かない時は、その側の横断勾配が 35% 以上なら 12 m で止めてよい（回り込めない急斜面）。
  - 門塔と袖壁が、非河川水域（海・湖）、ほかの道、主城の区画、ほかの出郭に掛からない。川に掛かる時は置かない。
- **点数**: 左右の地面の差の和（道が細い所ほど高い）＋ 道の曲がり角の手前 10 m 以内なら加点。

### 4.2 小郭

道の区間（道のり 16〜30 m）の、道の中心線から両側へ 6〜10 m の帯を郭の床とする。

- **成り立つ条件**:
  - 区間の両端の道の高さの差が 1.5 m 以内（郭の中の道を水平にできる）。
  - 床が段の規則（`tierFloor`、岩体の上は切り土 8 m・盛り土 10 m まで）で取れ、床の面積が 150 m² 以上。床の高さは区間の中ほどの道の高さとする。
  - 床・城壁の外側 2.5 m が、非河川水域、ほかの道、主城の区画、ほかの出郭に掛からない。
- **点数**: 道の曲がり（区間内の向きの変化）が大きいほど高い。つづら折りの曲がり角は、道が郭の中で向きを変えて出ていく形になる。

### 4.3 物見塔

関門・小郭を選んだ後、隣どうしの道のりが 80 m を超える区間で、道の山側 8〜25 m に半径 4 m の基壇が取れる最も高い点を 1 つ選ぶ。道・ほかの出郭・主城の区画から 3 m 離す。

### 4.4 選ぶ順

1. 守る区間の小郭の候補を点数の高い順に、その後に関門の候補を点数の高い順に並べる（N4-0 で、点数順だけでは小郭が関門に負けて 39 枚で 3 つしか選ばれなかったため、小郭を先にした）。
2. 上から順に、§3.3 の数と間隔を満たし、隣の出郭（主城の城門を含む）の床との間が石段の勾配 55%（`CASTLE_OUTPOST_MAX_FALL_BETWEEN`）を超えて落ちないものを採る（城門に近い方を先に見る必要はない）。
3. 採った出郭を城門から近い順に番号 `k` を振る。
4. 物見塔を §4.3 で足す。

---

## 5. 地形と登城路

### 5.1 床

出郭の床は `platform` の土工（`feature:castle:outpost:<k>:<kind>`）とし、段の床と同じ `face`（山側は切り土、谷側は擁壁）を持つ。土工の合成の順は今のまま（`platform` → `mound` → `road-grade` → `ditch`）で、出郭の床は段の床の後ろに入れる。

### 5.2 路盤整形との整合

今の `gradeCastleApproach` は登城路の路盤の高さを地面から ±1.2 m の範囲で均すので、出郭の中で路盤が床と食い違うことがある。

- 順は「路盤整形 → 出郭の計画（路盤整形の後の道の高さで読む）→ 床を置く → 床に合わせて路盤整形をやり直す」とする。城門の下では路盤整形の盛土が門郭の擁壁の落差を埋めるので、整形の前の地面で道の高さを読むと、その落差のせいで出郭が置けない所が出る（N4-0 で、高地で 2 以上を満たす城が 11 枚から 13 枚に増えた）。
- やり直す路盤整形では、出郭の床の上（関門の門塔の下、小郭の床）の路盤の高さを床の高さに固定する。床の高さは 1 回目の路盤の高さから取るので、ほかの所の路盤はほとんど変わらない。
- 出郭の床の間の落ち方は §4.4 の 2 で石段の勾配 55% までに抑える。
- 路盤整形の土工は今と同じ 1 本（`feature:castle:approach-grade`）のままとする。

### 5.3 ほかの物との距離

出郭の床と城壁の外側 3 m を、次の除外に足す。

- 森林（`raiseVectorForest` の除外）
- 城外軍営と軍営の通り（`fortCompound.ts`・`siting.ts`）
- 城の前の空き地（`vectorCastleGlacis`）は変えない（出郭は主城の区画の外の山腹にあるため）。
- N4-2 で、出郭の除外（`castleOutpostReserve`）は地物の予約（`featureReservations`）に入れた。森林・軍営だけでなく、城の後に置くもの（修道院・宿・名所など）もすべて出郭を避ける。城を作り直した時に、後から置いたものが出郭の候補をふさいで別の出郭になることも、これで起きない（§13）。

---

## 6. 文書の契約と保存互換

- **文書の城壁と城門**: 今の外周の城壁 1 本（`feature:castle:curtain`）と城門 1 つのまま。出郭の城壁・門は `doc.paths`・`doc.connections.gates` に入れない。文書の検証（`gate-circuit` など）、城門アプローチの検査（`checkFortApproach`・`verifyFortApproach`）、CS の取り込み（`ceImportVerify.ts`）は変わらない。
- **水辺の城壁の規則**: AGENTS.md「水辺の都市と城壁」の規則を出郭の城壁にも当てる。計画（§4）で非河川水域に掛かる出郭を作らず、文書の検証に出郭の検査（§6.1）を足し、砦の監査で出郭の城壁の水中の長さ（`outpostWaterViolations`）を数える。CS の `wallWaterViolations` には足さない（判断 4）。
- **城の作り直し**: 出郭は城の部品（works）であり、段（ground）ではない。城の型を変える時（`restyleVectorCastle` → `layVectorCastleWorks`）は、ほかの城の土工と一緒に消し、登城路から置き直す。同じ登城路と地形からは同じ出郭になる。
- **登城路を利用者が直した時**: 出郭の床を道が通らなくなったら、組み直しの時にその出郭を除く。組み直すまでの間は、道が通らない関門・小郭の門を描かず、検証は警告（`castle-outpost-orphan`）とする。
- **N4 の前の文書**: 出郭の土工が無い文書は、今の城のまま読み込み・描画する。城の型を変えると、§3.1 を満たす城には出郭が置かれる。
- **キャッシュ**: `laidCastlePlanCacheKey` に出郭の土工の id と高さを足す。

### 6.1 文書の検証（`validVectorRelief` に足す `castleOutpostProblems`）

| 検査 | 内容 |
| --- | --- |
| id | `feature:castle:outpost:<k>:<kind>` の形で、`k` が重ならない。`kind` が `gate`・`ward`・`tower` |
| 土工 | `platform` で、外形が単純な多角形 |
| 重なり | 段の床・ほかの出郭の床と重ならない |
| 水域 | 床が非河川水域に掛からない |

---

## 7. 描画

### 7.1 3D

- 出郭ごとに城の部品（`CastleKitInput`）を 1 つ作る（id `feature:castle:outpost:<k>`）。主城の部品とは別にするので、主城の区画の外の部品を捨てる処理（`layVectorCastleWorks` の `inside`）に掛からず、胸壁の向き（`inside` の点）も出郭ごとに決まる。
- 関門: 門塔（`KitGate`、`baseMeters` は床の高さ）と袖壁（`KitWall`、開いた線）。袖壁の足元は地面に沿って段違いにし、壁の裾（`segmentSkirtMeters`）で地面まで下ろす。
- 小郭: 閉じた城壁（`KitWall`）、道の入る所と出る所の門（`KitGate`）、番所 1 棟（`KitBuilding` の `service`）。
- 物見塔: 塔（`KitTower` の `watch`）。
- 材料と壁の高さは主城の城壁に合わせ、壁の高さは主城の 0.7 倍とする。

### 7.2 2D

主城の城壁と同じ線の描き方で、出郭の城壁・袖壁・門・塔を描く（`documentSvg.ts`）。

---

## 8. 計測

N4-0 の独立生成 44 枚（`fortOutpostN4Audit.cli.test.ts`）と、S 設計 H6 の監査（`fortReliefH6Audit.cli.test.ts`）で測る。

出郭の数・くぐる門の数・登る高さの割合の基準は、守る区間の平均の落ち方が石段の勾配（55%）より急な城を除いて数える。そうした城は登城路そのものが崖を下りており（N4-0 で 39 枚中 15 枚）、出郭では直らないためである。その数は `steepGuardedStretches` として別に数え、登城路の直し（N4 とは別の作業）で減らす。

| 指標 | 意味 | 基準 |
| --- | --- | --- |
| `outpostCount` | 出郭の数（種類別） | 山岳の段状の城の 70% 以上で関門・小郭が 2 以上、高地の 50% 以上で 1 以上（N4-0 の候補探索で山岳 10 / 11、高地 13 / 13） |
| `routeGatesPassed` | 登城路がくぐる門の数（主城の城門を含む） | 山岳で中央値 4 以上 |
| `outpostClimbShare` | 守る区間の上端から最も低い関門・小郭までの道の高低差 ÷ 守る区間の高低差 | 山岳で中央値 0.5 以上 |
| `steepGuardedStretches` | 守る区間の平均の落ち方が 55% を超える城の数 | 記録する（N4-0 で 15 / 39） |
| `outpostFloorMismatch` | 出郭の床の上で、路盤と床の高さの差が 0.3 m を超える所の数 | 0 |
| `outpostBypassable` | 袖壁の端が §4.1 の条件に届かない関門の数 | 0 |
| `outpostWaterViolations` | 出郭の城壁が非河川水域へ 2.0 m を超えて入る所の数 | 0 |
| 文書の検証・城門アプローチの違反・`wallWaterViolations` | 今の検査 | 0 のまま |
| 生成時間 | 人口 5,000 の砦（`fortCompound.test.ts`）を含む | 増加 15% 以内（N4-0 の候補探索は最大約 280 ms で、生成の中央値 420 ms に対して超える。N4-2 で縮める） |

---

## 9. 実装の段階（N4-0〜N4-4）

| 段階 | 内容 | 主な対象 | 完了の基準 |
| --- | --- | --- | --- |
| **N4-0** | 計測: 今の登城路で、§4 の候補が守る区間にいくつ取れるかを数える（生成は変えない） | 新設 `castleOutposts.ts` の候補探索、監査 `fortOutpostN4Audit.cli.test.ts` | 記録を `docs/analytics/` に残し、§3.3 の数と §4 の閾値を確かめる。**2026-12-18 完了**（§11） |
| **N4-1** | 型・保存・検証: `CastleOutpost`、id、`platform` の土工、`castleOutpostProblems`、城の作り直しとキャッシュの鍵 | `castleOutposts.ts`・`validation/environment.ts`・`castle.ts` | 単体テストで保存と読込、検証、作り直しで同じ出郭になることを確かめる。**2026-12-18 完了**（§12） |
| **N4-2** | 計画と生成: `planCastleOutposts` を `layVectorCastleWorks` に入れ、路盤整形を床に合わせる。森林・軍営の除外 | `castleOutposts.ts`・`castle.ts`・`forest.ts`・`compound/siting.ts` | 30 枚で §8 の基準（描画以外）を満たし、文書の検証・アプローチ・水域の違反 0。**2026-12-18 完了**（§13） |
| **N4-3** | 描画: 3D の出郭の部品、2D | `castle.ts`（`vectorCastleAssembly`）・`renderData.ts`・`castleKit.ts`・`documentSvg.ts` | 3D と 2D の目視で、登城路が関門・小郭を順にくぐって主城の城門に至る形が見える。**2026-12-18 完了**（§14） |
| **N4-4** | 総合: 監査、3D 鳥瞰図の目視、本書と再設計書 §9 の記録、用語集 | 監査一式、`fortSiteRedesign.test.ts` | §8 の全基準。再設計書 §9.4 の N4 を実施済みにする。**2026-12-18 完了**（§15） |

---

## 10. 確定した判断（2026-12-18）

判断 1〜4 は、すべて推した案 A で確定した。

| # | 判断 | 確定した案 | 採らなかった案 |
| --- | --- | --- | --- |
| 1 | 「1 本の城壁で全体を囲む制約を外す」範囲 | **A**: 主城（頂の主郭と段）は今の外周の城壁 1 本のまま。その外の登城路沿いに出郭を散らす | B: 段そのものも別々の囲いに分ける（主郭だけを囲み、下の段を独立した郭にして登城路でつなぐ）。文書の城壁・城門が複数になり、文書の検証・城門アプローチの検査・CS の取り込みをすべて直す必要がある |
| 2 | 登城路と出郭の順 | **A**: 登城路を先に決め、その上の地形が許す所に出郭を置く。登城路・城の位置は N4 の前と同じ | B: 出郭の位置（岩棚）を先に決め、登城路をそこへ通す。山を巻く道になりやすいが、登城路の探索（`gradedRoute`）に経由点が要り、道が見つからず城が岩体から外れる不具合（S 設計 §23）が戻る恐れがある |
| 3 | 出郭の保存 | **A**: 床だけを `platform` の土工として保存し、城壁・門・塔は毎回組み直す。文書の城壁・城門は今の 1 本と 1 つ | B: 出郭の城壁を文書の道（`role: "wall"`）、門を `doc.connections.gates` に入れる。CS が出郭を読めるが、開いた袖壁は `circuitId` を持てず門の検証（`gate-circuit`）と衝突する |
| 4 | 出郭の城壁の水域の検査 | **A**: 計画で避け、文書の検証と砦の監査（`outpostWaterViolations`）で数える。CS の `wallWaterViolations` は変えない | B: `verifyCeImportFidelity` も出郭の土工から城壁を組み直して `wallWaterViolations` に数える |

---

## 11. N4-0 の結果（2026-12-18）

記録は [ce-meshless-fort-scattered-castle-n4-0-20261218.md](../analytics/ce-meshless-fort-scattered-castle-n4-0-20261218.md)。

- 候補探索 `searchCastleOutposts`・`chooseCastleOutposts`（`generation/castleOutposts.ts`）を作り、独立生成の砦 44 枚（地形 11 種 × 高地・山岳 × seed 2 本）の登城路で測った。生成には組み込んでいない。対象（§3.1）は 39 枚。
- 閾値を 3 つ改めた: 関門は石段の踊り場に建ってよい（§4.1）、小郭を先に選ぶ（§4.4）、道の高さは路盤整形の後で読む（§5.2）。隣の出郭の床の間は 55% までに抑えた（§4.4）。
- 改めた閾値で、急な区間（§8）を除く城の山岳 10 / 11 で関門・小郭が 2 以上（くぐる門の中央値 6、登る高さの割合の中央値 0.91）、高地 13 / 13 で 1 以上になり、§8 の基準を候補探索の段階で満たした。小郭は 28、物見塔は 9 基。
- 残った問題:
  - **急な区間の登城路**（39 枚中 15 枚。`escarpment-edge`・`mesa`・`mountain-pass` 山岳・`pinnacle` 高地など）: 城門の下の登城路が石段より急に落ち、6 枚は路盤整形の後も崖を下りる。出郭では直らない登城路そのものの不具合で、N4 とは分けて扱う。
  - **探索の時間**: 最大約 280 ms で §8 の上限を超える。N4-2 で縮める。
  - 生成エラー `site-center-water`（`n4-coastal-headland-mountain-1`）は N4 の前から起きる。

次は **N4-1**（型・保存・検証）。

---

## 12. N4-1 の結果（2026-12-18）

型・保存・検証を `generation/castleOutposts.ts` に足した。生成にはまだ組み込んでいない（N4-2）。

- **型**: 出郭（`CastleOutpost`）は §2.2 の案に、id の番号 `k` と床の縁の見え方 `face`（`VectorEarthworkFace`）を足した。`face` は段と同じく床の下の地面の切り土・盛り土から決める（`tierBed`・`castleTierFace`、岩体の上として読む）。
- **id**: `castleOutpostId`・`parseCastleOutpostId`・`isCastleOutpostId`（接頭辞 `CASTLE_OUTPOST_ID_PREFIX` = `feature:castle:outpost:`）。`k` は 1 桁（出郭は 6 まで）。
- **計画**: `planCastleOutposts`（候補探索 `searchCastleOutposts` → 選択 `chooseCastleOutposts` → 番号付け `castleOutpostsFromChoice`）。乱数を使わないので、同じ登城路と地形からは同じ出郭になる。丘（`hill`）は空。
- **保存と読込**: `castleOutpostEarthwork`（`platform`、`edge: "cliff"`、`runMeters: 0`、`ownerId: "feature:castle"`）、`withCastleOutpostEarthworks`（今の出郭を除き、段の床の直後に入れる。§5.1）、`castleOutpostsFromEarthworks`（`atMeters` は床の重心に最も近い登城路の点から求め直す）。
- **検証**: `castleOutpostProblems` を `validVectorRelief` に足した（違反は今の段と同じく `environment-relief`）。検査は `outpost-id`（形・種類・番号の重なり・`platform` と持ち主）、`outpost-shape`（単純な多角形でない、面積 1 m² 未満）、`outpost-count`（6 を超える）、`outpost-overlap`（段の床・ほかの出郭の床と 0.5 m² を超えて重なる）、`outpost-water`（`doc.site.water` のうち `riverPathId` を持たない水域と 0.5 m² を超えて重なる）。
- **城の作り直し**: `layVectorCastleWorks` は今のとおり段以外の城の土工を消すので、出郭の土工も部品として消える（コメントで明記）。置き直しは N4-2 で `planCastleOutposts` を入れて行う。
- **キャッシュ**: `laidCastlePlanCacheKey` に出郭の土工の id と高さを足した。
- **用語集**: 出郭（`CastleOutpost`）・関門・小郭・物見塔を [docs/glossary.md](../glossary.md) の「CE meshless 城門アプローチ」に足した（§2.2）。
- **残したもの**: 登城路を利用者が直した時の警告 `castle-outpost-orphan`（§6）は、道が床を通るかの判定を描画（N4-3）と共に入れる。

テスト: `castleOutposts.test.ts`（保存と読込・計画のやり直しで同じ出郭・検証の各コード）、`castleTiers.test.ts`・`document.test.ts`・`fortSiteRedesign.test.ts`・`castle.test.ts` が通る。

---

## 13. N4-2 の結果（2026-12-18）

記録は [ce-meshless-fort-scattered-castle-n4-2-20261218.md](../analytics/ce-meshless-fort-scattered-castle-n4-2-20261218.md)。§8 の基準（描画以外）をすべて満たした（山岳 10 / 11、高地 12 / 13、くぐる門の中央値 山岳 6、登る高さの割合の中央値 山岳 0.91、床の食い違い・回り込める関門・水域・文書の検証・城門アプローチ・`wallWaterViolations` すべて 0、生成時間の比の中央値 1.07）。

- **組み込む所**: `layCastleOutposts`（`castle.ts`）を、`raiseVectorCastle` が城門アプローチの型を決めた後に 1 回だけ、`restyleVectorCastle` では `layVectorCastleWorks` の後に呼ぶ。設計の「`layVectorCastleWorks` に入れる」から変えたのは、`layVectorCastleWorks` が城門アプローチの型の候補ごとに呼ばれ、出郭の計画をそのたびに走らせないためである。出郭は城門アプローチの構えの 20 m 先からなので、型の判定には影響しない。
- **対象**: §3.1 のとおり（岩体があり、`rock.access` が無く、段の土工があり、高地・山岳）。
- **探索の入力**: `castleOutpostSearchInput`（`castle.ts`、監査も使う）。障害物は城の区画・城門アプローチの構え（`reserve`・堀）・ほかの地物の外形・配置で、森林・景観は入れない。道の高さは 1 回目の路盤整形の後の地形で読む（§5.2）。
- **床と路盤整形**: 床を置き（`withCastleOutpostEarthworks`）、`gradeCastleApproach` を出郭の床を固定してやり直す。床の上と前後 2 m は 1 m おきに読み、床の上と床から 1 m 以内の路盤を床の高さに固定する。
- **仕上がりの確かめ**: 地形は土工の後に海岸の整形を掛けるので、岬の上では床が下がる。やり直した後の地形で床が水平のままか（`castleOutpostFloorHolds`、0.3 m 以内）を確かめ、保てない出郭を除いて番号を振り直し（`renumberCastleOutposts`）、置き直す（3 回まで。収まらなければ出郭を置かない）。
- **除外**: `castleOutpostReserve`（`castleOutposts.ts`）は、床（関門は袖壁の届く左右 12 m まで）の外側 5 m（城壁の厚さと 3 m）。`featureReservations`・`builtFeatureReservations` に入れたので、森林（`vectorCountryside`）、軍営の土地と通り（`campLand`）、道沿いの施設（`siteBesideRoad`）が避ける。
- **探索の速さ**: 他の道・障害物を 8 m の格子に入れ（`segmentGrid`）、小郭の床を道の測点に沿って読む（`stripPoints`）ようにして、仕上がった文書での探索を 0.5〜1 s から 35〜50 ms にした。
- **袖壁の組み直し**: `castleOutpostGateWings`（関門の袖壁を床と登城路から組み直す）を足した。監査の `outpostBypassable` と、N4-3 の描画が使う。
- **城の作り直し**: 段状の城で `restyleVectorCastle` が `offset-split` で止まっていた不具合（N4 の前から）を直した。作り直すと同じ出郭になることを `fortSiteRedesign.test.ts` で確かめた。
- **残したもの**: `castle-outpost-orphan`（§6）は N4-3 で入れる。`fortCompound.test.ts` の「`graded-ramp` の城門アプローチ」のテストは N4-2 の前から失敗している。

次は **N4-3**（描画: 3D の出郭の部品と 2D。`castleOutpostGateWings` で袖壁を組み、`castle-outpost-orphan` の警告を足す）。


---

## 14. N4-3 の結果（2026-12-18）

出郭の描画を足した。生成と保存は変えていない（同じ文書は N4-2 と同じ出郭を持つ）。

- **組み直し**: `castleOutpostWorks`（新設 `generation/castleOutpostWorks.ts`）が、保存した床（`castleOutpostsFromEarthworks`）と登城路・仕上がった地形から、出郭ごとの城壁・門・塔・番所を平面の座標で組み直す。2D と 3D は同じ組み直しを読む（城門アプローチの `resolveFortGateWorks` と同じ形）。
  - 関門: 門塔（`KitGate`）を道の上に、道に直角に置く。袖壁は `castleOutpostGateWings` で組み、地面の高低差 1.2 m ごとに区切って、区切りごとにその最も低い地面に足元を置く（`steppedWallRuns`。§7.1 の段違い）。袖壁が組めない時は門塔だけを描く。
  - 小郭: 床の縁から城壁の厚さの半分だけ内側に城壁を回し、登城路が城壁を横切る最初と最後の所に門を置く。城壁は 2 つの門の間で 2 本に分ける（門の幅だけ開ける）。番所（`KitBuilding` の `service`）は郭の中ほどの道の脇に、城壁の内側で道から 0.5 m 離れて入る大きさ（8×5・7×4・6×3.5 m の順）で置き、入らない時は置かない。
  - 物見塔: 床の中心に `KitTower` の `watch`（半径 3 m・高さ 11 m）。
- **3D**: 出郭ごとに城の部品（`castleOutpostKit`、id `feature:castle:outpost:<k>`）を作り、床の高さに置く。`vectorRenderData` の `castleOutposts` に入れ、`scene3d.ts` の層 `castle-outposts` が描く。胸壁は主城の側（道の上手 20 m の点、小郭は床の中心）の反対を向く。壁の材料は主城の城壁と同じで、高さと厚さは主城の 0.7 倍（`CASTLE_OUTPOST_WALL_SHARE`。厚さの倍率は §7.1 に無く、本段で決めた）。
- **2D**: `castleOutpostSurfaces`（`renderers/vector/castleGateWorks.ts`）が、小郭の中庭・城壁・門塔・物見塔・番所を城門アプローチの構えと同じ色で描く。`documentSvg.ts` は面を区別せずに描くので変えていない。
- **登城路を利用者が直した時**（§6）: 道が床を通らない関門・小郭は門を描かない（`CastleOutpostWorks.orphan`、`routeCrossesOutpost`）。`castleOutpostWarnings` が警告 `castle-outpost-orphan` を返す。文書の検証（`validateVectorDocument`）はエラーだけを返すので、警告はこの関数で読む。画面に出すのは N4-4 以降とする。
- **`castleKit.ts`**: 既存の部品で足りたので変えていない。
- **目視**: 独立生成の砦 3 枚（`spur-fort` 山岳、seed `n4-spur-fort-mountain-0` ほか 2 本）で、3D の鳥瞰図と出郭ごとの近景、2D を確かめた。登城路が関門・小郭を順にくぐって主城の城門に至り、関門の袖壁が谷側へ段違いに下りる形が見える。画像は Git 管理外の `docs/analytics/raw/n4-3/` に置いた。
- **残したもの**: 小郭の中で、道の路盤と中庭の床の境が 3D で段に見える所がある（地形と道の帯の描き方で、N4-3 の前から）。`castle-outpost-orphan` の画面への表示。

テスト: `castleOutpostWorks.test.ts`（袖壁の段違い、関門・小郭・物見塔の組み直し、道が床を通らない時に門を描かない）、`fortSiteRedesign.test.ts`（生成した山岳の砦で出郭がすべて描かれ、道を動かすと関門・小郭が `castle-outpost-orphan` になる）、`castleOutposts.test.ts`・`castle.test.ts`・`renderData.test.ts`・`sceneLayers.test.ts` が通る。

次は **N4-4**（総合: 監査、3D 鳥瞰図の目視、本書と再設計書 §9 の記録、用語集）。

---

## 15. N4-4 の結果（2026-12-18）

記録は [ce-meshless-fort-scattered-castle-n4-4-20261218.md](../analytics/ce-meshless-fort-scattered-castle-n4-4-20261218.md)。§8 の基準をすべて満たした（山岳 10 / 11、高地 12 / 13、くぐる門の中央値 山岳 6、登る高さの割合の中央値 山岳 0.91、床の食い違い・回り込める関門・水域・文書の検証・城門アプローチ・`wallWaterViolations` すべて 0、生成時間の比の中央値 1.06）。

- **監査**: N4 の監査（`fortOutpostN4Audit.cli.test.ts`）に、描いた出郭の指標を足した。描かれない門（`outpostGatesUndrawn`）、城壁の足元の浮き（`outpostWallFloat`）、描いた城壁の水域（`outpostDrawnWaterViolations`）、警告 `castle-outpost-orphan` の数（`outpostOrphans`）で、すべて 0。H6 の監査（114 本）を N4 の前と比べ、地形・段・城の判定はすべて同じで、生成・描画の時間も変わらなかった。`VectorRelief` の JSON は出郭の床の分だけ増えた（最大 34.9 KB → 41.7 KB、予算 60 KB）。
- **直したもの**（描画だけ。生成は N4-2 のまま）:
  - 小郭の城壁が床の縁の近くで最大約 1 m 浮いていた。地形の高さを格子から補間して読むので、盛り土の床の縁の近くは床より低く読めるためである。城壁の区間ごとに下の地面までの深さ（`skirtsMeters`）を求め、壁の裾（`segmentSkirtMeters`）で地面まで下ろす（§7.1）。
  - つづら折りの小郭で、床の外形の小さな折り返しのため城壁を内側へずらせず、床の縁に置いていた。詰まった角を除いてからずらし、だめなら角を二等分線に沿って動かす（`wardWallRing`）。
- **目視**: 独立生成の砦 8 枚の 3D 鳥瞰図と 2D で、登城路が関門・小郭を順にくぐって主城の城門に至る形を確かめた（記録 §4）。
- **用語集**: 袖壁（`castleOutpostGateWings`）・守る区間（`CASTLE_OUTPOST_STRETCH`）・道から外れた出郭（`castle-outpost-orphan`）を [docs/glossary.md](../glossary.md) に足した。
- **再設計書**: [ce-meshless-fort-site-and-terrain-redesign.md](./ce-meshless-fort-site-and-terrain-redesign.md) §9.4 の N4 を実施済みにした。

### 15.1 残したもの

- **急な区間の登城路**（39 枚中 15 枚、§11）: 城門の下の登城路が石段より急に落ちる。出郭では直らない登城路そのものの不具合で、N4 とは別に扱う。
- **`castle-outpost-orphan` の表示**: 警告は `castleOutpostWarnings` で読めるが、画面には出していない。
- **小郭の中の段**: 道の路盤と中庭の床の境が 3D で段に見える所がある（N4 の前から）。
- 生成エラー `site-center-water`（`n4-coastal-headland-mountain-1`）と、`fortCompound.test.ts` の「`graded-ramp` の城門アプローチ」のテストの失敗は N4 の前から。

次は再設計書 §9.4 の **N5**（3D の描き分け: 急な面を岩の色で塗り、岩の帯の縁を細かい網目で描く）、または §15.1 の急な区間の登城路の直し。
