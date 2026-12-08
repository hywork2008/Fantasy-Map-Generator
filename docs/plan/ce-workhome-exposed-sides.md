# CE の町家の見えている側面（Trade Workhomes の界壁）

作成: 2026-12-05
状態: S1（モデルと MV）と S2（CE の判定）を 2026-12-05 に済ませた（§10）。S3（CE の画像での確認と閾値の見直し）が残る。

## 1. 目的と方針

MV の Trade Workhomes（task 51）の Opus 版は、前面と背面に窓・扉・木骨を付けるが、左右の壁は窓も軸組もない一面の壁である。CE で隣の家が無い側や、隣の家の方が低い・浅い側では、その壁がそのまま見え、のっぺりして見える。

モデルは、左右の壁を界壁（`party-wall`、隣家と接する壁）として作っている（[opusWorkhome.ts](../../src/buildings/medieval/opusWorkhome.ts) の `groundShell`・`upperStorey`）。短冊形区画に家が隙間なく並ぶ連続町家を前提にしており、その前提では正しい。実際の建物は、隣家が無く側面が見える時には、次のような姿になる。

- 木骨造: 軸組そのものが構造なので、側面にも柱・土台・桁・筋かいが表に出る。正面より簡素なことが多い。
- 石造・煉瓦造: 窓のない側壁もよくある。それでも隅石、煙突の張り出し、後から開けた小窓などが見える。
- 板張り: 側面も板と押縁で覆う。

本書の方針（2026-12-05 のユーザーの指示）:

- **CE で側面が見えると判定できた時だけ、側面の造りを変える。** 隣家に接して隠れる側は、今の界壁のままにする。

### 1.1 範囲に入れる

- Opus 版の Trade Workhome（`createOpusWorkhome`、task 51 のモデル ID `trade-workhome.*`）。
- 同じ `groundShell`・`upperStorey`・`raiseStreetHouse` で組む Opus 版のギルド会館（[opusGuildHouse.ts](../../src/buildings/medieval/opusGuildHouse.ts)）。§8 の決めること 1。
- メッシュなし CE（vector）の 3D 表示で、側面が見えるかを判定する処理。
- MV で、側面の造りを確かめる切り替え。§8 の決めること 4。

### 1.2 範囲に入れない

- Codex 版の Workhome（保存データに外観が無い時に描く `"codex"`）。
- 後ろの作業場（rear works）。[opusTradeKit.ts](../../src/buildings/medieval/opusTradeKit.ts) で側面の軸組と `sideWindows` をすでに描いている。
- 住宅（[regionalHouses.ts](../../src/buildings/houses/regionalHouses.ts)）。4 面とも木骨・窓を描いている。
- メッシュあり CE（mesh-first）。Opus 版の町家は文化だけを渡して描いており（[landmarkIntegration.ts](../../src/city-editor/generators/landmarkIntegration.ts)）、隣家の判定の口がない。
- CG。

## 2. 今の実装

| 箇所 | 今の処理 |
| --- | --- |
| [opusWorkhome.ts](../../src/buildings/medieval/opusWorkhome.ts) `groundShell` | 1 階の左右は `stone-plinth` と `party-wall`。開口なし |
| 同 `upperStorey` | 上の階の左右は `party-wall`。木骨（`finish === "frame"`）の `framing` は前面と背面だけ |
| 同 `raiseStreetHouse` | 軒を通りに向けた家（`entranceFace: "eave"`）の左右の破風は `k.gable("x", …)` だけで、軸組の `gableFrame` は通りの破風にしか付けない。煙突は扉と反対側の界壁に沿って立つ |
| [workhomeExteriors.ts](../../src/city-editor/generators/vector/generation/workhomeExteriors.ts) `dressWorkhomes` | 生成時に外観（`OpusWorkhomeExterior`）を決めて保存する。**住宅を置く前に呼ぶ**ので、隣の住宅はまだ無い |
| [scene3d.ts](../../src/city-editor/renderers/vector/scene3d.ts) 施設の描画 | 保存した外観に、町の今の文化を重ねて描く（文化は表示だけの値）。外観ごとにモデルの定義を作り、objects レイヤーで描く |
| [placementModels.ts](../../src/buildings/placementModels.ts) `workhomeDefinition` | 仕様の鍵（`opusWorkhomeSpecKey`）ごとにモデルの定義をキャッシュする |

## 3. 判定

