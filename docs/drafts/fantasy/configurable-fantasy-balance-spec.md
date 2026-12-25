# 設定切替可能なファンタジー勢力バランス統合設計書（Draft）

- **作成日**: 2026-12-25
- **ステータス**: Draft（`docs/plan/` 昇格前の統合設計案）
- **関連文書**:
  - [gemini-initial-proposal.md](./gemini-initial-proposal.md)（初期設計提案アーカイブ）
  - [design-variations-matrix.md](./design-variations-matrix.md)（判断 1〜5 の A/B 組み合わせ分析・V1〜V4 比較）
  - [wild-oikoumene-frontier.md](../../plan/wild-oikoumene-frontier.md)・[town-wall-valuation-1300.md](../../plan/town-wall-valuation-1300.md)・[underground-realm-and-supernatural-areas.md](../../plan/underground-realm-and-supernatural-areas.md)
  - [density-knobs.md](../../plan/dnd/density-knobs.md)・[replenishment.md](../../plan/dnd/replenishment.md)・[monster-nature.md](../../plan/dnd/monster-nature.md)・[magic-agrarian-economy.md](../../plan/dnd/magic-agrarian-economy.md)
  - [worldSettings.ts](../../../src/simulation/worldSettings.ts)・[settingValues.ts](../../../src/state/settingValues.ts)

---

## 0. 概要と不変条件

### 0.1 目的

FMG の `culturesSet` において、次の 2 つの世界状態を**再現可能な数理モデルと経済・軍事循環**として定義し、さらに [design-variations-matrix.md](./design-variations-matrix.md) の **判断 1〜5（および V1〜V4 プリセット）** を地図生成オプションとシミュレーション設定で切り替え可能にします。

- **`High Fantasy`（拮抗：動的平衡）**：平時の防衛費・駆除・護衛を払い続けることで人類圏を維持できる。放置すれば荒野が押し戻すが、完全掃討は財政・地形の限界費用で採算が合わない。
- **`Dark Fantasy`（存亡危機：撤退・包囲均衡）**：敵の補充・汚染侵食が単一国家の防衛余力を上回り、放置すれば百年単位で人類圏が飛び地化・人口減少へ向かう。多国間連携や英雄的介入でようやく戦線を支える。

### 0.2 不変条件

1. **非ファンタジー世界への非干渉**：`culturesSet` が `highFantasy` / `darkFantasy` 以外（`world`, `european`, `oriental` 等）かつ明示的にファンタジー設定を有効化していない場合、既存生成および校正（`europe1300`, `japanSengoku`）にビット単位で影響を与えない。
2. **既存セーブの互換保護**：新しい設定キーを持たない既存 `.fmg` ファイルは、現行挙動に相当する互換既定値（下記 §1.2 の「キー無し互換値」）で読み込む。ロード時に人口・国家・バイオームを再計算しない。
3. **危険度と領有の分離**：[wild-oikoumene-frontier.md](../../plan/wild-oikoumene-frontier.md) §5 の不変条件に従い、危険度（`cells.danger`）の増減や討伐成功は自動で `cells.state` を書き換えない。
4. **魔法経済・討伐書き手ルールとの整合**：`magicEconomy` の既定（`off`）や、[replenishment.md](../../plan/dnd/replenishment.md) の「同じ暦年・同じ個体への `power` 書き手は 1 つ」ルールを上書きしない。

---

## 1. 設定アーキテクチャ（地図生成オプション vs シミュレーション設定）

FMG の既存規約に従い、**地図の骨格を左右し途中変更が不可能な設定**は `world.options`（[settingValues.ts](../../../src/state/settingValues.ts) の `SettingValues`）へ、**実行中の挙動を可逆に切り替えられる設定**は世界スコープ設定 `simulation.worldSettings`（[worldSettings.ts](../../../src/simulation/worldSettings.ts) の `WORLD_SETTING_KEYS`）へ配置します。

### 1.1 地図生成オプション（`world.options` / `SettingValues`）

