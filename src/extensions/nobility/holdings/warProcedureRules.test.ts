import { describe, expect, it } from "vitest";
import { evaluateWarActionLegality, getWarProcedureRule } from "./warProcedureRules";

describe("warProcedureRules (Phase 5)", () => {
  it("resolves German Fehde notice and late-medieval Ewiger Landfriede transition", () => {
    const highMed = getWarProcedureRule(
      { form: "Monarchy", formName: "Kingdom", culture: 1 },
      { dignity: "count", office: "none", holderKind: "character" },
      "highMedieval",
      0
    );
    expect(highMed.regime).toBe("germanImmediate");
    expect(highMed.formalDomesticPermission).toBe("legal_with_notice");
    expect(highMed.noticeDays).toBe(3);

    const lateMed = getWarProcedureRule(
      { form: "Monarchy", formName: "Kingdom", culture: 1 },
      { dignity: "count", office: "none", holderKind: "character" },
      "lateMedieval",
      0
    );
    expect(lateMed.formalDomesticPermission).toBe("forbidden_by_law");
    expect(lateMed.violationSeverity).toBe("high");
  });

  it("distinguishes English mainland King's Peace from Marcher borderCommand privilege", () => {
    const mainland = getWarProcedureRule(
      { form: "Monarchy", formName: "Kingdom", culture: 1 },
      { dignity: "earl", office: "none", holderKind: "character" },
      "highMedieval",
      1
    );
    expect(mainland.formalForeignPermission).toBe("forbidden_by_law");
    expect(mainland.formalDomesticPermission).toBe("forbidden_by_law");
    expect(mainland.violationSeverity).toBe("severe");

    const marcher = getWarProcedureRule(
      { form: "Monarchy", formName: "Kingdom", culture: 1 },
      { dignity: "earl", office: "borderCommand", holderKind: "character" },
      "highMedieval",
      1
    );
    expect(marcher.formalForeignPermission).toBe("autonomous");
    expect(marcher.formalDomesticPermission).toBe("frontier_only");
    expect(marcher.raidTolerated).toBe(true);
    expect(evaluateWarActionLegality(marcher, "launch_border_raid").institutionalViolation).toBe(false);
  });

  it("covers French 40-day Quarantaine, Gaelic Creach, Iberian orderMaster, and non-feudal polities", () => {
    const french = getWarProcedureRule(
      { form: "Monarchy", formName: "Kingdom", culture: 1 },
      { dignity: "duke", office: "none", holderKind: "character" },
      "highMedieval",
      2
    );
    expect(french.noticeDays).toBe(40);
    expect(french.formalForeignPermission).toBe("autonomous");

    const gaelic = getWarProcedureRule(
      { form: "Monarchy", formName: "Kingdom", culture: 1 },
      { dignity: "count", office: "mormaer", holderKind: "character" },
      "highMedieval",
      22
    );
    expect(gaelic.raidTolerated).toBe(true);
    expect(gaelic.noticeDays).toBe(1);

    const shogunate = getWarProcedureRule(
      { form: "Monarchy", formName: "Shogunate", culture: 1 },
      undefined,
      "highMedieval",
      0
    );
    expect(shogunate.regime).toBeNull();
    expect(shogunate.formalDomesticPermission).toBe("forbidden_by_law");
    expect(shogunate.violationSeverity).toBe("severe");

    const anarchy = getWarProcedureRule(
      { form: "Anarchy", formName: "Anarchy", culture: 1 },
      undefined,
      "highMedieval",
      0
    );
    expect(anarchy.noticeDays).toBe(0);
    expect(evaluateWarActionLegality(anarchy, "launch_undeclared_invasion").institutionalViolation).toBe(false);
  });

  it("waives domestic feud prohibitions when targeting an outlawed rebel holding", () => {
    const mainland = getWarProcedureRule(
      { form: "Monarchy", formName: "Kingdom", culture: 1 },
      { dignity: "baron", office: "none", holderKind: "character" },
      "highMedieval",
      1
    );
    const illegal = evaluateWarActionLegality(mainland, "declare_domestic_feud", { targetIsOutlawed: false });
    expect(illegal.institutionalViolation).toBe(true);

    const legalOutlaw = evaluateWarActionLegality(mainland, "declare_domestic_feud", { targetIsOutlawed: true });
    expect(legalOutlaw.institutionalViolation).toBe(false);
    expect(legalOutlaw.outlawWaiverApplied).toBe(true);
  });
});
