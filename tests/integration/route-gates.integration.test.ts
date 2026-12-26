import "../install-for-nest";
import { jest } from "@jest/globals";
import { it } from "@decaf-ts/for-testing";
import request from "supertest";
import { Test } from "@nestjs/testing";
import { Controller, Get, INestApplication } from "@nestjs/common";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { OpenAPIObject } from "@nestjs/swagger/dist/interfaces/index";
import { uses } from "@decaf-ts/decoration";
import {
  Adapter,
  column,
  pk,
  repository,
  Repository,
  route,
  table,
} from "@decaf-ts/core";
import { RamAdapter, RamFlavour } from "@decaf-ts/core/ram";
import { Model, model, type ModelArg } from "@decaf-ts/decorator-validation";
import {
  appendRouteGate,
  applyRouteGateExtension,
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
 * @summary End-to-end Nest enforcement of boot/request route gates
 * (SAA-2432 C3, §7.8 RG7, RG10, RG11, RG12).
 * @description Boots a real `DecafModule` Nest application over the RAM
 * adapter with a mutable fake flag client, then proves: bootstrap denial
 * removes the route (and its Swagger entry) for good, request denial survives
 * startup and flips per request without a restart, `hideAs` maps to 403/404,
 * and a hand-written controller is guarded by the extension.
 *
 * All models are co-exposed in a single app on purpose. Generated controllers
 * used to share one Decaf `Metadata` bucket (`DynamicModelController`), which
 * leaked gates across models and made a route answer 403 from another model's
 * gate. `FromModelController.create` now names each generated controller per
 * model, so cross-model isolation and the real multi-model scenario are
 * asserted directly instead of isolating app model exposure.
 */

RamAdapter.decoration();
Adapter.setCurrent(RamFlavour);
jest.setTimeout(180000);

const flags: Record<string, boolean> = {};

function registerEvaluator(): void {
  setRouteGateEvaluator(
    routeGateEvaluatorFromClient({
      getBooleanValue: (key: string) => flags[key] === true,
    })
  );
}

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

@uses(RamFlavour)
@table("rg-request-model")
@model()
class RequestGateModel extends Model {
  @pk({ type: String, generated: false })
  id!: string;

  @column()
  name!: string;

  constructor(arg?: ModelArg<RequestGateModel>) {
    super(arg);
  }
}
appendRouteGate(
  RequestGateModel,
  requestGate(["feature.request"], { source: "model" })
);

@uses(RamFlavour)
@table("rg-forbidden-model")
@model()
class ForbiddenGateModel extends Model {
  @pk({ type: String, generated: false })
  id!: string;

  @column()
  name!: string;

  constructor(arg?: ModelArg<ForbiddenGateModel>) {
    super(arg);
  }
}
appendRouteGate(
  ForbiddenGateModel,
  requestGate(["feature.forbidden"], { source: "model", hideAs: 403 })
);

@uses(RamFlavour)
@table("rg-bootstrap-model")
@model()
class BootstrapGateModel extends Model {
  @pk({ type: String, generated: false })
  id!: string;

  @column()
  name!: string;

  constructor(arg?: ModelArg<BootstrapGateModel>) {
    super(arg);
  }
}
appendRouteGate(
  BootstrapGateModel,
  bootstrapGate(["feature.bootstrap"], { source: "model" })
);

@uses(RamFlavour)
@table("rg-repo-gate-model")
@model()
class RepoGateModel extends Model {
  @pk({ type: String, generated: false })
  id!: string;

  @column()
  name!: string;

  constructor(arg?: ModelArg<RepoGateModel>) {
    super(arg);
  }
}
appendRouteGate(
  RepoGateModel,
  requestGate(["feature.repo.model"], { source: "model" })
);

@repository(RepoGateModel)
class RepoGateRepository extends Repository<
  RepoGateModel,
  Adapter<any, any, any, any>
> {
  constructor(adapter: Adapter<any, any, any, any>) {
    super(adapter, RepoGateModel);
  }

  @route("POST", "repo-create")
  repoGatedCreate(payload?: unknown) {
    return { ok: true, payload };
  }
}
appendRouteGate(
  RepoGateRepository,
  requestGate(["feature.repo.member"], { source: "repository" }),
  "repoGatedCreate"
);

@Controller("rg-manual")
class ManualGatedController {
  @Get()
  list() {
    return { ok: true };
  }
}
appendRouteGate(
  ManualGatedController,
  requestGate(["feature.manual"], { source: "controller" })
);
applyRouteGateExtension(ManualGatedController);

function resetPersistence(): void {
  Adapter._cache = {};
  (DecafCoreModule as any)._persistence = undefined;
}

async function buildApp(): Promise<INestApplication> {
  resetPersistence();
  const moduleRef = await Test.createTestingModule({
    imports: [
      DecafModule.forRootAsync({
        conf: [[RamAdapter, {}, new RamTransformer()]],
        autoControllers: true,
        autoServices: false,
      }),
    ],
    controllers: [ManualGatedController],
  }).compile();

  const app = moduleRef.createNestApplication();
  // Deliberately no DecafExceptionFilter: it remaps Nest `NotFoundException` to
  // 406 (its long-standing "unknown route" convention), which would mask the
  // guard's own 404/403 hide status. The guard's status mapping is verified here.
  await app.init();
  return app;
}

function swaggerFor(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle("route gates")
    .setVersion("1")
    .build();
  return SwaggerModule.createDocument(app, config);
}

function resetFlags(): void {
  for (const key of Object.keys(flags)) flags[key] = false;
}

describe("for-nest route gates integration (SAA-2432 C3)", () => {
  describe("cross-model isolation and request gates", () => {
    let app: INestApplication;
    let openApi: OpenAPIObject;

    beforeAll(async () => {
      resetFlags();
      flags["feature.bootstrap"] = false;
      registerEvaluator();
      app = await buildApp();
      openApi = swaggerFor(app);
    });

    afterAll(async () => {
      await app?.close();
      setRouteGateEvaluator(undefined);
    });

    it("RG12: bootstrap-denied route is absent from HTTP and Swagger", async () => {
      // Other models are co-exposed and unaffected; only the bootstrap-gated
      // route is removed from the module and its Swagger entry.
      expect(openApi.paths["/rg-request-model"]?.post).toBeDefined();
      expect(openApi.paths["/rg-bootstrap-model"]).toBeUndefined();
      const response = await request(app.getHttpServer())
        .post("/rg-bootstrap-model")
        .send({ id: "b1", name: "blocked" });
      expect(response.status).toBe(404);
    });

    it("does not revive a bootstrap-denied route when the flag flips", async () => {
      flags["feature.bootstrap"] = true;
      const response = await request(app.getHttpServer())
        .post("/rg-bootstrap-model")
        .send({ id: "b2", name: "still blocked" });
      expect(response.status).toBe(404);
      flags["feature.bootstrap"] = false;
    });

    it("real scenario: own flag on answers 201 despite another model's 403 gate", async () => {
      // Before the per-controller metadata fix, RequestGateModel's controller
      // inherited ForbiddenGateModel's `feature.forbidden` (hideAs: 403) gate and
      // answered 403/404 even when `feature.request` was on.
      flags["feature.request"] = false;
      flags["feature.forbidden"] = false;
      const denied = await request(app.getHttpServer())
        .post("/rg-request-model")
        .send({ id: "r0", name: "denied" });
      expect(denied.status).toBe(404);

      flags["feature.request"] = true;
      const allowed = await request(app.getHttpServer())
        .post("/rg-request-model")
        .send({ id: "r1", name: "allowed" });
      expect(allowed.status).toBe(201);
    });

    it("isolates two models' request gates in both directions", async () => {
      flags["feature.request"] = true;
      flags["feature.forbidden"] = false;

      // Request model stays allowed; the other model's gate is untouched.
      expect(
        (
          await request(app.getHttpServer())
            .post("/rg-request-model")
            .send({ id: "r2", name: "still allowed" })
        ).status
      ).toBe(201);

      // Forbidden model denies with its own 403 while its flag is off.
      expect(
        (
          await request(app.getHttpServer())
            .post("/rg-forbidden-model")
            .send({ id: "f1", name: "denied" })
        ).status
      ).toBe(403);

      // Turning its flag on allows it and does not affect the request model.
      flags["feature.forbidden"] = true;
      expect(
        (
          await request(app.getHttpServer())
            .post("/rg-forbidden-model")
            .send({ id: "f2", name: "allowed" })
        ).status
      ).toBe(201);
      expect(
        (
          await request(app.getHttpServer())
            .post("/rg-request-model")
            .send({ id: "r3", name: "unaffected" })
        ).status
      ).toBe(201);

      // The request model's own gate still governs it even while the other
      // model's flag is on: no cross-model leak in either direction.
      flags["feature.request"] = false;
      expect(
        (
          await request(app.getHttpServer())
            .post("/rg-request-model")
            .send({ id: "r4", name: "denied by own gate" })
        ).status
      ).toBe(404);
      flags["feature.request"] = true;
    });

    it("RG7: model + repository gates AND together on a custom route (201 when on)", async () => {
      flags["feature.repo.model"] = false;
      flags["feature.repo.member"] = false;

      const deniedByModel = await request(app.getHttpServer())
        .post("/rg-repo-gate-model/repo-create")
        .send({ id: "repo-0", name: "denied by model" });
      expect(deniedByModel.status).toBe(404);

      flags["feature.repo.model"] = true;
      const deniedByRepository = await request(app.getHttpServer())
        .post("/rg-repo-gate-model/repo-create")
        .send({ id: "repo-1", name: "denied by repository" });
      expect(deniedByRepository.status).toBe(404);

      flags["feature.repo.member"] = true;
      const allowed = await request(app.getHttpServer())
        .post("/rg-repo-gate-model/repo-create")
        .send({ id: "repo-2", name: "allowed" });
      expect(allowed.status).toBe(201);
      expect(allowed.body).toEqual({
        ok: true,
        payload: { id: "repo-2", name: "allowed" },
      });
    });

    it("RG7: a hand-written controller is guarded by the extension", async () => {
      const denied = await request(app.getHttpServer()).get("/rg-manual");
      expect(denied.status).toBe(404);

      flags["feature.manual"] = true;
      const allowed = await request(app.getHttpServer()).get("/rg-manual");
      expect(allowed.status).toBe(200);
      expect(allowed.body).toEqual({ ok: true });
      flags["feature.manual"] = false;
    });

    it("gives each generated controller a distinct Swagger operationId", () => {
      // The per-model controller rename also de-duplicates operationIds that
      // used to all be `DynamicModelController_*`.
      const requestPost = openApi.paths["/rg-request-model"]?.post?.operationId;
      const forbiddenPost =
        openApi.paths["/rg-forbidden-model"]?.post?.operationId;
      expect(requestPost).toBeDefined();
      expect(forbiddenPost).toBeDefined();
      expect(requestPost).not.toEqual(forbiddenPost);
    });
  });

  describe("bootstrap gate on", () => {
    let app: INestApplication;
    let openApi: OpenAPIObject;

    beforeAll(async () => {
      resetFlags();
      flags["feature.bootstrap"] = true;
      registerEvaluator();
      app = await buildApp();
      openApi = swaggerFor(app);
    });

    afterAll(async () => {
      await app?.close();
      resetFlags();
      setRouteGateEvaluator(undefined);
    });

    it("keeps the route and its Swagger entry when the bootstrap flag is on", async () => {
      expect(openApi.paths["/rg-bootstrap-model"]?.post).toBeDefined();
      const response = await request(app.getHttpServer())
        .post("/rg-bootstrap-model")
        .send({ id: "b3", name: "present" });
      expect(response.status).toBe(201);
    });
  });
});
