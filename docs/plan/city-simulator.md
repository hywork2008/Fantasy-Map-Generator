# City Simulator 設計書

## 1. 背景と課題

メッシュなし CE（City Editor）では、都市の総人口と時代・立地に応じて職種別の必要施設軒数を算出し、空き区画へ配置している（`generatePopulationFacilities` / `buildPopulationFacilityRequests` / `allocateBVFacilities`：[populationFacilities.ts](../../src/city-editor/generators/populationFacilities.ts)）。

しかし現行の配置には、都市シミュレーションゲームで人口維持・成長の前提となる **空間的な利便性（サービスカバレッジ）** の概念が無い。たとえば広い都市の端にパン屋を必要軒数だけ並べて配置すると、軒数要件自体は満たせるが、対角の端に住む住民にとっては徒歩圏外となり利便性が著しく低い。

一方で、この配置最適化・検証を CE の自動生成パイプラインへ組み込むと、生成時の計算量と所要時間が増えてしまう。将来的に CE を個別の都市生成シミュレーションとして拡張し、ユーザーが手動で建物を配置できるようにする場合は、自動生成過程での重い検証は不要になり、代わりに **「配置した瞬間にカバー範囲と快適性を判定する仕組み」** が求められる。

## 2. 構成案：独立サブシステムとしての切り出し

CE の自動生成速度を守りつつ、店舗カバレッジ・快適性・道路流量のモデルを高速に試行錯誤するため、MV・CE・RE・DE と並ぶ軽量な独立サブシステム **City Simulator（CS）** として切り出す。

- **配置場所**: `src/city-simulator/`
- **Vite ビルド入口**: `vite.config.ts` の `rollupOptions.input.citySimulator`（[vite.config.ts](../../vite.config.ts)）
- **プロトタイプ URL**: `http://{host}:{port}/Fantasy-Map-Generator/city-simulator/`

### 独立サブシステムにする理由

1. **CE の生成パイプラインを重くしない**: 地形・河川・区画分割・建物フットプリント・3D 描画から切り離すことで、CE 本体の生成時間へ一切影響を与えない。
2. **抽象都市でルールとバランスを素早く検証できる**: 市壁（○・□・☆など）と街道・街路の線、色違いの住宅・店舗ドット、移動する住民ドットだけに単純化することで、徒歩圏や収容人数、道路混雑のパラメータ調整を即座に回せる。
3. **計算コアを将来 CE へ逆輸入できる**: グラフ距離・カバレッジ評価・流量集計を純粋な TypeScript コア（`src/city-simulator/core/`）として UI から分離しておくことで、将来の CE 手動配置モードへそのまま組み込める。

### ビジュアル方針

「Zombies Aren't Real」のような、暗い背景にシンプルな地図線と大量の色付きドットが流れるトップダウン表示を基本とする。

- 市壁を模した閉じた輪郭線（○・□・☆）と城門マーカー
- 住民ドットより明確に太い道路線（幹線・街路・路地で幅を分ける）
- 住宅ドット（快適性に応じた緑→黄→赤のヒートマップ色）と店舗ドット（業種別の色違い＋稼働率リング）
- 道路上を自宅 ↔ 店舗へ移動する住民ドット群と、道路エッジごとの流量・混雑ヒートマップ

## 3. 必要な機能（3 層構成）

本サブシステムは、役割の異なる 3 つの層に分けて構成する。

### 層 1: 空間モデル（抽象都市と道路グラフ）

- **市壁プリセット**（`WallPreset`: `"circle" | "square" | "star"`）と城門（`gates`）。
- **道路ネットワーク**（`RoadNode` / `RoadEdge`）: 交差点ノードと、種別（`RoadKind`: `"arterial" | "street" | "lane"`）・幅（`widthMeters`）・長さ（`lengthMeters`）を持つエッジのグラフ。
- **住宅ドット**（`HouseDot`）: 道路沿いに配置され、世帯人口（`population`）と最寄り道路ノード（`roadNodeId`）・道路までの接続距離（`accessDistanceMeters`）を持つ。
- **店舗ドット**（`ShopDot`）: 業種（`ShopTypeId`）と最寄り道路ノード（`roadNodeId`）を持つ。

