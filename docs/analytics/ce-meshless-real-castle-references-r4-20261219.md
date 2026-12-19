# 実在の城の参照 R4: 城壁の外の地面を生成した砦と比べる（2026-12-19）

- 設計書: [ce-meshless-real-castle-references.md](../plan/ce-meshless-real-castle-references.md) §7・§8 の R4
- 比べる指標の元: [ce-meshless-fort-castle-scarp.md](../plan/ce-meshless-fort-castle-scarp.md) §4・§9（切岸の監査）
- 全量:
  - 実在の城: [ce-meshless-real-castle-references-r4-20261219.json](./ce-meshless-real-castle-references-r4-20261219.json)（11 KB、SHA-256 `5f1d2c6972a06b636166de83164ce73f1dab94db14db737ab0e62f53596a509f`）
  - 生成した砦: [ce-meshless-real-castle-references-r4-20261219-forts.json](./ce-meshless-real-castle-references-r4-20261219-forts.json)（132 KB、SHA-256 `3274410d911175bda094d875f337ab1617136c43b5089a007bdc1c2d52d8a883`）
- 生成は変えていない。

```sh
# 実在の城（焼いた参照の城の保存データを読む）
CE_CASTLE_REF_OUT=docs/analytics/ce-meshless-real-castle-references-r4-20261219.json \
  npx vitest run src/city-editor/data/references/castles/referenceAudit.cli.test.ts
# 生成した砦（立地の型 12 種 × 比高 3 段階 × seed 4 本）
CE_FORT_SCARP_SEEDS=4 \
CE_FORT_SCARP_LANDFORMS=spur-fort,summit-crag,ridge-crest,mountain-pass,river-bend,escarpment-edge,coastal-headland,lowland-moated,crag-and-tail,cuesta-crest,mesa,pinnacle \
CE_FORT_SCARP_OUT=docs/analytics/ce-meshless-real-castle-references-r4-20261219-forts.json \
  npx vitest run src/city-editor/generators/vector/validation/fortCastleScarpAudit.cli.test.ts
```

## 1. 測り方

- 城壁の外の地面の指標は、切岸の監査と同じ関数 `curtainMetrics`（`fortCurtainMetrics.ts`）で測る。R4 で監査から切り出した。
  - 城壁の線を 4 m おきに読む。足元は線から 2 m 内側の地面。
  - 城門から 12 m 以内の点、外 10 m が水の点、外 10 m が城壁の内側に戻る点は数えない。
  - `flatBermShare`: 外 10 m の地面が足元より 3 m 以上低くない点の割合（平らな犬走り）
  - `higherOutsideShare`: 外 10 m の地面が足元より 0.5 m 以上高い点の割合
  - `dropAt10/20/40`: 足元 − 外 10・20・40 m の地面（中央値）
  - `scarpDistance`: 外へ最初の 35° 以上の崖（または水際）までの距離（中央値と 90 パーセンタイル。200 m で打ち切り）
  - `cliffBeyond20Share`: 崖まで 20 m を超える点の割合
- 実在の城は、焼いた参照の城のうち、手でなぞった城壁を持つ13か所の壁の環すべて（23本）を測った。
  - 壁の無い参照の城（ブルタング・カルザン城・フランスの宮殿3つ・セビーリャのアルカサル・ノイシュヴァンシュタイン城）は測らない。
  - 城門は、その壁にある門の点をすべて除く。登城路は描いていないので、登城路の指標（`wayUp`）は測らない。
- 生成した砦は、切岸の監査（K3 の後の今の生成）で 144 枚を作った。監査に、測る立地の型を選べる環境変数 `CE_FORT_SCARP_LANDFORMS` を足し、既定の10種に無い `mountain-pass`・`lowland-moated` も測った。
  - 生成エラー 1 枚: `scarp-river-bend-mountain-1`（`geometry:fmg-road:3:2:width-fold`）。K3 でも同じ seed で起きている。
