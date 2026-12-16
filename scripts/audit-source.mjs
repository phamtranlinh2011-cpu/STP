import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const root = process.cwd();
const problems = [];
const sourceFiles = [];

function walk(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(fullPath);
    else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith(".d.ts")) sourceFiles.push(fullPath);
  }
}

walk(path.join(root, "src"));
let packageJson;
try {
  packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
} catch (error) {
  problems.push(`package.json: invalid JSON (${error.message})`);
  packageJson = { dependencies: {}, devDependencies: {} };
}
const declaredPackages = { ...packageJson.dependencies, ...packageJson.devDependencies };
const importedPackages = new Set();

for (const file of sourceFiles) {
  const source = fs.readFileSync(file, "utf8");
  const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind);
  for (const diagnostic of ast.parseDiagnostics) {
    const position = ast.getLineAndCharacterOfPosition(diagnostic.start ?? 0);
    problems.push(`${path.relative(root, file)}:${position.line + 1}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, " ")}`);
  }

  function visit(node) {
    let specifier;
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      specifier = node.moduleSpecifier.text;
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments[0] && ts.isStringLiteral(node.arguments[0])) {
      specifier = node.arguments[0].text;
    }

    if (specifier?.startsWith("@/")) {
      const base = path.join(root, "src", specifier.slice(2));
      const candidates = [base, ...[".ts", ".tsx", ".js", ".jsx", ".css", ".json", ".mjs"].map(extension => base + extension)];
      candidates.push(...[".ts", ".tsx", ".js", ".jsx", ".json"].map(extension => path.join(base, `index${extension}`)));
      if (!candidates.some(candidate => fs.existsSync(candidate))) {
        problems.push(`${path.relative(root, file)}: unresolved local import ${specifier}`);
      }
    } else if (specifier?.startsWith(".")) {
      const base = path.resolve(path.dirname(file), specifier);
      const candidates = [base, ...[".ts", ".tsx", ".js", ".jsx", ".css", ".json", ".mjs", ".cjs"].map(extension => base + extension)];
      candidates.push(...[".ts", ".tsx", ".js", ".jsx", ".json"].map(extension => path.join(base, `index${extension}`)));
      if (!candidates.some(candidate => fs.existsSync(candidate))) {
        problems.push(`${path.relative(root, file)}: unresolved relative import ${specifier}`);
      }
    } else if (specifier && !specifier.startsWith("node:")) {
      const packageName = specifier.startsWith("@") ? specifier.split("/").slice(0, 2).join("/") : specifier.split("/")[0];
      importedPackages.add(packageName);
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
}

for (const packageName of importedPackages) {
  if (!declaredPackages[packageName]) problems.push(`package.json: imported dependency is not declared: ${packageName}`);
}

const parsedConfigs = {};
for (const file of ["tsconfig.json", "firebase.json", "firestore.indexes.json", "firebase-applet-config.json"]) {
  try { parsedConfigs[file] = JSON.parse(fs.readFileSync(path.join(root, file), "utf8")); }
  catch (error) { problems.push(`${file}: invalid JSON (${error.message})`); }
}
if (parsedConfigs["firebase.json"] && parsedConfigs["firebase-applet-config.json"]) {
  const firestoreEntries = Array.isArray(parsedConfigs["firebase.json"].firestore)
    ? parsedConfigs["firebase.json"].firestore
    : [parsedConfigs["firebase.json"].firestore];
  const expectedDatabase = parsedConfigs["firebase-applet-config.json"].firestoreDatabaseId;
  if (expectedDatabase && !firestoreEntries.some(entry => entry?.database === expectedDatabase)) {
    problems.push(`firebase.json: Firestore Rules/indexes do not target the app database ${expectedDatabase}`);
  }
}

for (const required of [
  "firestore.rules", "storage.rules", ".env.example", "README-VI.md",
  "scripts/bootstrap-admin.mjs", "src/app/api/auth/username-login/route.ts",
  "src/app/api/account/complete-password-change/route.ts", "docs/PROJECT-AUDIT.md"
]) {
  if (!fs.existsSync(path.join(root, required))) problems.push(`missing required file: ${required}`);
}

if (problems.length) {
  console.error(`STP source audit failed with ${problems.length} issue(s):`);
  for (const problem of problems) console.error(`- ${problem}`);
  process.exitCode = 1;
} else {
  console.log(`STP source audit passed: ${sourceFiles.length} TypeScript/TSX files parsed, local imports resolved, dependencies declared, and config files valid.`);
}
