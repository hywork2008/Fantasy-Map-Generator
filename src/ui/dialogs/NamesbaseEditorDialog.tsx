import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { worldContext } from "@/context/worldContext";
import { type NamesbaseAnalysisData, NamesbaseEditor, type ParseError } from "@/controllers/namesbase-editor";
import { Names } from "@/generators/names-generator";
import { uploadFile } from "@/io/fileTransfer";
import { speak } from "@/services/speechService";
import { tip } from "@/services/tooltipService";
import { openURL } from "@/utils";
import { Dialog } from "./Dialog";

const NamesbaseAnalysisDialog: React.FC<{ data: NamesbaseAnalysisData; onClose: () => void }> = ({ data, onClose }) => {
  const { t } = useTranslation();
  const getLengthQuality = () => {
    if (data.length < 30)
      return (
        <span data-tip={t("dialogs.namesbaseEditor.namesbaseContains30Names")}>
          {t("dialogs.namesbaseEditor.notEnough")}
        </span>
      );
    if (data.length < 100)
      return (
        <span data-tip={t("dialogs.namesbaseEditor.namesbaseContains100Names")}>
          {t("dialogs.namesbaseEditor.low")}
        </span>
      );
    if (data.length <= 400)
      return (
        <span data-tip={t("dialogs.namesbaseEditor.namesbaseContainsReasonableNumber")}>
          {t("dialogs.namesbaseEditor.good")}
        </span>
      );
    return (
      <span data-tip={t("dialogs.namesbaseEditor.namesbaseContains400Names")}>
        {t("dialogs.namesbaseEditor.overmuch")}
      </span>
    );
  };

  const getVarietyLevel = () => {
    if (data.variety < 15)
      return (
        <span data-tip={t("dialogs.namesbaseEditor.namesbaseAverageVariety15")}>
          {t("dialogs.namesbaseEditor.low")}
        </span>
      );
    if (data.variety < 30)
      return (
        <span data-tip={t("dialogs.namesbaseEditor.namesbaseAverageVariety30")}>
          {t("dialogs.namesbaseEditor.mean")}
        </span>
      );
    return (
      <span data-tip={t("dialogs.namesbaseEditor.namesbaseVarietyGood")}>{t("dialogs.namesbaseEditor.good")}</span>
    );
  };

  return (
    <Dialog isOpen={true} onClose={onClose} title={t("dialogs.titles.dataAnalysis")}>
      <div>
        <div data-tip={t("dialogs.namesbaseEditor.numberNamesProvided")}>
          {t("dialogs.namesbaseEditor.namesbaseLength")} {data.length} {getLengthQuality()}
        </div>
        <div data-tip={t("dialogs.namesbaseEditor.averageNumberGenerationVariants")}>
          {t("dialogs.namesbaseEditor.namesbaseVariety")} {data.variety} {getVarietyLevel()}
        </div>
        <hr />
        <div data-tip={t("dialogs.namesbaseEditor.theShortestNameLength")}>
          {t("dialogs.namesbaseEditor.minNameLength")} {data.minLength}
        </div>
        <div data-tip={t("dialogs.namesbaseEditor.theLongestNameLength")}>
          {t("dialogs.namesbaseEditor.maxNameLength")} {data.maxLength}
        </div>
        <div data-tip={t("dialogs.namesbaseEditor.averageNameLength")}>
          {t("dialogs.namesbaseEditor.meanNameLength")} {data.meanLength}
        </div>
        <div data-tip={t("dialogs.namesbaseEditor.commonNameLength")}>
          {t("dialogs.namesbaseEditor.medianNameLength")} {data.medianLength}
        </div>
        <hr />
        <div data-tip={t("dialogs.namesbaseEditor.charactersOutsideBasicLatin")}>
          {t("dialogs.namesbaseEditor.nonBasicChars")} {data.nonBasicLatinChars}
        </div>
        <div data-tip={t("dialogs.namesbaseEditor.charactersFrequentlyMoreThan")}>
          {t("dialogs.namesbaseEditor.doubledChars")} {data.doubledStr}
        </div>
        <div data-tip={t("dialogs.namesbaseEditor.namesUsedMoreThan")}>
          {t("dialogs.namesbaseEditor.duplicates")} {data.duplicates}
        </div>
        <div data-tip={t("dialogs.namesbaseEditor.percentageNamesContainingSpace")}>
          {t("dialogs.namesbaseEditor.multiWordNames")} {data.multiwordRate}%
        </div>
      </div>
    </Dialog>
  );
};

