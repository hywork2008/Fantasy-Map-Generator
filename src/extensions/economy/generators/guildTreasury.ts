import { getSimulationCharacters } from "@/extensions/characters/charactersContext";
import {
  ANNUAL_GATE,
  getGoods,
  getGuildKnowledgeStocks,
  getWorldContext,
  setGuildKnowledgeStocks,
  settleAnnualOnce
} from "@/extensions/economy/economyContext";
import type { Burg } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { getMarketSettings } from "@/simulation/marketSettings";
import { postBurgCash, postCharacterCash, postGuildCash, postMarketCash, postStateCash, setBurgCash } from "./accounts";
import { creditHouseholdWealth } from "./burgMarketLedgers";
import { backPayCycles, GUILD_MASTER_STIPEND } from "./characterStipends";
import { getEconomyStartProfile } from "./economyStartMode";
import type { CraftKnowledgeDomain, GuildKnowledgeStock } from "./guildKnowledgeTypes";
import { seedGuildMasterStartingAssets } from "./guildMasterAssets";
import { findMaster } from "./guildSuccession";
import { Markets } from "./markets-generator";
import { nominal } from "./moneyScale";
import { replaceStockRow } from "./stockMoves";

/**
 * Domain's most representative raw/base craft good, seeded into a brand-new guild's home Burg
 * market alongside the working-capital seed below (seedNewGuildWorkingCapital()) — so day-one
 * production isn't blocked on the ore/smelter chain warming up before this domain's finished goods
 * (and thus its guild's own margin income, GUILD_PROFIT_SHARE below) can flow at all. Scoped only to
 * domains guildSuccession.ts's SUCCESSION_DOMAINS actually creates masters for today — no
 * speculative data for domains that don't have guild characters yet.
 */
const NEW_GUILD_STARTER_MATERIAL: Readonly<Partial<Record<CraftKnowledgeDomain, string>>> = {
  metallurgy: "Bronze"
};

/** Units of starter material seeded per back-pay cycle — a kickstart, not a standing subsidy. */
const NEW_GUILD_MATERIAL_UNITS_PER_CYCLE = 1;

/**
 * Share of a craft-domain manufactured Good's after-tax sale revenue routed to that domain guild's
 * own treasury instead of burg.treasury (docs/plan/burg-treasury-equilibrium.md §3.1) — the
 * private-industry/public-city accounting split. Placeholder — not yet balance-tuned.
 */
export const GUILD_PROFIT_SHARE = 0.35;
/**
 * Share of a domain guild's own treasury trickled back to its Burg per production cycle while the
 * Burg is below its comfortable level (§3.2). Placeholder — not yet balance-tuned.
 */
export const GUILD_PAYOUT_RATE = 0.15;
/**
 * Share of a Market's own pooled treasury trickled to a below-comfortable member Burg per
 * production cycle, once that Burg's own domain guilds have nothing left to give (§3.2 fallback).
 * Most rural villages never have a GuildKnowledgeStock entry at all (one only exists for a Burg
 * with an active craft-domain master), so the guild-trickle loop below is a permanent no-op for
 * them — confirmed by a live 711-burg check (2026-08-13): 220 Burgs (31%) started with zero
 * product, and the zero-treasury count grew from 95 to 254 (13%→36%) over a single simulated
 * month, with genuinely resourceless Burgs having no recovery path whatsoever. The Market pool is
 * fed by every prosperous member Burg's own settleAnnual() surplus (MARKET_SHARE below), so
 * drawing from it here only redistributes wealth already inside the same trade territory — it
 * never creates money. Kept well below GUILD_PAYOUT_RATE because one Market pool serves every
 * member Burg at once, and agTech/industrialTech investment (agTechInvestment.ts) also depends on
 * this same balance.
 */
export const MARKET_POOR_RELIEF_RATE = 0.02;
/**
 * How many cycles' worth of a Burg's current net product (burg.product, i.e. the per-capita
 * "Wealth" figure denormalized back to an absolute amount) count as its comfortable working-capital
 * buffer. Resolves the design doc's open "快適水準" question by using product — a recent-earnings
 * figure — as the basis rather than population alone. Placeholder — not yet balance-tuned.
 */

