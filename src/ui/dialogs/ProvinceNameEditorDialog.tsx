import type React from "react";
import { useTranslation } from "react-i18next";
import { provincesEditorActions } from "@/controllers/provinces-editor";
import { useProvincesEditorState } from "@/store/provincesEditorState";
import { IconButton } from "@/ui/components/IconButton";
import { Dialog } from "./Dialog";
import { useDialogStoreEntry } from "./useDialogStoreEntry";

export const ProvinceNameEditorDialog: React.FC = () => {
  const { t } = useTranslation();
  const nameEditor = useProvincesEditorState(state => state.nameEditor);
  useDialogStoreEntry("provinceNameEditor", !!nameEditor, provincesEditorActions.nameEditorClose);

  if (!nameEditor) return null;

  const { shortName, formName, fullName, isCustomFormMode, customFormInput, cultureName } = nameEditor;

  return (
    <Dialog
      isOpen={true}
      title={t("dialogs.titles.provinceNameEditor")}
      onClose={provincesEditorActions.nameEditorClose}
      buttons={[
        { label: t("common.apply"), onClick: provincesEditorActions.nameEditorApply },
        { label: t("common.cancel"), onClick: provincesEditorActions.nameEditorClose }
      ]}
    >
      <div id="provinceNameEditorContainer">
        <div>
          <div className="label">ID:</div>
          <span id="provinceNameEditorId">{nameEditor.provinceId}</span>
        </div>
        <div>
          <div data-tip={t("dialogs.provinceNameEditor.provinceShortName")} className="label">
            {t("dialogs.provinceNameEditor.shortName")}
          </div>
          <input
            data-tip={t("dialogs.provinceNameEditor.typeChangeShortName")}
            autoCorrect="off"
            spellCheck={false}
            value={shortName}
            onChange={e => provincesEditorActions.nameEditorUpdate({ shortName: e.target.value })}
          />
          <span data-tip={t("dialogs.provinceNameEditor.speakNameChangeVoice")} className="speaker">
            🔊
          </span>
          <IconButton
            data-tip={t("dialogs.provinceNameEditor.generateCultureSpecificName")}
            className="icon-book pointer"
            onClick={provincesEditorActions.nameEditorGenerateShortCulture}
          />
          <IconButton
            data-tip={t("dialogs.provinceNameEditor.generateRandomName")}
            className="icon-globe pointer"
            onClick={provincesEditorActions.nameEditorGenerateShortRandom}
          />
        </div>

        <div data-tip={t("dialogs.provinceNameEditor.selectFormName")}>
          <div data-tip={t("dialogs.provinceNameEditor.provinceFormName")} className="label">
            {t("dialogs.provinceNameEditor.formName")}
          </div>
          {isCustomFormMode ? (
            <input
              placeholder={t("dialogs.provinceNameEditor.typeFormName")}
              data-tip={t("dialogs.provinceNameEditor.enterCustomFormName")}
              value={customFormInput}
              onChange={e => provincesEditorActions.nameEditorUpdate({ customFormInput: e.target.value })}
            />
          ) : (
            <select
              className="d-inline-block"
              value={formName}
              onChange={e => provincesEditorActions.nameEditorUpdate({ formName: e.target.value })}
            >
              <option value="">{t("dialogs.provinceNameEditor.blank")}</option>
              <option value="Area">{t("formNames.province.area")}</option>
              <option value="Autonomy">{t("formNames.province.autonomy")}</option>
              <option value="Barony">{t("formNames.province.barony")}</option>
              <option value="Canton">{t("formNames.province.canton")}</option>
              <option value="Captaincy">{t("formNames.province.captaincy")}</option>
              <option value="Chiefdom">{t("formNames.province.chiefdom")}</option>
              <option value="Clan">{t("formNames.province.clan")}</option>
              <option value="Colony">{t("formNames.province.colony")}</option>
              <option value="Council">{t("formNames.province.council")}</option>
              <option value="County">{t("formNames.province.county")}</option>
              <option value="Deanery">{t("formNames.province.deanery")}</option>
              <option value="Department">{t("formNames.province.department")}</option>
              <option value="Dependency">{t("formNames.province.dependency")}</option>
              <option value="Diaconate">{t("formNames.province.diaconate")}</option>
              <option value="District">{t("formNames.province.district")}</option>
              <option value="Earldom">{t("formNames.province.earldom")}</option>
              <option value="Governorate">{t("formNames.province.governorate")}</option>
              <option value="Island">{t("formNames.province.island")}</option>
              <option value="Islands">{t("formNames.province.islands")}</option>
              <option value="Land">{t("formNames.province.land")}</option>
              <option value="Landgrave">{t("formNames.province.landgrave")}</option>
              <option value="Mandate">{t("formNames.province.mandate")}</option>
              <option value="Margrave">{t("formNames.province.margrave")}</option>
              <option value="Municipality">{t("formNames.province.municipality")}</option>
              <option value="Occupation zone">{t("formNames.province.occupationZone")}</option>
              <option value="Parish">{t("formNames.province.parish")}</option>
              <option value="Prefecture">{t("formNames.province.prefecture")}</option>
              <option value="Province">{t("formNames.province.province")}</option>
              <option value="Region">{t("formNames.province.region")}</option>
              <option value="Republic">{t("formNames.province.republic")}</option>
              <option value="Reservation">{t("formNames.province.reservation")}</option>
              <option value="Seneschalty">{t("formNames.province.seneschalty")}</option>
              <option value="Shire">{t("formNames.province.shire")}</option>
              <option value="State">{t("formNames.province.state")}</option>
              <option value="Territory">{t("formNames.province.territory")}</option>
              <option value="Tribe">{t("formNames.province.tribe")}</option>
            </select>
          )}
          <IconButton
            data-tip={t("dialogs.provinceNameEditor.clickAddCustomProvince")}
            className="icon-plus pointer"
            onClick={() => {
              if (isCustomFormMode) {
                if (customFormInput) provincesEditorActions.nameEditorUpdate({ formName: customFormInput });
                provincesEditorActions.nameEditorUpdate({ isCustomFormMode: false });
              } else {
                provincesEditorActions.nameEditorUpdate({ isCustomFormMode: true });
              }
            }}
          />
        </div>

        <div>
          <div data-tip={t("dialogs.provinceNameEditor.provinceFullName")} className="label">
            {t("dialogs.provinceNameEditor.fullName")}
          </div>
          <input
            data-tip={t("dialogs.provinceNameEditor.typeChangeFullName")}
            autoCorrect="off"
            spellCheck={false}
            value={fullName}
            onChange={e => provincesEditorActions.nameEditorUpdate({ fullName: e.target.value })}
          />
          <span data-tip={t("dialogs.provinceNameEditor.speakNameChangeVoice")} className="speaker">
            🔊
          </span>
          <IconButton
            data-tip={t("dialogs.provinceNameEditor.clickReGenerateFull")}
            className="icon-arrows-cw pointer"
            onClick={provincesEditorActions.nameEditorRegenerateFullName}
          />
        </div>

        <div data-tip={t("dialogs.provinceNameEditor.dominantCultureProvinceDefines")}>
          {t("dialogs.provinceNameEditor.dominantCulture")}
          <span>{cultureName}</span>
        </div>
      </div>
    </Dialog>
  );
};
