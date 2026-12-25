import { cancelLedger } from "@/city-editor/controllers/tools/ledgerTool";
import { cancelWay } from "@/city-editor/controllers/tools/wayTool";
import { removeRiver, removeZone } from "@/city-editor/generators/freeform/commitLedger";
import { removeWay } from "@/city-editor/generators/freeform/commitWay";
import { SHIP_SPECS } from "@/city-editor/renderers/shipSpecifications";
import type { EditorLifetime } from "@/city-editor/services/editorLifetime";
import type { DisplayState, DocumentsState, InteractionState } from "@/city-editor/state/editorSession";
import type { CityDocument, Tool, WardKind } from "@/city-editor/types/document";
import { type EditorMessageKey, editorOptionText, editorText } from "@/i18n/editorMessages";
import { buildBuildingControls } from "./buildingControls";
import { type createEditorControls, div } from "./editorControls";
import { buildFacilityPanel } from "./facilityPanel";
import { buildLedgerControls } from "./ledgerControls";
import { buildObjectControls } from "./objectControls";
import { buildWayControls } from "./wayControls";

const TOOLS: Array<[Tool, EditorMessageKey, string]> = [
  ["select", "cityEditor.messages.selectAndMove", "↖"],
  ["landmark", "cityEditor.messages.placeHistoricLandmark", "⌂"],
  ["object", "cityEditor.messages.placeObjects", "⚒"],
  ["building", "cityEditor.messages.placeBuilding", "▢"],
  ["way", "cityEditor.messages.drawWay", "∿"],
  ["zone", "cityEditor.messages.drawZone", "▨"],
  ["ship", "cityEditor.messages.placeShips", "⛵"],
  ["vertex", "cityEditor.messages.editVertices", "⌘"],
  ["road", "cityEditor.messages.drawRoad", "╱"],
  ["wall", "cityEditor.messages.drawWall", "▥"],
  ["river", "cityEditor.messages.drawRiver", "〰"],
  ["wardWall", "cityEditor.messages.drawCircularWardWall", "◯"],
  ["junction", "cityEditor.messages.cleanShortJunctions", "⌬"],
  ["face", "cityEditor.messages.editCell", "⬡"],
  ["elevation", "cityEditor.messages.editElevation", "▴"]
];

const PAINT_BRUSHES: Array<{ kind: WardKind | "sea" | "erase"; label: string }> = [
  { kind: "market", label: "💰" },
  { kind: "castle", label: "🏰" },
  { kind: "merchant", label: "⚖️" },
  { kind: "craftsmen", label: "🛠️" },
  { kind: "patriciate", label: "🏛️" },
  { kind: "harbor", label: "⚓" },
  { kind: "park", label: "🌳" },
  { kind: "cemetery", label: "🪦" },
  { kind: "farm", label: "🌾" },
  { kind: "empty", label: "󠁪󠁪 " },
  { kind: "erase", label: "🧹" },
  { kind: "sea", label: "🌊" }
];

