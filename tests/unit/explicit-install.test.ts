import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { it } from "@decaf-ts/for-testing";

const PACKAGE_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../.."
);

type ModuleKind = "esm" | "cjs";
const KINDS: ModuleKind[] = ["esm", "cjs"];

function modulePrelude(kind: ModuleKind): string {
  if (kind === "esm") {
    const entry = pathToFileURL(
      path.resolve(PACKAGE_ROOT, "lib/esm/index.js")
    ).href;
    return [
      'import { Metadata } from "@decaf-ts/decoration";',
      'import { Model, ModelBuilder, ValidationKeys, model, required, validationFor } from "@decaf-ts/decorator-validation";',
      'import { Adapter, Context, table as tableDecorator, column as columnDecorator, pk as pkDecorator, tableName, relations, generatedBySequence, auth as coreAuth } from "@decaf-ts/core";',
      'import { pk as pkFn, pkProps as pkPropsFn, isGenerated, OperationKeys } from "@decaf-ts/db-decorators";',
      'import { appendRouteGate, applyRouteGateExtension } from "@decaf-ts/for-http/server";',
      'import { featureFlag as integFeatureFlag, featureRoute as integFeatureRoute } from "../integrations/lib/esm/feature-flags/decorators.js";',
      'import { GUARDS_METADATA } from "@nestjs/common/constants";',
      `import * as mod from ${JSON.stringify(entry)};`,
    ].join("\n");
  }
  const entry = path.resolve(PACKAGE_ROOT, "lib/cjs/index.cjs");
  return [
    'const { Metadata } = require("@decaf-ts/decoration");',
    'const { Model, ModelBuilder, ValidationKeys, model, required, validationFor } = require("@decaf-ts/decorator-validation");',
    'const { Adapter, Context, table: tableDecorator, column: columnDecorator, pk: pkDecorator, tableName, relations, generatedBySequence, auth: coreAuth } = require("@decaf-ts/core");',
    'const { pk: pkFn, pkProps: pkPropsFn, isGenerated, OperationKeys } = require("@decaf-ts/db-decorators");',
    'const { appendRouteGate, applyRouteGateExtension } = require("@decaf-ts/for-http/server");',
    'const { featureFlag: integFeatureFlag, featureRoute: integFeatureRoute } = require("../integrations/lib/cjs/feature-flags/decorators.cjs");',
    'const { GUARDS_METADATA } = require("@nestjs/common/constants");',
    `const mod = require(${JSON.stringify(entry)});`,
  ].join("\n");
}

function runRawScript(kind: ModuleKind, script: string): any {
  const args =
    kind === "esm"
      ? ["--input-type=module", "-e", script]
      : ["-e", script];
  const output = execFileSync(process.execPath, args, {
    cwd: PACKAGE_ROOT,
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  });
  const line = output
    .split("\n")
    .find((entry) => entry.startsWith("__RESULT__"));
  if (!line) throw new Error(`Fresh process produced no result: ${output}`);
  return JSON.parse(line.slice("__RESULT__".length));
}

function runFreshProcess(kind: ModuleKind, body: string): any {
  return runRawScript(kind, [modulePrelude(kind), body].join("\n"));
}

const TRIGGER_NAMES = [
  "Auth",
  "Public",
  "RequireRoles",
  "RequireNamespaces",
  "Service",
  "Repository",
  "controllerConfig",
  "expose",
  "ApiOperationFromModel",
  "BulkApiOperationFromModel",
  "ApiParamsFromModel",
  "DecafParams",
  "UseDecafFilter",
  "UseDecafHeaders",
] as const;

