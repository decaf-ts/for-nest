/**
 * @module for-nest/route-gates
 * @summary Nest request-phase feature-flag route gates.
 * @description Public surface for the request-phase gate enforcement owned by
 * `for-nest`: the guard, the app-injectable evaluator, and the Decoration
 * extension registration.
 * @category Route Gates
 */
export * from "./FeatureFlagRouteGuard";
export * from "./evaluator";
export * from "./extension";
