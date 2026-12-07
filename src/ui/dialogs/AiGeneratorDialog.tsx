import type React from "react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AI_MODELS, AI_PROVIDERS } from "@/controllers/ai-generator";
import { tip } from "@/services/tooltipService";
import { useAiGeneratorState } from "@/store/aiGeneratorState";
import { useDialogState } from "@/store/dialogState";
import { openURL } from "@/utils";
import { Dialog } from "./Dialog";
import { closeDialog } from "./dialogService";

export const AiGeneratorDialog: React.FC = () => {
  const { t } = useTranslation();
  const isOpen = useDialogState(state => state.openDialogs.has("aiGenerator"));
  const {
    prompt,
    result,
    model,
    temperature,
    apiKey,
    onApply,
    setPrompt,
    setResult,
    setModel,
    setTemperature,
    setApiKey
  } = useAiGeneratorState();

  const [isGenerating, setIsGenerating] = useState(false);

  useEffect(() => {
    if (isOpen) {
      const providerName = AI_MODELS[model];
      if (providerName) {
        const key = localStorage.getItem(`fmg-ai-kl-${providerName}`) || "";
        setApiKey(key);
      }
    }
  }, [isOpen, model, setApiKey]);

  const handleGenerate = async () => {
    if (!apiKey) return tip(t("messages.aiGeneratorDialog.enterApiKey"), true, "error", 4000);
    if (!model) return tip(t("messages.aiGeneratorDialog.selectModel"), true, "error", 4000);
    if (!prompt) return tip(t("messages.aiGeneratorDialog.enterPrompt"), true, "error", 4000);
    if (Number.isNaN(temperature))
      return tip(t("messages.aiGeneratorDialog.temperatureMustNumber"), true, "error", 4000);

    const providerName = AI_MODELS[model];
    const provider = AI_PROVIDERS[providerName];
    if (!provider) return tip(t("messages.aiGeneratorDialog.invalidProviderConfiguration"), true, "error", 4000);

    localStorage.setItem(`fmg-ai-kl-${providerName}`, apiKey);

    try {
      setIsGenerating(true);
      setResult("");
      await provider.generate({
        key: apiKey,
        model,
        prompt,
        temperature,
        onContent: content => setResult(prev => prev + content)
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error) || "Failed to generate text";
      tip(message, true, "error", 4000);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleApply = () => {
    if (!result) return tip(t("messages.aiGeneratorDialog.noResultApply"), true, "error", 4000);
    if (onApply) onApply(result);
  };

  const handleModelChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const newModel = e.target.value;
    setModel(newModel);
    const providerName = AI_MODELS[newModel];
    if (providerName) {
      const key = localStorage.getItem(`fmg-ai-kl-${providerName}`) || "";
      setApiKey(key);
    }
  };

  return (
    <Dialog
      isOpen={isOpen}
      title={t("dialogs.titles.aiGenerator")}
      onClose={() => closeDialog("aiGenerator")}
      buttons={[
        { label: t("dialogs.aiGenerator.generate"), onClick: handleGenerate },
        { label: t("common.apply"), onClick: handleApply },
        { label: t("common.close"), onClick: () => closeDialog("aiGenerator") }
      ]}
    >
      <div id="aiGeneratorContainer">
        <div>
          <div className="d-flex">
            <textarea
              id="aiGeneratorResult"
              placeholder={t("dialogs.aiGenerator.generatedTextAppearHere")}
              cols={30}
              rows={10}
              value={result}
              onChange={e => setResult(e.target.value)}
              disabled={isGenerating}
            />
            <textarea
              id="aiGeneratorPrompt"
              placeholder={t("dialogs.aiGenerator.typePromptHere")}
              cols={30}
              rows={5}
              value={prompt}
              onChange={e => setPrompt(e.target.value)}
            />
            <div className="d-flex">
              <label htmlFor="aiGeneratorModel">
                {t("dialogs.aiGenerator.model")}
                <select id="aiGeneratorModel" value={model} onChange={handleModelChange}>
                  {Object.keys(AI_MODELS).map(m => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>
              <label
                htmlFor="aiGeneratorTemperature"
                data-tip={t("dialogs.aiGenerator.temperatureControlsResponseRandomness")}
              >
                {t("dialogs.aiGenerator.temperature")}
                <input
                  id="aiGeneratorTemperature"
                  type="number"
                  min={-1}
                  max={2}
                  step=".1"
                  className="icon-key"
                  value={temperature}
                  onChange={e => setTemperature(e.target.valueAsNumber)}
                />
              </label>
              <label htmlFor="aiGeneratorKey">
                {t("dialogs.aiGenerator.key")}
                <input
                  id="aiGeneratorKey"
                  placeholder={t("dialogs.aiGenerator.enterApiKey")}
                  className="icon-key"
                  value={apiKey}
                  onChange={e => setApiKey(e.target.value)}
                  data-tip={t("dialogs.aiGenerator.enterApiKeyNote")}
                />
                <button
                  type="button"
                  id="aiGeneratorKeyHelp"
                  className="icon-help-circled"
                  data-tip={t("dialogs.aiGenerator.clickSeeUsageInstructions")}
                  onClick={() => openURL(AI_PROVIDERS[AI_MODELS[model]]?.keyLink)}
                ></button>
              </label>
            </div>
          </div>
        </div>
      </div>
    </Dialog>
  );
};
