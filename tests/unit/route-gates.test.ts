import "../install-for-nest";
import { jest } from "@jest/globals";
import { it } from "@decaf-ts/for-testing";
import fs from "node:fs";
import path from "node:path";
import { Reflector } from "@nestjs/core";
import { ForbiddenException, NotFoundException } from "@nestjs/common";
import {
  GUARDS_METADATA,
  METHOD_METADATA,
} from "@nestjs/common/constants";
import { Metadata } from "@decaf-ts/decoration";
import { Adapter, column, pk, table } from "@decaf-ts/core";
import { RamAdapter, RamFlavour } from "@decaf-ts/core/ram";
import { Model, model, type ModelArg } from "@decaf-ts/decorator-validation";
import {
  appendRouteGate,
  applyRouteGateExtension,
  evaluateRequestRouteGates,
  ModelControllerFactory as ModelControllerFactoryProbe,
  routeGatesFor,
  type RouteGateMetadata,
  type ServerRoute,
} from "@decaf-ts/for-http/server";

import { FeatureFlagRouteGuard } from "../../src/route-gates/FeatureFlagRouteGuard";
import {
  getRouteGateEvaluator,
  routeGateEvaluatorFromClient,
  setRouteGateEvaluator,
} from "../../src/route-gates/evaluator";
import { FromModelController } from "../../src/decaf-model/FromModelController";
import * as ForNest from "../../src";

/**
 * @summary Route-gate enforcement for the Nest adapter (SAA-2432 C3, §7.8
 * RG1, RG2, RG7, RG9, RG11, RG12, RG14).
 * @description The `@featureFlag` / `@featureRoute` decorators themselves live
 * in `@decaf-ts/integrations` and are covered there. This suite drives the
 * `for-nest` extension with the exact metadata those decorators emit
 * (`appendRouteGate` + `applyRouteGateExtension`) so the Nest-side behavior is
 * verified without importing the integrations package (no direct dependency).
 */

RamAdapter.decoration();
Adapter.setCurrent(RamFlavour);
new RamAdapter();

function requestGate(
  keys: string[],
  overrides: Partial<RouteGateMetadata> = {}
): RouteGateMetadata {
  return {
    keys,
    match: "any",
    phase: "request",
    hideAs: 404,
    source: "controller",
    ...overrides,
  };
}

function bootstrapGate(
  keys: string[],
  overrides: Partial<RouteGateMetadata> = {}
): RouteGateMetadata {
  return {
    keys,
    match: "any",
    phase: "bootstrap",
    hideAs: 404,
    source: "model",
    ...overrides,
  };
}

/**
 * Mirrors the decorator-side call sequence: write the gate metadata, then run
 * the shared extension hook. `@featureFlag` and `@featureRoute` do exactly this
 * after computing their rule/options.
 */
function applyRouteGate(
  target: any,
  gate: RouteGateMetadata,
  propertyKey?: string | symbol,
  descriptor?: PropertyDescriptor
): void {
  appendRouteGate(target, gate, propertyKey);
  applyRouteGateExtension(target, propertyKey, descriptor);
}

function executionContext(
  controller: any,
  handler: (...args: any[]) => any,
  request: any = { headers: {}, body: {} },
  response: any = {}
): any {
  return {
    getClass: () => controller,
    getHandler: () => handler,
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
  };
}

function routeAwareMethods(controller: any): string[] {
  const proto = controller.prototype ?? controller;
  return Object.getOwnPropertyNames(proto).filter((name) => {
    if (name === "constructor") return false;
    const descriptor = Object.getOwnPropertyDescriptor(proto, name);
    if (!descriptor || typeof descriptor.value !== "function") return false;
    return typeof Reflect.getMetadata(METHOD_METADATA, descriptor.value) !==
      "undefined";
  });
}

