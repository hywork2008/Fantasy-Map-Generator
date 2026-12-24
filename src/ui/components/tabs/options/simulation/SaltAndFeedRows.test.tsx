import { createInstance } from "i18next";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { afterEach, expect, it } from "vitest";
import { getMarketSettings } from "@/simulation/marketSettings";
import { MarketSettingsProvider } from "./marketSettingsContext";
import { SaltAndFeedRows } from "./SaltAndFeedRows";

afterEach(() => localStorage.clear());

it.each(["hayCatchUp", "ruralWorkYear", "ruralRestDays"] as const)("shows and stores the chosen %s", async setting => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  const i18n = createInstance();
  await i18n.init({ lng: "en", resources: {} });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <MarketSettingsProvider>
          <table>
            <tbody>
              <SaltAndFeedRows />
            </tbody>
          </table>
        </MarketSettingsProvider>
      </I18nextProvider>
    )
  );

  const select = host.querySelector<HTMLSelectElement>(`#${setting}`)!;
  const chosen = [...select.options].map(option => option.value).find(value => value !== select.value)!;
  await act(async () => {
    select.value = chosen;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });

  expect(getMarketSettings()[setting]).toBe(chosen);
  expect(select.value).toBe(chosen);

  await act(async () => root.unmount());
  host.remove();
});
