/**
 * @description Side-effect import activating the shared HTTP server contract
 * @summary Imports `@decaf-ts/for-http/server`, which applies the shared
 * `Adapter`/`Context` static overrides and registers the shared HTTP log
 * parameter renderers on import. The import runs because this module is loaded
 * by `for-nest/overrides/index`, so importing `@decaf-ts/for-nest` activates
 * these hooks automatically.
 * @memberOf module:for-nest
 */
import "@decaf-ts/for-http/server";
