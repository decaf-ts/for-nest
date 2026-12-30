import "../../src";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import { it } from "@decaf-ts/for-testing";
import request from "supertest";
import { Test } from "@nestjs/testing";
import { Controller, Get, INestApplication } from "@nestjs/common";
import { GUARDS_METADATA } from "@nestjs/common/constants";
import { DecoratorCategories, Metadata } from "@decaf-ts/decoration";
import { ModelBuilder } from "@decaf-ts/decorator-validation";
import { PACKAGE_NAME, VERSION } from "../../src/version";
import {
  routeGateEvaluatorFromClient,
  setRouteGateEvaluator,
} from "../../src/route-gates/evaluator";

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
const INTEGRATIONS_ENTRY = path.resolve(
  CURRENT_DIR,
  "../../../integrations/lib/esm/feature-flags/decorators.js"
);
const LINKED_DECORATION = path.resolve(
  CURRENT_DIR,
  "../../node_modules/@decaf-ts/decoration"
);
const HAS_LINKED_INTEGRATIONS =
  fs.existsSync(INTEGRATIONS_ENTRY) &&
  fs.existsSync(LINKED_DECORATION) &&
  fs.lstatSync(LINKED_DECORATION).isSymbolicLink();

const noopDecorator = () => (..._args: any[]) => undefined;
let featureFlag: any = noopDecorator;
let featureRoute: any = noopDecorator;
if (HAS_LINKED_INTEGRATIONS) {
  // @ts-ignore - workspace sibling built entrypoint (not a published for-nest dependency)
  const featureFlagModule: any = await import(
    "../../../integrations/lib/esm/feature-flags/decorators.js"
  );
  featureFlag = featureFlagModule.featureFlag;
  featureRoute = featureFlagModule.featureRoute;
}

/**
 * @summary SAA-5946 fail-closed import-order regression for Nest route gates.
 * @description Both controllers are decorated at module-evaluation time, before
 * any `DecafModule.forRootAsync()` call. Importing the `@decaf-ts/for-nest`
 * root must already have registered the feature-flag route-gate extension and
 * the import-time Nest overrides (library, `@auth` decoration, ModelBuilder
 * `Auth` helper) so `@featureFlag` / `@featureRoute` attach
 * `FeatureFlagRouteGuard` to the class and method. Booting a plain Nest testing
 * module (no Decaf bootstrap) then proves flag-off requests are denied and
 * flag-on requests succeed, i.e. the decorators did not fail open.
 */

@Controller("import-order-class")
@featureFlag({ routes: "request" }, "feature.import.class")
class PreInstallClassGatedController {
  @Get()
  list() {
    return { ok: true, scope: "class" };
  }
}

@Controller("import-order-method")
class PreInstallMethodGatedController {
  @Get()
  @featureRoute({ hideAs: 403 }, "feature.import.method")
  list() {
    return { ok: true, scope: "method" };
  }
}

(HAS_LINKED_INTEGRATIONS ? describe : describe.skip)("for-nest route-gate import-order fail-closed contract (SAA-5946)", () => {
  const flags: Record<string, boolean> = {};
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [
        PreInstallClassGatedController,
        PreInstallMethodGatedController,
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    setRouteGateEvaluator(undefined);
    if (app) await app.close();
  });

  beforeEach(() => {
    for (const key of Object.keys(flags)) delete flags[key];
    setRouteGateEvaluator(
      routeGateEvaluatorFromClient({
        getBooleanValue: (key: string) => flags[key] === true,
      })
    );
  });

  it("attaches guard metadata and import-time framework wiring before any DecafModule bootstrap", () => {
    const classGuards = (
      Reflect.getMetadata(GUARDS_METADATA, PreInstallClassGatedController) || []
    ).map((guard: any) => guard?.name ?? String(guard));
    const methodGuards = (
      Reflect.getMetadata(
        GUARDS_METADATA,
        PreInstallMethodGatedController.prototype.list
      ) || []
    ).map((guard: any) => guard?.name ?? String(guard));

    expect(classGuards).toEqual(["FeatureFlagRouteGuard"]);
    expect(methodGuards).toEqual(["FeatureFlagRouteGuard"]);
    expect(
      typeof (
        Metadata.decorators(
          DecoratorCategories.MODEL_BUILDER
        ) as Record<string, unknown>
      ).Auth
    ).toBe("function");
    expect(typeof (ModelBuilder.builder() as any).Auth).toBe("function");
    expect(Metadata.libraries()[PACKAGE_NAME]).toBe(VERSION);
  });

  it("denies a class-gated route 404 when the flag is off and allows it when on", async () => {
    flags["feature.import.class"] = false;
    await request(app.getHttpServer())
      .get("/import-order-class")
      .expect(404);

    flags["feature.import.class"] = true;
    const response = await request(app.getHttpServer())
      .get("/import-order-class")
      .expect(200);
    expect(response.body).toEqual({ ok: true, scope: "class" });
  });

  it("denies a method-gated route with the configured 403 when off and allows it when on", async () => {
    flags["feature.import.method"] = false;
    await request(app.getHttpServer())
      .get("/import-order-method")
      .expect(403);

    flags["feature.import.method"] = true;
    const response = await request(app.getHttpServer())
      .get("/import-order-method")
      .expect(200);
    expect(response.body).toEqual({ ok: true, scope: "method" });
  });
});
