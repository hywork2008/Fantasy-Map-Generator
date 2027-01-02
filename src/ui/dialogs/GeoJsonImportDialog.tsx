import type React from "react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  applyGeoJsonImport,
  GEO_JSON_IMPORT_DIALOG_ID,
  previewGeoJsonImport,
  readCoordinateModes,
  readMapTime
} from "@/controllers/geoJsonImport";
import { DEFAULT_STATE_IMPORT_OPTIONS } from "@/generators/geoJsonAssign";
import { parseChronicleScenario } from "@/io/chronicleImport";
import { parseGeoJsonImport } from "@/io/geoJsonImport";
import { useDialogState } from "@/store/dialogState";
import { DEFAULT_GEO_JSON_APPLY_OPTIONS, type GeoJsonApplyOptions } from "@/types/geoJsonApply";
import type {
  GeoJsonCoordinateMode,
  GeoJsonField,
  GeoJsonImportFile,
  GeoJsonImportMapping,
  GeoJsonLayer,
  StateImportOptions
} from "@/types/geoJsonImport";
import { Dialog } from "./Dialog";
import { closeDialog } from "./dialogService";
import { GeoJsonImportReportView } from "./GeoJsonImportReportView";

/** Layers a file without `fmgLayer` may be given; culture and religion areas are not read yet. */
const FILE_LAYERS = ["state", "province", "burg", "marker"] as const satisfies readonly GeoJsonLayer[];
const FIELDS: readonly GeoJsonField[] = ["name", "fromYear", "toYear", "population", "stateKey"];

const close = () => closeDialog(GEO_JSON_IMPORT_DIALOG_ID);
const splitList = (text: string) =>
  text
    .split(",")
    .map(part => part.trim())
    .filter(Boolean);

interface RowProps {
  id: string;
  label: string;
  tip?: string;
}

const SettingRow: React.FC<RowProps & { children: React.ReactNode }> = ({ id, label, tip, children }) => (
  <tr data-tip={tip}>
    <td>
      <label htmlFor={id}>{label}</label>
    </td>
    <td>{children}</td>
  </tr>
);

/** Hands over what was typed when the field is left: each change reads the files or plans the import again. */
const TextRow: React.FC<RowProps & { value: string; numeric?: boolean; onCommit: (value: string) => void }> = ({
  value,
  numeric,
  onCommit,
  ...row
}) => {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    if (draft !== value) onCommit(draft);
  };
  return (
    <SettingRow {...row}>
      <input
        id={row.id}
        type={numeric ? "number" : "text"}
        value={draft}
        onChange={e => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={e => e.key === "Enter" && commit()}
      />
    </SettingRow>
  );
};

const NumberRow: React.FC<RowProps & { value: number; min: number; onCommit: (value: number) => void }> = ({
  value,
  min,
  onCommit,
  ...row
}) => {
  // A value that cannot be used puts the old one back, which needs the field made again.
  const [attempt, setAttempt] = useState(0);
  return (
    <TextRow
      key={attempt}
      {...row}
      numeric
      value={String(value)}
      onCommit={text => {
        const number = Number(text);
        if (text.trim() && Number.isFinite(number) && number >= min) onCommit(number);
        else setAttempt(attempt + 1);
      }}
    />
  );
};

const CheckboxRow: React.FC<RowProps & { checked: boolean; onChange: (checked: boolean) => void }> = ({
  checked,
  onChange,
  ...row
}) => (
  <SettingRow {...row}>
    <input id={row.id} type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} />
  </SettingRow>
);

const SettingsTable: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <table className="fmg-property-table">
    <tbody>{children}</tbody>
  </table>
);

/** Text of the first file that has a chronicle to offer after the import. */
function findChronicle(files: readonly GeoJsonImportFile[]): string | undefined {
  return files.find(({ text }) => text.includes('"chronicle"') && parseChronicleScenario(text).ok)?.text;
}