- 実在の城の「比高」の欄は、参照の城の地形の要約（`terrainSummary.reliefClass`。図枠の中の高低差で決まる）で、砦の比高の段階（`fortRelief`）とは決め方が違う。

## 2. 実在の城（壁の環ごと）

| 城 | 壁 | 立地の型 | 比高 | 長さ (m) | 犬走り | 外が高い | 落差 10 / 20 / 40 m | 崖まで（P90） | 崖まで 20 m 超 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `gaillard` | `middle-bailey` | `escarpment-edge` | mountain | 286 | 11% | 0% | 6 / 10.9 / 17 | 7（76） | 30% |
| `gaillard` | `outer-bailey` | `escarpment-edge` | mountain | 201 | 36% | 21% | 4.4 / 3.2 / 10.7 | 17（72） | 40% |
| `gaillard` | `inner-bailey`（内） | `escarpment-edge` | mountain | 148 | 12% | 0% | 7.5 / 10.5 / 21.8 | 1（20） | 9% |
| `queribus` | `enceinte` | `pinnacle` | mountain | 126 | 27% | 12% | 4.8 / 12.2 / 26.7 | 10（41） | 15% |
| `peyrepertuse` | `enceinte` | `ridge-crest` | mountain | 541 | 6% | 2% | 16.5 / 22.9 / 34.6 | 1（8） | 2% |
| `edinburgh` | `enceinte` | `crag-and-tail` | upland | 623 | 3% | 0% | 11.2 / 24.3 / 40.8 | 2（10） | 3% |
| `bellinzona` | `castelgrande` | `mountain-pass` | mountain | 412 | 29% | 0% | 5.4 / 9.4 / 19.1 | 6（28） | 30% |
| `corfe` | `enceinte` | `ridge-crest` | upland | 449 | 48% | 5% | 3.4 / 9 / 17.2 | 23（200） | 53% |
| `bamburgh` | `enceinte` | `coastal-headland` | hill | 762 | 48% | 2% | 3.2 / 5.1 / 11.6 | 36（200） | 57% |
| `harlech` | `outer-ward` | `coastal-headland` | mountain | 261 | 5% | 0% | 6.5 / 8.3 / 14.4 | 1（68） | 29% |
| `harlech` | `inner-ward`（内） | `coastal-headland` | mountain | 201 | 14% | 0% | 5.1 / 9 / 11.4 | 6（45） | 19% |
| `bodiam` | `curtain` | `lowland-moated` | hill | 178 | — | — | — | — | — |
| `beeston` | `outer-bailey` | `cuesta-crest` | mountain | 831 | 49% | 14% | 3.1 / 7.6 / 16.4 | 13（200） | 39% |
| `beeston` | `inner-ward` | `cuesta-crest` | mountain | 233 | 23% | 21% | 12.4 / 29.8 / 46.3 | 1（88） | 21% |
| `conwy` | `town-walls` | `coastal-headland` | upland | 1273 | 79% | 6% | 0.8 / 1.9 / 3 | 64（200） | 63% |
| `conwy` | `castle` | `coastal-headland` | upland | 235 | 14% | 0% | 8.3 / 11.2 / 15.6 | 2（88） | 15% |
| `hohenzollern` | `enceinte` | `pinnacle` | mountain | 437 | 6% | 0% | 13.4 / 21.9 / 34.1 | 1（9） | 8% |
| `hohenwerfen` | `outer-ward` | `mountain-pass` | mountain | 510 | 0% | 0% | 9.6 / 19.5 / 43 | 1（5） | 1% |
| `hohenwerfen` | `inner-castle`（内） | `mountain-pass` | mountain | 231 | 7% | 0% | 9.8 / 19.2 / 39.7 | 4（8） | 0% |
| `bojnice` | `outer-ward` | `summit-crag` | upland | 521 | 100% | 91% | −4 / −5.1 / −6 | 200（200） | 93% |
| `bojnice` | `castle`（内） | `summit-crag` | upland | 337 | 19% | 11% | 7.1 / 3.9 / −1.3 | 2（200） | 30% |
| `bled` | `enceinte` | `escarpment-edge` | mountain | 230 | 21% | 0% | 10.9 / 32.8 / 48.4 | 1（12） | 0% |
| `alhambra` | `enceinte` | `ridge-crest` | mountain | 1630 | 25% | 8% | 5.5 / 8.8 / 17.5 | 10（200） | 38% |

