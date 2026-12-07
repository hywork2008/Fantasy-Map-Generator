import type React from "react";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { emblemEditorActions } from "@/controllers/emblems-editor";
import { useEmblemEditorState } from "@/store/emblemEditorState";
export const EmblemEditorContent: React.FC = () => {
  const {
    targetId,
    armigerName,
    shape,
    size,
    isCustom,
    states,
    provinces,
    burgs,
    selectedState,
    selectedProvince,
    selectedBurg,
    uploadMode,
    downloadMode,
    downloadSize
  } = useEmblemEditorState();

  const { t } = useTranslation();
  const emblemImageInputRef = useRef<HTMLInputElement>(null);
  const emblemSvgInputRef = useRef<HTMLInputElement>(null);

  return (
    <div id="emblemEditor">
      <div id="emblemEditorContainer" className="d-flex">
        <div className="emblem-editor__content">
          <svg viewBox="0 0 200 200" aria-hidden="true">
            {targetId && <use id="emblemImage" href={`#${targetId}`} />}
          </svg>
          <div id="emblemBody">
            <div>
              <b id="emblemArmiger">{armigerName}</b>
            </div>
            <hr />
            <div data-tip={t("dialogs.emblemEditor.selectState")} className="d-flex">
              <div className="label">{t("dialogs.emblemEditor.state")}</div>
              <select
                id="emblemStates"
                value={selectedState}
                onChange={e => emblemEditorActions.selectState(Number(e.target.value))}
              >
                {states.map(s => (
                  <option key={s.i} value={s.i}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div data-tip={t("dialogs.emblemEditor.selectProvince")} className="d-flex">
              <div className="label">{t("dialogs.emblemEditor.province")}</div>
              <select
                id="emblemProvinces"
                value={selectedProvince}
                onChange={e => emblemEditorActions.selectProvince(Number(e.target.value))}
              >
                {provinces.map(p => (
                  <option key={p.i} value={p.i}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div data-tip={t("dialogs.emblemEditor.selectBurg")} className="d-flex">
              <div className="label">{t("dialogs.emblemEditor.burg")}</div>
              <select
                id="emblemBurgs"
                value={selectedBurg}
                onChange={e => emblemEditorActions.selectBurg(Number(e.target.value))}
              >
                {burgs.map(b => (
                  <option key={b.i} value={b.i} disabled={b.isDisabled}>
                    {b.isCapital ? `👑 ${b.name}` : b.name}
                  </option>
                ))}
              </select>
            </div>
            <hr />
            <div data-tip={t("dialogs.emblemEditor.selectShape")} className="d-flex">
              <div className="label">{t("dialogs.emblemEditor.shape")}</div>
              <select
                id="emblemShapeSelector"
                value={shape}
                onChange={e => emblemEditorActions.changeShape(e.target.value)}
                disabled={isCustom}
              >
                <optgroup label={t("dialogs.emblemEditor.shapeGroups.basic")}>
                  <option value="heater">{t("dialogs.emblemEditor.shapes.heater")}</option>
                  <option value="spanish">{t("dialogs.emblemEditor.shapes.spanish")}</option>
                  <option value="french">{t("dialogs.emblemEditor.shapes.french")}</option>
                </optgroup>
                <optgroup label={t("dialogs.emblemEditor.shapeGroups.regional")}>
                  <option value="horsehead">{t("dialogs.emblemEditor.shapes.horsehead")}</option>
                  <option value="horsehead2">{t("dialogs.emblemEditor.shapes.horsehead2")}</option>
                  <option value="polish">{t("dialogs.emblemEditor.shapes.polish")}</option>
                  <option value="hessen">{t("dialogs.emblemEditor.shapes.hessen")}</option>
                  <option value="swiss">{t("dialogs.emblemEditor.shapes.swiss")}</option>
                </optgroup>
                <optgroup label={t("dialogs.emblemEditor.shapeGroups.historical")}>
                  <option value="boeotian">{t("dialogs.emblemEditor.shapes.boeotian")}</option>
                  <option value="roman">{t("dialogs.emblemEditor.shapes.roman")}</option>
                  <option value="kite">{t("dialogs.emblemEditor.shapes.kite")}</option>
                  <option value="oldFrench">{t("dialogs.emblemEditor.shapes.oldFrench")}</option>
                  <option value="renaissance">{t("dialogs.emblemEditor.shapes.renaissance")}</option>
                  <option value="baroque">{t("dialogs.emblemEditor.shapes.baroque")}</option>
                </optgroup>
                <optgroup label={t("dialogs.emblemEditor.shapeGroups.specific")}>
                  <option value="targe">{t("dialogs.emblemEditor.shapes.targe")}</option>
                  <option value="targe2">{t("dialogs.emblemEditor.shapes.targe2")}</option>
                  <option value="pavise">{t("dialogs.emblemEditor.shapes.pavise")}</option>
                  <option value="wedged">{t("dialogs.emblemEditor.shapes.wedged")}</option>
                </optgroup>
                <optgroup label={t("dialogs.emblemEditor.shapeGroups.banner")}>
                  <option value="flag">{t("dialogs.emblemEditor.shapes.flag")}</option>
                  <option value="pennon">{t("dialogs.emblemEditor.shapes.pennon")}</option>
                  <option value="guidon">{t("dialogs.emblemEditor.shapes.guidon")}</option>
                  <option value="banner">{t("dialogs.emblemEditor.shapes.banner")}</option>
                  <option value="dovetail">{t("dialogs.emblemEditor.shapes.dovetail")}</option>
                  <option value="gonfalon">{t("dialogs.emblemEditor.shapes.gonfalon")}</option>
                  <option value="pennant">{t("dialogs.emblemEditor.shapes.pennant")}</option>
                </optgroup>
                <optgroup label={t("dialogs.emblemEditor.shapeGroups.simple")}>
                  <option value="round">{t("dialogs.emblemEditor.shapes.round")}</option>
                  <option value="oval">{t("dialogs.emblemEditor.shapes.oval")}</option>
                  <option value="vesicaPiscis">{t("dialogs.emblemEditor.shapes.vesicaPiscis")}</option>
                  <option value="square">{t("dialogs.emblemEditor.shapes.square")}</option>
                  <option value="diamond">{t("dialogs.emblemEditor.shapes.diamond")}</option>
                </optgroup>
                <optgroup label={t("dialogs.emblemEditor.shapeGroups.fantasy")}>
                  <option value="fantasy1">{t("dialogs.emblemEditor.shapes.fantasy1")}</option>
                  <option value="fantasy2">{t("dialogs.emblemEditor.shapes.fantasy2")}</option>
                  <option value="fantasy3">{t("dialogs.emblemEditor.shapes.fantasy3")}</option>
                  <option value="fantasy4">{t("dialogs.emblemEditor.shapes.fantasy4")}</option>
                  <option value="fantasy5">{t("dialogs.emblemEditor.shapes.fantasy5")}</option>
                </optgroup>
                <optgroup label={t("dialogs.emblemEditor.shapeGroups.middleEarth")}>
                  <option value="noldor">{t("dialogs.emblemEditor.shapes.noldor")}</option>
                  <option value="gondor">{t("dialogs.emblemEditor.shapes.gondor")}</option>
                  <option value="easterling">{t("dialogs.emblemEditor.shapes.easterling")}</option>
                  <option value="erebor">{t("dialogs.emblemEditor.shapes.erebor")}</option>
                  <option value="ironHills">{t("dialogs.emblemEditor.shapes.ironHills")}</option>
                  <option value="urukHai">{t("dialogs.emblemEditor.shapes.urukHai")}</option>
                  <option value="moriaOrc">{t("dialogs.emblemEditor.shapes.moriaOrc")}</option>
                </optgroup>
              </select>
            </div>
            <div data-tip={t("dialogs.emblemEditor.sizeTip")} className="d-flex">
              <div className="label">{t("dialogs.emblemEditor.size")}</div>
              <input
                id="emblemSizeSlider"
                type="range"
                min={0}
                max={5}
                step=".1"
                value={size}
                onChange={e => emblemEditorActions.changeSize(Number(e.target.value))}
              />
              <input
                id="emblemSizeNumber"
                type="number"
                min={0}
                max={5}
                step=".1"
                value={size}
                onChange={e => emblemEditorActions.changeSize(Number(e.target.value))}
              />
            </div>
          </div>

          <div id="emblemsFooter" className="footer d-flex">
            <button
              type="button"
              id="emblemsRegenerate"
              data-tip={t("dialogs.emblemEditor.regenerate")}
              className="icon-shuffle"
              onClick={emblemEditorActions.regenerate}
            />
            <button
              type="button"
              id="emblemsArmoria"
              data-tip={t("dialogs.emblemEditor.armoria")}
              className="icon-brush"
              onClick={emblemEditorActions.openInArmoria}
            />
            <button
              type="button"
              id="emblemsDownload"
              data-tip={t("dialogs.emblemEditor.download")}
              className={`icon-download ${downloadMode ? "pressed" : ""}`}
              onClick={emblemEditorActions.toggleDownload}
            />
            <button
              type="button"
              id="emblemsUpload"
              data-tip={t("dialogs.emblemEditor.upload")}
              className={`icon-upload ${uploadMode ? "pressed" : ""}`}
              onClick={emblemEditorActions.toggleUpload}
            />
            <button
              type="button"
              id="emblemsGallery"
              data-tip={t("dialogs.emblemEditor.gallery")}
              className="icon-layer-group"
              onClick={emblemEditorActions.downloadGallery}
            />
            <button
              type="button"
              id="emblemsFocus"
              data-tip={t("dialogs.emblemEditor.focus")}
              className="icon-target"
              onClick={emblemEditorActions.showArea}
            />
          </div>

          {uploadMode && (
            <div id="emblemUploadControl" className="d-flex">
              <div className="d-flex">
                <input
                  ref={emblemImageInputRef}
                  type="file"
                  id="emblemImageToLoad"
                  accept=".png, .jpg, .jpeg"
                  className="d-none"
                  onChange={e => {
                    if (e.target.files?.[0]) emblemEditorActions.uploadImage(e.target.files[0], "image");
                  }}
                />
                <button
                  type="button"
                  id="emblemsUploadImage"
                  data-tip={t("dialogs.emblemEditor.uploadImageTip")}
                  onClick={() => emblemImageInputRef.current?.click()}
                >
                  {t("dialogs.emblemEditor.uploadImage")}
                </button>

                <input
                  ref={emblemSvgInputRef}
                  type="file"
                  id="emblemSVGToLoad"
                  accept=".svg"
                  className="d-none"
                  onChange={e => {
                    if (e.target.files?.[0]) emblemEditorActions.uploadImage(e.target.files[0], "svg");
                  }}
                />
                <button
                  type="button"
                  id="emblemsUploadSVG"
                  data-tip={t("dialogs.emblemEditor.uploadSvgTip")}
                  onClick={() => emblemSvgInputRef.current?.click()}
                >
                  {t("dialogs.emblemEditor.uploadSvg")}
                </button>
              </div>
              <div>
                <a
                  href="https://www.iloveimg.com/compress-image"
                  target="_blank"
                  data-tip={t("dialogs.emblemEditor.compressTip")}
                  rel="noopener noreferrer"
                >
                  {t("dialogs.emblemEditor.compress")}
                </a>
                <span> | </span>
                <a
                  href="https://jakearchibald.github.io/svgomg"
                  target="_blank"
                  data-tip={t("dialogs.emblemEditor.optimizeTip")}
                  rel="noopener noreferrer"
                >
                  {t("dialogs.emblemEditor.optimize")}
                </a>
              </div>
            </div>
          )}

          {downloadMode && (
            <div id="emblemDownloadControl" className="d-flex">
              <input
                id="emblemsDownloadSize"
                data-tip={t("dialogs.emblemEditor.downloadSize")}
                type="number"
                value={downloadSize}
                onChange={e => useEmblemEditorState.setState({ downloadSize: Number(e.target.value) })}
                step={100}
                min={100}
                max={10000}
              />
              <button
                type="button"
                id="emblemsDownloadSVG"
                data-tip={t("dialogs.emblemEditor.downloadSvg")}
                onClick={() => emblemEditorActions.download("svg")}
              >
                SVG
              </button>
              <button
                type="button"
                id="emblemsDownloadPNG"
                data-tip={t("dialogs.emblemEditor.downloadPng")}
                onClick={() => emblemEditorActions.download("png")}
              >
                PNG
              </button>
              <button
                type="button"
                id="emblemsDownloadJPG"
                data-tip={t("dialogs.emblemEditor.downloadJpg")}
                onClick={() => emblemEditorActions.download("jpeg")}
              >
                JPG
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