| 設定キー | 型・値域 | 対応判断 | 新しい地図での既定値（ファンタジー時） | 非ファンタジー時 / キー無し互換値 | 役割 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `fantasyBalancePreset` | `"realisticEcology" \| "classicRpg" \| "monsterPolities" \| "simpleDirect" \| "custom"` | 判断 5 | `"realisticEcology"`（V1） | `"custom"`（未適用） / `"custom"` | V1〜V4 の一括適用。個別キーを手動変更すると `"custom"` に遷移 |
| `fantasyMinorFoeModel` | `"colony" \| "state"` | 判断 1 | `"colony"` | `"state"`（生成なし） / `"state"` | ゴブリン（`Kobold` / `Kobblin`）・蜘蛛族（`Arago` / `Rakhnid`）を `ColonyDomain` に分離するか、既存 `State` として残すか |
| `fantasyBiomeModel` | `"overlay" \| "dedicated" \| "none"` | 判断 2 | `"overlay"` | `"none"` / `"none"` | 魔素・瘴気バイオームをオーバーレイ場で表現するか、`biomeCatalog.ts` の独立定義とするか |
| `oikoumeneLandShare`（既存） | 数値 `0.15〜0.85` | 全体均衡 | `highFantasy`: `0.45`<br>`darkFantasy`: `0.30` | 既存既定 / 保存値維持 | 適地に対する居住域の割合。`darkFantasy` は現行 `0.45` から縮小 |
| `magicDensity`（`density-knobs.md`） | `"off" \| "rare" \| "common"` | 判断 5 | `highFantasy`: `"rare"`<br>`darkFantasy`: `"rare"` | `"off"` / `density-knobs.md` §5 | 魔法の濃さ（怪物濃さと独立） |
| `monsterDensity`（`density-knobs.md`） | `"none" \| "frontier" \| "dark"` | 判断 5 | `highFantasy`: `"frontier"`<br>`darkFantasy`: `"dark"` | `"none"` / `density-knobs.md` §5 | 怪物の濃さ（出現帯・ダンジョン周期と接続） |

### 1.2 世界スコープのシミュレーション設定（`WORLD_SETTING_KEYS` / `simulation.worldSettings`）

| 設定キー | 型・値域 | 対応判断 | 新しい地図での既定値（ファンタジー時） | キー無し互換値 | 役割 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `fmg-fantasy-ecology-extinction` | `"on" \| "off"` | 判断 3 | `"on"` | `"off"` | `"on"`: 森林伐採・火器・上位魔獣討伐で生態型ゴブリン等が地域絶滅する。`"off"`: 適応・湧出下限で絶滅を防ぐ |
| `fmg-fantasy-agri-pressure-mode` | `"laborAndRaid" \| "yieldPenalty" \| "off"` | 判断 4 | `"laborAndRaid"` | `"off"` | `"laborAndRaid"`（`4A`）: 農村労働の防衛拘束＋略奪損耗。`"yieldPenalty"`（`4B`）: 危険度によるセル収量の直接減衰 |
| `fmg-fantasy-garrison-commitment` | `"on" \| "off"` | 軍事均衡 | `"on"` | `"off"` | 常備軍 1% から辺境守備隊（`M_garrison`）・討伐隊（`M_cull`）を差し引き、二重計上を解消する |
| `fmg-fantasy-escort-monster-split` | `"on" \| "off"` | 交易護衛 | `"on"` | `"off"` | `escortRouteThreat.ts` で盗賊（交渉可）と怪物（交渉不能）の護衛要件・武装コンボイ化を分離する |
| `fmg-fantasy-blight-spread` | `"off" \| "slow" \| "dark"` | Dark 侵食 | `highFantasy`: `"off"`<br>`darkFantasy`: `"dark"` | `"off"` | 災厄・不死・デーモン領周辺の瘴気・汚染バイオームを年次で拡大させる強さ |
| `fmg-fantasy-colony-source-scale` | 数値 `0.0〜3.0` | 湧出強度 | `highFantasy`: `1.0`<br>`darkFantasy`: `1.6` | `0` | ソース領域（深森・洞窟・魔獣領縁・瘴気縁）からの分散湧出倍率 |

