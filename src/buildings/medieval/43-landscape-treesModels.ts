import { TREE_APPEARANCES, TREE_PHENOLOGY, type TreeAppearance } from "@/buildings/landscape/treePhenology";
import type { TreeAppearanceOptions } from "@/buildings/landscape/treeSeasonLayers";
import {
  createLandscapeTree,
  hasTreeQualityLevels,
  TREE_SPECIES,
  type TreeSpecies,
  treeLodProfile
} from "@/buildings/landscape/trees";
import { TREE_AUTHORS, TREE_VARIANTS, treeFamily } from "@/buildings/landscape/treeVariants";
import type { MedievalModel } from "./modelKit";

type TreeEntry = Pick<MedievalModel, "biomes" | "name" | "size" | "note">;

/** Biome labels describe current CE woodland selection, including temperature branches. */
const TREES: Record<TreeSpecies, TreeEntry> = {
  arabica_coffee: {
    name: "Arabica coffee · Coffea arabica",
    size: [2.8, 2.8, 2.5],
    note: "Illustrative compact cultivated Coffea arabica with an upright stem, opposite horizontal primary branches, short secondary laterals, paired glossy pointed elliptical leaves and small red oval cherries clustered at the same lateral nodes. Representative Arabica shrub, not Robusta, a measured specimen, named cultivar or historical pruning reconstruction. Static leafy fruiting display; flowers, internal seeds, seasonal ripening and crop yield are omitted. Foliage and cherry clusters are simplified at medium; cherries and their stalks are omitted at low. BV registration does not place coffee plantations in CE or change crop production. Botanical references: https://www.nparks.gov.sg/florafaunaweb/flora/4/8/4860 and https://www.jcu.edu.au/discover-nature-at-jcu/plants/nq-weeds-by-scientific-name2/coffea-arabica"
  },
  cacao: {
    name: "Cacao · Theobroma cacao",
    size: [7, 7, 4.8],
    note: "Illustrative cultivated Theobroma cacao with a short bole, five spreading jorquette branches, large pointed entire leaves, a few copper young flushes and ribbed yellow-orange pods on short stalks directly from the trunk and old main branches. Not a measured specimen, named cultivar, complete leaf phyllotaxy or historical pruning reconstruction. Static leafy fruiting display; pod counts are illustrative, with flowers, internal seeds, seasonal ripening and crop yield omitted. Pods and stalks are simplified at medium and omitted at low quality. BV registration does not place orchards in CE or change crop production. Botanical references: https://www.nparks.gov.sg/florafaunaweb/flora/5/2/5241 and https://apps.worldagroforestry.org/treedb2/speciesprofile.php/Spid=618?Spid=1641"
  },
  sweet_chestnut: {
    name: "Sweet chestnut · Castanea sativa",
    size: [11, 11, 9],
    note: "Free-standing cultivated Castanea sativa with a stout grey-brown bole, spreading boughs, a broad crown, long pointed serrated simple leaves and green burs with dense fine spines. Illustrative orchard tree, not a measured specimen, named cultivar, coppice stool, Japanese chestnut or horse chestnut. Static leafy fruiting display; closed burs do not expose the nuts. Flowers, seasonal changes and crop yield are not simulated. Burs are simplified at medium and omitted at low quality. BV registration does not place orchards in CE or change crop production. Botanical reference: https://www.woodlandtrust.org.uk/trees-woods-and-wildlife/british-trees/a-z-of-british-trees/sweet-chestnut/"
  },
  lemon: {
    name: "Lemon · Citrus × limon",
    size: [4.1, 4.1, 3.9],
    note: "Free-standing cultivated Citrus x limon with a short grey-brown bole, a compact rounded evergreen crown, glossy folded elliptical leaves, a few short twig thorns and yellow elliptical lemons with a stalk collar, apical nipple and abstract pitted rind. Illustrative mature orchard tree, not a measured specimen, named cultivar, variegated citrus or container planting. Static leafy fruiting display; flowers, seasonal changes and crop yield are not simulated. Fruit is simplified at medium and omitted at low quality. BV registration does not place orchards in CE or change crop production. Botanical references: https://plants.ces.ncsu.edu/plants/citrus-x-limon/ and https://www.rhs.org.uk/fruit/citrus/grow-your-own and https://citrusvariety.ucr.edu/crc3500"
  },
  common_fig: {
    name: "Common fig · Ficus carica",
    size: [9.5, 9.3, 5],
    note: "Free-standing cultivated Ficus carica with a short smooth grey bole, low stout spreading boughs, a broad crown, folded three- and five-lobed leaves and green to violet pear-shaped figs beside the leaf petioles on young shoots. Concave leaf outlines retain the gaps between lobes. Illustrative leafy fruiting tree, not a measured specimen, named cultivar, wall-trained plant or Ficus religiosa. No aerial roots. Small fruit is simplified at medium and omitted at low quality; seasonal changes and crop yield are not simulated. BV registration does not place orchards in CE or change crop production. Botanical references: https://landscapeplants.oregonstate.edu/plants/ficus-carica and https://extension.umd.edu/resource/growing-figs-maryland and https://www.rhs.org.uk/fruit/figs/grow-your-own"
  },
  european_plum: {
    name: "European plum · Prunus domestica",
    size: [6, 6, 6.2],
    note: "Free-standing cultivated Prunus domestica with a short dark-brown bole, ascending scaffold forks, a compact vase-shaped crown, folded toothed obovate leaves and purple oval drupes with a shallow suture and abstract waxy bloom on short fruiting wood. Illustrative mature orchard tree, not a measured specimen, named cultivar, Japanese plum, ornamental purple-leaf plum or dwarf planting. Purple fruit is one example within the species' range of colours. Static leafy fruiting display; flower, harvest and seasonal changes are omitted. Fruit is simplified at medium and omitted at low quality. BV registration does not place orchards in CE or change crop production. Botanical references: https://plants.ces.ncsu.edu/plants/prunus-domestica/ and https://extension.usu.edu/yardandgarden/research/plums-in-the-home-garden and https://www.rhs.org.uk/fruit/plums/grow-your-own"
  },
  european_pear: {
    name: "European pear · Pyrus communis",
    size: [6.3, 6, 9],
    note: "Free-standing cultivated Pyrus communis with a grey-brown bole, ascending scaffold limbs, a tapering upright crown, glossy oval leaves and yellow-green pears with swollen lower bodies and narrow necks on short fruiting spurs. Illustrative mature orchard tree, not a measured specimen, named cultivar, thorny wild pear, espalier or modern dwarf planting. Static leafy fruiting display; flower, harvest and seasonal changes are omitted. Small fruit is simplified at medium and omitted at low quality. BV registration does not place orchards in CE or change crop production. Botanical references: https://www.rhs.org.uk/plants/14227/pyrus-communis-f/details and https://www.rhs.org.uk/fruit/pears/grow-your-own"
  },
  domestic_apple: {
    name: "Domestic apple · Malus domestica",
    size: [8.1, 7.6, 6.2],
    note: "Free-standing cultivated Malus domestica with a short grey-brown bole, low spreading scaffold limbs, folded serrated oval leaves and blushed apples on short fruiting spurs. Illustrative mature orchard tree, not a measured specimen, named cultivar or modern dwarf spindle. Static leafy fruiting display; flower, harvest and seasonal changes are omitted. Small fruit is simplified at medium and omitted at low quality. BV registration does not place orchards in CE or change crop production. Botanical references: https://www.rhs.org.uk/plants/60558/malus-domestica-f/details and https://www.rhs.org.uk/fruit/apples/grow-your-own and https://publications.naturalengland.org.uk/publication/23006"
  },
  scots_pine: {
    biomes: ["centralEuropeanGreatForest"],
    name: "Scots pine · Pinus sylvestris",
    size: [11, 11, 21],
    note: "Mature woodland Pinus sylvestris with a dark fissured lower bole, orange-red upper bark, short dead lower stubs and an irregular upper crown of paired blue-green needles. Needles are abstracted for viewing. Illustrative 21 m tree, not a measured mature maximum or a cultivar. Cones and seasonal changes are omitted. Mixed into explicit Central European great forest woodland; existing boreal, park, cemetery and volcanic pine choices remain unchanged. Botanical references: https://www.forestryengland.uk/article/scots-pine and https://www.forestresearch.gov.uk/tools-and-resources/tree-species-database/131589-scots-pine-sp-2/ and https://forestryandland.gov.scot/living-and-working/learning-and-education/trees/scots-pine"
  },
  european_hornbeam: {
    biomes: ["centralEuropeanGreatForest"],
    name: "European hornbeam · Carpinus betulus",
    size: [10, 10, 16.5],
    note: "Summer woodland Carpinus betulus with a fluted grey bole, long ascending branches, a dense ovoid crown and folded toothed leaves abstracting prominent parallel veins. Illustrative woodland dimensions, not a measured mature maximum, hedge, pollard or columnar cultivar. Fruit clusters and seasonal changes are omitted. Mixed with oak, beech and lime in the explicit Central European great forest biome; existing park and cemetery preferences remain unchanged. Botanical references: https://www.forestresearch.gov.uk/tools-and-resources/tree-species-database/hornbeam-hbm-2/ and https://www.rhs.org.uk/plants/3136/carpinus-betulus/details and https://www.keele.ac.uk/arboretum/ourtrees/speciesaccounts/hornbeam/"
  },
  pedunculate_oak: {
    biomes: ["temperateDeciduousForest", "centralEuropeanGreatForest"],
    name: "Pedunculate oak · Quercus robur",
    size: [16, 16, 18],
    note: "Summer Quercus robur with a stout furrowed grey-brown bole, crooked spreading forks, a broad irregular crown and folded lobed leaves. Illustrative woodland dimensions, not a measured mature maximum, cultivar or a model for all oak species. Acorns are omitted. The Blender edition from medium to ultra, adopted by CE, has its own branches, with leaf sprays, winter twigs and bark from one texture; the Distant edition draws the same tree as a plain shell at low. Mixed with beech and lime in explicit European woodland biomes; existing park and cemetery preferences remain unchanged. Botanical references: https://www.forestryengland.uk/tree-species/english-oak and https://www.forestresearch.gov.uk/tools-and-resources/tree-species-database/131559-pedunculate-oak-pok-2/"
  },
  european_beech: {
    biomes: ["temperateDeciduousForest", "centralEuropeanGreatForest"],
    name: "European beech · Fagus sylvatica",
    size: [13, 13, 20],
    note: "Summer woodland Fagus sylvatica with a clear smooth grey bole, ascending limbs, a domed crown and folded oval green leaves. Illustrative 20 m tree, not a measured mature maximum or a cultivar. The Blender edition from medium to ultra, adopted by CE, has its own branches, with leaf sprays, winter twigs and bark from one texture; the Distant edition draws the same tree as a plain shell at low. Mixed with oak and lime in explicit European woodland biomes; existing park and cemetery preferences remain unchanged. Botanical references: https://www.forestryengland.uk/tree-species/beech and https://www.forestresearch.gov.uk/tools-and-resources/tree-species-database/beech-be/"
  },
  garden_parkland: {
    biomes: ["grassland", "temperateDeciduousForest", "centralEuropeanGreatForest"],
    name: "Small-leaved lime · Tilia cordata",
    size: [13, 13, 13],
    note: "Open-grown summer Tilia cordata, native to western and central Europe. Tapered branching timber, root flare and individually folded heart-shaped leaves; shared with CE park trees. The Blender edition from medium to ultra, adopted by CE, draws leaf sprays and winter twigs as cards cut out of one texture. Natural tree for medieval gardens and churchyards; not a modern cultivar. Botanical reference: https://www.forestresearch.gov.uk/tools-and-resources/tree-species-database/133243-small-leaved-lime-sli/"
  },
  norway_spruce: {
    biomes: [
      "temperateDeciduousForest",
      "taiga",
      "centralEuropeanGreatForest",
      "temperateConiferousForest",
      "borealPeatland"
    ],
    name: "Norway spruce · Picea abies",
    size: [7, 7, 13],
    note: "Boreal Picea abies with a tapered trunk, whorled drooping branches, an upright leader and abstract evergreen needle sprays. Shared with CE cold-climate parks and cemeteries. Illustrative summer tree, not a measured specimen. Botanical reference: https://forest.jrc.ec.europa.eu/media/atlas/Picea_abies.pdf"
  },
  silver_birch: {
    biomes: [
      "temperateDeciduousForest",
      "taiga",
      "centralEuropeanGreatForest",
      "temperateConiferousForest",
      "borealPeatland"
    ],
    name: "Silver birch · Betula pendula",
    size: [9, 9, 12],
    note: "Summer Betula pendula with pale bark, dark basal fissures, small leaves and pendulous outer twigs. Shared with CE boreal parks. Illustrative dimensions; not a cultivar. Botanical reference: https://www.forestryengland.uk/tree-species/silver-birch"
  },
  sacred_yew: {
    name: "European yew · Taxus baccata",
    size: [12, 12, 9],
    note: "Mature untrimmed European yew (Taxus baccata), shared with CE churchyards. Broad evergreen crown, fluted reddish-brown trunk, spreading branches and folded serrated sprays abstracting two-ranked needles. Needle groups are abstracted for responsive viewing and city instancing. No modern columnar cultivar or topiary; no seasonal arils. Botanical reference: https://www.forestryengland.uk/tree-species/yew"
  },
  date_palm: {
    biomes: ["hotDesert", "savanna", "tropicalSeasonalForest", "xericShrubland", "tropicalDryForest"],
    name: "Date palm · Phoenix dactylifera",
    size: [11.6, 10, 12],
    note: "Cultivated oasis Phoenix dactylifera with a slightly leaning, leaf-base-scarred trunk, basal offshoots, glaucous pinnate fronds with V-raised leaflets and a few hanging dead fronds. The original edition shows four hanging fruit axes with tiny ochre triangular date markers on high and ultra. The Bunches edition, adopted by CE, draws six branched bunches of oval dates on their strands in the shared fruit layer: yellow khalal, brown tamar, female inflorescences in flower and cut bunch stalks after harvest; medium shows each bunch as one mass on its stalk and low omits fruit. Reusable as an isolated fruit-bearing female landscape example; managed orchard forms, age classes and male palms require separate work. Sex, pollination, seasonal ripening and yield are not simulated. Shared with CE hot-desert parks and cemeteries. Illustrative dimensions, not a measured specimen or named cultivar. Botanical references: https://www.rhs.org.uk/plants/12768/phoenix-dactylifera-f/details and https://herbaria.plants.ox.ac.uk/bol/plants400/Profiles/op/Phoenix"
  },
  date_palm_orchard: {
    name: "Date palm, grove female · Phoenix dactylifera",
    size: [10, 9.6, 11.5],
    note: "Managed fruiting female Phoenix dactylifera of the traditional irrigated oasis grove: an upright cleaned trunk with leaf bases trimmed to short, even stubs, no hanging dead fronds or basal offshoots (cut yearly and taken for planting), and eight bunches on stalks bent down below the crown in the shared fruit layer: female inflorescences in flower, yellow khalal, brown tamar and cut bunch stalks after harvest. Medium draws each bunch as one mass on its stalk; low omits fruit. Fronds and trunk follow the landscape date palm generator. Not a measured specimen or a named cultivar; pollination, bunch thinning and yield are not simulated. BV registration does not place groves in CE or change crop production. Botanical references: https://www.rhs.org.uk/plants/12768/phoenix-dactylifera-f/details and https://herbaria.plants.ox.ac.uk/bol/plants400/Profiles/op/Phoenix"
  },
  date_palm_orchard_male: {
    name: "Date palm, grove male · Phoenix dactylifera",
    size: [10, 9.6, 11.5],
    note: "Managed male Phoenix dactylifera kept in the oasis grove to pollinate the females: the same cleaned trunk and pruned crown as the grove female, with no bunches. In flower it carries erect cream inflorescences of dense florets on short strands out of split brown spathes among the leaf bases; at other times it is in leaf only. Flowering follows the timing of the date crop it pollinates. Not a measured specimen or a named male line; pollen collection, hand pollination and the male-to-female ratio of a grove are not simulated. BV registration does not place groves in CE. Botanical references: https://www.rhs.org.uk/plants/12768/phoenix-dactylifera-f/details and https://herbaria.plants.ox.ac.uk/bol/plants400/Profiles/op/Phoenix"
  },
  date_palm_orchard_young: {
    name: "Date palm, young grove palm · Phoenix dactylifera",
    size: [7.2, 6.6, 3.4],
    note: "Young Phoenix dactylifera of the oasis grove before it bears: a short, thick stem, a crown of shorter fronds rising close to the ground and two offshoots kept at the foot until they root and are separated for planting. No flowers or fruit. Not a measured specimen or a named cultivar; ages and growth rates are not simulated. BV registration does not place groves in CE. Botanical references: https://www.rhs.org.uk/plants/12768/phoenix-dactylifera-f/details and https://herbaria.plants.ox.ac.uk/bol/plants400/Profiles/op/Phoenix"
  },
  umbrella_thorn: {
    biomes: ["savanna", "tropicalSeasonalForest", "tropicalDryForest"],
    name: "Umbrella thorn acacia · Vachellia tortilis",
    size: [12.6, 12.6, 8.2],
    note: "Savanna Vachellia tortilis with a short fissured trunk forking low into ascending limbs and a flat parasol crown of tiny bipinnate leaf pads. Shared with CE savanna and dry tropical parks. Thorns and pods are below viewing scale. Illustrative dimensions. Botanical reference: https://en.wikipedia.org/wiki/Vachellia_tortilis"
  },
  saxaul: {
    biomes: ["coldDesert", "coldSteppe"],
    name: "Black saxaul · Haloxylon ammodendron",
    size: [6, 6, 5],
    note: "Cold-desert Haloxylon ammodendron: a low gnarled trunk splitting into crooked, pale fibrous stems and a sparse crown of leafless, jointed green shoots hanging in tassels. Shared with CE Central Asian desert and steppe parks and cemeteries. Illustrative dimensions. Botanical reference: https://en.wikipedia.org/wiki/Haloxylon_ammodendron"
  },
  kapok: {
    biomes: ["tropicalRainforest", "cloudForest", "floodedForest"],
    name: "Kapok · Ceiba pentandra",
    size: [22, 22, 19],
    note: "Tropical Ceiba pentandra of the kind planted in town squares: sinuous plank buttresses, a tall smooth grey bole and near-horizontal tiered limbs carrying flat layers of palmately compound leaves. Shared with CE rainforest parks and cemeteries; scaled down from forest emergents. Trunk spines and seed floss are omitted. Botanical reference: https://en.wikipedia.org/wiki/Ceiba_pentandra"
  },
  western_red_cedar: {
    biomes: ["temperateRainforest", "temperateConiferousForest"],
    name: "Western red cedar · Thuja plicata",
    size: [10, 10, 19],
    note: "Temperate-rainforest Thuja plicata with a flared, fluted base, long reddish fibrous bark strips, J-shaped limbs that droop and turn up at the tips, flat hanging fern-like sprays of scale leaves and a gently nodding leader. Shared with CE temperate-rainforest parks and cemeteries; scaled down from old-growth giants. Botanical reference: https://en.wikipedia.org/wiki/Thuja_plicata"
  },
  black_alder: {
    biomes: ["wetland", "floodedForest"],
    name: "Black alder · Alnus glutinosa",
    size: [9, 9, 14],
    note: "Wetland Alnus glutinosa grown as a carr stool: three coppice-like stems over arched, partly exposed roots, a narrow oval crown of rounded leaves with notched tips, and persistent dark woody cones. Shared with CE wetland and riparian parks and cemeteries. Illustrative dimensions. Botanical reference: https://www.woodlandtrust.org.uk/trees-woods-and-wildlife/british-trees/a-z-of-british-trees/alder/"
  },
  olive: {
    biomes: ["mediterraneanWoodlandScrub"],
    name: "Olive · Olea europaea",
    size: [10.1, 9, 7],
    note: "Aged Mediterranean Olea europaea: a short ridged bole splitting into twisting, spiralling stems and a broad open crown of narrow lance leaves in abstract grey-green and silver tones. The original edition shows tiny green and dark triangular fruit markers on high and ultra. The Drupes edition, adopted by CE, draws stalked olives in threes at leaf axils of the fruiting shoots in the shared fruit layer, green when unripe and mixed green, violet and black when ripe; high and medium keep a stable subset and low omits fruit. Reusable as an isolated aged landscape tree; pruned orchard forms and fruit close-ups require separate work. Shared with CE Mediterranean parks, cloister gardens and cemeteries. Illustrative dimensions, not a measured specimen or pruned grove cultivar. Botanical references: https://www.rhs.org.uk/plants/olives and https://www.rhs.org.uk/plants/olives/how-to-grow-olives"
  },
  olive_orchard: {
    name: "Olive, open-vase grove tree · Olea europaea",
    size: [8, 8, 4.8],
    note: "Managed Olea europaea of the traditional rain-fed Mediterranean grove, pruned to the open vase (vaso): a short clean trunk, four scaffold limbs leaning out about 45 degrees from one crotch, laterals fanning outward around an open centre, hanging fruiting shoots over a raised skirt at picking height and a low, wide crown. The grey-green and silver lance leaves follow the landscape olive. Olives hang in threes on short stalks from leaf axils of the fruiting shoots in the shared fruit layer: none visible in summer leaf, green when unripe, mixed green, violet and black when ripe; high and medium keep a stable subset and low omits fruit. Representative of hand-pruned groves from antiquity to the early modern period, not the modern hedgerow, high-density grove, a measured specimen or a named cultivar. Kept apart from the aged landscape olive, which CE woodland, parks and cemeteries draw; BV registration does not place groves in CE or change crop production. References: University of California ANR Olive Production Manual (Publication 3353), training and pruning chapters, and https://www.rhs.org.uk/plants/olives/how-to-grow-olives"
  },
  silver_fir: {
    biomes: ["montaneForest"],
    name: "Silver fir · Abies alba",
    size: [9.4, 9.4, 20],
    note: "Montane Abies alba with a smooth whitish-grey trunk, regular whorls of level branches carrying flat two-ranked needle sprays, a columnar crown rounding off at the top and upright cones on the highest branches. Shared with CE mountain-forest parks and cemeteries. Illustrative summer tree. Botanical reference: https://forest.jrc.ec.europa.eu/media/atlas/Abies_alba.pdf"
  },
  red_mangrove: {
    biomes: ["mangrove"],
    name: "Red mangrove · Rhizophora mangle",
    size: [10, 10, 8],
    note: "Tidal Rhizophora mangle: a short bole raised above the mud on arching, branching prop roots, aerial drop roots from spreading limbs, rosettes of thick glossy elliptic leaves and hanging pencil-like propagules. Prop roots sink just below ground level. Shared with CE mangrove-coast parks and cemeteries. Illustrative dimensions. Botanical reference: https://en.wikipedia.org/wiki/Rhizophora_mangle"
  },
  tamarisk: {
    biomes: ["xericShrubland"],
    name: "Tamarisk · Tamarix gallica",
    size: [8, 8, 6],
    note: "Dry-scrub Tamarix gallica: slender reddish-brown stems arching from one root crown into a loose weeping dome of grey-green, scale-leaved feathery plumes tipped with pink flower spikes. Salt and drought tolerant; shared with CE xeric-shrubland, oasis and steppe parks and cemeteries. Illustrative dimensions. Botanical reference: https://en.wikipedia.org/wiki/Tamarix_gallica"
  },
  rowan: {
    biomes: ["alpineTundra", "heathMoorland"],
    name: "Rowan · Sorbus aucuparia",
    size: [7.8, 7.8, 10],
    note: "Upland Sorbus aucuparia of heath and moor edges: a short smooth grey-brown stem, ascending limbs in a light oval crown, pinnate leaves of paired toothed leaflets and flat-topped clusters of scarlet late-summer berries. Shared with CE heath, moorland and upland parks and churchyards. Illustrative dimensions. Botanical reference: https://www.woodlandtrust.org.uk/trees-woods-and-wildlife/british-trees/a-z-of-british-trees/rowan/"
  },
  canary_pine: {
    biomes: ["volcanicBarrens", "volcanicSoil"],
    name: "Canary Island pine · Pinus canariensis",
    size: [10, 10, 17],
    note: "Pinus canariensis of volcanic slopes: thick, plated russet bark, epicormic needle tufts sprouting from the trunk after fire, irregular upturned limbs in loose tiers, long drooping needle tufts and hanging glossy brown cones. Shared with CE volcanic-barrens and volcanic-soil parks and cemeteries. Illustrative dimensions. Botanical reference: https://en.wikipedia.org/wiki/Pinus_canariensis"
  },
  mediterranean_cypress: {
    name: "Italian cypress · Cupressus sempervirens",
    size: [3, 3, 15],
    note: "Funerary Cupressus sempervirens of Mediterranean churchyards: a slim spindle-shaped column of tight, steeply ascending scale-leaf sprays around a fibrous red-brown trunk, with small round grey-brown cones set close in the foliage. Shared with CE Mediterranean cemeteries. Illustrative dimensions. Botanical reference: https://en.wikipedia.org/wiki/Cupressus_sempervirens"
  },
  oriental_evergreen: {
    name: "Chinese arborvitae · Platycladus orientalis",
    size: [6, 6, 10],
    note: "Old temple and tomb Platycladus orientalis of East Asia: a short fibrous trunk forking into several upright, slightly twisting leaders and an irregular ovoid-conical crown of flat foliage fans held vertically, edge-on to the trunk. Shared with CE East Asian cemeteries and shrine precincts. Illustrative dimensions. Botanical reference: https://en.wikipedia.org/wiki/Platycladus"
  },
  sacred_bodhi_and_fig: {
    name: "Sacred fig · Ficus religiosa",
    size: [16, 16, 11],
    note: "Temple Ficus religiosa: a short, fluted pale-grey bole, massive wide-arching limbs, a broad dome of heart-shaped leaves with long drip tips on slender stalks, and a few aerial roots from the lower limbs. Shared with CE South and Southeast Asian sacred precincts and cemeteries. Illustrative dimensions. Botanical reference: https://en.wikipedia.org/wiki/Ficus_religiosa"
  },
  peaceful_willow: {
    name: "Weeping willow · Salix babylonica",
    size: [13, 13, 10],
    note: "Salix babylonica of East Asian gardens and graveyards: a short, deeply ridged trunk, ascending main limbs and curtains of pendulous whips clothed in narrow yellow-green lance leaves hanging almost to the ground. Shared with CE cemeteries and waterside parks. Illustrative dimensions. Botanical reference: https://en.wikipedia.org/wiki/Salix_babylonica"
  },
  edo_higan_cherry: {
    name: "Edo-higan cherry · Prunus itosakura",
    size: [12, 12, 11.5],
    note: "Wild upright higan cherry of Japan: a short bole, long arching limbs and a wide crown that flowers whitish pink before its leaves. Leaves turn yellow, then red in autumn. An illustrative tree, not a measured specimen, the weeping garden form or the modern Somei-yoshino hybrid; fruit is omitted. Drawn in CE where the vegetation region is one of Japan. Botanical reference: https://en.wikipedia.org/wiki/Prunus_itosakura"
  },
  japanese_maple: {
    name: "Japanese maple · Acer palmatum",
    size: [9.6, 9.6, 8.8],
    note: "Small wood-edge Acer palmatum with a low forked stem, foliage in level tiers and leaves cut into seven lobes; yellow to deep red in autumn. An illustrative tree, not a cultivar; flowers and winged fruit are omitted. Drawn in CE where the vegetation region is one of Japan. Botanical reference: https://www.rhs.org.uk/plants/225/acer-palmatum/details"
  },
  ginkgo: {
    name: "Ginkgo · Ginkgo biloba",
    size: [10.8, 10.8, 20.5],
    note: "Temple-yard Ginkgo biloba with a straight leader, climbing limbs and fan leaves bunched on short spurs; clear yellow in autumn. An illustrative tree, not a measured specimen; seeds are omitted. Drawn in CE parks, temple yards and scenic woods where the vegetation region is one of Japan. Botanical reference: https://en.wikipedia.org/wiki/Ginkgo_biloba"
  },
  japanese_zelkova: {
    name: "Japanese zelkova · Zelkova serrata",
    size: [15.4, 15.4, 19.5],
    note: "Keyaki of Japanese villages and roads: a short grey bole that opens like a vase into many steep limbs, with toothed pointed leaves; yellow, orange and red-brown in autumn. An illustrative tree, not a cultivar. Drawn in CE where the vegetation region is one of Japan. Botanical reference: https://www.treesandshrubsonline.org/articles/zelkova/zelkova-serrata/"
  }
};

