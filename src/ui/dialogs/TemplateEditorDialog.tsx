import type React from "react";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { HeightmapEditorActions } from "@/controllers/heightmapEditor";
import i18n from "@/i18n";
import { useDialogState } from "@/store/dialogState";
import { setHeightmapEditorState, type TemplateStep, useHeightmapEditorState } from "@/store/heightmapEditorState";
import { IconButton } from "@/ui/components/IconButton";
import { Dialog } from "./Dialog";
import { closeDialog } from "./dialogService";

const generateId = () => Math.random().toString(36).substr(2, 9);

export const TemplateEditorDialog: React.FC = () => {
  const { t } = useTranslation();
  const isOpen = useDialogState(state => state.openDialogs.has("templateEditor"));
  const { templateSteps, templateSelected, templateSeed, templateSeedLocked, canUndo, canRedo } =
    useHeightmapEditorState();
  const templateInputRef = useRef<HTMLInputElement>(null);

  const handleAddStep = (type: string) => {
    const step: TemplateStep = { id: generateId(), type };
    if (["Hill", "Pit", "Range", "Trough"].includes(type)) {
      step.y = "20-80";
      step.x = "15-85";
      step.h = "40-50";
      step.n = "1-2";
    } else if (type === "Strait") {
      step.dist = "vertical";
      step.n = "2-7";
    } else if (type === "Invert") {
      step.dist = "x";
      step.n = "0.5";
    } else if (type === "Mask") {
      step.n = "1";
    } else if (type === "Add") {
      step.dist = "all";
      step.n = "-10";
    } else if (type === "Multiply") {
      step.dist = "all";
      step.n = "1.1";
    } else if (type === "Smooth") {
      step.n = "2";
    }
    setHeightmapEditorState(state => ({ templateSteps: [...state.templateSteps, step] }));
  };

  const handleUpdateStep = (id: string, field: keyof TemplateStep, value: unknown) => {
    setHeightmapEditorState(state => ({
      templateSteps: state.templateSteps.map(s => (s.id === id ? { ...s, [field]: value } : s))
    }));
  };

  const handleRemoveStep = (id: string) => {
    setHeightmapEditorState(state => ({
      templateSteps: state.templateSteps.filter(s => s.id !== id)
    }));
  };

  const handleToggleSkip = (id: string) => {
    setHeightmapEditorState(state => ({
      templateSteps: state.templateSteps.map(s => (s.id === id ? { ...s, skip: !s.skip } : s))
    }));
  };

  const handleMoveUp = (index: number) => {
    if (index === 0) return;
    setHeightmapEditorState(state => {
      const steps = [...state.templateSteps];
      const temp = steps[index - 1];
      steps[index - 1] = steps[index];
      steps[index] = temp;
      return { templateSteps: steps };
    });
  };

  const handleMoveDown = (index: number) => {
    setHeightmapEditorState(state => {
      if (index === state.templateSteps.length - 1) return state;
      const steps = [...state.templateSteps];
      const temp = steps[index + 1];
      steps[index + 1] = steps[index];
      steps[index] = temp;
      return { templateSteps: steps };
    });
  };

  const handleSelectTemplate = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const value = e.target.value;
    HeightmapEditorActions.changeTemplate(value);
  };

  const renderStep = (step: TemplateStep, index: number) => {
    const common = (
      <>
        <IconButton
          className={step.skip ? "icon-check-empty" : "icon-check"}
          data-tip={t("dialogs.templateEditor.clickSkipStep")}
          onClick={() => handleToggleSkip(step.id)}
        />
        <div>
          {i18n.exists(`dialogs.templateEditor.steps.${step.type}`)
            ? t(`dialogs.templateEditor.steps.${step.type}`)
            : step.type}
        </div>
        <IconButton
          className="icon-trash-empty pointer"
          data-tip={t("dialogs.templateEditor.removeStep")}
          onClick={() => handleRemoveStep(step.id)}
        />
        <IconButton
          className="icon-up-dir pointer"
          data-tip={t("dialogs.templateEditor.moveUp")}
          onClick={() => handleMoveUp(index)}
        />
        <IconButton
          className="icon-down-dir pointer"
          data-tip={t("dialogs.templateEditor.moveDown")}
          onClick={() => handleMoveDown(index)}
        />
      </>
    );

    if (["Hill", "Pit", "Range", "Trough"].includes(step.type)) {
      return (
        <div key={step.id} data-type={step.type} style={{ opacity: step.skip ? 0.5 : 1 }}>
          {common}
          <span>
            y:
            <input
              className="templateY"
              data-tip={t("dialogs.templateEditor.yAxisPositionPercentage")}
              value={step.y || ""}
              onChange={e => handleUpdateStep(step.id, "y", e.target.value)}
            />
          </span>
          <span>
            x:
            <input
              className="templateX"
              data-tip={t("dialogs.templateEditor.xAxisPositionPercentage")}
              value={step.x || ""}
              onChange={e => handleUpdateStep(step.id, "x", e.target.value)}
            />
          </span>
          <span>
            h:
            <input
              className="templateHeight"
              data-tip={t("dialogs.templateEditor.blobMaximumHeightUse")}
              value={step.h || ""}
              onChange={e => handleUpdateStep(step.id, "h", e.target.value)}
            />
          </span>
          <span>
            n:
            <input
              className="templateCount"
              data-tip={t("dialogs.templateEditor.blobsAddUseHyphen")}
              value={step.n || ""}
              onChange={e => handleUpdateStep(step.id, "n", e.target.value)}
            />
          </span>
        </div>
      );
    }

    if (step.type === "Strait") {
      return (
        <div key={step.id} data-type={step.type} style={{ opacity: step.skip ? 0.5 : 1 }}>
          {common}
          <span>
            d:
            <select
              className="templateDist"
              data-tip={t("dialogs.templateEditor.straitDirection")}
              value={step.dist || "vertical"}
              onChange={e => handleUpdateStep(step.id, "dist", e.target.value)}
            >
              <option value="vertical">{t("dialogs.templateEditor.vertical")}</option>
              <option value="horizontal">{t("dialogs.templateEditor.horizontal")}</option>
            </select>
          </span>
          <span>
            w:
            <input
              className="templateCount"
              data-tip={t("dialogs.templateEditor.straitWidthUseHyphen")}
              value={step.n || ""}
              onChange={e => handleUpdateStep(step.id, "n", e.target.value)}
            />
          </span>
        </div>
      );
    }

    if (step.type === "Invert") {
      return (
        <div key={step.id} data-type={step.type} style={{ opacity: step.skip ? 0.5 : 1 }}>
          {common}
          <span>
            by:
            <select
              className="templateDist"
              data-tip={t("dialogs.templateEditor.mirrorHeightmapAlongAxis")}
              value={step.dist || "x"}
              onChange={e => handleUpdateStep(step.id, "dist", e.target.value)}
            >
              <option value="x">x</option>
              <option value="y">y</option>
              <option value="xy">{t("dialogs.templateEditor.both")}</option>
            </select>
          </span>
          <span>
            n:
            <input
              className="templateCount"
              data-tip={t("dialogs.templateEditor.probabilityInversionRange0")}
              value={step.n || ""}
              onChange={e => handleUpdateStep(step.id, "n", e.target.value)}
            />
          </span>
        </div>
      );
    }

    if (step.type === "Mask") {
      return (
        <div key={step.id} data-type={step.type} style={{ opacity: step.skip ? 0.5 : 1 }}>
          {common}
          <span>
            f:
            <input
              className="templateCount"
              data-tip={t("dialogs.templateEditor.setMaskingFraction")}
              type="number"
              min={-10}
              max={10}
              value={step.n || ""}
              onChange={e => handleUpdateStep(step.id, "n", e.target.value)}
            />
          </span>
        </div>
      );
    }

    if (step.type === "Add" || step.type === "Multiply") {
      return (
        <div key={step.id} data-type={step.type} style={{ opacity: step.skip ? 0.5 : 1 }}>
          {common}
          <span>
            to:
            <select
              className="templateDist"
              data-tip={t("dialogs.templateEditor.changeOnlyLandAll")}
              value={step.dist || "all"}
              onChange={e => handleUpdateStep(step.id, "dist", e.target.value)}
            >
              <option value="all">{t("dialogs.templateEditor.allCells")}</option>
              <option value="land">{t("dialogs.templateEditor.landOnly")}</option>
              <option value="interval">{t("dialogs.templateEditor.interval")}</option>
              {/* Note: In legacy it allowed setting an interval, we will keep it simple here */}
            </select>
          </span>
          <span>
            v:
            <input
              className="templateCount"
              data-tip={t("dialogs.templateEditor.value")}
              type="number"
              value={step.n || ""}
              onChange={e => handleUpdateStep(step.id, "n", e.target.value)}
            />
          </span>
        </div>
      );
    }

    if (step.type === "Smooth") {
      return (
        <div key={step.id} data-type={step.type} style={{ opacity: step.skip ? 0.5 : 1 }}>
          {common}
          <span>
            f:
            <input
              className="templateCount"
              data-tip={t("dialogs.templateEditor.setSmoothFraction")}
              type="number"
              min={1}
              max={10}
              value={step.n || ""}
              onChange={e => handleUpdateStep(step.id, "n", e.target.value)}
            />
          </span>
        </div>
      );
    }

    return null;
  };

  return (
    <Dialog isOpen={isOpen} title={t("dialogs.titles.templateEditor")} onClose={() => closeDialog("templateEditor")}>
      <div id="templateEditorContainer">
        <div>
          <div id="templateTop">
            <i>{t("dialogs.templateEditor.selectTemplate")} </i>
            <select
              id="templateSelect"
              data-tip={t("dialogs.templateEditor.selectBaseTemplate")}
              value={templateSelected}
              onChange={handleSelectTemplate}
            >
              <option value="custom">{t("dialogs.templateEditor.custom")}</option>
              <option value="volcano">{t("dialogs.heightmapSelection.templates.volcano")}</option>
              <option value="highIsland">{t("dialogs.heightmapSelection.templates.highIsland")}</option>
              <option value="lowIsland">{t("dialogs.heightmapSelection.templates.lowIsland")}</option>
              <option value="continents">{t("dialogs.heightmapSelection.templates.continents")}</option>
              <option value="archipelago">{t("dialogs.heightmapSelection.templates.archipelago")}</option>
              <option value="atoll">{t("dialogs.heightmapSelection.templates.atoll")}</option>
              <option value="mediterranean">{t("dialogs.heightmapSelection.templates.mediterranean")}</option>
              <option value="peninsula">{t("dialogs.heightmapSelection.templates.peninsula")}</option>
              <option value="pangea">{t("dialogs.heightmapSelection.templates.pangea")}</option>
              <option value="isthmus">{t("dialogs.heightmapSelection.templates.isthmus")}</option>
              <option value="shattered">{t("dialogs.heightmapSelection.templates.shattered")}</option>
              <option value="taklamakan">{t("dialogs.heightmapSelection.templates.taklamakan")}</option>
              <option value="oldWorld">{t("dialogs.heightmapSelection.templates.oldWorld")}</option>
              <option value="fractious">{t("dialogs.heightmapSelection.templates.fractious")}</option>
            </select>
          </div>
          <div id="templateTools">
            <button
              data-type="Hill"
              data-tip={t("dialogs.templateEditor.hillSmallBlob")}
              type="button"
              onClick={() => handleAddStep("Hill")}
            >
              H
            </button>
            <button
              data-type="Pit"
              data-tip={t("dialogs.templateEditor.pitRoundDepression")}
              type="button"
              onClick={() => handleAddStep("Pit")}
            >
              P
            </button>
            <button
              data-type="Range"
              data-tip={t("dialogs.templateEditor.rangeElongatedElevation")}
              type="button"
              onClick={() => handleAddStep("Range")}
            >
              R
            </button>
            <button
              data-type="Trough"
              data-tip={t("dialogs.templateEditor.troughElongatedDepression")}
              type="button"
              onClick={() => handleAddStep("Trough")}
            >
              T
            </button>
            <button
              data-type="Strait"
              data-tip={t("dialogs.templateEditor.straitCenteredVerticalHorizontal")}
              type="button"
              onClick={() => handleAddStep("Strait")}
            >
              S
            </button>
            <button
              data-type="Mask"
              data-tip={t("dialogs.templateEditor.maskLowerCellsNear")}
              type="button"
              onClick={() => handleAddStep("Mask")}
            >
              M
            </button>
            <button
              data-type="Invert"
              data-tip={t("dialogs.templateEditor.invertHeightmapAlongAxes")}
              type="button"
              onClick={() => handleAddStep("Invert")}
            >
              I
            </button>
            <button
              data-type="Add"
              data-tip={t("dialogs.templateEditor.addSubtractValueAll")}
              type="button"
              onClick={() => handleAddStep("Add")}
            >
              +
            </button>
            <button
              data-type="Multiply"
              data-tip={t("dialogs.templateEditor.multiplyAllHeightsRange")}
              type="button"
              onClick={() => handleAddStep("Multiply")}
            >
              *
            </button>
            <button
              data-type="Smooth"
              data-tip={t("dialogs.templateEditor.smoothMapReplacingCell")}
              type="button"
              onClick={() => handleAddStep("Smooth")}
            >
              ~
            </button>
          </div>
          <div id="templateBody" className="table">
            {templateSteps.map((step, index) => renderStep(step, index))}
          </div>
          <div id="templateFooter">
            <button
              type="button"
              id="templateRun"
              data-tip={t("dialogs.templateEditor.executeTemplate")}
              className="icon-play-circled2"
              onClick={HeightmapEditorActions.executeTemplate}
            />
            <button
              type="button"
              id="templateUndo"
              data-tip={t("dialogs.templateEditor.undoLatestAction")}
              className="icon-ccw"
              onClick={HeightmapEditorActions.undoHistory}
              disabled={!canUndo}
            />
            <button
              type="button"
              id="templateRedo"
              data-tip={t("dialogs.templateEditor.redoAction")}
              className="icon-cw"
              onClick={HeightmapEditorActions.redoHistory}
              disabled={!canRedo}
            />
            <button
              type="button"
              id="templateSave"
              data-tip={t("dialogs.templateEditor.downloadTemplateTextFile")}
              className="icon-download"
              onClick={HeightmapEditorActions.downloadTemplate}
            />
            <button
              type="button"
              id="templateLoad"
              data-tip={t("dialogs.templateEditor.openPreviouslyDownloadedTemplate")}
              className="icon-upload"
              onClick={() => templateInputRef.current?.click()}
            />
            <input
              ref={templateInputRef}
              type="file"
              id="templateToLoad"
              className="d-none"
              onChange={e => HeightmapEditorActions.uploadTemplate(e.target as HTMLInputElement)}
            />
            <button
              type="button"
              id="templateCA"
              data-tip={t("dialogs.templateEditor.findShareCustomTemplate")}
              className="icon-drafting-compass"
              onClick={() =>
                window.open("https://cartographyassets.com/assets/categories/fantasy-map-generator.99/", "_blank")
              }
            />
            <button
              type="button"
              id="templateTutorial"
              data-tip={t("dialogs.templateEditor.openTemplateEditorTutorial")}
              className="icon-info"
              onClick={() =>
                window.open("https://github.com/Azgaar/Fantasy-Map-Generator/wiki/Template-Editor", "_blank")
              }
            />
            <label data-tip={t("dialogs.templateEditor.lockSeedClickLock")}>
              {t("dialogs.templateEditor.seed")}{" "}
              <input
                id="templateSeed"
                value={templateSeed}
                onChange={e => setHeightmapEditorState({ templateSeed: Number(e.target.value) })}
                type="number"
                min={1}
                max={999999999}
                step={1}
              />
              <i
                data-locked={templateSeedLocked ? 1 : 0}
                id="lock_templateSeed"
                className={templateSeedLocked ? "icon-lock" : "icon-lock-open"}
                onClick={() => setHeightmapEditorState({ templateSeedLocked: !templateSeedLocked })}
              />
            </label>
          </div>
        </div>
      </div>
    </Dialog>
  );
};
