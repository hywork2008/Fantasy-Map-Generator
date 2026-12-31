import * as THREE from "three";
import type { Author } from "@/buildings/authors";
import { FORTIFICATION_MANIFEST, type FortificationPartInfo } from "@/buildings/fortifications/fortificationManifest";
import { loadFortificationPart, setFortificationRenderer } from "@/city3d/three/fortificationAssets";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";
import { fact, sourceRow } from "../page/facts";
import { optionMenu, paragraph } from "../page/optionFields";
import { mountPlan } from "../page/planPane";
import { modelBounds, sizeText } from "./modelBounds";
import type { Viewer } from "./studyView";

type FortificationPart = Awaited<ReturnType<typeof loadFortificationPart>>;

/** The parts of docs/plan/ce-meshless-water-gates.md. */
const isWaterGate = (info: FortificationPartInfo) => /(^|[.-])water-/.test(info.id);
/** What a part of a water gate is, by the name after its style. */
const WATER_GATE_CONSTRUCTION: readonly (readonly [RegExp, string])[] = [
  [
    /water-arch/,
    "One bay of the water gate where a river passes through a town wall: an arch between two piers with cutwaters, " +
      "grooves in the jambs for its grate and a string course on which the curtain and its walk run on. Heights are " +
      "above the water; the piers go down to the bed. Proportions are interpretive."
  ],
  [
    /water-tower/,
    "The tower on each bank of a water gate, founded below the river, with openings low in its flanks onto the arches " +
      "or the boom beside it. Proportions are interpretive."
  ],
  [
    /grate/,
    "The oak grate of one bay, shod with iron. It is let down to the bed to close the river and drawn up through the " +
      "wall-walk to let boats pass. Proportions are interpretive."
  ],
  [
    /winch/,
    "The windlass that lifts a water gate's grate, on the wall-walk over its bay under a shingled roof: a drum on two " +
      "trestles, turned with handspikes. Proportions are interpretive."
  ],
  [
    /boom/,
    "One float of the boom that bars a river too deep for a gate, as between the Boom Towers of Norwich: a spiked log " +
      "bound with iron and chained to the next. Proportions are interpretive."
  ],
  [
    /water-bay/,
    "The bay of a timber wall over a river: braced piles carrying a boarded walk and a breastwork of pointed logs. " +
      "Heights are above the water. Proportions are interpretive."
  ]
];
const authorOf = (info: FortificationPartInfo): Author =>
  info.style.startsWith("timber-") || isWaterGate(info) ? "Claude Opus 5.6" : "Claude Opus 5.5";
/** What each timber part is, and why it is built so (docs/plan/timber-town-walls.md). */
const TIMBER_CONSTRUCTION: Readonly<Record<string, string>> = {
  "timber-palisade.gate":
    "The gate of a plain log palisade, as round a motte-and-bailey or a frontier village: two earth-fast posts tied " +
    "by a double head beam, raking props against the pull of the leaves, and ledged plank leaves opening inward. " +
    "Proportions are interpretive.",
  "timber-towered.watchtower":
    "A watchtower on a timber wall with a fighting walk: four earth-fast posts, log-clad toward the field and open " +
    "and braced toward the town, carrying a boarded platform under a shingled roof. The wall-walk passes through at " +
    "4.5 m. Proportions are interpretive.",
  "timber-towered.gate-tower":
    "The gate tower of a timber wall: a passage between two log-clad piers under a roofed gate chamber that joins " +
    "the wall-walks on both sides. Proportions are interpretive."
};
const LOD_LABELS = ["LOD0 · near", "LOD1 · standard distance", "LOD2 · far"];

/** Town wall parts built in Blender (docs/plan/town-wall-period-variants.md): glTF + KTX2 from the manifest. */
export function addBlenderTownWalls(viewer: Viewer): void {
  setFortificationRenderer(viewer.stage.renderer);
  const category = viewer.catalogue.category("Town wall styles (Blender)");
  for (const info of FORTIFICATION_MANIFEST.parts) {
    const button = viewer.catalogue.button(category, info.id, `${info.style} · ${info.id.split(".").pop()}`);
    button.addEventListener("click", () => void showPart(viewer, info, button));
  }
}

async function showPart(
  viewer: Viewer,
  info: FortificationPartInfo,
  button: HTMLButtonElement,
  lod = 0
): Promise<void> {
  const { layout, stage, view } = viewer;
  const study = view.begin({
    button,
    titles: ["Plan · footprint, curtain and sockets", "Sockets (red) where the curtain meets the part"]
  });
  let part: FortificationPart;
  try {
    part = await loadFortificationPart(info.id);
  } catch (error) {
    if (view.isCurrent(study)) view.appendFacts(fact("Load error", String(error)));
    return;
  }
  if (!view.isCurrent(study)) return;
  view.addOptions(
    paragraph(
      optionMenu({
        caption: "Level of detail: ",
        ariaLabel: "Level of detail",
        entries: info.lods.map((entry, index) => {
          const triangles = entry.triangles + (info.trim?.lods[index]?.triangles ?? 0);
          return [
            String(index),
            `${LOD_LABELS[index] ?? entry.name} · ${triangles.toLocaleString("en")} triangles`
          ] as const;
        }),
        value: String(lod),
        change: value => void showPart(viewer, info, button, Number(value))
      })
    )
  );
  const model = partWithSockets(part, info, lod);
  view.show(model, true);
  const { center, size } = modelBounds(model.group, true);
  stage.aimAround(center, Math.max(size.x, size.y, size.z, 1), [0.85, 0.62, 1.25]);
  mountPlan(layout.roofHost, fortificationPlanSvg(info));
  layout.levelHost.replaceChildren();
  view.appendFacts(...partFacts(info, part, size));
  for (const source of info.sources) view.appendFacts(sourceRow(source));
}

