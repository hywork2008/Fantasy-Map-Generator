import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { setGoodNameRegion } from "@/i18n/regionGoodNames";
import { getEconomyRegionProfile } from "@/simulation/economyRegion";
import { App } from "./App";
import { registerOverviewDialogRefreshers } from "./dialogs/overviewDialogRefresh";
import { initRangeInputStyles } from "./rangeInputStyles";
import "@/i18n";

setGoodNameRegion(() => getEconomyRegionProfile());

export function initReactUI(container?: HTMLElement) {
  registerOverviewDialogRefreshers();

  const rootElement = container
    ? container.querySelector("#react-ui-root") || container.ownerDocument.getElementById("react-ui-root")
    : document.getElementById("react-ui-root");

  if (!rootElement) {
    console.error("React UI Root container (#react-ui-root) not found in DOM");
    return;
  }
  const root = createRoot(rootElement);
  flushSync(() => {
    root.render(<App />);
  });
  initRangeInputStyles();
}
