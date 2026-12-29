import "reflect-metadata";
import {
  ForbiddenException,
  NotFoundException,
  RequestMethod,
} from "@nestjs/common";
import {
  CUSTOM_ROUTE_ARGS_METADATA,
  INTERCEPTORS_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
  ROUTE_ARGS_METADATA,
} from "@nestjs/common/constants";
import { RouteParamtypes } from "@nestjs/common/enums/route-paramtypes.enum";
import { Adapter } from "@decaf-ts/core";
import type { Constructor } from "@decaf-ts/decoration";
import { Logging } from "@decaf-ts/logging";
import {
  evaluateRequestRouteGates,
  routeGatesFor,
  type RequestToContextTransformer,
} from "@decaf-ts/for-http/server";
import { DecafRequestContext } from "../request/DecafRequestContext";
import { contextualizeRequestContext } from "../request/contextualize";
import { DecafHandlerExecutor } from "../request/DecafHandlerExecutor";
import { DECAF_HANDLERS } from "../constants";
import {
  AUTH_HANDLER,
  AUTH_META_KEY,
  IS_PUBLIC_KEY,
  REQUIRED_NAMESPACES_KEY,
  REQUIRED_ROLES_KEY,
  SKIP_MODEL_NAMESPACES_KEY,
  SKIP_MODEL_ROLES_KEY,
} from "../auth/constants";
import type { AuthHandler, DecafRequestHandler } from "../types";
import { getRouteGateEvaluator } from "../route-gates/evaluator";
import { AuthInterceptor } from "../auth/AuthInterceptor";

/**
 * @description Description of a runtime-resolved controller invocation.
 * @summary Description of a runtime-resolved controller invocation.
 */
export interface RuntimeControllerInvocation {
  controller: any;
  handlerName: string;
  request: any;
  response: any;
  next: (error?: unknown) => void;
  resolveDependency?: (token: any) => unknown;
}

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

const log = Logging.for("RuntimeControllerInvoker");

function isRequestContextType(type: unknown): boolean {
  return (
    type === DecafRequestContext ||
    (typeof type === "function" && type.name === "DecafRequestContext")
  );
}

function resolveDependency(
  invocation: RuntimeControllerInvocation,
  token: unknown
): unknown {
  if (typeof token === "undefined") return undefined;
  if (!invocation.resolveDependency) return undefined;
  try {
    return invocation.resolveDependency(token);
  } catch {
    return undefined;
  }
}

function instantiateController(
  invocation: RuntimeControllerInvocation,
  context: DecafRequestContext
): any {
  const controller = invocation.controller;
  const paramtypes: any[] =
    Reflect.getMetadata("design:paramtypes", controller) || [];
  const selfDeclared: Array<{ index: number; param: any }> =
    Reflect.getMetadata("self:paramtypes", controller) || [];
  const injected = new Map<number, any>(
    selfDeclared.map((entry) => [entry.index, entry.param])
  );
  const maxParams = Math.max(
    paramtypes.length,
    ...selfDeclared.map((entry) => entry.index + 1),
    0
  );
  if (maxParams > 0) {
    const args: unknown[] = [];
    for (let index = 0; index < maxParams; index += 1) {
      const token = injected.has(index) ? injected.get(index) : paramtypes[index];
      if (isRequestContextType(token)) {
        args[index] = context;
      } else {
        args[index] = resolveDependency(invocation, token);
      }
    }
    return new controller(...args);
  }
  return controller.length > 0 ? new controller(context) : new controller();
}

function buildExecutionContext(
  invocation: RuntimeControllerInvocation,
  context: DecafRequestContext
): any {
  const handler = invocation.controller?.prototype?.[invocation.handlerName];
  const args = [invocation.request, invocation.response, invocation.next];
  return {
    getArgs: () => args,
    getArgByIndex: (index: number) => args[index],
    getClass: () => invocation.controller,
    getHandler: () => handler,
    getType: () => "http",
    switchToHttp: () => ({
      getRequest: () => invocation.request,
      getResponse: () => invocation.response,
      getNext: () => invocation.next,
    }),
    switchToRpc: () => ({
      getData: () => undefined,
      getContext: () => context,
    }),
    switchToWs: () => ({
      getClient: () => undefined,
      getData: () => undefined,
      getPattern: () => undefined,
    }),
  };
}

