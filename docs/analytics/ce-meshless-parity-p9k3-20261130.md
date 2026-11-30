# メッシュなしCEの自由な造成の台帳と目印の道具（P9k-3）

日付: 2026-11-30
設計: [同等化のロードマップ](../plan/ce-meshless-feature-parity.md) のP9、[P9k-1の記録](ce-meshless-parity-p9k1-20261130.md)（P9kの分け方）、[P9i-5の記録](ce-meshless-parity-p9i5-20261130.md)（目印の道具をP9kへ移した経緯）
対応表: [ce-meshless-parity.json](../plan/data/ce-meshless-parity.json)

## 1. 範囲

| 行 | 旧CE | 前の状態 | 今の状態 |
| --- | --- | --- | --- |
| `freeform-ledger` | 台帳の道具（`ledgerTool`・`commitLedger`：川と土地利用を描く） | 部分（造成と平場のみ） | 同等 |
| `landmarks` | 目印の道具（`placeLandmark`・`transformPlacedLandmark`） | 部分 | 同等 |
| `structureMeshes` | 置いた目印の資産の量塊 | 部分 | 同等 |

## 2. 自由な造成の台帳（`generators/vector/editing/ledger.ts`、`components/vector/VectorLedgerPanel.ts`）

- 台帳は手で造成した地面（Freeformの敷地を読み込んだ時、または地形の設定を適用した時の`environment.terrain`）に描く。旧CEが台帳をFreeformの都市だけで使えるのと同じである。生成した都市の自然な起伏には台帳が無い（断って理由を示す）。
- 川：旧CEと同じ条件（幅1〜80 m、長さ4 m以上、地図の内側、平場に掛けない）。加えて家・建物・市壁にも掛けない。
  - 川床は旧CEの`descendingBed`と同じく、地面より深さ（幅の1/10、最小1.4 m）だけ下げ、下流へ下げる。岸は6 mの斜面。
  - 横切る道には、Freeformの読み込みと同じ橋の規則（`adoptFreeformBridges`、川と直角、時代の斜角の上限）で橋を架ける。架けられない時は川を断る（旧CEの`riverCrossing`と同じ扱い）。
- 土地利用：公園・畑・森の多角形（4 m²以上、地図の内側）。
- どちらも台帳（`terrain.rivers`・`terrain.zones`）に入り、Freeformの読み込みと同じidの道・領域として描く。一覧から取り除ける（川は橋ごと）。保持した元のFreeform文書は変えない。
- 地図をクリックして点を足し、「描き終える」で確定する。

## 3. 目印の道具（`generators/vector/editing/landmarks.ts`、`generators/vector/placedLandmarks.ts`、`components/vector/VectorLandmarkPanel.ts`）

- 同梱の図式（パンテオン・サン・ヴィターレ・シャルトル）か、読み込んだ目印の資産（旧CEの`validateLandmarks`で確かめる）を選び、位置（地図で指定または数値）と回転で置く。
- 旧CEと同じ条件：
  - 最小の敷地が地図の内側にある。
  - 敷地に道・川・市壁・水・家・建物・他の目印・区画が掛からない。
  - 必須の入口ごとに、前方80 m以内の道へ、入口の幅の道を通せる。その道は市壁・水・家・建物を横切らない。
- 目印は配置（`display.kind = "landmark"`、外形は資産の平面）として置き、入口の道は道路の道として既存の道に接続する。資産と置いた変換は`environment.placedLandmarks`に保存する（資産は文書に写すので、オフラインでも描ける）。
- 動かす・回すは、旧CEの`transformPlacedLandmark`と同じく、同じidで置き直す（敷地と入口を確かめ直す）。取り除くと入口の道も消える。資産は残る。
- 2Dでは外形の上に資産の図式（`renderNormalizedLandmarkSvg`）を描く。3Dでは旧CEの目印の量塊（屋根、宗教建築なら最大の部分に尖塔）で描く（`landmarkAssetStructures`を旧CEと共有）。起伏の上では最も高い地面に水平に立て、基礎を付ける。BVの模型を持つ資産はその模型で描く。
- 周りの生成済みの町は作り直さない（`commitVectorBeside`）。

## 4. 旧CEとの違い

- 旧CEの道具は地図上でカーソルに追従する下見を出す。メッシュなしでは位置を指定してから置き、断った理由を文で示す。
- 旧CEは道の他に小路（lane）にも入口を付けられる。メッシュなしの生成した街区の小路は`paths`に無いため、入口は道（道路の道）に付ける。

## 5. 対応表

- `freeform-ledger`・`landmarks`・`structureMeshes`を同等にした。
- 集計は同等81、部分27、未対応4、対象外16になった。

## 6. テスト

- `ledgerLandmarks.test.ts`を足した（Freeformの敷地、東西の道1本）。
  - 道を直角に横切る川に橋が1つ架かり、川床が地面より下で下流へ下がり、保存の往復と元のFreeform文書が保たれる。
  - 斜めに横切る川（橋の規則に合わない）と平場を横切る川を断る。川を橋ごと取り除ける。
  - 森を描いて取り除ける。小さすぎる・地図の外の土地利用、台帳の無い文書を断る。
  - サン・ヴィターレを道の30 m南に置くと、入口の道が道に接続し、3Dの量塊になる。道の上・他の目印の上・入口が道に背を向ける位置を断る。動かして取り除ける。
- 次のテストを実行し、197件すべて成功した（2件はもとからskip）。
  - `generators/vector/editing`・`terrain.test.ts`・`features.test.ts`
  - `components/vector`・`renderers/vector`・`services/io/vector`・`src/i18n`
- `tsc`はエラーなし、`npm run lint`は違反なし。
- ブラウザーでメッシュなしの編集器にFreeformの敷地（400 m、東西の道1本）を読み込み、確かめた。
  - 台帳で道を横切る川を描くと橋が1つ架かり、森を描けた。
  - サン・ヴィターレを道の南に置くと入口の道と図式が描かれ、水に掛かる位置は「敷地が水に掛かっています」で断られた。
  - 3Dで目印が旧CEの量塊（寄棟の屋根）で描かれた。

## 7. 次

P9kはこれで区切りとした。対応表に残る部分・未対応の行（同等81、部分27、未対応4）の扱いを決める。
