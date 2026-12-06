import type { KrakPhase } from "@/buildings/fortresses/krak";
import type { MarketPalette } from "@/buildings/medieval/marketAppearance";
import { placeableObject } from "@/buildings/placeableObjects";
import { facingFromRotation, frontAxisOf, type PlacementQuality } from "@/buildings/placementContract";
import { placementFootprint } from "@/buildings/placementModels";
import { buildingHeightLimitControls } from "@/city-editor/components/buildingHeightLimitControls";
import type { createEditorControls, FloatingWindow } from "@/city-editor/components/editorControls";
import { div, text } from "@/city-editor/components/editorControls";
import { populateFortSiteInspector } from "@/city-editor/components/fortSiteInspector";
import { syncPlacementPaletteControl } from "@/city-editor/components/placementPaletteControl";
import { syncPlacementQualityControl } from "@/city-editor/components/placementQualityControl";
import {
  evaluateApproachBeyond,
  normalizeApproachBeyond,
  REALM_RELATION_LABELS,
  REALM_RELATIONS,
  SETTLEMENT_ROLE_LABELS,
  SETTLEMENT_ROLES,
  SETTLEMENT_SCALE_LABELS,
  SETTLEMENT_SCALES
} from "@/city-editor/generators/approachBeyond";
import {
  createCastleBuildingOnFace,
  deleteCastle,
  regenerateCastleInterior,
  setCastleLocked,
  setCastlePartLocked
} from "@/city-editor/generators/castles";
import { syncDocumentCemeteries } from "@/city-editor/generators/cemeteryLayout";
import {
  defaultDistrictParameters,
  resolveDistricts,
  setDistrictParameters
} from "@/city-editor/generators/fabricDistricts";
import {
  gateOpeningCandidates,
  placeGateOpening,
  removeEdgeFromGroup,
  toggleGate,
  vertexHasWall,
  vertexHasWallPassage
} from "@/city-editor/generators/features";
import { reservedCastleFaces } from "@/city-editor/generators/fortifications";
import { fortressPlacement, setCastleFortress } from "@/city-editor/generators/fortressPlacement";
import { commitPlacement, isPlotPlacement, removePlacement } from "@/city-editor/generators/freeform/commitPlacement";
import { connectEntrance } from "@/city-editor/generators/freeform/entrance";
import { transformPlacedLandmark } from "@/city-editor/generators/landmarks";
import {
  clone,
  faceNeighbors,
  faceVertices,
  mergeFaces,
  setFaceDepth,
  setFaceWater,
  splitFace
} from "@/city-editor/generators/mesh";
import { canPlaceObject, objectScale } from "@/city-editor/generators/objectPlacement";
import { openGatePassage } from "@/city-editor/generators/passages";
import {
  castlePlatform,
  castleRamp,
  castleSiteFaceIds,
  setCastlePlatform
} from "@/city-editor/generators/terrainEditing";
import { editableFaceElevation, editFaceElevation } from "@/city-editor/generators/terrainField/pads";
import { withBuildingHeightPolicy } from "@/city-editor/generators/updateBuildingHeights";
import { CASTLE_STYLE_PROFILES, resolveCastleStyle } from "@/city-editor/renderers/castlePatterns";
import { SHIP_SPECS } from "@/city-editor/renderers/shipSpecifications";
import type { DocumentsState, InteractionState } from "@/city-editor/state/editorSession";
import type { CastleStyle } from "@/city-editor/types/contracts/castlePatterns";
import type { InfillLane } from "@/city-editor/types/contracts/localInfill";
import type {
  ApproachBeyond,
  ApproachBeyondData,
  BeyondRealmRelation,
  CastlePlan,
  CityDocument,
  EdgeFeatureGroup,
  Id,
  Point,
  SettlementRole,
  SettlementScale,
  WardKind,
  WaterKind
} from "@/city-editor/types/document";
import type { ContextMenuAction } from "@/city-editor/types/editor";
import type { RenderSelection } from "@/city-editor/types/selection";
import { editorHtml, editorText } from "@/i18n/editorMessages";
import { buildingModelName, placementFailureText } from "./tools/buildingTool";
import { entranceErrorText } from "./tools/wayTool";

export interface InspectorContext {
  controls: ReturnType<typeof createEditorControls>;
  scope: import("@/city-editor/services/editorLifetime").EditorLifetime;
  commit: (next: CityDocument, label?: string) => void;
  runContextAction: (operation: () => CityDocument | null, label?: string) => void;
  showNotice: (value: string, redraw?: boolean) => void;
  showContextMenuAt: (clientX: number, clientY: number, actions: ContextMenuAction[]) => void;
  inspector: FloatingWindow;
  applySelection: (nextSelection: RenderSelection) => void;
  preservedLandmarkLanes: () => InfillLane[];
  refresh: () => void;
  documents: Pick<DocumentsState, "documentState">;
  interaction: Pick<
    InteractionState,
    | "selection"
    | "activeGroupId"
    | "inspectedInfo"
    | "tool"
    | "buildingModelId"
    | "buildingQuality"
    | "buildingPalette"
    | "buildingFacingDegrees"
    | "buildingHoverPoint"
    | "buildingAnchor"
    | "buildingGesture"
    | "buildingShift"
    | "buildingEditId"
  >;
}

