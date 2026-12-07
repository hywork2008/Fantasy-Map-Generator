import { afterEach, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import {
  getRosterErrorLabel,
  getRosterOccupationLabel,
  getRosterOrganizationLabel,
  getRosterReasonLabel
} from "./rosterLabels";

afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("roster labels", () => {
  it("localizes generated organization names and keeps renamed ones", async () => {
    await i18n.changeLanguage("ja");

    expect(getRosterOrganizationLabel({ id: "state:3:court", name: "Velmar Court" })).toBe("Velmar宮廷");
    expect(getRosterOrganizationLabel({ id: "guild:12:metallurgy", name: "Ost metallurgy Guild" })).toBe(
      "Ost冶金ギルド"
    );
    expect(getRosterOrganizationLabel({ id: "religion:1:church:4:burg:9", name: "Ost Parish" })).toBe("Ost小教区");
    expect(getRosterOrganizationLabel({ id: "burg:7", name: "Burg 7" })).toBe("都市 7");
    expect(getRosterOrganizationLabel({ id: "state:3:court", name: "Privy Council" })).toBe("Privy Council");
  });

  it("localizes staffing reasons, occupations and roster errors", async () => {
    await i18n.changeLanguage("ja");

    expect(getRosterReasonLabel("Active craft guild")).toBe("活動中の手工業ギルド");
    expect(getRosterReasonLabel("Church profile: 500 estimated adherents/parish; 4 cities/diocese")).toBe(
      "教会の設定：1小教区あたり推定500人の信徒、1司教区あたり4都市"
    );
    expect(getRosterOccupationLabel("brewing")).toBe("醸造");
    expect(getRosterOccupationLabel("Court astrologer")).toBe("Court astrologer");
    expect(getRosterErrorLabel("Name is locked")).toBe("名前は保護されています。");
    expect(getRosterErrorLabel("Invalid notes")).toBe("要求を処理できませんでした（Invalid notes）");
  });
});
