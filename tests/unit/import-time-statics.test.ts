import "reflect-metadata";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { it } from "@decaf-ts/for-testing";
import { DecoratorCategories, Metadata } from "@decaf-ts/decoration";
import {
  Model,
  ModelBuilder,
  model,
  required,
} from "@decaf-ts/decorator-validation";
import { Adapter, Context } from "@decaf-ts/core";
import * as entry from "../../src";
import { AUTH_META_KEY } from "../../src/auth/constants";
import { Auth } from "../../src/auth/decorators";

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const PACKAGE_VERSION = JSON.parse(
  readFileSync(resolve(PACKAGE_ROOT, "package.json"), "utf8")
).version as string;

const REMOVED_EXPORTS = [
  "installForNest",
  "uninstallForNest",
  "FOR_NEST_EXTENSION",
  "ForNestInstallation",
] as const;

const EXPECTED_SIDE_EFFECTS = [
  "./lib/esm/index.js",
  "./lib/cjs/index.cjs",
  "./lib/esm/decoration.js",
  "./lib/cjs/decoration.cjs",
  "./lib/esm/route-gates/index.js",
  "./lib/cjs/route-gates/index.cjs",
  "./lib/esm/route-gates/extension.js",
  "./lib/cjs/route-gates/extension.cjs",
  "./lib/esm/overrides/index.js",
  "./lib/cjs/overrides/index.cjs",
  "./lib/esm/overrides/logging.js",
  "./lib/cjs/overrides/logging.cjs",
  "./lib/esm/overrides/ModelBuilderExtensions.js",
  "./lib/cjs/overrides/ModelBuilderExtensions.cjs",
];

type ModuleKind = "esm" | "cjs";

function probeScript(moduleKind: ModuleKind, body: string): string {
  const header =
    moduleKind === "esm"
      ? [
          'import "reflect-metadata";',
          'import { DecoratorCategories, Metadata } from "@decaf-ts/decoration";',
          'import { Model, ModelBuilder, model, required } from "@decaf-ts/decorator-validation";',
          'import { Adapter, Context } from "@decaf-ts/core";',
          `import * as mod from ${JSON.stringify(
            pathToFileURL(resolve(PACKAGE_ROOT, "lib/esm/index.js")).href
          )};`,
        ]
      : [
          'require("reflect-metadata");',
          'const { DecoratorCategories, Metadata } = require("@decaf-ts/decoration");',
          'const { Model, ModelBuilder, model, required } = require("@decaf-ts/decorator-validation");',
          'const { Adapter, Context } = require("@decaf-ts/core");',
          `const mod = require(${JSON.stringify(
            resolve(PACKAGE_ROOT, "lib/cjs/index.cjs")
          )});`,
        ];
  return [...header, body].join("\n");
}

function runFreshProcess(moduleKind: ModuleKind, body: string): any {
  const args =
    moduleKind === "esm"
      ? ["--input-type=module", "-e", probeScript(moduleKind, body)]
      : ["-e", probeScript(moduleKind, body)];
  const output = execFileSync(process.execPath, args, {
    cwd: PACKAGE_ROOT,
    encoding: "utf8",
  });
  return JSON.parse(output.trim());
}

function freshImportProbe(moduleKind: ModuleKind) {
  return runFreshProcess(
    moduleKind,
    `
class DecoratedProbe extends Model { constructor(arg) { super(arg); } }
required()(DecoratedProbe.prototype, "name");
const swaggerRequired = Reflect.getMetadata("swagger/apiModelPropertiesArray", DecoratedProbe.prototype);

class AuthProbe {}
mod.Auth("ProbeResource")(AuthProbe);
const authMeta = Reflect.getMetadata("auth:meta", AuthProbe);

const builder = ModelBuilder.builder();
builder.setName("ImportTimeNestBuilder");
builder.Auth("BuilderResource");
const Built = builder.build();
const builderAuthMeta = Reflect.getMetadata("auth:meta", Built);

console.log(JSON.stringify({
  packageName: mod.PACKAGE_NAME,
  version: mod.VERSION,
  library: Metadata.libraries()[mod.PACKAGE_NAME] ?? null,
  exports: Object.fromEntries(${JSON.stringify(REMOVED_EXPORTS)}.map((name) => [name, typeof mod[name]])),
  authCategory: typeof Metadata.decorators(DecoratorCategories.MODEL_BUILDER).Auth,
  builderAuth: typeof ModelBuilder.builder().Auth,
  builderProtoAuth: typeof ModelBuilder.prototype.Auth,
  swaggerRequired,
  authMeta,
  builderAuthMeta,
  overrides: {
    transformerFor: typeof Adapter.transformerFor,
    flavoursToTransform: typeof Adapter.flavoursToTransform,
    toResponse: typeof Context.prototype.toResponse,
    ram: (Adapter.flavoursToTransform() || []).includes("ram"),
  },
}));
`
  );
}

