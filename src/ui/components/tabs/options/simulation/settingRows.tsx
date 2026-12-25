import { useState } from "react";
import { useTranslation } from "react-i18next";
import { MARKET_SETTING_LIMITS, type MarketSettings, setMarketSettings } from "@/simulation/marketSettings";
import { SliderInput } from "@/ui/components/SliderInput";
import { useMarketSettings } from "./marketSettingsContext";

// Every row takes its texts from `simulation.<id>` and `simulation.<id>Tip`; select options from `simulation.<id>_<mode>`.

export const HeadingRow = ({ id }: { id: string }) => {
  const { t } = useTranslation();
  return (
    <tr>
      <td colSpan={4}>
        <p data-tip={t(`simulation.${id}Tip`)}>{t(`simulation.${id}`)}</p>
      </td>
    </tr>
  );
};

interface MarketSliderRowProps {
  setting: keyof typeof MARKET_SETTING_LIMITS;
  /** Element id and text key, when they differ from the setting key. */
  id?: string;
  /** Shows a stored share (0-1) as a percentage. */
  percent?: boolean;
}

export const MarketSliderRow = ({ setting, id = setting, percent = false }: MarketSliderRowProps) => {
  const { t } = useTranslation();
  const { marketSettings, updateMarketSetting } = useMarketSettings();
  const { min, max, step } = MARKET_SETTING_LIMITS[setting];
  const value = marketSettings[setting];
  return (
    <tr data-tip={t(`simulation.${id}Tip`)}>
      <td />
      <td>{t(`simulation.${id}`)}</td>
      <td colSpan={2}>
        <SliderInput
          id={id}
          min={percent ? min * 100 : min}
          max={percent ? max * 100 : max}
          step={percent ? step * 100 : step}
          value={percent ? Math.round(value * 100) : value}
          onChange={v => updateMarketSetting(setting, percent ? String(Number(v) / 100) : v)}
        />
      </td>
    </tr>
  );
};

type MarketModeSetting = {
  [K in keyof MarketSettings]: MarketSettings[K] extends string ? K : never;
}[keyof MarketSettings];

interface MarketSelectRowProps<K extends MarketModeSetting> {
  setting: K;
  modes: readonly MarketSettings[K][];
  /** Element id and text key, when they differ from the setting key. */
  id?: string;
  disabled?: boolean;
}

export const MarketSelectRow = <K extends MarketModeSetting>({
  setting,
  modes,
  id = setting,
  disabled
}: MarketSelectRowProps<K>) => {
  const { t } = useTranslation();
  const { marketSettings, setMarketSettingsState } = useMarketSettings();
  return (
    <tr data-tip={t(`simulation.${id}Tip`)}>
      <td />
      <td>
        <label htmlFor={id}>{t(`simulation.${id}`)}</label>
      </td>
      <td colSpan={2}>
        <select
          id={id}
          value={marketSettings[setting]}
          disabled={disabled}
          onChange={e => setMarketSettingsState(setMarketSettings({ [setting]: e.target.value }))}
        >
          {modes.map(mode => (
            <option key={mode} value={mode}>
              {t(`simulation.${id}_${String(mode)}`)}
            </option>
          ))}
        </select>
      </td>
    </tr>
  );
};

interface StoredSliderRowProps {
  id: string;
  limits: { min: number; max: number; step: number };
  read: () => number;
  /** Stores the value and returns what was stored. */
  write: (value: number) => number;
}

/** A number kept outside the market settings, which no other row reads. */
export const StoredSliderRow = ({ id, limits, read, write }: StoredSliderRowProps) => {
  const { t } = useTranslation();
  const [value, setValue] = useState(read);
  return (
    <tr data-tip={t(`simulation.${id}Tip`)}>
      <td />
      <td>{t(`simulation.${id}`)}</td>
      <td colSpan={2}>
        <SliderInput
          id={id}
          min={limits.min}
          max={limits.max}
          step={limits.step}
          value={value}
          onChange={v => {
            const number = Number(v);
            if (Number.isFinite(number)) setValue(write(number));
          }}
        />
      </td>
    </tr>
  );
};

interface StoredCheckboxRowProps {
  id: string;
  read: () => boolean;
  /** Stores the value and returns what was stored. */
  write: (value: boolean) => boolean;
}

/** A switch kept outside the market settings, which no other row reads. */
export const StoredCheckboxRow = ({ id, read, write }: StoredCheckboxRowProps) => {
  const { t } = useTranslation();
  const [checked, setChecked] = useState(read);
  return (
    <tr data-tip={t(`simulation.${id}Tip`)}>
      <td />
      <td>
        <label htmlFor={id}>{t(`simulation.${id}`)}</label>
      </td>
      <td colSpan={2}>
        <input id={id} type="checkbox" checked={checked} onChange={e => setChecked(write(e.target.checked))} />
      </td>
    </tr>
  );
};