### 1.3 プリセット（V1〜V4）× `culturesSet` の既定マッピング表

| キー | V1: `realisticEcology`<br>（`1A-2A-3A-4A-5A`） | V2: `classicRpg`<br>（`1A-2B-3B-4A-5A`） | V3: `monsterPolities`<br>（`1B-2A-3A-4A-5A`） | V4: `simpleDirect`<br>（`1B-2B-3B-4B-5B`） |
| :--- | :--- | :--- | :--- | :--- |
| `fantasyMinorFoeModel` | `"colony"` | `"colony"` | `"state"` | `"state"` |
| `fantasyBiomeModel` | `"overlay"` | `"dedicated"` | `"overlay"` | `"dedicated"` |
| `fmg-fantasy-ecology-extinction` | `"on"` | `"off"` | `"on"` | `"off"` |
| `fmg-fantasy-agri-pressure-mode` | `"laborAndRaid"` | `"laborAndRaid"` | `"laborAndRaid"` | `"yieldPenalty"` |
| `fmg-fantasy-garrison-commitment` | `"on"` | `"on"` | `"on"` | `"on"` |
| `fmg-fantasy-escort-monster-split` | `"on"` | `"on"` | `"on"` | `"on"` |
| `fmg-fantasy-blight-spread` | HF: `"off"` / DF: `"dark"` | HF: `"off"` / DF: `"slow"` | HF: `"off"` / DF: `"dark"` | `"off"`（固定バイオーム） |
| `fmg-fantasy-colony-source-scale` | HF: `1.0` / DF: `1.6` | HF: `1.2` / DF: `1.8` | HF: `1.0` / DF: `1.6` | HF: `1.0` / DF: `1.5` |
| `oikoumeneLandShare` | HF: `0.45` / DF: `0.30` | HF: `0.45` / DF: `0.32` | HF: `0.45` / DF: `0.30` | HF: `0.45` / DF: `0.30` |
| 個別キー UI 編集 | 可（`5A`） | 可（`5A`） | 可（`5A`） | 既定ではロック表示（`5B` 再現、`custom` 切替で解除） |

> **ロック保護規則（`optionLocks`）**：[density-knobs.md](../../plan/dnd/density-knobs.md) §4 と同じ規則に従い、`culturesSet` や `fantasyBalancePreset` を変更しても、ユーザーがロックした個別キーは上書きしない。

---

## 2. 判断 1・判断 2 を共存させる共通抽象レイヤー

別実装への分岐爆発を防ぐため、下流の農業・防衛・護衛・駆除・描画は**モード文字列を直接見ず、2 つの共通抽象インターフェースのみを参照**します。

### 2.1 判断 1 の共通抽象：`ColonyThreatProvider`

`fantasyMinorFoeModel` が `"colony"` でも `"state"` でも、同じ出力型でセル単位の日常脅威を供給します。

```ts
export interface CellMinorFoePressure {
  /** 0..1: 農村・家畜への略奪圧力 */
  raidPressure: number;
  /** 0..1: 街道荷馬車への襲撃圧力（盗賊とは別枠） */
  roadAmbushPressure: number;
  /** 駆除契約（CullTargetRef）へ渡せる対象強度 */
  cullableStrength: number;
  /** "ecology" = 開発・討伐で絶滅可 / "occult" = 呪術湧出 */
  sourceTrack: "ecology" | "occult";
}

export interface ColonyThreatProvider {
  getCellPressure(cellId: number): CellMinorFoePressure;
  listActiveSources(): readonly MinorFoeSourceSummary[];
  applyAnnualTick(ctx: FantasyEcologyTickContext): void;
  applyCullReduction(sourceId: number, cellId: number, reduction: number): void;
}
```

