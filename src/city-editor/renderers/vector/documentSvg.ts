import { fabricHouseInfo } from "@/city-editor/generators/vector/fabric/houses";
import { gateOpening } from "@/city-editor/generators/vector/geometry/network";
import { evaluatePresetPiece, presetPieces } from "@/city-editor/generators/vector/geometry/presets";
import { renderNormalizedLandmarkSvg } from "@/city-editor/renderers/landmarkSvg";
import { element, polygon } from "@/city-editor/renderers/svgPrimitives";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorStage } from "@/city-editor/types/vector/urban";
import { baseGroundLayer } from "./baseGround";
import { appendBlockGroundPatterns, type BlockGroundStyle } from "./blockTextures";
import { paperLayer, restyleDrawing, shoreLayer } from "./mapStyleSvg";
import { type MapTone, mapStyleLook, styledColor, styledSurface, type VectorMapStyle } from "./mapStyles";
import { buildPagodaLayer } from "./pagodaSvg";
import { vectorRenderData } from "./renderData";
import { buildShrineLayer } from "./shrineSvg";
import { buildTownTreeLayer } from "./townTreeSvg";
import { appendWoodPattern, buildWoodEdge } from "./woodSvg";

let vectorSceneId = 0;

/** Exact source centerlines for the document preview, not inferred road/river surfaces. */
export function vectorPathSvg(path: VectorPath): string {
  if (path.source.kind === "curve") {
    const first = path.source.segments[0].from;
    return `M${first[0]} ${-first[1]} ${path.source.segments
      .map(s =>
        s.kind === "line"
          ? `L${s.to[0]} ${-s.to[1]}`
          : `C${s.control1[0]} ${-s.control1[1]} ${s.control2[0]} ${-s.control2[1]} ${s.to[0]} ${-s.to[1]}`
      )
      .join(" ")}${path.source.closed ? " Z" : ""}`;
  }
  const source = path.source,
    pieces = presetPieces(source);
  const start = evaluatePresetPiece(source, pieces[0], 0);
  return `M${start[0]} ${-start[1]} ${pieces
    .map(piece => {
      const p = evaluatePresetPiece(source, piece, 1);
      return piece.kind === "line"
        ? `L${p[0]} ${-p[1]}`
        : `A${piece.axes![0]} ${piece.axes![1]} ${source.bearingDegrees - 90} 0 0 ${p[0]} ${-p[1]}`;
    })
    .join(" ")} Z`;
}