function controllerParamValue(
  paramtype: number,
  data: any,
  request: any,
  response: any,
  next: (error?: unknown) => void
): unknown {
  switch (paramtype) {
    case RouteParamtypes.REQUEST:
      return request;
    case RouteParamtypes.RESPONSE:
      return response;
    case RouteParamtypes.NEXT:
      return next;
    case RouteParamtypes.BODY:
      return data && request?.body ? request.body[data] : request?.body;
    case RouteParamtypes.RAW_BODY:
      return request?.rawBody ?? request?.body;
    case RouteParamtypes.QUERY:
      return data ? request?.query?.[data] : request?.query;
    case RouteParamtypes.PARAM:
      return data ? request?.params?.[data] : request?.params;
    case RouteParamtypes.HEADERS:
      return data
        ? request?.headers?.[String(data).toLowerCase()]
        : request?.headers;
    case RouteParamtypes.COOKIES:
      return data ? request?.cookies?.[data] : request?.cookies;
    case RouteParamtypes.SIGNED_COOKIES:
      return data
        ? request?.signedCookies?.[data]
        : request?.signedCookies;
    case RouteParamtypes.IP:
      return request?.ip;
    case RouteParamtypes.HOST:
      return request?.hostname;
    default:
      return undefined;
  }
}

function controllerArguments(
  invocation: RuntimeControllerInvocation,
  context: DecafRequestContext
): unknown[] {
  const { controller, handlerName, request, response, next } = invocation;
  const metadata =
    Reflect.getMetadata(ROUTE_ARGS_METADATA, controller, handlerName) ?? {};
  const executionContext = buildExecutionContext(invocation, context);
  const args: unknown[] = [];
  for (const [key, value] of Object.entries(metadata as Record<string, any>)) {
    const [paramtype, indexRaw] = key.split(":");
    const index = Number(value?.index ?? indexRaw);
    if (!Number.isFinite(index)) continue;
    if (key.includes(CUSTOM_ROUTE_ARGS_METADATA)) {
      const factory = value?.factory;
      args[index] =
        typeof factory === "function"
          ? factory(value?.data, executionContext)
          : undefined;
      continue;
    }
    args[index] = controllerParamValue(
      Number(paramtype),
      value?.data,
      request,
      response,
      next
    );
  }
  return args;
}

function routeFor(
  controller: any,
  handlerName: string,
  handler: any
): { method: string; path: string; operation?: string } {
  const classPath =
    (Reflect.getMetadata(PATH_METADATA, controller) as string | undefined) ?? "";
  const handlerPath =
    (Reflect.getMetadata(PATH_METADATA, handler) as string | undefined) ?? "";
  const verbCode = Reflect.getMetadata(METHOD_METADATA, handler);
  const verb = HTTP_VERBS[verbCode] ?? "GET";
  const path = `/${[classPath, handlerPath]
    .map((segment) => `${segment ?? ""}`.replace(/^\/+|\/+$/g, ""))
    .filter(Boolean)
    .join("/")}`;
  return { method: verb, path, operation: handlerName };
}

async function runRouteGates(
  invocation: RuntimeControllerInvocation
): Promise<void> {
  const { controller, handlerName } = invocation;
  const handler = controller?.prototype?.[handlerName];
  const gates = routeGatesFor(controller, handlerName).filter(
    (gate) => gate.phase === "request"
  );
  if (!gates.length) return;
  const route = routeFor(controller, handlerName, handler);
  const decision = await evaluateRequestRouteGates(
    gates,
    {
      controller,
      method: handlerName,
      route,
      request: invocation.request,
      response: invocation.response,
    },
    getRouteGateEvaluator() ?? (() => false)
  );
  if (decision.allowed) return;
  const gateId = gates.map((gate) => gate.keys.join("+")).join(",");
  log.warn(
    `route.gate.denied ${JSON.stringify({
      gateId,
      route: route.path,
      method: handlerName,
      httpMethod: route.method,
      reason: decision.hideAs === 403 ? "forbidden" : "not_found",
    })}`
  );
  if (decision.hideAs === 403) throw new ForbiddenException();
  throw new NotFoundException();
}