describe("for-nest route gates (SAA-2432 C3)", () => {
  beforeEach(() => {
    setRouteGateEvaluator(undefined);
  });

  afterEach(() => {
    setRouteGateEvaluator(undefined);
    jest.restoreAllMocks();
  });

  describe("public surface", () => {
    it("exports the guard, evaluator registry and extension entrypoint", () => {
      expect(ForNest.FeatureFlagRouteGuard).toBe(FeatureFlagRouteGuard);
      expect(typeof ForNest.setRouteGateEvaluator).toBe("function");
      expect(typeof ForNest.getRouteGateEvaluator).toBe("function");
      expect(typeof ForNest.routeGateEvaluatorFromClient).toBe("function");
      expect(typeof ForNest.registerFeatureFlagRouteGuardExtension).toBe(
        "function"
      );
    });
  });

  describe("evaluator registry", () => {
    it("stores and clears the app-injected evaluator", () => {
      expect(getRouteGateEvaluator()).toBeUndefined();
      const evaluator = () => true;
      setRouteGateEvaluator(evaluator);
      expect(getRouteGateEvaluator()).toBe(evaluator);
      setRouteGateEvaluator(undefined);
      expect(getRouteGateEvaluator()).toBeUndefined();
    });

    it("adapts an OpenFeature-shaped client with any/all matching", async () => {
      const client = {
        getBooleanValue: (key: string) => key === "beta",
      };
      const evaluator = routeGateEvaluatorFromClient(client);
      const context = { phase: "request" as const };

      expect(
        await evaluator(requestGate(["alpha", "beta"], { match: "any" }), context)
      ).toBe(true);
      expect(
        await evaluator(requestGate(["alpha", "beta"], { match: "all" }), context)
      ).toBe(false);
      expect(
        await evaluator(requestGate(["beta"], { match: "all" }), context)
      ).toBe(true);
    });
  });

  describe("FeatureFlagRouteGuard", () => {
    it("RG11: an ungated controller short-circuits true before evaluation", async () => {
      class UngatedController {
        public list() {
          return "ok";
        }
      }
      const evaluator = jest.fn(() => false);
      setRouteGateEvaluator(evaluator);

      const guard = new FeatureFlagRouteGuard(new Reflector());
      await expect(
        guard.canActivate(
          executionContext(UngatedController, UngatedController.prototype.list)
        )
      ).resolves.toBe(true);
      expect(evaluator).not.toHaveBeenCalled();
    });

    it("allows a request when the evaluator accepts the gate", async () => {
      class AllowedController {
        public list() {
          return "ok";
        }
      }
      applyRouteGate(AllowedController, requestGate(["alpha"]));
      setRouteGateEvaluator(() => true);

      const guard = new FeatureFlagRouteGuard(new Reflector());
      await expect(
        guard.canActivate(
          executionContext(AllowedController, AllowedController.prototype.list)
        )
      ).resolves.toBe(true);
    });

    it("denies with 404 by default and 403 when hideAs is set", async () => {
      class DefaultDeny {
        public list() {
          return "ok";
        }
      }
      applyRouteGate(DefaultDeny, requestGate(["alpha"]));
      setRouteGateEvaluator(() => false);

      const guard = new FeatureFlagRouteGuard(new Reflector());
      await expect(
        guard.canActivate(
          executionContext(DefaultDeny, DefaultDeny.prototype.list)
        )
      ).rejects.toBeInstanceOf(NotFoundException);

      class ForbiddenDeny {
        public list() {
          return "ok";
        }
      }
      applyRouteGate(
        ForbiddenDeny,
        requestGate(["alpha"], { hideAs: 403 })
      );

      await expect(
        guard.canActivate(
          executionContext(ForbiddenDeny, ForbiddenDeny.prototype.list)
        )
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it("fails closed when the evaluator throws", async () => {
      class ThrowingController {
        public list() {
          return "ok";
        }
      }
      applyRouteGate(ThrowingController, requestGate(["alpha"]));
      setRouteGateEvaluator(() => {
        throw new Error("provider exploded");
      });

      const guard = new FeatureFlagRouteGuard(new Reflector());
      await expect(
        guard.canActivate(
          executionContext(
            ThrowingController,
            ThrowingController.prototype.list
          )
        )
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it("fails closed when no evaluator is registered", async () => {
      class NoEvaluatorController {
        public list() {
          return "ok";
        }
      }
      applyRouteGate(NoEvaluatorController, requestGate(["alpha"]));

      const guard = new FeatureFlagRouteGuard(new Reflector());
      await expect(
        guard.canActivate(
          executionContext(
            NoEvaluatorController,
            NoEvaluatorController.prototype.list
          )
        )
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it("logs route.gate.denied without the request body", async () => {
      class LoggingController {
        public list() {
          return "ok";
        }
      }
      applyRouteGate(LoggingController, requestGate(["alpha"]));
      setRouteGateEvaluator(() => false);

      const log = (FeatureFlagRouteGuard as any).log;
      const warn = jest.spyOn(log, "warn").mockImplementation(() => undefined);

      const guard = new FeatureFlagRouteGuard(new Reflector());
      await expect(
        guard.canActivate(
          executionContext(
            LoggingController,
            LoggingController.prototype.list,
            { headers: {}, body: { secret: "do-not-log" } }
          )
        )
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(warn).toHaveBeenCalledTimes(1);
      const message = String(warn.mock.calls[0][0]);
      expect(message).toContain("route.gate.denied");
      expect(message).toContain("alpha");
      expect(message).not.toContain("do-not-log");
    });
  });

  describe("Nest extension", () => {
    it("RG1: attaches UseGuards to request-gate targets only", () => {
      class ClassGated {
        public list() {
          return "ok";
        }
      }
      applyRouteGate(ClassGated, requestGate(["alpha"]));
      expect(Reflect.getMetadata(GUARDS_METADATA, ClassGated)).toContain(
        FeatureFlagRouteGuard
      );

      class MethodGated {
        public list() {
          return "ok";
        }
      }
      const descriptor = Object.getOwnPropertyDescriptor(
        MethodGated.prototype,
        "list"
      )!;
      applyRouteGate(MethodGated, requestGate(["beta"]), "list", descriptor);
      expect(
        Reflect.getMetadata(GUARDS_METADATA, MethodGated.prototype.list)
      ).toContain(FeatureFlagRouteGuard);

      // A plain model property with only a UI gate must not gain an HTTP guard.
      class UiOnlyModel extends Model {
        public internalNote!: string;
      }
      Metadata.set(
        UiOnlyModel,
        Metadata.key("ui", "properties", "internalNote", "visibility-gates"),
        [{ id: "ui-only", kind: "show", predicate: () => true }]
      );
      applyRouteGateExtension(UiOnlyModel.prototype, "internalNote", undefined);
      expect(
        Reflect.getMetadata(GUARDS_METADATA, UiOnlyModel.prototype)
      ).toBeUndefined();
      expect(Reflect.getMetadata(GUARDS_METADATA, UiOnlyModel)).toBeUndefined();

      // A method carrying only a UI gate (descriptor, no route gate) is skipped.
      class UiOnlyMethod {
        public list() {
          return "ok";
        }
      }
      const methodDescriptor = Object.getOwnPropertyDescriptor(
        UiOnlyMethod.prototype,
        "list"
      )!;
      applyRouteGateExtension(
        UiOnlyMethod.prototype,
        "list",
        methodDescriptor
      );
      expect(
        Reflect.getMetadata(GUARDS_METADATA, UiOnlyMethod.prototype.list)
      ).toBeUndefined();
    });

    it("RG2: class and method gates AND together, independent of order", async () => {
      class CombinedController {
        public list() {
          return "ok";
        }
      }
      const methodDescriptor = Object.getOwnPropertyDescriptor(
        CombinedController.prototype,
        "list"
      )!;

      // Apply the method gate first, then the class gate (reversed order).
      applyRouteGate(CombinedController, requestGate(["beta"]), "list", methodDescriptor);
      applyRouteGate(CombinedController, requestGate(["alpha"]));

      const keys = routeGatesFor(CombinedController, "list")
        .map((gate) => gate.keys.join(","))
        .sort();
      expect(keys).toEqual(["alpha", "beta"]);

      const values = { alpha: true, beta: true };
      setRouteGateEvaluator((gate) => gate.keys.every((key) => values[key]));

      const guard = new FeatureFlagRouteGuard(new Reflector());
      const context = () =>
        executionContext(CombinedController, CombinedController.prototype.list);

      await expect(guard.canActivate(context())).resolves.toBe(true);

      values.beta = false;
      await expect(guard.canActivate(context())).rejects.toBeInstanceOf(
        NotFoundException
      );

      values.beta = true;
      values.alpha = false;
      await expect(guard.canActivate(context())).rejects.toBeInstanceOf(
        NotFoundException
      );
    });

    it("RG2: stacked class decorators keep both gates and attach the guard once", () => {
      class StackedController {
        public list() {
          return "ok";
        }
      }
      applyRouteGate(StackedController, requestGate(["alpha"]));
      applyRouteGate(StackedController, requestGate(["beta"]));

      const gates = routeGatesFor(StackedController);
      expect(gates).toHaveLength(2);
      expect(gates.map((gate) => gate.keys[0]).sort()).toEqual([
        "alpha",
        "beta",
      ]);

      const guards = Reflect.getMetadata(
        GUARDS_METADATA,
        StackedController
      ) as any[];
      expect(guards.filter((entry) => entry === FeatureFlagRouteGuard)).toHaveLength(
        1
      );
    });

    it("RG9: request-gate metadata drives the extension; featureRoute adds no UI gate", () => {
      // `featureRoute`-style metadata: route gate only, no UI gate.
      class RouteOnly {
        public list() {
          return "ok";
        }
      }
      const descriptor = Object.getOwnPropertyDescriptor(
        RouteOnly.prototype,
        "list"
      )!;
      applyRouteGate(
        RouteOnly,
        requestGate(["alpha"], { source: "repository" }),
        "list",
        descriptor
      );
      expect(
        Reflect.getMetadata(GUARDS_METADATA, RouteOnly.prototype.list)
      ).toContain(FeatureFlagRouteGuard);
      expect(
        Metadata.get(RouteOnly, Metadata.key("ui", "visibility-gates"))
      ).toBeUndefined();

      // `featureFlag`-style metadata also exposes a UI gate; the guard is still
      // attached because the request route gate is present.
      class FlagAndUi {
        public list() {
          return "ok";
        }
      }
      Metadata.set(FlagAndUi, Metadata.key("ui", "visibility-gates"), [
        { id: "flag-ui", kind: "show", predicate: () => true },
      ]);
      applyRouteGate(FlagAndUi, requestGate(["alpha"]));
      expect(Reflect.getMetadata(GUARDS_METADATA, FlagAndUi)).toContain(
        FeatureFlagRouteGuard
      );
    });
  });

  describe("RG13 shared decision parity", () => {
    it("matches the shared for-http request-gate decision for the same gate and client", async () => {
      const gate = requestGate(["alpha", "beta"], {
        match: "all",
        hideAs: 403,
      });
      const values = { alpha: true, beta: false };
      const evaluator = routeGateEvaluatorFromClient({
        getBooleanValue: (key: string) => values[key as "alpha" | "beta"],
      });

      const shared = await evaluateRequestRouteGates(
        [gate],
        { controller: {}, method: "list", route: { method: "GET", path: "/" } },
        evaluator
      );
      expect(shared).toEqual({ allowed: false, hideAs: 403 });

      class ParityController {
        public list() {
          return "ok";
        }
      }
      applyRouteGate(ParityController, gate);
      setRouteGateEvaluator(evaluator);

      const guard = new FeatureFlagRouteGuard(new Reflector());
      await expect(
        guard.canActivate(
          executionContext(ParityController, ParityController.prototype.list)
        )
      ).rejects.toBeInstanceOf(ForbiddenException);

      values.beta = true;
      const allowedShared = await evaluateRequestRouteGates(
        [gate],
        { controller: {}, method: "list", route: { method: "GET", path: "/" } },
        evaluator
      );
      expect(allowedShared.allowed).toBe(true);
      await expect(
        guard.canActivate(
          executionContext(ParityController, ParityController.prototype.list)
        )
      ).resolves.toBe(true);
    });
  });

  describe("generated controllers and server routes", () => {
    @table("rg-unit-gated-model")
    @model()
    class GatedModel extends Model {
      @pk({ type: String, generated: false })
      id!: string;

      @column()
      name!: string;

      constructor(arg?: ModelArg<GatedModel>) {
        super(arg);
      }
    }

    class GatedRepository {
      class = GatedModel;

      findCustom() {
        return "ok";
      }
    }

    it("RG7: a generated controller attaches the guard to every gated route", () => {
      appendRouteGate(
        GatedModel,
        requestGate(["model.flag"], { source: "model" })
      );

      const Controller = FromModelController.create(GatedModel);
      const methods = routeAwareMethods(Controller);
      expect(methods.length).toBeGreaterThan(0);

      for (const method of methods) {
        const handler = (Controller.prototype as any)[method] as Function;
        expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toContain(
          FeatureFlagRouteGuard
        );
        expect(routeGatesFor(Controller, method).length).toBeGreaterThan(0);
      }
    });

    it("RG12: gate metadata stays off ServerRoute and bootstrap-denial removes routes", () => {
      const FactoryController = ModelControllerFactoryProbe.create(
        GatedModel,
        FromModelController.getPersistence(GatedModel)
      );
      const routes = (FactoryController as any).__routes__ as ServerRoute[];
      expect(routes.length).toBeGreaterThan(0);
      for (const route of routes) {
        const record = route as unknown as Record<string, unknown>;
        expect(record.gates).toBeUndefined();
        expect(record.routeGates).toBeUndefined();
        expect(record.gateMetadata).toBeUndefined();
      }

      @table("rg-unit-bootstrap-model")
      @model()
      class BootstrapGatedModel extends Model {
        @pk({ type: String, generated: false })
        id!: string;

        @column()
        name!: string;

        constructor(arg?: ModelArg<BootstrapGatedModel>) {
          super(arg);
        }
      }
      appendRouteGate(
        BootstrapGatedModel,
        bootstrapGate(["bootstrap.flag"])
      );

      setRouteGateEvaluator(() => false);
      const denied = FromModelController.create(BootstrapGatedModel);
      expect(routeAwareMethods(denied)).toHaveLength(0);

      setRouteGateEvaluator(() => true);
      const allowed = FromModelController.create(BootstrapGatedModel);
      expect(routeAwareMethods(allowed).length).toBeGreaterThan(0);
    });

    it("resolveRouteGates combines model and repository member gates", () => {
      @table("rg-unit-resolved-model")
      @model()
      class ResolvedModel extends Model {
        @pk({ type: String, generated: false })
        id!: string;

        @column()
        name!: string;

        constructor(arg?: ModelArg<ResolvedModel>) {
          super(arg);
        }
      }
      appendRouteGate(
        ResolvedModel,
        requestGate(["model.flag"], { source: "model" })
      );
      class ResolvedRepository {
        class = ResolvedModel;

        findCustom() {
          return "ok";
        }
      }
      appendRouteGate(
        ResolvedRepository,
        requestGate(["repo.flag"], { source: "repository" }),
        "findCustom"
      );

      const route = {
        method: "GET",
        path: "custom",
        implementation: { name: "findCustom" },
      } as unknown as ServerRoute;

      const repository = new ResolvedRepository();
      const gates = FromModelController.resolveRouteGates(
        ResolvedModel,
        repository,
        route
      );
      expect(gates.map((gate) => gate.keys[0]).sort()).toEqual([
        "model.flag",
        "repo.flag",
      ]);

      // Deduplicated when the same gate is declared twice.
      const deduped = FromModelController.resolveRouteGates(
        ResolvedModel,
        repository,
        route
      );
      expect(deduped).toHaveLength(2);
    });
  });

  describe("RG14 adapter isolation", () => {
    it("for-nest source does not import @decaf-ts/integrations", () => {
      const offenders = scanForImport(
        path.resolve(process.cwd(), "src"),
        "@decaf-ts/integrations"
      );
      expect(offenders).toEqual([]);
    });
  });
});

function scanForImport(dir: string, moduleName: string): string[] {
  const hits: string[] = [];
  const pattern = new RegExp(
    `(?:from\\s*|require\\(\\s*|import\\(\\s*)["']${moduleName.replace(
      /[.*+?^${}()|[\]\\]/g,
      "\\$&"
    )}["']`
  );
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      hits.push(...scanForImport(full, moduleName));
    } else if (entry.isFile() && /\.(ts|tsx|js|mjs|cjs)$/.test(entry.name)) {
      const content = fs.readFileSync(full, "utf8");
      if (pattern.test(content)) hits.push(full);
    }
  }
  return hits;
}
