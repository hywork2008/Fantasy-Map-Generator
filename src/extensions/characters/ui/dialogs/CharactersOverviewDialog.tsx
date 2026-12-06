import type React from "react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
  getCharacters,
  getMapCulturesSet,
  getSelectedAbilityPreset,
  getWorldContext
} from "@/extensions/characters/charactersContext";
import { filterAndSortCharacters, isFantasyCulturesSet } from "@/extensions/characters/controllers/characters-overview";
import { getAbilityValue } from "@/extensions/characters/personFactory";
import { useCharactersUiState } from "@/extensions/characters/ui/charactersUiState";
import { OrganizationRosterPanel } from "@/extensions/characters/ui/components/OrganizationRosterPanel";
import { CharactersStatsTable } from "@/extensions/characters/ui/components/tables/CharactersStatsTable";
import { CharactersTable } from "@/extensions/characters/ui/components/tables/CharactersTable";
import {
  CHARACTER_OVERVIEW_ROLE_FILTERS,
  type CharacterOverviewRoleFilter,
  getCharacterOverviewRoleFilterLabel
} from "@/extensions/characters/utils/characterLabels";
import { closeDialog, Dialog, openDialog, useDialogState } from "@/extensions/hostUi";

export const CharactersOverviewDialog: React.FC = () => {
  const isOpen = useDialogState(state => state.openDialogs.has("charactersOverview"));
  const { t, i18n } = useTranslation();
  const culturesSet = getMapCulturesSet();
  const showRace = isFantasyCulturesSet(culturesSet);

  const {
    sortBy,
    sortOrder,
    searchText,
    filterStateId,
    filterRoleClass,
    activeTab,
    refreshToken,
    toggleSortBy,
    setSearchText,
    setFilterStateId,
    setFilterRoleClass,
    setActiveTab,
    openCharacterDetails
  } = useCharactersUiState();

  const worldContext = getWorldContext();
  const characters = getCharacters().filter(c => !c.dead);
  const states = worldContext.pack.states ?? [];
  const races = worldContext.pack.races ?? [];
  const cultures = worldContext.pack.cultures ?? [];
  const abilityPreset = getSelectedAbilityPreset();
  const showFamily = abilityPreset.id === "ck3e";

  const sortedStates = useMemo(() => {
    return states.filter(s => s.i && !s.removed).sort((a, b) => (a.name > b.name ? 1 : -1));
  }, [states]);

  // refreshToken is an intentional extra dep: characters/states mutate in place
  // (e.g. Advance Time aging), so their references alone won't trigger a recompute.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see comment above
  const filteredCharacters = useMemo(() => {
    return filterAndSortCharacters(characters, states, {
      searchText,
      filterStateId: filterStateId ?? -1,
      filterRoleClass,
      sortBy,
      sortOrder,
      races,
      cultures
    });
  }, [
    characters,
    states,
    races,
    cultures,
    searchText,
    filterStateId,
    filterRoleClass,
    sortBy,
    sortOrder,
    refreshToken,
    i18n.language
  ]);

  const handleCharacterClick = (characterId: number) => {
    openCharacterDetails(characterId);
    openDialog("characterDetails");
  };

  const handleDownloadCsv = () => {
    const headers = [
      "Name",
      "Title",
      "State",
      "Wealth",
      ...(showRace ? ["Race", "Arcane"] : []),
      ...(showFamily ? ["Marital Status", "Children"] : []),
      ...abilityPreset.stats.map(stat => stat.label)
    ];

    const escapeCsv = (val: unknown) => {
      if (val == null) return "";
      const str = String(val);
      if (str.includes(",") || str.includes('"') || str.includes("\n")) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    const rows = filteredCharacters.map(row => {
      const c = row.c;
      return [
        c.name,
        row.title,
        row.stateName,
        c.wealth ?? 0,
        ...(showRace ? [row.raceName, c.arcane ?? ""] : []),
        ...(showFamily ? [(c.family?.spouses ?? 0) > 0 ? "Married" : "Unmarried", c.family?.children ?? 0] : []),
        ...abilityPreset.stats.map(stat => getAbilityValue(c, stat.key) ?? stat.default)
      ]
        .map(escapeCsv)
        .join(",");
    });

    const csvContent = [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", "characters_stats.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <Dialog
      isOpen={isOpen}
      title={t("extensions.titles.charactersOverview")}
      onClose={() => closeDialog("charactersOverview")}
      className="fmg-dialog--table"
    >
      <div id="charactersOverviewContainer">
        <div className="tab" style={{ display: "flex", flexShrink: 0 }}>
          <button
            type="button"
            className={`options ${activeTab === "overview" ? "active" : ""}`}
            onClick={() => setActiveTab("overview")}
          >
            {t("extensions.charactersOverview.overview")}
          </button>
          <button
            type="button"
            className={`options ${activeTab === "stats" ? "active" : ""}`}
            onClick={() => setActiveTab("stats")}
          >
            {t("extensions.charactersOverview.stats")}
          </button>
          <button
            type="button"
            className={`options ${activeTab === "organizations" ? "active" : ""}`}
            onClick={() => setActiveTab("organizations")}
          >
            {t("roster.organizations")}
          </button>
        </div>

        {activeTab === "organizations" ? (
          <OrganizationRosterPanel />
        ) : activeTab === "overview" ? (
          <CharactersTable
            rows={filteredCharacters}
            sortBy={sortBy}
            sortOrder={sortOrder}
            showArcane={showRace}
            onSort={toggleSortBy}
            onCharacterClick={handleCharacterClick}
            showRace={showRace}
            showFamily={showFamily}
          />
        ) : (
          <CharactersStatsTable
            rows={filteredCharacters}
            sortBy={sortBy}
            sortOrder={sortOrder}
            onSort={toggleSortBy}
            onCharacterClick={handleCharacterClick}
            abilityPreset={abilityPreset}
          />
        )}

        <div
          id="charactersFilters"
          data-tip={t("extensions.charactersOverview.filterTip")}
          className="d-flex"
          style={{ padding: "5px", display: activeTab === "organizations" ? "none" : "flex" }}
        >
          <label htmlFor="charactersSearch" data-tip={t("extensions.charactersOverview.searchTip")}>
            {t("extensions.charactersOverview.search")}{" "}
            <input
              id="charactersSearch"
              type="search"
              value={searchText}
              onChange={e => setSearchText(e.target.value)}
            />
          </label>
          <label htmlFor="charactersFilterState" style={{ marginLeft: "10px" }}>
            {t("extensions.charactersOverview.state")}{" "}
            <select
              id="charactersFilterState"
              value={filterStateId ?? "-1"}
              onChange={e => setFilterStateId(+e.target.value)}
            >
              <option value="-1">{t("extensions.charactersOverview.all")}</option>
              <option value="0">{states[0]?.name ?? t("extensions.charactersOverview.neutral")}</option>
              {sortedStates.map(s => (
                <option key={s.i} value={s.i}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label
            htmlFor="charactersFilterRoleClass"
            style={{ marginLeft: "10px" }}
            data-tip={t("extensions.charactersOverview.titleRoleTip")}
          >
            {t("extensions.charactersOverview.titleRole")}{" "}
            <select
              id="charactersFilterRoleClass"
              value={filterRoleClass ?? ""}
              onChange={e => {
                const value = e.target.value;
                setFilterRoleClass(value ? (value as CharacterOverviewRoleFilter) : null);
              }}
            >
              <option value="">{t("extensions.charactersOverview.all")}</option>
              {CHARACTER_OVERVIEW_ROLE_FILTERS.map(roleFilter => (
                <option key={roleFilter} value={roleFilter}>
                  {getCharacterOverviewRoleFilterLabel(roleFilter)}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div
          id="charactersTotal"
          className="totalLine"
          style={{
            padding: "5px",
            display: activeTab === "organizations" ? "none" : "flex",
            justifyContent: "space-between",
            alignItems: "center"
          }}
        >
          <div data-tip={t("extensions.charactersOverview.countTip")}>
            {t("extensions.charactersOverview.count", {
              shown: filteredCharacters.length,
              total: characters.length
            })}
          </div>
          {activeTab === "stats" && (
            <button type="button" className="btn" onClick={handleDownloadCsv}>
              <span className="icon-download" style={{ marginRight: "4px" }} />
              {t("extensions.charactersOverview.exportCsv")}
            </button>
          )}
        </div>
      </div>
    </Dialog>
  );
};
