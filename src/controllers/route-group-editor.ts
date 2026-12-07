import { viewContext } from "@/context/viewContext";
import { worldContext } from "@/context/worldContext";
import i18n from "@/i18n";
import { removeRoute } from "@/renderers/draw-routes";
import { removeRouteCommand } from "@/runtime/worldRuntime";
import { tip } from "@/services/tooltipService";
import { viewLayerService as view } from "@/services/viewLayerService";
import { modules } from "@/store/editorState";
import { layerIsOn } from "@/store/layerUtils";
import { useRouteGroupsEditorStore } from "@/store/routeGroupsEditorStore";
import { openDialog, openPrompt } from "@/ui/dialogs/dialogService";
import { confirmationDialog } from "@/ui/helpers/editorHelpers";
import { getElementById } from "@/utils/nodeUtils";
import { toggleRoutes } from "./layers";

export function refreshRouteGroups(): void {
  const groups = view.routes
    .selectAll<SVGGElement, unknown>("g")
    .nodes()
    .map(el => ({
      id: el.id,
      count: el.children.length
    }));
  useRouteGroupsEditorStore.getState().setGroups(groups);
}

export function editRouteGroups(): void {
  if (view.customization) return;
  if (!layerIsOn("toggleRoutes")) toggleRoutes();

  refreshRouteGroups();

  openDialog("routeGroupsEditor", {
    resizable: false,
    position: { my: "left top", at: "left+10 top+140", of: "#map" },
    onClose: () => {
      modules.editRouteGroups = false;
    }
  });
}

export const DEFAULT_ROUTE_GROUPS = ["roads", "trails", "searoutes", "railways"];

export function routeGroupsAddGroup(): void {
  openPrompt({
    message: i18n.t("messages.routeGroupEditor.typeGroupName"),
    default: "route-group-new",
    onConfirm: value => {
      let group = String(value)
        .toLowerCase()
        .replace(/ /g, "_")
        .replace(/[^\w\s]/gi, "");

      if (!group) return tip(i18n.t("messages.routeGroupEditor.invalidGroupName"), false, "error");
      if (!group.startsWith("route-")) group = `route-${group}`;
      if (getElementById(group))
        return tip(i18n.t("messages.routeGroupEditor.elementNameAlreadyExists"), false, "error");
      if (Number.isFinite(+group.charAt(0)))
        return tip(i18n.t("messages.routeGroupEditor.groupNameShouldStart"), false, "error");

      view.routes
        .append("g")
        .attr("id", group)
        .attr("stroke", "#000000")
        .attr("stroke-width", 0.5)
        .attr("stroke-dasharray", "1 0.5")
        .attr("stroke-linecap", "butt");

      const routeGroupEl = getElementById<HTMLSelectElement>("routeGroup");
      if (routeGroupEl) routeGroupEl.options.add(new Option(group, group));

      const routeCreatorGroupSelectEl = getElementById<HTMLSelectElement>("routeCreatorGroupSelect");
      if (routeCreatorGroupSelectEl) routeCreatorGroupSelectEl.options.add(new Option(group, group));

      refreshRouteGroups();
    }
  });
}

export function routeGroupsRemoveGroup(group: string): void {
  confirmationDialog({
    title: i18n.t("messages.routeGroupEditor.removeRouteGroup"),
    message: i18n.t("messages.routeGroupEditor.sureWantRemoveEntire"),
    confirm: i18n.t("common.remove"),
    onConfirm: () => {
      // Route deletion must cross the WorldRuntime seam so the SVG cleanup
      // and WebGL/network invalidation observe the same committed mutation.
      // Snapshot the ids first because each command removes from the array.
      const routeIds = worldContext.pack.routes.filter(route => route.group === group).map(route => route.i);
      for (const routeId of routeIds) {
        if (removeRouteCommand({ routeId })) removeRoute(viewContext, routeId);
      }
      if (!DEFAULT_ROUTE_GROUPS.includes(group)) view.routes.select(`#${group}`).remove();
      refreshRouteGroups();
    }
  });
}
