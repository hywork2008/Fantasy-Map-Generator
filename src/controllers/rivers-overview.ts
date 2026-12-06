import { viewLayerService as view } from "@/services/viewLayerService";
import { layerIsOn } from "@/store/layerUtils";
import { closeDialogs, openDialog } from "@/ui/dialogs/dialogService";
import { fitContent } from "@/ui/helpers/domUtils";
import { toggleRivers } from "./layers";

export function overviewRivers(): void {
  if (view.customization) return;
  closeDialogs("#riversOverview, .stable");
  if (!layerIsOn("toggleRivers")) toggleRivers();

  openDialog("riversOverview", {
    title: "Rivers Overview",
    resizable: false,
    width: fitContent(),
    position: { my: "right top", at: "right-10 top+10", of: "svg", collision: "fit" }
  });
}
