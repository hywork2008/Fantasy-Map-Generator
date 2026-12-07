import type {
  CityLayout,
  CoverageReport,
  Point2D,
  ShopDot,
  ShopSpec,
  ShopTypeId,
  SimulationState
} from "../core/types";

export type EditorTool = ShopTypeId | "erase" | "roadWidth" | "roadOneWay" | "roadClose";

export interface RenderOptions {
  showComfort: boolean;
  showTraffic: boolean;
  showAgents: boolean;
  showCarts: boolean;
  showShopRadii: boolean;
  activeTool: EditorTool;
  hoverWorld: Point2D | null;
  hoverSnappedNodeId: number | null;
  hoverEdgeId: number | null;
  selectedShopId: number | null;
  shopSpecs: Record<ShopTypeId, ShopSpec>;
}

export interface CameraState {
  zoom: number;
  panX: number;
  panY: number;
}

export interface ViewportTransform {
  cx: number;
  cy: number;
  scale: number;
}

export function computeViewport(
  width: number,
  height: number,
  radiusMeters: number,
  camera: CameraState = { zoom: 1, panX: 0, panY: 0 }
): ViewportTransform {
  const pad = 42;
  const usable = Math.max(100, Math.min(width, height) - pad * 2);
  const baseScale = usable / (radiusMeters * 2.25);
  const scale = baseScale * camera.zoom;
  return {
    cx: width * 0.5 + camera.panX * scale,
    cy: height * 0.5 + camera.panY * scale,
    scale
  };
}

export function screenToWorld(sx: number, sy: number, vp: ViewportTransform): Point2D {
  return {
    x: (sx - vp.cx) / vp.scale,
    y: (sy - vp.cy) / vp.scale
  };
}

function isShopTool(tool: EditorTool): tool is ShopTypeId {
  return tool !== "erase" && tool !== "roadWidth" && tool !== "roadOneWay" && tool !== "roadClose";
}

function isRoadTool(tool: EditorTool): boolean {
  return tool === "roadWidth" || tool === "roadOneWay" || tool === "roadClose";
}

function comfortColor(comfort: number): string {
  const c = Math.max(0, Math.min(1, comfort));
  if (c < 0.5) {
    const t = c * 2;
    const r = Math.round(239 + (234 - 239) * t);
    const g = Math.round(68 + (179 - 68) * t);
    const b = Math.round(68 + (8 - 68) * t);
    return `rgb(${r},${g},${b})`;
  }
  const t = (c - 0.5) * 2;
  const r = Math.round(234 + (34 - 234) * t);
  const g = Math.round(179 + (197 - 179) * t);
  const b = Math.round(8 + (94 - 8) * t);
  return `rgb(${r},${g},${b})`;
}

function trafficColor(congestion: number): string {
  const c = Math.max(0, Math.min(1.5, congestion));
  if (c < 0.15) return "#243249";
  if (c < 0.55) {
    const t = (c - 0.15) / 0.4;
    const r = Math.round(36 + (56 - 36) * t);
    const g = Math.round(50 + (189 - 50) * t);
    const b = Math.round(73 + (248 - 73) * t);
    return `rgb(${r},${g},${b})`;
  }
  if (c < 1.0) {
    const t = (c - 0.55) / 0.45;
    const r = Math.round(56 + (234 - 56) * t);
    const g = Math.round(189 + (179 - 189) * t);
    const b = Math.round(248 + (8 - 248) * t);
    return `rgb(${r},${g},${b})`;
  }
  const t = Math.min(1, (c - 1.0) / 0.5);
  const r = Math.round(234 + (239 - 234) * t);
  const g = Math.round(179 + (68 - 179) * t);
  const b = Math.round(8 + (68 - 8) * t);
  return `rgb(${r},${g},${b})`;
}

