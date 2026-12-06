/**
 * @module for-nest/route-gates/evaluator
 * @summary Application-injectable evaluator used by the Nest route gates.
 * @description `for-nest` deliberately does not depend on
 * `@decaf-ts/integrations` (no `for-nest` -> `integrations` cycle). The
 * application that owns the feature-flag stack registers one
 * {@link RouteGateEvaluator} here; the guard and the generated-route mapping
 * both read it lazily at request/bootstrap time.
 * @category Route Gates
 */
import type {
  RouteGateEvaluator,
  RouteGateMetadata,
} from "@decaf-ts/for-http/server";

/**
 * Structural subset of an OpenFeature-shaped client used to evaluate a gate.
 * @category Route Gates
 */
export type RouteGateFlagClient = {
  getBooleanValue: (
    key: string,
    defaultValue?: boolean,
    context?: unknown
  ) => boolean;
};

let currentEvaluator: RouteGateEvaluator | undefined;

/**
 * @summary Registers the process-wide route-gate evaluator.
 * @description Pass `undefined` to clear it (mainly for tests). Until an
 * evaluator is registered, a gate that requires evaluation fails closed.
 * @param {RouteGateEvaluator} [evaluator] - Evaluator backed by the app's
 * feature-flag client.
 * @category Route Gates
 */
export function setRouteGateEvaluator(
  evaluator: RouteGateEvaluator | undefined
): void {
  currentEvaluator = evaluator;
}

/**
 * @summary Returns the registered evaluator, if any.
 * @return {RouteGateEvaluator | undefined} The active evaluator.
 * @category Route Gates
 */
export function getRouteGateEvaluator():
  | RouteGateEvaluator
  | undefined {
  return currentEvaluator;
}

/**
 * @summary Adapts an OpenFeature-shaped client to a {@link RouteGateEvaluator}.
 * @description Applies the gate's `match` (`any`/`all`) over its `keys` through
 * `client.getBooleanValue`. This keeps route evaluation identical to the
 * decorator-side `ruleMatches` semantics without importing the integrations
 * package.
 * @param {RouteGateFlagClient} client - Feature-flag client owned by the app.
 * @return {RouteGateEvaluator} A gate evaluator bound to that client.
 * @category Route Gates
 */
export function routeGateEvaluatorFromClient(
  client: RouteGateFlagClient
): RouteGateEvaluator {
  return (gate: RouteGateMetadata, context) => {
    const evaluationContext = context.context ?? context.request;
    const values = gate.keys.map((key) =>
      client.getBooleanValue(key, false, evaluationContext)
    );
    if (values.length === 0) return true;
    return gate.match === "all" ? values.every(Boolean) : values.some(Boolean);
  };
}