export function renderVectorDocument(
  document: VectorCityDocument,
  selectedId?: string,
  selectedSegmentId?: string,
  stage: VectorStage = document.urban ? "housing" : "regions",
  selectedHouseId?: string,
  selectedObjectId?: string,
  /** The look of the map; the selection keeps its own colours in every one. */
  style: VectorMapStyle = "standard"
): SVGSVGElement {
  const look = mapStyleLook(style),
    paint = (tone: MapTone, color: string) => (look ? styledColor(look, tone, color) : color);
  const data = vectorRenderData(document, stage),
    extent = data.extentMeters,
    [centerX, centerY] = data.center,
    sceneId = ++vectorSceneId;
  const svg = element("svg", {
    class: "ce-svg ce-vector-svg",
    viewBox: `${centerX - extent / 2} ${-centerY - extent / 2} ${extent} ${extent}`,
    role: "img"
  }) as SVGSVGElement;
  const defs = element("defs", {});
  const groundPatterns = appendBlockGroundPatterns(defs, sceneId, document);
  const woodCover = appendWoodPattern(defs, sceneId, document, data.forest);
  // One element under all else: the contours of a town without open land come right after it.
  const base = baseGroundLayer(defs, sceneId, document, {
    frame: { center: data.center, extent },
    paper: look?.paper ?? "#ece6d9",
    townGround: groundPatterns["earth-weeds"]
  });
  if (look) for (const drawn of Array.from(defs.children)) restyleDrawing(drawn, look, "ground");
  svg.append(base);
  // Contours over the fields and woods, under the streets and houses (natural relief §7.3).
  let lastGround: Element | undefined;
  const drawContours = () => {
    const group = element("g", { "pointer-events": "none", "data-vector-contours": "" });
    const indexStep = data.contourIntervalMeters ? data.contourIntervalMeters * 5 : undefined;
    for (const contour of data.contours ?? []) {
      const isIndex =
        indexStep !== undefined &&
        Math.abs(Math.round(contour.elevation / indexStep) * indexStep - contour.elevation) < 1e-4;
      group.append(
        element("path", {
          d: `M${contour.points.map(p => `${p[0]} ${-p[1]}`).join(" L")}`,
          fill: "none",
          stroke: paint("line", isIndex ? "#6a5f50" : "#7d7262"),
          "stroke-opacity": isIndex ? ".75" : ".55",
          "stroke-width": isIndex ? "1.0" : ".6",
          "pointer-events": "none",
          "data-vector-contour": String(contour.elevation),
          ...(isIndex ? { "data-vector-contour-index": "true" } : {})
        })
      );
    }
    // A stronghold's cliffs: hachures down from their brow, where the contours are left out (steep-stronghold §11.2).
    if (data.cliffHachures?.length)
      group.append(
        element("path", {
          d: data.cliffHachures.map(([a, b]) => `M${a[0]} ${-a[1]} L${b[0]} ${-b[1]}`).join(" "),
          fill: "none",
          stroke: paint("line", "#5f5446"),
          "stroke-opacity": ".8",
          "stroke-width": ".7",
          "stroke-linecap": "round",
          "pointer-events": "none",
          "data-vector-cliff-hachures": ""
        })
      );
    if (lastGround) lastGround.after(group);
    else svg.insertBefore(group, svg.firstChild!.nextSibling);
  };
  const attributes = {
    feature: "data-vector-feature",
    region: "data-vector-region",
    block: "data-vector-block",
    junction: "data-vector-junction",
    road: "data-vector-surface",
    river: "data-vector-surface",
    wall: "data-vector-surface",
    bridge: "data-vector-bridge",
    access: "data-vector-access",
    building: "data-vector-placement"
  };
  // The waters the shore lines follow, and the last of them drawn.
  const shoreWater = data.surfaces.filter(s => s.kind === "river" || s.pieceRole === "harbor-water");
  for (const surface of data.surfaces) {
    const isWaterGate2d = surface.kind === "wall" && surface.pieceRole === "water-gate-2d";
    const attrs: Record<string, string> = {
      d: surface.polygons
        .flatMap(p => [p.outer, ...p.holes])
        .map(polygon)
        .join(" "),
      "fill-rule": "evenodd",
      fill: look ? styledSurface(look, surface) : surface.color,
      // A street block's generated houses share one path; the house is resolved from the click point.
      ...(isWaterGate2d
        ? { "data-vector-water-gate": surface.id, "pointer-events": "none" }
        : { [surface.houses ? "data-vector-fabric-cell" : attributes[surface.kind]]: surface.id })
    };
    if (surface.kind === "block" && surface.pieceRole?.startsWith("ground-")) {
      const groundStyle = surface.pieceRole.slice("ground-".length) as BlockGroundStyle;
      attrs.fill = groundPatterns[groundStyle] ?? attrs.fill;
      attrs["data-vector-ground-style"] = groundStyle;
    }
    if (woodCover && surface.featureKind === "forest") attrs.fill = woodCover;
    if (!isWaterGate2d && ["road", "river", "wall"].includes(surface.kind)) attrs["data-vector-role"] = surface.kind;
    if (surface.kind === "river" && document.site?.water.some(w => w.id === surface.id))
      attrs["data-vector-surveyed-water"] = surface.id;
    if (surface.kind === "building") {
      attrs["data-vector-building-kind"] = surface.buildingKind ?? "manual";
      attrs.stroke = look?.ink ?? "#66584a";
      attrs["stroke-width"] = ".3";
      if (surface.provisional) attrs["stroke-dasharray"] = "1 1";
    }
    if (surface.kind === "feature") {
      if (surface.featureKind) attrs["data-vector-feature-kind"] = surface.featureKind;
      if (surface.pieceRole) attrs["data-vector-piece-role"] = surface.pieceRole;
    }
    const drawn = element("path", attrs);
    svg.append(drawn);
    if (look && surface === shoreWater.at(-1)) {
      const shore = shoreLayer(
        defs,
        sceneId,
        look,
        shoreWater.flatMap(s => s.polygons),
        attrs.fill,
        { center: data.center, extent }
      );
      if (shore) svg.append(shore);
    }
    if (surface.kind === "feature" && ["farm", "forest", "landscape"].includes(surface.featureKind ?? ""))
      lastGround = drawn;
  }
  if (data.contours?.length || data.cliffHachures?.length) drawContours();
  const woodEdge = buildWoodEdge(document, data.forest, paint);
  if (woodEdge) svg.append(woodEdge);
  const townTrees = buildTownTreeLayer(document, data.townTrees ?? [], paint);
  if (townTrees) svg.append(townTrees);
  const shrines = buildShrineLayer(data.shrines ?? [], paint);
  if (shrines) svg.append(shrines);
  const pagodas = buildPagodaLayer(data.japaneseWorkshops, paint);
  if (pagodas) svg.append(pagodas);
  // A placed landmark's schematic art over its footprint, as the mesh editor draws it (P9k-3).
  const placed = document.environment?.placedLandmarks;
  for (const instance of Object.values(placed?.instances ?? {})) {
    const p = document.placements[instance.placementId],
      asset = placed!.assets.find(a => a.id === instance.assetId && a.revision === instance.assetRevision);
    if (!p || !asset || !data.surfaces.some(s => s.id === p.id)) continue;
    const art = renderNormalizedLandmarkSvg(asset.renderSvg);
    if (look) restyleDrawing(art, look, "building");
    const c = Math.cos(instance.rotation) * instance.scale,
      s = Math.sin(instance.rotation) * instance.scale;
    art.setAttribute("transform", `matrix(${c} ${-s} ${-s} ${-c} ${p.position[0]} ${-p.position[1]})`);
    art.setAttribute("data-vector-landmark-art", p.id);
    svg.append(art);
  }
  for (const path of data.paths)
    svg.append(
      element("path", {
        d: vectorPathSvg(path),
        fill: "none",
        // A river's and a wall's own surface shows where they run; their lines stay to be picked.
        stroke: path.role !== "road" ? "transparent" : paint("line", "#6a6257"),
        "stroke-width": ".5",
        "vector-effect": "non-scaling-stroke",
        "data-vector-path": path.id
      })
    );
  for (const gate of Object.values(document.connections.gates))
    if (data.paths.some(p => p.id === gate.wallPathId))
      svg.append(
        element("path", {
          d: polygon(gateOpening(document, gate)),
          fill: "none",
          stroke: "none",
          "data-vector-gate": gate.id
        })
      );
  const paper = look && paperLayer(defs, sceneId, look, { center: data.center, extent });
  if (paper) svg.append(paper);
  svg.dataset.vectorExtent = String(extent);
  svg.dataset.mapStyle = style;
  svg.append(
    vectorSelectionLayer(document, extent, selectedId, selectedSegmentId, selectedHouseId, selectedObjectId, svg)
  );
  const frameClipId = `ce-vector-frame-${sceneId}`,
    clip = element("clipPath", { id: frameClipId });
  clip.append(
    element("rect", {
      x: String(centerX - extent / 2),
      y: String(-centerY - extent / 2),
      width: String(extent),
      height: String(extent)
    })
  );
  defs.append(clip);
  const content = element("g", { "clip-path": `url(#${frameClipId})`, "data-vector-frame": "true" });
  for (const child of Array.from(svg.children)) if (child.tagName.toLowerCase() !== "defs") content.append(child);
  svg.append(defs, content);
  return svg;
}