- （内）は、ほかの壁の環の中の郭（`parentCircuitId` を持つ）。ビーストン城の `inner-ward` は、なぞった時に親を付けていないので、外の環として数えた。
- `bodiam` は、城壁の外 10 m がすべて水堀なので、測る点が無い。
- 次の2本は、比べる目標から除いた。
  - `conwy` の `town-walls`: 町の城壁で、城の城壁ではない。平らな町の中を通るので、犬走りが 79% になる。
  - `bojnice` の `outer-ward`: 外 10 m の地面が 91% で足元より高い。なぞった線が、外郭の壁でなく窪んだ所（空堀の底か、外郭の庭の低い縁）を通っている疑いがある。R4 では直さず、なぞり直すかを後で決める。

## 3. 立地の型ごとの比べ（外の壁の環の中央値）

実在の城は、除いた2本と `bodiam` と（内）を除く外の壁の環16本。生成した砦は、その型の 11〜12 枚の中央値。

| 立地の型 | 実在（本数） | 犬走り 実在 / 砦 | 外が高い 実在 / 砦 | 落差 10 / 20 / 40 m 実在 | 同 砦 | 崖まで 実在 / 砦 | 崖まで 20 m 超 実在 / 砦 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `coastal-headland` | 3 | 14% / 0% | 0% / 0% | 6.5 / 8.3 / 14.4 | 15.4 / 2.3 / 5.1 | 2 / 4 m | 29% / 1% |
| `crag-and-tail` | 1 | 3% / 0% | 0% / 0% | 11.2 / 24.3 / 40.8 | 9.7 / 15.5 / 26.1 | 2 / 4 m | 3% / 2% |
| `cuesta-crest` | 2 | 36% / 0% | 18% / 0% | 7.8 / 18.7 / 31.4 | 17.5 / 4.1 / 7.5 | 7 / 4 m | 30% / 1% |
| `escarpment-edge` | 3 | 21% / 0% | 0% / 0% | 6 / 10.9 / 17 | 10 / 14.8 / 22.3 | 7 / 4 m | 30% / 2% |
| `mountain-pass` | 2 | 14% / 0% | 0% / 0% | 7.5 / 14.5 / 31.1 | 10 / 10.5 / 21.2 | 3.5 / 4 m | 15% / 1% |
| `pinnacle` | 2 | 16% / 0% | 6% / 0% | 9.1 / 17.1 / 30.4 | 9.4 / 17 / 69 | 5.5 / 4 m | 12% / 0% |
| `ridge-crest` | 3 | 25% / 0% | 5% / 0% | 5.5 / 9 / 17.5 | 9.4 / 17 / 30.2 | 10 / 4 m | 38% / 0% |
| 全体 | 16 | 22% / 0% | 1% / 0% | 6.3 / 11.1 / 18.3 | 9.4 / 10.7 / 22.2 | 4 / 4 m | 25% / 0% |

- 生成した砦の `spur-fort`・`summit-crag`・`river-bend`・`mesa`・`lowland-moated` は、比べる実在の城が無い（ボイニツェ城の外郭は除いた。ボディアム城は測る点が無い）。値は全量の JSON にある。

## 4. 分かったこと