| モード | 実装 | 特徴 |
| :--- | :--- | :--- |
| **`"colony"`（`1A`）** | `ColonyDomainThreatProvider`（`pack.colonyDomains` を保持） | `Kobold` / `Kobblin` / `Arago` / `Rakhnid` を `State` テンプレートから外す。§3 のソース・シンク個体群動態を直接計算し、討伐は間引き・巣破壊として扱う |
| **`"state"`（`1B`）** | `EnemyStateThreatProvider`（`civicStance === "enemy_colony"` の `State` を読む） | 既存 `State` 体系を維持しつつ、該当国家の農業効率・技術成長を抑え、略奪依存プロファイルを与える。領土境界から外縁セルへ `raidPressure` と `roadAmbushPressure` を投影する |

※ 第 1 層（`orc`, `demon`, `lich`, `vampire`）はどちらのモードでも `State` のまま扱います。

### 2.2 判断 2 の共通抽象：`getCellFantasyBiomeTags`

`fantasyBiomeModel` が `"overlay"` でも `"dedicated"` でも、セルのファンタジー環境タグを同一の列挙で返します。

```ts
export type FantasyBiomeTag = "mana" | "blight" | "subterranean";

export interface CellFantasyBiomeState {
  readonly tags: ReadonlySet<FantasyBiomeTag>;
  /** 0..1: 魔素強度（植生高速回復・魔獣収容力に寄与） */
  readonly manaIntensity: number;
  /** 0..1: 瘴気強度（衛生悪化・アンデッド/毒獣・農業阻害に寄与） */
  readonly miasmaIntensity: number;
  /** 0..1: 土地の汚染度（Dark Fantasy で拡大し耕作可能面積を削る） */
  readonly blightLevel: number;
}
```

| モード | 実装 | マッピング |
| :--- | :--- | :--- |
| **`"overlay"`（`2A`）** | `pack.cells.mana` / `pack.cells.miasma` / `pack.cells.blight`（`Uint8Array` 等） | 既存 [biomeCatalog.ts](../../../src/data/biomeCatalog.ts) を変更せず組み合わせで表現：`forest + mana` ＝魔素密林、`wetland + blight` ＝瘴気湿原、`dry/volcanic + blight` ＝灰燼・呪荒野、`mountain + mana` ＝魔鉱高地 |
| **`"dedicated"`（`2B`）** | `biomeCatalog.ts` に追加する専用定義（`leywood`, `miasmaFen`, `blightedWastes`, `wyrmcrag`） | バイオームキーから固定強度（例: `leywood` → `mana: 0.8`、`blightedWastes` → `blight: 1.0`）を返す。`fmg-fantasy-blight-spread` が有効な場合は、境界セル単位のバイオーム置換ではなく `blight` オーバーレイを最小限補助する |
| **`"none"`** | 全セル空集合・強度 0 | 非ファンタジー地図および既存セーブの互換動作 |

地下圏（`subterranean`）はどちらのモードでも [underground-realm-and-supernatural-areas.md](../../plan/underground-realm-and-supernatural-areas.md) §2 の鉛直属性（`subterraneanVoid` / `subterraneanDomain`）から読みます。

---

## 3. 敵勢力の 4 層・ソース・シンク動態・食物網

### 3.1 敵勢力の 4 層構造

| 層 | 代表種・実体 | 表現 | 補充の根拠 | 人類への役割 |
| :--- | :--- | :--- | :--- | :--- |
| **第 1 層：組織化敵対国家** | `orc`, `demon`（Dark のみ）, `lich`, `vampire` | `State` | 略奪・粗放牧畜（オーク）、または食料非依存＋支配術者/奴隷制約（不死・デーモン） | 戦略的領土戦・外交不可の包囲脅威 |
| **第 2 層：コロニー型害獣亜人** | `goblin`, `arachnid` | `ColonyThreatProvider`（`1A`: `ColonyDomain` / `1B`: 特殊 `State`） | §3.2 のソース・シンク個体群動態 | 街道・辺境農村・鉱山の日常脅威。冒険者・自警団の主対象 |
| **第 3 層：生態系モンスター** | 魔獣・ワイバーン・巨獣・竜（`track: "ecology"`, r1–r4） | `pack.monsters`（[monsterNature.ts](../../../src/generators/monsterNature.ts)） | 未開地バイオマス＋低代謝/長期休眠＋魔素代謝 | `danger >= 80` の居住禁止帯（`monster_domain`）形成 |
| **第 4 層：呪術・環境湧出** | 災厄（r5）、ダンジョン、瘴気・裂け目（`track: "occult"`） | `pack.dungeons` / 災厄個体 / `miasma`・`blight` 発生源 | 外部魔素・呪い（生態収支を無視） | High では稀（ダンジョン 80 年周期）。Dark では拡大侵食の主因 |

