# MV モデルを Blender で作り直す

## 1. 目的

CE の 3D で多く描かれる MV（Model Viewer）のモデルから順に、Blender の `bpy` スクリプトで作り直す。順番は `npm run mv:rank`（[docs/tools/mv-model-ranking.md](../tools/mv-model-ranking.md)、レポートは [docs/analytics/mv-model-ranking.md](../analytics/mv-model-ranking.md)）で決める。市壁は [town-wall-period-variants.md](town-wall-period-variants.md) の別の仕組みで進めているので、ここでは扱わない。

## 2. 作り方

| 物 | 置き場・内容 |
| --- | --- |
| Blender のスクリプト | `assets-src/models/`。`build.py` が入口で、`common.py` は版の確認・場面の初期化・AO の焼き付け・書き出し。モデルごとに1ファイル（墓標は `grave_marker.py`） |
| 書き出した物 | `src/buildings/blender/models/<モデル>.json`。三角形ごとの頂点の位置・法線・色（線形）を並べた配列と、Blender の版・乱数の種・三角形の数・外形 |
| 読み込み | `src/buildings/blender/blenderModel.ts` の `blenderModelMeshes`。JSON をソースから `import` し、頂点の色の `MeshLambertMaterial` 1つで描く |
| MV と CE への登録 | 元のモデルのファイルで、同じファミリーに作製 AI と edition `blender` のバリアントを足し、`src/city3d/adoption.ts` の `CE_ADOPTION` で CE の採用を切り替える |

- Mac で `blender --background --factory-startup --python assets-src/models/build.py -- <モデル>` を流す。Claude Desktop からは、プラグインの `execute_blender_code` から同じコマンドを `subprocess` で流す（開いている Blender の場面は城壁の作業が使うので触らない）。
- 小さくて数の多い物（墓標は 48 都市で 5,026 個）は、glTF と KTX2 ではなく頂点の色にする。テクスチャを読み込むまで待たずに MV・CE・テスト・`mv:rank` のどれでも同じ物が描け、CE の広場と墓地の描き方（`openSpaceMeshes.ts`）が UV を捨てて頂点の色だけを残す作りにもそのまま合う。陰影（AO）は Blender の中で、モデル自身と地面（高さ 0）に向けて決まった 96 本の光線を角ごとに飛ばして求め（`mathutils.bvhtree`）、風化と合わせて頂点の色にする。Cycles の焼き付けは、面の角の並びが実行ごとに変わると値も変わったので使わない。三角形への分割は形で決まる方法（`BEAUTY`）にし、書き出しで三角形を並べ直すので、同じスクリプトからは同じファイルができる（3回の SHA-256 が一致）。
- 大きな建物でテクスチャの凹凸が要る時は、市壁と同じ glTF・KTX2 の作りを使う。その時は読み込みを待つ間の描き方と描き直しを、市壁の `fortificationAssets.ts` に倣って決める。
- 作製 AI は実際に作ったモデルの名前にし（AGENTS.md）、他の AI の形を参照しない。形は史料から決め、スクリプトの冒頭に書く。

## 3. 墓標（`medieval.plain-stone-grave-marker`、2026-12-10）

`mv:rank` の3位（樹木を除く全体の 11.0%、48 都市すべてに出る、形は1つ）。

- 形: 17世紀に石の墓標が広まる前の墓は土を盛っただけのものが多く、初期の墓標は小さく厚い板石で、頭は丸か肩付き、墓の反対の端に低い足石を立てることが多かった。これに従い、頭石（幅 0.6 m・高さ 0.9 m・厚さ 0.11 m、肩付きの丸頭、少し後ろへ傾く）、足石（幅 0.26 m・高さ 0.25 m）、芝の生えた低い土盛り（0.68 × 1.2 m、高さ 0.13 m）を1つのモデルにした。頭石は頭の側（-Z）、足石は足の側（+Z）。
- 色: 石灰岩・砂岩の灰黄色に、雨だれの筋、上の方の地衣類（黄緑と橙）、根元の泥はね、AO を掛けた。土盛りは芝と枯れ草と土の斑。
- 数値: 808 三角形（頭石 552・足石 112・土盛り 144）、外形 0.68 × 1.35 × 0.90 m、JSON 約 140 KB。CE は墓の区画（0.8 × 1.3 m）に合わせて伸ばすので、伸び率は横 1.18・縦 0.96。
- 登録: バリアント `medieval.plain-stone-grave-marker@default#claude-opus-5.5~blender`（MV の Quality「Blender」）。CE の採用を Codex の `default` から切り替えた。Codex の `low`・`high`・`default` は MV に残る。
- 確認: `blenderGraveMarker.test.ts`（登録と採用、接地と外形、頂点の色、墓地での描画）、`graveAndTextileDetails.test.ts` の CE の採用の期待を更新。MV と、メッシュなしの CE の中世後期の町の墓地で表示を確かめた。

## 4. 残した物・次の候補

- 墓標は全部同じ形で並ぶ。傾きや大きさの違いは、墓地の配置（`openSpaceSites.ts`）でインスタンスごとに少し変えるか、形を数種類作るかを別に決める。
- 古典古代の町でも中世の墓標が描かれる（レポートの「時代別の数」）。時代ごとの墓の形は別の課題。
- 次の候補はレポートの固定形状の上位: 井戸（`well.medieval`）、工房（`medieval.trade-workshop.*`、19種）、醸造所（`medieval.ale-brewhouse`）。住宅（`house.regional`・`house.polygon`）と町家（`medieval.trade-workhome.*`）は区画ごとに形が変わるので、部品のキットにする作り方を先に決める。
- 屋根付きの墓地の門（`medieval.lych-gate`）を作る時は、史料で形を調べ、通路を塞がないようにする（今のモデルは中央に台、左右に長椅子があり通れない）。
