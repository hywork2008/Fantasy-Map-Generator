/**
 * Imperative 3D technology tree view on 3d-force-graph
 * (docs/plan/technology-tree-and-erroneous-knowledge.md §3).
 *
 * Loaded with a dynamic import from the dialog so three/3d-force-graph stay out of the map's
 * initial bundle. The view owns one WebGL context and must be disposed when the dialog closes.
 */

import ForceGraph3D, { type ForceGraph3DInstance } from "3d-force-graph";
import {
  BufferGeometry,
  Color,
  Group,
  Line,
  LineBasicMaterial,
  Mesh,
  MeshLambertMaterial,
  OctahedronGeometry,
  Vector3
} from "three";
import SpriteText from "three-spritetext";
import type { TechnologyStage } from "../../generators/technologyTypes";
import { stageTint } from "./domainColors";
import { extractFocusSubgraph, selectLandmarks } from "./layout/technologyGraph";
import { buildTechTree3dLayout, createDomainForce } from "./layout/tree3dLayout";
import type { TechGraph } from "./layout/types";

export interface TechTree3dInput {
  graph: TechGraph;
  domainOrder: readonly string[];
  domainColors: Readonly<Record<string, string>>;
  labelOf: (id: string) => string;
  eraLabelOf: (era: number) => string;
  onSelect: (id: string | null) => void;
}

/** Per-State coloring and filtering; both optional. */
export interface TechTree3dAppearance {
  /** Stage of each technology for the chosen State; omitted = plain domain colors. */
  stageOf?: (id: string) => TechnologyStage;
  /** Filter; nodes it rejects are dimmed, not removed, so the shape stays put. */
  matches?: (id: string) => boolean;
  /** Abandonment (0..1) of erroneous knowledge for the chosen State; abandoned practice fades. */
  abandonmentOf?: (id: string) => number;
}

export interface TechTree3dView {
  focus(id: string | null): void;
  setAppearance(appearance: TechTree3dAppearance): void;
  resize(width: number, height: number): void;
  dispose(): void;
}

interface ViewNode {
  id: string;
  domain: string;
  fx: number;
  x: number;
  y: number;
  z: number;
  targetY: number;
  targetZ: number;
}

interface ViewLink {
  source: string | ViewNode;
  target: string | ViewNode;
  crossDomain: boolean;
  /** Prerequisites place the tree; supersession links (replacing → erroneous) are display only. */
  kind: "prerequisite" | "supersession";
}

const FOCUS_DEPTH = 3;
/** Technologies with at least this many successors keep their names in the overview. */
const LANDMARK_SUCCESSORS = 4;
const LABEL_DISTANCE = 260;
// Force tuning (docs/plan/technology-tree-and-erroneous-knowledge.md §3.3): cross-domain links
// barely pull, so each domain holds its own angle around the time axis.
const DOMAIN_LINK_STRENGTH = 0.4;
const CROSS_DOMAIN_LINK_STRENGTH = 0.01;
const CHARGE_STRENGTH = -30;
const DOMAIN_PULL_STRENGTH = 0.15;
const DIMMED_ALPHA = 0.06;
const BACKGROUND = "#0f1420";
const SUPERSESSION_COLOR = "#ff5a5a";
/** Opacity an erroneous node keeps once fully abandoned, so the record of it stays visible. */
const ABANDONED_OPACITY = 0.3;

const endId = (end: string | ViewNode) => (typeof end === "string" ? end : end.id);