/** Mounted while the dialog is open, so the files are let go when it closes. */
const GeoJsonImportContent: React.FC = () => {
  const { t } = useTranslation();
  const label = (key: string) => t(`dialogs.geoJsonImport.${key}`);
  const [modes] = useState(readCoordinateModes);
  const [time] = useState(readMapTime);
  const [files, setFiles] = useState<readonly GeoJsonImportFile[]>([]);
  const [mapping, setMapping] = useState<GeoJsonImportMapping>({});
  const [filter, setFilter] = useState({ field: "", values: "" });
  const [mode, setMode] = useState<GeoJsonCoordinateMode>(modes.preferred);
  const [states, setStates] = useState<StateImportOptions>(DEFAULT_STATE_IMPORT_OPTIONS);
  const [options, setOptions] = useState<GeoJsonApplyOptions>(DEFAULT_GEO_JSON_APPLY_OPTIONS);
  const [isApplying, setIsApplying] = useState(false);

  const parsed = useMemo(() => {
    if (!files.length) return null;
    const values = splitList(filter.values);
    const typeFilter = filter.field.trim() && values.length ? { field: filter.field.trim(), values } : undefined;
    return parseGeoJsonImport(files, { ...mapping, typeFilter });
  }, [files, mapping, filter]);
  const chronicle = useMemo(() => findChronicle(files), [files]);
  const planOptions = useMemo(() => ({ mode, states }), [mode, states]);
  const plan = useMemo(
    () => (parsed?.ok ? previewGeoJsonImport(parsed.document, planOptions) : null),
    [parsed, planOptions]
  );

  // Another map makes the preview and the modes void.
  useEffect(() => {
    const events = ["fmg:generate-post-core", "fmg:map-layers-reinitialized", "fmg:world-loaded"];
    for (const event of events) document.addEventListener(event, close);
    return () => {
      for (const event of events) document.removeEventListener(event, close);
    };
  }, []);

  const chooseFiles = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const chosen = Array.from(event.target.files ?? []);
    if (!chosen.length) return;
    setFiles(await Promise.all(chosen.map(async file => ({ name: file.name, text: await file.text() }))));
  };
  const setLayer = (index: number, layer: string) =>
    setFiles(files.map((file, i) => (i === index ? { ...file, layer: (layer || undefined) as GeoJsonLayer } : file)));
  const setFill = (fill: Partial<StateImportOptions["fill"]>) =>
    setStates({ ...states, fill: { ...states.fill, ...fill } });

  const apply = async () => {
    if (!parsed?.ok) return;
    setIsApplying(true);
    await applyGeoJsonImport({ document: parsed.document, planOptions, options, chronicle });
    setIsApplying(false);
  };

  return (
    <Dialog
      isOpen
      title={t("dialogs.titles.geoJsonImport")}
      onClose={close}
      style={{ width: "36em" }}
      buttons={[
        {
          label: isApplying ? label("applyingButton") : label("apply"),
          onClick: () => void apply(),
          disabled: isApplying || !plan?.report.states.placed
        },
        { label: t("common.cancel"), onClick: close, disabled: isApplying }
      ]}
    >
      <fieldset disabled={isApplying}>
        <p>{label("help")}</p>
        <label htmlFor="geoJsonImportFiles">{label("files")}</label>{" "}
        <input
          id="geoJsonImportFiles"
          type="file"
          multiple
          accept=".geojson,.json,application/json,application/geo+json"
          onChange={event => void chooseFiles(event)}
        />
        {files.length > 0 && (
          <SettingsTable>
            {files.map((file, index) => (
              <SettingRow
                key={file.name}
                id={`geoJsonImportLayer-${index}`}
                label={file.name}
                tip={label("fileLayerTip")}
              >
                <select
                  id={`geoJsonImportLayer-${index}`}
                  value={file.layer ?? ""}
                  onChange={e => setLayer(index, e.target.value)}
                >
                  <option value="">{label("layers.auto")}</option>
                  {FILE_LAYERS.map(layer => (
                    <option key={layer} value={layer}>
                      {label(`layers.${layer}`)}
                    </option>
                  ))}
                </select>
              </SettingRow>
            ))}
          </SettingsTable>
        )}
        <SettingsTable>
          <TextRow
            id="geoJsonImportYear"
            label={label("targetYear")}
            tip={label("targetYearTip")}
            numeric
            value={mapping.targetYear === undefined ? "" : String(mapping.targetYear)}
            onCommit={text => setMapping({ ...mapping, targetYear: text.trim() ? Number(text) : undefined })}
          />
          <SettingRow id="geoJsonImportMode" label={label("mode")} tip={label("modeTip")}>
            <select
              id="geoJsonImportMode"
              value={mode}
              onChange={e => setMode(e.target.value as GeoJsonCoordinateMode)}
            >
              {modes.available.map(value => (
                <option key={value} value={value}>
                  {label(`modes.${value}`)}
                </option>
              ))}
            </select>
          </SettingRow>
          <SettingRow id="geoJsonImportExistingTowns" label={label("existingTowns")} tip={label("existingTownsTip")}>
            <select
              id="geoJsonImportExistingTowns"
              value={options.existingTowns}
              onChange={e =>
                setOptions({ ...options, existingTowns: e.target.value as GeoJsonApplyOptions["existingTowns"] })
              }
            >
              <option value="keep">{label("existingTownsKeep")}</option>
              <option value="remove">{label("existingTownsRemove")}</option>
            </select>
          </SettingRow>
          <CheckboxRow
            id="geoJsonImportProvinces"
            label={label("generateProvinces")}
            tip={label("generateProvincesTip")}
            checked={options.generateProvinces}
            onChange={generateProvinces => setOptions({ ...options, generateProvinces })}
          />
          <CheckboxRow
            id="geoJsonImportMilitary"
            label={label("generateMilitary")}
            tip={label("generateMilitaryTip")}
            checked={options.generateMilitary}
            onChange={generateMilitary => setOptions({ ...options, generateMilitary })}
          />
          <CheckboxRow
            id="geoJsonImportTownMigration"
            label={label("enableTownMigration")}
            tip={label("enableTownMigrationTip")}
            checked={options.enableTownMigration}
            onChange={enableTownMigration => setOptions({ ...options, enableTownMigration })}
          />
        </SettingsTable>
        <details>
          <summary>{label("placing")}</summary>
          <SettingsTable>
            <SettingRow id="geoJsonImportFill" label={label("unassigned")} tip={label("unassignedTip")}>
              <select
                id="geoJsonImportFill"
                value={states.fill.mode}
                onChange={e => setFill({ mode: e.target.value as StateImportOptions["fill"]["mode"] })}
              >
                <option value="nearest-within-km">{label("unassignedNearest")}</option>
                <option value="neutral">{label("unassignedNeutral")}</option>
              </select>
            </SettingRow>
            {states.fill.mode === "nearest-within-km" && (
              <>
                <NumberRow
                  id="geoJsonImportCoastKm"
                  label={label("maxCoastFillKm")}
                  min={0}
                  value={states.fill.maxCoastFillKm}
                  onCommit={maxCoastFillKm => setFill({ maxCoastFillKm })}
                />
                <CheckboxRow
                  id="geoJsonImportIslands"
                  label={label("fillIsolatedIslands")}
                  checked={states.fill.fillIsolatedIslands}
                  onChange={fillIsolatedIslands => setFill({ fillIsolatedIslands })}
                />
                {states.fill.fillIsolatedIslands && (
                  <NumberRow
                    id="geoJsonImportIslandKm"
                    label={label("maxIslandFillKm")}
                    min={0}
                    value={states.fill.maxIslandFillKm}
                    onCommit={maxIslandFillKm => setFill({ maxIslandFillKm })}
                  />
                )}
              </>
            )}
            <NumberRow
              id="geoJsonImportSnapKm"
              label={label("maxBurgSnapKm")}
              tip={label("maxBurgSnapKmTip")}
              min={0}
              value={states.maxBurgSnapKm}
              onCommit={maxBurgSnapKm => setStates({ ...states, maxBurgSnapKm })}
            />
            <NumberRow
              id="geoJsonImportMinCells"
              label={label("minStateCells")}
              tip={label("minStateCellsTip")}
              min={1}
              value={states.minStateCells}
              onCommit={minStateCells => setStates({ ...states, minStateCells })}
            />
            <CheckboxRow
              id="geoJsonImportCapitalCell"
              label={label("ensureCapitalCell")}
              tip={label("ensureCapitalCellTip")}
              checked={states.ensureCapitalCell}
              onChange={ensureCapitalCell => setStates({ ...states, ensureCapitalCell })}
            />
          </SettingsTable>
        </details>
        <details>
          <summary>{label("mapping")}</summary>
          <p>{label("mappingHelp")}</p>
          <SettingsTable>
            {FIELDS.map(field => (
              <TextRow
                key={field}
                id={`geoJsonImportField-${field}`}
                label={label(`fields.${field}`)}
                value={mapping.aliases?.[field]?.join(", ") ?? ""}
                onCommit={text => setMapping({ ...mapping, aliases: { ...mapping.aliases, [field]: splitList(text) } })}
              />
            ))}
            <TextRow
              id="geoJsonImportFilterField"
              label={label("filterField")}
              tip={label("filterTip")}
              value={filter.field}
              onCommit={field => setFilter({ ...filter, field })}
            />
            <TextRow
              id="geoJsonImportFilterValues"
              label={label("filterValues")}
              tip={label("filterTip")}
              value={filter.values}
              onCommit={values => setFilter({ ...filter, values })}
            />
            {(["mergeByName", "skipComposites", "memberOfAsVassal"] as const).map(key => (
              <CheckboxRow
                key={key}
                id={`geoJsonImport-${key}`}
                label={label(key)}
                tip={label(`${key}Tip`)}
                checked={mapping[key] ?? true}
                onChange={checked => setMapping({ ...mapping, [key]: checked })}
              />
            ))}
          </SettingsTable>
        </details>
      </fieldset>
      {parsed && !parsed.ok && (
        <p role="alert">{t(`dialogs.geoJsonImport.errors.${parsed.error}`, { file: parsed.file })}</p>
      )}
      {parsed?.ok && (
        <GeoJsonImportReportView
          document={parsed.document}
          report={plan?.report ?? null}
          time={time}
          targetYear={mapping.targetYear}
          hasChronicle={chronicle !== undefined}
        />
      )}
    </Dialog>
  );
};

/** Chooses GeoJSON files and how to read them, and shows what importing them would do. */
export const GeoJsonImportDialog: React.FC = () => {
  const isOpen = useDialogState(state => state.openDialogs.has(GEO_JSON_IMPORT_DIALOG_ID));
  return isOpen ? <GeoJsonImportContent /> : null;
};
