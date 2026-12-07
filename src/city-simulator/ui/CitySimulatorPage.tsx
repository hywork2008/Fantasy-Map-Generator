import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { type CeImportResult, parseAndImportCeJson } from "../core/ceImport";
import { computeAllNodeNextHops, evaluateCoverage } from "../core/coverage";
import { loadCitySimulatorHandoff } from "../core/handoff";
import {
  buildEdgeClusteredShops,
  buildSpreadShops,
  cycleRoadEdgeOneWay,
  cycleRoadEdgeWidth,
  findNearestRoadEdge,
  findNearestRoadNode,
  generateCityLayout,
  pointInPolygon,
  toggleRoadEdgeClosed
} from "../core/presets";
import { buildEdgeLookup, createSimulationState, stepSimulation } from "../core/simulation";
import {
  cloneShopSpecs,
  type FacilityRole,
  type Point2D,
  type RoadEdge,
  SHOP_SPECS,
  SHOP_TYPE_ORDER,
  type ShopDot,
  type ShopSpec,
  type ShopTypeId,
  type SimulationState,
  type WallPreset
} from "../core/types";
import {
  type CameraState,
  computeViewport,
  type EditorTool,
  renderCitySimulator,
  screenToWorld,
  type ViewportTransform
} from "../render/canvasRenderer";

const WALL_PRESETS: ReadonlyArray<{ id: WallPreset; label: string }> = [
  { id: "circle", label: "O Circle" },
  { id: "square", label: "[] Square" },
  { id: "star", label: "* Star" }
];

const FACILITY_ROLE_GROUPS: ReadonlyArray<{ role: FacilityRole; label: string }> = [
  { role: "service", label: "Civic & Retail Services" },
  { role: "industry", label: "Production & Logistics" },
  { role: "nuisance", label: "Disamenity (Odor / Smoke)" }
];

function formatPercent(ratio: number): string {
  return `${Math.round(ratio * 100)}%`;
}