1. **生成した砦は、実在の城より一様に急である。** 切岸（K3）の後の砦は、144 枚の全体で、犬走りが 0〜6%、崖までの距離が 3〜6 m、崖まで 20 m を超える点が 0〜22%（中央値 0%）。実在の城は、犬走りが 0〜49%（中央値 22%）、崖までの距離の中央値が 1〜36 m、崖まで 20 m を超える点が 0〜57%（中央値 25%）。
2. **実在の城は、城壁の一部が崖の縁、残りが緩い斜面である。** 崖までの距離の中央値は 1〜10 m の城が多い一方、90 パーセンタイルが 200 m（崖が無い）の城が多い（コーフ城・バンバラ城・ビーストン城・アルハンブラ宮殿）。崖の側と、城門や町へ続く緩い側がある。生成した砦は全周が崖の縁になる。
3. **切岸の設計書 §4 の基準は、実在の城の急な側に当たる。** 基準（比高 hill は犬走り 20% 以下・崖まで 10 m 以下、upland・mountain は 10% 以下・8 m 以下、どれも崖まで 20 m 超が 10% 以下）を3つとも満たす実在の外の壁は、16本のうち4本（ペイルペルテューズ城・エディンバラ城・ホーエンツォレルン城・ホーエンヴェルフェン城の外郭）だけだった。どれも岩の頂や尾根の上の城である。残りの12本は、少なくとも1つで基準より緩い。生成した砦は、全部の型で基準を満たし、この4本と同じ急な側にそろっている。
4. **外 10 m と外 20 m の落差の並びが、生成した砦では逆になる型がある。** `coastal-headland`（15.4 → 2.3 m）・`cuesta-crest`（17.5 → 4.1 m）は、外 20 m の地面が外 10 m より高い（切岸の下に堀切か段の床が来るためと考えられる。確かめていない）。実在の外の壁では、16本のうち15本で外へ行くほど落差が大きくなる（例外はガイヤール城の外郭で、外 20 m に堀の対岸の高まりがあるためと考えられる。内の郭ではボイニツェ城の城の環も逆）。
5. **落差の大きさは、実在の城と生成した砦で近い。** 外 10 m の落差の中央値は、実在 6.3 m、砦 9.4 m。外 40 m は、実在 18.3 m、砦 22.2 m（`pinnacle` の砦は 69 m と大きい）。

## 5. 生成の目標の幅（案）

実在の外の壁16本の値から、立地の型を通した目標の幅を次のように置く。型ごとの本数が1〜3本と少ないので、型ごとの幅はまだ決めない。

| 指標 | 実在の城（16本） | 生成の目標の幅（案） | 今の砦（144 枚の中央値） |
| --- | --- | --- | --- |
| 犬走り `flatBermShare` | 0〜49%、中央値 22% | 5〜40% | 0% |
| 外が高い `higherOutsideShare` | 0〜21%、中央値 1% | 0〜10% | 0% |
| 崖まで `scarpDistance`（中央値） | 1〜36 m、中央値 4 m | 1〜15 m | 4 m |
| 崖まで 20 m 超 `cliffBeyond20Share` | 0〜57%、中央値 25% | 5〜45% | 0% |
| 落差 10 m `dropAt10` | 3.1〜16.5 m、中央値 6.3 m | 3〜15 m | 9.4 m |
| 落差の並び | 10 m ≤ 20 m ≤ 40 m（16本中15本） | 外へ行くほど大きい | 型により逆 |

- この幅は、切岸の設計書 §4 の基準（犬走りと崖まで 20 m 超の上限）より緩い側を含む。基準を緩めるか、城壁の一部（城門の側・町の側）だけを緩い斜面にするかは、切岸の設計書で決める。
- R4 は測るだけで、生成は変えていない。

## 6. 残った事柄

- ボイニツェ城の外郭の線のなぞり直し（§2）。
- 型ごとの幅を決めるには、型ごとの実在の城が足りない（1〜3本）。
- 登城路の指標（`wayUp`）は、参照の城に登城路を描いていないので測っていない。
