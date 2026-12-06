import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearEconomyContext,
  initEconomyContext,
  setMarkets,
  setMineOperations,
  setMineralDeposits
} from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { Burg, ExtensionAPI, PackedGraph, State } from "@/extensions/hostTypes";
import type { NobleHolding } from "@/extensions/nobility/holdings/types";
import type { Market } from "./marketTypes";
import type { MineOperation, MineralDeposit } from "./mineralResources";
import {
  getDefaultTownRightOwner,
  getLordPurses,
  getMineOwner,
  getRightOwnerAccount,
  getTownRightAccount,
  setMineOwner
} from "./rightsOwnership";

const ledger: NobleHolding[] = [];
vi.mock("@/extensions/nobility/nobilityContext", () => ({ getHoldingsLedger: () => ledger }));
vi.mock("@/extensions/nobility/holdings/ledgerRefresh", () => ({ ensureHoldingsLedger: () => undefined }));

const holding = (id: number, holderKind: NobleHolding["holderKind"], shares: [number, number][]): NobleHolding => ({
  id,
  stateId: 1,
  dignity: holderKind === "character" ? "baron" : null,
  office: "none",
  tenure: holderKind === "crown" ? "demesne" : "fief",
  cellIds: [],
  shares: shares.map(([cellId, basisPoints]) => ({ cellId, basisPoints })),
  provinceIds: [],
  burgIds: [],
  knightFees: 0,
  holderKind,
  hereditary: true,
  frontier: false
});

describe("mine rights (docs/plan/lords-domain.md §4.3)", () => {
  let nextMarketId = 300;

  /** State 1 with capital burg 1 (cell 1) and burg 2 (cell 2); the mine lies in `mineCell`. */
  function setUp(state: Partial<State>, populations: [number, number], mineCell = 2): MineOperation {
    const market = { i: nextMarketId++, centerBurgId: 2, color: "#fff", goods: {} } as Market;
    worldContext.pack = {
      states: [{ i: 0 } as State, { i: 1, capital: 1, treasury: 0, name: "S", ...state } as State],
      burgs: [
        { i: 0 } as Burg,
        { i: 1, cell: 1, state: 1, population: populations[0], treasury: 0 } as unknown as Burg,
        { i: 2, cell: 2, state: 1, population: populations[1], treasury: 0 } as unknown as Burg
      ],
      cells: { i: [0, 1, 2, 3], state: [0, 1, 1, 1], burg: [0, 1, 2, 0], province: [0, 1, 1, 1] },
      provinces: [{ i: 0 }, { i: 1, state: 1, name: "P" }],
      characters: []
    } as unknown as PackedGraph;
    initEconomyContext({ worldContext, simulationContext: { extensions: {} } } as unknown as ExtensionAPI);
    setMarkets([market]);
    setMineralDeposits([{ i: 1, cell: mineCell } as MineralDeposit]);
    const operation = { i: 1, depositId: 1, burgId: 2, marketId: market.i } as MineOperation;
    setMineOperations([operation]);
    return operation;
  }

  afterEach(() => {
    ledger.length = 0;
    clearEconomyContext();
  });

  it("gives a monarchy's mine to the ruler when the capital is the larger town", () => {
    ledger.push(holding(1, "character", [[2, 6500]]));
    expect(getMineOwner(setUp({ form: "Monarchy" }, [10, 5]))).toEqual({ kind: "state", id: 1 });
  });

  it("gives it to the lord with the largest share of the cell when the mine's town outgrows the capital", () => {
    ledger.push(
      holding(1, "crown", [[2, 2000]]),
      holding(2, "character", [[2, 3000]]),
      holding(3, "character", [[2, 4500]])
    );
    const operation = setUp({ form: "Monarchy" }, [5, 10]);
    expect(getMineOwner(operation)).toEqual({ kind: "holding", id: 3 });
    // An undetailed lord is paid into its purse.
    getRightOwnerAccount(operation.owner!, 1)!.change(12);
    expect(getLordPurses()["holding:3"]).toBe(12);
  });

  it("compares the capital with the market's centre town when the mine's cell has no town", () => {
    ledger.push(holding(4, "character", [[3, 6500]]));
    expect(getMineOwner(setUp({ form: "Monarchy" }, [5, 10], 3))).toEqual({ kind: "holding", id: 4 });
  });

  it("passes over the crown's share for the largest other lord, and keeps land only the crown holds", () => {
    ledger.push(
      holding(1, "crown", [[2, 8000]]),
      holding(2, "character", [[2, 2000]]),
      holding(5, "crown", [[3, 10_000]])
    );
    expect(getMineOwner(setUp({ form: "Monarchy" }, [5, 10]))).toEqual({ kind: "holding", id: 2 });
    clearEconomyContext();
    expect(getMineOwner(setUp({ form: "Monarchy" }, [5, 10], 3))).toEqual({ kind: "state", id: 1 });
  });

  it("gives it to the province's lord in a state without a holding ledger", () => {
    const operation = setUp({ form: "Monarchy" }, [5, 10]);
    expect(getMineOwner(operation)).toEqual({ kind: "province", id: 1 });
    getRightOwnerAccount(operation.owner!, 1)!.change(7);
    expect(getLordPurses()["province:1"]).toBe(7);
  });

  it("gives a theocracy's mine to its church and a republic's to the town", () => {
    expect(getMineOwner(setUp({ form: "Theocracy" }, [5, 10]))).toEqual({ kind: "church", id: 1 });
    clearEconomyContext();
    expect(getMineOwner(setUp({ form: "Republic" }, [5, 10]))).toEqual({ kind: "burg", id: 2 });
  });

  it("lets the editor set an existing owner and refuses one outside the state", () => {
    setUp({ form: "Monarchy" }, [10, 5]);
    expect(setMineOwner(1, { kind: "burg", id: 2 })).toBe(true);
    expect(setMineOwner(1, { kind: "holding", id: 99 })).toBe(false);
  });
  it("gives a town's mills and market to the lord of its land, the capital's to the ruler", () => {
    ledger.push(
      holding(1, "crown", [
        [1, 2000],
        [2, 2000]
      ]),
      holding(2, "character", [
        [1, 6500],
        [2, 6500]
      ])
    );
    setUp({ form: "Monarchy" }, [10, 5]);
    expect(getDefaultTownRightOwner(1)).toEqual({ kind: "state", id: 1 });
    expect(getDefaultTownRightOwner(2)).toEqual({ kind: "holding", id: 2 });
    getTownRightAccount("mill", 2)!.change(3);
    expect(getLordPurses()["holding:2"]).toBe(3);
    clearEconomyContext();
    setUp({ form: "Republic" }, [10, 5]);
    expect(getDefaultTownRightOwner(2)).toEqual({ kind: "burg", id: 2 });
  });
});
