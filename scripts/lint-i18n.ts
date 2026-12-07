import fs from "node:fs";
import path from "node:path";
// TypeScript 7's `typescript` package ships the compiler only. Parsing still uses the 6.x API.
import ts from "@typescript/typescript6";

/**
 * English written straight into FMG's React components instead of the i18n catalogs
 * (docs/plan/fmg-hardcoded-text-i18n.md, step I0). It finds, in the .tsx files of the FMG UI:
 * - JSX text,
 * - the attributes title, placeholder, aria-label, alt, label, data-tip and tip (the tooltip prop of
 *   SortableHeader and other shared components) given a string,
 * - `label: "…"` in the object list of a `buttons` attribute,
 * - the string branches of `a ? "…" : "…"`, `a && "…"`, `a || "…"` and `a ?? "…"` given to those attributes or
 *   written as a JSX child.
 * A string counts when, without its `${…}` parts, it holds a word of three letters with a lower-case
 * one (acronyms such as SVG are left out).
 *
 * Existing findings live in scripts/i18n-allowlist.json (file → count) and may only shrink:
 *
 *   npm run lint:i18n                              # fail on a new finding or a stale count
 *   npm run lint:i18n -- --update                  # rewrite the allowlist after removing findings
 *   npm run lint:i18n -- --update --accept-new     # also record new ones (needs a reason in review)
 *   npm run lint:i18n -- --list [file]             # print the findings
 *
 * Text that stays English as typed (identifiers, model names, paths: plan §3.4) carries an
 * `i18n-ignore` comment on its line or the line before.
 */

const ROOT = path.join(import.meta.dirname, "..");
const ALLOWLIST_PATH = path.join(ROOT, "scripts/i18n-allowlist.json");

/** Folders holding FMG's React UI. The editors (CE, RE, DE, MV) and labs are outside. */
const ROOTS = ["src/ui", "src/extensions", "src/store"];

/** Files kept in their original language on purpose. */
const EXCLUDED_FILES: Record<string, string> = {
  // Azgaar's own introduction, support appeal and community links (plan §6 5).
  "src/ui/components/tabs/UpstreamAboutContent.tsx": "upstream attribution"
};

const ATTRIBUTES = new Set(["title", "placeholder", "aria-label", "alt", "label", "data-tip", "tip"]);
/** A word of three letters with a lower-case one: acronyms such as SVG or CSV are left out. */
const hasWord = (text: string): boolean => (text.match(/[A-Za-z]{3,}/g) ?? []).some(word => /[a-z]/.test(word));

interface Finding {
  file: string;
  line: number;
  text: string;
}

function listFiles(directory: string): string[] {
  const absolute = path.join(ROOT, directory);
  if (!fs.existsSync(absolute)) return [];
  return fs.readdirSync(absolute, { withFileTypes: true }).flatMap(entry => {
    const file = `${directory}/${entry.name}`;
    if (entry.isDirectory()) return listFiles(file);
    if (!entry.name.endsWith(".tsx") || /\.(test|stories)\.tsx$/.test(entry.name)) return [];
    return [file];
  });
}

/** The literal text of a string expression, `${…}` parts left out; undefined for anything else. */
function staticText(node: ts.Node | undefined): string | undefined {
  if (!node) return undefined;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isTemplateExpression(node)) return [node.head.text, ...node.templateSpans.map(span => span.literal.text)].join(" ");
  if (ts.isParenthesizedExpression(node)) return staticText(node.expression);
  return undefined;
}

const BRANCH_OPERATORS = new Set([
  ts.SyntaxKind.AmpersandAmpersandToken,
  ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.QuestionQuestionToken
]);

/** The string branches of a conditional (`a ? "x" : "y"`, `a && "x"`, `a || "x"`, `a ?? "x"`), nested ones included. */
function branchTexts(node: ts.Expression): { node: ts.Node; text: string }[] {
  if (ts.isParenthesizedExpression(node)) return branchTexts(node.expression);
  if (ts.isConditionalExpression(node)) return [...branchOrText(node.whenTrue), ...branchOrText(node.whenFalse)];
  if (ts.isBinaryExpression(node) && BRANCH_OPERATORS.has(node.operatorToken.kind))
    return [...branchOrText(node.left), ...branchOrText(node.right)];
  return [];
}
function branchOrText(node: ts.Expression): { node: ts.Node; text: string }[] {
  const text = staticText(node);
  return text === undefined ? branchTexts(node) : [{ node, text }];
}

