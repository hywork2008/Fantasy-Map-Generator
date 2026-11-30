# FMGの全都市をCE meshlessで生成した成否と所要時間（2026-11-30）

FMGから開くCEの標準を meshless にした（P9k-1）ことを受け、新しい地図の全都市を `ce:perf`（既定 `--engine meshless`）で生成し、生成できない都市の原因をCE・FMGで直した記録。

## 入力

| 地図 | 作り方 | 都市 |
| --- | --- | --- |
| world-20261130.fmg | `npm run fmg:small -- <dir> --scope world --start-seed 20261130 --require burg,river-burg,road,sea-port --local-storage {"initialSettlementPattern":"standard"}` | 610（港121・河川沿い159） |
| province-20261130.fmg | 同じ、`--scope province` | 6 |

計測: `npm run ce:perf -- <map.fmg> <out.jsonl> --warm --warmup 1 --jobs 6`（Apple M4, Node v24.22.3）。集計: `npm run ce:perf:query -- <out.jsonl> failures` / `meshless`。

## 結果

| | 修正前 (r0) | 修正後 (final) |
| --- | --- | --- |
| world 生成成功 | 432 / 610（70.8%） | **607 / 610（99.5%）** |
| province 生成成功 | 5 / 6 | **6 / 6** |
| 生成時間（成功都市） 中央値 / p95 / 最大 | 93 / 1768 / 3462 ms | 170 / 1659 / 11467 ms |

修正後の中央値が上がったのは、修正前に失敗していた都市（河川・港・市壁を持つ比較的大きな都市が多い）が成功側に入ったため。修正前から成功していた432都市は、同じFMG入力に対して出力（文書のSHA-256）が修正前と一致することを確かめた（CE側の変更が既存の成功都市を変えないこと）。FMG側の修正で descriptor が変わった都市（610中199）は出力が変わる。

### 失敗の原因と修正

| 件数 (r0) | 原因 | 修正 |
| --- | --- | --- |
| 78 | `input: short-path` — 河川・道路の折れ線に同じ点が連続 | FMG: `clipWeightedPolylineToBox` が丸める前の座標で重複判定していた（0.1 mに丸めると同じ点が残る）→ 丸めた後で判定。CE: 取り込み時に連続重複点を除く（保存済み地図の descriptor 向け） |
| 67 | `skeleton: placement:civic:churchyard-gate` — 屋根付き墓地門の向きが負 | CE: `atan2` の向き（-180〜180）を 0〜360 に直す（範囲内の値はそのまま） |
| 約25 | `geometry:fmg-river:*:degenerate-tangent` — FMG固定渡河の証人曲線で制御点が端点と一致 | CE: サンプリングの方向判定で長さ0の脚を方向とみなさない（無限分割していた） |
| 8 | `geometry:fmg-road/branch:*:width-fold` | CE: ほぼ一直線の頂点（方向差 1e-8°）で帯の外側に 3e-10 m 離れた2点ができ自己接触と判定されていた → 直線扱い。折り返す道路（FMGが町の点へ寄って戻る）は棘を除き、なお折れる角は半幅以上の円弧で丸める |
| 2 | `geometry:fmg-river:*:segment:*:width-fold` — 幅240〜400 mの川が窓内で鋭く曲がる | CE: 角を半幅の円弧で丸め、それでも折れるときは中心線の帯を細くする（測量済みの川は水面を測量の輪で描くので帯だけ細る） |
| 5〜6 | `input: coastal-coverage-missing` — 湖港だが岸が数km〜27 km先で窓内に岸線がない | CE: mesh版 `extractCoast` と同じく、窓内に岸線がなければ海岸なしで生成 |
| 2 | `input: fixed-witness-conflict` — 同じ川の継ぎ目の両側に渡河があり、証人曲線が隣り合う2片 | CE: 端点が一致する2片は1本の川の連続した区間として繋ぐ |
| 1 | `skeleton: unbridged-road` — FMGの小道が海を直線で横切る | CE: 町の領域内で海・湖に入る陸路は岸で止める（渡し船の上陸点と同じ処理） |
| 1 | `bridge-wall` — FMGの固定橋2本が円形市壁の帯に掛かる | CE: どの大きさ・向きでも通らないとき、最後に市壁を縮小・拡大（0.72〜1.6倍）した輪郭を試す。濠がある町は濠を諦める方を先にする |

### 残り（3都市）

| burg | 原因 | 見立て |
| --- | --- | --- |
| 24 | `bridge:fmg-bridge:*:bridge-skew` | FMGが斜角上限ちょうど（25.0°）で橋を計画し、CEは橋桁の下で曲がる川の接線も見るので上限を僅かに超える。上限を超える橋は描かない規約のため、FMG側の渡河計画で桁下の曲率を見るか余裕を取る必要がある（世界の道路網に影響するため未実施） |
| 230 | `skeleton: fixed-port-unreachable` | 幅242 mの川とFMG固定渡河の道路に、CEの道路探索が届かない |
| 397 | `skeleton: unbridged-road` | 幅242 mの川が海路の分岐点で鋭く曲がり、町の道路がFMGの渡河データなしにそれを横切る |

## 次の課題

1. **集村（`burgage-village`）の住宅不足**: 生成は成功しても、village/burgage-village 259都市中165で未配置人口が目標の10%を超え（中央値37%）、9都市は住宅0。town/city（compact-medium）は0件。`ce:perf:query -- <out> failures` の「住宅不足>10%」「住宅0」列で追える。
2. **burg 7 Holga（首都 16,674人）11.5 s**: 骨格の `walls-gates-bridges` が8.9 s。修正前は河川証人曲線で失敗していた都市。
3. 残り3都市（上表）。

## 全量出力（Git管理外 `docs/analytics/raw/ce-meshless-20261130/`）

| ファイル | SHA-256 |
| --- | --- |
| world-20261130.fmg | e8801dc8319dd1ec98ae196acea508d966d52ff66791d18913a074a448b46072 |
| province-20261130.fmg | ef9cb8cdff3bea88de42f511ac705fbf1fe83238d0f5be22dbb0a8770ce09733 |
| world-r0.jsonl（修正前） | 9e22c3ab6026410f777efdefd98aa3bd397fac996182d89c7220675c49af6d74 |
| world-r0.jsonl.inputs.csv | 3c3a012edbfa42a0336cdae580607a4389b46abc3f9bfe9b17350950e987ee71 |
| world-final.jsonl（修正後） | e3bb162183c3756703df333c00dbb4d2175981e816a7290fc7ec8dc01edec4c3 |
| world-final.jsonl.inputs.csv | f8cbe31edabee3cb7d289f62f0a5bbc38670e136b59bf575c0303518bba5f88e |
| province-final.jsonl | 4467a1a6160702839963ccd2e50d710ccecbadb3183a11ab6a37a41c4120b90b |
