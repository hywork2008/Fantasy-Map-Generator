import { getSimulationCharacters as getCharacters } from "@/extensions/characters/charactersContext";
import type { Character } from "@/extensions/characters/characterTypes";
import { registerCharacterFinance } from "@/extensions/characters/financialLifecycle";
import { isReferenceEvaluation } from "@/extensions/characters/reference/evaluation";
import { readReference } from "@/extensions/characters/reference/model";
import { buildWorldRoster } from "@/extensions/characters/roster/build";
import { readRoster } from "@/extensions/characters/roster/runtime";
import type { PersonSlot, RosterRole, WorldRoster } from "@/extensions/characters/roster/types";
import {
  getApi,
  getBurgMarketLedgers,
  getGuildKnowledgeStocks,
  getMarkets,
  getSettlementRunMonth,
  getWorldContext,
  isEconomyContextReady
} from "@/extensions/economy/economyContext";
import { getMarketSettings } from "@/simulation/marketSettings";
import type { SimulationExtensionAPI } from "@/types/extension-api";
import {
  postPersonalCash,
  postPersonalPoolCash,
  setBurgCash,
  setDepartmentCash,
  setGuildCash,
  setMarketCash,
  setPersonalCash,
  setStateCash,
  setStatePurseCash,
  setUrbanHouseholdCash,
  writeBoundCharacterCash
} from "./accounts";
import { creditHouseholdWealth, debitHouseholdWealth, getHouseholdWealth } from "./burgMarketLedgers";
import {
  LIVING_COST_BY_TIER,
  type LifestyleTier,
  SURPLUS_WEALTH_SPEND_SHARE,
  WEALTH_UPKEEP_MAX_MULT,
  WEALTH_UPKEEP_RATE,
  wealthReserveYears
} from "./characterLivingCosts";
import { buyCharacterLuxuries, characterLuxuryBudget } from "./characterLuxuryPurchases";
import { isLuxuryValueDemandEnabled } from "./luxuryDemand";
import { nominal } from "./moneyScale";
import {
  createPersonalCashState,
  extractCash,
  minor,
  type PersonalCashAccount,
  type PersonalCashPool,
  type PersonalCashState,
  poolBalance,
  previewCash,
  rangeBalance,
  splitCashRange,
  transferPersonalCash,
  validatePersonalCash
} from "./personalCashLedger";
import {
  DEPARTMENT_BY_PRIMARY_SKILL,
  getCentralOfficePersonalStipend,
  getDepartmentBaselineAllocation,
  getFieldCommanderStipend,
  getRulerHouseholdStipend
} from "./treasuryAllocation";

export function readPersonalCash(): PersonalCashState | undefined {
  if (!isEconomyContextReady()) return undefined;
  return getApi().simulationContext?.extensions?.economy?.personalCash as PersonalCashState | undefined;
}
function ledger(): PersonalCashState {
  const extensions = getApi().simulationContext.extensions;
  extensions.economy ??= {};
  const existing = readPersonalCash();
  if (existing) return existing;
  const state = createPersonalCashState();
  extensions.economy.personalCash = state;
  return state;
}
const bindings = new WeakMap<Character, PersonalCashAccount>();
function bind(character: Character, account: PersonalCashAccount): void {
  character.cashAccountId = account.id;
  if (bindings.get(character) === account && Object.getOwnPropertyDescriptor(character, "wealth")?.get) return;
  Object.defineProperty(character, "wealth", {
    enumerable: true,
    configurable: true,
    get: () => account.balance / 100,
    set: (value: number) => {
      writeBoundCharacterCash(account, minor(value));
    }
  });
  bindings.set(character, account);
}
/**
 * Empties every personal cash account and role pool through the ledger and detaches each Character from its account,
 * leaving a plain `wealth` of 0 and no `cashAccountId`. The economy's initialization runs it before it empties the
 * slice that holds the accounts (economyInitialization.ts); initializeRosterCash opens them again afterwards.
 */
