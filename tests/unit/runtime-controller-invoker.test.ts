import { jest } from "@jest/globals";
import { it } from "@decaf-ts/for-testing";
import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import {
  appendRouteGate,
  type RouteGateMetadata,
} from "@decaf-ts/for-http/server";

import {
  Auth,
  DecafRequestContext,
  Public,
  RequireNamespaces,
  RequireRoles,
  invokeRuntimeController,
  routeGateEvaluatorFromClient,
  setRouteGateEvaluator,
} from "../../src";
import { AUTH_HANDLER } from "../../src/auth/constants";
import { DECAF_HANDLERS } from "../../src/constants";
import { DecafBody } from "../../src/decaf-model/decorators/DecafBody";
import { DecafParams, DecafQuery } from "../../src/decaf-model/decorators/DecafParams";

function requestGate(
  keys: string[],
  overrides: Partial<RouteGateMetadata> = {}
): RouteGateMetadata {
  return {
    keys,
    match: "any",
    phase: "request",
    hideAs: 404,
    source: "controller",
    ...overrides,
  };
}

function makeRequest(overrides: Record<string, any> = {}) {
  return {
    method: "GET",
    url: "/invoker-default",
    headers: {},
    params: {},
    query: {},
    body: {},
    ...overrides,
  };
}

function invoke(
  controller: any,
  handlerName: string,
  options: {
    request?: any;
    response?: any;
    next?: jest.Mock;
    resolveDependency?: (token: any) => unknown;
  } = {}
) {
  const request = options.request ?? makeRequest();
  const response = options.response ?? {};
  const next = options.next ?? jest.fn();
  return invokeRuntimeController({
    controller,
    handlerName,
    request,
    response,
    next,
    resolveDependency: options.resolveDependency,
  });
}

const gateFlags: Record<string, boolean> = {};

function installFlagEvaluator(): void {
  setRouteGateEvaluator(
    routeGateEvaluatorFromClient({
      getBooleanValue: (key: string) => gateFlags[key] === true,
    })
  );
}

@Controller("invoker-gates")
class GateController {
  @Get("ok")
  ok() {
    return { gated: false };
  }

  @Get("hidden")
  hidden() {
    return { hidden: true };
  }

  @Get("forbidden")
  forbidden() {
    return { forbidden: true };
  }
}
appendRouteGate(GateController, requestGate(["invoker.gate404"]), "hidden");
appendRouteGate(
  GateController,
  requestGate(["invoker.gate403"], { hideAs: 403, source: "method" }),
  "forbidden"
);

@Controller("invoker-auth")
@Auth("InvokerWidget")
@RequireRoles("admin")
@RequireNamespaces("org-a")
class AuthController {
  @Get("protected")
  protectedRoute() {
    return { ok: "protected" };
  }

  @Get("public")
  @Public()
  publicRoute() {
    return { ok: "public" };
  }

  @Get("handler-auth")
  @Auth("HandlerModel")
  @RequireRoles("editor")
  handlerAuthRoute() {
    return { ok: "handler-auth" };
  }
}

const handlerInvocationOrder: string[] = [];

@Controller("invoker-handlers")
class HandlerController {
  @Get("run")
  async run() {
    handlerInvocationOrder.push("controller");
    return { ok: "controller-ran" };
  }
}

class InvokerDep {
  value = "dep-value";
}

@Controller("invoker-di")
class DiController {
  constructor(
    private readonly dep: InvokerDep,
    @Inject("self-token") private readonly selfToken: { value: string }
  ) {}

  @Get("di")
  di() {
    return { dep: this.dep?.value, self: this.selfToken?.value };
  }
}

@Controller("invoker-context")
class ContextCtorController {
  constructor(private readonly context: DecafRequestContext) {}

  @Get("ctx")
  ctx() {
    return {
      operation: this.context.getOrUndefined("operation" as any),
      request: this.context.request,
    };
  }
}

class InvokerPayload {
  data?: unknown;

  constructor(data?: unknown) {
    this.data = data;
  }
}

@Controller("invoker-params")
class ParamsController {
  static class = InvokerPayload;

  @Post("echo/:id")
  echo(
    @Body() body: any,
    @DecafBody() decafBody: InvokerPayload,
    @Query("name") queryName: any,
    @Query() queryAll: any,
    @Param("id") id: any,
    @DecafParams([{ name: "id" } as any]) decafParams: any,
    @DecafQuery() decafQuery: any,
    @Req() req: any,
    @Res() res: any
  ) {
    return {
      body,
      decafBody,
      queryName,
      queryAll,
      id,
      decafParams,
      decafQuery,
      req,
      res,
    };
  }
}