### 3.1 どこで判定するか

**3D 表示の時に、その時の隣家から判定する**（表示だけの値）。保存データには足さない。

- 町の文化を表示の時に重ねている今の方式と同じ形になる。
- 住宅を消す・施設を動かすなどの編集の後も、側面が今の隣家に合う。
- 保存データの形式も、検証（[validation/document.ts](../../src/city-editor/generators/vector/validation/document.ts)）も変えない。
- 生成時の `dressWorkhomes` は住宅より前に走るので、生成時に判定するには住宅の後にもう一度走らせる必要がある。表示時ならその必要がない。

側面の造りは、モデルの高さを変えない。保存した高さ（`building.heightMeters`）とモデルの高さの照合（`model-height-mismatch`）は今のまま通る。

### 3.2 隣家とするもの

- 住宅: 表示用の住宅（`surface.houses`）の床の形と高さ（`heightsMeters`）。
- 施設: ほかの施設の敷地（`site.outer`）と高さ（`building.heightMeters`／`display.heightMeters`）。
- 市壁・塔: 隣家としない（町家を市壁に寄せて建てる例はあるが、本書では扱わない）。

### 3.3 判定の方法

1. 町家の左右の側面を、モデルの局所座標で線分として取る（`x0`・`x1`、奥行き `z0`〜`z1`）。左右の反転（`mirror`）と向き（`facingDegrees`）を戻して地図の座標に置く。
2. 側面から外へ `TOUCH_METERS`（0.3 m、`dressWorkhomes` と同じ値）の帯に入る隣家を集める。
3. 隣家が覆う奥行きの割合と、隣家の高さを、側面ごとに求める。
4. 側面ごとに、次の 3 つの状態のどれかにする（`StreetHouseSide`）。

| 状態 | 条件（仮の値、§8 の決めること 2） | 描き方 |
| --- | --- | --- |
| `party` | 奥行きの 80% 以上を、町家の軒の高さ − 0.5 m 以上の隣家が覆う | 今の界壁のまま |
| `upper` | 奥行きの 80% 以上を覆うが、隣家が低い | 隣家の軒より上の階と破風だけ、見える造りにする |
| `open` | 覆う奥行きが 80% に届かない | 1 階から破風まで、見える造りにする |

`upper` の境は階の単位で丸める（1 階分だけ隣家より高ければ、上の階を見える造りにする）。モデルの数を増やしすぎないためである。

### 3.4 モデルの数

仕様の鍵に左右の状態を足す（`left`・`right` がそれぞれ `party`／`upper`／`open`）。同じ町の同じ外観でも、最大 9 通りのモデルになる。町の端や角地の町家は多くないので、増えるのは一部と見込む。S2 で、試験用の町のモデルの定義の数を、変更の前後で測る。

## 4. 描き方

側面を見える造りにする時は、仕上げ（`finish`）ごとに次を描く。開口と小物は High だけに描き、Low は主な材だけにする（今の前面と同じ分け方）。

| 仕上げ | 1 階・上の階 | 破風（`entranceFace: "eave"` の左右） | 窓 |
| --- | --- | --- | --- |
| `frame`（木骨） | `framing("z", …)` で柱・土台・桁。筋かいは前面より少なく、柱の間隔を広く（前面 1.15 m に対し 1.6 m 程度） | `gableFrame("x", …)` | 上の階に小窓 1 つ（奥行きの中ほど）。1 階は無し |
| `masonry`（石造・漆喰塗り） | 角に隅石。通りの面の `string-course` を側面にも回す | 笠石 | 上の階に小窓 1 つ |
| `boarding`（板張り） | 押縁（`board-batten`）を側面にも | 押縁 | 上の階に小窓 1 つ |

- 1 階の石の土台（`stone-plinth`）は今のまま側面にもある。
- 煙突は界壁の中に収め、見える側にあっても壁面には出さない。屋根の上の煙突だけが見える（§8 の決めること 3、2026-12-09 に変更）。
- 窓は界壁を切って開ける。開口を開けても内部は作らない（Opus 版の方針、[bv-workhome-facade-variation.md](bv-workhome-facade-variation.md) §1）。中は暗い面で塞ぐ。

## 5. MV

MV で単体で見る時は、両側とも隣家が無い。側面の造りを確かめられるよう、Trade Workhomes とギルド会館に「側面」の切り替え（`party`／`upper`／`open`、左右ともに同じ）を足す。既定は §8 の決めること 4。