async function runRequestHandlers(
  invocation: RuntimeControllerInvocation,
  context: DecafRequestContext
): Promise<void> {
  const resolved = resolveDependency(invocation, DECAF_HANDLERS);
  const handlers = Array.isArray(resolved)
    ? (resolved as DecafRequestHandler[])
    : [];
  if (!handlers.length) return;
  const executor = new DecafHandlerExecutor(handlers, context);
  await executor.exec(invocation.request, invocation.response);
}

function metadataOf(
  key: string,
  handler: any,
  controller: any
): any {
  const handlerValue = Reflect.getMetadata(key, handler);
  if (typeof handlerValue !== "undefined") return handlerValue;
  return Reflect.getMetadata(key, controller);
}

async function applyAuthPolicy(
  invocation: RuntimeControllerInvocation,
  context: DecafRequestContext
): Promise<void> {
  const { controller, handlerName } = invocation;
  const handler = controller?.prototype?.[handlerName];
  const isPublic = Boolean(metadataOf(IS_PUBLIC_KEY, handler, controller));
  const modelName = metadataOf(AUTH_META_KEY, handler, controller) as
    | string
    | Constructor
    | undefined;
  const requiredRoles = metadataOf(REQUIRED_ROLES_KEY, handler, controller) as
    | string[]
    | undefined;
  const requiredNamespaces = metadataOf(
    REQUIRED_NAMESPACES_KEY,
    handler,
    controller
  ) as string[] | undefined;
  const skipModelRoles = Boolean(
    metadataOf(SKIP_MODEL_ROLES_KEY, handler, controller)
  );
  const skipModelNamespaces = Boolean(
    metadataOf(SKIP_MODEL_NAMESPACES_KEY, handler, controller)
  );
  const handlerInterceptors = (Reflect.getMetadata(
    INTERCEPTORS_METADATA,
    handler
  ) ?? []) as unknown[];
  const classInterceptors = (Reflect.getMetadata(
    INTERCEPTORS_METADATA,
    controller
  ) ?? []) as unknown[];
  const authInterceptorApplied = [...handlerInterceptors, ...classInterceptors].includes(
    AuthInterceptor
  );
  const hasAuthMetadata =
    typeof modelName !== "undefined" ||
    Boolean(requiredRoles?.length) ||
    Boolean(requiredNamespaces?.length);
  const authHandler = resolveDependency(invocation, AUTH_HANDLER) as
    | AuthHandler
    | undefined;
  if (isPublic) {
    log.debug(`Public route — skipping auth`);
  } else if (authHandler && (authInterceptorApplied || hasAuthMetadata)) {
    const executionContext = buildExecutionContext(invocation, context);
    await authHandler.authorize(
      executionContext,
      skipModelRoles ? undefined : (modelName as any),
      requiredRoles,
      requiredNamespaces,
      skipModelNamespaces,
      context
    );
  } else if (!authHandler) {
    log.debug(`No auth handler registered`);
  }
  if (authInterceptorApplied || hasAuthMetadata) {
    await applyTransformers(context);
  }
}

async function applyTransformers(context: DecafRequestContext): Promise<void> {
  const flavours = Adapter.flavoursToTransform();
  if (!flavours) return;
  for (const flavour of flavours) {
    const transformer = Adapter.transformerFor(flavour) as
      | RequestToContextTransformer<any>
      | undefined;
    if (!transformer) continue;
    const instance = (transformer as any).from
      ? transformer
      : new (transformer as any)();
    const from = await instance.from(context);
    if (from) context.accumulate(from);
  }
}

/**
 * @description Invokes a controller method resolved at runtime.
 * @summary Invokes a controller method resolved at runtime.
 * @param {any} invocation - The invocation input.
 * @returns {any} The resulting value.
 */
export async function invokeRuntimeController(
  invocation: RuntimeControllerInvocation
): Promise<unknown> {
  const context = new DecafRequestContext(invocation.request);
  contextualizeRequestContext(context, invocation.request);
  await runRouteGates(invocation);
  await runRequestHandlers(invocation, context);
  await applyAuthPolicy(invocation, context);
  const instance = instantiateController(invocation, context);
  const args = await Promise.all(
    controllerArguments(invocation, context).map((value) =>
      Promise.resolve(value)
    )
  );
  return instance[invocation.handlerName](...args);
}