### 3.2 ゴブリン等の存続とソース・シンク更新式

ゴブリンが技術発展しないのに人類の隣で存続する根拠を、次の 5 点の機構としてモデル化します（詳細は [gemini-initial-proposal.md](./gemini-initial-proposal.md) §3）。

1. **r 戦略の雑食スカベンジャー**（[races.generated.json](../../../src/data/races.generated.json)：繁殖開始 10 歳・出産間隔 1.5 年・平均 2.0 仔）。人間の農地縁・家畜・ゴミが高カロリー補助餌場になる。
2. **鉄器の略奪とリサイクル**（鍛冶を持たずとも廃村・戦場・荷馬車襲撃で武装を維持）。
3. **掃討の限界費用曲線**（平地は安価に制圧できるが、深森 `forestDepth >= 3`・カルスト洞窟 `subterraneanVoid`・湿地ほど正規軍の掃討費が指数関数的に上昇し、少人数・成功報酬型の冒険者が経済的最適解になる）。
4. **上位捕食者の傘効果**（`monster_domain` 周縁で人間軍が常駐できないため、保護区＝**ソース**になる）。
5. **条件付き地域絶滅**（`fmg-fantasy-ecology-extinction` で切替）。

局所領域 $i$ の年次個体数 $N_i$（正規化した相対個体数）の更新式は次式とします。

$$N_i(t+1) = \max\!\Bigg(N_{\min,i},\; N_i(t) + r_i N_i(t)\left(1 - \frac{N_i(t)}{K_i(t)}\right) + s_{\text{col}} \sum_{j \in \text{source}(i)} m_{ji} \max\!\big(0, N_j(t) - \theta_j K_j(t)\big) - H_i(t)\Bigg)$$

- $K_i(t)$：環境収容力（森林被覆・洞窟空洞率・湿地・魔素強度・隣接農耕縁の補助餌量の関数）
- $s_{\text{col}}$：`fmg-fantasy-colony-source-scale`
- $m_{ji}$：ソース $j$ から隣接シンク $i$ への分散流入係数
- $H_i(t)$：軍の掃討・自警団・冒険者駆除契約（`player-threat-cull-jobs`）による年間削減量
- $N_{\min,i}$：絶滅制御の下限値
  - `fmg-fantasy-ecology-extinction = "on"`（`3A`）：生態型ソースは $N_{\min,i} = 0$。**開墾で深森が消滅し、上位魔獣の傘が外れ、洞窟が封鎖/鉱山化され、火器技術（`historicalPeriod`）で $H_i$ が上がると、文明中核から実際に地域絶滅する。**
  - `fmg-fantasy-ecology-extinction = "off"`（`3B`）：魔獣保護区や辺境ソースに正の下限 $N_{\min,i} > 0$（例: 初期収容力の 10〜20%）を設け、時代が進んでも絶滅させない。
  - 呪術型（`sourceTrack === "occult"`）は設定に関わらず、元のダンジョン・瘴気源が存続する限り $N_{\min,i} > 0$ とする。

### 3.3 食物網とエネルギー整合