function CitySimulatorApp() {
  const [preset, setPreset] = useState<WallPreset>("circle");
  const [seed, setSeed] = useState<number>(1);
  const [importedCity, setImportedCity] = useState<CeImportResult | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get("import") === "handoff" ? loadCitySimulatorHandoff() : null;
  });
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [activeTool, setActiveTool] = useState<EditorTool>("bakery");
  const [paramType, setParamType] = useState<ShopTypeId>("bakery");
  const [shopSpecs, setShopSpecs] = useState<Record<ShopTypeId, ShopSpec>>(() => cloneShopSpecs());
  const [roadEdits, setRoadEdits] = useState<Record<number, RoadEdge>>({});

  const [running, setRunning] = useState<boolean>(true);
  const [speed, setSpeed] = useState<number>(1);
  const [agentCount, setAgentCount] = useState<number>(360);
  const [cartCount, setCartCount] = useState<number>(36);

  const [showComfort, setShowComfort] = useState<boolean>(true);
  const [showTraffic, setShowTraffic] = useState<boolean>(true);
  const [showAgents, setShowAgents] = useState<boolean>(true);
  const [showCarts, setShowCarts] = useState<boolean>(true);
  const [showShopRadii, setShowShopRadii] = useState<boolean>(false);

  const baseLayout = useMemo(
    () => (importedCity ? importedCity.layout : generateCityLayout(preset, seed, 320)),
    [importedCity, preset, seed]
  );
  const layout = useMemo(() => {
    const editedIds = Object.keys(roadEdits);
    if (editedIds.length === 0) return baseLayout;
    return {
      ...baseLayout,
      edges: baseLayout.edges.map(e => roadEdits[e.id] ?? e)
    };
  }, [baseLayout, roadEdits]);

  const allNodeNextHops = useMemo(() => computeAllNodeNextHops(layout), [layout]);
  const edgeLookup = useMemo(() => buildEdgeLookup(layout), [layout]);

  const [shops, setShops] = useState<ShopDot[]>(() =>
    importedCity ? importedCity.shops : buildSpreadShops(generateCityLayout("circle", 1, 320))
  );
  const nextShopIdRef = useRef<number>(100);

  // Reset shops, road edits, and camera when baseLayout preset, seed, or importedCity changes
  const prevBaseLayoutRef = useRef(baseLayout);
  useEffect(() => {
    if (prevBaseLayoutRef.current !== baseLayout) {
      prevBaseLayoutRef.current = baseLayout;
      setRoadEdits({});
      cameraRef.current = { zoom: 1, panX: 0, panY: 0 };
      setZoomDisplay(1);
      if (importedCity) {
        setShops(importedCity.shops);
        nextShopIdRef.current = Math.max(nextShopIdRef.current, importedCity.shops.length + 10);
      } else {
        setShops(buildSpreadShops(baseLayout, nextShopIdRef.current));
        nextShopIdRef.current += 50;
      }
    }
  }, [baseLayout, importedCity]);

  const coverage = useMemo(() => evaluateCoverage(layout, shops, shopSpecs), [layout, shops, shopSpecs]);

  const simDepsRef = useRef({ layout, shops, coverage, allNodeNextHops, edgeLookup, running, speed, shopSpecs });
  simDepsRef.current = { layout, shops, coverage, allNodeNextHops, edgeLookup, running, speed, shopSpecs };

  const simRef = useRef<SimulationState>(
    createSimulationState(layout, shops, coverage, agentCount, cartCount, seed, shopSpecs)
  );
  const [liveStats, setLiveStats] = useState({
    activeWalkers: 0,
    activeCarts: 0,
    peakCongestion: 0,
    tripsCompleted: 0,
    deliveriesCompleted: 0
  });

  // Rebuild simulation agents/carts when baseLayout, agentCount, cartCount, or seed changes
  useEffect(() => {
    const deps = simDepsRef.current;
    simRef.current = createSimulationState(
      baseLayout,
      deps.shops,
      deps.coverage,
      agentCount,
      cartCount,
      seed + 17,
      deps.shopSpecs
    );
  }, [baseLayout, agentCount, cartCount, seed]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<ViewportTransform>({ cx: 400, cy: 300, scale: 1 });
  const cameraRef = useRef<CameraState>({ zoom: 1, panX: 0, panY: 0 });
  const [zoomDisplay, setZoomDisplay] = useState<number>(1);
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
  }>({ active: false, moved: false, startX: 0, startY: 0, startPanX: 0, startPanY: 0 });
  const suppressNextClickRef = useRef<boolean>(false);
  const hoverWorldRef = useRef<Point2D | null>(null);
  const hoverSnappedRef = useRef<number | null>(null);
  const hoverEdgeRef = useRef<number | null>(null);

  // Non-passive wheel listener for smooth cursor-centered zoom
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const cam = cameraRef.current;
      const beforeVp = computeViewport(rect.width, rect.height, simDepsRef.current.layout.radiusMeters, cam);
      const worldBefore = screenToWorld(sx, sy, beforeVp);

      const factor = Math.exp(-e.deltaY * 0.0018);
      const nextZoom = Math.max(0.5, Math.min(12, cam.zoom * factor));
      const nextCam: CameraState = { zoom: nextZoom, panX: cam.panX, panY: cam.panY };
      const afterVp = computeViewport(rect.width, rect.height, simDepsRef.current.layout.radiusMeters, nextCam);
      const worldAfter = screenToWorld(sx, sy, afterVp);

      nextCam.panX += worldAfter.x - worldBefore.x;
      nextCam.panY += worldAfter.y - worldBefore.y;
      cameraRef.current = nextCam;
      setZoomDisplay(nextZoom);
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, []);

  const renderOptionsRef = useRef({
    showComfort,
    showTraffic,
    showAgents,
    showCarts,
    showShopRadii,
    activeTool,
    shopSpecs
  });
  renderOptionsRef.current = { showComfort, showTraffic, showAgents, showCarts, showShopRadii, activeTool, shopSpecs };

  // Main animation loop
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();
    let statsTimer = 0;

    const frame = (ts: number) => {
      const dt = Math.min(0.05, (ts - lastTs) / 1000);
      lastTs = ts;

      const deps = simDepsRef.current;
      if (deps.running) {
        stepSimulation(
          simRef.current,
          deps.layout,
          deps.shops,
          deps.coverage,
          deps.allNodeNextHops,
          deps.edgeLookup,
          dt * deps.speed,
          deps.shopSpecs
        );
      }

      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (canvas && container) {
        const dpr = window.devicePixelRatio || 1;
        const rect = container.getBoundingClientRect();
        const w = Math.max(1, Math.floor(rect.width));
        const h = Math.max(1, Math.floor(rect.height));
        if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
          canvas.width = Math.floor(w * dpr);
          canvas.height = Math.floor(h * dpr);
        }
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);
          const opts = renderOptionsRef.current;
          viewportRef.current = renderCitySimulator(
            ctx,
            w,
            h,
            deps.layout,
            deps.shops,
            deps.coverage,
            simRef.current,
            {
              showComfort: opts.showComfort,
              showTraffic: opts.showTraffic,
              showAgents: opts.showAgents,
              showCarts: opts.showCarts,
              showShopRadii: opts.showShopRadii,
              activeTool: opts.activeTool,
              hoverWorld: hoverWorldRef.current,
              hoverSnappedNodeId: hoverSnappedRef.current,
              hoverEdgeId: hoverEdgeRef.current,
              selectedShopId: null,
              shopSpecs: opts.shopSpecs
            },
            cameraRef.current
          );
          ctx.restore();
        }
      }

      statsTimer += dt;
      if (statsTimer >= 0.25) {
        statsTimer = 0;
        const s = simRef.current;
        let activeWalkers = 0;
        for (const a of s.agents) {
          if (a.phase === "toShop" || a.phase === "toHome") activeWalkers++;
        }
        let activeCarts = 0;
        for (const c of s.carts) {
          if (c.phase === "toTarget" || c.phase === "toGate") activeCarts++;
        }
        let peakCongestion = 0;
        for (let i = 0; i < s.edgeCongestion.length; i++) {
          if (s.edgeCongestion[i] > peakCongestion) peakCongestion = s.edgeCongestion[i];
        }
        setLiveStats({
          activeWalkers,
          activeCarts,
          peakCongestion,
          tripsCompleted: s.tripsCompleted,
          deliveriesCompleted: s.deliveriesCompleted
        });
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const getWorldFromMouse = useCallback((e: React.MouseEvent<HTMLCanvasElement>): Point2D | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    return screenToWorld(e.clientX - rect.left, e.clientY - rect.top, viewportRef.current);
  }, []);

  const handleMouseDown = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.button !== 1) return;
    if (e.button === 1) e.preventDefault();
    dragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      startPanX: cameraRef.current.panX,
      startPanY: cameraRef.current.panY
    };
  }, []);

  const handleMouseUp = useCallback(() => {
    if (dragRef.current.active && dragRef.current.moved) {
      suppressNextClickRef.current = true;
    }
    dragRef.current.active = false;
  }, []);

  const handleMouseMove = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      if (dragRef.current.active) {
        const dx = e.clientX - dragRef.current.startX;
        const dy = e.clientY - dragRef.current.startY;
        if (Math.hypot(dx, dy) > 5) {
          dragRef.current.moved = true;
        }
        if (dragRef.current.moved) {
          const scale = viewportRef.current.scale || 1;
          cameraRef.current = {
            ...cameraRef.current,
            panX: dragRef.current.startPanX + dx / scale,
            panY: dragRef.current.startPanY + dy / scale
          };
          return;
        }
      }
      const world = getWorldFromMouse(e);
      if (!world) return;
      hoverWorldRef.current = world;
      const snap = findNearestRoadNode(layout, world);
      hoverSnappedRef.current = snap ? snap.id : null;
      const edge = findNearestRoadEdge(layout, world, 22 / Math.max(0.5, cameraRef.current.zoom));
      hoverEdgeRef.current = edge ? edge.id : null;
    },
    [getWorldFromMouse, layout]
  );

  const handleMouseLeave = useCallback(() => {
    dragRef.current.active = false;
    hoverWorldRef.current = null;
    hoverSnappedRef.current = null;
    hoverEdgeRef.current = null;
  }, []);

  const removeNearestShop = useCallback((world: Point2D, maxDist = 24) => {
    setShops(prev => {
      let bestIdx = -1;
      let bestD = maxDist;
      for (let i = 0; i < prev.length; i++) {
        const d = Math.hypot(prev[i].x - world.x, prev[i].y - world.y);
        if (d < bestD) {
          bestD = d;
          bestIdx = i;
        }
      }
      if (bestIdx === -1) return prev;
      return [...prev.slice(0, bestIdx), ...prev.slice(bestIdx + 1)];
    });
  }, []);

  const handleCanvasClick = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      if (suppressNextClickRef.current) {
        suppressNextClickRef.current = false;
        return;
      }
      const world = getWorldFromMouse(e);
      if (!world) return;

      const hitTolerance = 22 / Math.max(0.5, cameraRef.current.zoom);
      if (activeTool === "roadWidth" || activeTool === "roadOneWay" || activeTool === "roadClose") {
        const edge = findNearestRoadEdge(layout, world, hitTolerance);
        if (!edge) return;
        setRoadEdits(prev => {
          const current = prev[edge.id] ?? edge;
          const updated =
            activeTool === "roadWidth"
              ? cycleRoadEdgeWidth(current)
              : activeTool === "roadOneWay"
                ? cycleRoadEdgeOneWay(current)
                : toggleRoadEdgeClosed(current);
          return { ...prev, [edge.id]: updated };
        });
        return;
      }

      if (activeTool === "erase") {
        removeNearestShop(world, 28 / Math.max(0.5, cameraRef.current.zoom));
        return;
      }

      if (!pointInPolygon(world, layout.wallPolygon)) return;
      const nearestNode = findNearestRoadNode(layout, world);
      if (!nearestNode) return;

      const id = nextShopIdRef.current++;
      setShops(prev => [...prev, { id, type: activeTool, x: world.x, y: world.y, roadNodeId: nearestNode.id }]);
    },
    [activeTool, getWorldFromMouse, layout, removeNearestShop]
  );

  const handleContextMenu = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      e.preventDefault();
      const world = getWorldFromMouse(e);
      if (!world) return;
      removeNearestShop(world, 28);
    },
    [getWorldFromMouse, removeNearestShop]
  );

  const selectShopTool = (type: ShopTypeId) => {
    setActiveTool(type);
    setParamType(type);
  };

  const updateShopParam = (
    type: ShopTypeId,
    field: "serviceRadiusMeters" | "capacityPeople" | "disamenityRadiusMeters",
    value: number
  ) => {
    setShopSpecs(prev => {
      const nextSpec: ShopSpec = { ...prev[type], [field]: value };
      if (field === "disamenityRadiusMeters" && value > 0 && nextSpec.disamenityPenalty === 0) {
        nextSpec.disamenityPenalty = 0.2;
      }
      return { ...prev, [type]: nextSpec };
    });
  };

  const resetShopParams = () => {
    setShopSpecs(cloneShopSpecs(SHOP_SPECS));
  };

  const applyClusteredLayout = () => {
    setShops(buildEdgeClusteredShops(layout, nextShopIdRef.current));
    nextShopIdRef.current += 50;
  };

  const applySpreadLayout = () => {
    setShops(buildSpreadShops(layout, nextShopIdRef.current));
    nextShopIdRef.current += 50;
  };

  const clearShops = () => {
    setShops([]);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const content = await file.text();
      const result = parseAndImportCeJson(content);
      if (!result) {
        setImportError("Unsupported JSON (expected CE city or vector document).");
        return;
      }
      setImportError(null);
      setImportedCity(result);
    } catch {
      setImportError("Failed to read CE JSON file.");
    }
  };

  const selectPreset = (nextPreset: WallPreset) => {
    setImportedCity(null);
    setImportError(null);
    setPreset(nextPreset);
  };

  const adjustZoom = (factor: number) => {
    const nextZoom = Math.max(0.5, Math.min(12, cameraRef.current.zoom * factor));
    cameraRef.current = { ...cameraRef.current, zoom: nextZoom };
    setZoomDisplay(nextZoom);
  };

  const resetCamera = () => {
    cameraRef.current = { zoom: 1, panX: 0, panY: 0 };
    setZoomDisplay(1);
  };

  const activeSpec = shopSpecs[paramType];
  const editedRoadCount = Object.keys(roadEdits).length;

  return (
    <div className="cs-root">
      <aside className="cs-sidebar">
        <header className="cs-header">
          <h1>City Simulator</h1>
          <span className="cs-badge">Phase 3</span>
        </header>

        <section className="cs-section">
          <h2>City Outline / CE Import</h2>
          <div className="cs-btn-row">
            {WALL_PRESETS.map(p => (
              <button
                key={p.id}
                type="button"
                className={`cs-btn ${!importedCity && preset === p.id ? "is-active" : ""}`}
                onClick={() => selectPreset(p.id)}
              >
                {p.label}
              </button>
            ))}
          </div>
          <div className="cs-inline-row">
            <span className="cs-label">{importedCity ? "Imported CE City" : `Seed: ${seed}`}</span>
            <div className="cs-btn-row">
              {!importedCity && (
                <button type="button" className="cs-btn cs-btn-sm" onClick={() => setSeed(s => s + 1)}>
                  Next Seed
                </button>
              )}
              <button type="button" className="cs-btn cs-btn-sm" onClick={() => fileInputRef.current?.click()}>
                Import CE JSON
              </button>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              style={{ display: "none" }}
              onChange={e => void handleImportFile(e)}
            />
          </div>
          {importedCity && (
            <div className="cs-import-banner">
              <div className="cs-inline-row">
                <strong>{importedCity.summary.title}</strong>
                <button type="button" className="cs-btn cs-btn-sm" onClick={() => setImportedCity(null)}>
                  Preset
                </button>
              </div>
              <span className="cs-import-meta">
                {importedCity.summary.sourceFormat} · {importedCity.summary.importedHouses} houses ·{" "}
                {importedCity.summary.importedShops}/{importedCity.summary.originalFacilities} shops
              </span>
            </div>
          )}
          {importError && <div className="cs-import-error">{importError}</div>}
        </section>

        <section className="cs-section">
          <h2>Place Facility (Click / Right-Click Erase)</h2>
          {FACILITY_ROLE_GROUPS.map(group => {
            const types = SHOP_TYPE_ORDER.filter(t => shopSpecs[t].role === group.role);
            return (
              <div key={group.role} className="cs-role-group">
                <span className="cs-role-heading">{group.label}</span>
                <div className="cs-shop-grid">
                  {types.map(type => {
                    const spec = shopSpecs[type];
                    const dotClass =
                      spec.role === "nuisance"
                        ? "cs-dot cs-dot-diamond"
                        : spec.role === "industry"
                          ? "cs-dot cs-dot-square"
                          : "cs-dot";
                    return (
                      <button
                        key={type}
                        type="button"
                        className={`cs-shop-btn ${activeTool === type ? "is-active" : ""}`}
                        onClick={() => selectShopTool(type)}
                      >
                        <span className={dotClass} style={{ backgroundColor: spec.color }} />
                        <span className="cs-shop-name">{spec.label}</span>
                        <span className="cs-shop-meta">
                          {spec.role === "service"
                            ? `${spec.serviceRadiusMeters}m / ${spec.capacityPeople}p`
                            : spec.role === "nuisance"
                              ? `Disamenity ${spec.disamenityRadiusMeters}m`
                              : "Logistics / Staff"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
          <button
            type="button"
            className={`cs-shop-btn ${activeTool === "erase" ? "is-active" : ""}`}
            onClick={() => setActiveTool("erase")}
          >
            <span className="cs-dot cs-dot-erase" />
            <span className="cs-shop-name">Erase</span>
            <span className="cs-shop-meta">Remove facility</span>
          </button>
          <div className="cs-btn-row">
            <button type="button" className="cs-btn cs-btn-sm" onClick={applyClusteredLayout}>
              Cluster at Edge
            </button>
            <button type="button" className="cs-btn cs-btn-sm" onClick={applySpreadLayout}>
              Auto Spread
            </button>
            <button type="button" className="cs-btn cs-btn-sm" onClick={clearShops}>
              Clear
            </button>
          </div>
        </section>

        <section className="cs-section">
          <div className="cs-inline-row">
            <h2>Road Tools (Click Road)</h2>
            {editedRoadCount > 0 && (
              <button type="button" className="cs-btn cs-btn-sm" onClick={() => setRoadEdits({})}>
                Reset ({editedRoadCount})
              </button>
            )}
          </div>
          <div className="cs-btn-row">
            <button
              type="button"
              className={`cs-btn cs-btn-sm ${activeTool === "roadWidth" ? "is-active" : ""}`}
              onClick={() => setActiveTool("roadWidth")}
            >
              Width
            </button>
            <button
              type="button"
              className={`cs-btn cs-btn-sm ${activeTool === "roadOneWay" ? "is-active" : ""}`}
              onClick={() => setActiveTool("roadOneWay")}
            >
              One-Way
            </button>
            <button
              type="button"
              className={`cs-btn cs-btn-sm ${activeTool === "roadClose" ? "is-active" : ""}`}
              onClick={() => setActiveTool("roadClose")}
            >
              Block
            </button>
          </div>
        </section>

        <section className="cs-section">
          <div className="cs-inline-row">
            <h2>Shop Parameters</h2>
            <button type="button" className="cs-btn cs-btn-sm" onClick={resetShopParams}>
              Reset
            </button>
          </div>
          <div className="cs-param-tabs">
            {SHOP_TYPE_ORDER.map(type => (
              <button
                key={type}
                type="button"
                className={`cs-tab ${paramType === type ? "is-active" : ""}`}
                onClick={() => setParamType(type)}
              >
                <span className="cs-dot" style={{ backgroundColor: shopSpecs[type].color }} />
              </button>
            ))}
            <span className="cs-param-title">{activeSpec.label}</span>
          </div>
          {activeSpec.role === "service" && (
            <>
              <label className="cs-slider-row">
                <span>Walk Radius: {activeSpec.serviceRadiusMeters} m</span>
                <input
                  type="range"
                  min={60}
                  max={500}
                  step={10}
                  value={activeSpec.serviceRadiusMeters}
                  onChange={e => updateShopParam(paramType, "serviceRadiusMeters", Number(e.target.value))}
                />
              </label>
              <label className="cs-slider-row">
                <span>Capacity: {activeSpec.capacityPeople} people</span>
                <input
                  type="range"
                  min={80}
                  max={1500}
                  step={20}
                  value={activeSpec.capacityPeople}
                  onChange={e => updateShopParam(paramType, "capacityPeople", Number(e.target.value))}
                />
              </label>
            </>
          )}
          <label className="cs-slider-row">
            <span>Disamenity Radius: {activeSpec.disamenityRadiusMeters} m</span>
            <input
              type="range"
              min={0}
              max={220}
              step={5}
              value={activeSpec.disamenityRadiusMeters}
              onChange={e => updateShopParam(paramType, "disamenityRadiusMeters", Number(e.target.value))}
            />
          </label>
        </section>

        <section className="cs-section">
          <h2>Simulation &amp; Layers</h2>
          <div className="cs-btn-row">
            <button type="button" className="cs-btn" onClick={() => setRunning(r => !r)}>
              {running ? "Pause" : "Resume"}
            </button>
            {[1, 2, 4].map(s => (
              <button
                key={s}
                type="button"
                className={`cs-btn cs-btn-sm ${speed === s ? "is-active" : ""}`}
                onClick={() => setSpeed(s)}
              >
                {s}x
              </button>
            ))}
          </div>
          <label className="cs-slider-row">
            <span>Residents: {agentCount}</span>
            <input
              type="range"
              min={100}
              max={1000}
              step={20}
              value={agentCount}
              onChange={e => setAgentCount(Number(e.target.value))}
            />
          </label>
          <label className="cs-slider-row">
            <span>Supply Carts: {cartCount}</span>
            <input
              type="range"
              min={0}
              max={120}
              step={4}
              value={cartCount}
              onChange={e => setCartCount(Number(e.target.value))}
            />
          </label>
          <div className="cs-toggles">
            <label>
              <input type="checkbox" checked={showComfort} onChange={e => setShowComfort(e.target.checked)} />
              House Comfort
            </label>
            <label>
              <input type="checkbox" checked={showTraffic} onChange={e => setShowTraffic(e.target.checked)} />
              Road Traffic
            </label>
            <label>
              <input type="checkbox" checked={showAgents} onChange={e => setShowAgents(e.target.checked)} />
              Resident Dots
            </label>
            <label>
              <input type="checkbox" checked={showCarts} onChange={e => setShowCarts(e.target.checked)} />
              Cart Dots
            </label>
            <label>
              <input type="checkbox" checked={showShopRadii} onChange={e => setShowShopRadii(e.target.checked)} />
              Service Radii
            </label>
          </div>
        </section>

        <section className="cs-section cs-metrics">
          <h2>City Comfort &amp; Flow</h2>
          <div className="cs-kpi-grid">
            <div className="cs-kpi">
              <span className="cs-kpi-label">Avg Comfort</span>
              <strong className="cs-kpi-value">{formatPercent(coverage.averageComfort)}</strong>
            </div>
            <div className="cs-kpi">
              <span className="cs-kpi-label">Population</span>
              <strong className="cs-kpi-value">{layout.totalPopulation.toLocaleString()}</strong>
            </div>
            <div className="cs-kpi">
              <span className="cs-kpi-label">Walkers / Carts</span>
              <strong className="cs-kpi-value">
                {liveStats.activeWalkers} / {liveStats.activeCarts}
              </strong>
            </div>
            <div className="cs-kpi">
              <span className="cs-kpi-label">Peak Flow</span>
              <strong className="cs-kpi-value">{formatPercent(liveStats.peakCongestion)}</strong>
            </div>
          </div>

          <table className="cs-table">
            <thead>
              <tr>
                <th>Facility</th>
                <th>Count</th>
                <th>Cover / Impact</th>
                <th>Load</th>
              </tr>
            </thead>
            <tbody>
              {SHOP_TYPE_ORDER.map(type => {
                const s = coverage.byType[type];
                const spec = shopSpecs[type];
                const dotClass =
                  spec.role === "nuisance"
                    ? "cs-dot cs-dot-inline cs-dot-diamond"
                    : spec.role === "industry"
                      ? "cs-dot cs-dot-inline cs-dot-square"
                      : "cs-dot cs-dot-inline";
                return (
                  <tr key={type}>
                    <td>
                      <span className={dotClass} style={{ backgroundColor: spec.color }} />
                      {spec.label}
                    </td>
                    <td>{spec.role === "service" ? `${s.count}/${s.recommendedCount}` : s.count}</td>
                    <td className={spec.role === "nuisance" && s.affectedPeople > 0 ? "cs-text-danger" : undefined}>
                      {spec.role === "service"
                        ? formatPercent(s.coverageRatio)
                        : spec.role === "nuisance"
                          ? s.affectedPeople > 0
                            ? `-${s.affectedPeople}p`
                            : "0p"
                          : "—"}
                    </td>
                    <td>
                      {spec.role === "service"
                        ? formatPercent(s.averageUtilization)
                        : spec.role === "nuisance"
                          ? `-${Math.round(spec.disamenityPenalty * 100)}%`
                          : "Carts"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      </aside>

      <main className="cs-viewport" ref={containerRef}>
        <canvas
          ref={canvasRef}
          className="cs-canvas"
          onMouseDown={handleMouseDown}
          onMouseUp={handleMouseUp}
          onMouseMove={handleMouseMove}
          onMouseLeave={handleMouseLeave}
          onClick={handleCanvasClick}
          onContextMenu={handleContextMenu}
        />
        <div className="cs-zoom-controls">
          <button type="button" className="cs-btn cs-btn-sm" onClick={() => adjustZoom(1.35)}>
            +
          </button>
          <button type="button" className="cs-btn cs-btn-sm" onClick={resetCamera}>
            {Math.round(zoomDisplay * 100)}%
          </button>
          <button type="button" className="cs-btn cs-btn-sm" onClick={() => adjustZoom(1 / 1.35)}>
            -
          </button>
        </div>
        <div className="cs-legend">
          <span>
            <i className="cs-swatch" style={{ background: "#22c55e" }} /> High Comfort
          </span>
          <span>
            <i className="cs-swatch" style={{ background: "#ef4444" }} /> Unserved / Disamenity
          </span>
          <span>
            <i className="cs-swatch" style={{ background: "#f97316" }} /> Unsatisfied Walker
          </span>
          <span>
            <i className="cs-swatch cs-swatch-rect" style={{ background: "#fde047" }} /> Supply Cart
          </span>
          <span>Trips: {liveStats.tripsCompleted}</span>
          <span>Deliveries: {liveStats.deliveriesCompleted}</span>
        </div>
      </main>
    </div>
  );
}

export function mountCitySimulator(container: HTMLElement): void {
  const root = createRoot(container);
  root.render(<CitySimulatorApp />);
}