const REREG_MODULES = [
  {
    name: "decorator-validation",
    esm: "decorator-validation/lib/esm/extensions.js",
    cjs: "decorator-validation/lib/cjs/extensions.cjs",
    fn: "installDecoratorValidation",
  },
  {
    name: "db-decorators",
    esm: "db-decorators/lib/esm/extensions.js",
    cjs: "db-decorators/lib/cjs/extensions.cjs",
    fn: "installDbDecorators",
  },
  {
    name: "core",
    esm: "core/lib/esm/extensions.js",
    cjs: "core/lib/cjs/extensions.cjs",
    fn: "installCore",
  },
  {
    name: "injectable-decorators",
    esm: "injectable-decorators/lib/esm/extensions.js",
    cjs: "injectable-decorators/lib/cjs/extensions.cjs",
    fn: "installInjectableDecorators",
  },
  {
    name: "transactional-decorators",
    esm: "transactional-decorators/lib/esm/extensions.js",
    cjs: "transactional-decorators/lib/cjs/extensions.cjs",
    fn: "installTransactionalDecorators",
  },
  {
    name: "for-http",
    esm: "for-http/lib/esm/server/extensions.js",
    cjs: "for-http/lib/cjs/server/extensions.cjs",
    fn: "installForHttp",
  },
  {
    name: "ui-decorators",
    esm: "ui-decorators/lib/esm/extensions.js",
    cjs: "ui-decorators/lib/cjs/extensions.cjs",
    fn: "installUiDecorators",
  },
  {
    name: "for-fabric",
    esm: "for-fabric/lib/esm/shared/extensions.js",
    cjs: "for-fabric/lib/cjs/shared/extensions.cjs",
    fn: "installFabricShared",
  },
  {
    name: "for-nest",
    esm: "for-nest/lib/esm/extensions.js",
    cjs: "for-nest/lib/cjs/extensions.cjs",
    fn: "installForNest",
  },
  {
    name: "for-express",
    esm: "for-express/lib/esm/extensions.js",
    cjs: "for-express/lib/cjs/extensions.cjs",
    fn: "installForExpress",
  },
] as const;