/**
 * A Burg's comfortable working-capital level: profile-defined cycles of its current product,
 * floored by the profile's population-scaled initial working capital. A Burg with zero recent
 * product is therefore not treated as permanently "in surplus" the instant it holds any treasury —
 * it still gets a population-sized cushion to try to restart production with (docs/plan/
 * burg-treasury-equilibrium.md §3.3).
 */
export function getComfortableTreasuryLevel(burg: Burg): number {
  const profile = getEconomyStartProfile(getWorldContext().options);
  const populationFloor = (burg.population ?? 0) * profile.burgTreasuryPerPopulation;
  const productBased = (burg.product ?? 0) * profile.comfortableTreasuryMultiplier;
  return Math.max(populationFloor, productBased);
}

/** Weight of the latest month in a domain's smoothed craft margin (about half a year). */
const MARGIN_SMOOTHING = 1 / 6;

export class GuildTreasuryModule {
  /**
   * Credits a domain guild's private treasury at one Burg, creating its GuildKnowledgeStock entry
   * (stock=0) if this domain has never accumulated technique there yet — capital and technique
   * accumulate independently (§3.1).
   */
  creditGuildTreasury(burgId: number, domain: CraftKnowledgeDomain, amount: number, channel: string): void {
    if (!burgId || !(amount > 0)) return;

    const stocks = getGuildKnowledgeStocks();
    const entry = stocks.find(candidate => candidate.burgId === burgId && candidate.domain === domain);
    if (entry) {
      postGuildCash(entry, amount, channel);
      setGuildKnowledgeStocks(stocks);
      return;
    }

    const created: GuildKnowledgeStock = { burgId, domain, stock: 0, treasury: 0 };
    postGuildCash(created, amount, channel);
    setGuildKnowledgeStocks([...stocks, created]);
  }

  /**
   * One-time seed fired when guildSuccession.ts's createMaster() establishes a domain guild's
   * first Guild Master: credits a back-pay-equivalent working capital to the guild's own treasury
   * and, for domains with a known starter material, tops up the home Burg's market stock of it.
   *
   * Without this, a brand-new guild's only funding path is GUILD_PROFIT_SHARE off its own finished
   * goods actually clearing the market at a margin — which can stay permanently at 0 when the ore/
   * smelter (or equivalent) chain feeding those goods hasn't warmed up yet, leaving the master (and
   * any apprentice) unpaid indefinitely with no fallback, unlike a Province Lord who always draws
   * from their seated Burg. Fires once per master, not a recurring subsidy.
   */
  seedNewGuildWorkingCapital(burgId: number, domain: CraftKnowledgeDomain): void {
    const profile = getEconomyStartProfile(getWorldContext().options);
    // A guild master must always begin with both workshop working capital and a personal purse;
    // a custom start profile may reduce the multiplier but cannot reduce this bootstrap to zero.
    const cycles = Math.max(1, rn(backPayCycles() * profile.guildBootstrapMultiplier, 2));
    // A master seated on a running workshop needs no minted bootstrap: only the cash float from the
    // guild's own treasury below (docs/plan/guild-master-workshop.md).
    const workshop = getMarketSettings().guildMasterIncome === "workshop";
    if (!workshop) this.creditGuildTreasury(burgId, domain, nominal(GUILD_MASTER_STIPEND) * cycles, "guild.masterSeed");

    const guild = getGuildKnowledgeStocks().find(entry => entry.burgId === burgId && entry.domain === domain);
    const master = findMaster(getWorldContext().pack.characters ?? [], burgId, domain);
    if (guild && master && seedGuildMasterStartingAssets(master, guild) > 0) {
      setGuildKnowledgeStocks(getGuildKnowledgeStocks());
    }

    const materialName = NEW_GUILD_STARTER_MATERIAL[domain];
    if (!materialName || workshop) return;

    const burg = getWorldContext().pack.burgs[burgId] as Burg | undefined;
    if (!burg?.market) return;

    const market = Markets.get(burg.market);
    const good = getGoods().find(candidate => candidate.name === materialName);
    if (!market || !good) return;

    // Only raises stock, never lowers it — safe to call again if this Burg's guild ever loses its
    // master and later gets a new one, without clobbering any real stock accrued in between.
    const targetStock = rn(NEW_GUILD_MATERIAL_UNITS_PER_CYCLE * cycles, 2);
    const existing = market.goods[good.i];
    if (!existing || existing.stock < targetStock) {
      replaceStockRow(
        market.goods,
        good.i,
        { stock: targetStock, price: existing?.price ?? good.value },
        "guild.seedMaterial"
      );
    }
  }

