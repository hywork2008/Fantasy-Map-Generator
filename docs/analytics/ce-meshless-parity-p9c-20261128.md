# メッシュなしCEの対応表に残った行の棚卸し（P9c）

日付: 2026-11-28
設計: [同等化のロードマップ](../plan/ce-meshless-feature-parity.md) のP9
対応表: [ce-meshless-parity.json](../plan/data/ce-meshless-parity.json)

P9a・P9bの後に、同等（`equivalent`）・対象外（`not-applicable`）以外の行を1行ずつ見直した。説明の古い行はコードと生成で確かめて状態を直し、残りは作る段階・合意した例外・他の行に従う行に分けた。

## 1. 状態を直した行（17行）

| 行 | 前 → 後 | 根拠 |
| --- | --- | --- |
| `config.coast` | missing → equivalent | 海岸3種は合成の記述子（`synthSite`）で旧CEと同じ海岸が入る。P5aで64件中61件、P9cで直線の海岸・海へ注ぐ川を各6 seedすべて生成できた。P0bの失敗（`gate-access`）は解消済み |
| `config.rivers` | partial → equivalent | 位置3種×形4種、1〜2本をすべて生成する（町を通る1本は自前の敷地、他は合成の記述子）。P9cで脇を通る川・2本・海へ注ぐ川を各6 seedすべて生成できた |
| `config.features.walls` | partial → equivalent | 「楕円だけ」は古い説明。形は`wallShape`（P4a）、重なりは`townWallRings`（P4b） |
| `wall-circuit` | partial → equivalent | 二重の市壁はP4bで生成する |
| `rivers`（生成） | partial → equivalent | 「合成の川1本」は古い説明。`config.rivers`と同じ |
| `bastioned-town` | converted-only → partial | P4cで単独起動の敷地に生成する。水が工事を横切る町とFMGの都市は残る |
| `objectMeshes` | missing → equivalent | `scene3d.ts`が荷役の荷・市の屋台・置いた物を`createTownObjects`で描いている |
| `buildingPattern` | partial → equivalent | `legacy`は旧CEのセルの街区の埋め方でセル固有 |
| `config.wall.envelope` | missing → not-applicable | 市壁の内側のセルの取り方（hull・notchFilled）でセル固有 |
| `config.wall.line` | missing → not-applicable | 市壁の線をセルの辺に沿わせるか直すかでセル固有。形は`wallShape`が持つ |
| `riverPlacement` | missing → not-applicable | 旧CEの1本の川を市壁から1〜3セル離す設定。町の脇の川は両方とも`config.rivers`の`beside` |
| `townWallDefensePolicy` | missing → not-applicable | 研究用の比較の設定で、画面からは設定しない |
| `castleStreetLinks`・`castleOutward` | missing → not-applicable | 旧CEの城の再試行がセルで失敗した後に自分で立てる旗。メッシュなしは城の敷地の再試行（`castleAvoid`）を持つ |
| `legacyCastles` | missing → not-applicable | 城の導入前のレシピを再生する時だけ使う |
| `groundSurfaceGeometry` | missing → not-applicable | 自然な起伏の地面と面は`projectTerrainGeometry`（P8b）が同じ間隔で沿わせる |
| `riverHydraulicMesh` | missing → not-applicable | 旧CEのセルの川の断面を水平にする部品。メッシュなしの川は起伏では回廊の水面（自然な起伏§6.2）、平坦では`createTownWaterParts` |

これで同等51、部分51、未対応10、対象外16（計128行）になった。`settingSupport.ts`の表も同じに直した。

## 2. 残った行の分け方

### 2.1 作る段階（提案）

