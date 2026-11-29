# メッシュなしCEの修道院・組合会館のMVの模型（P9i-4）

日付: 2026-11-30
設計: [同等化のロードマップ](../plan/ce-meshless-feature-parity.md) のP9、[P9i-3の記録](ce-meshless-parity-p9i3-20261130.md)
対応表: [ce-meshless-parity.json](../plan/data/ce-meshless-parity.json)

## 1. 調べたこと

P9cの棚卸しで、対応表の説明に残っていた「MVの模型が無い」をP9i-4の作業にした。確かめると、ほとんどはP2d-4（2026-11-09）で済んでいた。

| 施設 | メッシュなしの3D | 対応表の説明 |
| --- | --- | --- |
| 修道院（大修道院・托鉢修道院・正教の修道院） | 旧CEと同じ境内の組み立て（`createTownMonasteries`、`MONASTERY_VARIANTS`） | 「the catalogue's precinct models」が未対応のまま |
| 組合会館・作業場 | 旧CEと同じ施設の3D（`createFacilityLayer`） | 「the catalogue's hall models」が未対応のまま |
| 風車・絞首台 | 同上 | 「3D mill and gallows models」が未対応のまま |
| 皮なめしの並び | 施設の計画の配置としてMVの模型で描く | `facilityMeshes`に「生成しない」のまま |

足りないものが1つあった。組合会館の11種のうち、パン屋（baking）・醸造人（brewing）・食料商（victualling）の3種には、3Dの模型の割り当て（`facilityMeshes.ts`の`guildModels`）が無かった。生成されても3Dでは何も建たない。旧CEも同じである。

## 2. 変えたこと

- パン屋・醸造人・食料商の組合会館を、MVの囲い付きの組合会館（`trade-hall.guild-enclosed.<trade>`、タスク48）で描くようにした。
  - この模型には「既定」の段が無く、LowとHighがある。このため、施設の3Dの段（`high`／`low`）で選ぶ。
  - 旧CEと共有する処理なので、旧CEの3Dにもこの3種の会館が建つようになる。
- 対応表の古い説明を直した。
  - `monastery`：3Dの模型を書き、残りが無くなったので同等にした。
  - `guild-facilities`：模型を書いた。残りは職人の通りである（皮なめし場は施設の計画の皮なめしの並びが担う）。
  - `windmills-and-gallows`：模型を書いた。残りは畑を障害物にすることと、旧CEに無い水車のW2である。
  - `facilityMeshes`：皮なめしの並びと起伏の上の描画を書いた。残りは貯蔵の作業場（生成しない）と城の守備隊である。
- これで同等65、部分39、未対応8、対象外16になった。

## 3. 確かめたこと

- ブラウザーで、市壁のある8,000人の町（後期中世）を、パン屋・醸造人・食料商の会館を1つずつにして生成した。
  - 未配置の人口は0だった。
  - 3Dで、市壁の外の大修道院（P9i-1）が街道の脇に旧CEと同じ境内の組み立てで建つことを、上から確かめた。
  - 3種の会館は、3Dの中で位置を探せず、目では見ていない。下のテストで、模型が作られ、区画に合わせて置かれることを確かめた。

## 4. テスト

- `facilityMeshes.test.ts`に1件を足した。組合会館の11種すべてで、施設の3DにMVの会館が置かれることを確かめる。
- 次のテストを実行した。
  - `src/city3d/three`・`renderers/vector/facilities3d.test.ts`・`settingSupport.test.ts`：203件成功。失敗は`obernHouseModels.test.ts`の1件で、変更前から失敗している（変更を退けた状態でも失敗する）。
- `tsc`はエラーなし、`npm run lint`は違反なし。

## 5. 次

P9i-5（寺院・目印・人口に応じた施設の行の見直し）。