  /**
   * Trickles money from a struggling Burg's own domain guilds back into burg.treasury, up to each
   * guild's own balance and the Burg's shortfall below its comfortable level — a recovery chance
   * for treasury=0 Burgs that isn't unlimited free money (§3.2). No-op once the Burg reaches its
   * comfortable level, or if none of its guilds have anything to give.
   */
  payoutStrugglingBurg(burg: Burg): void {
    if (!burg.i) return;

    let shortfall = getComfortableTreasuryLevel(burg) - (burg.treasury || 0);
    if (shortfall <= 0.01) return;

    const stocks = getGuildKnowledgeStocks();
    let changed = false;
    for (const entry of stocks) {
      if (shortfall <= 0.01) break;
      if (entry.burgId !== burg.i || !(entry.treasury > 0)) continue;

      const payout = rn(Math.min(entry.treasury * GUILD_PAYOUT_RATE, shortfall), 2);
      if (payout <= 0) continue;

      postGuildCash(entry, -payout, "guild.poorRelief");
      postBurgCash(burg, payout, "guild.poorRelief");
      shortfall -= payout;
      changed = true;
    }

    if (changed) setGuildKnowledgeStocks(stocks);

    // Fallback for Burgs with no craft guild at all, or one already drained dry: a small trickle
    // from the shared Market pool that every member Burg (including this one) helped fill.
    if (shortfall > 0.01 && burg.market) {
      const market = Markets.get(burg.market);
      const poolBalance = market?.marketTreasury?.balance ?? 0;
      if (market?.marketTreasury && poolBalance > 0) {
        const payout = rn(Math.min(poolBalance * MARKET_POOR_RELIEF_RATE, shortfall), 2);
        if (payout > 0) {
          postMarketCash(market.marketTreasury, -payout, "guild.poorRelief");
          postBurgCash(burg, payout, "guild.poorRelief");
        }
      }
    }
  }

  /**
   * Spends `guildSpendRate` of each of the Burg's guild treasuries above `guildReserveMonths` of a
   * Guild Master's stipend on
   * its town: the feasts, chapel lights, funerals, relief of poor masters and alms of the craft
   * fraternities, paid to the town's households (docs/plan/guild-spending.md). Returns the amount.
   */
  /** Adds a sale's craft margin to the domain's month at this Burg (docs/plan/guild-master-workshop.md). */
  recordWorkshopMargin(burgId: number, domain: CraftKnowledgeDomain, margin: number): void {
    if (!burgId || !(margin > 0)) return;
    const entry = getGuildKnowledgeStocks().find(
      candidate => candidate.burgId === burgId && candidate.domain === domain
    );
    if (entry) entry.workshopMargin = rn((entry.workshopMargin ?? 0) + margin, 4);
  }

  /**
   * Each month: smooths each domain's craft margin at the Burg, and with `guildMasterIncome`
   * workshop pays its master `guildMasterWorkshopShare` of the month's margin from the Burg's
   * treasury, where the sale revenue went. A medieval guild's warden lived on their own workshop;
   * the guild office paid at most an honorarium (docs/plan/guild-master-workshop.md).
   */
  settleWorkshopEarnings(burg: Burg): number {
    if (!burg.i) return 0;
    const settings = getMarketSettings();
    const workshop = settings.guildMasterIncome === "workshop";
    const characters = workshop ? getSimulationCharacters() : [];
    let paid = 0;
    for (const entry of getGuildKnowledgeStocks()) {
      if (entry.burgId !== burg.i) continue;
      const margin = entry.workshopMargin ?? 0;
      entry.workshopMargin = 0;
      entry.marginAverage = rn(
        entry.marginAverage === undefined
          ? margin
          : entry.marginAverage + (margin - entry.marginAverage) * MARGIN_SMOOTHING,
        4
      );
      if (!workshop || !(margin > 0)) continue;
      const master = findMaster(characters, burg.i, entry.domain);
      if (!master) continue;
      const amount = rn(Math.min(Math.max(0, burg.treasury || 0), margin * settings.guildMasterWorkshopShare), 2);
      if (!(amount > 0)) continue;
      postBurgCash(burg, -amount, "guild.masterWorkshop");
      postCharacterCash(master, amount, "guild.masterWorkshop");
      paid += amount;
    }
    return rn(paid, 2);
  }

