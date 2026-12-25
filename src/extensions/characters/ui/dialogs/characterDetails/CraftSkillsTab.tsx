import { useTranslation } from "react-i18next";
import type { Character } from "@/extensions/characters/characterTypes";
import {
  CRAFT_DOMAIN_ICONS,
  CRAFT_DOMAIN_TO_CATEGORY,
  CRAFT_SKILL_CATEGORIES,
  type CraftSkillCategory,
  getCraftSkillTierKey
} from "./craftSkillCatalog";
import { type CraftSkillSnapshot, getEconomyCraftSkills } from "./economyReadings";

/** Practical skills that Economy keeps, filtered by craft. */
export function CraftSkillsTab({
  character,
  craftCategory,
  onSelectCategory
}: {
  character: Character;
  craftCategory: CraftSkillCategory;
  onSelectCategory: (category: CraftSkillCategory) => void;
}) {
  const { t } = useTranslation();
  const craftSkills = getEconomyCraftSkills(character.i);
  const filteredCraftSkills = craftSkills.filter(skill => {
    if (craftCategory === "all") return true;
    return CRAFT_DOMAIN_TO_CATEGORY[skill.domain] === craftCategory;
  });

  return (
    <div>
      <p style={{ fontSize: "0.9em", marginTop: 0 }}>{t("characters.craftSkillsHint")}</p>

      {craftSkills.length ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem", marginBottom: "0.85rem" }}>
          {CRAFT_SKILL_CATEGORIES.map(category => {
            const count =
              category === "all"
                ? craftSkills.length
                : craftSkills.filter(s => CRAFT_DOMAIN_TO_CATEGORY[s.domain] === category).length;
            if (category !== "all" && count === 0) return null;
            const isActive = craftCategory === category;
            return (
              <button
                key={category}
                type="button"
                className={`options ${isActive ? "active" : ""}`}
                style={{
                  padding: "0.2rem 0.6rem",
                  fontSize: "0.82em",
                  borderRadius: "4px",
                  cursor: "pointer"
                }}
                onClick={() => onSelectCategory(category)}
              >
                {t(`characters.craftSkillCategoryNames.${category}`, { defaultValue: category })}
                <span style={{ marginLeft: "0.35rem", opacity: 0.75, fontSize: "0.85em" }}>({count})</span>
              </button>
            );
          })}
        </div>
      ) : null}

      {filteredCraftSkills.length ? (
        <table className="fmg-table character-details__table">
          <thead>
            <tr>
              <th style={{ minWidth: "130px" }}>{t("characters.craftSkillDiscipline")}</th>
              <th style={{ minWidth: "160px" }}>{t("characters.craftSkillProficiency")}</th>
              <th>{t("characters.craftSkillAptitude")}</th>
              <th>{t("characters.craftSkillTechniques")}</th>
              <th>{t("characters.craftSkillLastPracticed")}</th>
            </tr>
          </thead>
          <tbody>
            {filteredCraftSkills.map(skill => (
              <CraftSkillRow key={`${skill.characterId}-${skill.domain}`} skill={skill} />
            ))}
          </tbody>
        </table>
      ) : (
        <p>{t("characters.noCraftSkills")}</p>
      )}
    </div>
  );
}

function CraftSkillRow({ skill }: { skill: CraftSkillSnapshot }) {
  const { t } = useTranslation();
  const icon = CRAFT_DOMAIN_ICONS[skill.domain] ?? "🛠️";
  const tierKey = getCraftSkillTierKey(skill.proficiency);
  const techniques = skill.techniques.map(technique =>
    t(`characters.craftTechniqueNames.${technique}`, { defaultValue: technique })
  );
  const leads = (skill.reconstructionLeads ?? []).map(lead => {
    const technique = t(`characters.craftTechniqueNames.${lead.technique}`, {
      defaultValue: lead.technique
    });
    return t("characters.craftSkillReconstructionLead", {
      technique,
      progress: Math.round(lead.progress * 100)
    });
  });
  const allTechniques = [...techniques, ...leads];

  return (
    <tr>
      <td>
        <span style={{ marginRight: "0.4rem" }}>{icon}</span>
        <strong>{t(`characters.craftSkillDomainNames.${skill.domain}`, { defaultValue: skill.domain })}</strong>
      </td>
      <td>
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <span style={{ fontWeight: "bold", minWidth: "2.1em", textAlign: "right" }}>
            {Math.round(skill.proficiency)}
          </span>
          <div
            style={{
              flex: 1,
              height: "6px",
              backgroundColor: "rgba(128, 128, 128, 0.25)",
              borderRadius: "3px",
              overflow: "hidden",
              minWidth: "35px"
            }}
          >
            <div
              style={{
                width: `${Math.min(100, Math.max(0, skill.proficiency))}%`,
                height: "100%",
                backgroundColor:
                  skill.proficiency >= 80
                    ? "var(--gold-color, #e6b800)"
                    : skill.proficiency >= 50
                      ? "var(--accent-color, #4a90e2)"
                      : "var(--text-muted, #888)"
              }}
            />
          </div>
          <span
            style={{
              fontSize: "0.78em",
              color: "var(--text-muted, #777)",
              whiteSpace: "nowrap"
            }}
          >
            {t(`characters.craftSkillTierNames.${tierKey}`, { defaultValue: tierKey })}
          </span>
        </div>
      </td>
      <td>
        <span className={`aptitude-badge aptitude-badge--${skill.aptitude}`}>
          {t(`characters.craftSkillAptitudeNames.${skill.aptitude}`, {
            defaultValue: skill.aptitude
          })}
        </span>
      </td>
      <td>
        {allTechniques.length > 0 ? (
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.25rem" }}>
            {allTechniques.map(item => (
              <span
                key={`${skill.characterId}-${skill.domain}-${item}`}
                style={{
                  display: "inline-block",
                  padding: "0.1rem 0.35rem",
                  borderRadius: "3px",
                  fontSize: "0.85em",
                  backgroundColor:
                    item.includes("復元") || item.includes("reconstruction")
                      ? "rgba(220, 160, 20, 0.15)"
                      : "rgba(74, 144, 226, 0.12)",
                  border: "1px solid rgba(128, 128, 128, 0.2)"
                }}
              >
                {item}
              </span>
            ))}
          </div>
        ) : (
          <span style={{ color: "var(--text-muted, #888)", fontSize: "0.85em" }}>{t("characters.craftSkillNone")}</span>
        )}
      </td>
      <td>
        {skill.lastPracticedYear === undefined
          ? t("characters.notAvailable")
          : t("characters.craftSkillLastPracticedValue", { year: skill.lastPracticedYear })}
      </td>
    </tr>
  );
}
