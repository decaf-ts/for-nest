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