function selectedObjectPaths(
  document: Readonly<VectorCityDocument>,
  selectedObjectId: string,
  sourceSvg?: SVGSVGElement
): string[] {
  if (sourceSvg) {
    const escaped = selectedObjectId.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    const attrs = [
      "data-vector-placement",
      "data-vector-feature",
      "data-vector-bridge",
      "data-vector-region",
      "data-vector-access"
    ];
    for (const attr of attrs) {
      const matches = sourceSvg.querySelectorAll<SVGPathElement>(`path[${attr}="${escaped}"]`);
      if (matches.length) {
        const paths: string[] = [];
        for (const el of matches) {
          const d = el.getAttribute("d");
          if (d) paths.push(d);
        }
        if (paths.length) return paths;
      }
    }
  }
  if (Object.hasOwn(document.placements, selectedObjectId)) {
    const p = document.placements[selectedObjectId];
    const polys = p.building?.footprint ?? p.display?.footprint ?? [p.site];
    const d = polys
      .flatMap(poly => [poly.outer, ...poly.holes])
      .map(polygon)
      .join(" ");
    if (d) return [d];
  }
  return [];
}

/** Selection decorations live in their own layer, so changing the selection replaces only this layer:
 * no render data, validation or full SVG rebuild. Reads the document without changing it. */