### 層 2: 静的カバレッジ＆快適性評価（配置時の即時判定）

店舗を手動配置・削除した瞬間に、全住宅の利便性と店舗の負荷をリアルタイム再計算する層。

- **店舗空間パラメータ**（`ShopSpec` / `SHOP_SPECS`）: 既存の職種需要（`medievalTradeDemand`：[medievalTradeDemand.ts](../../src/city-editor/generators/medievalTradeDemand.ts)）を参考に、各業種へ以下の空間属性を定義する。
  - 徒歩圏（`serviceRadiusMeters`）: 例としてパン屋（`bakery`）は 210 m、井戸（`well`）は 155 m、市場（`market`）は 380 m、酒場（`tavern`）は 260 m、鍛冶屋（`smithy`）は 340 m。
  - 収容人数（`capacityPeople`）: 1 店舗が賄える最大住民数。
  - 快適性重み（`comfortWeight`）: 日用品・水場など必須度に応じたスコア寄与。
  - 迷惑半径・減点（`disamenityRadiusMeters` / `disamenityPenalty`）: 鍛冶屋・なめし革工場など騒音や悪臭を伴う施設の近接ペナルティ。
- **道路距離ベースの最短経路とキャパシティ割当**（`computeShortestPathsToNode` / `evaluateCoverage`）:
  - 直線距離ではなく道路グラフ上の最短距離（ダイクストラ法）で各店舗から住宅までの歩行距離を求める。
  - 業種ごとに徒歩圏内の「住宅 × 店舗」ペアを距離昇順に並べ、近い住宅から順に店舗の残り収容人数を割り当てる。満員になった店舗はそれ以上の住宅を受け入れず、溢れた住宅は次に近い店舗へ回るか未充足となる。
- **快適性スコア**（`HouseCoverageResult.comfort`）: 必須サービスの充足度（距離減衰付き）から迷惑施設ペナルティを差し引いて 0〜1 で算出し、人口加重平均（`CoverageReport.averageComfort`）と業種別のカバー率・平均稼働率を集計する。

### 層 3: 動的エージェント移動＆道路流量シミュレーション

静的な距離判定に加えて、道路上の人・物の流れとボトルネックを可視化する層。

- **次ホップ表（Flow Field）による軽量移動**（`nextHopByShopId` / `computeAllNodeNextHops` / `stepSimulation`）:
  - 店舗配置が変わった時だけ各店舗・各ノードへの次ホップ表を事前計算し、毎フレームの個別経路探索を避ける。
  - 住民ドット（`ResidentAgent`）は `自宅 → 割り当て店舗（または最寄り店舗） → 滞在 → 帰宅` のサイクルで道路幅内を移動する。徒歩圏内で未充足の住民は不満ドット（オレンジ色）として区別表示する。
- **道路流量・混雑度集計**（`SimulationState.edgeFlow` / `SimulationState.edgeCongestion`）:
  - 各道路エッジへの進入を指数移動平均で集計し、道路幅あたりのキャパシティ比から混雑度を算出して道路ヒートマップへ反映する。混雑が高い道路では移動速度も緩やかに低下する。
- **将来の拡張（物流ドット）**: 城門・港から市場・倉庫・各店舗へ荷を運ぶ荷車ドット（住民より大きめ・別色）を追加し、商業動線と生活動線の重なりや門前の詰まりを観測できるようにする。

## 4. CE との接続方法

### 4.1 CE → City Simulator（実都市の診断インポート）

CE の保存データ（`CityDocument`）から以下の要素だけを抽出する軽量アダプタを用意し、City Simulator 側へ取り込めるようにする。

