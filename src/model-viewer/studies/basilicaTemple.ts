import { meshProjection } from "@/buildings/meshProjection";
import { BASILICA_TEMPLE, createBasilicaTemple } from "@/buildings/temples/basilicaTemple";
import { adoptionFacts, fact } from "../page/facts";
import type { Viewer } from "./studyView";

/** Offers the detailed edition of the catalogue's basilica in the author menu. */
export function registerBasilicaTemple({ authors, stage, view }: Viewer): void {
  const info = BASILICA_TEMPLE;
  const show = () => {
    view.begin({ titles: ["Roof plan", "South elevation"] });
    authors.showQuality(true);
    const quality = authors.quality;
    view.compare({ path: "basilica", quality });
    const model = createBasilicaTemple(quality);
    view.show(model, true);
    stage.frame([info.width, info.depth, 30]);
    stage.aim([-70, 42, 62], [0, 12, 0]);
    view.plans(meshProjection(model, "top"), meshProjection(model, "side"));
    view.appendFacts(
      fact("Model", `${info.name} — detailed Romanesque study`),
      ...adoptionFacts("temple.basilica", quality, info.author),
      fact("Period", "High medieval"),
      fact("Quality", quality === "high" ? "High" : "Low — mouldings, tile courses and ornament omitted"),
      fact("Dimensions", `${info.width} × ${info.depth} × ${info.height} m (approx.)`),
      fact("Construction", info.note, "Basilica"),
      fact("Omitted", "Interior, vaults, bells, sculpture programme, weathering and individual masonry blocks")
    );
  };
  authors.register("basilica-temple", { author: info.author, show });
}
