# メッシュなしCEの施設の数の上書き（P9i-2）

日付: 2026-11-30
設計: [同等化のロードマップ](../plan/ce-meshless-feature-parity.md) のP9、[P9i-1の記録](ce-meshless-parity-p9i1-20261130.md)、[風車の立地](../plan/ce-windmill-siting.md)
対応表: [ce-meshless-parity.json](../plan/data/ce-meshless-parity.json)

## 1. 変えたこと

### 1.1 施設の数（`facilityCounts`）

- 旧CEは、施設のパネル（`facilityPanel.ts`）で施設の種類ごとに数を決める（文書の`facilityCounts`）。決めた種類は、自動の数をその数で置き換える。
- メッシュなしでも、都市の設定に「施設の数」を足した（`GenerationSettings.facilityCounts`）。
  - 施設の種類を選び、数を入れる。空欄は自動である。数の上限は旧CEと同じく6、絞首台は1である。
  - 次に都市を生成した時に使う。開いている都市にある、選んだ種類の数も示す。
- 選べる種類と、数を読む所は次のとおりである。

| 種類 | 読む所 | 規則 |
| --- | --- | --- |
| 修道院（大修道院・托鉢修道院・正教の修道院） | `raiseVectorMonasteries`、FMGの都市の敷地の大きさ | 決めた種類を、自動の一覧から除き、その数だけ足す |
| 組合会館（11種）と作業場（6種） | `raiseVectorGuilds` | 経済の計画から決めた種類を除き、その数だけ組合として足す。単独起動の町（経済が無い）にも置ける |
| 宿屋・隊商宿 | `raiseVectorInns` | 経済の宿を決めた種類だけ置き換える |
| 絞首台 | `raiseVectorOpenLandmarks` | 0か1。決めない時は、400棟以上の町に置く |

- 置き換えの規則は、旧CEの`buildAerialLandmarkPlan`と`placeMonasteries`から`facilityMonasteryKinds`・`facilityWorksPlan`・`facilityLodging`として切り出し、旧CEとメッシュなしで共有する。旧CEの結果は変わらない。
- 次の種類は選べない。メッシュなしで生成しないからである。
  - 皮なめし場。メッシュなしの皮なめし場は、施設の計画の皮なめしの並びである。
  - 貯蔵の作業場（家畜の囲い・燃料・穀物倉・倉庫・公設の穀物倉）。
- 宿屋は、旧CEと同じく、交通量を記録した街道が無いと置かない。単独起動の町では、数を決めても宿屋は建たない。
- 1つの町の修道院の上限を、文書の検証で16から18（3種×6）にした。

### 1.2 風車の立地の調査

- 風車が市壁の裏に市壁を向いて立つことと、皮なめし場の風下に立つことについて、史料を調べ、規則を[風車の立地](../plan/ce-windmill-siting.md)にまとめた。
- 実装はP9i-3（風車の標高と障害物）で行う。

## 2. 確かめた生成

合成の敷地（8,000人、後期中世、ラテン・カトリック、市壁1つ、seed `a1`）：

| 設定 | 結果 |
| --- | --- |
| 数を決めない | 大修道院1、托鉢修道院1、絞首台1 |
| 大修道院0・托鉢修道院2・絞首台0・石工の会館1・石灰窯1・織物の会館1 | 托鉢修道院2、石工の会館1、石灰窯1、織物の会館1。大修道院と絞首台は無い |

- どちらも未配置の人口は0、文書の検証で問題は出なかった。
- ブラウザーで、都市の設定に施設の数の行が出て、絞首台の数が1までに抑えられることを確かめた。生成は見ていない。

## 3. 対応表

- `facility-panel`の説明を書き、段階をP9iにした。皮なめし場と貯蔵の作業場が無いため、部分のままとする。
- `windmills-and-gallows`・`monastery`・`guild-facilities`の説明から、数の上書きを残りから外した。
- 集計は変わらない（同等64、部分40、未対応8、対象外16）。

## 4. テスト

- `facilityCounts.test.ts`を足した。数を決めた町で、大修道院・絞首台が無く、托鉢修道院が2、石工の会館と石灰窯が1つずつ置かれ、文書の検証が通り、未配置の人口が0であることを確かめる。
- 次のテストを実行した。
  - `src/city-editor/generators/vector`・`components/vector`・`services/vector`・`services/io/vector`・`renderers/vector`・`src/i18n`と、旧CEの`aerialLandmarks`・`facilityPanel`・`gateInnPlacement`・`guildFacilities`・`commerceGateFacilities`：507件成功。失敗は`burgagePlots.test.ts`の2件で、変更前から失敗している。
- `tsc`はエラーなし、`npm run lint`は違反なし。

## 5. 次

P9i-3（風車の標高と障害物、[風車の立地](../plan/ce-windmill-siting.md)の規則）。
