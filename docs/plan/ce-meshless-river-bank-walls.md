# メッシュなしCEの川岸の市壁（片岸の町の壁を川へ直角に下ろす）

日付: 2026-12-05
状態: R1〜R4を実装済み（未コミット）。R5（閉じた市壁のままにしている壁への適用）は設計中。§6は提案のみで未着手。
対象: CE（メッシュなし、FMG連携とBurg Editorのプレビュー）。
関連: [城の作り直し](ce-meshless-castle-overhaul.md)、[同等化のロードマップ](ce-meshless-feature-parity.md)、[二重市壁](ce-multi-ring-walls.md)、[内側から作る二重市壁](ce-inner-first-walls.md)

## 1. 問題

地図 `temp/000-debug/2026/12/04/Rivignivi_2026-12-05-06-07.fmg` の都市230 Abegunodu（town、人口3,188、市壁あり、川の港、川の左岸）で、次の2つが起きていた。

1. Burg Editorのプレビュー（`BurgCityPreview`）では市壁が川の中に立ち、CEのFMG連携では川を横切って対岸にも弧が残った。
2. どちらも、円い市壁が川に掛かっていた。水上にある壁の割合は、プレビューで18%、FMG連携で20%だった。

### 1.1 プレビューとFMG連携の違いの原因

- CEのページは、開く時の既定に施設の配置（`facilityLayout: "population"`）を持つ。FMG連携で読み込む時の `applyShare` は `buildingPattern` を `legacy` に戻すが、`facilityLayout` は戻さない。このため、FMG連携は medieval-facilities で生成する。
- プレビューは `facilityLayout` を持たず、`vectorUrbanMode()` が `medieval` を返していた。
- 施設の土地（`vectorFacilityLand`）の分だけ、medieval-facilities の方が敷地が大きい。大きい円は川を横切り、小さい円は川岸をかすめた。
- 壁の向きを決める探索（`pipeline.ts` の `attempts`）は、円い壁がどの向きでも川をかすめる時、検査の無い代わりの候補をそのまま採った。

### 1.2 円い市壁が川で不合理な理由

利用者の前提（2026-12-05）: 市壁を上から見て円いのは、建てる長さを最も短くするためである。片岸の町では、川と平行な向きで壁の直径を測り、その直径が最大の両端から川へ直角に真っ直ぐ壁を下ろす方が、円く閉じるより総延長が短い。中世のパリ（フィリップ2世の市壁）でも、川に向かう市壁は円く閉じず、川へ真っ直ぐ伸びる形に近い。

## 2. 利用者の決定（2026-12-05）

1. プレビューの建物の生成（Building generation）の既定を medieval-facilities にする。
2. 川に掛かる壁は縮める（広げない）。
3. 片岸の町の市壁は、川と平行な最大幅の両端から、川岸へ直角に真っ直ぐ下ろす。川沿いは開けたままにする。
4. 対岸に囲うべき建物が無ければ、対岸に市壁は作らず、郊外として扱う。
5. 壁の端は川岸の手前で止めず、水際にぴったり付けるか、川の中に基礎を建てて少しはみ出させる。手前で止めると、川沿いに回り込めて壁の意味が無い。

## 3. 実装済みの内容

### R1 プレビューの既定を medieval-facilities にする

- [BurgCityPreview.tsx](../../src/ui/components/BurgCityPreview.tsx) の設定に `facilityLayout: "population"` を足し、CEのFMG連携と同じ設定で生成する。

### R2 川岸で開く市壁（`riverBankWall`）

[riverBankWall.ts](../../src/city-editor/generators/vector/generation/riverBankWall.ts)

- `riverBankWall(ring, center, river, halfWall)`
  - 町の中心から最寄りの川岸の点へ向かう向き `n` と、それに直角な川の向き `u` を取る。
  - 閉じた輪郭（`ring`）の `u` 方向の両端（川と平行な最大幅の両端）を求め、川から遠い側の弧を残す。
  - 両端から最寄りの川岸の点へ真っ直ぐ壁を下ろす。最寄りの点へ向かうので、川岸と直角になる。
  - 開いた折れ線（閉じない壁）を返す。中心が川の中にある時、弧が川に入る時、脚が町の側へ戻る時は返さない。
