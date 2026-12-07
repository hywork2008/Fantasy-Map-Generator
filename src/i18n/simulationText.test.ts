import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resultError, resultMessage } from "@/simulation/viewPort";
import i18n from "./index";
import { translateActionResult } from "./simulationText";

afterEach(async () => {
  await i18n.changeLanguage("en");
});

const ROOT = path.join(import.meta.dirname, "..");

function sourceFiles(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(file);
    return entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts") ? [file] : [];
  });
}

describe("action results", () => {
  it("keeps each result's English in the English catalog", () => {
    const english = i18n.getFixedT("en");
    const calls = sourceFiles(ROOT).flatMap(file =>
      [...fs.readFileSync(file, "utf8").matchAll(/\bresult(?:Message|Error)\(\s*"([^"]+)",\s*(?:"([^"]*)"|`)/g)].map(
        match => ({ file: path.relative(ROOT, file), key: match[1], text: match[2] })
      )
    );
    expect(calls.length).toBeGreaterThan(100);
    for (const { file, key, text } of calls) {
      expect(i18n.exists(key, { lng: "en", count: 2 }), `${file}: ${key}`).toBe(true);
      // A literal English (no values) must be the catalog's English, so logs and the screen say the same.
      if (text !== undefined) expect(english(key), `${file}: ${key}`).toBe(text);
    }
  });

  it("translates the message and the values passed as names", async () => {
    const applied = {
      ok: true,
      ...resultMessage("messages.economyActions.appliedAs", "Applied as mason. Decision in 3 days.", {
        role: { key: "messages.economyActions.roles.mason" },
        days: 3
      })
    };
    const forbidden = {
      ok: false,
      ...resultError(
        "messages.economyActions.formForbidsPublicDebt",
        "Theocracy does not float ordinary public debt from this HUD",
        {
          form: { section: "stateGroups", name: "Theocracy" }
        }
      )
    };
    expect(translateActionResult(applied)).toBe("Applied as mason. Decision in 3 days.");
    expect(translateActionResult(forbidden)).toBe(forbidden.error);

    await i18n.changeLanguage("ja");
    expect(translateActionResult(applied)).toBe("石工として申し込んだ。3日後に決まる。");
    expect(translateActionResult(forbidden)).toBe("神権制は、この HUD から通常の国債を出せない");
    // A result that has not moved to a message yet shows its English.
    expect(translateActionResult({ message: "Kit applied." })).toBe("Kit applied.");
    expect(translateActionResult({ error: "Nope" })).toBe("Nope");
  });
});
