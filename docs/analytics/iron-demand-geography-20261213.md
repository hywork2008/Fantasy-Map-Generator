# 鉄が届かない市場はどんな市場か、鉄の需要の地域差の史料（2026-12-13）

[iron-distribution.md](../plan/iron-distribution.md) §5 J-1 の調べ。鉄の無い市場へ鉄を届けることを目標にしてきたが、史実で鉄を使わなかった文化・地理に鉄の需要を作っていないかを確かめた。

## 1. モデルの鉄の需要の作り方（コードを読んだ）

- 町の Nails・Tools、家の Cauldrons・Arms、国の Horseshoes・Harnesses は、1300年ごろのイングランドの1人あたりの量（`townToolsKgPerPerson` 既定0.8 kg など、[tools-iron-1300.md](../plan/tools-iron-1300.md)・[iron-uses-1300.md](../plan/iron-uses-1300.md)）で、どの市場でも同じに買われる。
- 需要の関数（ironwareTradeDemand.ts・ironwareHouseholds.ts・ironwareBuyers.ts・craftDemandCalibration.ts）は、文化・バイオーム・暮らし方を見ていない。
- 鉄の品（Iron Ore・Iron Ingot・Nails・Tools・Cauldrons・Horseshoes・Arms）には必要な技術（`requiredTechnology`）が無い。国ごとの技術「鉄の道具と牽く家畜」（`ironToolsAndDraftAnimals`）はあるが、地図の時代の設定に使われるだけで、需要には効かない。
- 家は決まった量を市場の値段で、財布の続く限り買う。値段で需要を減らす仕組み（`priceElasticity`、priceElasticity.ts）はあるが、鉄の品は0（減らない）で、家が鉄の品を買う処理はそれを通らない。
- 世界の需要の合計は、住民（町と農村）1人・年で0.165〜0.193 kg（[iron-supply.md](../plan/iron-supply.md) §15、2103・2104）。

## 2. 計測の4枚の市場

読み込んだ地図の市場ごとに、中心の町の文化の型、中心のセルのバイオーム、市場のセルの人の暮らし方（`cells.livelihood`）の割合、国の `ironToolsAndDraftAnimals` の段階を書き出した（[marketGeography.mts](iron-demand-geography-20261213/marketGeography.mts)、出力 `markets-<seed>.jsonl`）。鉄の無い市場を I27（s2-6）の空の日の割合と並べた（[joinEmpty.py](iron-demand-geography-20261213/joinEmpty.py)、結果 [joinEmpty.txt](iron-demand-geography-20261213/joinEmpty.txt)）。

- 4枚の94 市場は、すべて畑作が主な暮らし方である。牧畜が2割を超える市場は2つ（2103 の25、2104 の25）だけで、どちらも鉄のある市場。
- バイオームは温帯の森（雨林37、落葉樹22、中欧の大森林7、針葉樹2）、氾濫原の森12、地中海の森と低木6、草原7、乾いた低木1。
- 国の `ironToolsAndDraftAnimals` は92 市場で `diffused`、2 市場（2113 の13・18）で `locked`。`locked` の2 市場も、ほかと同じ量の鉄を求めている。
- 文化の型は Generic 45、Nomadic 30、Naval 9、River 6、Hunting 4。Nomadic の市場も、暮らし方は畑作である。文化の型と実際の暮らし方は一致していない。
- 鉄の無い市場の空の日の割合（13〜36か月）を文化の型で平均すると、River 0.42（3市場）、Naval 0.27（7）、Generic 0.20（32）、Nomadic 0.19（18）、Hunting 0.12（2）。いちばん空の多い市場は 2103 の24（0.72、Naval、温帯の落葉樹の森、町の人2.5万）。

この4枚で鉄が届かないのは、温帯の畑作の市場で、鉄器を使わない文化・地理ではない。

## 3. 史料

ウェブ検索で、抄録・機関のページ・二次資料まで見た。一次論文の本文は読んでいない。【確】は抄録か機関のページで確かめたもの、【未】は孫引きか本文を確かめていないもの。

### 3.1 量

- イングランド c.1300 の国内の産出は約1,000 t（Miller & Hatcher 1995、Pollard & Crossley 1968 の推定を NAMHO が引く、https://www.namho.org/research/SECTION_5_Iron_20131209.pdf ）【未】。人口450〜600万人で1人・年0.17〜0.22 kg。
- 1327〜28年の輸入は年平均約170 t、1 t が £2 の評価（Childs 1981, Economic History Review、https://onlinelibrary.wiley.com/doi/10.1111/j.1468-0289.1981.tb02004.x ）【未、脚注の孫引き】。足しても国内の産出の2割に届かない。
- 1700年は1人4.9 kg（10.9 lb）、1750年は7.3 kg（16.1 lb）（King 2005 の表を Evans & Rydén が引く、https://brill.com/downloadpdf/display/book/9789047421474/Bej.9789004161535.i-360_003.pdf 、データ https://ehs.org.uk/society/resources/dataset-king/ ）【確】。現代の推定。
- 町と農村の差を kg で示した研究は見つからなかった。