| 段階 | 内容 | 行 |
| --- | --- | --- |
| P9d 都市の中心 | **FMGの都市と、合成の記述子を通る単独起動の敷地（海岸・川2本など）に都市の中心がない**。`seedVectorCivicCentre`は自前の敷地だけで呼ばれ、広場・教会・墓地・市・広場の水盤が作られない（`editorInput.ts`）。FMGの都市の`burg.plaza`・`burg.temple`も読まれない | `config.features.plaza`・`config.features.temple`・`plaza`・`temple`・`cemetery`・`market`・`burialProfile`、`wells-and-water`の水盤 |
| P9e 市壁の外の残り | 都市形態の町の市壁の外の戸数（予算）・核・開けた楔・旧郊外（P9bの残り）、市壁のない町の沿道と貧民街の帯、郊外の公園 | `suburban-landuse`・`shanty`・`config.features.shanty`・`parks`・`buildingHeightPolicy`（成長の圧力による高さ） |
| P9f 街道の商業 | `approachCommerce`：門ごとの荷で市の通り・商人の地区・門の地区を置く。門前の広場と商業の施設、通りの市 | `approachCommerce`・`gate-plaza-and-inn`・`economic-wards`・`market`（通り・港の市） |
| P9g 水辺の残り | 港の型・倉庫・岸の全長の岸壁、対岸の道と渡し船、水車・湧水の水盤、閉じた海側の市壁での港、渡し場の桟橋の3D。急な川の港は先送り（2026-11-28） | `harbor`・`ships`・`river-port-and-ferry`・`config.features.port`・`config.wall.coast`・`wells-and-water`・`pierMeshes`・`waterMeshes`・`facilityMeshes`（水車・倉庫） |
| P9h 防御の残り | 水が横切る稜堡式の町・FMGの稜堡式の町、城の関係・形・地盤の設定、単独の市壁の`walledAreaShare`、同心円の町割りの環が中心で切れる点、城の様式の操作、モットの橋と8の字の堀（P8jの残り） | `townFortification`・`bastioned-town`・`castle`・`moats`・`walledAreaShare`・`layout`・`castle-style` |
| P9i 施設の残り | 市壁のある町の大修道院（市壁の外）、修道院・組合会館のMVの模型、風車の標高の採点、人口に応じた施設の規則（旧CEの`landmarks`）、寺院・目印の構造物 | `monastery`・`guild-facilities`・`windmills-and-gallows`・`landmarks`・`population-facilities`・`facilityLayout`・`facility-panel`・`structureMeshes` |
| P9j 3Dと表示の残り | 起伏の上のMVの橋、森林の品質・地面のテクスチャ・起伏、月と緯度の操作、描画品質の操作、置く物のパレット、外観の気候と高さの操作、森林・生物群系の操作 | `bridgeMeshes`・`forestMeshes`・`treeSeason`・`render-quality-and-performance`・`object-placement`・`building-appearance-controls`・`forest-controls`・`biome-controls` |
| P9k 操作の残り | 生成段階のスライダー（城・港などの段）、自由な造成の台帳、市の範囲、船の配置、FMGから開く時の方式の選択 | `generation-stage-slider`・`freeform-ledger`・`market-area`・`ship-editing`・`fmg-handoff` |

### 2.2 合意した例外・先送り（作らない）

| 行 | 理由 |
| --- | --- |
| `rural-fields`・`farm-sheds-and-roadside-farms`・`farmMeshes` | 旧CEの農地は抜本的に作り直す予定（2026-11-10の判断） |
| `mode` | `fort`は不要、`terrain`は必要になった段階で作る（2026-11-28の判断） |
| `terrainField` | 崖が敷地を横切る町を先送り（2026-11-28） |
| `forestSettings` | 残りは農地のモード（農地の例外）とセルごとの上書き（セル固有）だけ |

### 2.3 他の行に従う行

`historicalPeriod`（時代別の生成）と`descriptor`（FMGの記述子のうち生成に使う部分）は、上の段階の行が閉じると閉じる。個別には作らない。

## 3. 気づいたこと

- 説明が古い行がほかにもある。`guild-facilities`と`facilityMeshes`は「皮なめし場は生成しない」としているが、皮なめしの並び（`tannersRow.ts`）と町の外の作業場（`edgeWorks.ts`・`ropewalks.ts`）は生成している。`monastery`の「FMGの都市は未対応」も、FMGの都市の敷地の大きさを決める処理が修道院を数えている（`editorInput.ts`）。どちらもP9iで生成と3Dを確かめてから直す。
- 合成の記述子の道路と枝道の対応（`fmg-branch:`）を、`vectorApproachBands`と`raiseVectorRibbonLand`の交通の読み取りは扱っていない（`fmg-road:`だけ）。枝道の交通は0として読まれる。P9bの成長の重みは両方を読む。P9eで直す。

## 4. 次

P9d（都市の中心）から始める。FMGの都市で教会と広場が無いのは、見た目の差がいちばん大きい。