## 6. 段階

| 段階 | 内容 |
| --- | --- |
| S1 | モデル: `OpusStreetHouseSpec` に左右の状態を足し、仕様の鍵に入れる。§4 の描き方。MV の切り替え |
| S2 | CE: 3D 表示で §3 の判定をし、外観に左右の状態を重ねて描く。判定の単体テスト。試験用の町でモデルの定義の数を測る |
| S3 | 確認: `burgage` と `compact` の町で、角地・区画の列の端・隣が低い家の町家を画像で確かめる |

## 7. 受入の条件

- 隣家に接して隠れる側面は、今と同じ（モデルの鍵も同じ）。
- 角地・列の端の町家は、見える側面に §4 の造りが付く。
- 隣家より高い町家は、隣家の軒より上の階と破風に §4 の造りが付く。
- 保存データの形式と、保存した高さの照合は変わらない。
- 住宅を消すと、次の表示で隣の町家の側面が見える造りに変わる。

## 8. 決めること

| # | 項目 | 決定（2026-12-05） |
| --- | --- | --- |
| 1 | ギルド会館も対象にするか | 対象にする |
| 2 | 判定の閾値 | 仮の値（覆う奥行き 80%、隣家の高さが軒 − 0.5 m 以上を `party`）で進め、S3 の画像で見直す |
| 3 | 見える側の煙突 | 壁から張り出した煙突として描く → 2026-12-09 に変更: 壁面に出さない。張り出し（区画の余白に収めるため 5〜30 cm）が建物から離れた管に見えたため。煙突は界壁の中に収め、屋根の上だけを描く |
| 4 | MV の既定 | `open`（単体で見て自然な姿）。切り替えで `party`・`upper` も見られる |
| 5 | 見える側面の窓 | 上の階に小窓 1 つ（奥行きの中ほど）。1 階は無し |

## 9. 次の作業

S3: メッシュなし CE の 3D で、角地・列の端・隣が低い町家の側面を画像で確かめ、§8 の 2 の閾値を見直す。

## 10. 実装の記録

### 10.1 S1（2026-12-05）

- 左右の状態は `StreetHouseSides`（`left`・`right` に、見え始める階の番号。0 が 1 階。無い側は界壁）とした。§3.3 の `party`／`upper`／`open` の 3 つではなく、隣家の高さに合わせて階の番号で持つ（3 階建てで 2 階建ての隣なら 2 から）。`OpusStreetHouseSpec`・`OpusWorkhomeSpec` の `sides` に置き、`normalizeStreetHouseSides` で整数の階に丸める。
- 仕様の鍵（`opusWorkhomeSpecKey`・`opusGuildHouseSpecKey`）は、両側が界壁の時は今と同じ文字列のまま。見える側がある時だけ `sides:L/R` を足す。
- 描き方は [opusWorkhome.ts](../../src/buildings/medieval/opusWorkhome.ts) の `exposedSides` にまとめ、`raiseStreetHouse` の最後で呼ぶ。Trade Workhome とギルド会館の両方がこれを通る。
  - 木骨: 見える階ごとに `framing("z", …)`（柱の間隔 1.6 m）。石の 1 階（`stoneGround`）は軸組を付けない。軒を通りに向けた家は、横の破風に `gableFrame("x", …)`。
  - 漆喰塗り（`masonry`）: 上の階の床の高さに `string-course`、High で角に隅石（`quoin`）。石の 1 階にも隅石。
  - 板張り: High で押縁（`board-batten`）を壁と破風に。
  - 窓: 見える最初の上の階に、奥行きの中ほどへ 0.6 × 0.75 m の小窓（`side-window`）1 つ。壁は切らず、暗い面と枠（High）で描く。
  - 煙突: 扉と反対側の側面が見える時、見える階の下から軒（破風の側は屋根の下）まで `chimney-breast` を立てる。張り出しは区画の余白まで（軒を通りに向けた家は 5 cm、破風を通りに向けた家は最大 30 cm）。→ 2026-12-09 に取りやめた（§8 の決めること 3）。