/** The tools of the mesh editor with the settings of each, and the cell paints (placed by the document panel). */
export function buildToolPalette(ctx: {
  scope: EditorLifetime;
  controls: ReturnType<typeof createEditorControls>;
  toolbar: HTMLElement;
  documents: Pick<DocumentsState, "documentState">;
  interaction: InteractionState;
  display: Pick<DisplayState, "showBlockMesh">;
  commit: (next: CityDocument, label?: string) => void;
  refresh: () => void;
  updateShipPreview: () => void;
  updateBuildingPreview: () => void;
  updateWayPreview: () => void;
  updateLedgerPreview: () => void;
}) {
  const { scope, toolbar, documents, interaction, display, commit, refresh } = ctx;
  const { updateShipPreview, updateBuildingPreview, updateWayPreview, updateLedgerPreview } = ctx;
  const { makeButton, makeIconButton, numberInput, select, label } = ctx.controls;
  const toolButtons = new Map<Tool, HTMLButtonElement>();
  const toolGrid = div("ce-icon-row");
  for (const [id, labelKey, icon] of TOOLS) {
    const button = makeIconButton(icon, editorText(labelKey), () => {
      interaction.tool = id;
      if (id === "object") objectUi.sync();
      if (id !== "way") cancelWay(interaction);
      cancelLedger(interaction);
      if (id === "building") {
        interaction.buildingEditId = null;
        interaction.buildingGesture = "move";
        interaction.buildingShift = false;
      }
      if (id !== "select") {
        interaction.inspectedInfo = null;
        interaction.selection.inspectedId = null;
      } else {
        display.showBlockMesh = false;
      }
      refresh();
    });
    toolButtons.set(id, button);
    toolGrid.appendChild(button);
  }
  toolbar.appendChild(toolGrid);
  const facilityPanel = buildFacilityPanel({ scope, getDocument: () => documents.documentState, commit });
  toolbar.appendChild(facilityPanel.root);
  const landmarkControls = div("ce-landmark-controls");
  const landmarkSelect = document.createElement("select");
  landmarkSelect.setAttribute("aria-label", editorText("cityEditor.messages.historicLandmarkAsset"));

  const landmarkAngle = document.createElement("input");
  landmarkAngle.type = "number";
  landmarkAngle.min = "-180";
  landmarkAngle.max = "180";
  landmarkAngle.step = "15";
  landmarkAngle.value = "0";
  landmarkAngle.title = editorText("cityEditor.messages.landmarkRotationInDegrees");

  const landmarkFile = document.createElement("input");
  landmarkFile.type = "file";
  landmarkFile.accept = ".json,application/json";
  landmarkFile.title = editorText("cityEditor.messages.importAReviewedLandmarkAssetJSON");

  landmarkControls.append(landmarkSelect, landmarkAngle, landmarkFile);
  toolbar.appendChild(landmarkControls);

  const shipControls = div("ce-ship-controls");
  const shipSelect = document.createElement("select");
  shipSelect.setAttribute("aria-label", editorText("cityEditor.messages.shipType"));
  for (const [key, spec] of Object.entries(SHIP_SPECS)) {
    const opt = document.createElement("option");
    opt.value = key;
    opt.textContent = `${spec.label}`;
    shipSelect.appendChild(opt);
  }
  shipSelect.value = interaction.shipType;

  const shipSizeInput = document.createElement("input");
  shipSizeInput.type = "number";
  shipSizeInput.min = "6";
  shipSizeInput.max = String(Math.max(...Object.values(SHIP_SPECS).map(spec => spec.maxSizeMeters)));
  shipSizeInput.step = "1";
  shipSizeInput.value = String(interaction.shipSizeMeters);
  shipSizeInput.title = editorText("cityEditor.messages.shipLengthInMetres");

  const shipAngle = document.createElement("input");
  shipAngle.type = "number";
  shipAngle.min = "-180";
  shipAngle.max = "180";
  shipAngle.step = "15";
  shipAngle.value = "0";
  shipAngle.title = editorText("cityEditor.messages.shipRotationInDegrees");

  shipControls.append(
    shipSelect,
    label(editorText("cityEditor.messages.lengthM"), shipSizeInput),
    label(editorText("cityEditor.messages.angle"), shipAngle)
  );
  toolbar.appendChild(shipControls);
  const objectUi = buildObjectControls(
    scope,
    interaction,
    () => {
      if (interaction.tool === "object") updateShipPreview();
    },
    () => documents.documentState.historicalPeriod ?? "ageOfExploration"
  );
  const objectControls = objectUi.controls;
  toolbar.appendChild(objectControls);
  const buildingUi = buildBuildingControls(scope, interaction, () => updateBuildingPreview());
  toolbar.appendChild(buildingUi.controls);
  const wayUi = buildWayControls(
    scope,
    interaction,
    () => updateWayPreview(),
    id => {
      commit(removeWay(documents.documentState, id), editorText("cityEditor.messages.wayDelete"));
    }
  );
  toolbar.appendChild(wayUi.controls);
  const ledgerUi = buildLedgerControls(
    scope,
    interaction,
    () => updateLedgerPreview(),
    id => commit(removeRiver(documents.documentState, id), editorText("cityEditor.messages.freeRiverDelete")),
    id => commit(removeZone(documents.documentState, id), editorText("cityEditor.messages.zoneDelete"))
  );
  toolbar.appendChild(ledgerUi.controls);

  const elevationControls = div("ce-elevation-controls");
  const elevationMode = select(["raise", "lower", "smooth"], interaction.elevationBrush);
  elevationMode.setAttribute("aria-label", editorText("cityEditor.messages.elevationBrush"));
  const elevationModeLabel = (value: string) =>
    editorText(
      value === "lower"
        ? "cityEditor.messages.elevationLower"
        : value === "smooth"
          ? "cityEditor.messages.elevationSmooth"
          : "cityEditor.messages.elevationRaise"
    );
  for (const option of elevationMode.options) option.textContent = elevationModeLabel(option.value);
  scope.listen(elevationMode, "change", () => {
    interaction.elevationBrush =
      elevationMode.value === "lower" || elevationMode.value === "smooth" ? elevationMode.value : "raise";
  });
  const elevationPower = numberInput(String(interaction.elevationPowerMeters), "0.1", "0.1");
  elevationPower.title = editorText("cityEditor.messages.elevationPower");
  scope.listen(elevationPower, "input", () => {
    const power = Number(elevationPower.value);
    if (Number.isFinite(power) && power >= 0.1) interaction.elevationPowerMeters = power;
  });
  elevationControls.hidden = true;
  elevationControls.append(elevationMode, label(editorText("cityEditor.messages.elevationPower"), elevationPower));
  toolbar.appendChild(elevationControls);

  const paintButtons = new Map<WardKind | "sea" | "erase", HTMLButtonElement>();
  const paintGrid = div("ce-icon-row");
  for (const { kind, label: paintLabel } of PAINT_BRUSHES) {
    const paintButton = makeButton(paintLabel, () => {
      interaction.inspectedInfo = null;
      interaction.selection.inspectedId = null;
      if (kind === "sea") interaction.tool = "sea";
      else {
        interaction.wardBrush = kind === "erase" ? null : kind;
        interaction.tool = "ward";
      }
      refresh();
    });
    paintButton.title =
      kind === "erase"
        ? editorText("cityEditor.messages.eraseWardAssignments")
        : editorText("cityEditor.messages.paintCells", { value0: editorOptionText(kind) });
    paintButton.className = "ce-icon-button";
    paintButtons.set(kind, paintButton);
    paintGrid.appendChild(paintButton);
  }
  return {
    toolButtons,
    facilityPanel,
    landmarkControls,
    landmarkSelect,
    landmarkAngle,
    landmarkFile,
    shipControls,
    shipSelect,
    shipSizeInput,
    shipAngle,
    objectControls,
    buildingUi,
    wayUi,
    ledgerUi,
    elevationControls,
    paintButtons,
    paintGrid
  };
}

export type ToolPaletteUi = ReturnType<typeof buildToolPalette>;
