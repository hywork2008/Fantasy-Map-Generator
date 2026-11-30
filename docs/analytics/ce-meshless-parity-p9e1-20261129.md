# メッシュなしCEの開けた町の沿道とFMGの施設の旗（P9e-1）

日付: 2026-11-29
設計: [同等化のロードマップ](../plan/ce-meshless-feature-parity.md) のP9、[P9cの棚卸し](ce-meshless-parity-p9c-20261128.md) §2.1
対応表: [ce-meshless-parity.json](../plan/data/ce-meshless-parity.json)

## 1. P9eの分け方

P9e（市壁の外の残り）は次の4つに分けた。

| 段階 | 内容 | 行 |
| --- | --- | --- |
| P9e-1 | 開けた町（市壁のない町）の沿道と貧民街の帯、FMGの都市の施設の旗、枝道の交通 | `suburban-landuse`・`shanty`・`config.features.shanty` |
| P9e-2 | 都市形態の町の市壁の外の戸数（予算）・核・開けた楔・取り込まれた旧郊外（P9bの残り）。開けた都市形態の町の成長も含む | `suburban-landuse` |
| P9e-3 | 成長の圧力による高さ（`fitMorphologyHeightDistribution`）。P9e-2の予算で市壁の内側に入りきらない人口を階数で受ける | `buildingHeightPolicy` |
| P9e-4 | 郊外の公園 | `parks` |

## 2. 変えたこと（P9e-1）

### 2.1 FMGの都市の施設の旗

- **FMGの都市の市壁・港・貧民街を、burgの旗から読む**。これまで単独起動の設定（`config.features`）を読んでいた。FMGから開いた都市の設定は既定値（`DEFAULT_SITE_CONFIG`。人口1.2万人の想定で市壁あり・貧民街あり・港なし）のままなので、次のことが起きていた。
  - 市壁の無いFMGの町（Gondre・Poilleneuzy・Obernなど）に市壁が立つ。
  - 港のある町に港ができない。
  - すべての町が貧民街を求める。
- 城塞（P4e）と広場・寺院（P9d）は、すでにburgの旗を読んでいた。旧CEも`siteToProgram`でburgの旗を読む。そこで、6つの旗を`vectorFeature`に一本化した。
- メッシュなしの「都市の設定」では、FMGの都市の施設の切り替えにburgの旗を表示し、変更できないようにした。海岸・川の切り替えと同じ扱いである。
- **開けたFMGの町の敷地を人口に合わせる**。記述子の丸い敷地は人口の24〜76%しか収まらないことがある（U2）。市壁のある町と同じく、ネイティブの大きさに合わせて広げたり縮めたりする（U3）。
  - Obernでは、未配置人口が2,439人から0人になった。
  - Auteでは、120人から0人になった。

### 2.2 開けた町の沿道

- 開けた町の対象は、市壁・城の町・沿道の村のいずれでもない町である。開けた町は、元の土地を`site.edge`として持つ。
- 街道がこの土地を出る所から、沿道の帯を伸ばす（`openTownRing`・`vectorApproachBands`）。
  - 帯の長さは旧CEの帯と同じである。交易の街道は交通で60〜480 m、農村は60 m、穀倉は50 mになる。
  - 斜堤は無いので、空きの距離は0とする。
  - 沿道の土地は、町の土地と2 mの継ぎ目を空けて足す（`raiseVectorRibbonLand`）。継ぎ目が無いと町の街区と沿道の街区が一つになり、街区ごと需要にかかわらず建ってしまう。
- 町の土地の外にある区画には、市壁の外と同じ区画の規則（`suburbanLotKept`）を当てる。
  - 区画の位置は、街道から20 m以内である。
  - 区画の大きさは20〜220 m²である。
  - 間引きの率は、交易の街道で0.62、農村で0.2である。
- 開けた町の「内側」は`site.edge`で判定する。
  - 住宅は内側から先に建てる（`beyond`）。
  - 中心部の半径は`site.edge`から測る。そのため、沿道の土地を足しても中心部は変わらない。
  - 貧民街の帯（中心部の半径の0.9〜1.8倍）は、沿道の土地にも掛かる。
- 編集後に保つ空き地の上限（`fabricDraw`）は、町の内側の区画だけから取る。需要にかかわらず建つ沿道・貧民街の区画が上限を押し上げ、編集後に空き地が埋まっていた問題を直した。
- 都市形態の情報を持つ開けた町（Obern）の市壁の外の家は、P9bと同じく需要の分だけ建てる。敷地が人口に合っているので、今は建たない。旧CEの開けた町の予算（全戸数）はP9e-2で扱う。

### 2.3 枝道の交通

合成の記述子の枝道（`fmg-branch:`）の交通も、自分の道路の値を読むようにした（`descriptorRoadIndex`）。対象は、帯・沿道の土地・貧民街の土地・地区の割り当ての4か所である。これまでは0として読んでいた（P9c §3）。

## 3. 確かめた生成

全住宅まで生成した（`civicProbe`、seed `p`）。

| 町 | 前 | 後 |
| --- | --- | --- |
| Gondre（5,048人、開けた町） | 市壁あり | 市壁なし、北の街道に沿道 |
| Poilleneuzy（6,771人、開けた町） | 市壁あり | 市壁なし、未配置0 |
| Obern（5,944人、開けた町、都市形態） | 市壁あり | 市壁なし、未配置0（敷地の大きさを直す前は2,439人） |
| Aute（276人、開けた町） | 未配置120 | 未配置0 |
| 単独起動の開けた町（4,000人、川0・1本、海岸） | 沿道なし | 各街道に間引かれた沿道、未配置0 |
| Erente・Archiagu（市壁あり） | 変化なし | 変化なし |

失敗した町は、すべて変更前から失敗していた。git stashで確かめた。

| 町 | エラー |
| --- | --- |
| amerford・berbafudovar・kakati・menykutadi | `site-center-water` |
| rombornit | `bridge-wall` |
| lerona | `bridge-skew` |
| hiros | `degenerate-tangent` |
| biarom | `fixed-witness-conflict` |

## 4. テスト

- 追加したテスト（`suburbs.test.ts`）：
  - 開けた町が自分の土地を`site.edge`として保つこと。
  - その外の家が街道沿いの小さな家であること。
  - FMGの都市の市壁をburgの旗から読むこと。
- 直したテスト。沿道の土地が足されたことに合わせた。
  - `urban.test.ts`：占有率の判定は、記録した値から距離の分を戻して確かめる。
  - `environmentIntegration.test.ts`：密度0の地区を地図全体に掛ける。
  - `gateApproaches.test.ts`：Obernは市壁のある町として門の道路を確かめる。
- `src/city-editor/generators/vector`・`services/vector`・`components/vector`・`renderers/vector`・`services/io/vector`：419件成功。失敗は`burgagePlots.test.ts`の2件だけで、変更前から失敗している。

## 5. 次

P9e-2（都市形態の町の予算・核・開けた楔・旧郊外）。
