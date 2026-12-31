![Banner](./workdocs/assets/decaf-logo.svg)

# decaf-ts/for-nest

NestJS integration for decaf-ts: bootstrap Decaf persistence and model controllers, wire auth and the request pipeline, expose SSE observer events, run webhook delivery, and manage migrations/OpenAPI export through the Nest CLI.

> Release docs refreshed on 2025-11-26. See [workdocs/reports/RELEASE_NOTES.md](./workdocs/reports/RELEASE_NOTES.md) for ticket summaries.

![Licence](https://img.shields.io/github/license/decaf-ts/for-nest.svg?style=plastic)
![GitHub language count](https://img.shields.io/github/languages/count/decaf-ts/for-nest?style=plastic)
![GitHub top language](https://img.shields.io/github/languages/top/decaf-ts/for-nest?style=plastic)

[![Build & Test](https://github.com/decaf-ts/for-nest/actions/workflows/jest-coverage.yaml/badge.svg?event=pull_request)](https://github.com/decaf-ts/for-nest/actions/workflows/jest-coverage.yaml)
[![CodeQL](https://github.com/decaf-ts/for-nest/actions/workflows/codeql-analysis.yml/badge.svg)](https://github.com/decaf-ts/for-nest/actions/workflows/codeql-analysis.yml)[![Snyk Analysis](https://github.com/decaf-ts/for-nest/actions/workflows/snyk-analysis.yaml/badge.svg)](https://github.com/decaf-ts/for-nest/actions/workflows/snyk-analysis.yaml)
[![Release](https://github.com/decaf-ts/for-nest/actions/workflows/release-on-merge-pr.yml/badge.svg?event=pull_request)](https://github.com/decaf-ts/for-nest/actions/workflows/release-on-merge-pr.yml)

![Open Issues](https://img.shields.io/github/issues/decaf-ts/for-nest.svg)
![Closed Issues](https://img.shields.io/github/issues-closed/decaf-ts/for-nest.svg)
![Pull Requests](https://img.shields.io/github/issues-pr-closed/decaf-ts/for-nest.svg)
![Maintained](https://img.shields.io/badge/Maintained%3F-yes-green.svg)

![Forks](https://img.shields.io/github/forks/decaf-ts/for-nest.svg)
![Stars](https://img.shields.io/github/stars/decaf-ts/for-nest.svg)
![Watchers](https://img.shields.io/github/watchers/decaf-ts/for-nest.svg)

![Node Version](https://img.shields.io/badge/dynamic/json.svg?url=https%3A%2F%2Fraw.githubusercontent.com%2Fdecaf-ts%2Ffor-nest%2Fmaster%2Fpackage.json&label=Node&query=$.engines.node&colorB=blue)
![NPM Version](https://img.shields.io/badge/dynamic/json.svg?url=https%3A%2F%2Fraw.githubusercontent.com%2Fdecaf-ts%2Ffor-nest%2Fmaster%2Fpackage.json&label=NPM&query=$.engines.npm&colorB=purple)

Documentation available [here](https://decaf-ts.github.io/for-nest/)

Minimal size: 159.2 KB kb gzipped


### Description

`@decaf-ts/for-nest` turns decaf-ts persistence and auth primitives into NestJS modules, controllers, interceptors, and request-scoped context. It is built on the framework-agnostic server layer of `@decaf-ts/for-http/server`.

## Package exports

| Subpath | Purpose |
|---|---|
| `@decaf-ts/for-nest` | Main runtime: `DecafModule`, `DecafCoreModule`, auth module/interceptors/decorators, generated model controllers, request pipeline, SSE events module, exception filter, OpenAPI bootstrap, and Nest parameter-injection decorators. |
| `@decaf-ts/for-nest/webhooks` | `DecafWebhookModule` plus webhook action controllers and options. Not re-exported from the package root. |
| `@decaf-ts/for-nest/cli` | The `nest` CLI command group (`boot`, `migrate`, `export-api`, and opt-in task commands). |

## Main building blocks

- **`DecafModule.forRootAsync(options)`** boots persistence from adapter tuples `[AdapterClass, config, ...args, transformer?]`, registers the request pipeline, and when `autoControllers` is enabled generates controllers per adapter flavour via `getModuleFor(flavour).forRoot(...)`.
- **Model controllers** (`FromModelController`, `ModelControllerFactory`, `@expose`, `@controllerConfig`) derive CRUD/bulk/statement/query/grouping routes from model metadata. Exposure is resolved from `controllerExposure[modelName]` first, then `@expose(...flavours)`; models default to exposed. Per-model config merges `globalDefaults` (`aggregations: false`), `@controllerConfig(...)`, then `controllerConfig[modelName]`.
- **Auth**: `DecafAuthModule.forRoot({ global, handler, logAccess })` installs `AuthMiddleware` on all routes and optionally `AuthInterceptor` as a global `APP_INTERCEPTOR`; `@Auth(model?)`, `@Public()`, `@RequireRoles(...)`, and `@RequireNamespaces(...)` decorate controllers/routes. Concrete handlers extend the base `AuthHandler` from `@decaf-ts/for-http/server` (or the built-in `DecafAuthHandler`) and implement `requestFromContext`, `extractFromRequest`, and `isPublicRequest`.
- **Request pipeline**: `DecafRequestContext` (request-scoped context with generated `uuid`, headers, `put(...)` overrides), `DecafRequestHandler` implementations run by `DecafHandlerExecutor`, `contextualizeRequestContext(...)`, and `DecafResponseInterceptor` for response context propagation.
- **SSE events**: `DecafStreamModule.forFlavours(flavours, path?, options?)` exposes `EventsController` (`@Sse()` and `@Sse("/:model")`) and, with `subscriptionMode: true`, `EventsSubscriptionController` (`POST /subscribe`, `POST /unsubscribe`) backed by `ObserverSubscriptionRegistry`. `DecafModule.forRootAsync` mounts it automatically when `observerOptions.enableObserverEvents` is true.
- **Webhooks** (`@decaf-ts/for-nest/webhooks`): `DecafWebhookModule.forRootAsync(options)` boots dedicated webhook persistence, generates controllers for `WebhookSubscription`, `WebhookEventRecord`, and `WebhookDelivery`, and registers action endpoints for subscription deactivate/reactivate and event replay.
- **Errors/logging/bootstrap**: `DecafExceptionFilter`, `NestBootstraper` (fluent CORS, Helmet, Swagger/OpenAPI, pipes, filters, interceptors, `start`), and logging integration through `toNestLoggerService` from `@decaf-ts/integrations/nest/pino`.
- **CLI**: `decaf nest boot`, `decaf nest migrate`, `decaf nest export-api`, plus the opt-in `decaf nest task` group when `package.json` sets `decaf.taskEngine: true`.


### How to Use

- [Initial Setup](./workdocs/tutorials/For%20Developers.md#_initial-setup_)
- [Installation](./workdocs/tutorials/For%20Developers.md#installation)
- [Scripts](./workdocs/tutorials/For%20Developers.md#scripts)
- [Linting](./workdocs/tutorials/For%20Developers.md#testing)
- [CI/CD](./workdocs/tutorials/For%20Developers.md#continuous-integrationdeployment)
- [Publishing](./workdocs/tutorials/For%20Developers.md#publishing)
- [Structure](./workdocs/tutorials/For%20Developers.md#repository-structure)
- [IDE Integrations](./workdocs/tutorials/For%20Developers.md#ide-integrations)
  - [VSCode(ium)](./workdocs/tutorials/For%20Developers.md#visual-studio-code-vscode)
  - [WebStorm](./workdocs/tutorials/For%20Developers.md#webstorm)
- [Considerations](./workdocs/tutorials/For%20Developers.md#considerations)

---

## Runtime statics

Importing `@decaf-ts/for-nest` restores the static import-time contract
eagerly, with no separate setup step:

- `./decoration` applies the Nest decoration extensions, including Swagger
  `@ApiProperty` metadata and the `@auth` model decorator extension
  (`PersistenceKeys.AUTH`).
- `./route-gates/extension` registers the feature-flag route-gate extension
  (`GATE_EXTENSION_KEY`), so hand-written controllers using
  `@featureFlag`/`@featureRoute` cannot fail open.
- `./overrides` loads `@decaf-ts/for-http/server` (which applies the shared
  `Adapter.transformerFor`, `Adapter.flavoursToTransform`, and
  `Context.prototype.toResponse` statics and the HTTP log parameter
  registrations) and registers the `Auth` `ModelBuilder` helper in the shared
  `Metadata` `DecoratorCategories.MODEL_BUILDER` category.
- The root entry registers the package version with
  `Metadata.registerLibrary`.

`package.json#sideEffects` lists the root, decoration, route-gate, and override
entries that execute on import, so bundlers such as esbuild 0.28.2 retain the
package root's re-export chain and eager registration while unused exports
still tree-shake.

```ts
import "@decaf-ts/for-nest";
import { Adapter } from "@decaf-ts/core";
import { ModelBuilder } from "@decaf-ts/decorator-validation";

const builder = ModelBuilder.builder();
builder.setName("ResourceBuilder");
builder.Auth("Resource");
const Resource = builder.build();

const transformer = Adapter.transformerFor("ram");
const flavours = Adapter.flavoursToTransform();
```

## Dependencies

`@decaf-ts/for-nest` declares its NestJS runtime peers as direct dependencies (`@nestjs/common`, `@nestjs/core`, `@nestjs/swagger`, `reflect-metadata`, `rxjs`) alongside `lodash`, `yaml`, and the Decaf packages. `commander` is in `optionalDependencies` and is only needed for CLI workflows. If your application uses a different NestJS version, install matching `@nestjs/common` / `@nestjs/swagger` / `reflect-metadata` versions at the app root; the package manager will deduplicate them.

## Module Configuration

### `DecafModule.forRootAsync(options)`

The main entry point. Boots persistence, registers controllers, and wires the request pipeline.

```ts
import { DecafModule } from "@decaf-ts/for-nest";

@Module({
  imports: [
    await DecafModule.forRootAsync({
      conf: [
        [FabricClientAdapter, fabricConfig, new FabricTransformer()],
        [TypeORMAdapter, pgConfig, new TypeORMTransformer()],
        [NanoAdapter, couchConfig, new NanoTransformer()],
      ],
      autoControllers: true,
      aggregations: false,
      handlers: [ImpersonateHandler],
      controllerExposure: { Product: true, Batch: ["hlf-fabric"] },
      controllerConfig: { Product: { auth: { public: true } } },
      observerOptions: { enableObserverEvents: true },
      initialization: async () => { await Service.boot(); },
    }),
  ],
})
export class AppModule {}
```

#### `DecafModuleOptions`

| Option | Type | Required | Default | Description |
|---|---|---|---|---|
| `conf` | `[Constructor<Adapter>, ConfigOf<Adapter>, ...any[], Transformer?][]` | Yes | — | Array of adapter tuples: `[AdapterClass, adapterConfig, ...args, transformer?]`. The trailing transformer (instance or constructor) maps request context fields to adapter-specific keys. If omitted, the flavour's registered `@requestToContextTransformer` is used; boot fails with `InternalError` when neither is available. |
| `autoControllers` | `boolean` | Yes | — | When `true`, auto-generates CRUD controllers for all models registered to each adapter flavour. |
| `autoServices` | `boolean` | No | `false` | When `true`, generates a `ModelService` provider for every tracked model (injectable as `${ModelName}Service`). |
| `aggregations` | `boolean` | No | `true` | When `false`, disables grouping/aggregation routes globally by setting `allowGroupingQueries: false` as a `globalDefaults` override. |
| `controllerExposure` | `Record<string, boolean \| string[]>` | No | — | Per-model exposure overrides. `true` exposes on all flavours; an array of flavour strings restricts exposure; `false` hides the model. When omitted, the `@expose` decorator metadata is used. |
| `controllerConfig` | `Record<string, ModelControllerFactoryConfig>` | No | — | Per-model controller factory config. Merged on top of decorator-level `@controllerConfig` and `globalDefaults`. See [ModelControllerFactoryConfig](#modelcontrollerfactoryconfig) below. |
| `observerOptions` | `ObserverEventsOptions` | No | — | SSE observer event configuration. See [ObserverEventsOptions](#observereventsoptions) below. |
| `handlers` | `Type<DecafRequestHandler>[]` | No | `[]` | Request handlers executed by `DecafHandlerExecutor` before the controller method. Each handler receives `(context, req, res)`. |
| `initialization` | `() => Promise<void>` | No | — | Called once after persistence boots but before the Nest module finishes initializing. Use for `Service.boot()` or similar setup. |
| `alias` | `string` | No | — | Optional adapter alias for multi-instance scenarios. |
| `idInUrl` | `boolean` | No | `false` | Default for every generated controller: create uses `POST /<table>/<pk...>` instead of `POST /<table>`. Must match the HTTP client's `HttpConfig.idInUrl`. Per-model override via `@controllerConfig({ idInUrl })` or `controllerConfig[modelName]`. |
| `controllerFilter` | `(model: Constructor<any>) => boolean` | No | — | Additional per-model filter applied when selecting models for generated controllers. |

#### `ModelControllerFactoryConfig`

Per-controller knobs merged in this priority order (later wins):

1. `globalDefaults` (from `aggregations: false`)
2. `@controllerConfig()` decorator on the model class
3. `controllerConfig[modelName]` in `DecafModuleOptions`

| Option | Type | Default | Description |
|---|---|---|---|
| `idInUrl` | `boolean` | `false` | Create uses `POST /<table>/<pk...>` instead of the REST default `POST /<table>`. Must match the HTTP client's `HttpConfig.idInUrl`. |
| `allowStatementlessQuery` | `boolean` | `true` | Adds complex query routes discovered from `@query`/`@route` metadata. Set to `false` to keep only the built-in CRUD/bulk/statement/find/page/listBy routes. |
| `allowGroupingQueries` | `boolean \| GroupingQueryFlags` | `true` | Enables or fine-tunes aggregation endpoints (`count`, `avg`, `max`, `min`, `sum`, `distinct`, `group`). Set to `false` to hide all aggregation routes. |
| `allowBulkStatement` | `boolean \| BulkStatementFlags` | `true` | Enables or fine-tunes bulk CRUD routes on the `bulk` path (`POST`=createAll, `GET`=readAll, `PUT`=updateAll, `DELETE`=deleteAll). |
| `auth` | `AuthConfig` | — | Per-controller auth configuration. See [AuthConfig](#authconfig) below. |

**`GroupingQueryFlags`**: `{ count?: boolean; avg?: boolean; max?: boolean; min?: boolean; sum?: boolean; distinct?: boolean; group?: boolean }`

**`BulkStatementFlags`**: `{ create?: boolean; read?: boolean; update?: boolean; delete?: boolean }`

#### `AuthConfig`

Applied at the **class level** to every auto-generated controller for that model:

| Option | Type | Default | Description |
|---|---|---|---|
| `public` | `boolean` | `false` | When `true`, applies `@Public()` — the `AuthInterceptor` skips authorization entirely. |
| `roles` | `string[]` | — | When provided, applies `@RequireRoles(...roles)` — the auth handler validates the user has all listed roles. |
| `namespaces` | `string[]` | — | When provided, applies `@RequireNamespaces(...namespaces)` — the auth handler validates the user has all listed namespace scopes. |
| `skipModelRoles` | `boolean` | `false` | When `true`, sets `SKIP_MODEL_ROLES_KEY` metadata — the `AuthInterceptor` passes `undefined` as the model to `authHandler.authorize()`, so model-level `@roles()` checks are skipped. Route-level roles (if set) still apply. |
| `skipModelNamespaces` | `boolean` | `false` | When `true`, sets `SKIP_MODEL_NAMESPACES_KEY` metadata — the `AuthInterceptor` skips model-level `@namespace()` checks while still enforcing route-level namespaces. |

If `auth` is omitted, `@Auth(Model)` is applied by default (requires authentication + model-level role checks).

#### `ObserverEventsOptions`

| Option | Type | Default | Description |
|---|---|---|---|
| `enableObserverEvents` | `boolean` | `false` | Enables SSE stream events globally. |
| `observerFlavours` | `any[]` | all registered | List of adapter flavours that will emit stream events. |
| `observerApiPath` | `string` | `"/events"` | SSE endpoint path. |
| `subscriptionMode` | `boolean` | `false` | Enables explicit `POST /subscribe` and `POST /unsubscribe` endpoints and per-subscriber topic filtering. Broadcast remains the default. |
| `authenticate` | `boolean` | `false` | Runs the auth handler on the SSE stream and subscribe/unsubscribe endpoints; rejected streams get the auth error status (e.g. 401). |

---

## Auth Configuration

### `DecafAuthModule.forRoot(options)`

Optional standalone module for registering auth wiring independently of `DecafCoreModule`. `DecafModuleOptions` has no auth field: auth is always wired through `DecafAuthModule` or manual providers as shown below.

```ts
import { DecafAuthModule } from "@decaf-ts/for-nest";

@Module({
  imports: [
    DecafAuthModule.forRoot({
      global: true,
      handler: MyAuthHandler,
    }),
  ],
})
export class AppModule {}
```

> **Note:** `DecafCoreModule` (booted via `DecafModule.forRootAsync`) already registers `DecafRequestHandlerInterceptor` as a global `APP_INTERCEPTOR`. `DecafAuthModule` does **not** duplicate this registration.

#### `DecafAuthModuleOptions`

| Option | Type | Default | Description |
|---|---|---|---|
| `global` | `boolean` | `false` | When `true`, registers `AuthInterceptor` as a global `APP_INTERCEPTOR` (via `useExisting`) and marks the module as `@Global()`. When `false`, `AuthInterceptor` is provided but only activated on routes decorated with `@Auth()` or `@RequireRoles()`. |
| `handler` | `Type<AuthHandler>` | — | Concrete auth handler class. Registered under the `AUTH_HANDLER` token (and as itself). |
| `logAccess` | `boolean` | `false` | Sets `logAccess = true` on the registered handler so it emits OCSF-style auth action logs (class_uid 3001/3002) via the logger `action()` API. |

### Manual Auth Wiring (without `DecafAuthModule`)

For full control, wire auth directly in your module:

```ts
import { AUTH_HANDLER, AuthInterceptor } from "@decaf-ts/for-nest";
import { APP_INTERCEPTOR } from "@nestjs/core";

@Global()
@Module({
  providers: [
    AuthInterceptor,
    AuthService,
    FabricKeycloakAuthHandler,
    { provide: AUTH_HANDLER, useClass: FabricKeycloakAuthHandler },
    { provide: APP_INTERCEPTOR, useExisting: AuthInterceptor },
  ],
  exports: [AUTH_HANDLER, AuthInterceptor, AuthService],
})
export class AuthModule {}
```

---

## Auth Decorators

### `@Auth(model?)`

Applies `ApiBearerAuth()`, `UseInterceptors(AuthInterceptor)`, and (when a model is given) sets `AUTH_META_KEY` metadata so the handler knows which model is being accessed.

```ts
@Auth(Product)
@Controller("product")
export class ProductController {}
```

### `@Public()`

Marks a route or controller as public — `AuthInterceptor` skips authorization.

```ts
@Public()
@Get("health")
health() { return { status: "ok" }; }
```

### `@RequireRoles(...roles)`

Requires the user to have all listed roles. Applies `ApiSecurity("bearer")`, `SetMetadata(REQUIRED_ROLES_KEY, roles)`, and `UseInterceptors(AuthInterceptor)`.

```ts
@RequireRoles("admin", "writer")
@Put("product/:id")
update() {}
```

### `@RequireNamespaces(...namespaces)`

Namespace-scope counterpart to `@RequireRoles(...)`. Requires the user to have all listed namespace scopes. Applies `ApiSecurity("bearer")`, `SetMetadata(REQUIRED_NAMESPACES_KEY, namespaces)`, and `UseInterceptors(AuthInterceptor)`.

```ts
@RequireNamespaces("tenant:acme", "org:engineering")
@Get("tenant-data")
listTenantData() {}
```

## Auth Handler

### `AuthHandler<EC, C, D>`

Abstract base class from `@decaf-ts/for-http/server`. The Nest alias `AuthHandler` exported as a type from `@decaf-ts/for-nest` narrows `EC` to `ExecutionContext` and `C` to `DecafRequestContext`; concrete handlers extend the base class and implement:

| Method | Required | Description |
|---|---|---|
| `requestFromContext(ctx: EC): AuthRequestLike` | Yes | Pulls the platform request from the execution context (`ctx.switchToHttp().getRequest()` in Nest). |
| `extractFromRequest(request: AuthRequestLike): D \| Promise<D>` | Yes | Turns the request into auth data (user, roles, namespaces, organization). MUST throw `AuthorizationError` when unauthenticated. |
| `isPublicRequest(request: AuthRequestLike): boolean` | Yes | Skips auth entirely for open routes. |
| `parseFromRequest(request)` | No | Parses auth data early; defaults to `extractFromRequest`. |
| `validateAuth(data, request)` | No | Provider-specific verification hook (e.g. JWT signature check). |
| `bindToContext(ctx: C, data: D)` | No | Binds auth data to the request context. Default calls `ctx.accumulate(data)`. |
| `validate(data, routeRoles, routeNamespaces, skipModelNamespaces, model, ...args)` | No | Default validates route roles/namespaces and model-level roles/namespaces (from `@roles()` / `@namespace()`). |
| `inspect(request, ctx?)` / `prime(request, ctx)` | No | Parses → verifies → marks `verified` → binds context. `authorize(...)` calls `prime(...)` before validating claims. |

```ts
import { AuthHandler, type AuthData, type AuthRequestLike } from "@decaf-ts/for-http/server";
import { AuthorizationError } from "@decaf-ts/core";
import type { ExecutionContext } from "@nestjs/common";
import type { DecafRequestContext } from "@decaf-ts/for-nest";

class CustomAuthHandler extends AuthHandler<
  ExecutionContext,
  DecafRequestContext,
  AuthData
> {
  protected requestFromContext(ctx: ExecutionContext): AuthRequestLike {
    return ctx.switchToHttp().getRequest();
  }

  protected override isPublicRequest(): boolean {
    return false;
  }

  protected extractFromRequest(request: AuthRequestLike): AuthData {
    const token = request.headers?.authorization?.split(" ")[1];
    if (!token) throw new AuthorizationError("Unauthenticated");
    return { user: token, roles: [token] };
  }

  protected override bindToContext(ctx: DecafRequestContext, data: AuthData) {
    ctx.accumulate({ UUID: data.user, user: data.user, roles: data.roles });
  }
}
```

`authorize(executionContext, model, requiredRoles, requiredNamespaces?, skipModelNamespaces?, ...args)` passes the request context last. Prefer extending the concrete `DecafAuthHandler` (which implements the bearer-role defaults) unless you need a different identity source.

## Namespace authorization

Use the `namespace(...)` decorator exported from `@decaf-ts/integrations/nest` on models to attach namespace scopes in the same way `@roles(...)` attaches model roles. The `AuthInterceptor` forwards those scopes to `AuthHandler.authorize(...)`, and the base auth handler checks them against the authenticated principal.

```ts
import { namespace } from "@decaf-ts/integrations/nest";
import { Model, type ModelArg } from "@decaf-ts/decorator-validation";

@namespace(["tenant:acme", "org:engineering"])
class Product extends Model {
  constructor(arg?: ModelArg<Product>) {
    super(arg);
  }
}
```

Route-level namespace guards can be layered with `@RequireNamespaces(...)` and skipped at the model level with `skipModelNamespaces: true` in `AuthConfig`.

### `AuthData` / `UserData`

| Field | Type | Description |
|---|---|---|
| `user` | `string` | Authenticated user identifier. |
| `roles` | `string[]` | Roles granted to the user. |
| `namespaces` | `string[]` | Namespace scopes granted to the user. |
| `organization` | `string` | Organization / tenant / MSP. |
| `verified` | `boolean` | Set to `true` only after the verifying path succeeds; contexts bound from a decode-only parse carry `verified: false`. |

## Feature flags (`@decaf-ts/integrations/feature-flags/nest`)

The Nest feature-flag module lives in `@decaf-ts/integrations` (not `for-nest`):
it uses optional `@nestjs/common` and `@decaf-ts/for-nest` peers and has no
Angular dependencies.

```ts
import { Module } from "@nestjs/common";
import {
  FeatureFlagModule,
  getFeatureFlagNestStatus,
} from "@decaf-ts/integrations/feature-flags/nest";

@Module({
  imports: [FeatureFlagModule.forRoot()],
})
export class FeatureFlagsModule {}
```

- Importing `@decaf-ts/integrations/feature-flags/nest` installs a **default
  route-gate evaluator** at import time; `FeatureFlagModule.forRoot(options?)`
  installs it with optional `client` (client or factory), `force`, and
  `routeGates` (a pre-resolved `for-nest` route-gate module to install into),
  and `onModuleInit()` re-ensures installation. Apps do not need to call
  `setRouteGateEvaluator`.
- The default evaluator reads `FeatureFlagRuntime.client()`; configure it with
  `FeatureFlagRuntime.configure(...)` / `useClient(...)`. An externally
  installed evaluator is preserved unless `force: true`.
- `@featureFlag`/`@featureRoute` route gates evaluate per request (`keys`,
  `match` `"any"` default or `"all"`, `hideAs` 404 default / 403 honored).
  Missing, uninitialized, or disabled keys, an unavailable runtime, or a
  throwing evaluator deny (fail closed). Plain-object evaluation contexts are
  forwarded; raw HTTP request objects are not used as evaluation context.
- `getFeatureFlagNestStatus()` returns `{ ready, provider, routeGate, checkedAt }`
  for readiness/metrics (`getFeatureFlagReadiness`).
- Auth and namespaces stay independent: stack `@auth`/`@uiguard`,
  `@namespace(...)`, and `@featureFlag(...)` in either order. `@featureAuth` is
  a deprecated metadata-only legacy alias (not auth, no combiner).

---

## Auth Interceptor Flow

```
AuthMiddleware (prime) → DecafRequestHandlerInterceptor → AuthInterceptor → Controller
```

1. **`AuthMiddleware`** (applied globally by `DecafAuthModule.configure`):
   - Retrieves/creates the request context and best-effort `prime`s the auth handler so the verified principal is bound before controller work. Route-level authorization still runs below.

2. **`DecafRequestHandlerInterceptor`** (request-scoped, registered by `DecafCoreModule`):
   - Runs before the route-level `AuthInterceptor` (verified by `tests/e2e/AuthExecutionOrder.e2e.ts`).
   - Calls `contextualize(req)` — accumulates `headers`, `logger`, `timestamp`, `operation` into the request context.
   - Calls `executor.exec(req, res)` — runs all registered `DecafRequestHandler` instances in sequence.

3. **`AuthInterceptor`** (request-scoped, attached by `@Auth`, `@RequireRoles`, `@RequireNamespaces`, or registered globally via `DecafAuthModule.forRoot({ global: true })`):
   - Reads `IS_PUBLIC_KEY` — if `true`, skips auth.
   - Reads `AUTH_META_KEY` (model name), `REQUIRED_ROLES_KEY` (route roles), and `REQUIRED_NAMESPACES_KEY` (route namespaces).
   - Reads `SKIP_MODEL_ROLES_KEY` and `SKIP_MODEL_NAMESPACES_KEY` to selectively skip model-level role or namespace checks.
   - Calls `authHandler.authorize(ctx, effectiveModel, requiredRoles, requiredNamespaces, skipModelNamespaces, requestContext)`.
   - Runs `applyTransformers()` — iterates `Adapter.flavoursToTransform()`, instantiates each `RequestToContextTransformer` if needed, calls `transformer.from(requestContext)`, and accumulates the result.
   - The auth handler (`prime` → `bindRequestContext`) binds auth data plus logger metadata (`ip`, `user`, `organization`, session) into the request context.

## Generated controllers, events, and injection

### Auto-generated model controllers

`DecafModule.forRootAsync({ autoControllers: true, ... })` builds one controller per exposed model and flavour. Control exposure and behavior with `controllerExposure` / `controllerConfig` or per-model decorators.

```ts
import { column, pk, table } from "@decaf-ts/core";
import { Model, model, type ModelArg } from "@decaf-ts/decorator-validation";
import { controllerConfig, expose, FromModelController } from "@decaf-ts/for-nest";

@table("products")
@model()
@expose() // expose on all flavours; @expose("type-orm") restricts to a flavour
@controllerConfig({
  allowBulkStatement: { create: true, read: true, update: false, delete: true },
  auth: { roles: ["writer"] },
})
class Product extends Model {
  @pk() id!: string;
  @column() name!: string;

  constructor(arg?: ModelArg<Product>) {
    super(arg);
  }
}

// Materialize the controller class yourself when you do not use autoControllers.
const ProductController = FromModelController.create(Product);
```

`getModuleFor(flavour).forRoot(flavour, options)` is the per-flavour module generator `DecafModule` uses internally. `FromModelController.createQueryRoutesFromRepository(repo)` builds a controller for `@query`/`@route` repository metadata.

### SSE observer events

`DecafModule.forRootAsync` mounts `DecafStreamModule` automatically when `observerOptions.enableObserverEvents` is set. You can also mount it explicitly:

```ts
import { Module } from "@nestjs/common";
import { DecafStreamModule } from "@decaf-ts/for-nest";

@Module({
  imports: [
    DecafStreamModule.forFlavours(["nano", "type-orm"], "/events", {
      subscriptionMode: true, // adds POST /events/subscribe and /events/unsubscribe
      authenticate: true, // runs the auth handler on the streams and subscription routes
    }),
  ],
})
export class EventsModule {}
```

`EventsController` serves `GET /events` (`@Sse()`) and `GET /events/:model` (`@Sse("/:model")`). In subscription mode `EventsSubscriptionController` adds `POST /events/subscribe` and `POST /events/unsubscribe`, backed by `ObserverSubscriptionRegistry`.

### Constructor injection

Nest parameter decorators `@Service(...)` and `@Repository(...)` resolve Decaf services and repositories into Nest constructors; they are different from the core `@service`/`@repository` decorators.

```ts
import { Injectable } from "@nestjs/common";
import { ModelService, type Repo } from "@decaf-ts/core";
import {
  Repository as InjectRepository,
  Service as InjectService,
} from "@decaf-ts/for-nest";

@Injectable()
class ProductUseCase {
  constructor(
    @InjectService(Product)
    private readonly products: ModelService<Product>,
    @InjectRepository(Product, "type-orm")
    private readonly repo: Repo<Product>
  ) {}
}
```

---

## Webhook Module

### `DecafWebhookModule.forRootAsync(options)`

Standalone module for webhook delivery. Boots its own persistence layer (separate from `DecafModule`).

```ts
import { DecafWebhookModule } from "@decaf-ts/for-nest/webhooks";
import { RamAdapter } from "@decaf-ts/core/ram";
import { RamTransformer } from "@decaf-ts/for-http/server";

@Module({
  imports: [
    await DecafWebhookModule.forRootAsync({
      conf: [[RamAdapter, { UUID: "webhook-user" }, new RamTransformer()]],
      webhookApiPath: "webhooks", // default
      handlers: [WebhookAuthHandler],
    }),
  ],
})
export class AppModule {}
```

`DecafWebhookModule` is exported from the `@decaf-ts/for-nest/webhooks` subpath, not from the package root. `DecafWebhookModule.forRoot(...)` is an alias of `forRootAsync(...)`. The action routes are `POST /<webhookApiPath>/webhook-subscriptions/:id/deactivate|reactivate` and `POST /<webhookApiPath>/webhook-events/:id/replay`.

#### `DecafWebhookModuleOptions`

| Option | Type | Required | Default | Description |
|---|---|---|---|---|
| `conf` | same as `DecafModuleOptions.conf` | Yes | — | Adapter tuples for webhook persistence. |
| `handlers` | `Type<DecafRequestHandler>[]` | No | `[]` | Request handlers for the webhook pipeline. |
| `initialization` | `() => Promise<void>` | No | — | Called after webhook persistence boots. |
| `webhookApiPath` | `string` | No | `"/webhooks"` | Router prefix for webhook controllers. |

---

## Migration execution

Migrations are executed through the `nest migrate` CLI command, which boots the Nest app module headlessly (`NestFactory.create` + `app.init()`), collects the booted adapters, and calls `MigrationService.migrateAdapters(...)` followed by `migrationService.track()`. `runMigrations()` in `@decaf-ts/for-nest` is a no-op kept for API parity.

```bash
npx decaf nest migrate \
  --input ./dist/app.module.js \
  --flavour nano,type-orm \
  --to 1.2.0 \
  --task-mode \
  --version-dir ./data/migrations
```

Flags:
- `--input <path>` — app module (TS or compiled). Defaults to `./src/app.module.ts` (or package.json `decaf.migration.input`).
- `--to <version>` — target semver version. Defaults to `package.json` `version` or `0.0.0`.
- `--flavour <list>` / `--adapter <list>` — comma-separated flavour/alias filter; falls back to `package.json` `decaf.migration.flavour(s)`.
- `--task-mode [Boolean]` — run each migration through the task engine; requires a registered `@service(TaskModel)` `TaskService`.
- `--dry-run [Boolean]` — passes `dryRun` to `MigrationService.migrateAdapters` (kept for compatibility; does not skip persistence).
- `--version-dir <dir>` — persists per-adapter last-migrated versions to `<dir>/<alias>.migration.version` and skips already-applied versions on restart. Without it, every run re-applies all migrations up to `--to`.
- `--reference <refs>` — comma-separated migration references to run regardless of version range (one-off/zero-day migrations).

With `taskMode: true`, the task service must be registered in the Nest app and its adapter is excluded from the migration target list. Each semver bump becomes a tracked `CompositeTask`; `MigrationService.track()` calls `setCurrentVersion` after each completed version so the stored version advances per hop. Failed tasks leave the version untouched; `MigrationService.retry(taskId)` resets the `TaskModel` to `PENDING`, clears error/lease metadata, and replays only the incomplete version. In inline (non-task) mode the version marker updates once after the whole batch completes.

Control precedence through the `@migration` decorator:

- `reference`: the canonical label (typically semver) used in logs and dependency hints.
- `precedence`: point to another migration to force ordering between migrations sharing version/flavour.
- `flavour`: restricts the migration to a given adapter flavour (`"nano"`, `"type-orm"`, `"hlf-fabric"`, ...).
- `rules`: async predicates that gate execution; returning `false` skips the migration without failing the run.

The CLI reads `decaf.migration` from `package.json` as defaults; CLI flags win. The application bootstrap path is exposed as `npx decaf nest boot`, which delegates to `./lib/main` (so a Docker image can keep the CLI as the single entrypoint). `npx decaf nest export-api` extracts the OpenAPI document; see the CLI section below.

## Logging

`NestBootstraper.enableLogger()` takes a Nest `Logger` or `LoggerService`. With no argument it installs a new Nest `Logger` named `"NestBootstrap"`:

```ts
import { NestBootstraper } from "@decaf-ts/for-nest";

NestBootstraper.initialize(app).enableLogger();
```

Pass any Nest logger service directly:

```ts
NestBootstraper.initialize(app).enableLogger(new MyNestLoggerService());
```

> **Behaviour change:** `enableLogger()` no longer auto-wraps a decaf logger. A decaf `Logger` passed directly is used as a Nest `LoggerService`, so callers that previously passed a decaf logger must adapt it explicitly. To keep decaf logging, adapt it with `toNestLoggerService` from `@decaf-ts/integrations/nest/pino`:

```ts
import { Logging } from "@decaf-ts/logging";
import { toNestLoggerService } from "@decaf-ts/integrations/nest/pino";
import { NestBootstraper } from "@decaf-ts/for-nest";

const decafLogger = Logging.for("MyService");

NestBootstraper.initialize(app)
  .enableLogger(toNestLoggerService(decafLogger));
```

## CLI

The `nest` command group exposes `boot`, `migrate`, and `export-api`, which are always registered. The `task` command group (`add`, `get`, `list`, `cancel`, `retry`, `wait`, `logs`, `events`, `delete`) is opt-in and is registered only when the project `package.json` sets `decaf.taskEngine` to a truthy value:

```json
{
  "decaf": {
    "taskEngine": true
  }
}
```

With the key absent or falsy, `npx decaf nest task` is not available. The setting is read from the `package.json` in the current working directory; a missing, unreadable, or invalid `package.json` is treated as `taskEngine: false`.

## FAQ / Known issues

- **Import order**: import `@decaf-ts/for-nest` (the package root) before defining classes decorated with `@featureFlag`/`@featureRoute` or core `@auth`. `package.json#sideEffects` lists the root entry files (`./lib/esm/index.js`, `./lib/cjs/index.cjs`) plus the `decoration`, `route-gates/index`, `route-gates/extension`, `overrides/index`, `overrides/logging`, and `overrides/ModelBuilderExtensions` modules, so bundlers such as esbuild 0.28.2 retain the package root's re-export chain and eager registration while unused exports still tree-shake. Importing the package root eagerly and idempotently registers the feature-flag route-gate extension (`GATE_EXTENSION_KEY`), the `@auth` framework decorator extension (`PersistenceKeys.AUTH`), the shared `@decaf-ts/for-http/server` `Adapter`/`Context` statics and HTTP log parameter registrations, and the `Auth` `ModelBuilder` helper in `DecoratorCategories.MODEL_BUILDER`; it also registers the package version with `Metadata.registerLibrary` (duplicate registration throws; `Metadata.allowReregistration` is a test/diagnostic API and is never used by the package entrypoint). No separate setup step is required, and hand-written controllers cannot fail open.
- **`DecafModule.forRootAsync` returns a Promise**: always `await` it when building `imports`.
- **Where is `DecafWebhookModule`?** Import from `@decaf-ts/for-nest/webhooks`; the root `index.ts` does not export `./webhooks`.
- **Auth does not work just by decorating routes**: `@Auth()`/`@RequireRoles()` reference `AuthInterceptor`, which needs `DecafAuthModule` (or manual providers for `AuthInterceptor` + `AUTH_HANDLER`) to resolve it. `DecafAuthModule.forRoot({ global: true })` registers the interceptor application-wide; without it, it only runs on routes decorated with `@Auth()`/`@RequireRoles()`.
- **`AuthHandler` import**: `@decaf-ts/for-nest` re-exports `AuthHandler` only as a type alias (`AuthHandlerBase` alias). To extend it as a class, import `AuthHandler` from `@decaf-ts/for-http/server`, or extend the concrete `DecafAuthHandler` from `@decaf-ts/for-nest`.
- **Auth handler constructors are protected**: `AuthHandler` inherits a protected constructor from `LoggedClass`, so a subclass without an explicit constructor has a protected constructor too and is rejected by `Type<AuthHandler>` / `new` under strict TypeScript. Declare `constructor() { super(); }` in concrete handlers passed to `DecafAuthModule.forRoot({ handler })`.
- **Controller exposure**: `controllerExposure` is keyed by **model name** (`Record<string, boolean | string[]>`); the value is `true`/`false` or an array of allowed flavours. The `@expose()` decorator takes flavour names (`@expose()`, `@expose("type-orm")`), not `true`.
- **Default controller surface**: `allowStatementlessQuery`, `allowGroupingQueries`, and `allowBulkStatement` all default to `true`; set them to `false` (or pass per-query/per-operation flags) to trim routes. `aggregations: false` disables grouping globally.
- **`skipModelRoles`**: setting it passes `undefined` as the model to `authorize`, which skips both model-level role and namespace resolution; use `skipModelNamespaces` for namespace-only skipping.
- **Migrations**: there is no `DecafCoreModule.migrate` method. Run migrations with `decaf nest migrate` (or call `MigrationService.migrateAdapters` yourself), and pass `--version-dir` to avoid re-applying versions on every run.
- **CLI task commands missing**: `decaf nest task ...` is only registered when the project `package.json` has `decaf.taskEngine: true`.
- **`NestBootstraper.enableLogger` and decaf loggers**: it accepts a Nest `LoggerService`/`Logger`. To hand it a decaf logger, adapt first with `toNestLoggerService` from `@decaf-ts/integrations/nest/pino`.

## Coding Principles

- group similar functionality in folders (analog to namespaces but without any namespace declaration)
- one class per file;
- one interface per file (unless interface is just used as a type);
- group types as other interfaces in a types.ts file per folder;
- group constants or enums in a constants.ts file per folder;
- group decorators in a decorators.ts file per folder;
- always import from the specific file, never from a folder or index file (exceptions for dependencies on other packages);
- prefer the usage of established design patters where applicable:
  - Singleton (can be an anti-pattern. use with care);
  - factory;
  - observer;
  - strategy;
  - builder;
  - etc;

## Release Documentation Hooks
Stay aligned with the automated release pipeline by reviewing [Release Notes](./workdocs/reports/RELEASE_NOTES.md) and [Dependencies](./workdocs/reports/DEPENDENCIES.md) after trying these recipes (updated on 2025-11-26).


### Related

[![Readme Card](https://github-readme-stats.vercel.app/api/pin/?username=decaf-ts&repo=for-http)](https://github.com/decaf-ts/for-http)
[![Readme Card](https://github-readme-stats.vercel.app/api/pin/?username=decaf-ts&repo=for-express)](https://github.com/decaf-ts/for-express)
[![Readme Card](https://github-readme-stats.vercel.app/api/pin/?username=decaf-ts&repo=ts-workspace)](https://github.com/decaf-ts/ts-workspace)


### Social

[![LinkedIn](https://img.shields.io/badge/LinkedIn-0077B5?style=for-the-badge&logo=linkedin&logoColor=white)](https://www.linkedin.com/in/decaf-ts/)




#### Languages

![TypeScript](https://img.shields.io/badge/TypeScript-007ACC?style=for-the-badge&logo=typescript&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=for-the-badge&logo=javascript&logoColor=black)
![NodeJS](https://img.shields.io/badge/Node.js-43853D?style=for-the-badge&logo=node.js&logoColor=white)
![ShellScript](https://img.shields.io/badge/Shell_Script-121011?style=for-the-badge&logo=gnu-bash&logoColor=white)

## Getting help

If you have bug reports, questions or suggestions please [create a new issue](https://github.com/decaf-ts/for-nest/issues/new/choose).

## Contributing

I am grateful for any contributions made to this project. Please read [this](./workdocs/tutorials/Contributing.md) to get started.

## Supporting

The first and easiest way you can support it is by [Contributing](./workdocs/tutorials/Contributing.md). Even just finding a typo in the documentation is important.

Financial support is always welcome and helps keep both me and the project alive and healthy.

So if you can, if this project in any way. either by learning something or simply by helping you save precious time, please consider donating.

## License

This project is licensed under the [Mozilla Public License 2.0 (MPL-2.0)](./LICENSE.md).

By developers, for developers...