export function releaseAllPersonalCash(channel: string): void {
  const s = readPersonalCash();
  if (s) {
    for (const account of Object.values(s.accounts)) if (account.balance) setPersonalCash(account, 0, channel);
    for (const pool of Object.values(s.pools)) {
      const held = poolBalance(pool);
      if (held) postPersonalPoolCash(-held, channel);
    }
  }
  for (const character of getCharacters()) {
    if (!character.cashAccountId && !bindings.has(character)) continue;
    Object.defineProperty(character, "wealth", { value: 0, writable: true, enumerable: true, configurable: true });
    delete character.cashAccountId;
    bindings.delete(character);
  }
}
function accountForSlot(slot: PersonSlot): PersonalCashAccount {
  const s = ledger();
  const previous = Object.values(s.accounts).find(a => a.ownerSlotId === slot.id);
  if (previous) return previous;
  const pool = slot.roleId && s.pools[slot.roleId];
  // A successor's salary must not leave the original occupant on the abstract payroll.
  if (pool && slot.generation > 0 && slot.ordinal !== undefined) retireInitialOccupant(slot, pool);
  const initial = slot.generation === 0 && slot.ordinal !== undefined && pool && !pool.owners[String(slot.ordinal)];
  const id = `person:${slot.id}`;
  const org = readRoster()?.organizations.find(o => o.id === slot.organizationId);
  const account: PersonalCashAccount = {
    id,
    ownerSlotId: slot.id,
    characterId: slot.characterId,
    stateId: getWorldContext().pack.burgs[slot.location?.burgId ?? org?.burgId ?? 0]?.state ?? org?.stateId ?? 0,
    burgId: slot.location?.burgId ?? org?.burgId,
    balance: 0,
    status: slot.deathYear === undefined ? "active" : "estate",
    managed: true,
    initialized: true
  };
  s.accounts[id] = account;
  if (initial) {
    const cash = extractCash(pool, slot.ordinal!);
    postPersonalPoolCash(-cash, "personalCash.poolToAccount");
    postPersonalCash(account, cash, "personalCash.poolToAccount");
    pool.owners[String(slot.ordinal)] = id;
  }
  return account;
}
/** Preserve the predecessor's private cash separately from the successor's pay. */
function retireInitialOccupant(slot: PersonSlot, pool: PersonalCashPool): void {
  const ordinal = slot.ordinal!;
  if (pool.owners[String(ordinal)]) return;
  const original = readRoster()?.slots.find(
    p => p.roleId === slot.roleId && p.ordinal === ordinal && p.generation === 0
  );
  if (original) {
    const account = accountForSlot(original);
    if (!pool.owners[String(ordinal)]) {
      const cash = extractCash(pool, ordinal);
      postPersonalPoolCash(-cash, "personalCash.poolToAccount");
      postPersonalCash(account, cash, "personalCash.poolToAccount");
      pool.owners[String(ordinal)] = account.id;
    }
    return;
  }
  const s = ledger(),
    id = `cohort:${pool.roleId}:${ordinal}`;
  const cohort: PersonalCashAccount = {
    id,
    stateId: pool.stateId,
    burgId: pool.burgId,
    balance: 0,
    status: "estate",
    managed: true,
    initialized: true
  };
  s.accounts[id] = cohort;
  const cash = extractCash(pool, ordinal);
  postPersonalPoolCash(-cash, "personalCash.poolToAccount");
  postPersonalCash(cohort, cash, "personalCash.poolToAccount");
  pool.owners[String(ordinal)] = id;
}
export function synchronizePersonalCash(characters: Character[]): void {
  // Nothing to bind: no ledger either. A view reading an empty list (the Characters dialogs render before the
  // economy prepares) must not open it, or the world it saves depends on what was on screen
  // (docs/plan/dom-free-generation.md §9).
  if (!characters.length) return;
  const s = ledger();
  for (const c of characters) {
    let account = c.cashAccountId ? s.accounts[c.cashAccountId] : undefined;
    if (!account) {
      const id = `legacy:${s.nextLegacyId++}`;
      account = {
        id,
        ownerSlotId: c.rosterSlotId,
        characterId:
          c.rosterSlotId?.startsWith("master:") && !readRoster()?.slots.some(s => s.characterId === c.i)
            ? undefined
            : c.i,
        stateId: getWorldContext().pack.burgs[c.location ?? 0]?.state ?? c.state ?? 0,
        burgId: c.location,
        balance: 0,
        status: c.dead ? "estate" : "active",
        managed: false,
        initialized: true
      };
      s.accounts[id] = account;
      // The Character's own wealth field becomes this account (bind below replaces the field).
      postPersonalCash(account, minor(Math.max(0, c.wealth || 0)), "personalCash.legacyOpen");
    }
    account.ownerSlotId ??= c.rosterSlotId;
    if (c.dead && account.status === "active") account.status = "estate";
    bind(c, account);
  }
}
export function personalCashTotal(): number {
  const s = readPersonalCash();
  if (!s) return 0;
  return (
    (Object.values(s.accounts).reduce((sum, a) => sum + a.balance, 0) +
      Object.values(s.pools).reduce((sum, p) => sum + poolBalance(p), 0)) /
    100
  );
}
export function isManagedCash(character: Character): boolean {
  return !!(character.cashAccountId && readPersonalCash()?.accounts[character.cashAccountId]?.managed);
}
function tier(role: RosterRole): LifestyleTier {
  const p = role.purposes ?? [];
  if (p.includes("headOfState")) return "ruler";
  if (p.includes("centralExecutive") || p.includes("headOfGovernment")) return "centralOffice";
  if (p.includes("unitCommander")) return "fieldCommander";
  if (p.includes("secularLord") || p.includes("territorialAdministrator")) return "provinceLord";
  if (p.includes("guildHead")) return "guildMaster";
  if (p.includes("marketHead") || p.includes("companyHead")) return "marketManager";
  if (p.includes("marketMerchant")) return "marketRival";
  return "common";
}
/** Pure role-based target; no Character, title display or materialization order is consulted. */
export function personalRoleStipend(role: RosterRole, roster: WorldRoster): number {
  const org = roster.organizations.find(o => o.id === role.organizationId);
  const state = getWorldContext().pack.states[org?.stateId ?? 0];
  const income = state ? (state.pollTax || 0) * ((state.rural || 0) + (state.urban || 0)) : 0;
  const p = role.purposes ?? [];
  if (p.includes("headOfState") && state) return getRulerHouseholdStipend(state, income);
  if ((p.includes("centralExecutive") || p.includes("headOfGovernment")) && state) {
    const department = DEPARTMENT_BY_PRIMARY_SKILL[role.primarySkill];
    return getCentralOfficePersonalStipend(
      income * (department ? getDepartmentBaselineAllocation(state)[department] : 0)
    );
  }
  if (p.includes("unitCommander")) {
    const regiment = state?.military?.find(r => r.i === role.regimentId);
    return regiment ? getFieldCommanderStipend(regiment) : nominal(1.5);
  }
  if (p.includes("secularLord") || p.includes("territorialAdministrator")) return nominal(3);
  // With `guildMasterIncome` workshop a master lives on the workshop (guildTreasury.ts settleWorkshopEarnings).
  if (p.includes("guildHead")) return getMarketSettings().guildMasterIncome === "workshop" ? 0 : nominal(1.05);
  if (p.includes("marketHead") || p.includes("companyHead")) return nominal(2.1);
  if (p.includes("marketMerchant")) return nominal(0.9);
  // Unpaid offices have no stipend-based starting cash target.
  return 0;
}
export function initializeRosterCash(roster: WorldRoster): void {
  const current = ledger();
  if (readReference(getApi().simulationContext)) {
    synchronizePersonalCash(getCharacters());
    current.initialized = true;
    return;
  }
  if (current.initialized) {
    ensureCurrentPools(roster);
    return;
  }
  synchronizePersonalCash(getCharacters());
  const s = structuredClone(current);
  const funding: { burgId: number; amount: number; refund: number }[] = [];
  // Cash moved into existing accounts in the scratch copy, credited when the copy is committed.
  const credits = new Map<string, number>();
  const groups = new Map<number, RosterRole[]>();
  const orgs = new Map(roster.organizations.map(o => [o.id, o]));
  for (const role of roster.roles) {
    const org = orgs.get(role.organizationId);
    if (!org || org.archived || role.count < 1 || role.unresolved) continue;
    const burgId = org.burgId || getWorldContext().pack.states[org.stateId]?.capital;
    if (!burgId || !getWorldContext().pack.burgs.some(b => b?.i === burgId && !b.removed)) continue;
    const roles = groups.get(burgId) ?? [];
    roles.push(role);
    groups.set(burgId, roles);
  }
  for (const [burgId, roles] of groups) {
    // Stable rounding order; every paid office shares a shortage, rather than
    // letting the ruler consume the entire private household allocation first.
    roles.sort((a, b) => a.id.localeCompare(b.id));
    const desires = roles.map(role => minor(personalRoleStipend(role, roster) * 6) * role.count);
    const desired = desires.reduce((a, b) => a + b, 0);
    // Private cash remains private: no draw from the public treasury, no issuance.
    const available = minor(getHouseholdWealth(burgId));
    const budget = Math.min(desired, Math.floor(available / 4));
    const paid = budget;
    const payment = { burgId, amount: paid, refund: 0 };
    funding.push(payment);
    const allocations = new Map<string, number>();
    let prefix = 0;
    for (const [index, role] of roles.entries()) {
      const amount = desired
        ? Number((BigInt(paid) * BigInt(prefix + desires[index])) / BigInt(desired)) -
          Number((BigInt(paid) * BigInt(prefix)) / BigInt(desired))
        : 0;
      allocations.set(role.id, amount);
      prefix += desires[index];
    }
    for (const role of roles) {
      const amount = allocations.get(role.id) ?? 0;
      const org = orgs.get(role.organizationId)!;
      const pool: PersonalCashPool = {
        roleId: role.id,
        stateId: getWorldContext().pack.burgs[burgId]?.state ?? org.stateId,
        burgId,
        count: role.count,
        ranges: [{ start: 0, end: role.count, numerator: amount, denominator: role.count, offset: 0, delta: 0 }],
        owners: {}
      };
      s.pools[role.id] = pool;
      if (!s.preparedRoles.includes(role.id)) s.preparedRoles.push(role.id);
      // Migrated, already existing people keep their actual balance, including an intentional zero.
      for (const a of roster.appointments.filter(a => a.roleId === role.id && a.endYear === undefined)) {
        const slot = roster.slots.find(slot => slot.id === a.slotId);
        const account = Object.values(s.accounts).find(account => account.ownerSlotId === slot?.id);
        if (account && a.ordinal !== undefined) {
          const unused = extractCash(pool, a.ordinal);
          if (account.managed) credits.set(account.id, (credits.get(account.id) ?? 0) + unused);
          else payment.refund += unused;
          pool.owners[String(a.ordinal)] = account.id;
        }
      }
    }
  }
  s.initialized = true;
  validatePersonalCash(s);
  // All arithmetic, role validation and allocation has finished before touching a payer.
  const wallets = funding.map(payment => {
    const wallet = getBurgMarketLedgers().find(l => l.burgId === payment.burgId)!;
    const balance = minor(wallet.householdWealth ?? 0);
    if (balance < payment.amount) throw Error("Initial personal cash funding changed");
    return { wallet, balance: (balance - payment.amount + payment.refund) / 100 };
  });
  for (const { wallet, balance } of wallets) setUrbanHouseholdCash(wallet, balance, "personalCash.init");
  // Preserve account object identity: Character accessors may already be bound to it.
  for (const [id, account] of Object.entries(s.accounts)) Object.assign(current.accounts[id], account);
  for (const [id, cents] of credits) postPersonalCash(current.accounts[id], cents, "personalCash.init");
  const poolsBefore = Object.values(current.pools).reduce((sum, p) => sum + poolBalance(p), 0);
  current.pools = s.pools;
  postPersonalPoolCash(
    Object.values(current.pools).reduce((sum, p) => sum + poolBalance(p), 0) - poolsBefore,
    "personalCash.init"
  );
  current.preparedRoles = s.preparedRoles;
  current.initialized = true;
}
/** New institutions begin with zero cash; appointment is not retroactive issuance. */
function ensureCurrentPools(roster: WorldRoster): void {
  if (readReference(getApi().simulationContext)) return;
  const s = ledger();
  for (const role of roster.roles) {
    const org = roster.organizations.find(o => o.id === role.organizationId);
    if (!org || org.archived || role.count < 1 || role.unresolved || s.pools[role.id]) continue;
    const burgId = org.burgId || getWorldContext().pack.states[org.stateId]?.capital;
    s.pools[role.id] = {
      roleId: role.id,
      stateId: getWorldContext().pack.burgs[burgId ?? 0]?.state ?? org.stateId,
      burgId,
      count: role.count,
      ranges: [{ start: 0, end: role.count, numerator: 0, denominator: role.count, offset: 0, delta: 0 }],
      owners: {}
    };
    if (!s.preparedRoles.includes(role.id)) s.preparedRoles.push(role.id);
  }
}
/**
 * Pays `amount` (coin) into a State's custody account, where money with no household to receive it is held. The
 * account keeps whole cents: returns the coin credited.
 */