- `riverBankWallScale(ringAt, center, domain, river, halfWall)`
  - 開いた壁は、最大幅と川の間の土地まで囲むので、円より広くなる。円い壁が囲んでいた乾いた土地を超えない大きさまで、輪郭の倍率を二分探索で下げる（下限0.5、上げない）。
  - 次の時は開かない（`undefined`）。輪郭が川に掛からない時。円の内側の乾いた土地のうち、中心の側でない土地（対岸）が10%（`FAR_BANK_SHARE`）を超える時。
- [pipeline.ts](../../src/city-editor/generators/vector/generation/pipeline.ts) の壁の生成で、海岸の壁を開く既存の処理（`opened`）と同じ所で使う。城を市壁に組み込む時（`integratedVectorCastleSite`）も、同じ形で開く。
- 次の壁には使わず、閉じた円のままにしている。稜堡式の壁（`bastioned`）、内側の市壁（`innerWall`）、町の堀（`townMoat`）、町の一部だけを囲う壁（`wallShare`）。R5で扱う。
- [suburbs.ts](../../src/city-editor/generators/vector/generation/suburbs.ts) の `clipVectorDomainToWall` で、海の無い町の開いた壁は、中心と川を隔てた乾いた土地を町の内側から外す。対岸は郊外になる。

### R3 壁の端を川の中に入れる

- 脚は最寄りの川岸の点を越えて、壁の厚さの半分＋1 m（`RIVER_FOOT_METERS`）だけ川に入る。ただし、その地点の川幅の1/4（`RIVER_FOOT_SHARE`）を超えない。

### R4 水中の壁の基礎

- [structureMassing.ts](../../src/city-editor/renderers/vector/structureMassing.ts) の `foundInWater`。
  - 平らな敷地で、水の上か水際1 m以内にある市壁の本体の底を、地面から3 m下げる（`WATER_FOUNDATION_METERS`）。川へ入る区間は1 m刻みで点を足し、川岸で底が下がるようにする。壁の上端（通路）は平らなまま。
  - 水に掛かる塔も同じ深さまで下ろす。
- 平らな敷地の水面は地面の1 m下（`WATER_Y = LAND_Y - 1`）にあり、底が地面のままの壁は水面の上に浮いて見えていた。

### 3.1 計測（同じ地図、medieval-facilities、川沿いの市壁のある町）

| 町 | 壁の長さ（前→後） | 水上の壁（前→後） | 住めなかった人口（前→後） |
|---|---|---|---|
| Abegunodu (230) | 961 m → 667 m | 20% → 0% | 926 → 189 |
| March (52、城あり) | 1,007 m → 760 m | 5% → 0% | 301 → 175 |
| Doton (25) | 1,465 m → 1,117 m | 17% → 0% | 0 → 0 |
| Felga (1) | 生成に失敗（`urban-footprint`）→ 1,341 m | — → 0% | 失敗 → 0 |

- 「水上の壁」は、壁の面のうち水の面と重なる割合で、R3の前に測った。R3の後は壁の端が意図して川に入る。
- 3Dで、壁の端が川に入り、足元が水中まで続くこと（R4）を確かめた。

### 3.2 テスト

- [riverBankWall.test.ts](../../src/city-editor/generators/vector/generation/riverBankWall.test.ts)（4件）: 直角に下ろす・端が川に入る・円より短い・縮める・対岸が広い時と川に届かない時は開かない。
- [structureMassing.test.ts](../../src/city-editor/renderers/vector/structureMassing.test.ts) に1件: 水中の壁の底が下がり、上端は平らなまま。

## 4. R5 閉じた市壁のままにしている壁への適用

