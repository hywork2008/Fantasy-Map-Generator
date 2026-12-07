import { afterEach, describe, expect, it } from "vitest";
import { getBiomeNameLabel, getBurgGroupLabel, getRiverNameLabel, getStateFormNameLabel } from "./generatedNames";
import i18n from "./index";

afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("generated names", () => {
  it("translates the generator's English and leaves names the user wrote as written", async () => {
    await i18n.changeLanguage("ja");

    expect(getBiomeNameLabel("Hot desert")).toBe("熱帯砂漠");
    expect(getStateFormNameLabel("Grand Duchy")).not.toBe("Grand Duchy");
    expect(getBurgGroupLabel("trading_post")).toBe("交易所");
    expect(getBiomeNameLabel("Hot Desert of Doom")).toBe("Hot Desert of Doom");
    expect(getBiomeNameLabel("")).toBe("");
    expect(getRiverNameLabel({ name: "Avon", type: "Creek" })).toBe("Avon小川");
    expect(getRiverNameLabel({ name: "Avon", type: "Rill" })).toBe("AvonRill");
  });

  it("keeps the English as stored in English", () => {
    expect(getBiomeNameLabel("Hot desert")).toBe("Hot desert");
    expect(getBurgGroupLabel("trading_post")).toBe("trading_post");
    expect(getRiverNameLabel({ name: "Avon", type: "Creek" })).toBe("Avon Creek");
  });
});