const LEVEL_LABELS: Record<string, string> = {
  ultra: "Ultra (individual foliage)",
  high: "High (reduced foliage)",
  medium: "Medium (canopy lobes)",
  low: "Low (canopy silhouette)"
};

const APPEARANCE_LABELS: Record<TreeAppearance, string> = {
  bare: "Bare branches",
  bloom: "In flower",
  leaf: "In leaf",
  turning: "Turning, green to yellow",
  unripe: "Unripe fruit",
  fruit: "Ripe fruit",
  harvested: "Harvested",
  sparse: "Sparse dry-season foliage",
  flush: "New leaves",
  autumn: "Autumn colours"
};

/** Every appearance drawn so far, plus autumn-coloured fruit and harvest for deciduous fruit trees. */
function seasons(species: TreeSpecies): MedievalModel["seasons"] {
  const drawn = treeLodProfile(species)?.seasonal;
  if (!drawn || drawn.length < 2) return undefined;
  const profile = TREE_PHENOLOGY[species];
  const options: { id: string; label: string }[] = [];
  for (const appearance of TREE_APPEARANCES) {
    if (!drawn.includes(appearance)) continue;
    options.push({ id: appearance, label: APPEARANCE_LABELS[appearance] });
    if (profile.leafHabit === "deciduous" && (appearance === "fruit" || appearance === "harvested"))
      options.push({ id: `${appearance}+autumn`, label: `${APPEARANCE_LABELS[appearance]} · autumn colours` });
  }
  const variantOf = (id: string) => {
    const variant = TREE_VARIANTS.find(entry => entry.id === id);
    if (!variant) throw new Error(`Unknown tree variant ${id}`);
    return variant;
  };
  const lookOf = (season: string): TreeAppearanceOptions => {
    const [appearance, palette] = season.split("+");
    return { appearance: appearance as TreeAppearance, autumnPalette: palette === "autumn" };
  };
  return {
    default: profile.defaultAppearance,
    options,
    create: (variantId, season) => variantOf(variantId).create(lookOf(season)),
    files(variantId, season) {
      const { files } = variantOf(variantId);
      const look = lookOf(season);
      return (
        files && {
          ready: files.ready(look),
          load: () => files.load(look),
          createOutline: () => variantOf(files.standIn).create(look)
        }
      );
    }
  };
}

export const models: MedievalModel[] = TREE_SPECIES.map(species => ({
  id: species.replaceAll("_", "-"),
  ...TREES[species],
  author: TREE_AUTHORS[species],
  task: 43,
  variants: hasTreeQualityLevels(species)
    ? TREE_VARIANTS.filter(variant => variant.family === treeFamily(species)).map(variant => ({
        ...variant,
        label: LEVEL_LABELS[variant.level]
      }))
    : undefined,
  seasons: seasons(species),
  create: () => createLandscapeTree(species)
}));
