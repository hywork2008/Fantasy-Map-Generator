import type React from "react";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  disableDynamicExtension,
  enableDynamicExtension,
  installExtensionFromZip,
  uninstallExtension
} from "@/extensions/dynamicLoader";
import { extensionDB } from "@/extensions/extensionDB";
import {
  type CharacterGenerationBiasSetting,
  getCharacterGenerationBiasSetting,
  setCharacterGenerationBiasSetting
} from "@/simulation/characterGenerationBiasSetting";
import { type ExtensionDependency, useExtensionState } from "@/store/extensionState";
import { useGenerationProgressState } from "@/store/generationProgressState";
import { useMapValue } from "@/store/mapOptionsState";
import { useUiPreferencesState } from "@/store/uiPreferencesState";

/** Matches economy/index.tsx's ECONOMY_EXTENSION_ID. Kept as a literal here (rather than an
 * import) so this generic host component doesn't pull in the economy extension's module graph
 * just to key one row-specific settings snippet. */
const ECONOMY_EXTENSION_ID = "economy";
/** Matches nobility/index.tsx's NOBILITY_EXTENSION_ID. Kept as a literal for the same reason. */
const NOBILITY_EXTENSION_ID = "nobility";

interface InstalledMeta {
  id: string;
  name: string;
  version: string;
  builtin: boolean;
  dependencies?: ExtensionDependency[];
}