export function vectorSelectionLayer(
  document: Readonly<VectorCityDocument>,
  extent: number,
  selectedId?: string,
  selectedSegmentId?: string,
  selectedHouseId?: string,
  selectedObjectId?: string,
  sourceSvg?: SVGSVGElement
): SVGGElement {
  const layer = element("g", { "data-vector-selection": "true" }) as SVGGElement;
  const house = selectedHouseId ? fabricHouseInfo(document.fabric, selectedHouseId) : undefined;
  if (house)
    layer.append(
      element("path", {
        d: polygon(house.ring),
        fill: "none",
        stroke: "#e48b32",
        "stroke-width": "2",
        "vector-effect": "non-scaling-stroke",
        "pointer-events": "none",
        "data-vector-selected-house": house.id
      })
    );
  if (selectedObjectId)
    for (const d of selectedObjectPaths(document, selectedObjectId, sourceSvg))
      layer.append(
        element("path", {
          d,
          fill: "none",
          stroke: "#e48b32",
          "stroke-width": "2",
          "vector-effect": "non-scaling-stroke",
          "pointer-events": "none",
          "data-vector-selected-object": selectedObjectId
        })
      );
  const selected = selectedId && Object.hasOwn(document.paths, selectedId) ? document.paths[selectedId] : undefined;
  if (!selected) return layer;
  layer.append(
    element("path", {
      d: vectorPathSvg(selected),
      fill: "none",
      stroke: "#db573b",
      "stroke-width": "1.5",
      "vector-effect": "non-scaling-stroke",
      "pointer-events": "none",
      "data-vector-selected-path": selected.id
    })
  );
  if (selected.source.kind !== "curve" || selected.editPolicy !== "editable") return layer;
  const radius = extent / 220;
  const source = selected.source;
  source.segments.forEach((segment, index) => {
    const active = segment.id === (selectedSegmentId ?? source.segments[0].id);
    if (segment.kind === "cubic" && active)
      for (const key of ["control1", "control2"] as const) {
        const p = segment[key],
          end = key === "control1" ? segment.from : segment.to;
        layer.append(
          element("path", {
            d: `M${end[0]} ${-end[1]} L${p[0]} ${-p[1]}`,
            stroke: "#4584ad",
            "stroke-width": "1",
            "vector-effect": "non-scaling-stroke",
            "pointer-events": "none"
          })
        );
        layer.append(
          element("circle", {
            cx: String(p[0]),
            cy: String(-p[1]),
            r: String(radius * 0.7),
            fill: "#70b8e0",
            "data-handle": key,
            "data-segment": String(index)
          })
        );
      }
    for (const key of ["from", "to"] as const) {
      if (key === "to" && (index < source.segments.length - 1 || source.closed)) continue;
      const p = segment[key];
      layer.append(
        element("circle", {
          cx: String(p[0]),
          cy: String(-p[1]),
          r: String(radius * (active ? 1 : 0.25)),
          fill: "#fff",
          stroke: "#db573b",
          "data-handle": key,
          "data-segment": String(index)
        })
      );
    }
  });
  return layer;
}

/** Replace the selection layer of an SVG drawn by `renderVectorDocument`. False if there is none. */
export function updateVectorSelection(
  svg: SVGSVGElement,
  document: Readonly<VectorCityDocument>,
  selectedId?: string,
  selectedSegmentId?: string,
  selectedHouseId?: string,
  selectedObjectId?: string
): boolean {
  const old = svg.querySelector("[data-vector-selection]"),
    extent = Number(svg.dataset.vectorExtent);
  if (!old || !Number.isFinite(extent)) return false;
  old.replaceWith(
    vectorSelectionLayer(document, extent, selectedId, selectedSegmentId, selectedHouseId, selectedObjectId, svg)
  );
  return true;
}