describe("for-nest explicit install contract", () => {
  for (const kind of KINDS) {
    it(`registers security extensions on import while deferring install state (${kind})`, () => {
      const result = runFreshProcess(
        kind,
        `
const valueExports = ${JSON.stringify([
          "installForNest",
          "uninstallForNest",
          "FOR_NEST_EXTENSION",
          "registerNestDecorations",
        ])}.map((name) => [name, typeof mod[name]]);
const initial = {
  auth: typeof ModelBuilder.prototype.Auth,
  hasSupport: Object.prototype.hasOwnProperty.call(ModelBuilder.prototype, "__hasClassDecoratorSupport"),
  version: Metadata.libraries()[mod.PACKAGE_NAME] ?? null,
  forHttp: {
    transformerFor: typeof Adapter.transformerFor,
    flavoursToTransform: typeof Adapter.flavoursToTransform,
    toResponse: typeof Context.prototype.toResponse,
    hooks: typeof Model.hooks,
  },
};
class PreGate {
  list() {
    return 1;
  }
}
integFeatureFlag({ routes: "request" }, "pre.flag")(PreGate);
integFeatureRoute({ hideAs: 403 }, "pre.method.flag")(
  PreGate.prototype,
  "list",
  Object.getOwnPropertyDescriptor(PreGate.prototype, "list")
);
const preGuards = {
  class: (Reflect.getMetadata(GUARDS_METADATA, PreGate) || []).map((g) => g?.name ?? String(g)),
  method: (Reflect.getMetadata(GUARDS_METADATA, PreGate.prototype.list) || []).map((g) => g?.name ?? String(g)),
};
const afterGate = {
  auth: typeof ModelBuilder.prototype.Auth,
  hasSupport: Object.prototype.hasOwnProperty.call(ModelBuilder.prototype, "__hasClassDecoratorSupport"),
  version: Metadata.libraries()[mod.PACKAGE_NAME] ?? null,
  forHttp: {
    transformerFor: typeof Adapter.transformerFor,
    flavoursToTransform: typeof Adapter.flavoursToTransform,
    toResponse: typeof Context.prototype.toResponse,
    hooks: typeof Model.hooks,
  },
};
class PreValidation {
  name;
}
model()(PreValidation);
required()(PreValidation.prototype, "name");
const preSwagger = Reflect.getMetadata("swagger/apiModelProperties", PreValidation.prototype, "name") ?? null;
class PreAuth {}
coreAuth("PreResource")(PreAuth);
console.log("__RESULT__" + JSON.stringify({
  extension: mod.FOR_NEST_EXTENSION,
  exports: Object.fromEntries(valueExports),
  initial,
  preGuards,
  afterGate,
  preSwagger,
  preAuth: Reflect.getMetadata(mod.AUTH_META_KEY, PreAuth) ?? null,
  preInterceptors: (Reflect.getMetadata("__interceptors__", PreAuth) || []).map((i) => i?.name ?? String(i)),
  preSwaggerSecurity: Reflect.getMetadata("swagger/apiSecurity", PreAuth) ?? null,
  version: mod.VERSION,
}));
`
      );
      const deferred = {
        auth: "undefined",
        hasSupport: false,
        version: null,
        forHttp: {
          transformerFor: "undefined",
          flavoursToTransform: "undefined",
          toResponse: "undefined",
          hooks: "undefined",
        },
      };
      expect(result.extension).toBe("@decaf-ts/for-nest");
      expect(result.exports).toEqual({
        installForNest: "function",
        uninstallForNest: "function",
        FOR_NEST_EXTENSION: "string",
        registerNestDecorations: "function",
      });
      expect(result.initial).toEqual(deferred);
      expect(result.preGuards).toEqual({
        class: ["FeatureFlagRouteGuard"],
        method: ["FeatureFlagRouteGuard"],
      });
      expect(result.afterGate).toEqual(deferred);
      expect(result.preSwagger).toBeNull();
      expect(result.preAuth).toBe("PreResource");
      expect(result.preInterceptors).toEqual(["AuthInterceptor"]);
      expect(result.preSwaggerSecurity).toEqual([{ bearer: [] }]);
      expect(result.version).toBeTruthy();
    });

    it(`installs idempotently, disposes/restores and reinstalls (${kind})`, () => {
      const result = runFreshProcess(
        kind,
        `
const originalBuild = ModelBuilder.prototype.build;
const first = mod.installForNest();
const second = mod.installForNest();
const versionDuring = Metadata.libraries()[mod.PACKAGE_NAME] ?? null;
const forHttpInstalled = {
  transformerFor: typeof Adapter.transformerFor,
  flavours: Array.isArray(Adapter.flavoursToTransform?.()) ? Adapter.flavoursToTransform() : null,
  ramTransformer: Adapter.transformerFor?.("ram")?.name ?? null,
  toResponse: typeof Context.prototype.toResponse,
  hooks: typeof Model.hooks,
};
const installed = {
  sameHandle: first === second,
  name: first.name,
  auth: typeof ModelBuilder.prototype.Auth,
  hasSupport: ModelBuilder.prototype.__hasClassDecoratorSupport === true,
};
const builder = ModelBuilder.builder();
builder.setName("ContractModel");
const chained = builder.Auth("ContractResource") === builder;
const built = builder.build();
const builderMeta = Reflect.getMetadata(mod.AUTH_META_KEY, built);

class PostAuth {}
coreAuth("PostResource")(PostAuth);
const postAuth = Reflect.getMetadata(mod.AUTH_META_KEY, PostAuth);
class PostValidation {
  name;
}
model()(PostValidation);
required()(PostValidation.prototype, "name");
const postSwagger = Reflect.getMetadata("swagger/apiModelProperties", PostValidation.prototype, "name");
class PostGate {
  list() {
    return 1;
  }
}
appendRouteGate(PostGate, {
  keys: ["post.flag"],
  match: "any",
  phase: "request",
  hideAs: 404,
  source: "controller",
});
applyRouteGateExtension(PostGate);
const postGuards = (Reflect.getMetadata(GUARDS_METADATA, PostGate) || []).length;

first.dispose();
let disposeTwiceError = null;
try {
  first.dispose();
} catch (error) {
  disposeTwiceError = String(error);
}
const disposed = {
  auth: typeof ModelBuilder.prototype.Auth,
  buildRestored: ModelBuilder.prototype.build === originalBuild,
  hasSupport: Object.prototype.hasOwnProperty.call(ModelBuilder.prototype, "__hasClassDecoratorSupport"),
};
const reinstalledHandle = mod.installForNest();
const reinstalled = {
  fresh: reinstalledHandle !== first,
  sameName: reinstalledHandle.name === first.name,
  auth: typeof ModelBuilder.prototype.Auth,
};
reinstalledHandle.dispose();
mod.uninstallForNest();
mod.uninstallForNest();
const afterUninstall = {
  auth: typeof ModelBuilder.prototype.Auth,
  buildRestored: ModelBuilder.prototype.build === originalBuild,
};
const triggerDecorator = mod.Auth("TriggeredResource");
const decoratorTrigger = {
  auth: typeof ModelBuilder.prototype.Auth,
  returned: typeof triggerDecorator,
};
mod.uninstallForNest();
const afterTriggerUninstall = {
  auth: typeof ModelBuilder.prototype.Auth,
  buildRestored: ModelBuilder.prototype.build === originalBuild,
};
const versionAfterUninstall = Metadata.libraries()[mod.PACKAGE_NAME] ?? null;
console.log("__RESULT__" + JSON.stringify({
  installed,
  versionDuring,
  forHttpInstalled,
  chained,
  builderMeta,
  postAuth,
  postSwagger,
  postGuards,
  disposed,
  disposeTwiceError,
  reinstalled,
  afterUninstall,
  decoratorTrigger,
  afterTriggerUninstall,
  versionAfterUninstall,
  version: mod.VERSION,
}));
`
      );
      expect(result.versionDuring).toBe(result.version);
      expect(result.versionAfterUninstall).toBe(result.version);
      expect(result.forHttpInstalled).toEqual({
        transformerFor: "function",
        flavours: ["ram"],
        ramTransformer: "RamTransformer",
        toResponse: "function",
        hooks: "function",
      });
      expect(result.installed).toEqual({
        sameHandle: true,
        name: "@decaf-ts/for-nest",
        auth: "function",
        hasSupport: true,
      });
      expect(result.chained).toBe(true);
      expect(result.builderMeta).toBe("ContractResource");
      expect(result.postAuth).toBe("PostResource");
      expect(result.postSwagger).toEqual({ required: true });
      expect(result.postGuards).toBe(1);
      expect(result.disposed).toEqual({
        auth: "undefined",
        buildRestored: true,
        hasSupport: false,
      });
      expect(result.disposeTwiceError).toBeNull();
      expect(result.reinstalled).toEqual({
        fresh: true,
        sameName: true,
        auth: "function",
      });
      expect(result.afterUninstall).toEqual({
        auth: "undefined",
        buildRestored: true,
      });
      expect(result.decoratorTrigger).toEqual({
        auth: "function",
        returned: "function",
      });
      expect(result.afterTriggerUninstall).toEqual({
        auth: "undefined",
        buildRestored: true,
      });
    });

    it(`triggers install from every decorator factory (${kind})`, () => {
      const result = runFreshProcess(
        kind,
        `
class TriggerModel {}
const triggers = [
  ["Auth", () => mod.Auth("Product")],
  ["Public", () => mod.Public()],
  ["RequireRoles", () => mod.RequireRoles("admin")],
  ["RequireNamespaces", () => mod.RequireNamespaces("tenant")],
  ["Service", () => mod.Service("token")],
  ["Repository", () => mod.Repository(TriggerModel)],
  ["controllerConfig", () => mod.controllerConfig({})],
  ["expose", () => mod.expose("ram")],
  ["ApiOperationFromModel", () => mod.ApiOperationFromModel(TriggerModel, "GET")],
  ["BulkApiOperationFromModel", () => mod.BulkApiOperationFromModel(TriggerModel, "GET")],
  ["ApiParamsFromModel", () => mod.ApiParamsFromModel([])],
  ["DecafParams", () => mod.DecafParams([])],
  ["UseDecafFilter", () => mod.UseDecafFilter()],
  ["UseDecafHeaders", () => mod.UseDecafHeaders()],
];
const results = {};
for (const [name, invoke] of triggers) {
  mod.uninstallForNest();
  const before = typeof ModelBuilder.prototype.Auth;
  let returnedType = null;
  let error = null;
  try {
    returnedType = typeof invoke();
  } catch (caught) {
    error = String(caught && caught.stack ? caught.stack : caught);
  }
  results[name] = {
    before,
    after: typeof ModelBuilder.prototype.Auth,
    returnedType,
    error,
  };
  mod.uninstallForNest();
}
console.log("__RESULT__" + JSON.stringify(results));
`
      );
      for (const name of TRIGGER_NAMES) {
        expect(result[name]).toEqual({
          before: "undefined",
          after: "function",
          returnedType: "function",
          error: null,
        });
      }
    });

    it(`keeps free functions and migrated DtoFor working without install (${kind})`, () => {
      const result = runFreshProcess(
        kind,
        `
mod.uninstallForNest();
class FreeModel extends Model {
  constructor(arg) {
    super(arg);
  }
}
model()(FreeModel);
tableDecorator("free_contract_models")(FreeModel);
columnDecorator()(FreeModel.prototype, "id");
pkDecorator({ type: String, generated: false })(FreeModel.prototype, "id");
columnDecorator()(FreeModel.prototype, "name");
required()(FreeModel.prototype, "name");
const validation = validationFor(FreeModel, "name");
console.log("__RESULT__" + JSON.stringify({
  authAfterDecorators: typeof ModelBuilder.prototype.Auth,
  tableName: tableName(FreeModel),
  pk: pkFn(FreeModel),
  pkPropsType: typeof pkPropsFn(FreeModel),
  isGenerated: isGenerated(FreeModel, "id"),
  relationsIsArray: Array.isArray(relations(FreeModel)),
  generatedBySequence: generatedBySequence(FreeModel, "id"),
  validationRequired: !!(validation && validation[ValidationKeys.REQUIRED]),
  dtoType: typeof mod.DtoFor(OperationKeys.CREATE, FreeModel),
}));
`
      );
      expect(result).toEqual({
        authAfterDecorators: "undefined",
        tableName: "free_contract_models",
        pk: "id",
        pkPropsType: "object",
        isGenerated: false,
        relationsIsArray: true,
        generatedBySequence: false,
        validationRequired: true,
        dtoType: "function",
      });
    });

    it(`shares ModelBuilder class-decorator support across for-nest and for-express (${kind})`, () => {
      const expressEntry =
        kind === "esm"
          ? pathToFileURL(
              path.resolve(PACKAGE_ROOT, "../for-express/lib/esm/index.js")
            ).href
          : path.resolve(PACKAGE_ROOT, "../for-express/lib/cjs/index.cjs");
      const expressLoad =
        kind === "esm"
          ? `await import(${JSON.stringify(expressEntry)})`
          : `require(${JSON.stringify(expressEntry)})`;
      const result = runFreshProcess(
        kind,
        `
const express = ${expressLoad};
const supportSymbol = Symbol.for("@decaf-ts/class-decorator-support");
const originalBuild = ModelBuilder.prototype.build;
function metaFor(built, key) {
  return Metadata.get(built, key) ?? Reflect.getMetadata(key, built) ?? null;
}
const nestHandle = mod.installForNest();
const expressHandle = express.installForExpress();
const both = {
  refs: ModelBuilder.prototype[supportSymbol]?.refs ?? null,
  hasSupport: ModelBuilder.prototype.__hasClassDecoratorSupport === true,
  auth: typeof ModelBuilder.prototype.Auth,
  decorateClass: typeof ModelBuilder.prototype.decorateClass,
  buildWrapped: ModelBuilder.prototype.build !== originalBuild,
};
const expressBuilder = ModelBuilder.builder();
expressBuilder.setName("SharedExpressModel");
const expressChained = expressBuilder.Auth("ExpressBoth") === expressBuilder;
const expressBuilt = expressBuilder.build();
const expressMetaWhileBoth = metaFor(expressBuilt, express.AUTH_META_KEY);
nestHandle.dispose();
const expressBuilderAfterNest = ModelBuilder.builder();
expressBuilderAfterNest.setName("SharedExpressAfterNestModel");
const expressChainedAfterNest =
  expressBuilderAfterNest.Auth("ExpressAfterNest") === expressBuilderAfterNest;
const expressBuiltAfterNest = expressBuilderAfterNest.build();
const afterNestDispose = {
  refs: ModelBuilder.prototype[supportSymbol]?.refs ?? null,
  hasSupport: ModelBuilder.prototype.__hasClassDecoratorSupport === true,
  auth: typeof ModelBuilder.prototype.Auth,
  decorateClass: typeof ModelBuilder.prototype.decorateClass,
  buildWrapped: ModelBuilder.prototype.build !== originalBuild,
  chained: expressChainedAfterNest,
  meta: metaFor(expressBuiltAfterNest, express.AUTH_META_KEY),
};
expressHandle.dispose();
const afterAllDispose = {
  buildRestored: ModelBuilder.prototype.build === originalBuild,
  hasSupport: Object.prototype.hasOwnProperty.call(ModelBuilder.prototype, "__hasClassDecoratorSupport"),
  supportSymbol: Object.prototype.hasOwnProperty.call(ModelBuilder.prototype, supportSymbol),
  auth: typeof ModelBuilder.prototype.Auth,
  decorateClass: typeof ModelBuilder.prototype.decorateClass,
};
const nestHandle2 = mod.installForNest();
const expressHandle2 = express.installForExpress();
expressHandle2.dispose();
const nestBuilder = ModelBuilder.builder();
nestBuilder.setName("SharedNestModel");
const nestChained = nestBuilder.Auth("NestAfterExpress") === nestBuilder;
const nestBuilt = nestBuilder.build();
const afterExpressDispose = {
  refs: ModelBuilder.prototype[supportSymbol]?.refs ?? null,
  hasSupport: ModelBuilder.prototype.__hasClassDecoratorSupport === true,
  auth: typeof ModelBuilder.prototype.Auth,
  buildWrapped: ModelBuilder.prototype.build !== originalBuild,
  chained: nestChained,
  meta: metaFor(nestBuilt, mod.AUTH_META_KEY),
};
nestHandle2.dispose();
const finalCleanup = {
  buildRestored: ModelBuilder.prototype.build === originalBuild,
  hasSupport: Object.prototype.hasOwnProperty.call(ModelBuilder.prototype, "__hasClassDecoratorSupport"),
  supportSymbol: Object.prototype.hasOwnProperty.call(ModelBuilder.prototype, supportSymbol),
  auth: typeof ModelBuilder.prototype.Auth,
};
console.log("__RESULT__" + JSON.stringify({
  both,
  expressChained,
  expressMetaWhileBoth,
  afterNestDispose,
  afterAllDispose,
  afterExpressDispose,
  finalCleanup,
}));
`
      );
      expect(result.both).toEqual({
        refs: 2,
        hasSupport: true,
        auth: "function",
        decorateClass: "function",
        buildWrapped: true,
      });
      expect(result.expressChained).toBe(true);
      expect(result.expressMetaWhileBoth).toBe("ExpressBoth");
      expect(result.afterNestDispose).toEqual({
        refs: 1,
        hasSupport: true,
        auth: "function",
        decorateClass: "function",
        buildWrapped: true,
        chained: true,
        meta: "ExpressAfterNest",
      });
      expect(result.afterAllDispose).toEqual({
        buildRestored: true,
        hasSupport: false,
        supportSymbol: false,
        auth: "undefined",
        decorateClass: "function",
      });
      expect(result.afterExpressDispose).toEqual({
        refs: 1,
        hasSupport: true,
        auth: "function",
        buildWrapped: true,
        chained: true,
        meta: "NestAfterExpress",
      });
      expect(result.finalCleanup).toEqual({
        buildRestored: true,
        hasSupport: false,
        supportSymbol: false,
        auth: "undefined",
      });
    });

    it(`restores allowReregistration after a throwing registerLibrary (${kind})`, () => {
      for (const spec of REREG_MODULES) {
        const absolute = path.resolve(
          PACKAGE_ROOT,
          "..",
          kind === "esm" ? spec.esm : spec.cjs
        );
        const target =
          kind === "esm" ? pathToFileURL(absolute).href : absolute;
        const metadataImport =
          kind === "esm"
            ? 'const { Metadata } = await import("@decaf-ts/decoration");'
            : 'const { Metadata } = require("@decaf-ts/decoration");';
        const load =
          kind === "esm"
            ? `await import(${JSON.stringify(target)})`
            : `require(${JSON.stringify(target)})`;
        const result = runRawScript(
          kind,
          [
            metadataImport,
            `const loaded = ${load};`,
            "Metadata.allowReregistration(false);",
            "const original = Metadata.registerLibrary;",
            "let error = null;",
            'Metadata.registerLibrary = function () { throw new Error("forced registerLibrary failure"); };',
            "try {",
            `  loaded[${JSON.stringify(spec.fn)}]();`,
            "} catch (caught) {",
            "  error = caught && caught.message ? caught.message : String(caught);",
            "} finally {",
            "  Metadata.registerLibrary = original;",
            "}",
            "const flag = Metadata._allowReRegistration === true;",
            "Metadata.allowReregistration(false);",
            'console.log("__RESULT__" + JSON.stringify({ error, flag }));',
          ].join("\n")
        );
        expect({ module: spec.name, ...result }).toEqual({
          module: spec.name,
          error: expect.stringContaining("forced registerLibrary failure"),
          flag: false,
        });
      }
    });
  }

  it("keeps CLI parse helpers unaffected without install", async () => {
    const { uninstallForNest } = await import("../../src/extensions");
    uninstallForNest();
    const { parseJsonOption, parseDateOption, parseStepRef } = await import(
      "../../src/cli-module"
    );
    const { ModelBuilder } = await import("@decaf-ts/decorator-validation");
    const now = Date.UTC(2026, 0, 1);

    expect(parseJsonOption('{"a":1}', "--payload")).toEqual({ a: 1 });
    expect(parseDateOption("+5m", now)?.getTime()).toBe(now + 300_000);
    expect(parseStepRef("2")).toBe(2);
    expect(parseStepRef("step-2")).toBe("step-2");
    expect((ModelBuilder.prototype as any).Auth).toBeUndefined();
  });
});

