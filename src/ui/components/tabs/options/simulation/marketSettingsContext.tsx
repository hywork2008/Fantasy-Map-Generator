import { createContext, type ReactNode, useContext, useState } from "react";
import { getMarketSettings, type MarketSettings, setMarketSettings } from "@/simulation/marketSettings";

interface MarketSettingsContextValue {
  marketSettings: MarketSettings;
  /** Shows settings that are already stored; it does not store them. */
  setMarketSettingsState: (settings: MarketSettings) => void;
  /** Stores one numeric setting typed or dragged by the user, and shows it. */
  updateMarketSetting: (key: keyof MarketSettings, value: string) => void;
}

const MarketSettingsContext = createContext<MarketSettingsContextValue | null>(null);

/** One copy of the market settings for all sections: a preset changes rows in several of them. */
export const MarketSettingsProvider = ({ children }: { children: ReactNode }) => {
  const [marketSettings, setMarketSettingsState] = useState(getMarketSettings);
  const updateMarketSetting = (key: keyof MarketSettings, value: string) => {
    const number = Number(value);
    if (Number.isFinite(number)) setMarketSettingsState(setMarketSettings({ [key]: number }));
  };
  return (
    <MarketSettingsContext.Provider value={{ marketSettings, setMarketSettingsState, updateMarketSetting }}>
      {children}
    </MarketSettingsContext.Provider>
  );
};

export const useMarketSettings = (): MarketSettingsContextValue => {
  const value = useContext(MarketSettingsContext);
  if (!value) throw new Error("useMarketSettings needs a MarketSettingsProvider");
  return value;
};