### 3.2 鉄が高い時・乏しい時の代わり

- 犂と荷車は木で、鉄は刃・犂刀・足だけ。鉄の足は1個1½〜3d（14世紀前半）で、鉄の部品の手入れは直営地の大きな費用だった（Victoria County History, Staffordshire vol. 6、https://www.british-history.ac.uk/vch/staffs/vol6/1-48 ）【確】。
- 鋤は木の刃に鉄の縁をはめたもの（Fordham, Medieval London、Gailey 1968 を引く、https://medievallondon.ace.fordham.edu/exhibits/show/medieval-objects-4/spade ）【確】。
- スコットランドの農民は18世紀にも木のシャベルを買って鉄の縁を付けた。総鉄のシャベルよりずっと安いが使い勝手は劣った（Fenton, Proceedings of the Society of Antiquaries of Scotland、http://journals.socantscot.org/index.php/psas/article/download/10080/10045 ）【確】。高い時は、鉄を使わないのではなく、鉄の少ない品に替えた。
- 木釘の軸組が鉄の節約のためだという主張は、木工の解説にしか見つからなかった（学術の裏付けなし）。青銅の鍋と鉄の鍋の置き換え、蹄鉄を打たない馬の根拠は見つからなかった。

### 3.3 遠くへの交易

- バスクの鉄は13世紀からイングランドに入り、15世紀末にはイングランドの輸入鉄の95〜99.7% がスペイン産だった（Childs 1981）【確、抄録】。
- スウェーデンのオスムンド鉄はハンザが扱った。輸出は14世紀後半に年数百 t、1530年代に2,800 t 超（Tholander, Jernkontoret、https://www.jernkontoret.se/globalassets/publicerat/bergshistoria/h_2.pdf ）【確、要約】。
- 南部アフリカの Njanja の鉄の鍬は、半径約200 km に供給された（Chirikure 2006、https://www.researchgate.net/publication/271423594 ）【確、抄録】。
- ノヴゴロドの周りの農民は沼鉄鉱から鉄を作り、町へ運んだ（https://journals.uclpress.co.uk/ai/article/575/galley/12753/view/ ）【確】。
- c.1300 の鉄の値段と、何 km で運び賃に見合わなくなるかの数値は見つからなかった。

### 3.4 鉄を使わない社会、多く使う社会

- アンデスは銅と青銅の冶金を持ち、鉄の製錬は無かった（Lechtman 1980 "Metallurgy Without Iron"、二次: https://en.wikipedia.org/wiki/Metallurgy_in_pre-Columbian_America ）。
- イヌイットはケープヨークの隕鉄の刃を1,600 km 以上先まで交易した。12世紀からノルド人の鍛鉄も入った（https://www.amnh.org/exhibitions/permanent/meteorites/meteorites/fragments-of-cape-york ）【確】。
- 太平洋の島々では、小さな釘や鉄片がほかのどの品より重んじられた（Cook の航海記、https://whalesite.org/cook/1784%20-%20Cook%20-%20v2.htm ）【一次、刊本】。
- モンゴル高原では、前400年〜1300年に、移動する牧畜民の世帯が小さな塊鉄炉を営んだ（Park & Reichert 2015, Journal of Archaeological Science、https://www.sciencedirect.com/science/article/abs/pii/S0305440314003744 ）【確】。サーミの地では、前ローマ期の狩猟採集民が自ら製錬した（https://www.researchgate.net/publication/344271692 ）【確、抄録】。
- 暮らし方（牧畜・狩猟）だけで鉄の需要を一律に下げる根拠は弱い。鉄を持たないのは、技術を持たない文化である。

### 3.5 値段で需要が減るか

- 産業化より前の鉄の需要の値段の弾力を推定した研究は見つからなかった。Hildebrand は、英国のスウェーデン鉄への需要が「著しく安定」していたと書く（https://www.tandfonline.com/doi/pdf/10.1080/03585522.1958.10411402 ）【未】。

## 4. 分かったこと

1. 世界の鉄の需要の合計（1人・年0.17〜0.19 kg）は、c.1300 のイングランドの産出と輸入（0.2〜0.26 kg）の範囲で、多すぎない。
2. 計測の4枚で鉄が届かない市場は温帯の畑作の市場で、史実なら鉄が届いた地域にあたる（バスク鉄・オスムンド鉄の遠くへの交易、アフリカの鍬の200 km の供給）。この4枚では、鉄を使わない文化・地理に鉄の需要を作っている形にはなっていない。
3. ただし、モデルには2つの抜けがある。
   - 技術を持たない国（`ironToolsAndDraftAnimals` が `locked`）にも同じ量の鉄の需要を置く。4枚では2 市場だが、ファンタジーや新大陸の文化の地図では大きくなりうる。
   - 鉄が高い時・届かない時に、鉄の少ない品（木の道具に鉄の縁）に替える形が無い。史料は、乏しい地方の人は鉄を使わないのではなく、鉄の少ない品で済ませたことを示す。今の物差し（延べ棒の空の日）は、この代わりを持つ市場まで「失敗」に数える。