- **太陽光バイオーム**：適地外の広大な未開地（High で約 55%、Dark で約 65〜70%）の野生草食獣バイオマスが r1–r2 を支える。
- **大型魔獣（r3–r4）**：普段は長期休眠＋魔素代謝で `appetite: "rare" | "seasonal"`（[monster-nature.md](../../plan/dnd/monster-nature.md) §2）に留め、覚醒・繁殖期のみ `catastrophic` な被害を出す。
- **地下一次生産**：[underground-realm-and-supernatural-areas.md](../../plan/underground-realm-and-supernatural-areas.md) §4 の地熱化学合成マット・滴下有機物・菌糸・大喰蟲・深穴蜂をそのまま共有し、ドワーフとゴブリン・蜘蛛族の地下競合を生む。
- **汚染の動的拡大（`fmg-fantasy-blight-spread`）**：`"off"` では拡大しない。`"slow"`（年率ごく低い確率で境界 1 セル拡散）および `"dark"`（災厄・`lich`・`demon` 領周辺で数十年単位で農地・森林を侵食）では、人類圏が放置されると物理的に縮小する。

---

## 4. 人類側の拮抗サブシステム

### 4.1 農業生産・防衛オーバーヘッド（判断 4 の切替）

中世基準（主食 200 kg/人・年、純収量 450 kg/ha、1 人あたり必要耕地約 1.02 ha、[magic-agrarian-economy.md](../../plan/dnd/magic-agrarian-economy.md) §4）を維持し、農地自体は城壁の外にある前提で `fmg-fantasy-agri-pressure-mode` に応じて圧力を適用します。

| モード | 計算内容 | High Fantasy 辺境（`danger` 15–50） | Dark Fantasy 前線（`danger` 40–79） |
| :--- | :--- | :--- | :--- |
| **`"laborAndRaid"`（`4A`・既定）** | セル純収量式は不変。農村労働（`ruralOccupationAllocation`）から自警・柵修繕・通作ロスの割合を拘束し、さらに `raidPressure` と `danger` に応じた家畜・貯蔵穀物の季節損耗を発生させる | 労働拘束 **5〜12%**<br>家畜・貯蔵損耗 **3〜8%** | 労働拘束 **15〜25%**<br>家畜・貯蔵損耗 **10〜20%** |
| **`"yieldPenalty"`（`4B`）** | セル農業収量へ直接減衰係数 `1 - penalty(danger, raidPressure)` を掛ける（`density-knobs.md` §6 の改訂扱い） | 収量 **-6〜-15%** | 収量 **-20〜-35%** |
| **`"off"`（互換）** | 追加圧力なし（既存の居住適合減衰 `dangerSuitabilityMultiplier` のみ） | 0% | 0% |

### 4.2 都市防壁・砦・夜間防衛の経済ブレーキ

既存の町壁評価（[town-wall-valuation-1300.md](../../plan/town-wall-valuation-1300.md)：人口 1,500 人未満は木柵・土塁、以上は石壁）に、脅威連動要件を追加します。

- **防壁閾値の引き下げ**：`danger >= 20` の辺境町は人口 300 人規模から木柵・空堀・物見塔を要し、人口 800 人以上（`darkFantasy` は 500 人以上）で石造防壁化を優先。
- **夜警・補修の商品需要**：対ゴブリン・野獣では木材（`Wood`）と松明・篝火の薪・灯油/獣脂（`Firewood`, `Tallow`）の恒常需要を増加させ、対大型・飛行魔獣（r2–r4）では石造防壁・弩砲・避難倉の維持費を計上する。
- **財政ブレーキ**：防壁・辺境砦の維持費が国庫（`treasury`）の **15〜30%（High）/ 35〜55%（Dark）** を占めることで、人類国家が余剰資金で全土を一気に掃討できない均衡点を作る。

### 4.3 商業輸送と護衛（`fmg-fantasy-escort-monster-split`）

[escortRouteThreat.ts](../../../src/extensions/economy/generators/escortRouteThreat.ts) の既存の `banditThreat` と `beastThreat` に、第 2 層からの `roadAmbushPressure` を接続します。

- **`"on"`（既定）**：
  - `banditThreat`（盗賊）：人数・抑止力で緩和可能（通行料や降伏の余地あり）。
  - `beastThreat`（怪物・ゴブリン）：交渉不能で荷馬と御者が死ぬため、実戦能力（高 `prowess` / `martial`・重装傭兵・冒険者）を必須とし、一定閾値以上の街道では定期**武装コンボイ**（護衛費の共同負担）へ切り替える。
  - 運賃上昇率の目安：High Fantasy 危険街道で **+15〜40%**、Dark Fantasy 危険街道で **+60〜150%**。これにより嵩張る低単価品（穀物・木材・石材）は河川・海上水運へ移行し、陸の危険街道は高単価品（金属・塩・織物・魔鉱石等）のみが残る。Dark Fantasy では陸路交易網が断絶し局所自給圏へ分断される。