export function creditStateCustody(stateId: number, amount: number, channel: string): number {
  const cents = Math.round(amount * 100);
  if (cents <= 0) return 0;
  const s = ledger(),
    id = `custody:${stateId}`;
  s.accounts[id] ??= { id, stateId, balance: 0, status: "active", managed: false, initialized: true };
  postPersonalCash(s.accounts[id], cents, channel);
  return cents / 100;
}
/** Pays `amount` cents to the households of a town, or to the State's custody account when the town is gone. */
function receiveHousehold(amount: number, channel: string, burgId?: number, stateId = 0): void {
  if (amount <= 0) return;
  if (burgId && getWorldContext().pack.burgs.some(b => b?.i === burgId && !b.removed)) {
    creditHouseholdWealth(burgId, amount / 100, "personalCash.living");
    return;
  }
  const s = ledger(),
    id = `custody:${stateId}`;
  s.accounts[id] ??= { id, stateId, balance: 0, status: "active", managed: false, initialized: true };
  postPersonalCash(s.accounts[id], amount, channel);
}
/** Keep unknown heirs' estates intact. Known descendants can inherit without generating a Character. */
export function settlePersonalEstates(): void {
  const s = readPersonalCash(),
    roster = readRoster();
  if (!s || !roster) return;
  for (const account of Object.values(s.accounts)) {
    if (account.status !== "estate" || account.balance <= 0 || !account.ownerSlotId) continue;
    const childIds = roster.family.filter(f => f.parentId === account.ownerSlotId).map(f => f.childId);
    const children = roster.slots.filter(
      slot =>
        childIds.includes(slot.id) &&
        slot.deathYear === undefined &&
        !slot.removedFromWorld &&
        !slot.cancelledBirth &&
        slot.birthYear <= getApi().simulationContext.currentYear
    );
    if (!children.length) continue;
    const livingRecord = getCharacters().find(c => c.cashAccountId === account.id);
    if (livingRecord?.roles?.some(r => r.kind === "guildMaster" && r.endYear === undefined)) continue;
    const amount = account.balance;
    const distribution = children
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((child, index) => ({
        target: accountForSlot(child),
        share:
          Number((BigInt(amount) * BigInt(index + 1)) / BigInt(children.length)) -
          Number((BigInt(amount) * BigInt(index)) / BigInt(children.length))
      }));
    for (const { target, share } of distribution)
      if (target.id === account.id || !Number.isSafeInteger(target.balance + share))
        throw Error("Invalid estate distribution");
    // Commit the entire synchronous batch after validation. A zero source balance is the
    // replay guard; later receipts are a new batch, without an ever-growing receipt log.
    for (const { target, share } of distribution) postPersonalCash(target, share, "personalCash.estate");
    setPersonalCash(account, 0, "personalCash.estate");
    for (const key of Object.keys(s.transactions))
      if (key.startsWith(`estate:${account.id}:`)) delete s.transactions[key];
  }
}
/**
 * A dead owner's cash no living child has claimed in `estateClaimMonths` goes to the households of
 * the town they lived in: the funeral, the masses and alms, and the kin in town
 * (docs/plan/heirless-estates.md). Cohort accounts of retired first occupants are not a death and stay.
 */