- 市壁ポリゴン・城門座標 → `wallPolygon` / `gates`
- 道路ポリライン・幅員 → `RoadNode[]` / `RoadEdge[]`
- 住宅フットプリント中心と収容人口 → `HouseDot[]`
- 配置済み施設（`bvModel` / 施設用途） → `ShopDot[]`

これにより、CE の生成速度を一切落とさずに「CE で生成した都市の快適性や道路ボトルネックを City Simulator で開いて診断する」運用が可能になる。

### 4.2 City Simulator → CE（手動配置時のリアルタイム評価）

将来 CE に手動配置・都市シム機能を追加する際は、City Simulator のうち **層 2（`evaluateCoverage` および `SHOP_SPECS`）** だけを共通モジュールとして CE 側から参照する。

- CE の自動生成パイプラインでは呼ばない（生成時間を増やさない）。
- CE の手動配置ツールで店舗をドラッグ・配置する時だけ呼び出し、徒歩圏プレビュー・住宅の快適性オーバーレイ・店舗稼働率をリアルタイム表示する。
- 施設カタログ（`SHOP_SPECS`）の徒歩圏・収容人数・迷惑半径は、将来的に `populationFacilityRequests` の施設定義と 1 対 1 で対応づける。

## 5. 段階的実装計画とプロトタイプ状況

| 段階 | 内容 | 状況 |
| --- | --- | --- |
| 段階 1 | ○□☆の市壁・道路網・住宅ドット、店舗手動配置、道路距離ベースの徒歩圏・収容人数・快適性ヒートマップ、端に固める vs 分散配置の比較プリセット | **プロトタイプ実装済み** |
| 段階 2 | 次ホップ表による住民ドット移動、道路流量・混雑度ヒートマップ、再生／倍速／住民数スライダー | **プロトタイプ実装済み** |
| 段階 2.5 | 物流（荷車）ドット（`CartAgent`）、店舗パラメータ（`SHOP_SPECS`）の UI 編集、道路幅・一方通行（`oneWay`）・封鎖（`closed`）の編集と有向グラフ経路探索 | **実装済み** |
| 段階 3 | CE の `VectorCityDocument` / `CityDocument` からのインポート（`ceImport.ts` / `handoff.ts`）、CE からのワンクリック起動＆オンデマンド快適性診断（`evaluateCeDocumentCoverage`） | **実装済み** |

### プロトタイプ実装ファイル一覧

- [src/city-simulator/index.html](../../src/city-simulator/index.html) / [main.ts](../../src/city-simulator/main.ts): 独立ページ入口
- [src/city-simulator/core/types.ts](../../src/city-simulator/core/types.ts): 空間モデル・店舗仕様（`SHOP_SPECS`）・評価結果・エージェント型定義
- [src/city-simulator/core/presets.ts](../../src/city-simulator/core/presets.ts): ○□☆の市壁・道路グラフ・住宅ドット生成、比較用配置（`buildEdgeClusteredShops` / `buildSpreadShops`）
- [src/city-simulator/core/coverage.ts](../../src/city-simulator/core/coverage.ts): 道路グラフ上の最短距離・次ホップ表・キャパシティ割当・快適性計算（`evaluateCoverage`）
- [src/city-simulator/core/simulation.ts](../../src/city-simulator/core/simulation.ts): 住民ドット移動・道路流量集計（`stepSimulation`）
- [src/city-simulator/core/coverage.test.ts](../../src/city-simulator/core/coverage.test.ts): コア計算のユニットテスト
- [src/city-simulator/render/canvasRenderer.ts](../../src/city-simulator/render/canvasRenderer.ts): Canvas 2D レンダラ
- [src/city-simulator/ui/CitySimulatorPage.tsx](../../src/city-simulator/ui/CitySimulatorPage.tsx) / [city-simulator.css](../../src/city-simulator/ui/city-simulator.css): 操作 UI・メトリクス表示
