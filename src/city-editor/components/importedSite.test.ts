import { expect, it } from "vitest";
import share from "@/city-editor/data/fixtures/amerford-20261027.json";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import { editorText } from "@/i18n/editorMessages";
import { describeImportedSite } from "./importedSite";

it("lists sea and river port access independently in the FMG parameters", () => {
  const site = structuredClone(share.descriptor) as BurgSiteDescriptor;
  const text = () =>
    describeImportedSite(site, "link")
      .filter(node => node.firstChild?.textContent === editorText("cityEditor.messages.port"))
      .map(node => node.lastChild?.textContent)
      .join("\n");
  expect(text()).toContain(
    `${editorText("cityEditor.fmgParameters.seaPort")} · ${editorText("cityEditor.fmgParameters.riverPort")}`
  );
  site.burg.waterAccess!.port.river = false;
  expect(text()).toContain(editorText("cityEditor.fmgParameters.seaPort"));
  expect(text()).not.toContain(editorText("cityEditor.fmgParameters.riverPort"));
  site.burg.waterAccess!.port.sea = false;
  site.burg.waterAccess!.port.river = true;
  expect(text()).toContain(editorText("cityEditor.fmgParameters.riverPort"));
});
