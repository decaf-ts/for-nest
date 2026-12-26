import "../../src";
import { it } from "@decaf-ts/for-testing";
import request from "supertest";
import { Test } from "@nestjs/testing";
import { Controller, Get, INestApplication } from "@nestjs/common";
import { GUARDS_METADATA } from "@nestjs/common/constants";
import { Metadata } from "@decaf-ts/decoration";
import { ModelBuilder } from "@decaf-ts/decorator-validation";
import {
  routeGateEvaluatorFromClient,
  setRouteGateEvaluator,
} from "../../src/route-gates/evaluator";

// @ts-ignore - workspace sibling built entrypoint (not a published for-nest dependency)
import * as featureFlagModule from "../../../integrations/lib/esm/feature-flags/decorators.js";

const { featureFlag, featureRoute } = featureFlagModule as any;

/**
 * @summary SAA-5946 fail-closed import-order regression for Nest route gates.
 * @description Both controllers are decorated at module-evaluation time, before
 * any `installForNest()` or `DecafModule.forRootAsync()` call. Importing the
 * `@decaf-ts/for-nest` root must already have registered the feature-flag
 * route-gate extension so `@featureFlag` / `@featureRoute` attach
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

describe("for-nest route-gate import-order fail-closed contract (SAA-5946)", () => {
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

  it("attaches guard metadata before any installForNest/DecafModule bootstrap", () => {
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
    expect((ModelBuilder.prototype as any).Auth).toBeUndefined();
    expect(Metadata.libraries()["@decaf-ts/for-nest"] ?? null).toBeNull();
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
