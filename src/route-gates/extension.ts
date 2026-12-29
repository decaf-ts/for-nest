/**
 * @description Nest extension of the single `@featureFlag` Decoration hook
 * @summary When a controller class or handler carries a request-phase route
 * gate, attach `@UseGuards(FeatureFlagRouteGuard)` to it. Plain model/UI
 * property gates are ignored so they never gain an HTTP guard (RG1). The
 * extension reads the already-written gate metadata rather than the decorator
 * arguments, so stacked decorators in either order behave identically (RG2).
 * Importing this module registers the extension eagerly as part of the
 * restored import-time/static contract; `package.json#sideEffects` lists this
 * entry. No separate setup step is required.
 * @category Route Gates
 * @memberOf module:for-nest
 */
import { Decoration, Metadata } from "@decaf-ts/decoration";
import { UseGuards } from "@nestjs/common";
import {
  GATE_EXTENSION_KEY,
  routeGatesFor,
} from "@decaf-ts/for-http/server";
import { FeatureFlagRouteGuard } from "./FeatureFlagRouteGuard";

const GUARD_MARKER = "route-gate-guard-applied";

function ownerOf(target: any): any {
  return typeof target === "function" ? target : target?.constructor ?? target;
}

function markerKey(propertyKey?: string | symbol): string {
  return typeof propertyKey === "undefined"
    ? Metadata.key(GUARD_MARKER)
    : Metadata.key(GUARD_MARKER, propertyKey.toString());
}

let featureFlagRouteGuardExtensionRegistered = false;

function hasRequestGate(
  target: any,
  propertyKey?: string | symbol
): boolean {
  return routeGatesFor(target, propertyKey).some(
    (gate) => gate.phase === "request"
  );
}

/**
 * @description Registers the Nest route-gate extension on the shared hook
 * @summary Registers the `@featureFlag` extension that attaches
 * `FeatureFlagRouteGuard` to request-phase controller classes and handlers.
 * Invoked automatically at import time as a side effect of `for-nest`'s
 * entrypoint and exported for explicit idempotent calls; repeated calls are
 * no-ops.
 * @function registerFeatureFlagRouteGuardExtension
 * @category Route Gates
 */
export function registerFeatureFlagRouteGuardExtension(): void {
  if (featureFlagRouteGuardExtensionRegistered) return;
  featureFlagRouteGuardExtensionRegistered = true;
  Decoration.for(GATE_EXTENSION_KEY)
    .extend({
      decorator: function nestFeatureFlagExtension() {
        return function nestFeatureFlag(
          target: any,
          propertyKey?: string | symbol,
          descriptor?: PropertyDescriptor
        ) {
          // A plain property (no descriptor) with only a UI gate is not a route.
          if (typeof propertyKey !== "undefined" && !descriptor) {
            return undefined;
          }

          const owner = ownerOf(target);
          if (!hasRequestGate(owner, propertyKey)) return undefined;

          const key = markerKey(propertyKey);
          if (Metadata.get(owner, key)) return undefined;
          Metadata.set(owner, key, true);

          if (typeof propertyKey !== "undefined" && descriptor) {
            UseGuards(FeatureFlagRouteGuard)(
              target,
              propertyKey,
              descriptor
            );
          } else {
            UseGuards(FeatureFlagRouteGuard)(target);
          }
          return undefined;
        };
      },
    })
    .apply();
}

// Register on import so `@featureFlag` controllers get their guard without any
// explicit application wiring.
registerFeatureFlagRouteGuardExtension();
