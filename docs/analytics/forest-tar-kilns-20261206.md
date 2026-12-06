# 森のタール窯の golden の計測（2026-12-06）

設計: [forest-tar-kilns.md](../plan/forest-tar-kilns.md) の T2。手順: [run.sh](forest-tar-kilns-20261206/run.sh)。

## 1. 条件

- コード: b7c82d8c4（T1）。監査のスクリプトに設定を渡す `FMG_SETTINGS` を足した。
- 地図: golden（`tests/fixtures/sim-golden.fmg`、大航海時代、市場5つ）
- 比べるもの: 森のタール窯（`forestTarKilns`）を `"off"` にしたもの（町の工房だけ。窯の前の作り）と、`"on"` にしたもの（新しい地図の既定）
- 流れ: [flows.mts](forest-tar-kilns-20261206/flows.mts)、12か月。Tar・Ropes・Wood・Charcoal・Resin の流れを、向きと区分ごとに数えた。
- 造船所: `scripts/auditShipyardHullOrders.mts`、730日

出力（どれも 30 KB 未満）: [flows-off.json](forest-tar-kilns-20261206/flows-off.json)・[flows-on.json](forest-tar-kilns-20261206/flows-on.json)・[shipyard-off.json](forest-tar-kilns-20261206/shipyard-off.json)・[shipyard-on.json](forest-tar-kilns-20261206/shipyard-on.json)。表は [summary.py](forest-tar-kilns-20261206/summary.py) で作った。

## 2. 12か月の流れ

| 流れ（12か月の合計） | off | on |
| --- | ---: | ---: |
| Ropes 町の工房（`burgCraft`） | 11.75 | 125.11 |
| Ropes 川船の材料（`marketInvestment`） | 12.00 | 77.00 |
| Ropes 造船（`shipbuilding`） | 0.80 | 2.00 |
| Ropes 市場の間の出荷（`exportDeparture`） | 0 | 3.99 |
| Tar 町の工房（`burgCraft`） | 5.80 | 0 |
| Tar 窯（`forestTar`） | 0 | 242.64 |
| Tar 綱の材料（`recipeInput`） | 3.64 | 74.58 |
| Tar 川船の材料（`marketInvestment`） | 3.00 | 114.00 |
| Tar 造船（`shipbuilding`） | 0.40 | 1.00 |
| Charcoal 町の工房（`burgCraft`） | 123.26 | 45.60 |
| Charcoal 製錬所（`smelterSupply`） | 69.46 | 94.80 |
| Charcoal 製錬（`smelting`） | 209.09 | 197.94 |
| Charcoal 材料（`recipeInput`） | 68.51 | 51.95 |

- **綱**: 年12巻から125巻に戻った。前の約149巻（[town-demand-coverage.md](../plan/town-demand-coverage.md) §7 の1）に近い。増えた分の6割は川船の材料である。
- **Tar**: 窯が年243樽を焼いた。使い道は、川船114、綱75、造船1である。町の工房は Tar を作らなかった。
- **木**: 窯の木は農家が自分の森で伐るので、伐採（`ruralHarvest`）は年51,184から51,144で変わらない。
- **木炭**: 町の工房の木炭が年123から46に減った。今までは町の Tar のレシピの副産物（1樽に `TAR_CHARCOAL_PER_LOT`）として出ていた分で、窯の炭は市場へ出していないためである（設計 §5 の2）。製錬所の木炭が69から95に増えて一部を埋めた。それでも、製錬で使う量は209から198に、材料で使う量は69から52に減った。

### Tar の市場（5市場の合計）

| 月 | off 在庫 | off 平均の値段 | on 在庫 | on 平均の値段 | on 窯の量 |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 0 | 3.77 | 22.06 | 3.77 | 22.06 |
| 3 | 0 | 2.90 | 38.56 | 2.23 | 32.36 |
| 6 | 1.83 | 2.46 | 59.61 | 1.58 | 35.64 |
| 9 | 0 | 2.35 | 61.36 | 1.44 | 15.21 |
| 12 | 0.01 | 2.34 | 54.83 | 1.43 | 7.55 |

- 在庫は6か月目から約55〜63樽で落ち着いた。引き出しの約3か月分（`tarKilnReserveMonths` = 3）である。
- 値段は値打ち（5）の0.29倍まで下がった（off は0.47倍）。農家の売上は、焼く量に値段を掛けた値なので、これも小さくなる。
- 窯の上限（`capacityLots`）は5市場の合計で月14.9万樽ある。地図の松の森に住む約90万人（約18万戸）を全て窯の農家と数えるためで、焼く量を止めたことは一度も無い。

## 3. 造船所（730日）

| | 前の記録（[town-demand-coverage-20261206.md](town-demand-coverage-20261206.md) §4） | off | on |
| --- | --- | --- | --- |
| 材料の無かった日の数 | state:Tar 366、market:Tar 761 | state:Tar 462、state:Ropes 183、market:Tar 793、market:Ropes 700 | 0 |
| 材料が揃った回数（`fulfilled`） | state 18、market 6 | state 18、market 6 | state 21、market 14 |
| 進み（`progressAtEnd`） | 国の3か所と市場3の造船所が3、市場2の造船所が0 | 前の記録と同じ | 5か所とも3.5 |
| 市場3の Tar の在庫 | — | 0〜1.84 | 8.5から始まり、30〜39を保つ |

- 窯を入れると、造船所の材料待ちは Tar・Ropes とも無くなった。市場2の造船所は、2年の間ずっと止まっていたのが、ほかと同じ3.5まで進んだ。
- off には前の記録に無い Ropes 待ちが出た。前の記録の後に綱のレシピにタールを足し、綱がほとんど作られなくなったためである。
- 船は2年の間に1隻もできなかった（`hullsCompleted` が空）。前の記録と同じで、ガレオン船を造るのに2年では足りないためである。

## 4. T3 で見ること

1. **Tar の値段**: 値打ちの0.29倍まで下がった。在庫の目標（3か月分）が引き出しに比べて大きく、値段を押し下げているかを、world の地図で確かめる。
2. **窯の木炭**: 町の木炭が年77減った。製錬と材料で使う木炭の不足として出るかを見て、設計 §5 の2（窯の炭を市場へ出すか）を決める。
3. **窯の上限**: 松の森の全ての農家を窯の農家と数えるので、上限は効かない。焼く量が需要で止まっている間は問題にならない。上限が効くような大きな需要が出た時に見直す。
4. **川船の材料**: Tar の使い道の半分（114樽）は川船である。川船1隻あたりの Tar の量が妥当かを確かめる。