  spendGuildSurplus(burg: Burg): number {
    const settings = getMarketSettings();
    if (!burg.i || settings.guildSurplusUse !== "spend" || !(settings.guildSpendRate > 0)) return 0;
    const reserve = nominal(GUILD_MASTER_STIPEND) * settings.guildReserveMonths;
    const stocks = getGuildKnowledgeStocks();
    let spent = 0;
    for (const entry of stocks) {
      if (entry.burgId !== burg.i || !(entry.treasury > reserve)) continue;
      const amount = rn((entry.treasury - reserve) * settings.guildSpendRate, 2);
      if (!(amount > 0)) continue;
      postGuildCash(entry, -amount, "guild.spend");
      creditHouseholdWealth(burg.i, amount, "guild.spend");
      spent += amount;
    }
    if (spent > 0) setGuildKnowledgeStocks(stocks);
    return rn(spent, 2);
  }

  /**
   * Annual: sweeps every Burg's treasury surplus above its comfortable level into its Market's
   * shared treasury and its State's treasury, so the surplus is consumed by existing systemic sinks
   * (ag/industrial tech investment, military upkeep, trade security, frontier expansion) instead of
   * accumulating without bound or requiring a new isolated sink (§3.3). Self-gates to once per
   * simulation year, same pattern as GuildKnowledge.settleAnnual(). With `townSurplusSweep`
   * monthly the sweep runs in settleMonthly() instead.
   */
  settleAnnual(): boolean {
    if (!settleAnnualOnce(ANNUAL_GATE.burgTreasury)) return false;
    if (getMarketSettings().townSurplusSweep === "annual") this.sweepSurplus();
    return true;
  }

  /**
   * Monthly, with `townSurplusSweep` monthly: the same sweep as settleAnnual(), run before the
   * market settles its consignments, so the market holds the towns' surplus within the month and
   * can pay what it owes the towns for their sold goods (docs/plan/town-purse-intra-month.md §6).
   */
  settleMonthly(): void {
    if (getMarketSettings().townSurplusSweep === "monthly") this.sweepSurplus();
  }

  private sweepSurplus(): void {
    const { burgs, states } = getWorldContext().pack;
    const profile = getEconomyStartProfile(getWorldContext().options);
    for (const burg of burgs) {
      if (!burg.i || burg.removed) continue;

      const comfortable = getComfortableTreasuryLevel(burg);
      const surplus = (burg.treasury || 0) - comfortable;
      if (surplus <= 0.01) continue;

      setBurgCash(burg, rn(comfortable, 2), "guild.surplusShare");
      const marketShare = rn(surplus * (1 - profile.stateRemittanceShare), 2);
      const stateShare = rn(surplus - marketShare, 2);

      const market = Markets.get(burg.market);
      if (market) {
        const treasury = market.marketTreasury ?? { balance: 0 };
        postMarketCash(treasury, marketShare, "guild.surplusShare");
        market.marketTreasury = treasury;
      } else {
        // No Market to receive it — keep it with the Burg rather than discard it.
        postBurgCash(burg, marketShare, "guild.surplusShare");
      }

      const state = burg.state ? states[burg.state] : undefined;
      if (state?.i) {
        postStateCash(state, stateShare, "guild.surplusShare");
      } else {
        // Neutral/unowned Burg has no State treasury to receive it — keep it with the Burg.
        postBurgCash(burg, stateShare, "guild.surplusShare");
      }
    }
  }
}

export const GuildTreasury = new GuildTreasuryModule();
