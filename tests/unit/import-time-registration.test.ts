import "reflect-metadata";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const PACKAGE_VERSION = JSON.parse(
  readFileSync(resolve(PACKAGE_ROOT, "package.json"), "utf8")
).version as string;

const EXPECTED_PACKAGE_NAME = "@decaf-ts/for-nest";
const EXPECTED_ERROR = `Library already ${EXPECTED_PACKAGE_NAME} registered`;

type ModuleKind = "esm" | "cjs";

function duplicateProbeScript(moduleKind: ModuleKind): string {
  const entryPath = resolve(
    PACKAGE_ROOT,
    moduleKind === "esm" ? "lib/esm/index.js" : "lib/cjs/index.cjs"
  );
  const header =
    moduleKind === "esm"
      ? [
          'import "reflect-metadata";',
          'import { Metadata } from "@decaf-ts/decoration";',
          `const mod = await import(${JSON.stringify(
            pathToFileURL(entryPath).href
          )});`,
        ]
      : [
          'require("reflect-metadata");',
          'const { Metadata } = require("@decaf-ts/decoration");',
          `const mod = require(${JSON.stringify(entryPath)});`,
        ];
  const secondLoad =
    moduleKind === "esm"
      ? `await import(${JSON.stringify(pathToFileURL(entryPath).href)} + "?duplicate-load=1");`
      : `const resolvedEntry = require.resolve(${JSON.stringify(entryPath)});
    delete require.cache[resolvedEntry];
    require(resolvedEntry);`;
  const body = `
const registeredBefore = Metadata.libraries()[mod.PACKAGE_NAME] ?? null;

let directError = null;
try {
  Metadata.registerLibrary(mod.PACKAGE_NAME, mod.VERSION);
} catch (error) {
  directError = String(error && error.message ? error.message : error);
}

let secondLoadSucceeded = false;
let secondLoadError = null;
try {
  ${secondLoad}
  secondLoadSucceeded = true;
} catch (error) {
  secondLoadError = String(error && error.message ? error.message : error);
}

console.log(JSON.stringify({
  packageName: mod.PACKAGE_NAME,
  version: mod.VERSION,
  registeredBefore,
  directError,
  secondLoadSucceeded,
  secondLoadError,
}));
`;
  return [...header, body].join("\n");
}

function runDuplicateProbe(moduleKind: ModuleKind): any {
  const args =
    moduleKind === "esm"
      ? [
          "--input-type=module",
          "-e",
          duplicateProbeScript(moduleKind),
        ]
      : ["-e", duplicateProbeScript(moduleKind)];
  const output = execFileSync(process.execPath, args, {
    cwd: PACKAGE_ROOT,
    encoding: "utf8",
  });
  return JSON.parse(output.trim());
}

describe("for-nest import-time registration contract", () => {
  for (const moduleKind of ["esm", "cjs"] as const) {
    it(`throws on direct duplicate registration and a second fresh ${moduleKind} module load`, () => {
      const result = runDuplicateProbe(moduleKind);

      expect(result.packageName).toBe(EXPECTED_PACKAGE_NAME);
      expect(result.version).toBe(PACKAGE_VERSION);
      expect(result.registeredBefore).toBe(PACKAGE_VERSION);
      expect(result.directError).toContain(EXPECTED_ERROR);
      expect(result.secondLoadSucceeded).toBe(false);
      expect(result.secondLoadError).toContain(EXPECTED_ERROR);
    });
  }
});
