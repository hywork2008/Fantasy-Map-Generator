# MV モデル使用頻度ランキング（`mv:rank`）

CE meshless の都市を `cs:loop` と同じ仕組み（[scripts/lib/ceVectorGenerator.ts](../../scripts/lib/ceVectorGenerator.ts)）でブラウザ無しに生成し、meshless の 3D 表示で実際に描かれる MV（Model Viewer）モデルを数えて、Blender でモデルを作り直す優先順位を出す手順書。

## 1. クイックスタート

```bash
# 既定: 6 時代 × 5 都市。レポートは docs/analytics/mv-model-ranking.md、全量 JSON は temp/mv-ranking/
npm run mv:rank

# 時代と都市数を指定し、FMG の settlement group を都市ごとに混ぜる
npm run mv:rank -- --seeds 10 --periods highMedieval,lateMedieval --group mixed
```

Node は Mac 側で動かす（Claude Desktop の VM では node_modules が動かない）。1 都市あたり 2〜10 秒。

## 2. 数え方

1. `generateCeMeshlessCity`（`cs:loop` と同じ生成器）で都市を作る。seed は `<seed-prefix>-<時代>-<番号>` で、同じ引数なら同じ都市になる。生成に失敗した seed は末尾に `r1`、`r2` を付けて作り直す。
2. `vectorRenderData` と `createVectorScene`（meshless の 3D 表示 `src/city-editor/renderers/vector/scene3d.ts`）でシーンを組む。品質は CE の既定と同じ `high`。
3. 簡略化（`simplification`）を `urban: "off"`・`outskirts: "off"` にし、真上から都市全体を見るカメラで `updateCamera` を繰り返して、カメラ次第の LOD（詳細住宅・樹木）を全部詳細にする。
4. シーンを辿り、採用された MV バリアント（`userData.modelVariants`。`src/city3d/adoption.ts` の採用表を通ったもの）ごとにインスタンスを数える。近景と遠景の LOD が同じ位置に置く同じバリアントは 1 回と数える。城壁・橋・船・修道院のように 1 つのグループに結合されたモデルは 1 都市 1 回。
5. バリアント ID（`family@level#author`）を MV ファミリーにまとめて順位を付ける。

## 3. レポートの読み方

| 列 | 意味 |
| --- | --- |
| 数・シェア・累積 | 全都市でのインスタンス数、樹木を除いた全体に対する割合、上位からの累積割合 |
| 出現都市 | そのファミリーが 1 つでも描かれた都市の数 |
| 形 | CE が焼いた別形状のプロトタイプの数。📐 は区画に合わせて形が変わるモデルで、固定メッシュを 1 つ作って差し替えるだけでは済まない（Blender ではキット部品や寸法のパラメータ化が要る） |
| 時代別の数 | 時代ごとのインスタンス数 |
| 採用バリアント | CE が描いている level と作製 AI |

ほかに「出現都市数の多い順」（1 都市に 1 棟でも目立つ教会などを拾う）、樹木、MV バリアント名の無い部品（橋の繰り返し部材など）、住宅のうち MV の詳細住宅で描かれた割合を載せる。

## 4. オプション

| オプション | 既定 | 意味 |
| --- | --- | --- |
| `--periods <list>` | `classicalAntiquity,lateAntiquity,earlyMedieval,highMedieval,lateMedieval,ageOfExploration` | 時代（`HistoricalPeriod`） |
| `--seeds <n>` | 5 | 時代ごとの都市数 |
| `--seed-prefix <s>` | `mvrank` | seed の接頭辞 |
| `--group <name\|mixed>` | なし（町エンジン） | FMG の settlement group。`mixed` は seed ごとに 1 つ選ぶ |
| `--quality <q>` | `high` | モデル品質 |
| `--no-forest-lod` | — | 森林・広場の樹木を詳細にしない（速いが樹木の数は少なく出る） |
| `--out-dir <dir>` | `temp/mv-ranking` | 全量 JSON（都市ごとの集計を含む）の出力先 |
| `--out-md <file>` | `docs/analytics/mv-model-ranking.md` | Markdown レポート |
| `--top <n>` | 60 | 主表の行数 |

## 5. 関連ファイル

- [scripts/ce-mv-model-ranking.ts](../../scripts/ce-mv-model-ranking.ts): 本体
- [scripts/lib/viteEnvLoader.mts](../../scripts/lib/viteEnvLoader.mts): Node で 3D 側のモジュールを読めるよう `import.meta.env` を置き換えるローダー（`rawLoader.mts` も読み込む）
- [docs/tools/cs-import-verification-loop.md](cs-import-verification-loop.md): 同じ生成器を使う `cs:loop`