type CrossPackageFacade = "nest" | "express";
const CROSS_PACKAGE_INSTALL_ORDERS: ReadonlyArray<
  ReadonlyArray<CrossPackageFacade>
> = [
  ["nest", "express"],
  ["express", "nest"],
];
const CROSS_PACKAGE_DISPOSAL_ORDERS = ["predecessor", "override"] as const;

function crossPackageDisposalScript(
  kind: ModuleKind,
  installOrder: ReadonlyArray<CrossPackageFacade>,
  disposalOrder: "predecessor" | "override"
): string {
  const expressEntry =
    kind === "esm"
      ? pathToFileURL(
          path.resolve(PACKAGE_ROOT, "../for-express/lib/esm/index.js")
        ).href
      : path.resolve(PACKAGE_ROOT, "../for-express/lib/cjs/index.cjs");
  const expressLoad =
    kind === "esm"
      ? `await import(${JSON.stringify(expressEntry)})`
      : `require(${JSON.stringify(expressEntry)})`;
  return `
const nest = mod;
const express = ${expressLoad};
const supportSymbol = Symbol.for("@decaf-ts/class-decorator-support");
const originalBuild = ModelBuilder.prototype.build;
function metaFor(built, key) {
  return Metadata.get(built, key) ?? Reflect.getMetadata(key, built) ?? null;
}
function snapshot() {
  return {
    refs: ModelBuilder.prototype[supportSymbol]?.refs ?? null,
    hasSupportMarker: Object.prototype.hasOwnProperty.call(ModelBuilder.prototype, "__hasClassDecoratorSupport"),
    hasSupport: ModelBuilder.prototype.__hasClassDecoratorSupport === true,
    supportSymbolOwn: Object.prototype.hasOwnProperty.call(ModelBuilder.prototype, supportSymbol),
    auth: typeof ModelBuilder.prototype.Auth,
    buildRestored: ModelBuilder.prototype.build === originalBuild,
    buildWrapped: ModelBuilder.prototype.build !== originalBuild,
    decorateClass: typeof ModelBuilder.prototype.decorateClass,
  };
}
const installOrder = ${JSON.stringify(installOrder)};
const disposalOrder = ${JSON.stringify(disposalOrder)};
const facades = { nest, express };
const handles = {};
for (const name of installOrder) {
  handles[name] = name === "nest" ? nest.installForNest() : express.installForExpress();
}
const afterInstall = snapshot();
let builtCount = 0;
function buildWith(ownerName) {
  const facade = facades[ownerName];
  const builder = ModelBuilder.builder();
  builder.setName("OrderModel" + (++builtCount));
  const chained = builder.Auth("OrderResource") === builder;
  const built = builder.build();
  return { chained, meta: metaFor(built, facade.AUTH_META_KEY) };
}
const bothActive = buildWith(installOrder[1]);
const firstDisposed = disposalOrder === "predecessor" ? installOrder[0] : installOrder[1];
const secondDisposed = disposalOrder === "predecessor" ? installOrder[1] : installOrder[0];
handles[firstDisposed].dispose();
const whileOneActive = snapshot();
const afterFirstDispose = buildWith(secondDisposed);
let firstDisposeTwiceError = null;
try {
  handles[firstDisposed].dispose();
} catch (error) {
  firstDisposeTwiceError = String(error);
}
handles[secondDisposed].dispose();
const afterBothDispose = snapshot();
console.log("__RESULT__" + JSON.stringify({
  installOrder,
  disposalOrder,
  firstDisposed,
  secondDisposed,
  afterInstall,
  bothActive,
  whileOneActive,
  afterFirstDispose,
  firstDisposeTwiceError,
  afterBothDispose,
}));
`;
}