class DecoratedProbe extends Model {
  name?: string;

  constructor(arg?: any) {
    super(arg);
  }
}

required()(DecoratedProbe.prototype, "name");

describe("for-nest import-time contract", () => {
  it("registers the library, applies Nest decorations and wires overrides on import", () => {
    expect(Metadata.libraries()[entry.PACKAGE_NAME]).toBe(entry.VERSION);
    expect(
      Reflect.getMetadata("swagger/apiModelPropertiesArray", DecoratedProbe.prototype)
    ).toBeDefined();
    expect(typeof (Adapter as any).transformerFor).toBe("function");
    expect(typeof (Adapter as any).flavoursToTransform).toBe("function");
    expect(typeof (Context as any).prototype.toResponse).toBe("function");
    expect((Adapter as any).flavoursToTransform()).toContain("ram");
    expect(typeof Auth).toBe("function");
  });

  it("registers Auth in Metadata MODEL_BUILDER and removes install exports", () => {
    const registered = Metadata.decorators(
      DecoratorCategories.MODEL_BUILDER
    ) as Record<string, any>;
    expect(typeof registered.Auth).toBe("function");
    expect(typeof (ModelBuilder.builder() as any).Auth).toBe("function");
    expect((ModelBuilder.prototype as any).Auth).toBeUndefined();
    for (const name of REMOVED_EXPORTS) {
      expect((entry as any)[name]).toBeUndefined();
    }
  });

  it("deletes removed extension and explicit-install files", () => {
    for (const relative of [
      "src/extensions.ts",
      "tests/install-for-nest.ts",
      "tests/unit/explicit-install.test.ts",
    ]) {
      expect(existsSync(resolve(PACKAGE_ROOT, relative))).toBe(false);
    }
  });

  it("keeps the eager route-gate extension and fails closed import order test", () => {
    expect(
      existsSync(resolve(PACKAGE_ROOT, "src/route-gates/extension.ts"))
    ).toBe(true);
    expect(
      existsSync(
        resolve(
          PACKAGE_ROOT,
          "tests/integration/route-gates-import-order.integration.test.ts"
        )
      )
    ).toBe(true);
  });

  it("declares truthful sideEffects entries backed by source and built outputs", () => {
    const pkg = JSON.parse(
      readFileSync(resolve(PACKAGE_ROOT, "package.json"), "utf8")
    );
    expect(Array.isArray(pkg.sideEffects)).toBe(true);
    const sideEffects: string[] = pkg.sideEffects;
    for (const expected of EXPECTED_SIDE_EFFECTS) {
      expect(sideEffects).toContain(expected);
    }
    const builtAvailable = existsSync(resolve(PACKAGE_ROOT, "lib/esm"));
    for (const entryPath of sideEffects) {
      const builtPath = resolve(PACKAGE_ROOT, entryPath);
      const rel = entryPath.replace(/^\.\/lib\/(esm|cjs)\//, "");
      const sourceBase = rel.replace(/\.(js|cjs)$/, "");
      expect(
        [`src/${sourceBase}.ts`, `src/${sourceBase}/index.ts`].some((p) =>
          existsSync(resolve(PACKAGE_ROOT, p))
        )
      ).toBe(true);
      if (builtAvailable) {
        expect(existsSync(builtPath)).toBe(true);
      }
    }
  });

  for (const moduleKind of ["esm", "cjs"] as const) {
    it(`restores decorations, Auth builder, overrides and library on a fresh ${moduleKind} import`, () => {
      const result = freshImportProbe(moduleKind);

      expect(result.packageName).toBe("@decaf-ts/for-nest");
      expect(result.version).toBe(PACKAGE_VERSION);
      expect(result.library).toBe(result.version);
      for (const name of REMOVED_EXPORTS) {
        expect(result.exports[name]).toBe("undefined");
      }
      expect(result.authCategory).toBe("function");
      expect(result.builderAuth).toBe("function");
      expect(result.builderProtoAuth).toBe("undefined");
      expect(result.swaggerRequired).toEqual([":name"]);
      expect(result.authMeta).toBe("ProbeResource");
      expect(result.builderAuthMeta).toBe("BuilderResource");
      expect(result.overrides).toEqual({
        transformerFor: "function",
        flavoursToTransform: "function",
        toResponse: "function",
        ram: true,
      });
    });
  }
});
