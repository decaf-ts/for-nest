import "../install-for-nest";
import { jest } from "@jest/globals";
import { it } from "@decaf-ts/for-testing";
import request from "supertest";
import { Test } from "@nestjs/testing";
import { INestApplication } from "@nestjs/common";
import { uses } from "@decaf-ts/decoration";
import { Adapter, column, pk, table } from "@decaf-ts/core";
import { RamAdapter, RamFlavour } from "@decaf-ts/core/ram";
import { Model, model, type ModelArg } from "@decaf-ts/decorator-validation";
import {
  appendRouteGate,
  RamTransformer,
  type RouteGateMetadata,
} from "@decaf-ts/for-http/server";

import {
  DecafCoreModule,
  DecafModule,
  routeGateEvaluatorFromClient,
  setRouteGateEvaluator,
} from "../../src";

/**
 * @summary A request gate configured with `hideAs: 403` answers Forbidden and
 * leaves the route registered (SAA-2432 C3, RG4/RG10 for the Nest adapter).
 * @description Focused single-model suite for the `hideAs: 403` status mapping;
 * see `route-gates.integration.test.ts` for the multi-model isolation scenario
 * and `tests/unit/route-gates-isolation.test.ts` for the cross-model regression.
 */

RamAdapter.decoration();
Adapter.setCurrent(RamFlavour);
jest.setTimeout(180000);

const flags: Record<string, boolean> = { "feature.forbidden": false };

function requestGate(
  keys: string[],
  overrides: Partial<RouteGateMetadata> = {}
): RouteGateMetadata {
  return {
    keys,
    match: "any",
    phase: "request",
    hideAs: 404,
    source: "model",
    ...overrides,
  };
}

@uses(RamFlavour)
@table("rg-forbidden-only-model")
@model()
class ForbiddenOnlyModel extends Model {
  @pk({ type: String, generated: false })
  id!: string;

  @column()
  name!: string;

  constructor(arg?: ModelArg<ForbiddenOnlyModel>) {
    super(arg);
  }
}
appendRouteGate(
  ForbiddenOnlyModel,
  requestGate(["feature.forbidden"], { source: "model", hideAs: 403 })
);

function registerEvaluator(): void {
  setRouteGateEvaluator(
    routeGateEvaluatorFromClient({
      getBooleanValue: (key: string) => flags[key] === true,
    })
  );
}

describe("for-nest hideAs 403 route gate", () => {
  let app: INestApplication;

  beforeAll(async () => {
    registerEvaluator();
    Adapter._cache = {};
    (DecafCoreModule as any)._persistence = undefined;
    const moduleRef = await Test.createTestingModule({
      imports: [
        DecafModule.forRootAsync({
          conf: [[RamAdapter, {}, new RamTransformer()]],
          autoControllers: true,
          autoServices: false,
        }),
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    setRouteGateEvaluator(undefined);
  });

  it("answers 403 while the flag is off and 201 once it is on", async () => {
    const denied = await request(app.getHttpServer())
      .post("/rg-forbidden-only-model")
      .send({ id: "f1", name: "denied" });
    expect(denied.status).toBe(403);

    flags["feature.forbidden"] = true;
    const allowed = await request(app.getHttpServer())
      .post("/rg-forbidden-only-model")
      .send({ id: "f2", name: "allowed" });
    expect(allowed.status).toBe(201);
    flags["feature.forbidden"] = false;
  });
});