describe("cross-package explicit install override disposal matrix", () => {
  for (const kind of KINDS) {
    for (const installOrder of CROSS_PACKAGE_INSTALL_ORDERS) {
      for (const disposalOrder of CROSS_PACKAGE_DISPOSAL_ORDERS) {
        it(`restores clean ModelBuilder state (${kind}, install ${installOrder.join("->")}, dispose ${disposalOrder})`, () => {
          const result = runFreshProcess(
            kind,
            crossPackageDisposalScript(kind, installOrder, disposalOrder)
          );
          expect(result.installOrder).toEqual(installOrder);
          expect(result.disposalOrder).toBe(disposalOrder);
          expect(result.afterInstall).toEqual({
            refs: 2,
            hasSupportMarker: true,
            hasSupport: true,
            supportSymbolOwn: true,
            auth: "function",
            buildRestored: false,
            buildWrapped: true,
            decorateClass: "function",
          });
          expect(result.bothActive).toEqual({
            chained: true,
            meta: "OrderResource",
          });
          expect(result.whileOneActive).toEqual({
            refs: 1,
            hasSupportMarker: true,
            hasSupport: true,
            supportSymbolOwn: true,
            auth: "function",
            buildRestored: false,
            buildWrapped: true,
            decorateClass: "function",
          });
          expect(result.afterFirstDispose).toEqual({
            chained: true,
            meta: "OrderResource",
          });
          expect(result.firstDisposeTwiceError).toBeNull();
          expect(result.afterBothDispose).toEqual({
            refs: null,
            hasSupportMarker: false,
            hasSupport: false,
            supportSymbolOwn: false,
            auth: "undefined",
            buildRestored: true,
            buildWrapped: false,
            decorateClass: "function",
          });
        });
      }
    }
  }
});