利用者の判断（2026-12-05）: R2の対象外にした壁への適用は、今の作業の延長とする。それぞれ次の点を決めてから実装する。

### R5a 稜堡式の壁（`bastioned`）

- 今: 稜堡式は幾何学的な形を保つため、川岸で開かない。輪郭は稜堡の数（`vectorBastionCount`）と回転で決まる。
- 案: 川と平行な最大幅の両端に当たる稜堡（または幕壁の端）から、川岸へ直角に幕壁を下ろす。端は半稜堡（demi-bastion）で川に接する。
- 決めること:
  1. 端を半稜堡にするか、幕壁のまま川に入れるか。
  2. 稜堡の上の道（`curtainGates`）と稜堡の用地（`reserveVectorBastions`）を、開いた折れ線でどう作るか。

### R5b 町の堀（`townMoat`）

- 今: 堀は閉じた壁の周回（circuit）に沿って作るため、堀がある時は川岸で開かない。
- 案: 堀は開いた壁の外側に沿い、両端で川に注ぐ（川の水を引く）。
- 決めること:
  1. 堀の端が川とつながる所の橋・水門の扱い。
  2. 堀を作れない時の扱い（今の `town-moat-unplaced` の診断を出して壁だけにするか）。

### R5c 内側の市壁（`innerWall`）

- 今: 内側の市壁は外壁の周回を親にするため（`setWallCircuit`）、外壁を開けない。
- 案: 外壁と内壁を両方とも川岸で開き、入れ子の形にする。
- 決めること:
  1. 開いた壁を親とする周回の作り方（今は閉じた壁にしか周回が無い）。
  2. 内壁を壊した後の大通り（`razed`）と、内側から作る順（`inner-first`）でも同じ形にするか。

### R5d 町の一部だけを囲う壁（`wallShare`）

- 今: 壁が囲まない外の住宅地の線（`wallTown`）を円で作るため、開かない。
- 案: 壁と、町全体を囲む線の両方を川岸で開く。
- 決めること: 外の住宅地の線を開いた形にした時の、町の土地の切り取り（`clipVectorDomainToWall` の `outskirts`）。

### R5の進め方

1. R5a〜R5dの「決めること」を利用者に確かめる。
2. 実装の順は、決めることが確かめられたものから進める。
3. それぞれ、同じ地図の川沿いの町で、壁の長さ・水上の壁・住めなかった人口を§3.1と同じ方法で測る。

## 5. 未確定の値

| 値 | 今の値 | 根拠 |
|---|---|---|
| 対岸を囲う割合の下限（`FAR_BANK_SHARE`） | 10% | 合成した町で川が中を通る時、対岸は25〜30%。Abegunoduの対岸は約1%。史料の根拠は無い |
| 壁の端が川に入る長さ（`RIVER_FOOT_METERS`） | 壁の厚さの半分＋1 m | 目で見て決めた値 |
| 川幅のうち壁の端が入る上限（`RIVER_FOOT_SHARE`） | 1/4 | 対岸まで届かないための余裕 |
| 水中の基礎の深さ（`WATER_FOUNDATION_METERS`） | 3 m | 平らな敷地の水面（地面の1 m下）より十分に深い値 |
| 縮める倍率の下限（`MIN_RIVER_BANK_SCALE`） | 0.5 | 計算の打ち切り |

- 起伏のある敷地（`standOnRelief`）の水中の基礎は、まだ確かめていない。

## 6. 提案のみ（利用者の要求ではない、未着手）

次の2つはこの作業の中でClaudeが挙げた案で、利用者は要求していない。利用者が求めるまで実装しない。

1. 対岸の橋のたもとの郊外: R2で対岸を町の内側から外したが、橋で渡った先に家並みを作る処理は無い。
2. 両岸に広がる町の壁: 川が町の中を通る町（対岸が10%超）は、今も両岸を囲む円い壁のままである。パリのように、岸ごとに半円の壁を川へ直角に下ろす形にできる。

## 7. 次の作業

R5の「決めること」（§4）を利用者に確かめる。
