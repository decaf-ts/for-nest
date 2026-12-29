/**
 * @description Nest `Auth` ModelBuilder helper registration
 * @summary Augments the `@decaf-ts/decorator-validation` `ModelBuilder`
 * interface with the `Auth` class-decorator helper and registers the runtime
 * implementation under `Metadata` `DecoratorCategories.MODEL_BUILDER` at
 * import time. Model builders discover `Auth` automatically through the shared
 * category metadata with no separate setup step. `package.json#sideEffects`
 * lists this module as an import-time registration entry.
 * @memberOf module:for-nest
 */
import "@decaf-ts/decorator-validation";
import type { Constructor } from "@decaf-ts/decoration";
import { DecoratorCategories, Metadata } from "@decaf-ts/decoration";
import { Auth } from "../decaf-model/decorators/decorators";

declare module "@decaf-ts/decorator-validation" {
  export interface ModelBuilder<M> {
    /**
     * @description Applies the Nest `@Auth()` class decorator to the model being built
     * @param {string | Constructor} model - The model name or constructor used for the auth decoration.
     * @returns {ModelBuilder<M>} The model builder for chaining.
     */
    Auth(model: string | Constructor): ModelBuilder<M>;
  }
}

/**
 * @description Implements the `ModelBuilder.Auth` helper
 * @summary Applies the Nest `Auth` class decorator through `decorateClass` and
 * returns the originating model builder for chaining.
 * @param {any} this - The model builder being extended.
 * @param {string | Constructor} model - The model name or constructor used for the auth decoration.
 * @returns {any} The model builder instance for chaining.
 * @function builderAuth
 * @memberOf module:for-nest
 */
const builderAuth = function (
  this: any,
  model: string | Constructor
) {
  return this.decorateClass(Auth(model));
};

/**
 * @description Registers the `Auth` ModelBuilder helper at import time
 * @summary Adds `builderAuth` to the shared `Metadata`
 * `DecoratorCategories.MODEL_BUILDER` registry so `ModelBuilder` discovers
 * `Auth` automatically.
 * @memberOf module:for-nest
 */
Metadata.registerDecorator(
  DecoratorCategories.MODEL_BUILDER,
  "Auth",
  builderAuth
);