- **`"off"`（互換）**：現行の `computeRouteThreat` の重み付けをそのまま維持する。

### 4.4 常備軍 1% の二重計上解消（`fmg-fantasy-garrison-commitment`）

[fantasy-world-agenda.md](../../plan/dnd/fantasy-world-agenda.md) §4 および [replenishment.md](../../plan/dnd/replenishment.md) §6 の未解決課題への解です。

$$M_{\text{field}} = \max\!\big(0,\; M_{\text{total}} - M_{\text{garrison}}(danger, \text{frontier}) - M_{\text{cull}}(\text{activeProjects})\big)$$

- **`"on"`（既定）**：平時兵力枠 $M_{\text{total}}$（総人口の 1%、[manpower.ts](../../../src/generators/manpower.ts)）から、領内の脅威境界長・危険度に応じた辺境守備枠 $M_{\text{garrison}}$ と活動中 `ThreatCullProject` の討伐枠 $M_{\text{cull}}$ を差し引き、対人戦争へ出せる野戦軍を $M_{\text{field}}$ に制限する。
  - High Fantasy：拘束率 **35〜50%**（対人戦争が自然に限定戦争化）。
  - Dark Fantasy：拘束率 **65〜85%**（戦時動員 2〜3% の常態化により農村労働と財政が疲弊）。
- **`"off"`（互換）**：現行どおり $M_{\text{field}} = M_{\text{total}}$（二重計上許容）。
- **冒険者の位置づけ**：人口の 0.05〜0.15% は `manpower` 台帳の外に置き、正規軍の「面」に対する「点」の非正規戦力（洞窟掃討・突発魔獣・高単価隊商護衛）として契約・報奨金で外注する。

---

## 5. High Fantasy / Dark Fantasy の定量目標と破綻検知指標

36 か月（短期）および 100 年（長期）のシミュレーション検証で、以下のレンジを合否の基準候補とします。

| 指標 | High Fantasy（拮抗）目標 | Dark Fantasy（存亡危機）目標 | 破綻シグナル（要再調整） |
| :--- | :--- | :--- | :--- |
| 適地に対する居住域割合 | 40〜55%（維持） | 20〜35%（放置で微減傾向） | HF が 75% 超へ膨張、または DF が 10% 未満で即壊滅 |
| 人類中核人口の 100 年推移 | ±20% 以内〜緩やかな増加 | -10%〜-45% の緩やかな後退・都市集中 | HF が飢饉連鎖で崩壊、DF が 20 年で全滅 |
| 食料充足率（安全圏平均） | 0.95〜1.10 | 0.75〜0.95（辺境から不足発生） | HF で恒常飢饉、DF で一切不足なし |
| 陸路交易成立率（高危険街道） | 50〜80%（高単価品中心に維持） | 10〜35%（水運・孤立圏へ分断） | DF でも全陸路が平時どおり流通 |
| 常備軍 1% の辺境拘束率 | 35〜50% | 65〜85% | 両モードとも 10% 未満、または 100% 張り付き固定 |
| 国庫支出に占める防衛維持比率 | 15〜30% | 35〜55% | 防衛費が国庫の 80% 超で全国家が即破産 |
| ゴブリン残存セル率（`3A` 時） | 文明中核 < 5% / 辺境・深森 30〜60% | 文明中核 5〜20% / 辺境・魔域 50〜85% | 100 年で全土から完全消失（HF 辺境含む）または平野全域に蔓延 |

---

## 6. 既存設計書との依存関係と段階実装計画

### 6.1 先行設計書との依存関係