function attributeTexts(attribute: ts.JsxAttribute): { node: ts.Node; text: string }[] {
  const value = attribute.initializer;
  if (!value) return [];
  if (ts.isStringLiteral(value)) return [{ node: attribute, text: value.text }];
  if (ts.isJsxExpression(value) && value.expression) {
    const text = staticText(value.expression);
    return text === undefined ? branchTexts(value.expression) : [{ node: attribute, text }];
  }
  return [];
}

function attributeName(attribute: ts.JsxAttribute): string {
  return attribute.name.getText();
}

function findInFile(file: string): Finding[] {
  const source = fs.readFileSync(path.join(ROOT, file), "utf8");
  const lines = source.split("\n");
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const findings: Finding[] = [];
  const report = (node: ts.Node, text: string) => {
    if (!hasWord(text)) return;
    const line = ast.getLineAndCharacterOfPosition(node.getStart(ast)).line;
    if (lines[line]?.includes("i18n-ignore") || lines[line - 1]?.includes("i18n-ignore")) return;
    findings.push({ file, line: line + 1, text: text.replace(/\s+/g, " ").trim() });
  };
  const visit = (node: ts.Node, inButtons: boolean) => {
    if (ts.isJsxText(node)) report(node, node.text);
    else if (ts.isJsxAttribute(node)) {
      const name = attributeName(node);
      if (ATTRIBUTES.has(name)) for (const found of attributeTexts(node)) report(found.node, found.text);
      if (name === "buttons") {
        ts.forEachChild(node, child => visit(child, true));
        return;
      }
    } else if (
      ts.isJsxExpression(node) &&
      node.expression &&
      (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))
    ) {
      for (const found of branchTexts(node.expression)) report(found.node, found.text);
    } else if (inButtons && ts.isPropertyAssignment(node) && node.name.getText() === "label") {
      const text = staticText(node.initializer);
      if (text !== undefined) report(node, text);
    }
    ts.forEachChild(node, child => visit(child, inButtons));
  };
  visit(ast, false);
  return findings;
}

type Allowlist = Record<string, number>;

function main(): void {
  const args = process.argv.slice(2);
  const files = ROOTS.flatMap(listFiles)
    .filter(file => !(file in EXCLUDED_FILES))
    .sort();
  const findings = files.flatMap(findInFile);

  if (args.includes("--list")) {
    const only = args[args.indexOf("--list") + 1];
    for (const finding of findings)
      if (!only || finding.file === only) console.log(`${finding.file}:${finding.line}: ${finding.text}`);
    return;
  }

  const current: Allowlist = {};
  for (const finding of findings) current[finding.file] = (current[finding.file] ?? 0) + 1;
  const allowlist: Allowlist = fs.existsSync(ALLOWLIST_PATH) ? JSON.parse(fs.readFileSync(ALLOWLIST_PATH, "utf8")) : {};
  const grown = Object.entries(current).filter(([file, count]) => count > (allowlist[file] ?? 0));
  const stale = Object.entries(allowlist).filter(([file, count]) => (current[file] ?? 0) < count);
  const total = findings.length;
  const summary = `${total} hard-coded strings in ${Object.keys(current).length} of ${files.length} files`;

  if (args.includes("--update")) {
    if (grown.length && !args.includes("--accept-new")) {
      console.error("Refusing to grow the i18n allowlist (pass --accept-new to record these):");
      for (const [file, count] of grown) console.error(`  ${file}: ${allowlist[file] ?? 0} -> ${count}`);
      process.exit(1);
    }
    const next = Object.fromEntries(Object.entries(current).sort(([a], [b]) => a.localeCompare(b)));
    fs.writeFileSync(ALLOWLIST_PATH, `${JSON.stringify(next, null, 2)}\n`);
    console.log(`lint:i18n allowlist updated (${grown.length} grown, ${stale.length} shrunk). ${summary}.`);
    return;
  }

  const errors = [
    ...grown.flatMap(([file, count]) => [
      `${file}: ${count} hard-coded strings, allowlist has ${allowlist[file] ?? 0}. Move the new text to the i18n catalogs (docs/plan/fmg-hardcoded-text-i18n.md):`,
      ...findings.filter(finding => finding.file === file).map(finding => `  ${finding.line}: ${finding.text}`)
    ]),
    ...stale.map(
      ([file, count]) =>
        `${file}: allowlist has ${count}, found ${current[file] ?? 0}. Run npm run lint:i18n -- --update to shrink it.`
    )
  ];
  if (errors.length) {
    for (const error of errors) console.error(error);
    process.exit(1);
  }
  console.log(`lint:i18n passed. ${summary}.`);
}

main();