export function createTechTree3dView(container: HTMLElement, input: TechTree3dInput): TechTree3dView {
  const layout = buildTechTree3dLayout(input.graph, input.domainOrder);
  const domainById = new Map(input.graph.nodes.map(n => [n.id, n.domain ?? ""]));
  const nodes: ViewNode[] = layout.nodes.map(seed => ({ ...seed, domain: domainById.get(seed.id) ?? "" }));
  const links: ViewLink[] = [
    ...input.graph.edges.map(edge => ({
      source: edge.source,
      target: edge.target,
      crossDomain: domainById.get(edge.source) !== domainById.get(edge.target),
      kind: "prerequisite" as const
    })),
    ...(input.graph.supersessions ?? []).map(edge => ({
      source: edge.source,
      target: edge.target,
      crossDomain: false,
      kind: "supersession" as const
    }))
  ];
  const erroneous = new Set(input.graph.nodes.filter(n => n.validity && n.validity !== "sound").map(n => n.id));
  /** Each erroneous node's replacing knowledge and vice versa, so a focus keeps both in view. */
  const supersessionPartners = new Map<string, string[]>();
  for (const edge of input.graph.supersessions ?? []) {
    supersessionPartners.set(edge.source, [...(supersessionPartners.get(edge.source) ?? []), edge.target]);
    supersessionPartners.set(edge.target, [...(supersessionPartners.get(edge.target) ?? []), edge.source]);
  }
  const octahedra = new Map<string, Mesh<OctahedronGeometry, MeshLambertMaterial>>();

  let focusNodes: Set<string> | null = null;
  let focusLinks: Set<string> | null = null;
  let focusId: string | null = null;
  let appearance: TechTree3dAppearance = {};
  const labels = new Map<string, SpriteText>();
  const landmarks = selectLandmarks(input.graph, LANDMARK_SUCCESSORS);

  const domainHexOf = (id: string) => input.domainColors[domainById.get(id) ?? ""] ?? "#cccccc";
  const colorOf = (id: string, alpha = 1) => withAlpha(domainHexOf(id), alpha);
  const nodeHexOf = (id: string) =>
    appearance.stageOf ? stageTint(domainHexOf(id), appearance.stageOf(id)) : domainHexOf(id);
  /** Shown at full strength: inside the focus (if any) and passing the filter (if any). */
  const isLit = (id: string) => (!focusNodes || focusNodes.has(id)) && (appearance.matches?.(id) ?? true);
  const linkKey = (link: ViewLink) => `${endId(link.source)}->${endId(link.target)}`;

  // The constructor is not generic; the instance is typed to this view's node/link shapes.
  const graph = new ForceGraph3D(container, { controlType: "orbit" }) as unknown as ForceGraph3DInstance<
    ViewNode,
    ViewLink
  >;
  graph
    .backgroundColor(BACKGROUND)
    .showNavInfo(false)
    .numDimensions(3)
    .nodeId("id")
    .nodeRelSize(4)
    .nodeLabel(node => escapeHtml(input.labelOf(node.id)))
    // Erroneous knowledge replaces the default sphere with an octahedron; others extend it.
    .nodeThreeObjectExtend(node => !erroneous.has(node.id))
    .nodeThreeObject(node => {
      // Landmarks are read from the overview distance, so their names are larger.
      const landmark = landmarks.has(node.id);
      const label = new SpriteText(input.labelOf(node.id), landmark ? 11 : 4, landmark ? "#ffffff" : "#f2f2f2");
      label.position.set(0, landmark ? 11 : 7, 0);
      label.visible = false;
      labels.set(node.id, label);
      if (!erroneous.has(node.id)) return label;
      const mesh = new Mesh(new OctahedronGeometry(6), new MeshLambertMaterial({ transparent: true }));
      octahedra.set(node.id, mesh);
      const group = new Group();
      group.add(mesh, label);
      return group;
    })
    .linkDirectionalArrowLength(3)
    .linkDirectionalArrowRelPos(1)
    .cooldownTicks(220)
    .onNodeClick(node => select(node.id))
    .onBackgroundClick(() => select(null));

  // Domains stay apart: links across domains pull weakly, links inside a domain pull normally.
  const linkForce = graph.d3Force("link") as { strength?: (fn: (link: ViewLink) => number) => unknown } | undefined;
  linkForce?.strength?.(link =>
    link.kind === "supersession" ? 0 : link.crossDomain ? CROSS_DOMAIN_LINK_STRENGTH : DOMAIN_LINK_STRENGTH
  );
  const charge = graph.d3Force("charge") as { strength?: (value: number) => unknown } | undefined;
  charge?.strength?.(CHARGE_STRENGTH);
  graph.d3Force("center", null);
  graph.d3Force("domain", createDomainForce(DOMAIN_PULL_STRENGTH));

  applyStyles();
  graph.graphData({ nodes, links });
  // Oblique start so the cylinder reads as 3D; zoomToFit keeps this direction.
  graph.cameraPosition({ x: -260, y: 320, z: 760 }, { x: 0, y: 0, z: 0 });
  addEraMarkers();

  let fitted = false;
  graph.onEngineStop(() => {
    if (!fitted) {
      fitted = true;
      graph.zoomToFit(600, 40);
      window.setTimeout(updateLabels, 650);
    } else {
      updateLabels();
    }
  });
  const controls = graph.controls() as { addEventListener?: (type: string, fn: () => void) => void };
  controls.addEventListener?.("change", updateLabels);

  function applyStyles(): void {
    graph
      .nodeColor(node => withAlpha(nodeHexOf(node.id), isLit(node.id) ? 1 : DIMMED_ALPHA))
      .nodeVal(node => (node.id === focusId ? 3 : appearance.stageOf?.(node.id) === "diffused" ? 1.9 : 1.4))
      .linkColor(link => {
        if (link.kind === "supersession") return withAlpha(SUPERSESSION_COLOR, isLinkLit(link) ? 0.85 : DIMMED_ALPHA);
        const alpha = !isLinkLit(link) ? DIMMED_ALPHA * 0.6 : link.crossDomain ? 0.35 : 0.6;
        return colorOf(endId(link.source), alpha);
      })
      .linkWidth(link => (link.kind === "supersession" ? 0.8 : focusLinks?.has(linkKey(link)) ? 1.2 : 0))
      .linkDirectionalArrowColor(link =>
        link.kind === "supersession"
          ? withAlpha(SUPERSESSION_COLOR, isLinkLit(link) ? 0.9 : DIMMED_ALPHA)
          : colorOf(endId(link.source), isLinkLit(link) ? 0.8 : DIMMED_ALPHA)
      )
      // Particles run from the replacing knowledge to the practice it wears away.
      .linkDirectionalParticles(link => (link.kind === "supersession" && isLinkLit(link) ? 3 : 0))
      .linkDirectionalParticleSpeed(0.006)
      .linkDirectionalParticleWidth(1.6)
      .linkDirectionalParticleColor(() => SUPERSESSION_COLOR);
    for (const [id, mesh] of octahedra) {
      const abandonment = appearance.abandonmentOf?.(id) ?? 0;
      mesh.material.color = new Color(nodeHexOf(id));
      mesh.material.opacity = isLit(id) ? 1 - (1 - ABANDONED_OPACITY) * abandonment : DIMMED_ALPHA;
      mesh.scale.setScalar(id === focusId ? 1.4 : 1);
    }
  }

  function isLinkLit(link: ViewLink): boolean {
    const inFocus =
      focusLinks === null ||
      focusLinks.has(linkKey(link)) ||
      (link.kind === "supersession" && (endId(link.source) === focusId || endId(link.target) === focusId));
    return inFocus && isLit(endId(link.source)) && isLit(endId(link.target));
  }

  function updateLabels(): void {
    const camera = graph.camera().position;
    for (const node of nodes) {
      const label = labels.get(node.id);
      if (!label) continue;
      const near = Math.hypot(node.x - camera.x, node.y - camera.y, node.z - camera.z) < LABEL_DISTANCE;
      label.visible = focusNodes
        ? focusNodes.has(node.id)
        : (near || landmarks.has(node.id)) && (appearance.matches?.(node.id) ?? true);
    }
  }

  function addEraMarkers(): void {
    const scene = graph.scene();
    const ringRadius = 260;
    layout.eraBands.forEach((band, i) => {
      const next = layout.eraBands[i + 1];
      if (next) {
        const x = (band.xEnd + next.xStart) / 2;
        const points: Vector3[] = [];
        for (let k = 0; k <= 64; k++) {
          const t = (k / 64) * Math.PI * 2;
          points.push(new Vector3(x, Math.cos(t) * ringRadius, Math.sin(t) * ringRadius));
        }
        scene.add(
          new Line(
            new BufferGeometry().setFromPoints(points),
            new LineBasicMaterial({ color: 0x5a6475, transparent: true, opacity: 0.45 })
          )
        );
      }
      const label = new SpriteText(input.eraLabelOf(band.era), 9, "#9aa6b8");
      label.position.set((band.xStart + band.xEnd) / 2, ringRadius + 24, 0);
      scene.add(label);
    });
  }

  function select(id: string | null): void {
    const wasFocused = focusId !== null;
    focusId = id;
    if (id === null) {
      focusNodes = null;
      focusLinks = null;
      // Leaving a focus returns to the whole tree, not the zoomed-in spot.
      if (wasFocused) graph.zoomToFit(900, 40);
    } else {
      const sub = extractFocusSubgraph(input.graph, id, FOCUS_DEPTH);
      focusNodes = new Set([...sub.nodes.map(n => n.id), ...(supersessionPartners.get(id) ?? [])]);
      focusLinks = new Set(sub.edges.map(e => `${e.source}->${e.target}`));
      const node = nodes.find(n => n.id === id);
      if (node) {
        const radial = Math.hypot(node.y, node.z) || 1;
        const distance = 170;
        graph.cameraPosition(
          { x: node.x - 60, y: node.y + (node.y / radial) * distance, z: node.z + (node.z / radial) * distance },
          { x: node.x, y: node.y, z: node.z },
          900
        );
      }
    }
    applyStyles();
    updateLabels();
    input.onSelect(id);
  }

  return {
    focus: select,
    setAppearance(next) {
      appearance = next;
      applyStyles();
      updateLabels();
    },
    resize(width, height) {
      graph.width(width).height(height);
    },
    dispose() {
      graph.pauseAnimation();
      const renderer = graph.renderer();
      graph._destructor();
      renderer.dispose();
      renderer.forceContextLoss();
      container.replaceChildren();
    }
  };
}

function withAlpha(hex: string, alpha: number): string {
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(value >> 16) & 255},${(value >> 8) & 255},${value & 255},${alpha})`;
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch] as string);
}