describe("RuntimeControllerInvoker (SAA-4802 WP3)", () => {
  afterEach(() => {
    setRouteGateEvaluator(undefined);
    for (const key of Object.keys(gateFlags)) delete gateFlags[key];
  });

  it("evaluates request-phase route gates with 404/403 hideAs statuses and passes route context", async () => {
    gateFlags["invoker.gate404"] = true;
    gateFlags["invoker.gate403"] = true;
    installFlagEvaluator();

    await expect(invoke(GateController, "ok")).resolves.toEqual({ gated: false });
    await expect(invoke(GateController, "hidden")).resolves.toEqual({
      hidden: true,
    });
    await expect(invoke(GateController, "forbidden")).resolves.toEqual({
      forbidden: true,
    });

    gateFlags["invoker.gate404"] = false;
    await expect(invoke(GateController, "hidden")).rejects.toBeInstanceOf(
      NotFoundException
    );
    await expect(invoke(GateController, "hidden")).rejects.toMatchObject({
      status: 404,
    });

    gateFlags["invoker.gate403"] = false;
    await expect(invoke(GateController, "forbidden")).rejects.toBeInstanceOf(
      ForbiddenException
    );
    await expect(invoke(GateController, "forbidden")).rejects.toMatchObject({
      status: 403,
    });

    // Evaluator errors fail closed with the gate's hideAs status.
    setRouteGateEvaluator(() => {
      throw new Error("flag backend unavailable");
    });
    await expect(invoke(GateController, "hidden")).rejects.toBeInstanceOf(
      NotFoundException
    );

    const seen: Array<{ gate: RouteGateMetadata; context: any }> = [];
    setRouteGateEvaluator((gate, context) => {
      seen.push({ gate, context });
      return true;
    });
    await invoke(GateController, "hidden");
    expect(seen).toHaveLength(1);
    expect(seen[0].gate.keys).toEqual(["invoker.gate404"]);
    expect(seen[0].context.phase).toBe("request");
    expect(seen[0].context.controller).toBe(GateController);
    expect(seen[0].context.method).toBe("hidden");
    expect(seen[0].context.route).toMatchObject({
      method: "GET",
      path: "/invoker-gates/hidden",
      operation: "hidden",
    });
  });

  it("enforces auth metadata policy: public skips the handler, protected calls it with roles/namespaces, handler metadata overrides the model", async () => {
    const authorize = jest.fn(async () => undefined);
    const authHandler = { authorize };
    const resolveDependency = jest.fn((token: any) =>
      token === AUTH_HANDLER ? authHandler : undefined
    );

    const publicResult = await invoke(AuthController, "publicRoute", {
      resolveDependency,
    });
    expect(publicResult).toEqual({ ok: "public" });
    expect(authorize).not.toHaveBeenCalled();

    const request = makeRequest({ url: "/invoker-auth/protected" });
    const protectedResult = await invoke(AuthController, "protectedRoute", {
      request,
      resolveDependency,
    });
    expect(protectedResult).toEqual({ ok: "protected" });
    expect(authorize).toHaveBeenCalledTimes(1);
    const call = authorize.mock.calls[0] as unknown[];
    const executionContext = call[0] as any;
    expect(executionContext.getClass()).toBe(AuthController);
    expect(executionContext.getHandler()).toBe(
      AuthController.prototype.protectedRoute
    );
    expect(call[1]).toBe("InvokerWidget");
    expect(call[2]).toEqual(["admin"]);
    expect(call[3]).toEqual(["org-a"]);
    expect(call[4]).toBe(false);
    expect(call[5]).toBeInstanceOf(DecafRequestContext);
    expect((call[5] as DecafRequestContext).request).toBe(request);

    authorize.mockClear();
    const handlerResult = await invoke(AuthController, "handlerAuthRoute", {
      resolveDependency,
    });
    expect(handlerResult).toEqual({ ok: "handler-auth" });
    expect(authorize).toHaveBeenCalledTimes(1);
    const handlerCall = authorize.mock.calls[0] as unknown[];
    expect(handlerCall[1]).toBe("HandlerModel");
    expect(handlerCall[2]).toEqual(["editor"]);
    expect(handlerCall[3]).toEqual(["org-a"]);

    // Missing AUTH_HANDLER leaves the route callable (no handler configured).
    const noHandlerResult = await invoke(AuthController, "protectedRoute", {
      resolveDependency: () => undefined,
    });
    expect(noHandlerResult).toEqual({ ok: "protected" });

    // A rejecting auth handler aborts the route before the controller runs.
    const denied = jest.fn(async () => {
      throw new Error("auth denied");
    });
    await expect(
      invoke(AuthController, "protectedRoute", {
        resolveDependency: (token: any) =>
          token === AUTH_HANDLER ? { authorize: denied } : undefined,
      })
    ).rejects.toThrow("auth denied");
  });

  it("runs DECAF_HANDLERS in order with the contextualized request context before the controller handler", async () => {
    handlerInvocationOrder.length = 0;
    const seen: Array<{ context: any; request: any; response: any }> = [];
    const first = {
      handle: jest.fn(async (context: DecafRequestContext, req: any, res: any) => {
        handlerInvocationOrder.push("handler-1");
        seen.push({ context, request: req, response: res });
        expect(context).toBeInstanceOf(DecafRequestContext);
        expect(context.getOrUndefined("operation" as any)).toBe(
          "GET /invoker-handlers/run"
        );
        expect(context.getOrUndefined("headers" as any)).toEqual({
          "x-probe": "yes",
        });
      }),
    };
    const second = {
      handle: jest.fn(async () => {
        handlerInvocationOrder.push("handler-2");
      }),
    };
    const request = makeRequest({
      url: "/invoker-handlers/run",
      headers: { "x-probe": "yes" },
    });
    const response = { marker: "res" };
    const resolveDependency = jest.fn((token: any) =>
      token === DECAF_HANDLERS ? [first, second] : undefined
    );

    const run = await invoke(HandlerController, "run", {
      request,
      response,
      resolveDependency,
    });
    expect(run).toEqual({ ok: "controller-ran" });
    expect(handlerInvocationOrder).toEqual([
      "handler-1",
      "handler-2",
      "controller",
    ]);
    expect(first.handle).toHaveBeenCalledTimes(1);
    expect(second.handle).toHaveBeenCalledTimes(1);
    expect(seen[0].request).toBe(request);
    expect(seen[0].response).toBe(response);
    expect(resolveDependency).toHaveBeenCalledWith(DECAF_HANDLERS);

    const failing = {
      handle: jest.fn(async () => {
        throw new Error("handler failed");
      }),
    };
    await expect(
      invoke(HandlerController, "run", {
        resolveDependency: (token: any) =>
          token === DECAF_HANDLERS ? [failing] : undefined,
      })
    ).rejects.toThrow("handler failed");
  });

  it("resolves DI constructor dependencies and injects DecafRequestContext", async () => {
    const dependency = new InvokerDep();
    const resolveDependency = jest.fn((token: any) => {
      if (token === InvokerDep) return dependency;
      if (token === "self-token") return { value: "self-value" };
      return undefined;
    });

    const di = await invoke(DiController, "di", { resolveDependency });
    expect(di).toEqual({ dep: "dep-value", self: "self-value" });
    expect(resolveDependency).toHaveBeenCalledWith(InvokerDep);
    expect(resolveDependency).toHaveBeenCalledWith("self-token");

    const request = makeRequest({
      url: "/invoker-context/ctx",
      method: "GET",
      headers: {},
    });
    const contextResult = (await invoke(ContextCtorController, "ctx", {
      request,
    })) as { operation?: string; request?: any };
    expect(contextResult.operation).toBe("GET /invoker-context/ctx");
    expect(contextResult.request).toBe(request);
  });

  it("binds standard and Decaf custom parameter decorators with the documented parsing rules", async () => {
    const request = makeRequest({
      method: "POST",
      url: "/invoker-params/echo/abc",
      headers: { "x-probe": "yes" },
      params: { id: "abc" },
      query: {
        name: "Ada",
        limit: "5",
        offset: "2",
        bookmark: "xyz",
        extra: "1",
      },
      body: { name: "Ada", age: 3 },
    });
    const response = { sentinel: "res" };

    const result = (await invoke(ParamsController, "echo", {
      request,
      response,
    })) as Record<string, any>;

    expect(result.body).toEqual(request.body);
    expect(result.decafBody).toBeInstanceOf(InvokerPayload);
    expect(result.decafBody.data).toEqual(request.body);
    expect(result.queryName).toBe("Ada");
    expect(result.queryAll).toEqual(request.query);
    expect(result.id).toBe("abc");
    expect(result.decafParams).toEqual({
      raw: { id: "abc" },
      valuesInOrder: ["abc"],
      keysInOrder: ["id"],
    });
    expect(result.decafQuery).toMatchObject({
      name: "Ada",
      limit: 5,
      offset: 2,
      bookmark: "xyz",
      extra: "1",
    });
    expect(result.req).toBe(request);
    expect(result.res).toBe(response);
  });
});