- 横に出る部材は外へ 4 cm（`SIDE_PROUD`）まで。軒を通りに向けた家の側面の余白（`VERGE` 5 cm）に収まる。モデルの高さは変わらない。
- MV: Trade Workhomes（Codex 版の外形の 13 件と shop-house 7 件）とギルド会館に「Side walls」の切り替え（`STREET_HOUSE_SIDES_FIELD`）を足した。既定は「Seen from the ground」（`OPEN_SIDES`）。Opus 版の variant の `create` も同じ既定にした。CE の敷地は `placementEnvelope` で決まるので変わらない。
- 保存データの検証（`isOpusWorkhomeExterior`・`isOpusGuildHouseExterior`）は `sides` を許さないまま。表示の時だけの値である。

### 10.2 S2（2026-12-05）

- [streetHouseSides.ts](../../src/city-editor/renderers/vector/streetHouseSides.ts):
  - `streetHouseSideNeighbours`: 表示用の住宅（軒の高さは `massing.eaveHeightMeters`、無ければ `heightsMeters`）と、施設の敷地（町家は `streetHouseStoreyTops` の最上階の壁の上端、ほかは保存した高さ）を隣家として集める。村（`villageProfile`）では判定しない。
  - `streetHouseSides`: 側面から外へ 0.15 m と 0.45 m の点を、奥行きに沿って 10 か所取る（角から 0.3 m を除く）。各点の隣家の軒の高さを求め、階の壁の上端 − 0.5 m 以上の点が 8 割に届かない最初の階を、見え始める階とする。
  - `placedStreetHouseSides`: 配置（位置・向き・外形）から判定する。
- [scene3d.ts](../../src/city-editor/renderers/vector/scene3d.ts): 施設を描く前に隣家を集め、町家の外観（`front`）に `sides` を重ねてモデルの定義を引く。
- [streetHouses.ts](../../src/buildings/medieval/streetHouses.ts) の `streetHouseStoreyTops`: 町家の各階の壁の上端。後ろの作業場は undefined。

### 10.3 計測（2026-12-05、S2 の後）

`workhomeExteriors3d.test.ts` と同じ試験用の町（種 `workhome-w3`、人口 4,000、`medieval-facilities`）で、Trade Workhome ごとの左右の判定を数えた（一時的なテストで測り、残していない）。

| 区画 | 町家 | 両側とも界壁 | 片側が見える | 両側が見える | うち上の階だけ見える側を含む |
| --- | ---: | ---: | ---: | ---: | ---: |
| `compact` | 120 | 2 | 16 | 102 | 3 |
| `burgage` | 149 | 38 | 36 | 75 | 19 |
| `burgage-dense` | 149 | 90 | 39 | 20 | 14 |

- `compact` は建物の間に隙間がある区画なので、ほぼ全部の側面が見える。
- `burgage` で両側が見える町家を調べると、幅 7.5 m の町家が 2 筆の区画にまたがり、隣家との間に 0.7〜9 m の隙間がある例だった。判定は正しい（実際に隙間がある）。

### 10.4 確かめたこと

- MV: Atlantic（木骨）と Mediterranean（漆喰塗り）の Tailor workhome で、側面の軸組・破風の軸組・小窓・隅石・煙突の張り出しを画像で確かめた（煙突の張り出しは §10.5 でやめた）。
- CE の 3D で、画像で見た確認はまだ（S3）。左右の向きは、3D の配置（`placementPose`、地図の y を −Z）から式で合わせ、単体テストで確かめた。

### 10.5 煙突の見直し（2026-12-09）

- 側面の煙突の張り出し（`chimney-breast`）をやめた。張り出しは区画の余白に収めるため 5〜30 cm しか取れず、木骨の壁の前に立つ煉瓦の帯が、建物から離れた管に見えた。
- 屋根の上の煙突（`chimneyStack`）は、位置を `hearthStack` で決める。軒を通りに向けた家（`ridge === "x"`）は横の破風の棟のすぐ後ろ（棟から 0.9 m 奥）に立て、棟より 0.5 m 上で終える。破風を通りに向けた家（`ridge === "z"`）は奥から 1.2 m の界壁の際のままとし、高さを「抜ける所の屋根面 + 1.0 m」（棟 + 0.5 m まで）とした。以前は軒に近い所から棟 + 0.5 m まで立ち、屋根から離れて見えていた。

### 10.6 提案のみ（依頼ではない）

- `burgage` で 2 筆にまたがる町家が区画の幅より狭く、隣家との間に大きな隙間が残る（§10.3）。区画の割り方か、町家の最大幅（`OPUS_WORKHOME_MAX_WIDTH` 7.7 m）の見直しの対象になりうる。
