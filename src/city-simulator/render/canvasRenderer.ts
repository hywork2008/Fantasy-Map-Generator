import {
  type CityLayout,
  type CoverageReport,
  type Point2D,
  SHOP_SPECS,
  type ShopDot,
  type ShopTypeId,
  type SimulationState
} from "../core/types";

export interface RenderOptions {
  showComfort: boolean;
  showTraffic: boolean;
  showAgents: boolean;
  showShopRadii: boolean;
  activeTool: ShopTypeId | "erase";
  hoverWorld: Point2D | null;
  hoverSnappedNodeId: number | null;
  selectedShopId: number | null;
}

export interface ViewportTransform {
  cx: number;
  cy: number;
  scale: number;
}

export function computeViewport(width: number, height: number, radiusMeters: number): ViewportTransform {
  const pad = 42;
  const usable = Math.max(100, Math.min(width, height) - pad * 2);
  const scale = usable / (radiusMeters * 2.25);
  return { cx: width * 0.5, cy: height * 0.5, scale };
}

export function screenToWorld(sx: number, sy: number, vp: ViewportTransform): Point2D {
  return {
    x: (sx - vp.cx) / vp.scale,
    y: (sy - vp.cy) / vp.scale
  };
}

function comfortColor(comfort: number): string {
  const c = Math.max(0, Math.min(1, comfort));
  // Red (#ef4444) -> Yellow (#eab308) -> Green (#22c55e)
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
  options: RenderOptions
): ViewportTransform {
  const vp = computeViewport(width, height, layout.radiusMeters);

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

  // Roads (wider than resident dots)
  ctx.lineCap = "round";
  for (let i = 0; i < layout.edges.length; i++) {
    const edge = layout.edges[i];
    const a = layout.nodes[edge.a];
    const b = layout.nodes[edge.b];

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

  // Optional shop service radius rings
  if (options.showShopRadii) {
    for (const shop of shops) {
      const spec = SHOP_SPECS[shop.type];
      ctx.save();
      ctx.beginPath();
      ctx.arc(shop.x, shop.y, spec.serviceRadiusMeters, 0, Math.PI * 2);
      ctx.strokeStyle = `${spec.color}44`;
      ctx.lineWidth = 1.6 / vp.scale;
      ctx.setLineDash([6 / vp.scale, 5 / vp.scale]);
      ctx.stroke();

      if (spec.disamenityRadiusMeters > 0) {
        ctx.beginPath();
        ctx.arc(shop.x, shop.y, spec.disamenityRadiusMeters, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(239, 68, 68, 0.08)";
        ctx.fill();
        ctx.strokeStyle = "rgba(239, 68, 68, 0.45)";
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  // Houses (pixel-like dots colored by comfort)
  const houseRadius = Math.max(2.8, 3.2 / vp.scale);
  for (let i = 0; i < layout.houses.length; i++) {
    const house = layout.houses[i];
    const cov = coverage.houses[i];
    ctx.beginPath();
    ctx.arc(house.x, house.y, houseRadius, 0, Math.PI * 2);
    ctx.fillStyle = options.showComfort ? comfortColor(cov?.comfort ?? 0) : "#64748b";
    ctx.fill();
  }

  // Resident moving dots (Zombies Aren't Real style flow particles)
  if (options.showAgents) {
    const dotRadius = Math.max(1.8, 2.0 / vp.scale);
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
        ctx.fillStyle = SHOP_SPECS[agent.targetType].color;
      } else {
        ctx.fillStyle = "#e2e8f0";
      }
      ctx.fill();
    }
  }

  // Shops (larger colored dots with capacity utilization arc)
  const loadByShop = new Map(coverage.shops.map(s => [s.shopId, s]));
  const shopRadius = Math.max(5.8, 6.2 / vp.scale);
  for (const shop of shops) {
    const spec = SHOP_SPECS[shop.type];
    const load = loadByShop.get(shop.id);
    const util = load?.utilization ?? 0;

    // Utilization outer ring
    if (util > 0) {
      ctx.beginPath();
      ctx.arc(shop.x, shop.y, shopRadius + 2.4, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, util));
      ctx.strokeStyle = util >= 0.95 ? "#ef4444" : "#f8fafc";
      ctx.lineWidth = 2.0;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(shop.x, shop.y, shopRadius, 0, Math.PI * 2);
    ctx.fillStyle = spec.color;
    ctx.fill();
    ctx.strokeStyle = shop.id === options.selectedShopId ? "#ffffff" : "#0f172a";
    ctx.lineWidth = shop.id === options.selectedShopId ? 2.4 : 1.5;
    ctx.stroke();
  }

  // Placement preview on hover
  if (options.hoverWorld && options.activeTool !== "erase") {
    const spec = SHOP_SPECS[options.activeTool];
    const snapNode = options.hoverSnappedNodeId != null ? layout.nodes[options.hoverSnappedNodeId] : null;
    ctx.save();
    ctx.beginPath();
    ctx.arc(options.hoverWorld.x, options.hoverWorld.y, spec.serviceRadiusMeters, 0, Math.PI * 2);
    ctx.fillStyle = `${spec.color}14`;
    ctx.fill();
    ctx.strokeStyle = `${spec.color}aa`;
    ctx.lineWidth = 1.6 / vp.scale;
    ctx.setLineDash([5 / vp.scale, 4 / vp.scale]);
    ctx.stroke();

    if (spec.disamenityRadiusMeters > 0) {
      ctx.beginPath();
      ctx.arc(options.hoverWorld.x, options.hoverWorld.y, spec.disamenityRadiusMeters, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(239, 68, 68, 0.14)";
      ctx.fill();
      ctx.strokeStyle = "rgba(239, 68, 68, 0.8)";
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
