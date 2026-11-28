# メッシュなしCEのFMGの港の町の港（P9g-1）

日付: 2026-11-29
設計: [同等化のロードマップ](../plan/ce-meshless-feature-parity.md) のP9、[P9c](ce-meshless-parity-p9c-20261128.md) §2.1、[P9f-3](ce-meshless-parity-p9f3-20261129.md) §3
対応表: [ce-meshless-parity.json](../plan/data/ce-meshless-parity.json)

## 1. P9gの分け方

| 段階 | 内容 | 行 |
| --- | --- | --- |
| P9g-1 | FMGの港の町で港が置けない問題 | `harbor`・`config.features.port` |
| P9g-2 | 港の型・倉庫・岸の全長の岸壁、閉じた海側の市壁での港 | `harbor`・`config.wall.coast`・`facilityMeshes`（倉庫） |
| P9g-3 | 対岸の道と渡し船、渡し場の桟橋の3D | `river-port-and-ferry`・`pierMeshes` |
| P9g-4 | 水車・湧水の水盤 | `wells-and-water`・`facilityMeshes`（水車）・`waterMeshes` |

急な川の港は先送りとする（2026-11-28の判断）。

## 2. 原因

P9e-1からFMGの都市の港をburgの旗で読むようになり、港の町で港を作ろうとするようになった。港を持つFMGの試験用データ8町のうち6町が`harbor-unplaced`になった。原因は2つあった。

1. **岸が町の土地の外にある**（`harbor-no-shore`。Gondre・Poilleneuzy・Myosiasos・Batonykut・Dossiepoy）。
   - FMGは港の町を岸から数百m離れた所に置き、川や海へは連絡路（`riverPlacement.accessMeters`）でつなぐ。旧CEの港の地区は、その岸のセルに立つ。
   - メッシュなしの町の土地は人口に合わせて決める（U3）。そのため、岸まで届かない。
   - 例：Myosiasosは岸まで427 m、町の半径は222 m。Batonykutは岸まで368 m、町の半径は149 m。
2. **水面の輪郭の点が多い**（Poilleneuzy・Obernの`port-geometry`、Dossiepoyの`header`）。
   - 港の計画の検証は、輪郭を512点までとしていた。
   - FMGの海や川の水面は、数千点の輪郭を持つ（3,852点・5,386点）。

## 3. 変えたこと

- **港の地区**（`portLand.ts`の`raiseVectorPortLand`）。港の水面ごとに、町の半径の内側に町の土地に接する岸が無い時だけ足す。
  - 岸の最も近い点に、岸沿い140 m・奥行き48 mの岸壁の土地を足す。
  - 20 m以内に道路が届いていない時は、最も近い道路から港の道路を引き、その両側14 mに土地を足す。
    - 市壁のある町では、市壁の外の道路から引き、市壁を横切らない。
    - 開けた町では、町の街路から引いてよい。
  - 町の土地とは、沿道と同じく離す。市壁のある町は斜堤（25 m）、開けた町は継ぎ目（2 m）を空ける。
  - 港の岸は、その距離までを町の範囲とする（`raiseVectorHarbor`の`reachMeters`）。
  - 港が置けなかった時は、足した土地と道路を取り消す。
- **水面の輪郭**：港の計画の水面（航行の水と陸、深さ、起重機の岸壁の水）は、敷地の水面と同じく多くの点を許す。港の部品そのもの（岸壁・桟橋など）は512点のままである。

## 4. 確かめた生成

全住宅まで生成した（`civicProbe`、seed `p`）。

| 町 | 前 | 後 |
| --- | --- | --- |
| Gondre（川、岸まで214 m） | `harbor-no-shore` | 港あり、港の市（屋台4） |
| Poilleneuzy（川と海） | `harbor-no-shore` | 港あり、港の市（屋台3） |
| Obern（川と海） | `port-geometry` | 港あり、港の市（屋台3）、市の広場（屋台4） |
| Myosiasos（市壁、川まで427 m） | `harbor-no-shore` | 港あり（市壁の外の川岸に桟橋） |
| Batonykut（市壁、川まで368 m） | `harbor-no-shore` | 港あり、港の市（屋台3） |
| Dossiepoy（川まで194 m） | `header` | 港あり |
| Shroutumn・Erente・Ablos | 港あり | 港あり |

- どの町も未配置の人口は0である。
- 生成できなかった町（Berbafudovar・Chalbianos・Fontaliano・Hiros・Lerona・Odutum）は、変更前から失敗している。

## 5. テスト

- `seaHarbor.test.ts`に2件を追加した。
  - Myosiasosで、港が検証を通り、桟橋が市壁から100 m以上外の川岸に立つ。
  - Obernで、数千点の水面の港が検証を通る。
- `src/city-editor/generators/vector`・`services/vector`・`components/vector`・`renderers/vector`・`services/io/vector`：成功。失敗は`burgagePlots.test.ts`の2件だけで、変更前から失敗している。
- `npm run lint`：違反なし。

## 6. 次

P9g-2（港の型・倉庫・岸の全長の岸壁、閉じた海側の市壁での港）。
