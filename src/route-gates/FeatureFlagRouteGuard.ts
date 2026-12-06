/**
 * @module for-nest/route-gates/FeatureFlagRouteGuard
 * @summary Request-phase feature-flag route guard for Nest controllers.
 * @description Reads the request-phase gates registered on the controller
 * class and handler, evaluates them through the shared `for-http/server`
 * request-gate evaluator, and fails closed. Attached per route by the Nest
 * {@link ../decoration} extension (hand-written controllers) and by the
 * generated-controller mapping (`FromModelController`).
 * @category Route Gates
 */
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
  RequestMethod,
} from "@nestjs/common";
import { METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { Reflector } from "@nestjs/core";
import { Logging } from "@decaf-ts/logging";
import {
  evaluateRequestRouteGates,
  routeGatesFor,
} from "@decaf-ts/for-http/server";
import { getRouteGateEvaluator } from "./evaluator";

const HTTP_VERBS: Record<number, string> = {
  [RequestMethod.GET]: "GET",
  [RequestMethod.POST]: "POST",
  [RequestMethod.PUT]: "PUT",
  [RequestMethod.DELETE]: "DELETE",
  [RequestMethod.PATCH]: "PATCH",
  [RequestMethod.OPTIONS]: "OPTIONS",
  [RequestMethod.HEAD]: "HEAD",
  [RequestMethod.ALL]: "ALL",
};

/**
 * @summary Guard that enforces request-phase route gates registered through
 * `@featureFlag` / `@featureRoute`.
 * @description A controller/handler with no request gates short-circuits to
 * `true` before any evaluation (no measurable overhead). A denial throws
 * `ForbiddenException` for a `403` gate or `NotFoundException` for the default
 * `404` gate. Gate evaluation errors fail closed. The request body is never
 * logged.
 * @category Route Gates
 */
@Injectable()
export class FeatureFlagRouteGuard implements CanActivate {
  private static readonly log = Logging.for(FeatureFlagRouteGuard.name);

  constructor(private readonly reflector: Reflector) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const handler = context.getHandler() as (...args: any[]) => any;
    const controller = context.getClass();
    const method = handler?.name;
    const gates = routeGatesFor(controller, method).filter(
      (gate) => gate.phase === "request"
    );

    if (!gates.length) return true;

    const http = context.switchToHttp();
    const request = http.getRequest();
    const response = http.getResponse();
    const route = this.routeFor(controller, handler, method);

    const decision = await evaluateRequestRouteGates(
      gates,
      {
        controller,
        method,
        route,
        request,
        response,
      },
      getRouteGateEvaluator() ?? (() => false)
    );

    if (decision.allowed) return true;

    this.emitDenied(gates, route, method, decision.hideAs);
    if (decision.hideAs === 403) throw new ForbiddenException();
    throw new NotFoundException();
  }

  private routeFor(
    controller: any,
    handler: (...args: any[]) => any,
    method?: string
  ): { method: string; path: string; operation?: string } {
    const classPath =
      this.reflector.get<string>(PATH_METADATA, controller) ?? "";
    const handlerPath =
      this.reflector.get<string>(PATH_METADATA, handler) ?? "";
    const verbCode = this.reflector.get<number>(METHOD_METADATA, handler);
    const verb = HTTP_VERBS[verbCode] ?? "GET";
    const path = `/${[classPath, handlerPath]
      .map((segment) => `${segment ?? ""}`.replace(/^\/+|\/+$/g, ""))
      .filter(Boolean)
      .join("/")}`;
    return { method: verb, path, operation: method };
  }

  private emitDenied(
    gates: { keys: string[]; match: string; source: string }[],
    route: { method: string; path: string },
    method: string | undefined,
    hideAs: 403 | 404
  ): void {
    const gateId = gates.map((gate) => gate.keys.join("+")).join(",");
    FeatureFlagRouteGuard.log.warn(
      `route.gate.denied ${JSON.stringify({
        gateId,
        route: route.path,
        method,
        httpMethod: route.method,
        reason: hideAs === 403 ? "forbidden" : "not_found",
      })}`
    );
  }
}
