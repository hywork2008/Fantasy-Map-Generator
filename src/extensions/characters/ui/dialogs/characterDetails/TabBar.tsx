import { useTranslation } from "react-i18next";

export type CharacterDetailsTab =
  | "profile"
  | "skills"
  | "dnd5e"
  | "craftSkills"
  | "personality"
  | "loadout"
  | "inventory"
  | "backstory"
  | "relationships"
  | "stateAffinities";

const TABS: readonly CharacterDetailsTab[] = [
  "profile",
  "skills",
  "craftSkills",
  "personality",
  "loadout",
  "inventory",
  "backstory",
  "relationships",
  "stateAffinities"
];

/** The D&D 5e ability system has a single tab; `stateAffinities` is for rulers only. */
export function TabBar({
  activeTab,
  onSelect,
  hasDnd5e,
  hasStateAffinities
}: {
  activeTab: CharacterDetailsTab;
  onSelect: (tab: CharacterDetailsTab) => void;
  hasDnd5e: boolean;
  hasStateAffinities: boolean;
}) {
  const { t } = useTranslation();
  const tabs = hasDnd5e ? (["dnd5e"] as const) : TABS.filter(tab => tab !== "stateAffinities" || hasStateAffinities);
  return (
    <div className="tab" style={{ display: "flex", flexShrink: 0, marginTop: "10px" }}>
      {tabs.map(tab => (
        <button
          key={tab}
          type="button"
          className={`options ${activeTab === tab ? "active" : ""}`}
          onClick={() => onSelect(tab)}
        >
          {t(`characters.${tab}`)}
        </button>
      ))}
    </div>
  );
}