1. [density-knobs.md](../../plan/dnd/density-knobs.md)：`magicDensity` / `monsterDensity` の分離（本設計の §1.1 が前提とする）。
2. [replenishment.md](../../plan/dnd/replenishment.md)：`track`（`ecology` / `occult`）と同一暦年の書き手ルール（本設計の §3.2 と連動）。
3. [monster-nature.md](../../plan/dnd/monster-nature.md)：媒体マスク・`appetite`（大型魔獣の休眠・低頻度捕食と連動）。
4. [underground-realm-and-supernatural-areas.md](../../plan/underground-realm-and-supernatural-areas.md)：`subterraneanVoid`・`subterraneanDomain`・地下食料網（カルスト洞窟ソースおよび地下バイオームの前提）。

### 6.2 段階実装計画（Phase F0〜F5）

| Phase | 内容 | 主な成果・検証 |
| :--- | :--- | :--- |
| **F0：ベースライン計測** | 現行の `highFantasy` / `darkFantasy`（小規模地図：`packLand <= 3,500`, `burgs <= 700`）で 36 か月・100 年の指標を採取 | §5 の各指標の現行値を記録し、変更前後の比較基準を固定 |
| **F1：設定キー・プリセット・共通抽象** | `world.options` / `WORLD_SETTING_KEYS` のキー追加、V1〜V4 プリセット展開、`ColonyThreatProvider`・`getCellFantasyBiomeTags` の骨格と no-op 既定実装 | 非ファンタジー・キー無し既存セーブの完全互換テスト |
| **F2：人類側の拮抗接続** | `fmg-fantasy-garrison-commitment`、`fmg-fantasy-escort-monster-split`、`fmg-fantasy-agri-pressure-mode`（`laborAndRaid` / `yieldPenalty`）、防壁閾値・夜警需要 | 同一シードでの `4A` vs `4B` 比較計測 |
| **F3：コロニー型害獣と地域絶滅** | `ColonyDomainThreatProvider`（`1A`）と `EnemyStateThreatProvider`（`1B`）、ソース・シンク更新式、`fmg-fantasy-ecology-extinction`（`3A` / `3B`） | 同一シードでの `1A` vs `1B` および `3A` vs `3B` 比較計測 |
| **F4：ファンタジー用バイオーム** | `overlay` 場（`2A`: `mana` / `miasma` / `blight`）と `dedicated` カタログ（`2B`）、描画レイヤー・ツールチップ接続 | `2A` vs `2B` の性能・見た目・統計表示比較 |
| **F5：Dark Fantasy 撤退均衡の校正** | `fmg-fantasy-blight-spread` の有効化、`oikoumeneLandShare: 0.30` 調整、第 1 層敵対国家（`orc`, `lich`, `demon`）の非対称性パラメータ調整 | §5 の High / Dark 目標レンジへの収束確認 |

### 6.3 `docs/plan/` へ昇格させる前に確定すべき残論点

1. **既定プリセットの最終決定**：V1（`realisticEcology`）を既定として採用してよいか、それとも互換性重視で V3（`monsterPolities`）から入るか。
2. **Dark Fantasy の既定 `oikoumeneLandShare`**：`0.30` で中世基準の都市食料供給（1 人 1.02 ha）が初期状態から即破綻しないか、F0/F5 の実測で確認する。
3. **第 1 層敵対国家（特に `orc` と `lich`）の詳細経済モデル**：本設計では非対称性の原則のみ定めたため、実装前に略奪依存率・分裂条件・支配術者ボトルネックの具体式を別節または別文書で詰める。
4. **判断 4 で `yieldPenalty`（`4B`）を残す場合の文書整合**：採用・提供する場合は [density-knobs.md](../../plan/dnd/density-knobs.md) §6 に「明示設定 `fmg-fantasy-agri-pressure-mode = "yieldPenalty"` を選んだ場合を除く」の注記を追加する。
5. **海上の怪物と航路リスク**：[monster-nature.md](../../plan/dnd/monster-nature.md) で未決のままの「航路の沈没率」を本設計の「水運への移行」とどう接続するか（水運が無敵になりすぎないための海域脅威上限）。
