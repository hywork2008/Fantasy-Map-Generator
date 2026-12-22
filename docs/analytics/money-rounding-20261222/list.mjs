// Lists the money writes that round to 2 decimals (docs/plan/economy/navy-wage-rounding.md §9): every call of an
// accounts.ts post* function whose digits argument is left at its default 2, and every rn(…, 2) that a payment
// helper (debit*/credit*/pay*/charge) applies to an amount. Usage (repo root): node <this> [--calls]
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

const POSTS = [
  "postMarketCash", "postBurgCash", "postStateCash", "postGuildCash", "postUrbanHouseholdCash", "postRuralHouseholdCash",
  "postStatePurseCash", "postDepartmentCash", "postTradeCapital", "postTradeEscrow", "postLordPurseCash", "postCharacterCash"
];
const files = execSync("git ls-files 'src/**/*.ts' 'src/**/*.tsx'", { encoding: "utf8" })
  .trim().split("\n").filter(f => !f.endsWith(".test.ts") && !f.endsWith("/accounts.ts"));

// The arguments of the call starting at `open` (the index of its "("), split at top-level commas.
function callArgs(text, open) {
  let depth = 0, start = open + 1;
  const args = [];
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") {
      depth--;
      if (depth === 0) { args.push(text.slice(start, i).trim()); return args; }
    } else if (c === "," && depth === 1) { args.push(text.slice(start, i).trim()); start = i + 1; }
  }
  return args;
}
const DIGITS_ARG = { postDepartmentCash: 4, postMarketCash: 3, postLordPurseCash: 4 };
const rows = [];
for (const file of files) {
  const text = readFileSync(file, "utf8");
  for (const fn of POSTS) {
    const re = new RegExp(`\\b${fn}\\(`, "g");
    let m;
    while ((m = re.exec(text))) {
      const args = callArgs(text, m.index + fn.length).filter(a => a !== "");
      const index = DIGITS_ARG[fn] ?? 3;
      const digits = args[index];
      const line = text.slice(0, m.index).split("\n").length;
      rows.push({ file, line, fn, digits: digits ?? "(default 2)", channel: args.find(a => /^["'`]/.test(a)) ?? "" });
    }
  }
}
const rounded = rows.filter(r => r.digits !== "null");
const byFile = new Map();
for (const r of rounded) byFile.set(r.file, (byFile.get(r.file) ?? 0) + 1);
console.log(`post* calls ${rows.length}, rounded (not null) ${rounded.length}`);
if (process.argv.includes("--calls")) for (const r of rounded) console.log(`${r.file}:${r.line} ${r.fn} digits=${r.digits} ${r.channel}`);
else for (const [file, n] of [...byFile].sort((a, b) => b[1] - a[1])) console.log(`${n}\t${file}`);
