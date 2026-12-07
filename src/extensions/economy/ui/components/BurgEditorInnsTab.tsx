import { type ChangeEvent, type FC, useState } from "react";
import { useTranslation } from "react-i18next";
import { getLodgingStyle, setLodgingStyle } from "@/extensions/economy/economyContext";
import { getInnFacilitiesForBurg, getInnFacilityTotals } from "@/extensions/economy/generators/innFacilities";
import { LODGING_STYLES, type LodgingStyle } from "@/extensions/economy/generators/innFacilityTypes";
import { getInnPresentation, getLodgingStylePresentation } from "@/extensions/economy/generators/innPresentation";
import { getAvailableTemporaryInnBeds, getTemporaryLodgerPeopleByBurg } from "@/extensions/economy/generators/innStays";
import { useBurgEditorState } from "@/extensions/hostUi";

/**
 * Read-only lodging ledger for the burg currently open in Edit Burg.
 * It deliberately reports physical facilities, not temporary occupancy or housing capacity.
 */
export const BurgEditorInnsTab: FC = () => {
  const { t } = useTranslation();
  const burgId = useBurgEditorState(state => state.burgData?.id);
  const [lodgingStyle, setLodgingStyleState] = useState<LodgingStyle>(getLodgingStyle);
  const facilities = burgId === undefined ? [] : getInnFacilitiesForBurg(burgId);
  const totals = getInnFacilityTotals(facilities);
  const temporaryLodgerPeople = burgId === undefined ? 0 : (getTemporaryLodgerPeopleByBurg().get(burgId) ?? 0);
  const stylePresentation = getLodgingStylePresentation(lodgingStyle);

  const handleLodgingStyleChange = (event: ChangeEvent<HTMLSelectElement>): void => {
    const style = event.target.value as LodgingStyle;
    setLodgingStyle(style);
    setLodgingStyleState(style);
  };

  if (!facilities.length) {
    return (
      <div id="burgInnsTab" role="status">
        {t("extensions.burgEditorInnsTab.noCommercialLodgingFacilities")}
        <LodgingStyleControl lodgingStyle={lodgingStyle} onChange={handleLodgingStyleChange} />
      </div>
    );
  }

  return (
    <div id="burgInnsTab">
      <p data-tip={t("extensions.burgEditorInnsTab.commercialShortStayLodging")}>
        {t("extensions.burgEditorInnsTab.lodgingFacilities")}
      </p>
      <LodgingStyleControl lodgingStyle={lodgingStyle} onChange={handleLodgingStyleChange} />
      <p data-tip={t("extensions.burgEditorInnsTab.theseVisualCuesCity")}>
        {t("extensions.burgEditorInnsTab.cityDetailCues")} {stylePresentation.description}
      </p>
      <div className="table" style={{ overflow: "auto" }}>
        <table id="burgInnsTable" className="fmg-table">
          <thead>
            <tr>
              <th scope="col">{t("extensions.burgEditorInnsTab.lodging")}</th>
              <th scope="col">{t("extensions.burgEditorInnsTab.cityDetail")}</th>
              <th scope="col" data-tip={t("extensions.burgEditorInnsTab.physicalInnBuildingsRepresented")}>
                {t("extensions.burgEditorInnsTab.buildings")}
              </th>
              <th scope="col">{t("extensions.burgEditorInnsTab.rooms")}</th>
              <th scope="col" data-tip={t("extensions.burgEditorInnsTab.privateRoomBedsPlus")}>
                {t("extensions.burgEditorInnsTab.beds")}
              </th>
              <th scope="col">{t("extensions.burgEditorInnsTab.stables")}</th>
            </tr>
          </thead>
          <tbody>
            {facilities.map(facility => (
              <tr key={facility.innClass}>
                <td>{getInnPresentation(facility.innClass, lodgingStyle).label}</td>
                <td>{getInnPresentation(facility.innClass, lodgingStyle).sceneCue}</td>
                <td>{facility.buildingCount}</td>
                <td>{facility.privateRooms}</td>
                <td>{facility.privateBeds + facility.sharedBeds}</td>
                <td>{facility.stableSpaces}</td>
              </tr>
            ))}
            <tr className="totalLine">
              <th scope="row">{t("common.total")}</th>
              <td>—</td>
              <td>{totals.buildingCount}</td>
              <td>{totals.privateRooms}</td>
              <td>{totals.beds}</td>
              <td>{totals.stableSpaces}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p>
        {t("extensions.burgEditorInnsTab.commonRoomSeats")} {totals.commonSeats}
        <br />
        {t("extensions.burgEditorInnsTab.temporaryBedsFree")} {getAvailableTemporaryInnBeds(burgId ?? 0)}
        {temporaryLodgerPeople > 0
          ? t("extensions.burgEditorInnsTab.temporaryLodgers", {
              temporaryLodgerPeople: Math.round(temporaryLodgerPeople)
            })
          : ""}
      </p>
    </div>
  );
};

type LodgingStyleControlProps = {
  lodgingStyle: LodgingStyle;
  onChange: (event: ChangeEvent<HTMLSelectElement>) => void;
};

const LodgingStyleControl: FC<LodgingStyleControlProps> = ({ lodgingStyle, onChange }) => {
  const { t } = useTranslation();
  return (
    <p>
      <label htmlFor="burgInnLodgingStyle" data-tip={t("extensions.burgEditorInnsTab.lodgingStyleTip")}>
        {t("extensions.burgEditorInnsTab.lodgingStyle")}
      </label>{" "}
      <select id="burgInnLodgingStyle" value={lodgingStyle} onChange={onChange}>
        {LODGING_STYLES.map(style => (
          <option key={style} value={style}>
            {getLodgingStylePresentation(style).label}
          </option>
        ))}
      </select>
    </p>
  );
};
