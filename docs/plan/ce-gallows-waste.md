# メッシュなし CE の絞首台の周りの荒れ地

作成: 2027-01-02
状態: 実装済み（ユーザーの依頼、2027-01-02）。共有地の広さに史料は無く、ユーザーが選んだ。
対象: メッシュなし CE のヨーロッパの都市。メッシュあり CE と、保存済みの町は変えない。
関連: [ce-windmill-siting.md](ce-windmill-siting.md)（風車の敷地）、[ce-meshless-woods-and-fields.md](ce-meshless-woods-and-fields.md)（森と農地の配分）

## 1. 問題

絞首台（`gallows`）は半径 8 m の塚の土地だけを取り、そのすぐ外まで畑が広がっていた。畑を丸くくり抜いた中に絞首台が立つ形になり、遺体を片付ける場所も無かった。絞首台が建つ18の町（保存された FMG の町）で測ると、16の町で、絞首台の中心から 8〜10 m の所が耕地だった。

## 2. 史料と確かさ

どれもページを要約ツールで読んだもので、原文との照合はしていない。

| 事柄 | 内容 |
| --- | --- |
| 場所 | オランダ南部などの絞首台は、耕地の外側の荒れ地や共有地の、境界や街道沿いの目立つ所に立った。見通しのため、木は禁じられていた（[JALC](https://jalc.nl/cgi/t/text/text-idx0ff0.html?c=jalc%3Bsid%3D095741f1231d8f86c4f63866855fbf08%3Brgn%3Dmain%3Bidno%3Dm0202a01%3Bview%3Dtext)） |
| 広さ | オーデンヴァルト地方の刑場は約 400 m² で区切られていた（[schnellerts.de](https://www.schnellerts.de/index.php/2018/04/03/galgen-und-richtplaetze-um-die-boellsteiner-hoehe/)） |
| 遺体 | 絞首台の下や周りに埋めることが多く（[Galgenberg](https://de.wikipedia.org/wiki/Galgenberg)）、横に埋葬用の土地を設けた所もある（[Galgenacker](https://de.wikipedia.org/wiki/Galgenacker)） |
| 畑が近い例 | 南ドイツに「絞首台の畑」という地名が残る（[BLB Karlsruhe](https://regionalia.blb-karlsruhe.de/frontdoor/deliver/index/docId/20204/file/BLB_Piech_Galgenstandorte_Ludwigsburg.pdf)）。絞首台があった頃に隣で麦を作っていたかは分からない |

「死で麦が穢れる」と書いた史料は見つかっていない。

## 3. 規則

- **草地**（`Gallows.yard`）: 絞首台を中心に、街道に向けた 20 m 四方。ほかの物を建てないための範囲で、共有地と一続きの地面にする。初めは別の草地（`clearance`）として塗ったが、3D で下地を狭く上塗りしたように見えたので、ユーザーの依頼でやめた（2027-01-02）。塚の円（`gallows-mound`）も3D では塗らず、絞首台の模型が柱の間に持っていた芝の円も外した（`assets-src/models/gallows.py` から作り直し）。2D の地図では、塚の円を絞首台の目印として残す。
- **共有地**（`Gallows.common`）: 草地の外側の放牧地。街道に沿って前後へ 30〜45 m、絞首台の裏へ 20〜28 m（街道から奥まで約 36〜52 m）。初めは前後 50〜75 m・裏 38〜52 m としたが、広すぎたので、ユーザーの選択で半分ほどに狭めた（2027-01-02）。街道まで続き、土地利用の `pasture` に入れる。放牧をしない土地（砂漠、自然の地形、農地の割合が0の町）では、自然の地面（`wild`）にする。道・水・町の土地は除く。
- 共有地には畑を作らない。森（`grove`）・雑木林・点在する木は、共有地と、絞首台から 45 m【仮定】以内（街道の反対側も含む）に作らない。ライ病院・後から置く窯場と縄ない場は、共有地を避ける。
- 風車は、街道の反対側でも、絞首台から 80 m【仮定】以内に建てない。その条件で1基も建たない町（Dunsbole）だけは、近くでも建てる。
- 絞首台の場所は、周り 40 m【仮定】に家並みの土地が無い所を先に選ぶ。ほかに場所が無い時だけ、家並みの近くに建てる。
- 街道の反対側は変えない。畑は絞首台から 20 m 余り離れた、道の向こうから始まることがある。

## 4. 実装

- [gallowsWaste.ts](../../src/city-editor/generators/vector/generation/gallowsWaste.ts): `gallowsYard`・`gallowsCommon`・`gallowsWaste`。
- `raiseVectorOpenLandmarks`（`landmarks.ts`）が絞首台とともに2つの輪郭を保存し、`raiseVectorLandUse`（`landUse.ts`）が畑と森を分ける前に取り分ける。木は `openGroundTrees.ts` で除く。
- 畑からは、道で切った後の共有地ではなく、道の向こうまで届く元の輪郭を引く。道の縁で切った形を引くと、残りの畑の輪郭が道の縁で自分に触れ、共有地の全体が畑として戻る例（Eshervilleaux）があった。

## 5. 確認

- 保存された FMG の町のうち、骨格を生成できた58の町で、絞首台18基・風車55基・ライ病院4軒は、直す前と同じ数が建った。
- 絞首台のある18の町のすべてで、絞首台から 20 m 以内に耕地が無くなった。
- テスト: `gallowsWaste.test.ts`。

## 6. 残る点

- 土地利用の区画どうしが重なる例が、絞首台の無い町にもある（`regionBoolean` が、接する輪郭で区画を取り違える）。Chechevsk では、今回の変更で町外れの林の 0.16 ha が放牧地と重なった。林が上に描かれる。