const NamesbaseUploadErrorDialog: React.FC<{ errors: ParseError[]; totalCount: number; onClose: () => void }> = ({
  errors,
  totalCount,
  onClose
}) => {
  const { t } = useTranslation();
  return (
    <Dialog isOpen={true} onClose={onClose} title={t("dialogs.titles.parsingError")}>
      <div>
        <p>
          <strong>
            {t("dialogs.namesbaseEditor.parsing.summary", { added: totalCount - errors.length, total: totalCount })}
          </strong>
          <br />
          <Trans i18nKey="dialogs.namesbaseEditor.parsing.format" components={{ code: <code /> }} />
        </p>
        <ul>
          {(["name", "min", "max", "duplication", "m", "names"] as const).map(field => (
            <li key={field}>
              <Trans i18nKey={`dialogs.namesbaseEditor.parsing.fields.${field}`} components={{ code: <code /> }} />
            </li>
          ))}
        </ul>
        <div>
          <ul>
            {errors.map(err => (
              <li key={err.id}>
                <div>
                  {t("dialogs.namesbaseEditor.parsing.line", { line: err.id })} <span>{err.error}.</span>{" "}
                  {t("dialogs.namesbaseEditor.parsing.data")}
                </div>
                <div>{err.line || t("dialogs.namesbaseEditor.parsing.emptyLine")}</div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Dialog>
  );
};

export const NamesbaseEditorContent: React.FC = () => {
  const { t } = useTranslation();
  const [activeBaseIndex, setActiveBaseIndex] = useState(0);
  const [analysisData, setAnalysisData] = useState<NamesbaseAnalysisData | null>(null);
  const [uploadErrors, setUploadErrors] = useState<{ errors: ParseError[]; totalCount: number } | null>(null);

  // Use a trigger state to force re-reading the worldContext data
  const [_updateTrigger, setUpdateTrigger] = useState(0);

  const uploaderRef = useRef<HTMLInputElement>(null);
  const [uploadOverride, setUploadOverride] = useState(true);

  // Re-read when updateTrigger changes
  const bases = worldContext.nameBases;

  const activeBase = bases[activeBaseIndex];

  // Local state for the selected base
  const [namesData, setNamesData] = useState("");
  const [baseName, setBaseName] = useState("");
  const [minLen, setMinLen] = useState(2);
  const [maxLen, setMaxLen] = useState(10);
  const [doubleStr, setDoubleStr] = useState("");
  const [examples, setExamples] = useState("");

  // Populate local state when active base changes
  useEffect(() => {
    if (activeBase) {
      setNamesData(activeBase.b);
      setBaseName(activeBase.name);
      setMinLen(activeBase.min);
      setMaxLen(activeBase.max);
      setDoubleStr(activeBase.d);
    }
  }, [activeBase]);

  // Generate examples
  const generateExamples = useCallback(() => {
    if (!activeBase) return;
    let newExamples = "";
    for (let i = 0; i < 7; i++) {
      const example = Names.getBase(activeBaseIndex);
      if (example === undefined) {
        newExamples = "Cannot generate examples. Please verify the data";
        break;
      }
      if (i) newExamples += ", ";
      newExamples += example;
    }
    setExamples(newExamples);
  }, [activeBase, activeBaseIndex]);

  // Run initial example generation
  useEffect(() => {
    generateExamples();
  }, [generateExamples]);

  const handleNamesDataChange = (val: string) => {
    setNamesData(val);
    if (!activeBase) return;

    if (val.split(",").length < 3) {
      tip(t("messages.namesbaseEditorDialog.namesDataProvidedToo"), false, "error");
    } else {
      const securedNamesData = val.replace(/[/|]/g, "");
      activeBase.b = securedNamesData;
      Names.updateChain(activeBaseIndex);
      generateExamples();
    }
  };

  const handleBaseNameChange = (val: string) => {
    const safeName = val.replace(/[/|]/g, "");
    setBaseName(safeName);
    if (activeBase) activeBase.name = safeName;
    setUpdateTrigger(t => t + 1); // trigger re-render of the dropdown
  };

  const handleMinChange = (val: number) => {
    if (activeBase && val > activeBase.max) {
      tip(t("messages.namesbaseEditorDialog.minimalLengthCannotGreater"), false, "error");
      return;
    }
    setMinLen(val);
    if (activeBase) activeBase.min = val;
  };

  const handleMaxChange = (val: number) => {
    if (activeBase && val < activeBase.min) {
      tip(t("messages.namesbaseEditorDialog.maximalLengthShouldGreater"), false, "error");
      return;
    }
    setMaxLen(val);
    if (activeBase) activeBase.max = val;
  };

  const handleDoubleChange = (val: string) => {
    setDoubleStr(val);
    if (activeBase) activeBase.d = val;
  };

  const handleAddBase = () => {
    const newId = NamesbaseEditor.namesbaseAdd();
    setUpdateTrigger(t => t + 1);
    setActiveBaseIndex(newId);
  };

  const handleRestoreDefault = () => {
    NamesbaseEditor.namesbaseRestoreDefault(() => {
      setUpdateTrigger(t => t + 1);
      setActiveBaseIndex(0);
    });
  };

  const handleAnalyze = () => {
    const data = NamesbaseEditor.analyzeNamesbase(namesData);
    if (!data) {
      tip(t("messages.namesbaseEditorDialog.namesDataShouldEmpty"), false, "error");
    } else {
      setAnalysisData(data);
    }
  };

  const handleUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files?.length) return;
    uploadFile(e.target, data => {
      const result = NamesbaseEditor.namesbaseUpload(data, uploadOverride);
      setUpdateTrigger(t => t + 1);
      setActiveBaseIndex(0);
      if (result.errors.length > 0) {
        setUploadErrors(result);
      }
    });
    // Reset file input so it triggers again on same file
    if (uploaderRef.current) uploaderRef.current.value = "";
  };

  const triggerUpload = (override: boolean) => {
    setUploadOverride(override);
    uploaderRef.current?.click();
  };

  if (!activeBase) return null;

  return (
    <div id="namesbaseEditorContainer">
      <div id="namesbaseBasesTop">
        <span>{t("dialogs.namesbaseEditor.selectBase")} </span>
        <select
          id="namesbaseSelect"
          data-tip={t("dialogs.namesbaseEditor.selectBaseEdit")}
          value={activeBaseIndex}
          onChange={e => setActiveBaseIndex(+e.target.value)}
        >
          {bases.map((b, i) => (
            <option key={b.name || String(i)} value={i}>
              {b.name}
            </option>
          ))}
        </select>
        <span>{t("dialogs.namesbaseEditor.namesData")} </span>
      </div>
      <div id="namesbaseBody">
        <textarea
          id="namesbaseTextarea"
          rows={13}
          data-tip={t("dialogs.namesbaseEditor.namesDataCommaSeparated")}
          placeholder={t("dialogs.namesbaseEditor.provideNamesDataComma")}
          autoCorrect="off"
          spellCheck="false"
          value={namesData}
          onChange={e => handleNamesDataChange(e.target.value)}
        />
        <div>
          <span>{t("dialogs.namesbaseEditor.name2")} </span>
          <input
            id="namesbaseName"
            data-tip={t("dialogs.namesbaseEditor.typeChangeBaseName")}
            placeholder={t("dialogs.namesbaseEditor.baseName")}
            autoCorrect="off"
            spellCheck="false"
            value={baseName}
            onChange={e => handleBaseNameChange(e.target.value)}
          />
          <span>{t("dialogs.namesbaseEditor.length")} </span>
          <input
            id="namesbaseMin"
            data-tip={t("dialogs.namesbaseEditor.recommendedMinimumNameLength")}
            type="number"
            min={2}
            max={100}
            value={minLen}
            onChange={e => handleMinChange(+e.target.value)}
          />
          <input
            id="namesbaseMax"
            data-tip={t("dialogs.namesbaseEditor.recommendedMaximumNameLength")}
            type="number"
            min={2}
            value={maxLen}
            onChange={e => handleMaxChange(+e.target.value)}
          />
          <span>{t("dialogs.namesbaseEditor.doubled")} </span>
          <input
            id="namesbaseDouble"
            data-tip={t("dialogs.namesbaseEditor.populateLettersUsedTwice")}
            autoCorrect="off"
            spellCheck="false"
            value={doubleStr}
            onChange={e => handleDoubleChange(e.target.value)}
          />
        </div>
        <fieldset>
          <legend>{t("dialogs.namesbaseEditor.generatedExamples")}</legend>
          <button
            type="button"
            id="namesbaseExamples"
            data-tip={t("dialogs.namesbaseEditor.examplesClickReGenerate")}
            onClick={generateExamples}
            className="d-block"
          >
            {examples}
          </button>
        </fieldset>
      </div>
      <div id="namesbaseFooter" className="footer">
        <button
          type="button"
          id="namesbaseUpdateExamples"
          data-tip={t("dialogs.namesbaseEditor.reGenerateExamplesBased")}
          className="icon-arrows-cw"
          onClick={generateExamples}
        />
        <button
          type="button"
          id="namesbaseAdd"
          data-tip={t("dialogs.namesbaseEditor.addNewNamesbase")}
          className="icon-plus"
          onClick={handleAddBase}
        />
        <button
          type="button"
          id="namesbaseDefault"
          data-tip={t("dialogs.namesbaseEditor.restoreDefaultNamesbase")}
          className="icon-cancel"
          onClick={handleRestoreDefault}
        />
        <button
          type="button"
          id="namesbaseDownload"
          data-tip={t("dialogs.namesbaseEditor.downloadNamesbasePc")}
          className="icon-download"
          onClick={() => NamesbaseEditor.namesbaseDownload()}
        />
        <button
          type="button"
          id="namesbaseUpload"
          data-tip={t("dialogs.namesbaseEditor.uploadNamesbasePcReplacing")}
          className="icon-upload"
          onClick={() => triggerUpload(true)}
        />
        <button
          type="button"
          id="namesbaseUploadExtend"
          data-tip={t("dialogs.namesbaseEditor.uploadNamesbasePcExtending")}
          className="icon-up-circled2"
          onClick={() => triggerUpload(false)}
        />
        <button
          type="button"
          id="namesbaseCA"
          data-tip={t("dialogs.namesbaseEditor.findShareCustomNamesbase")}
          className="icon-drafting-compass"
          onClick={() =>
            openURL("https://cartographyassets.com/asset-category/specific-assets/azgaars-generator/namebases/")
          }
        />
        <button
          type="button"
          id="namesbaseAnalyze"
          data-tip={t("dialogs.namesbaseEditor.analyzeNamesbaseGetValidity")}
          className="icon-flask"
          onClick={handleAnalyze}
        />
        <button
          type="button"
          id="namesbaseSpeak"
          data-tip={t("dialogs.namesbaseEditor.speakExamplesChangeVoice")}
          className="icon-voice"
          onClick={() => speak(examples)}
        />
      </div>
      <input type="file" className="d-none" ref={uploaderRef} onChange={handleUpload} accept=".txt" />

      {analysisData && <NamesbaseAnalysisDialog data={analysisData} onClose={() => setAnalysisData(null)} />}
      {uploadErrors && (
        <NamesbaseUploadErrorDialog
          errors={uploadErrors.errors}
          totalCount={uploadErrors.totalCount}
          onClose={() => setUploadErrors(null)}
        />
      )}
    </div>
  );
};
