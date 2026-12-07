import fs from "node:fs";
import path from "node:path";
// TypeScript 7's `typescript` package ships the compiler only. Parsing still uses the 6.x API.
import ts from "@typescript/typescript6";

/**
 * English written straight into FMG's UI instead of the i18n catalogs (docs/plan/fmg-hardcoded-text-i18n.md,
 * steps I0 and I4). It finds, in the .ts and .tsx files of the FMG UI:
 * - JSX text,
 * - the attributes title, placeholder, aria-label, alt, label, data-tip and tip (the tooltip prop of
 *   SortableHeader and other shared components) given a string,
 * - `label: "…"` in the object list of a `buttons` attribute,
 * - the string branches of `a ? "…" : "…"`, `a && "…"`, `a || "…"` and `a ?? "…"` given to those attributes or
 *   written as a JSX child,
 * - outside JSX too (step I4), the text given to the messages and dialogs that are shown once: the string arguments
 *   of `tip()`, `openConfirm()`, `openAlert()`, `openPrompt()`, `openRichDialog()`, `confirmationDialog()` and
 *   `addToast()`, the `title`, `message`, `content`, `confirm`, `cancel`, `description` and button `label` of their
 *   option objects (and of `openPopulationChangeDialog()`),
 *   and the `title` given to `openDialog()`.
 * Strings joined with `+` count as one. The items of an array literal given to those attributes and functions, as
 *   is or through `.join()`, count one by one (docs/plan/fmg-i18n-remaining-text.md, step J4). A table's values and
 *   text kept in a variable first are not read.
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

/** Folders and files holding FMG's UI. The editors (CE, RE, DE, MV), labs and the generators are outside. */
const ROOTS = ["src/ui", "src/extensions", "src/store", "src/controllers", "src/io", "src/services", "src/main.ts"];

/** Files kept in their original language on purpose. */
const EXCLUDED_FILES: Record<string, string> = {
  // Azgaar's own introduction, support appeal and community links (plan §6 5).
  "src/ui/components/tabs/UpstreamAboutContent.tsx": "upstream attribution"
};

const ATTRIBUTES = new Set(["title", "placeholder", "aria-label", "alt", "label", "data-tip", "tip"]);
/**
 * Functions that show their text to the user once (plan §3.2): the argument that holds the text, if any; the option
 * objects are read wherever they are. Other arguments (the toast type "warn", "success") are not text.
 */
const MESSAGE_FUNCTIONS = new Map<string, number | undefined>([
  ["tip", 0],
  ["openConfirm", 0],
  ["openAlert", 0],
  ["openPrompt", undefined],
  ["openRichDialog", undefined],
  ["confirmationDialog", undefined],
  ["addToast", 0],
  ["openPopulationChangeDialog", undefined]
]);
/** Properties of their option objects that are shown. */
const MESSAGE_PROPERTIES = new Set(["title", "message", "content", "confirm", "cancel", "description"]);
/** A word of three letters with a lower-case one: acronyms such as SVG or CSV are left out. */
const hasWord = (text: string): boolean => (text.match(/[A-Za-z]{3,}/g) ?? []).some(word => /[a-z]/.test(word));

interface Finding {
  file: string;
  line: number;
  text: string;
}

const isSourceFile = (name: string): boolean =>
  /\.tsx?$/.test(name) && !/\.d\.ts$/.test(name) && !/\.(test|spec|stories)\.tsx?$/.test(name);

function listFiles(directory: string): string[] {
  const absolute = path.join(ROOT, directory);
  if (!fs.existsSync(absolute)) return [];
  if (fs.statSync(absolute).isFile()) return isSourceFile(directory) ? [directory] : [];
  return fs.readdirSync(absolute, { withFileTypes: true }).flatMap(entry => {
    const file = `${directory}/${entry.name}`;
    if (entry.isDirectory()) return listFiles(file);
    return isSourceFile(entry.name) ? [file] : [];
  });
}

