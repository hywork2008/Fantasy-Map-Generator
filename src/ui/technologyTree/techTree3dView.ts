/**
 * Imperative 3D technology tree view on 3d-force-graph
 * (docs/plan/technology-tree-and-erroneous-knowledge.md §3).
 *
 * Loaded with a dynamic import from the dialog so three/3d-force-graph stay out of the map's
 * initial bundle. The view owns one WebGL context and must be disposed when the dialog closes.
 */

import ForceGraph3D, { type ForceGraph3DInstance } from "3d-force-graph";
import { BufferGeometry, Line, LineBasicMaterial, Vector3 } from "three";
import SpriteText from "three-spritetext";
import { extractFocusSubgraph } from "./layout/technologyGraph";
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

export interface TechTree3dView {
  focus(id: string | null): void;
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
}

const FOCUS_DEPTH = 3;
const LABEL_DISTANCE = 260;
const DIMMED_ALPHA = 0.12;
const BACKGROUND = "#0f1420";

const endId = (end: string | ViewNode) => (typeof end === "string" ? end : end.id);

export function createTechTree3dView(container: HTMLElement, input: TechTree3dInput): TechTree3dView {
  const layout = buildTechTree3dLayout(input.graph, input.domainOrder);
  const domainById = new Map(input.graph.nodes.map(n => [n.id, n.domain ?? ""]));
  const nodes: ViewNode[] = layout.nodes.map(seed => ({ ...seed, domain: domainById.get(seed.id) ?? "" }));
  const links: ViewLink[] = input.graph.edges.map(edge => ({
    source: edge.source,
    target: edge.target,
    crossDomain: domainById.get(edge.source) !== domainById.get(edge.target)
  }));

  let focusNodes: Set<string> | null = null;
  let focusLinks: Set<string> | null = null;
  let focusId: string | null = null;
  const labels = new Map<string, SpriteText>();

  const colorOf = (id: string, alpha = 1) =>
    withAlpha(input.domainColors[domainById.get(id) ?? ""] ?? "#cccccc", alpha);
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
    .nodeThreeObjectExtend(true)
    .nodeThreeObject(node => {
      const label = new SpriteText(input.labelOf(node.id), 4, "#f2f2f2");
      label.position.set(0, 7, 0);
      label.visible = false;
      labels.set(node.id, label);
      return label;
    })
    .linkDirectionalArrowLength(3)
    .linkDirectionalArrowRelPos(1)
    .cooldownTicks(220)
    .onNodeClick(node => select(node.id))
    .onBackgroundClick(() => select(null));

  // Domains stay apart: links across domains pull weakly, links inside a domain pull normally.
  const linkForce = graph.d3Force("link") as { strength?: (fn: (link: ViewLink) => number) => unknown } | undefined;
  linkForce?.strength?.(link => (link.crossDomain ? 0.03 : 0.4));
  const charge = graph.d3Force("charge") as { strength?: (value: number) => unknown } | undefined;
  charge?.strength?.(-45);
  graph.d3Force("center", null);
  graph.d3Force("domain", createDomainForce());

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
      .nodeColor(node => colorOf(node.id, focusNodes && !focusNodes.has(node.id) ? DIMMED_ALPHA : 1))
      .nodeVal(node => (node.id === focusId ? 3 : 1.4))
      .linkColor(link => {
        const dimmed = focusLinks !== null && !focusLinks.has(linkKey(link));
        return colorOf(endId(link.source), dimmed ? DIMMED_ALPHA * 0.6 : link.crossDomain ? 0.35 : 0.6);
      })
      .linkWidth(link => (focusLinks?.has(linkKey(link)) ? 1.2 : 0))
      .linkDirectionalArrowColor(link =>
        colorOf(endId(link.source), focusLinks && !focusLinks.has(linkKey(link)) ? DIMMED_ALPHA : 0.8)
      );
  }

  function updateLabels(): void {
    const camera = graph.camera().position;
    for (const node of nodes) {
      const label = labels.get(node.id);
      if (!label) continue;
      const near = Math.hypot(node.x - camera.x, node.y - camera.y, node.z - camera.z) < LABEL_DISTANCE;
      label.visible = focusNodes ? focusNodes.has(node.id) : near;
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
    focusId = id;
    if (id === null) {
      focusNodes = null;
      focusLinks = null;
    } else {
      const sub = extractFocusSubgraph(input.graph, id, FOCUS_DEPTH);
      focusNodes = new Set(sub.nodes.map(n => n.id));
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