export function settleHeirlessEstates(): void {
  const settings = getMarketSettings();
  const s = readPersonalCash();
  if (!s || settings.heirlessEstate !== "town") return;
  const dead = new Set(
    getCharacters()
      .filter(c => c.dead && c.cashAccountId)
      .map(c => c.cashAccountId!)
  );
  const slots = new Map((readRoster()?.slots ?? []).map(slot => [slot.id, slot]));
  for (const account of Object.values(s.accounts)) {
    if (account.balance <= 0 || account.status === "cancelled") continue;
    const ownerDead =
      dead.has(account.id) ||
      (account.ownerSlotId !== undefined && slots.get(account.ownerSlotId)?.deathYear !== undefined);
    if (!ownerDead) continue;
    account.estateMonths = (account.estateMonths ?? 0) + 1;
    if (account.estateMonths < settings.estateClaimMonths) continue;
    const amount = account.balance;
    setPersonalCash(account, 0, "personalCash.heirless");
    receiveHousehold(amount, "personalCash.heirless", account.burgId, account.stateId);
  }
}
function spendingForCash(tierName: LifestyleTier, balance: number) {
  const wealth = balance / 100,
    base = nominal(LIVING_COST_BY_TIER[tierName]);
  const lifestyle = minor(base + Math.min(wealth * WEALTH_UPKEEP_RATE, base * WEALTH_UPKEEP_MAX_MULT)) / 100;
  const surplus =
    Math.max(0, wealth - lifestyle - lifestyle * 12 * wealthReserveYears(tierName)) * SURPLUS_WEALTH_SPEND_SHARE;
  return { lifestyle, surplus, paid: Math.min(balance, minor(lifestyle + surplus)) };
}
/** Financial cadence is independent of memo/AI mode and runs once per production month. */
export function settleRosterCash(): void {
  const s = readPersonalCash(),
    roster = readRoster();
  if (!s?.initialized || !roster) return;
  getCharacters();
  const { year, month } = getSettlementRunMonth(),
    key = `${year}:${month}`;
  if (s.lastCycle === key) return;
  s.lastCycle = key;
  // Regiments and towns change while the world runs, and a load rebuilds the roster from them; the
  // month rebuilds it too, or a saved and reloaded world pays a different payroll.
  buildWorldRoster();
  ensureCurrentPools(roster);
  // Resolve retired cohorts before inheritance, independently of detail generation timing.
  for (const appointment of roster.appointments) {
    if (appointment.endYear !== undefined) continue;
    const slot = roster.slots.find(p => p.id === appointment.slotId);
    const pool = s.pools[appointment.roleId];
    if (pool && slot && slot.generation > 0 && slot.ordinal !== undefined) {
      retireInitialOccupant(slot, pool);
      accountForSlot(slot);
    }
  }
  settlePersonalEstates();
  settleHeirlessEstates();
  for (const pool of Object.values(s.pools)) {
    const role = roster.roles.find(r => r.id === pool.roleId),
      org = roster.organizations.find(o => o.id === role?.organizationId);
    if (!role || !org || org.archived) continue;
    const wage = minor(personalRoleStipend(role, roster));
    splitCashRange(pool, role.count);
    const count = pool.ranges.filter(r => r.end <= role.count).reduce((n, r) => n + r.end - r.start, 0);
    const active = Object.values(s.accounts).filter(
      a =>
        a.managed &&
        a.status === "active" &&
        a.ownerSlotId &&
        roster.appointments.some(
          p =>
            p.roleId === role.id &&
            (p.ordinal ?? 0) < role.count &&
            p.slotId === a.ownerSlotId &&
            p.endYear === undefined
        )
    );
    const total = count + active.length;
    if (!total && !pool.ranges.length) continue;
    const candidateState = getWorldContext().pack.states[org.stateId];
    const state = candidateState && !candidateState.removed ? candidateState : undefined;
    const department = DEPARTMENT_BY_PRIMARY_SKILL[role.primarySkill];
    const market = getMarkets().find(m => m.i === role.characterRole?.entityId);
    const guild = getGuildKnowledgeStocks().find(
      g => g.burgId === pool.burgId && g.domain === role.characterRole?.domain
    );
    let source: { get: () => number; set: (value: number) => void } | undefined;
    if (role.purposes?.includes("headOfState") && state)
      source = {
        get: () => state.householdPurse || 0,
        set: value => {
          setStatePurseCash(state, value, "personalCash.statePurse");
        }
      };
    else if (role.purposes?.some(p => p === "centralExecutive" || p === "headOfGovernment") && state && department)
      source = {
        get: () => state.departmentBalances?.[department] || 0,
        set: value => {
          if (state.departmentBalances)
            setDepartmentCash(state.departmentBalances, department, value, "personalCash.departmentPurse");
        }
      };
    else if (role.purposes?.includes("unitCommander") && state)
      source = {
        get: () => Math.max(0, state.departmentBalances?.marshalcy || 0) + Math.max(0, state.treasury || 0),
        set: value => {
          const marshal = Math.max(0, state.departmentBalances?.marshalcy || 0),
            treasury = Math.max(0, state.treasury || 0);
          const paid = minor(marshal + treasury) - minor(value),
            first = Math.min(minor(marshal), paid);
          if (state.departmentBalances)
            setDepartmentCash(
              state.departmentBalances,
              "marshalcy",
              (minor(marshal) - first) / 100,
              "personalCash.statePurse"
            );
          setStateCash(state, (minor(treasury) - (paid - first)) / 100, "personalCash.statePurse");
        }
      };
    else if (role.purposes?.includes("guildHead") && guild)
      source = {
        get: () => guild.treasury || 0,
        set: value => {
          setGuildCash(guild, value, "personalCash.guildPurse");
        }
      };
    else if (role.purposes?.some(p => p === "marketHead" || p === "marketMerchant") && market?.marketTreasury)
      source = {
        get: () => market.marketTreasury!.balance || 0,
        set: value => {
          setMarketCash(market.marketTreasury!, value, "personalCash.marketPurse");
        }
      };
    else if (pool.burgId) {
      const burg = getWorldContext().pack.burgs[pool.burgId];
      if (burg)
        source = {
          get: () => burg.treasury || 0,
          set: value => {
            setBurgCash(burg, value, "personalCash.burgPurse");
          }
        };
    }
    // Equal funded per-person pay; undistributed cents stay with the payer.
    const funded = source ? Math.min(wage, Math.floor(minor(Math.max(0, source.get())) / Math.max(1, total))) : 0;
    if (source && funded) source.set((minor(source.get()) - funded * total) / 100);
    for (const range of pool.ranges)
      if (range.end <= role.count) {
        range.delta += funded;
        postPersonalPoolCash(funded * (range.end - range.start), "personalCash.wage");
      }
    for (const account of active) postPersonalCash(account, funded, "personalCash.wage");
    for (const range of pool.ranges) {
      const before = rangeBalance(range),
        low = Math.floor(range.numerator / range.denominator) + range.delta;
      const currentTier = range.end <= role.count ? tier(role) : "common";
      const lowAfter = low - spendingForCash(currentTier, low).paid,
        highAfter = low + 1 - spendingForCash(currentTier, low + 1).paid;
      range.numerator = highAfter === lowAfter ? 0 : range.numerator % range.denominator;
      range.delta = lowAfter;
      postPersonalPoolCash(rangeBalance(range) - before, "personalCash.living");
      receiveHousehold(before - rangeBalance(range), "personalCash.living", pool.burgId, pool.stateId);
    }
    // Lifestyle is charged once per person, below, even if they hold several offices.
  }
  for (const account of Object.values(s.accounts)) {
    if (!account.managed || account.status !== "active" || !account.ownerSlotId) continue;
    const roles = roster.appointments
      .filter(a => a.slotId === account.ownerSlotId && a.endYear === undefined)
      .flatMap(a => roster.roles.filter(r => r.id === a.roleId));
    const best = roles.reduce<LifestyleTier>(
      (best, role) => (LIVING_COST_BY_TIER[tier(role)] > LIVING_COST_BY_TIER[best] ? tier(role) : best),
      "common"
    );
    const spending = spendingForCash(best, account.balance);
    postPersonalCash(account, -spending.paid, "personalCash.living");
    const person = getCharacters().find(c => c.cashAccountId === account.id && !c.dead);
    const luxury =
      person && isLuxuryValueDemandEnabled()
        ? minor(
            buyCharacterLuxuries(
              person,
              best,
              Math.min(spending.paid / 100, characterLuxuryBudget(best, spending.lifestyle, spending.surplus)),
              spending.lifestyle
            )
          )
        : 0;
    receiveHousehold(spending.paid - luxury, "personalCash.living", account.burgId, account.stateId);
  }
}
function removeCharacter(character: Character): void {
  synchronizePersonalCash([character]);
  const account = ledger().accounts[character.cashAccountId!];
  account.characterId = undefined;
  const slot = readRoster()?.slots.find(p => p.id === character.rosterSlotId);
  if (slot) {
    slot.characterId = undefined;
    slot.retainedCharacterId = character.i;
  }
  // The cash owner survives detail pruning. Estates remain countable even without a Character.
  if (character.dead) account.status = "estate";
}
function cancelPerson(slot: PersonSlot, recipientSlotId?: string): void {
  const account = accountForSlot(slot),
    s = ledger();
  if (account.status === "cancelled") return;
  if (recipientSlotId) {
    const target = readRoster()?.slots.find(p => p.id === recipientSlotId);
    if (
      !target ||
      target.id === slot.id ||
      target.removedFromWorld ||
      target.deathYear !== undefined ||
      target.birthYear > getApi().simulationContext.currentYear
    )
      throw Error("Invalid cash recipient");
    transferPersonalCash(s, `cancel:${slot.id}`, account, accountForSlot(target), account.balance);
  } else {
    receiveHousehold(account.balance, "personalCash.cancel", account.burgId, account.stateId);
    setPersonalCash(account, 0, "personalCash.cancel");
  }
  account.status = "cancelled";
}
export function previewLegacyCashCorrection() {
  const s = readPersonalCash(),
    roster = readRoster();
  const rows: { id: string; burgId: number; amount: number }[] = [];
  const groups = new Map<number, { id: string; target: number }[]>();
  for (const account of Object.values(s?.accounts ?? {})) {
    if (
      account.balance !== 0 ||
      account.status !== "active" ||
      account.fundingCorrected ||
      !account.ownerSlotId ||
      !account.burgId
    )
      continue;
    const slot = roster?.slots.find(slot => slot.id === account.ownerSlotId);
    if (!slot || slot.removedFromWorld || slot.deathYear !== undefined) continue;
    const roles = roster!.appointments
      .filter(a => a.slotId === slot.id && a.endYear === undefined)
      .flatMap(a => roster!.roles.filter(r => r.id === a.roleId));
    const target = Math.max(0, ...roles.map(role => minor(personalRoleStipend(role, roster!) * 6)));
    if (!target) continue;
    const group = groups.get(account.burgId) ?? [];
    group.push({ id: account.id, target });
    groups.set(account.burgId, group);
  }
  for (const [burgId, entries] of groups) {
    const available = minor(Math.max(0, getBurgMarketLedgers().find(l => l.burgId === burgId)?.householdWealth ?? 0));
    const wanted = entries.reduce((sum, e) => sum + e.target, 0),
      budget = Math.min(wanted, Math.floor(available / 4));
    let prefix = 0;
    for (const entry of entries.sort((a, b) => a.id.localeCompare(b.id))) {
      const amount =
        Number((BigInt(budget) * BigInt(prefix + entry.target)) / BigInt(wanted)) -
        Number((BigInt(budget) * BigInt(prefix)) / BigInt(wanted));
      prefix += entry.target;
      if (amount > 0) rows.push({ id: entry.id, burgId, amount });
    }
  }
  return { count: rows.length, amount: rows.reduce((sum, r) => sum + r.amount, 0) / 100, token: JSON.stringify(rows) };
}
export function applyLegacyCashCorrection(token: string): void {
  getCharacters();
  const preview = previewLegacyCashCorrection();
  if (preview.token !== token) throw Error("Correction preview changed. Review current balances again.");
  const rows = JSON.parse(token) as { id: string; burgId: number; amount: number }[];
  for (const row of rows) {
    const paid = minor(debitHouseholdWealth(row.burgId, row.amount / 100, "personalCash.legacyCorrection"));
    if (paid !== row.amount) throw Error("Correction funding changed");
    const account = ledger().accounts[row.id];
    postPersonalCash(account, paid, "personalCash.legacyCorrection");
    account.fundingCorrected = true;
  }
}
export function registerPersonalCash(api: SimulationExtensionAPI): () => void {
  if (isReferenceEvaluation()) return () => {};
  const unregister = registerCharacterFinance({
    synchronize: characters => {
      if (isEconomyContextReady()) synchronizePersonalCash(characters);
    },
    materialize: (character, slot) => {
      if (!api.isExtensionEnabled("economy")) return;
      const account = accountForSlot(slot);
      account.characterId = character.i;
      bind(character, account);
    },
    rosterReady: roster => {
      if (readPersonalCash()?.initialized) ensureCurrentPools(roster);
    },
    canRemove: character => {
      const retained = readRoster()?.slots.find(s => s.id === character.rosterSlotId)?.retainedAssets;
      if (character.roles?.some(r => r.endYear === undefined)) return false;
      const retainedMatches =
        retained &&
        JSON.stringify(retained) ===
          JSON.stringify({ inventory: character.inventory, loadout: character.loadout, kit: character.kit });
      return (
        !!retainedMatches ||
        (!Object.values(character.inventory ?? {}).some(n => n > 0) &&
          !Object.values(character.kit ?? {}).some(n => n > 0) &&
          !character.loadout)
      );
    },
    describe: slot => {
      const s = readPersonalCash();
      if (!s) return undefined;
      const account = slot && Object.values(s.accounts).find(a => a.ownerSlotId === slot.id);
      return {
        total: personalCashTotal(),
        abstract: Object.values(s.pools).reduce((sum, p) => sum + poolBalance(p), 0) / 100,
        estates:
          Object.values(s.accounts)
            .filter(a => a.status === "estate")
            .reduce((sum, a) => sum + a.balance, 0) / 100,
        balance: account
          ? account.balance / 100
          : slot?.roleId && slot.generation === 0 && slot.ordinal !== undefined && s.pools[slot.roleId]
            ? previewCash(s.pools[slot.roleId], slot.ordinal) / 100
            : undefined
      };
    },
    previewCorrection: previewLegacyCashCorrection,
    applyCorrection: applyLegacyCashCorrection,
    remove: removeCharacter,
    cancel: cancelPerson
  });
  const onLoaded = () => {
    if (api.isExtensionEnabled("economy") && api.isExtensionEnabled("characters"))
      initializeRosterCash(buildWorldRoster());
  };
  api.events.addEventListener("fmg:world-loaded", onLoaded);
  const unregisterTask = api.registerMapReadyTask({
    id: "economy.personalCash",
    label: "Preparing personal assets",
    dependsOn: ["economy.initialization", "nobility.initialization", "characters.roster"],
    run: context => {
      if (context.isCurrent() && api.isExtensionEnabled("economy") && api.isExtensionEnabled("characters"))
        initializeRosterCash(buildWorldRoster());
    }
  });
  return () => {
    api.events.removeEventListener("fmg:world-loaded", onLoaded);
    unregisterTask();
    unregister();
  };
}

export function preserveGuildPrivateEstate(character: Character, amount: number): void {
  const s = readPersonalCash();
  if (!s || !(amount > 0)) return;
  synchronizePersonalCash([character]);
  const old = s.accounts[character.cashAccountId!],
    id = `heirs:${old.id}`;
  s.accounts[id] ??= {
    id,
    ownerSlotId: old.ownerSlotId,
    stateId: old.stateId,
    burgId: old.burgId,
    balance: 0,
    status: "estate",
    managed: false,
    initialized: true
  };
  postPersonalCash(s.accounts[id], minor(amount), "personalCash.guildEstate");
}