function partWithSockets(part: FortificationPart, info: FortificationPartInfo, lod: number): CityStructureMeshes {
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(part.lods[lod], part.material);
  group.add(mesh);
  const trim = part.trim ? new THREE.Mesh(part.trim.lods[lod], part.trim.material) : undefined;
  if (trim) group.add(trim);
  const markerGeometry = new THREE.SphereGeometry(0.3, 12, 8);
  const markerMaterial = new THREE.MeshLambertMaterial({ color: 0xc0392b });
  for (const socket of info.sockets) {
    const marker = new THREE.Mesh(markerGeometry, markerMaterial);
    marker.position.fromArray(socket.position);
    group.add(marker);
  }
  return {
    group,
    pickables: trim ? [mesh, trim] : [mesh],
    // The LOD geometries and material belong to the page-wide part cache; only the markers are this view's.
    dispose: () => {
      markerGeometry.dispose();
      markerMaterial.dispose();
    }
  };
}

function fortificationPlanSvg(info: FortificationPartInfo): string {
  const xs = info.footprint.map(p => p[0]),
    zs = info.footprint.map(p => p[1]);
  const minX = Math.min(...xs) - 2,
    minZ = Math.min(...zs) - 3,
    width = Math.max(...xs) + 2 - minX,
    height = Math.max(...zs) + 2 - minZ;
  const ring = info.footprint.map(([x, z]) => `${x.toFixed(2)},${z.toFixed(2)}`).join(" ");
  const curtain = info.sockets
    .flatMap(socket => (socket.kind === "curtain" ? [socket] : []))
    .map(socket => {
      const [x, , z] = socket.position;
      const half = socket.curtainWidth / 2;
      const outer = socket.side === "left" ? minX : minX + width;
      return `<rect x="${Math.min(x, outer).toFixed(2)}" y="${(z - half).toFixed(2)}" width="${Math.abs(outer - x).toFixed(2)}" height="${socket.curtainWidth}" fill="#d8d2c4" stroke="#8a8172" stroke-width="0.08"/>`;
    })
    .join("");
  const sockets = info.sockets
    .map(socket => `<circle cx="${socket.position[0]}" cy="${socket.position[2]}" r="0.35" fill="#c0392b"/>`)
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX} ${minZ} ${width} ${height}">${curtain}<polygon points="${ring}" fill="#b9b1a0" stroke="#4d463c" stroke-width="0.12"/>${sockets}</svg>`;
}

function partFacts(info: FortificationPartInfo, part: FortificationPart, size: THREE.Vector3): HTMLElement[] {
  const kib = (bytes: number) => `${(bytes / 1024).toFixed(0)} KiB`;
  const lodTriangles = (lods: readonly { name: string; triangles: number }[]) =>
    lods.map(entry => `${entry.name} ${entry.triangles.toLocaleString("en")}`).join(" · ");
  const material = FORTIFICATION_MANIFEST.materials[info.material];
  return [
    fact("Model", `${info.id} · style ${info.style}`),
    fact("Created by", authorOf(info)),
    fact("Built with", `Blender ${info.blender} script (assets-src/fortifications), seed ${info.seed}`),
    fact("LOD triangles", lodTriangles(info.lods)),
    fact("Mesh dimensions", sizeText(size)),
    fact("File", `${info.file} · ${kib(info.bytes)} (geometry and sockets, meshopt)`),
    fact(
      `Material · ${info.material}`,
      Object.entries(material.textures)
        .map(([key, texture]) => `${key} ${kib(texture.bytes)} KTX2 (PNG ${kib(texture.pngBytes)})`)
        .join(" · ")
    ),
    fact("Texture scale", `one repeat = ${material.tileMeters} m, shared by every part of the material`),
    ...(info.trim ? [fact(`Timberwork · ${info.trim.material}`, lodTriangles(info.trim.lods))] : []),
    fact(
      "Load time",
      `${part.loadMilliseconds.toFixed(0)} ms (fetch, meshopt decode, KTX2 transcode; first view only)`
    ),
    fact(
      "Construction",
      TIMBER_CONSTRUCTION[info.id] ??
        (isWaterGate(info) ? WATER_GATE_CONSTRUCTION.find(([name]) => name.test(info.id))?.[1] : undefined) ??
        "A D-shaped curtain tower of c. 1300–1450. The semicircular field face offers no corner to rams, miners or " +
          "missiles and leaves little dead ground; the straight flanks carry the curtain at an 8 m wall-walk. A " +
          "battered talus with a roll cordon thickens the foot, cross-shaped arrow loops pierce the drum in two " +
          "tiers, and three-step corbels carry a crenellated parapet whose open slots between the corbels are " +
          "stone machicolations, the successor of timber hoardings. Proportions are interpretive."
    )
  ];
}
