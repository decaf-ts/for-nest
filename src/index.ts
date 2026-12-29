/**
 * @module for-nest
 * @description NestJS integration for the Decaf TypeScript framework
 * @summary Aggregates the NestJS server integration surface: model/controller
 * generation, auth guards and decorators, route gates, request handling,
 * logging bridges, factory/bootstraper helpers, and webhooks. Importing this
 * package root restores the static import-time contract: it loads `./decoration`
 * (applying the Nest `@auth` and route-gate `Decoration` extensions eagerly),
 * loads `./overrides` (loading the shared `@decaf-ts/for-http/server` statics
 * and registering the `Auth` `ModelBuilder` helper in the shared `Metadata`
 * `DecoratorCategories.MODEL_BUILDER` category), and registers the package
 * version with `Metadata.registerLibrary`. No separate setup step is required;
 * `package.json#sideEffects` lists the root, decoration, route-gate, and
 * override entries that execute on import.
 */

import { Metadata } from "@decaf-ts/decoration";
import { PACKAGE_NAME, VERSION } from "./version";
import "./decoration";

export * from "./decoration"; // on top on purpose
export * from "./decaf-model";
export * from "./route-gates";
export * from "./routing";
export * from "./auth";
export * from "./factory";
export * from "./interceptors";
export * from "./overrides";
export * from "./request";
export * from "./constants";
export * from "./controllers";
export * from "./module";
export * from "./core-module";
export * from "./types";
export * from "./decorators";
export * from "./utils";
export * from "./events-module";
// export * from "./webhooks";

export * from "./version";

Metadata.allowReregistration(true);
try {
  Metadata.registerLibrary(PACKAGE_NAME, VERSION);
} finally {
  Metadata.allowReregistration(false);
}