export const ExtensionsTab: React.FC = () => {
  const { t, i18n } = useTranslation();
  const { extensions, enabledExtensions, toggleExtension, setExtensionMeta } = useExtensionState();
  const [installedMeta, setInstalledMeta] = useState<InstalledMeta[]>([]);
  const [installing, setInstalling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const refreshRequestRef = useRef(0);
  const isMapGenerationInProgress = useGenerationProgressState(state => state.isOpen);
  const generationLockMessage = t("extensionsTab.generationLock");
  const skipTradeOnGenerate = useUiPreferencesState(state => state.economySkipTradeOnGenerate);
  const setSkipTradeOnGenerate = useUiPreferencesState(state => state.setEconomySkipTradeOnGenerate);
  // The current map's value (a world setting since docs/plan/options-three-sections.md K3).
  const characterGenerationBias = useMapValue(() => getCharacterGenerationBiasSetting());
  const [, refreshCharacterGenerationBias] = useReducer((count: number) => count + 1, 0);
  const setCharacterGenerationBias = (value: CharacterGenerationBiasSetting) => {
    setCharacterGenerationBiasSetting(value);
    refreshCharacterGenerationBias();
  };

  // Merge DB records with zustand-registered extensions to build full list
  const refreshInstalledMeta = useCallback(async () => {
    const requestId = ++refreshRequestRef.current;
    const dbRecords = await extensionDB.getAll();
    // Multiple registrations occur synchronously during startup, while IndexedDB
    // reads resolve asynchronously. Ignore an earlier read that finishes after a
    // newer one, otherwise it can replace the list with its partial snapshot.
    if (requestId !== refreshRequestRef.current) return;

    const dbIds = new Set(dbRecords.map(r => r.id));
    // Read this after the asynchronous boundary so a refresh started before all
    // built-ins registered still reflects the complete current store.
    const registeredExtensions = useExtensionState.getState().extensions;

    // Built-in extensions are in zustand but not in DB
    const builtins: InstalledMeta[] = Object.values(registeredExtensions)
      .filter(ext => !dbIds.has(ext.id))
      .map(ext => ({ id: ext.id, name: ext.name, version: "built-in", builtin: true, dependencies: ext.dependencies }));

    const dynamic: InstalledMeta[] = dbRecords.map(r => ({
      id: r.id,
      name: r.manifest.name,
      version: r.manifest.version,
      builtin: r.builtin ?? false,
      dependencies: r.manifest.dependencies
    }));

    const merged = [...builtins, ...dynamic].sort((a, b) => a.name.localeCompare(b.name));
    setInstalledMeta(merged);
    // Keep the store's dependency graph (used by toggleExtension's validation) in sync,
    // including extensions that are currently disabled and thus absent from `extensions`.
    setExtensionMeta(merged.map(m => ({ id: m.id, name: m.name, dependencies: m.dependencies })));
  }, [setExtensionMeta]);

  useEffect(() => {
    void refreshInstalledMeta();
    return useExtensionState.subscribe((state, previousState) => {
      if (state.extensions !== previousState.extensions) void refreshInstalledMeta();
    });
  }, [refreshInstalledMeta]);

  const handleInstallClick = () => {
    if (isMapGenerationInProgress) {
      setError(generationLockMessage);
      return;
    }
    setError(null);
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (isMapGenerationInProgress) return;
    const file = e.target.files?.[0];
    if (!file) return;
    // Reset so the same file can be re-selected
    e.target.value = "";
    setInstalling(true);
    setError(null);
    try {
      await installExtensionFromZip(file);
      await refreshInstalledMeta();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("extensionsTab.installError"));
    } finally {
      setInstalling(false);
    }
  };

  const handleToggle = async (id: string, isCurrentlyEnabled: boolean, isBuiltin: boolean) => {
    const nextState = !isCurrentlyEnabled;
    // The store owns the dependency validation (required-on-enable, required-by-others-on-disable);
    // the UI only reacts to whether the toggle was allowed.
    const ok = toggleExtension(id, nextState);
    if (!ok) {
      setError(useExtensionState.getState().toggleError);
      return;
    }
    setError(null);

    if (!isBuiltin) {
      if (nextState) await enableDynamicExtension(id);
      else disableDynamicExtension(id);
    }
  };

  const handleUninstall = async (id: string) => {
    if (isMapGenerationInProgress) {
      setError(generationLockMessage);
      return;
    }
    await uninstallExtension(id);
    await refreshInstalledMeta();
  };

  return (
    <div id="extensionsTabContent" className="tabcontent d-block">
      {/* Install bar */}
      <div className="d-flex">
        <button
          type="button"
          className="options"
          style={{ opacity: installing ? 0.6 : 1 }}
          onClick={handleInstallClick}
          disabled={installing || isMapGenerationInProgress}
          title={isMapGenerationInProgress ? generationLockMessage : undefined}
        >
          {installing ? t("extensionsTab.installing") : t("extensionsTab.install")}
        </button>
        <input ref={fileInputRef} type="file" accept=".zip" className="d-none" onChange={handleFileChange} />
      </div>

      {error && <div style={{ color: "var(--danger-color, red)", marginBottom: "8px" }}>{error}</div>}

      {/* Extension list */}
      {installedMeta.length === 0 ? (
        <p>{t("extensionsTab.empty")}</p>
      ) : (
        <div className="table" style={{ maxHeight: "50vh", overflow: "auto" }}>
          <table className="fmg-table">
            <thead>
              <tr>
                <th>{t("extensionsTab.enabled")}</th>
                <th>{t("extensionsTab.extension")}</th>
                <th>{t("extensionsTab.dependencies")}</th>
                <th>{t("extensionsTab.description")}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {installedMeta.map(meta => {
                const isEnabled = enabledExtensions[meta.id] ?? false;
                const displayName = i18n.exists(`extensionsTab.names.${meta.id}`)
                  ? t(`extensionsTab.names.${meta.id}`)
                  : meta.name;
                const desc = i18n.exists(`extensionsTab.descriptions.${meta.id}`)
                  ? t(`extensionsTab.descriptions.${meta.id}`)
                  : extensions[meta.id]?.description;
                const missingReq = meta.dependencies?.filter(d => d.required && !enabledExtensions[d.id]);
                const canEnable = !missingReq?.length;
                const blockingDependent = installedMeta.find(
                  m =>
                    m.id !== meta.id &&
                    enabledExtensions[m.id] &&
                    m.dependencies?.some(d => d.id === meta.id && d.required)
                );
                const canDisable = !blockingDependent;
                const disabled = isEnabled ? !canDisable : !canEnable;
                const toggleTitle = isEnabled
                  ? canDisable
                    ? t("extensionsTab.disable")
                    : t("extensionsTab.cannotDisable", { name: blockingDependent?.name })
                  : canEnable
                    ? t("extensionsTab.enable")
                    : t("extensionsTab.missingDependencies");

                return (
                  <tr key={meta.id} style={{ background: isEnabled ? "var(--bg-light)" : "transparent" }}>
                    <td>
                      {/* Toggle switch */}
                      <label title={toggleTitle} style={{ position: "relative", display: "inline-block" }}>
                        <input
                          type="checkbox"
                          aria-label={t("extensionsTab.toggleAria", { name: displayName })}
                          checked={isEnabled}
                          disabled={disabled}
                          onChange={() => handleToggle(meta.id, isEnabled, meta.builtin)}
                        />
                        <span
                          style={{
                            background: isEnabled ? "#4a9e4a" : disabled ? "var(--disabled-color, #666)" : "#aaa",
                            cursor: disabled ? "not-allowed" : "pointer"
                          }}
                        />
                        <span
                          style={{
                            position: "absolute",
                            top: "3px",
                            left: isEnabled ? "19px" : "3px",
                            pointerEvents: "none"
                          }}
                        />
                      </label>
                    </td>

                    <td>
                      {/* Name + version */}
                      <strong>{displayName}</strong>{" "}
                      <span style={{ background: meta.builtin ? "#e8e8e8" : "#ddeeff" }}>
                        {meta.builtin ? t("extensionsTab.builtIn") : `v${meta.version}`}
                      </span>
                    </td>

                    <td>
                      {/* Dependencies */}
                      {meta.dependencies?.map(dep => {
                        const isMet = enabledExtensions[dep.id];
                        const color = dep.required
                          ? isMet
                            ? "var(--success-color, green)"
                            : "var(--danger-color, red)"
                          : isMet
                            ? "var(--success-color, green)"
                            : "var(--warning-color, orange)";
                        return (
                          <span
                            key={dep.id}
                            style={{ color, marginRight: "6px" }}
                            title={dep.required ? t("extensionsTab.required") : t("extensionsTab.optional")}
                          >
                            {dep.id}
                            {dep.required ? "*" : ""}
                          </span>
                        );
                      })}
                    </td>

                    <td style={{ whiteSpace: "normal" }}>
                      {desc}
                      {meta.id === ECONOMY_EXTENSION_ID && isEnabled && (
                        <label
                          style={{ display: "block", marginTop: "4px", fontWeight: "normal" }}
                          title={t("extensionsTab.skipTradeTip")}
                        >
                          <input
                            type="checkbox"
                            checked={skipTradeOnGenerate}
                            onChange={e => setSkipTradeOnGenerate(e.target.checked)}
                          />{" "}
                          {t("extensionsTab.skipTrade")}
                        </label>
                      )}
                      {meta.id === NOBILITY_EXTENSION_ID && isEnabled && (
                        <label
                          style={{ display: "block", marginTop: "4px", fontWeight: "normal" }}
                          title={t("extensionsTab.characterBiasTip")}
                        >
                          {t("extensionsTab.characterBias")}{" "}
                          <select
                            value={characterGenerationBias}
                            onChange={e => setCharacterGenerationBias(e.target.value as CharacterGenerationBiasSetting)}
                          >
                            <option value="none">{t("extensionsTab.biasNone")}</option>
                            <option value="youngMaleHeavy">{t("extensionsTab.biasYoungMale")}</option>
                            <option value="youngFemaleHeavy">{t("extensionsTab.biasYoungFemale")}</option>
                          </select>
                        </label>
                      )}
                    </td>

                    <td>
                      {/* Uninstall — only for dynamic (non-builtin) extensions */}
                      {!meta.builtin && (
                        <button
                          type="button"
                          className="options"
                          title={t("extensionsTab.uninstall")}
                          onClick={() => handleUninstall(meta.id)}
                          disabled={isMapGenerationInProgress}
                        >
                          ✕
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