/** The literal text of a string expression, `${…}` parts left out; undefined for anything else. */
function staticText(node: ts.Node | undefined): string | undefined {
  if (!node) return undefined;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isTemplateExpression(node)) return [node.head.text, ...node.templateSpans.map(span => span.literal.text)].join(" ");
  if (ts.isParenthesizedExpression(node)) return staticText(node.expression);
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = staticText(node.left);
    const right = staticText(node.right);
    if (left === undefined && right === undefined) return undefined;
    return [left, right].filter(text => text !== undefined).join(" ");
  }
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
  if (text !== undefined) return [{ node, text }];
  const parts = arrayParts(node);
  return parts ? parts.flatMap(branchOrText) : branchTexts(node);
}

/**
 * The items of an array literal, given as is or joined (`["Height: " + h, note].join("\n")`), with the items of
 * a spread array literal (step J4); undefined for anything else.
 */
function arrayParts(node: ts.Expression): ts.Expression[] | undefined {
  if (ts.isParenthesizedExpression(node)) return arrayParts(node.expression);
  if (ts.isArrayLiteralExpression(node))
    return node.elements.flatMap(element =>
      ts.isSpreadElement(element) ? (arrayParts(element.expression) ?? []) : [element]
    );
  if (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === "join"
  )
    return arrayParts(node.expression.expression);
  return undefined;
}

function attributeTexts(attribute: ts.JsxAttribute): { node: ts.Node; text: string }[] {
  const value = attribute.initializer;
  if (!value) return [];
  if (ts.isStringLiteral(value)) return [{ node: attribute, text: value.text }];
  if (ts.isJsxExpression(value) && value.expression) {
    const text = staticText(value.expression);
    return text === undefined ? branchOrText(value.expression) : [{ node: attribute, text }];
  }
  return [];
}

/** The callee's own name: `tip` for `tip(…)` and `store.addToast(…)`. */
function calleeName(call: ts.CallExpression): string | undefined {
  const callee = call.expression;
  if (ts.isIdentifier(callee)) return callee.text;
  if (ts.isPropertyAccessExpression(callee)) return callee.name.text;
  return undefined;
}

/** The shown text of a message call: string arguments and the shown properties of option objects. */
function callTexts(call: ts.CallExpression): { node: ts.Node; text: string }[] {
  const name = calleeName(call);
  if (name === "openDialog") {
    const options = call.arguments[1];
    if (!options || !ts.isObjectLiteralExpression(options)) return [];
    return objectTexts(options, new Set(["title"]));
  }
  if (!name || !MESSAGE_FUNCTIONS.has(name)) return [];
  const textIndex = MESSAGE_FUNCTIONS.get(name);
  return call.arguments.flatMap((argument, index) => {
    if (ts.isObjectLiteralExpression(argument)) return objectTexts(argument, MESSAGE_PROPERTIES);
    return index === textIndex ? branchOrText(argument) : [];
  });
}

function objectTexts(object: ts.ObjectLiteralExpression, names: Set<string>): { node: ts.Node; text: string }[] {
  return object.properties.flatMap(property => {
    if (!ts.isPropertyAssignment(property)) return [];
    const name = property.name.getText();
    if (name === "buttons" && ts.isArrayLiteralExpression(property.initializer))
      return property.initializer.elements.flatMap(button =>
        ts.isObjectLiteralExpression(button) ? objectTexts(button, new Set(["label"])) : []
      );
    return names.has(name) ? branchOrText(property.initializer) : [];
  });
}

function attributeName(attribute: ts.JsxAttribute): string {
  return attribute.name.getText();
}

function findInFile(file: string): Finding[] {
  const source = fs.readFileSync(path.join(ROOT, file), "utf8");
  const lines = source.split("\n");
  const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind);
  const findings: Finding[] = [];
  const report = (node: ts.Node, text: string) => {
    if (!hasWord(text)) return;
    const line = ast.getLineAndCharacterOfPosition(node.getStart(ast)).line;
    if (lines[line]?.includes("i18n-ignore") || lines[line - 1]?.includes("i18n-ignore")) return;
    findings.push({ file, line: line + 1, text: text.replace(/\s+/g, " ").trim() });
  };
  const visit = (node: ts.Node, inButtons: boolean) => {
    if (ts.isJsxText(node)) report(node, node.text);
    else if (ts.isCallExpression(node)) for (const found of callTexts(node)) report(found.node, found.text);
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