/** Live getters prevent snapshots of the current document or UI state. */
export function createInspectorController(ctx: InspectorContext) {
  const { checkbox, divider, label, makeButton, makeIconButton, numberInput, rangeInput, select, toggleLabel } =
    ctx.controls;
  function appendApproachBeyondControls(
    container: HTMLElement,
    groupId: Id,
    current: ApproachBeyond | undefined
  ): void {
    const wrap = document.createElement("div");
    wrap.className = "ce-beyond-controls";
    wrap.style.display = "flex";
    wrap.style.flexDirection = "column";
    wrap.style.gap = "6px";
    wrap.style.marginTop = "8px";
    wrap.style.padding = "8px";
    wrap.style.border = "1px solid var(--line, #ccc)";
    wrap.style.borderRadius = "4px";
    wrap.style.background = "rgba(0,0,0,0.03)";

    const norm = normalizeApproachBeyond(current);

    const PRESETS = [
      {
        id: "city_domestic",
        get label() {
          return editorText("cityEditor.messages.cityHomeRealm");
        },
        data: {
          realm: { relation: "domestic" as const },
          settlement: { scale: "city" as const, role: "generic" as const, population: 15000, wealth: 70 }
        }
      },
      {
        id: "granary_domestic",
        get label() {
          return editorText("cityEditor.messages.foodSupplyingVillageHomeRealm");
        },
        data: {
          realm: { relation: "domestic" as const },
          settlement: { scale: "village" as const, role: "granary" as const, population: 800, wealth: 45 }
        }
      },
      {
        id: "fortress_enemy",
        get label() {
          return editorText("cityEditor.messages.fortressTownEnemyRealm");
        },
        data: {
          realm: { relation: "Enemy" as const },
          settlement: { scale: "town" as const, role: "fortress" as const, population: 4000, wealth: 55 }
        }
      },
      {
        id: "market_ally",
        get label() {
          return editorText("cityEditor.messages.tradingCityAlly");
        },
        data: {
          realm: { relation: "Ally" as const },
          settlement: { scale: "city" as const, role: "market" as const, population: 14000, wealth: 75 }
        }
      },
      {
        id: "hamlet_domestic",
        get label() {
          return editorText("cityEditor.messages.depopulatedHamletHomeRealm");
        },
        data: {
          realm: { relation: "domestic" as const },
          settlement: { scale: "hamlet" as const, role: "generic" as const, population: 150, wealth: 25 }
        }
      }
    ] as const;

    // プリセットセレクタ
    const presetSelect = document.createElement("select");
    presetSelect.className = "ce-approach-beyond-select";
    const noneOption = document.createElement("option");
    noneOption.value = "";
    noneOption.textContent = editorText("cityEditor.messages.none");
    presetSelect.appendChild(noneOption);
    for (const p of PRESETS) {
      const opt = document.createElement("option");
      opt.value = p.id;
      opt.textContent = p.label;
      presetSelect.appendChild(opt);
    }

    if (!norm) {
      presetSelect.value = "";
    } else if (norm.realm.relation === "domestic" && norm.settlement.scale === "city") {
      presetSelect.value = "city_domestic";
    } else if (norm.realm.relation === "domestic" && norm.settlement.scale === "village") {
      presetSelect.value = "granary_domestic";
    } else if (norm.realm.relation === "Enemy") {
      presetSelect.value = "fortress_enemy";
    } else if (norm.realm.relation === "Ally") {
      presetSelect.value = "market_ally";
    } else if (norm.realm.relation === "domestic" && norm.settlement.scale === "hamlet") {
      presetSelect.value = "hamlet_domestic";
    } else {
      presetSelect.value = "";
    }

    wrap.append(label(editorText("cityEditor.messages.beyondTheRoadPreset"), presetSelect));

    ctx.scope.listen(presetSelect, "change", () => {
      const next = clone(ctx.documents.documentState);
      const target = next.featureGroups.find(c => c.id === groupId);
      if (target?.kind !== "road") return;
      if (!presetSelect.value) {
        delete target.beyond;
        ctx.commit(next, editorText("cityEditor.messages.clearRoadDestination"));
        return;
      }
      const found = PRESETS.find(p => p.id === presetSelect.value);
      if (found) {
        target.beyond = structuredClone(found.data as ApproachBeyondData);
        ctx.commit(next, editorText("cityEditor.messages.changeRoadDestination"));
      }
    });

    if (norm) {
      // 1. 国・外交関係
      const realmSelect = document.createElement("select");
      realmSelect.className = "ce-beyond-realm-select";
      for (const rel of REALM_RELATIONS) {
        const opt = document.createElement("option");
        opt.value = rel;
        opt.textContent = REALM_RELATION_LABELS[rel];
        realmSelect.appendChild(opt);
      }
      realmSelect.value = norm.realm.relation;

      // 相手国名
      const stateInput = document.createElement("input");
      stateInput.type = "text";
      stateInput.className = "ce-beyond-state-input";
      stateInput.placeholder = editorText("cityEditor.messages.homeRealmOrRealmName");
      stateInput.value = norm.realm.stateName ?? "";

      // 2. 都市規模
      const scaleSelect = document.createElement("select");
      scaleSelect.className = "ce-beyond-scale-select";
      for (const s of SETTLEMENT_SCALES) {
        const opt = document.createElement("option");
        opt.value = s;
        opt.textContent = SETTLEMENT_SCALE_LABELS[s];
        scaleSelect.appendChild(opt);
      }
      scaleSelect.value = norm.settlement.scale;

      // 都市役割
      const roleSelect = document.createElement("select");
      roleSelect.className = "ce-beyond-role-select";
      for (const r of SETTLEMENT_ROLES) {
        const opt = document.createElement("option");
        opt.value = r;
        opt.textContent = SETTLEMENT_ROLE_LABELS[r];
        roleSelect.appendChild(opt);
      }
      roleSelect.value = norm.settlement.role ?? "generic";

      // 都市名
      const nameInput = document.createElement("input");
      nameInput.type = "text";
      nameInput.className = "ce-beyond-name-input";
      nameInput.placeholder = editorText("cityEditor.messages.cityNameOptional");
      nameInput.value = norm.settlement.name ?? "";

      // 人口
      const popInput = document.createElement("input");
      popInput.type = "number";
      popInput.min = "10";
      popInput.step = "100";
      popInput.className = "ce-beyond-pop-input";
      popInput.value = String(norm.settlement.population ?? 1000);

      // 富
      const wealthInput = document.createElement("input");
      wealthInput.type = "number";
      wealthInput.min = "0";
      wealthInput.max = "100";
      wealthInput.className = "ce-beyond-wealth-input";
      wealthInput.value = String(norm.settlement.wealth ?? 50);

      // 評価パネル
      const assessBox = document.createElement("div");
      assessBox.className = "ce-beyond-assessment";
      assessBox.style.fontSize = "12px";
      assessBox.style.lineHeight = "1.4";
      assessBox.style.padding = "6px 8px";
      assessBox.style.background = "#fff";
      assessBox.style.borderRadius = "3px";
      assessBox.style.border = "1px solid rgba(0,0,0,0.12)";

      const assess = evaluateApproachBeyond(norm, {
        extentMeters: ctx.documents.documentState.frame.extentMeters,
        hasWalls: ctx.documents.documentState.featureGroups.some(g => g.kind === "wall")
      });

      if (assess) {
        assessBox.innerHTML = `
          <div style="font-weight: bold; margin-bottom: 4px; display: flex; justify-content: space-between;">
            <span>${editorHtml("cityEditor.messages.utility")}<span style="color: #2e7d32;">${assess.utilityLabel}</span></span>
            <span>${editorHtml("cityEditor.messages.defenceNeeded")}<span style="color: #c62828;">${assess.defenseLabel}</span></span>
          </div>
          <div style="color: #333; margin-bottom: 2px;">• ${assess.utilityReason}</div>
          <div style="color: #333;">• ${assess.defenseReason}</div>
        `;
      }

      function updateData(mutator: (d: ApproachBeyondData) => void, desc: string) {
        const next = clone(ctx.documents.documentState);
        const target = next.featureGroups.find(c => c.id === groupId);
        if (target?.kind !== "road") return;
        const currentData =
          normalizeApproachBeyond(target.beyond) ?? structuredClone(PRESETS[0].data as ApproachBeyondData);
        mutator(currentData);
        target.beyond = currentData;
        ctx.commit(next, desc);
      }

      ctx.scope.listen(realmSelect, "change", () => {
        updateData(d => {
          d.realm.relation = realmSelect.value as BeyondRealmRelation;
        }, editorText("cityEditor.messages.changeDiplomaticRelationship"));
      });
      ctx.scope.listen(stateInput, "change", () => {
        updateData(d => {
          d.realm.stateName = stateInput.value || undefined;
        }, editorText("cityEditor.messages.changeDestinationRealmName"));
      });
      ctx.scope.listen(scaleSelect, "change", () => {
        updateData(d => {
          d.settlement.scale = scaleSelect.value as SettlementScale;
        }, editorText("cityEditor.messages.changeSettlementScale"));
      });
      ctx.scope.listen(roleSelect, "change", () => {
        updateData(d => {
          d.settlement.role = roleSelect.value as SettlementRole;
        }, editorText("cityEditor.messages.changeSettlementRole"));
      });
      ctx.scope.listen(nameInput, "change", () => {
        updateData(d => {
          d.settlement.name = nameInput.value || undefined;
        }, editorText("cityEditor.messages.changeSettlementName"));
      });
      ctx.scope.listen(popInput, "change", () => {
        updateData(d => {
          d.settlement.population = Number(popInput.value) || 1000;
        }, editorText("cityEditor.messages.changeDestinationPopulation"));
      });
      ctx.scope.listen(wealthInput, "change", () => {
        updateData(d => {
          d.settlement.wealth = Number(wealthInput.value) || 50;
        }, editorText("cityEditor.messages.changeDestinationEconomy"));
      });

      wrap.append(
        label(editorText("cityEditor.messages.realmAndDiplomacy"), realmSelect),
        label(editorText("cityEditor.messages.realmName"), stateInput),
        label(editorText("cityEditor.messages.settlementScale"), scaleSelect),
        label(editorText("cityEditor.messages.specialisedRole"), roleSelect),
        label(editorText("cityEditor.messages.settlementName"), nameInput),
        label(editorText("cityEditor.messages.estimatedPopulation"), popInput),
        label(editorText("cityEditor.messages.economicIndexWealth0100"), wealthInput),
        label(editorText("cityEditor.messages.settlementAndDefenceAssessment"), assessBox)
      );
    }

    container.appendChild(wrap);
  }

  /** Flat castle ground over the cell elevations: none, a cliff-edged platform, or one with an earth slope. */
  function appendCastlePlatform(container: HTMLElement, castle: CastlePlan): void {
    const state = ctx.documents.documentState;
    const current = castlePlatform(state, castle.id);
    const siteLevels = castleSiteFaceIds(state, castle)
      .map(id => editableFaceElevation(state, id))
      .filter((value): value is number => Number.isFinite(value));
    const level = current?.levelMeters ?? Math.round(Math.max(1, ...siteLevels) + 10);
    const run = current?.edge.kind === "slope" ? current.edge.runMeters : 15;
    const mode = document.createElement("select");
    mode.className = "ce-select";
    for (const [value, key] of [
      ["natural", "cityEditor.messages.castlePlatformNatural"],
      ["cliff", "cityEditor.messages.castlePlatformCliff"],
      ["slope", "cityEditor.messages.castlePlatformSlope"]
    ] as const) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = editorText(key);
      mode.append(option);
    }
    mode.value = current?.edge.kind ?? "natural";
    const levelInput = numberInput(String(level), "1", "0.5");
    const runInput = numberInput(String(run), "1", "1");
    for (const control of [mode, levelInput, runInput]) control.disabled = castle.locked;
    const apply = () => {
      const levelMeters = Number(levelInput.value),
        runMeters = Number(runInput.value);
      if (mode.value !== "natural" && !(Number.isFinite(levelMeters) && levelMeters > 0)) return;
      if (mode.value === "slope" && !(Number.isFinite(runMeters) && runMeters > 0)) return;
      ctx.runContextAction(
        () =>
          setCastlePlatform(
            ctx.documents.documentState,
            castle.id,
            mode.value === "natural"
              ? null
              : {
                  levelMeters,
                  edge: mode.value === "slope" ? { kind: "slope", runMeters } : { kind: "cliff" }
                }
          ),
        editorText("cityEditor.messages.castlePlatform")
      );
    };
    for (const control of [mode, levelInput, runInput]) ctx.scope.listen(control, "change", apply);
    container.append(label(editorText("cityEditor.messages.castlePlatform"), mode));
    if (current) container.append(label(editorText("cityEditor.messages.castlePlatformLevel"), levelInput));
    if (current?.edge.kind === "slope")
      container.append(label(editorText("cityEditor.messages.castlePlatformSlopeRun"), runInput));
    if (current?.edge.kind === "cliff" && !castleRamp(state, castle.id))
      container.append(text(editorText("cityEditor.messages.castleRampNone")));
  }

  function populateInspectorEditControls(container: HTMLElement): void {
    if (
      populateFortSiteInspector(
        container,
        ctx.documents.documentState,
        ctx.interaction.selection.inspectedId,
        ctx.controls,
        ctx.runContextAction
      )
    )
      return;
    const castle = ctx.documents.documentState.castles?.find(
      c =>
        c.id === ctx.interaction.selection.inspectedId ||
        (ctx.interaction.selection.faceId &&
          (
            c.siteFaceIds ?? ctx.documents.documentState.defenseCircuits?.find(d => d.id === c.circuitId)?.areaFaceIds
          )?.includes(ctx.interaction.selection.faceId))
    );
    if (castle) {
      const fortressSelect = document.createElement("select");
      fortressSelect.className = "ce-select ce-fortress-model";
      fortressSelect.setAttribute("aria-label", editorText("cityEditor.messages.fortressModel"));
      const fits = !!fortressPlacement(ctx.documents.documentState, castle);
      const choices = [
        ["procedural", editorText("cityEditor.messages.fortressProcedural")],
        ["hospitalier-1270", editorText("cityEditor.messages.fortressKrak1270")],
        ["mamluk-1302", editorText("cityEditor.messages.fortressKrak1302")]
      ];
      for (const [value, title] of choices) {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = title;
        option.disabled = value !== "procedural" && !fits;
        fortressSelect.append(option);
      }
      fortressSelect.value = castle.fortress?.phase ?? "procedural";
      fortressSelect.disabled = castle.locked;
      ctx.scope.listen(fortressSelect, "change", () =>
        ctx.runContextAction(
          () =>
            setCastleFortress(
              ctx.documents.documentState,
              castle.id,
              fortressSelect.value === "procedural" ? null : (fortressSelect.value as KrakPhase)
            ),
          editorText("cityEditor.messages.fortressModel")
        )
      );
      if (!castle.siteFaceIds) {
        container.append(label(editorText("cityEditor.messages.fortressModel"), fortressSelect));
        if (!fits) container.append(text(editorText("cityEditor.messages.fortressSiteTooSmall")));
        if (castle.fortress) container.append(text(editorText("cityEditor.messages.fortressSchematic")));
      }
      const circuit = ctx.documents.documentState.defenseCircuits?.find(item => item.id === castle.circuitId);
      for (const faceId of ctx.documents.documentState.fortSite?.castleId === castle.id
        ? []
        : (castle.siteFaceIds ?? circuit?.areaFaceIds ?? [])) {
        const face = ctx.documents.documentState.mesh.faces[faceId];
        if (!face) continue;
        const elevation = numberInput(String(editableFaceElevation(ctx.documents.documentState, face.id)), "1", "1");
        elevation.disabled = castle.locked || face.properties.locked;
        ctx.scope.listen(elevation, "change", () => {
          const height = Number(elevation.value);
          if (!Number.isFinite(height) || height <= 0) return;
          ctx.runContextAction(
            () => editFaceElevation(ctx.documents.documentState, faceId, height),
            editorText("cityEditor.messages.elevation")
          );
        });
        container.append(label(`${editorText("cityEditor.messages.elevation")} (${faceId})`, elevation));
      }
      if (ctx.documents.documentState.fortSite?.castleId !== castle.id) appendCastlePlatform(container, castle);
      const styleSelect = document.createElement("select");
      styleSelect.className = "ce-select ce-inspector-castle-style";
      styleSelect.setAttribute("aria-label", editorText("cityEditor.messages.castleStyle"));
      styleSelect.disabled = castle.locked || !!castle.fortress;
      const styleChoices: Array<[string, string]> = [
        ["auto", editorText("cityEditor.messages.automaticAssessment")],
        ...Object.entries(CASTLE_STYLE_PROFILES).map(([k, p]) => [k, p.label] as [string, string])
      ];
      for (const [val, lbl] of styleChoices) {
        const opt = document.createElement("option");
        opt.value = val;
        opt.textContent = lbl;
        if (val === (castle.castleStyle ?? "auto")) opt.selected = true;
        styleSelect.appendChild(opt);
      }
      styleSelect.onchange = () => {
        ctx.runContextAction(() => {
          const next = clone(ctx.documents.documentState);
          const target = next.castles?.find(c => c.id === castle.id);
          if (!target) return null;
          if (styleSelect.value === "auto") {
            delete target.castleStyle;
          } else {
            target.castleStyle = styleSelect.value as CastleStyle;
          }
          return next;
        }, editorText("cityEditor.messages.castleStyleChange"));
      };

      container.append(
        text(
          editorText("cityEditor.messages.castleCityEditorPage", {
            value0: castle.position,
            value1: castle.relationship,
            value2: castle.form
          })
        ),
        ...(!castle.fortress ? [styleSelect] : []),
        makeButton(
          castle.locked ? editorText("cityEditor.messages.unlockCastle") : editorText("cityEditor.messages.lockCastle"),
          () =>
            ctx.runContextAction(
              () => setCastleLocked(ctx.documents.documentState, castle.id, !castle.locked),
              editorText("cityEditor.messages.castleLock")
            )
        ),
        ...(!castle.fortress && !castle.siteFaceIds
          ? [
              makeButton(editorText("cityEditor.messages.regenerateCastleInterior"), () =>
                ctx.runContextAction(
                  () => regenerateCastleInterior(ctx.documents.documentState, castle.id, false),
                  editorText("cityEditor.messages.castleLayout")
                )
              ),
              makeButton(editorText("cityEditor.messages.switchCastleForm"), () =>
                ctx.runContextAction(
                  () => regenerateCastleInterior(ctx.documents.documentState, castle.id),
                  editorText("cityEditor.messages.castleInterior")
                )
              )
            ]
          : []),
        makeButton(editorText("cityEditor.messages.deleteCastle"), () =>
          ctx.runContextAction(
            () => deleteCastle(ctx.documents.documentState, castle.id),
            editorText("cityEditor.messages.deleteCastle")
          )
        )
      );
      if (castle.fortress) return;
      for (const part of castle.parts) {
        const input = checkbox(part.locked, checked =>
          ctx.runContextAction(
            () => setCastlePartLocked(ctx.documents.documentState, castle.id, part.id, checked),
            editorText("cityEditor.messages.castleBuildingLock")
          )
        );
        input.disabled = castle.locked;
        container.append(toggleLabel(editorText("cityEditor.messages.lock", { value0: part.role }), input));
      }
      return;
    }
    if (
      ctx.interaction.selection.faceId &&
      !reservedCastleFaces(ctx.documents.documentState).has(ctx.interaction.selection.faceId)
    )
      container.append(
        makeButton(editorText("cityEditor.messages.createACastleInTheSelectedCell"), () =>
          ctx.runContextAction(
            () => createCastleBuildingOnFace(ctx.documents.documentState, ctx.interaction.selection.faceId!),
            editorText("cityEditor.messages.createCastle")
          )
        )
      );

    function appendWallMaterialControls(targetContainer: HTMLElement, wallGroup: EdgeFeatureGroup): void {
      const materialSelect = document.createElement("select");
      const optStone = document.createElement("option");
      optStone.value = "stone";
      optStone.textContent = editorText("cityEditor.messages.stoneMasonryWalls");
      const optWood = document.createElement("option");
      optWood.value = "wood";
      optWood.textContent = editorText("cityEditor.messages.woodPalisadeAndDefensiveWalls");
      materialSelect.append(optStone, optWood);
      materialSelect.value = wallGroup.wallMaterial ?? "stone";
      ctx.scope.listen(materialSelect, "change", () => {
        const nextMat = materialSelect.value as "stone" | "wood";
        const next = clone(ctx.documents.documentState);
        const target = next.featureGroups.find(c => c.id === wallGroup.id);
        if (target && target.kind === "wall") {
          target.wallMaterial = nextMat;
          target.style = {
            ...target.style,
            color: nextMat === "wood" ? "#7a522c" : "#342a22",
            widthMeters: nextMat === "wood" ? 2.4 : Math.max(4, target.style.widthMeters)
          };
          ctx.commit(
            next,
            editorText("cityEditor.messages.setMaterialTo", {
              value0: wallGroup.name,
              value1:
                nextMat === "wood" ? editorText("cityEditor.messages.wood") : editorText("cityEditor.messages.stone")
            })
          );
        }
      });

      const walkwaySelect = document.createElement("select");
      const optAuto = document.createElement("option");
      optAuto.value = "auto";
      optAuto.textContent = editorText("cityEditor.messages.automaticBasedOnWidth");
      const optWalkway = document.createElement("option");
      optWalkway.value = "walkway";
      optWalkway.textContent = editorText("cityEditor.messages.presentWallTopWalkway");
      const optNone = document.createElement("option");
      optNone.value = "none";
      optNone.textContent = editorText("cityEditor.messages.nonePalisadeOrSingleStoneWall");
      walkwaySelect.append(optAuto, optWalkway, optNone);
      walkwaySelect.value = wallGroup.walkway ?? "auto";
      ctx.scope.listen(walkwaySelect, "change", () => {
        const nextWalkway = walkwaySelect.value as "auto" | "none" | "walkway";
        const next = clone(ctx.documents.documentState);
        const target = next.featureGroups.find(c => c.id === wallGroup.id);
        if (target && target.kind === "wall") {
          target.walkway = nextWalkway;
          ctx.commit(
            next,
            editorText("cityEditor.messages.setWalkwayTo", { value0: wallGroup.name, value1: nextWalkway })
          );
        }
      });

      const currentWidth = wallGroup.style.widthMeters;
      const widthSlider = rangeInput(String(currentWidth), "1.0", "8.0", "0.2");
      const widthValue = document.createElement("span");
      widthValue.style.marginLeft = "6px";
      widthValue.style.fontSize = "11px";
      widthValue.textContent = editorText("cityEditor.messages.wallWidthMetres", { value0: currentWidth.toFixed(1) });

      ctx.scope.listen(widthSlider, "input", () => {
        widthValue.textContent = editorText("cityEditor.messages.wallWidthMetres", {
          value0: parseFloat(widthSlider.value).toFixed(1)
        });
      });
      ctx.scope.listen(widthSlider, "change", () => {
        const nextWidth = parseFloat(widthSlider.value);
        if (!Number.isFinite(nextWidth) || nextWidth <= 0) return;
        const next = clone(ctx.documents.documentState);
        const target = next.featureGroups.find(c => c.id === wallGroup.id);
        if (target && target.kind === "wall") {
          target.style = { ...target.style, widthMeters: nextWidth };
          ctx.commit(
            next,
            editorText("cityEditor.messages.setWidthToM", { value0: wallGroup.name, value1: nextWidth.toFixed(1) })
          );
        }
      });

      const widthRow = document.createElement("div");
      widthRow.style.display = "flex";
      widthRow.style.alignItems = "center";
      widthRow.append(widthSlider, widthValue);

      targetContainer.append(
        divider(),
        label(editorText("cityEditor.messages.wallMaterialCityEditorPage"), materialSelect),
        label(editorText("cityEditor.messages.wallTopWalkway"), walkwaySelect),
        label(editorText("cityEditor.messages.wallThicknessWidth"), widthRow)
      );
    }

    if (ctx.interaction.selection.edgeId && ctx.interaction.activeGroupId) {
      const group = ctx.documents.documentState.featureGroups.find(
        candidate => candidate.id === ctx.interaction.activeGroupId
      );
      if (group) {
        container.append(
          text(
            editorText("cityEditor.messages.selectedEdgeIn", {
              value0: ctx.interaction.selection.edgeId,
              value1: group.name
            })
          ),
          makeIconButton("×", editorText("cityEditor.messages.deleteSelectedEdge"), () => {
            const next = removeEdgeFromGroup(
              ctx.documents.documentState,
              group.id,
              ctx.interaction.selection.edgeId as Id
            );
            if (next) {
              ctx.interaction.selection.edgeId = null;
              ctx.commit(next, editorText("cityEditor.messages.deleteEdgeIn", { value0: group.name }));
            }
          })
        );
        if (group.kind === "road") appendApproachBeyondControls(container, group.id, group.beyond);
        if (group.kind === "wall") appendWallMaterialControls(container, group as EdgeFeatureGroup);
        return;
      }
    }
    if (ctx.interaction.activeGroupId) {
      const group = ctx.documents.documentState.featureGroups.find(
        candidate => candidate.id === ctx.interaction.activeGroupId
      );
      if (group) {
        if (group.kind === "road") appendApproachBeyondControls(container, group.id, group.beyond);
        if (group.kind === "wall") appendWallMaterialControls(container, group as EdgeFeatureGroup);
        container.appendChild(
          text(
            group.kind === "road"
              ? editorText("cityEditor.messages.describeTheDestinationOfARoadFromAnOuterWall")
              : group.locked
                ? `${group.name} is locked`
                : editorText("cityEditor.messages.routeDrawingInRiverRoadOrWallModeLeftDrag")
          )
        );
        return;
      }
    }
    if (ctx.interaction.selection.vertexId) {
      const vertex = ctx.documents.documentState.mesh.vertices[ctx.interaction.selection.vertexId];
      if (!vertex) return;
      const gate = ctx.documents.documentState.gates.find(candidate => candidate.vertexId === vertex.id);
      const wallVertex = vertexHasWall(ctx.documents.documentState, vertex.id);
      const gateButton = makeIconButton(
        gate ? "⌑" : "＋",
        gate
          ? editorText("cityEditor.messages.removeGate")
          : editorText("cityEditor.messages.placeGateOnThisWallVertex"),
        () => {
          if (gate) {
            const next = toggleGate(ctx.documents.documentState, vertex.id);
            if (next) ctx.commit(next, editorText("cityEditor.messages.removeGate"));
            return;
          }
          if (vertexHasWallPassage(ctx.documents.documentState, vertex.id)) {
            const next = toggleGate(ctx.documents.documentState, vertex.id);
            if (next) {
              ctx.commit(next, editorText("cityEditor.messages.placeGate"));
              return;
            }
          }
          const splitOpened = openGatePassage(ctx.documents.documentState, vertex.id);
          if (splitOpened) {
            ctx.commit(splitOpened, editorText("cityEditor.messages.placeGate"));
            return;
          }
          const candidates = gateOpeningCandidates(ctx.documents.documentState, vertex.id);
          if (candidates.length === 1) {
            const next = placeGateOpening(ctx.documents.documentState, vertex.id, candidates[0].vertexId);
            if (next) ctx.commit(next, editorText("cityEditor.messages.placeGate"));
            else ctx.showNotice(editorText("cityEditor.messages.cannotCreateAThroughRoadAtThisWallVertex"));
            return;
          }
          if (!candidates.length) {
            ctx.showNotice(editorText("cityEditor.messages.thisWallVertexHasNoEdgeThatCanBecomeA"));
            return;
          }
          const bounds = gateButton.getBoundingClientRect();
          ctx.showContextMenuAt(
            bounds.right + 6,
            bounds.top,
            candidates.map(candidate => ({
              label: editorText("cityEditor.messages.openVia", {
                value0: candidate.edgeId,
                value1: candidate.vertexId
              }),
              run: () =>
                ctx.runContextAction(
                  () => placeGateOpening(ctx.documents.documentState, vertex.id, candidate.vertexId),
                  editorText("cityEditor.messages.placeGate")
                ),
              highlight: { vertexId: candidate.vertexId, edgeId: candidate.edgeId }
            }))
          );
        }
      );
      gateButton.disabled = !wallVertex;
      container.append(
        text(editorText("cityEditor.messages.vertexCityEditorPage", { value0: vertex.id })),
        text(
          wallVertex
            ? editorText("cityEditor.messages.placeAGateToSplitAdjacentCellsAndCreateA")
            : editorText("cityEditor.messages.drawAnOuterWallThroughThisVertexBeforePlacingA")
        ),
        gateButton
      );
      return;
    }
    if (ctx.interaction.selection.faceId) {
      const face = ctx.documents.documentState.mesh.faces[ctx.interaction.selection.faceId];
      if (!face) return;
      const water = select(["land", "sea", "lake", "openWater"], face.properties.water);
      ctx.scope.listen(water, "change", () =>
        ctx.commit(
          setFaceWater(ctx.documents.documentState, face.id, water.value as WaterKind),
          editorText("cityEditor.messages.setWater", { value0: water.value })
        )
      );
      const elevation = numberInput(String(editableFaceElevation(ctx.documents.documentState, face.id)), "-1000", "1");
      elevation.className = "ce-cell-elevation";
      ctx.scope.listen(elevation, "change", () =>
        ctx.commit(
          editFaceElevation(ctx.documents.documentState, face.id, Number(elevation.value)),
          editorText("cityEditor.messages.setElevation")
        )
      );
      const depth = numberInput(String(face.properties.depth ?? 3), "0", "0.1");
      depth.disabled = face.properties.locked || face.properties.water === "land";
      ctx.scope.listen(depth, "change", () =>
        ctx.commit(
          setFaceDepth(ctx.documents.documentState, face.id, Number(depth.value)),
          editorText("cityEditor.messages.setWaterDepth")
        )
      );
      const ward = select(
        [
          "",
          "market",
          "castle",
          "merchant",
          "craftsmen",
          "patriciate",
          "harbor",
          "park",
          "cemetery",
          ...(ctx.documents.documentState.gridKind === "evolution" ? ["farm"] : []),
          "empty"
        ],
        face.properties.ward ?? ""
      );
      const patriciateOption = [...ward.options].find(o => o.value === "patriciate");
      if (patriciateOption) patriciateOption.textContent = editorText("cityEditor.messages.patriciateWealthyDistrict");
      const cemeteryOption = [...ward.options].find(o => o.value === "cemetery");
      if (cemeteryOption) cemeteryOption.textContent = editorText("cityEditor.messages.cemeteryBurialGround");
      water.disabled = elevation.disabled = ward.disabled = face.properties.locked;
      ctx.scope.listen(ward, "change", () => {
        if (face.properties.locked) return;
        const next = clone(ctx.documents.documentState);
        next.mesh.faces[face.id].properties.ward = (ward.value || null) as WardKind | null;
        if (face.properties.ward === "cemetery" || ward.value === "cemetery") syncDocumentCemeteries(next, [face.id]);
        ctx.commit(
          next,
          ward.value
            ? editorText("cityEditor.messages.setWard", { value0: ward.value })
            : editorText("cityEditor.messages.clearWard")
        );
      });
      if (
        ctx.documents.documentState.gridKind === "evolution" ||
        ctx.documents.documentState.buildingPattern === "medieval"
      ) {
        const district = resolveDistricts(ctx.documents.documentState, ctx.documents.documentState.fabric).find(d =>
          d.faceIds.includes(face.id)
        );
        const parameters = district?.parameters ?? defaultDistrictParameters(face, ctx.documents.documentState);
        container.append(
          text(editorText("cityEditor.messages.districtCells", { value0: district?.faceIds.length ?? 1 }))
        );
        const fields = [
          ["occupancy", editorText("cityEditor.messages.lotOccupancy"), parameters.occupancy * 100, 0, 100, 1],
          ["coverage", editorText("cityEditor.messages.buildingCoverage"), parameters.coverage * 100, 15, 100, 1],
          ["lotArea", editorText("cityEditor.messages.targetLotAreaM2"), parameters.lotArea, 80, 3000, 10],
          ["laneWidth", editorText("cityEditor.messages.laneWidthM"), parameters.laneWidth, 1, 12, 0.2],
          [
            "orientation",
            editorText("cityEditor.messages.localStreetDirection"),
            (parameters.orientation * 180) / Math.PI,
            -180,
            180,
            1
          ]
        ] as const;
        for (const [key, title, value, min, max, step] of fields) {
          if (key === "coverage" && ctx.documents.documentState.buildingPattern === "medieval") continue;
          const input = numberInput(String(Math.round(value * 100) / 100), String(min), String(step));
          input.max = String(max);
          input.setAttribute("aria-label", title);
          input.disabled = face.properties.locked;
          ctx.scope.listen(input, "change", () => {
            const number = Number(input.value);
            const value =
              key === "occupancy" || key === "coverage"
                ? number / 100
                : key === "orientation"
                  ? (number * Math.PI) / 180
                  : number;
            const next = setDistrictParameters(ctx.documents.documentState, face.id, { [key]: value });
            if (next) ctx.commit(next, editorText("cityEditor.messages.editDistrictDensity"));
            else ctx.showNotice(editorText("cityEditor.messages.enterAValueWithinTheDistrictSettingRange"));
          });
          container.append(label(title, input));
        }
        if (
          ctx.documents.documentState.buildingPattern === "medieval" ||
          ctx.documents.documentState.fabric?.version === 5
        ) {
          const composition = select(
            ["standard", "commercial", "warehouses", "estates"],
            parameters.composition ?? "standard"
          );
          for (const option of [...composition.options])
            option.textContent = (
              {
                get standard() {
                  return editorText("cityEditor.messages.matchDistrict");
                },
                get commercial() {
                  return editorText("cityEditor.messages.merchantHouses");
                },
                get warehouses() {
                  return editorText("cityEditor.messages.warehouses");
                },
                get estates() {
                  return editorText("cityEditor.messages.manors");
                }
              } as Record<string, string>
            )[option.value];
          composition.disabled = face.properties.locked;
          ctx.scope.listen(composition, "change", () => {
            const next = setDistrictParameters(ctx.documents.documentState, face.id, {
              composition: composition.value as NonNullable<typeof parameters.composition>
            });
            if (next) ctx.commit(next, editorText("cityEditor.messages.changeBuildingComposition"));
          });
          container.append(label(editorText("cityEditor.messages.buildingComposition"), composition));
          for (const [key, title, initial] of [
            ["sizeVariation", editorText("cityEditor.messages.sizeVariation"), 0.7],
            ["gardenAmount", editorText("cityEditor.messages.gardensAndWorkYards"), 0.55],
            ["parcelCoverage", editorText("cityEditor.messages.targetBuildingCoverage"), 0.55]
          ] as const) {
            const value = parameters[key] ?? (key === "parcelCoverage" ? null : initial);
            const input = numberInput(
              value === null ? "" : String(Math.round(Math.max(key === "parcelCoverage" ? 0.55 : 0, value) * 100)),
              key === "parcelCoverage" ? "55" : "0",
              "1"
            );
            if (key === "parcelCoverage") input.placeholder = editorText("cityEditor.messages.matchPurpose");
            input.max = key === "parcelCoverage" ? "90" : "100";
            input.disabled = face.properties.locked;
            ctx.scope.listen(input, "change", () => {
              const next = setDistrictParameters(ctx.documents.documentState, face.id, {
                [key]: key === "parcelCoverage" && input.value === "" ? undefined : Number(input.value) / 100
              });
              if (next) ctx.commit(next, editorText("cityEditor.messages.editParcelProfile"));
              else ctx.showNotice(editorText("cityEditor.messages.enterAValueWithinTheDistrictSettingRange"));
            });
            container.append(label(title, input));
          }
          const preset = select(["small", "dense", "warehouse"], parameters.harborPreset ?? "dense");
          preset.options[0].textContent = editorText("cityEditor.messages.smallHarbour");
          preset.options[1].textContent = editorText("cityEditor.messages.denseTradingHarbour");
          preset.options[2].textContent = editorText("cityEditor.messages.warehouseHarbour");
          preset.disabled = face.properties.locked;
          ctx.scope.listen(preset, "change", () => {
            const next = setDistrictParameters(ctx.documents.documentState, face.id, {
              harborPreset: preset.value as NonNullable<typeof parameters.harborPreset>
            });
            if (next) ctx.commit(next, editorText("cityEditor.messages.changeHarborPreset"));
          });
          if (face.properties.ward === "harbor" || parameters.composition === "warehouses")
            container.append(label(editorText("cityEditor.messages.harbourComposition"), preset));
        }
        container.append(divider());
      }
      const heightLimits = buildingHeightLimitControls(
        ctx.scope,
        face.properties.buildingHeightLimit,
        "ce-cell-height",
        limit => {
          const next = clone(ctx.documents.documentState);
          next.mesh.faces[face.id].properties.buildingHeightLimit = limit;
          ctx.commit(
            withBuildingHeightPolicy(next, next.buildingHeightPolicy, ctx.documents.documentState),
            editorText("cityEditor.messages.changeBuildingHeights")
          );
        }
      );
      heightLimits.disabled = face.properties.locked;
      container.append(heightLimits);
      const vertices = faceVertices(ctx.documents.documentState.mesh, face);
      const splitFrom = select(vertices, vertices[0]);
      const splitTo = select(vertices, vertices[Math.floor(vertices.length / 2)]);
      const neighbors = faceNeighbors(ctx.documents.documentState.mesh, face.id);
      const mergeWith = select(neighbors, neighbors[0] ?? "");
      container.append(
        label(editorText("cityEditor.messages.elevation"), elevation),
        label(editorText("cityEditor.messages.water"), water),
        ...(face.properties.water !== "land" ? [label(editorText("cityEditor.messages.depthM"), depth)] : []),
        label(editorText("cityEditor.messages.ward"), ward),
        text(editorText("cityEditor.messages.wardAutomaticallyControlsTheLandmarkDrawnInThisCell")),
        divider(),
        label(editorText("cityEditor.messages.splitFrom"), splitFrom),
        label(editorText("cityEditor.messages.splitTo"), splitTo),
        makeIconButton("✂", editorText("cityEditor.messages.splitCell"), () => {
          const next = splitFace(ctx.documents.documentState, face.id, splitFrom.value, splitTo.value);
          if (next) ctx.commit(next, editorText("cityEditor.messages.splitCell"));
        }),
        label(editorText("cityEditor.messages.mergeWithCityEditorPage"), mergeWith),
        makeIconButton("⊕", editorText("cityEditor.messages.mergeCell"), () => {
          if (!mergeWith.value) return;
          const next = mergeFaces(ctx.documents.documentState, face.id, mergeWith.value);
          if (next) ctx.commit(next, editorText("cityEditor.messages.mergeCells"));
        })
      );
    }
  }

  function renderInspector(): void {
    ctx.scope.replaceChildren(ctx.inspector.content);

    if (ctx.interaction.inspectedInfo) {
      const info = ctx.interaction.inspectedInfo;
      if (info.kind === "cell" && info.id != null)
        info.elevation = editableFaceElevation(ctx.documents.documentState, String(info.id));
      const selectedCastle =
        info.kind === "castle" ? ctx.documents.documentState.castles?.find(castle => castle.id === info.id) : undefined;
      if (selectedCastle) {
        info.locked = selectedCastle.locked;
        if (selectedCastle.fortress) {
          info.label = editorText(
            selectedCastle.fortress.phase === "hospitalier-1270"
              ? "cityEditor.messages.fortressKrak1270"
              : "cityEditor.messages.fortressKrak1302"
          );
          info.modelId = selectedCastle.fortress.modelId;
          info.phase = selectedCastle.fortress.phase;
          delete info.style;
        } else {
          const profile = resolveCastleStyle(ctx.documents.documentState, selectedCastle);
          info.label = editorText("cityEditor.messages.castleCastleSvg", { value0: profile.label });
          info.style = profile.style;
          delete info.modelId;
          delete info.phase;
        }
      }
      const kind = document.createElement("strong");
      kind.className = "ce-inspector-kind cg-inspector-kind";
      kind.textContent = ctx.interaction.inspectedInfo.label;

      const content = document.createElement("pre");
      content.className = "ce-inspector-content cg-inspector-content";
      content.textContent = JSON.stringify(ctx.interaction.inspectedInfo, null, 2);

      const clearButton = makeButton(editorText("cityEditor.messages.clearSelection"), () => {
        ctx.interaction.inspectedInfo = null;
        ctx.interaction.activeGroupId = null;
        ctx.applySelection({
          faceId: null,
          edgeId: null,
          vertexId: null,
          groupId: null,
          inspectedId: null
        });
      });

      ctx.inspector.content.append(kind, content, clearButton);

      if (ctx.interaction.inspectedInfo.layer === "landmarks" && typeof ctx.interaction.inspectedInfo.id === "string") {
        const instance = ctx.documents.documentState.landmarks?.find(
          item => item.id === ctx.interaction.inspectedInfo?.id
        );
        if (instance && !instance.locked) {
          const x = numberInput(String(instance.position[0]), "-100000", "0.1");
          const y = numberInput(String(instance.position[1]), "-100000", "0.1");
          const angle = numberInput(String((instance.rotation * 180) / Math.PI), "-360", "1");
          const scale = numberInput(String(instance.scale), "0.01", "0.01");
          ctx.inspector.content.append(
            divider(),
            label(editorText("cityEditor.messages.xM"), x),
            label(editorText("cityEditor.messages.yM"), y),
            label(editorText("cityEditor.messages.rotation"), angle),
            label(editorText("cityEditor.messages.scale"), scale),
            makeButton(editorText("cityEditor.messages.updateLandmark"), () => {
              const result = transformPlacedLandmark(
                ctx.documents.documentState,
                instance.id,
                {
                  position: [Number(x.value), Number(y.value)],
                  rotation: (Number(angle.value) * Math.PI) / 180,
                  scale: Number(scale.value)
                },
                ctx.preservedLandmarkLanes()
              );
              if (result.document)
                ctx.commit(
                  result.document,
                  editorText("cityEditor.messages.update", {
                    value0: ctx.interaction.inspectedInfo?.label ?? "landmark"
                  })
                );
              else ctx.showNotice(result.reasons.join("; "));
            })
          );
          ctx.inspector.content.appendChild(
            makeButton(editorText("cityEditor.messages.deleteLandmark"), () => {
              ctx.commit(
                {
                  ...ctx.documents.documentState,
                  landmarks: ctx.documents.documentState.landmarks?.filter(item => item.id !== instance.id)
                },
                editorText("cityEditor.messages.delete", { value0: ctx.interaction.inspectedInfo?.label ?? "landmark" })
              );
              ctx.interaction.inspectedInfo = null;
              ctx.interaction.selection.inspectedId = null;
              ctx.refresh();
            })
          );
        }
      }

      if (ctx.interaction.inspectedInfo.layer === "elements" && ctx.interaction.inspectedInfo.kind === "object") {
        const item = ctx.documents.documentState.elements.find(e => e.id === ctx.interaction.inspectedInfo?.id);
        if (item?.point && !item.locked && item.objectType && isPlotPlacement(ctx.documents.documentState, item.id)) {
          const facing = facingFromRotation(frontAxisOf(item.objectType), item.rotation ?? 0);
          const x = numberInput(String(item.point[0]), "-100000", "0.1");
          const y = numberInput(String(item.point[1]), "-100000", "0.1");
          const angle = numberInput(String(facing), "0", "1");
          angle.max = "359";
          angle.setAttribute("aria-label", editorText("cityEditor.messages.buildingFacing"));
          const quality = document.createElement("select");
          quality.setAttribute("aria-label", editorText("cityEditor.messages.modelQuality"));
          syncPlacementQualityControl(quality, item.objectType, item.objectQuality);
          const palette = document.createElement("select");
          palette.setAttribute("aria-label", editorText("cityEditor.messages.marketPalette"));
          syncPlacementPaletteControl(palette, item.objectType, item.objectPalette);
          const apply = () => {
            const level = quality.disabled ? item.objectQuality : (quality.value as PlacementQuality);
            const footprint = placementFootprint(item.objectType ?? "", level);
            const position: Point = [Number(x.value), Number(y.value)];
            const facingDegrees = Number(angle.value);
            if (
              !footprint ||
              !item.objectType ||
              !Number.isFinite(facingDegrees) ||
              position.some(value => !Number.isFinite(value))
            ) {
              ctx.showNotice(editorText("cityEditor.messages.buildingNeedsField"));
              return;
            }
            const result = commitPlacement(ctx.documents.documentState, {
              id: item.id,
              modelId: item.objectType,
              quality: level,
              palette: palette.disabled ? item.objectPalette : (palette.value as MarketPalette),
              position,
              facingDegrees,
              footprint
            });
            if (!result.preview.ok) {
              ctx.showNotice(placementFailureText(result.preview.reason));
              return;
            }
            ctx.commit(result.document, editorText("cityEditor.messages.updateObject"));
          };
          ctx.inspector.content.append(
            divider(),
            text(buildingModelName(item.objectType)),
            label(editorText("cityEditor.messages.xM"), x),
            label(editorText("cityEditor.messages.yM"), y),
            label(editorText("cityEditor.messages.buildingFacing"), angle),
            ...(!quality.disabled ? [label(editorText("cityEditor.messages.modelQuality"), quality)] : []),
            ...(!palette.disabled ? [label(editorText("cityEditor.messages.marketPalette"), palette)] : []),
            makeButton(editorText("cityEditor.messages.updateObject"), apply),
            makeButton(editorText("cityEditor.messages.moveBuildingOnMap"), () => {
              ctx.interaction.tool = "building";
              ctx.interaction.buildingEditId = item.id;
              ctx.interaction.buildingModelId = item.objectType ?? ctx.interaction.buildingModelId;
              ctx.interaction.buildingQuality = item.objectQuality;
              ctx.interaction.buildingPalette = item.objectPalette;
              ctx.interaction.buildingFacingDegrees = facingFromRotation(
                frontAxisOf(item.objectType ?? ""),
                item.rotation ?? 0
              );
              ctx.interaction.buildingHoverPoint = item.point ?? null;
              ctx.interaction.buildingAnchor = item.point ?? null;
              ctx.interaction.buildingGesture = "move";
              ctx.interaction.buildingShift = false;
              ctx.refresh();
            }),
            makeButton(editorText("cityEditor.messages.connectEntrance"), () => {
              const connected = connectEntrance(ctx.documents.documentState, item.id);
              if ("error" in connected) {
                ctx.showNotice(entranceErrorText(connected.error));
                return;
              }
              ctx.commit(connected.document, editorText("cityEditor.messages.wayConnected"));
            }),
            makeButton(editorText("cityEditor.messages.deleteObject"), () => {
              ctx.commit(
                removePlacement(ctx.documents.documentState, item.id),
                editorText("cityEditor.messages.deleteObject")
              );
              ctx.interaction.inspectedInfo = null;
              ctx.interaction.selection.inspectedId = null;
              ctx.refresh();
            })
          );
        } else if (item?.point && !item.locked) {
          const x = numberInput(String(item.point[0]), "-100000", "0.1");
          const y = numberInput(String(item.point[1]), "-100000", "0.1");
          const scale = numberInput(String(objectScale(item.objectScale)), "0.1", "0.1");
          scale.max = "10";
          const angle = numberInput(String(((item.rotation ?? 0) * 180) / Math.PI), "-360", "1");
          angle.setAttribute("aria-label", editorText("cityEditor.messages.rotation"));
          ctx.scope.listen(angle, "keydown", event => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            event.stopPropagation();
            angle.dispatchEvent(new Event("change"));
          });
          ctx.scope.listen(angle, "change", () => {
            if (!angle.value.trim() || !Number.isFinite(Number(angle.value))) return;
            const current = ctx.documents.documentState.elements.find(e => e.id === item.id);
            if (!current || current.locked) return;
            const updated = { ...current, rotation: (Number(angle.value) * Math.PI) / 180 };
            if (!canPlaceObject(ctx.documents.documentState, updated)) {
              ctx.showNotice(editorText("cityEditor.messages.objectsNeedLand"));
              return;
            }
            ctx.commit(
              {
                ...ctx.documents.documentState,
                elements: ctx.documents.documentState.elements.map(e => (e.id === item.id ? updated : e))
              },
              editorText("cityEditor.messages.rotateObject")
            );
          });
          ctx.inspector.content.append(
            divider(),
            text(placeableObject(item.objectType)?.name ?? item.objectType ?? "Object"),
            label(editorText("cityEditor.messages.xM"), x),
            label(editorText("cityEditor.messages.yM"), y),
            label(editorText("cityEditor.messages.objectScale"), scale),
            label(editorText("cityEditor.messages.rotation"), angle),
            makeButton(editorText("cityEditor.messages.updateObject"), () => {
              const updated = {
                ...item,
                point: [Number(x.value), Number(y.value)] as Point,
                objectScale: objectScale(Number(scale.value)),
                rotation: (Number(angle.value) * Math.PI) / 180
              };
              if (!Number.isFinite(updated.rotation) || !canPlaceObject(ctx.documents.documentState, updated)) {
                ctx.showNotice(editorText("cityEditor.messages.objectsNeedLand"));
                return;
              }
              ctx.commit(
                {
                  ...ctx.documents.documentState,
                  elements: ctx.documents.documentState.elements.map(e => (e.id === item.id ? updated : e))
                },
                editorText("cityEditor.messages.updateObject")
              );
            }),
            makeButton(editorText("cityEditor.messages.deleteObject"), () => {
              ctx.commit(
                {
                  ...ctx.documents.documentState,
                  elements: ctx.documents.documentState.elements.filter(e => e.id !== item.id)
                },
                editorText("cityEditor.messages.deleteObject")
              );
              ctx.interaction.inspectedInfo = null;
              ctx.interaction.selection.inspectedId = null;
              ctx.refresh();
            })
          );
        }
      }

      if (
        ctx.interaction.inspectedInfo.layer === "elements" &&
        ctx.interaction.inspectedInfo.kind === "ship" &&
        typeof ctx.interaction.inspectedInfo.id === "string"
      ) {
        const shipElem = ctx.documents.documentState.elements.find(
          item => item.id === ctx.interaction.inspectedInfo?.id
        );
        if (shipElem && !shipElem.locked && shipElem.point) {
          const x = numberInput(String(shipElem.point[0]), "-100000", "0.1");
          const y = numberInput(String(shipElem.point[1]), "-100000", "0.1");
          const length = numberInput(String(shipElem.sizeMeters ?? SHIP_SPECS.small.defaultSizeMeters), "5", "1");
          const angle = numberInput(String(((shipElem.rotation ?? 0) * 180) / Math.PI), "-360", "1");
          ctx.inspector.content.append(
            divider(),
            label(editorText("cityEditor.messages.xM"), x),
            label(editorText("cityEditor.messages.yM"), y),
            label(editorText("cityEditor.messages.lengthM"), length),
            label(editorText("cityEditor.messages.rotation"), angle),
            makeButton(editorText("cityEditor.messages.updateShip"), () => {
              const updated = ctx.documents.documentState.elements.map(item => {
                if (item.id !== shipElem.id) return item;
                return {
                  ...item,
                  point: [Number(x.value), Number(y.value)] as Point,
                  sizeMeters: Number(length.value) || item.sizeMeters,
                  rotation: (Number(angle.value) * Math.PI) / 180
                };
              });
              ctx.commit(
                { ...ctx.documents.documentState, elements: updated },
                editorText("cityEditor.messages.updateShipCityEditorPage", { value0: shipElem.id })
              );
            }),
            makeButton(editorText("cityEditor.messages.deleteShip"), () => {
              ctx.commit(
                {
                  ...ctx.documents.documentState,
                  elements: ctx.documents.documentState.elements.filter(item => item.id !== shipElem.id)
                },
                editorText("cityEditor.messages.deleteShipCityEditorPage", { value0: shipElem.id })
              );
              ctx.interaction.inspectedInfo = null;
              ctx.interaction.selection.inspectedId = null;
              ctx.refresh();
            })
          );
        }
      }

      const editSection = div("ce-inspector-edit-section");
      populateInspectorEditControls(editSection);
      if (editSection.hasChildNodes()) {
        ctx.inspector.content.append(divider(), editSection);
      }
      return;
    }

    const editSection = div("ce-inspector-edit-section");
    populateInspectorEditControls(editSection);
    if (editSection.hasChildNodes()) {
      ctx.inspector.content.append(editSection);
    } else {
      ctx.inspector.content.appendChild(text(editorText("cityEditor.messages.selectACellToSetWaterAWardOrAn")));
    }
  }

  return { appendApproachBeyondControls, populateInspectorEditControls, renderInspector };
}