export function renderCitySimulator(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  layout: CityLayout,
  shops: readonly ShopDot[],
  coverage: CoverageReport,
  sim: SimulationState,
  options: RenderOptions,
  camera: CameraState = { zoom: 1, panX: 0, panY: 0 }
): ViewportTransform {
  const vp = computeViewport(width, height, layout.radiusMeters, camera);
  const specs = options.shopSpecs;

  ctx.save();
  ctx.fillStyle = "#0b1120";
  ctx.fillRect(0, 0, width, height);

  ctx.translate(vp.cx, vp.cy);
  ctx.scale(vp.scale, vp.scale);

  // Subtle background grid (every 100m)
  ctx.strokeStyle = "rgba(148, 163, 184, 0.06)";
  ctx.lineWidth = 1 / vp.scale;
  const gridExtent = Math.ceil(layout.radiusMeters * 1.3);
  ctx.beginPath();
  for (let m = -gridExtent; m <= gridExtent; m += 100) {
    ctx.moveTo(m, -gridExtent);
    ctx.lineTo(m, gridExtent);
    ctx.moveTo(-gridExtent, m);
    ctx.lineTo(gridExtent, m);
  }
  ctx.stroke();

  // City interior fill & wall outline
  if (layout.wallPolygon.length >= 3) {
    ctx.beginPath();
    ctx.moveTo(layout.wallPolygon[0].x, layout.wallPolygon[0].y);
    for (let i = 1; i < layout.wallPolygon.length; i++) {
      ctx.lineTo(layout.wallPolygon[i].x, layout.wallPolygon[i].y);
    }
    ctx.closePath();
    ctx.fillStyle = "#111b2e";
    ctx.fill();
    ctx.strokeStyle = "#64748b";
    ctx.lineWidth = Math.max(4, 3.2 / vp.scale);
    ctx.lineJoin = "round";
    ctx.stroke();
  }

  // Houses drawn beneath roads so road surfaces and traffic remain clearly visible in dense centers
  const houseRadius = Math.min(4.0, Math.max(1.4, 2.5 / vp.scale));
  for (let i = 0; i < layout.houses.length; i++) {
    const house = layout.houses[i];
    const cov = coverage.houses[i];
    ctx.beginPath();
    ctx.arc(house.x, house.y, houseRadius, 0, Math.PI * 2);
    ctx.fillStyle = options.showComfort ? comfortColor(cov?.comfort ?? 0) : "#64748b";
    ctx.fill();
  }

  // Roads (wider than resident dots)
  ctx.lineCap = "round";
  for (let i = 0; i < layout.edges.length; i++) {
    const edge = layout.edges[i];
    const a = layout.nodes[edge.a];
    const b = layout.nodes[edge.b];

    if (edge.closed) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = "rgba(127, 29, 29, 0.65)";
      ctx.lineWidth = edge.widthMeters * 0.85;
      ctx.setLineDash([6, 5]);
      ctx.stroke();
      ctx.restore();
    } else {
      // Road casing
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = "#1e293b";
      ctx.lineWidth = edge.widthMeters;
      ctx.stroke();

      // Inner surface or traffic heatmap
      if (options.showTraffic) {
        const congestion = sim.edgeCongestion[i] ?? 0;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = trafficColor(congestion);
        ctx.lineWidth = Math.max(2.5, edge.widthMeters * 0.72);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = edge.kind === "arterial" ? "#334155" : "#273549";
        ctx.lineWidth = Math.max(2, edge.widthMeters * 0.68);
        ctx.stroke();
      }
    }

    // Hover highlight for road editing tools
    if (isRoadTool(options.activeTool) && options.hoverEdgeId === edge.id) {
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = "rgba(56, 189, 248, 0.75)";
      ctx.lineWidth = edge.widthMeters + 3.5;
      ctx.stroke();
    }

    // Closed cross marker or one-way chevron arrow
    const mx = (a.x + b.x) * 0.5;
    const my = (a.y + b.y) * 0.5;
    if (edge.closed) {
      const r = 4.2;
      ctx.beginPath();
      ctx.moveTo(mx - r, my - r);
      ctx.lineTo(mx + r, my + r);
      ctx.moveTo(mx + r, my - r);
      ctx.lineTo(mx - r, my + r);
      ctx.strokeStyle = "#f87171";
      ctx.lineWidth = 2.0;
      ctx.stroke();
    } else if (edge.oneWay === 1 || edge.oneWay === -1) {
      const angle = edge.oneWay === 1 ? Math.atan2(b.y - a.y, b.x - a.x) : Math.atan2(a.y - b.y, a.x - b.x);
      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(-3.5, -3.5);
      ctx.lineTo(3.5, 0);
      ctx.lineTo(-3.5, 3.5);
      ctx.strokeStyle = "#f8fafc";
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.restore();
    }
  }

  // Gates
  for (const gate of layout.gates) {
    ctx.beginPath();
    ctx.arc(gate.x, gate.y, 7.5, 0, Math.PI * 2);
    ctx.fillStyle = "#0f172a";
    ctx.fill();
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }

  // Optional shop service / disamenity radius rings
  if (options.showShopRadii) {
    for (const shop of shops) {
      const spec = specs[shop.type];
      ctx.save();
      if (spec.serviceRadiusMeters > 0) {
        ctx.beginPath();
        ctx.arc(shop.x, shop.y, spec.serviceRadiusMeters, 0, Math.PI * 2);
        ctx.strokeStyle = `${spec.color}44`;
        ctx.lineWidth = 1.6 / vp.scale;
        ctx.setLineDash([6 / vp.scale, 5 / vp.scale]);
        ctx.stroke();
      }

      if (spec.disamenityRadiusMeters > 0) {
        ctx.beginPath();
        ctx.arc(shop.x, shop.y, spec.disamenityRadiusMeters, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(239, 68, 68, 0.08)";
        ctx.fill();
        ctx.strokeStyle = "rgba(239, 68, 68, 0.48)";
        ctx.lineWidth = 1.6 / vp.scale;
        ctx.setLineDash([6 / vp.scale, 5 / vp.scale]);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  // Resident moving dots
  if (options.showAgents) {
    const dotRadius = Math.min(2.6, Math.max(1.0, 2.1 / vp.scale));
    for (const agent of sim.agents) {
      if (agent.phase === "idle" || agent.phase === "atShop") continue;
      let px: number;
      let py: number;
      if (agent.currentEdgeId !== -1) {
        const edge = layout.edges[agent.currentEdgeId];
        const a = layout.nodes[agent.currentNodeId];
        const b = layout.nodes[agent.nextNodeId];
        const t = agent.edgeProgress;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        const offset = agent.laneOffset * (edge.widthMeters * 0.42);
        px = a.x + dx * t + nx * offset;
        py = a.y + dy * t + ny * offset;
      } else {
        const node = layout.nodes[agent.currentNodeId];
        px = node.x;
        py = node.y;
      }

      ctx.beginPath();
      ctx.arc(px, py, dotRadius, 0, Math.PI * 2);
      if (!agent.satisfied) {
        ctx.fillStyle = "#f97316";
      } else if (agent.phase === "toShop") {
        ctx.fillStyle = specs[agent.targetType].color;
      } else {
        ctx.fillStyle = "#e2e8f0";
      }
      ctx.fill();
    }
  }

  // Logistics cart dots (larger rectangular oriented icons)
  if (options.showCarts) {
    const cartLen = Math.min(7.5, Math.max(3.2, 5.5 / vp.scale));
    const cartWid = Math.min(4.2, Math.max(1.8, 3.2 / vp.scale));
    for (const cart of sim.carts) {
      if (cart.phase === "idle" || cart.phase === "unloading") continue;
      let px: number;
      let py: number;
      let angle = 0;
      if (cart.currentEdgeId !== -1) {
        const edge = layout.edges[cart.currentEdgeId];
        const a = layout.nodes[cart.currentNodeId];
        const b = layout.nodes[cart.nextNodeId];
        const t = cart.edgeProgress;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        const offset = cart.laneOffset * (edge.widthMeters * 0.35);
        px = a.x + dx * t + nx * offset;
        py = a.y + dy * t + ny * offset;
        angle = Math.atan2(dy, dx);
      } else {
        const node = layout.nodes[cart.currentNodeId];
        px = node.x;
        py = node.y;
      }

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(angle);
      ctx.fillStyle = cart.carryingGoods ? "#fde047" : "#cbd5e1";
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 1.1 / vp.scale;
      ctx.fillRect(-cartLen * 0.5, -cartWid * 0.5, cartLen, cartWid);
      ctx.strokeRect(-cartLen * 0.5, -cartWid * 0.5, cartLen, cartWid);
      ctx.restore();
    }
  }

  // Shops / facilities (circle = service, square = industry/logistics, diamond = nuisance)
  const loadByShop = new Map(coverage.shops.map(s => [s.shopId, s]));
  const shopRadius = Math.min(7.5, Math.max(3.2, 5.0 / vp.scale));
  for (const shop of shops) {
    const spec = specs[shop.type];
    const load = loadByShop.get(shop.id);
    const util = load?.utilization ?? 0;

    if (spec.role === "service" && util > 0) {
      ctx.beginPath();
      ctx.arc(shop.x, shop.y, shopRadius + 1.8, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, util));
      ctx.strokeStyle = util >= 0.95 ? "#ef4444" : "#f8fafc";
      ctx.lineWidth = Math.min(2.0, Math.max(1.0, 1.6 / vp.scale));
      ctx.stroke();
    }

    ctx.beginPath();
    if (spec.role === "nuisance") {
      const r = shopRadius * 1.15;
      ctx.moveTo(shop.x, shop.y - r);
      ctx.lineTo(shop.x + r, shop.y);
      ctx.lineTo(shop.x, shop.y + r);
      ctx.lineTo(shop.x - r, shop.y);
      ctx.closePath();
    } else if (spec.role === "industry") {
      const r = shopRadius * 0.9;
      ctx.rect(shop.x - r, shop.y - r, r * 2, r * 2);
    } else {
      ctx.arc(shop.x, shop.y, shopRadius, 0, Math.PI * 2);
    }
    ctx.fillStyle = spec.color;
    ctx.fill();
    ctx.strokeStyle = shop.id === options.selectedShopId ? "#ffffff" : spec.role === "nuisance" ? "#fca5a5" : "#0f172a";
    ctx.lineWidth = Math.min(2.0, (shop.id === options.selectedShopId ? 2.2 : 1.3) / vp.scale);
    ctx.stroke();
  }

  // Placement preview on hover
  if (options.hoverWorld && isShopTool(options.activeTool)) {
    const spec = specs[options.activeTool];
    const snapNode = options.hoverSnappedNodeId != null ? layout.nodes[options.hoverSnappedNodeId] : null;
    ctx.save();
    if (spec.serviceRadiusMeters > 0) {
      ctx.beginPath();
      ctx.arc(options.hoverWorld.x, options.hoverWorld.y, spec.serviceRadiusMeters, 0, Math.PI * 2);
      ctx.fillStyle = `${spec.color}14`;
      ctx.fill();
      ctx.strokeStyle = `${spec.color}aa`;
      ctx.lineWidth = 1.6 / vp.scale;
      ctx.setLineDash([5 / vp.scale, 4 / vp.scale]);
      ctx.stroke();
    }

    if (spec.disamenityRadiusMeters > 0) {
      ctx.beginPath();
      ctx.arc(options.hoverWorld.x, options.hoverWorld.y, spec.disamenityRadiusMeters, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(239, 68, 68, 0.14)";
      ctx.fill();
      ctx.strokeStyle = "rgba(239, 68, 68, 0.8)";
      ctx.lineWidth = 1.6 / vp.scale;
      ctx.setLineDash([5 / vp.scale, 4 / vp.scale]);
      ctx.stroke();
    }

    if (snapNode) {
      ctx.beginPath();
      ctx.moveTo(options.hoverWorld.x, options.hoverWorld.y);
      ctx.lineTo(snapNode.x, snapNode.y);
      ctx.setLineDash([]);
      ctx.strokeStyle = "rgba(226, 232, 240, 0.45)";
      ctx.lineWidth = 1.4 / vp.scale;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(options.hoverWorld.x, options.hoverWorld.y, shopRadius, 0, Math.PI * 2);
    ctx.fillStyle = `${spec.color}cc`;
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.5 / vp.scale;
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
  return vp;
}
