import { jest } from "@jest/globals";
import { it } from "@decaf-ts/for-testing";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { Adapter, Repository } from "@decaf-ts/core";
// @ts-expect-error ram
import { RamAdapter, RamFlavour } from "@decaf-ts/core/ram";
import { InternalError } from "@decaf-ts/db-decorators";
import WebSocket from "ws";
import { DecafModule, ObserverSubscriptionRegistry } from "../../src";
import { DecafExceptionFilter } from "../../src/factory/exceptions";
import { AuthModule } from "./fakes/auth.module";
import { ProcessStep } from "./fakes/models/ProcessStep";
import { Fake } from "./fakes/models/Fake";

RamAdapter.decoration();
Adapter.setCurrent(RamFlavour);
jest.setTimeout(60000);

const PROTOCOL = "decaf-events.v1";
const ORIGIN = "http://127.0.0.1";

type SseClient = {
  status: number;
  events: any[][];
  ended: () => boolean;
  close: () => void;
};

type WsClient = {
  socket: WebSocket;
  messages: any[][];
  closed: Promise<{ code: number; reason: string }>;
  isClosed: () => boolean;
  close: () => void;
};

type HandshakeResult =
  | { ok: true; client: WsClient }
  | { ok: false; status?: number; error?: string };

type Backend = {
  app: INestApplication;
  url: string;
  wsUrl: string;
  baseWs: string;
  registry: ObserverSubscriptionRegistry;
};

type Consumer = { close: () => void };

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor(
  predicate: () => boolean,
  timeoutMs = 10000
): Promise<boolean> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (predicate()) return true;
    await delay(20);
  }
  return predicate();
}

function liveStreams(): number {
  return (Adapter.get(RamFlavour) as any)?.observerHandler?.count() ?? 0;
}

class BearerIdentityHandler {
  async handle(context: any, req: any): Promise<void> {
    const user = req?.headers?.authorization?.split(" ")[1];
    if (user) context.accumulate({ user });
  }
}

async function openSse(
  url: string,
  headers: Record<string, string> = {}
): Promise<SseClient> {
  const abort = new AbortController();
  const response = await fetch(url, {
    headers: { accept: "text/event-stream", ...headers },
    signal: abort.signal,
  });
  let ended = false;
  const client: SseClient = {
    status: response.status,
    events: [],
    ended: () => ended,
    close: () => abort.abort(),
  };
  void (async () => {
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let split: number;
        while ((split = buffer.indexOf("\n\n")) >= 0) {
          const block = buffer.slice(0, split);
          buffer = buffer.slice(split + 2);
          const type = /^event: (.*)$/m.exec(block)?.[1] ?? "message";
          const data = /^data: (.*)$/m.exec(block)?.[1] ?? "";
          if (type === "message") client.events.push(JSON.parse(data));
        }
      }
    } catch {
      // aborted
    } finally {
      ended = true;
    }
  })();
  return client;
}

function connectWs(
  wsUrl: string,
  grant: string,
  opts: {
    origin?: string;
    headers?: Record<string, string>;
    protocols?: string[];
  } = {}
): Promise<HandshakeResult> {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  if (opts.origin !== undefined) headers.origin = opts.origin;
  const protocols = opts.protocols ?? [PROTOCOL, `decaf-grant.${grant}`];
  const socket =
    protocols.length === 0
      ? new WebSocket(wsUrl, { headers })
      : new WebSocket(wsUrl, protocols, { headers });
  return new Promise((resolve) => {
    let settled = false;
    let closeInfo: { code: number; reason: string } | undefined;
    let resolveClosed!: (value: { code: number; reason: string }) => void;
    const closed = new Promise<{ code: number; reason: string }>((r) => {
      resolveClosed = r;
    });
    const client: WsClient = {
      socket,
      messages: [],
      closed,
      isClosed: () => closeInfo !== undefined,
      close: () => socket.close(),
    };
    const fail = (result: HandshakeResult) => {
      if (settled) return;
      settled = true;
      try {
        socket.terminate();
      } catch {
        // already gone
      }
      resolve(result);
    };
    socket.on("message", (data) => {
      client.messages.push(JSON.parse(String(data)));
    });
    socket.on("close", (code, reason) => {
      closeInfo = { code, reason: reason.toString() };
      resolveClosed(closeInfo);
    });
    socket.on("unexpected-response", (_request, response) => {
      const status = response.statusCode;
      response.resume();
      fail({ ok: false, status });
    });
    socket.on("error", (error: unknown) => {
      fail({
        ok: false,
        error: String((error as Error)?.message ?? error),
      });
    });
    socket.on("open", () => {
      if (settled) return;
      settled = true;
      resolve({ ok: true, client });
    });
  });
}

async function backend(
  observerOptions: Record<string, unknown>,
  identifyRequests = false
): Promise<Backend> {
  const moduleRef = await Test.createTestingModule({
    imports: [
      AuthModule,
      await DecafModule.forRootAsync({
        conf: [[RamAdapter, {}]],
        autoControllers: true,
        autoServices: false,
        handlers: identifyRequests ? [BearerIdentityHandler] : [],
        observerOptions: {
          enableObserverEvents: true,
          websocket: true,
          ...observerOptions,
        },
      } as any),
    ],
  }).compile();
  const app = moduleRef.createNestApplication({ logger: false });
  app.useGlobalFilters(new DecafExceptionFilter());
  await app.init();
  await app.listen(0, "127.0.0.1");
  const address = app.getHttpServer().address();
  if (!address || typeof address === "string")
    throw new InternalError("no address");
  const host = `127.0.0.1:${address.port}`;
  return {
    app,
    url: `http://${host}/events`,
    wsUrl: `ws://${host}/events`,
    baseWs: `ws://${host}`,
    registry: app.get(ObserverSubscriptionRegistry, { strict: false }),
  };
}

async function subscribe(
  url: string,
  headers: Record<string, string>,
  body: Record<string, unknown>
): Promise<{ status: number; body: Record<string, any> }> {
  const response = await fetch(`${url}/subscribe`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  let parsed: Record<string, any> = {};
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = {};
  }
  return { status: response.status, body: parsed };
}

async function unsubscribe(
  url: string,
  headers: Record<string, string>
): Promise<void> {
  await fetch(`${url}/unsubscribe`, { method: "POST", headers });
}

async function grantFor(
  url: string,
  headers: Record<string, string>,
  topics: string[] = ["ProcessStep.*"]
): Promise<{ grant: string; headers: Record<string, string> }> {
  const response = await subscribe(url, headers, { topics, grant: true });
  if (response.status !== 201 || typeof response.body.grant !== "string") {
    throw new InternalError(
      `Grant subscribe failed with ${response.status}: ${JSON.stringify(response.body)}`
    );
  }
  return { grant: response.body.grant, headers };
}

async function emitLarge(id: string, payload: unknown): Promise<void> {
  const handler = (Adapter.get(RamFlavour) as any)?.observerHandler;
  const observers = (handler?.observers ?? []).filter(
    (entry: any) => !entry.filter || entry.filter(ProcessStep, "create", id)
  );
  await Promise.allSettled(
    observers.map((entry: any) =>
      entry.observer.refresh(ProcessStep, "create", id, payload)
    )
  );
}

let seq = 0;
const newProcessStep = (label = "step") =>
  new ProcessStep({
    id: `ws-${++seq}-${Math.random().toString(36).slice(2, 6)}`,
    currentStep: 1,
    totalSteps: 1,
    label,
  });
const newFake = () =>
  new Fake({
    id: `ws-fk-${++seq}-${Math.random().toString(36).slice(2, 6)}`,
    name: "fake",
  });

describe("WebSocket observer events contract (DECAF-895)", () => {
  const consumers: Consumer[] = [];
  const backends: Backend[] = [];

  const trackSse = async (url: string, headers: Record<string, string> = {}) => {
    const client = await openSse(url, headers);
    consumers.push({ close: () => client.close() });
    return client;
  };
  const trackWs = async (
    wsUrl: string,
    grant: string,
    opts: { origin?: string; headers?: Record<string, string> } = {}
  ) => {
    const result = await connectWs(wsUrl, grant, opts);
    if (!result.ok)
      throw new InternalError(
        `WebSocket handshake failed: ${result.status ?? result.error}`
      );
    consumers.push({ close: () => result.client.socket.terminate() });
    return result.client;
  };
  const makeBackend = async (
    options: Record<string, unknown>,
    identifyRequests = false
  ) => {
    const result = await backend(options, identifyRequests);
    backends.push(result);
    return result;
  };

  afterEach(async () => {
    for (const consumer of consumers.splice(0)) {
      try {
        consumer.close();
      } catch {
        // already closed
      }
    }
    for (const { app } of backends.splice(0)) {
      try {
        app.getHttpServer().closeAllConnections?.();
        await app.close();
      } catch {
        // already closed by the test
      }
    }
    await waitFor(() => liveStreams() === 0, 3000);
  });

  it("broadcasts the same normalized tuple over SSE and WebSocket", async () => {
    const { url, wsUrl, app } = await makeBackend({});
    expect(app.getHttpServer().listenerCount("upgrade")).toBe(1);

    const headers = { "x-correlation-id": "ws-broadcast", origin: ORIGIN };
    const grantResponse = await subscribe(url, headers, {
      topics: [],
      grant: true,
    });
    expect(grantResponse.status).toBe(201);
    expect(grantResponse.body.enabled).toBe(false);
    expect(grantResponse.body.grant).toMatch(/^[A-Za-z0-9_-]+$/);

    const sse = await trackSse(url);
    const ws = await trackWs(wsUrl, grantResponse.body.grant, {
      origin: ORIGIN,
    });
    expect(ws.socket.protocol).toBe(PROTOCOL);
    expect(await waitFor(() => liveStreams() === 2)).toBe(true);

    const step = newProcessStep();
    await Repository.forModel(ProcessStep).create(step);

    expect(
      await waitFor(() => sse.events.length === 1 && ws.messages.length === 1)
    ).toBe(true);
    expect(ws.messages[0][0]).toBe(ProcessStep.name);
    expect(ws.messages[0][1]).toBe("create");
    expect(ws.messages[0][2]).toBe(step.id);
    expect(ws.messages[0]).toEqual(sse.events[0]);
  });

  it("subscribes and filters topics identically on SSE and WebSocket", async () => {
    const { url, wsUrl } = await makeBackend({ subscriptionMode: true });

    const sseHeaders = { "x-correlation-id": "sse-sub", origin: ORIGIN };
    const sseSub = await subscribe(url, sseHeaders, {
      topics: ["ProcessStep.*"],
    });
    expect(sseSub.status).toBe(201);
    expect(sseSub.body.topics).toEqual(["ProcessStep.*"]);
    expect(sseSub.body.grant).toBeUndefined();

    const wsHeaders = { "x-correlation-id": "ws-sub", origin: ORIGIN };
    const wsSub = await subscribe(url, wsHeaders, {
      topics: ["ProcessStep.*"],
      grant: true,
    });
    expect(wsSub.status).toBe(201);
    expect(wsSub.body.topics).toEqual(["ProcessStep.*"]);

    const sse = await trackSse(url, sseHeaders);
    const ws = await trackWs(wsUrl, wsSub.body.grant, { origin: ORIGIN });
    expect(ws.socket.protocol).toBe(PROTOCOL);
    expect(await waitFor(() => liveStreams() === 2)).toBe(true);

    await Repository.forModel(Fake).create(newFake());
    const step = newProcessStep();
    await Repository.forModel(ProcessStep).create(step);

    expect(
      await waitFor(() => sse.events.length === 1 && ws.messages.length === 1)
    ).toBe(true);
    expect(sse.events[0][0]).toBe(ProcessStep.name);
    expect(ws.messages[0][0]).toBe(ProcessStep.name);
    expect(ws.messages[0][2]).toBe(step.id);
    expect(ws.messages[0]).toEqual(sse.events[0]);
  });

  it("runs acceptTopics and the topic limit from the stream options", async () => {
    const { url, wsUrl, registry } = await makeBackend({
      subscriptionMode: true,
      stream: {
        acceptTopics: async (_request: unknown, topics: string[]) =>
          topics.filter((topic) => topic.startsWith("ProcessStep")),
        limits: { topics: 2 },
      },
    });
    const headers = { "x-correlation-id": "cid-hooks", origin: ORIGIN };

    const accepted = await subscribe(url, headers, {
      topics: ["ProcessStep.*", "Fake.*"],
      grant: true,
    });
    expect(accepted.status).toBe(201);
    expect(accepted.body.topics).toEqual(["ProcessStep.*"]);
    expect(registry.topicsFor("cid:cid-hooks")).toEqual(["ProcessStep.*"]);

    const tooMany = await subscribe(url, headers, {
      topics: [
        "ProcessStep.*",
        "ProcessStep.create.*",
        "ProcessStep.update.*",
      ],
    });
    expect(tooMany.status).toBe(400);

    const ws = await trackWs(wsUrl, accepted.body.grant, { origin: ORIGIN });
    expect(await waitFor(() => liveStreams() === 1)).toBe(true);
    await Repository.forModel(Fake).create(newFake());
    const step = newProcessStep();
    await Repository.forModel(ProcessStep).create(step);
    expect(await waitFor(() => ws.messages.length === 1)).toBe(true);
    expect(ws.messages[0][0]).toBe(ProcessStep.name);
    expect(ws.messages[0][2]).toBe(step.id);
  });

  it("rejects malformed, mismatched and replayed upgrades without cleaning a valid grant", async () => {
    const { url, wsUrl, baseWs } = await makeBackend({ subscriptionMode: true });
    const headers = { "x-correlation-id": "cid-bad-upgrade", origin: ORIGIN };

    const missing = await connectWs(wsUrl, "unused", {
      protocols: [],
      origin: ORIGIN,
    });
    expect(missing.ok).toBe(false);
    expect(missing.ok ? 0 : missing.status).toBe(400);

    const fixedOnly = await connectWs(wsUrl, "unused", {
      protocols: [PROTOCOL],
      origin: ORIGIN,
    });
    expect(fixedOnly.ok).toBe(false);
    expect(fixedOnly.ok ? 0 : fixedOnly.status).toBe(400);

    const grantOnly = await connectWs(wsUrl, "unused", {
      protocols: ["decaf-grant.abcdef"],
      origin: ORIGIN,
    });
    expect(grantOnly.ok).toBe(false);
    expect(grantOnly.ok ? 0 : grantOnly.status).toBe(400);

    const malformed = await connectWs(wsUrl, "bad.grant", { origin: ORIGIN });
    expect(malformed.ok).toBe(false);
    expect(malformed.ok ? 0 : malformed.status).toBe(400);

    const { grant: first } = await grantFor(url, headers);
    const wrongOrigin = await connectWs(
      wsUrl,
      first,
      { origin: "http://evil.local" }
    );
    expect(wrongOrigin.ok).toBe(false);
    expect(wrongOrigin.ok ? 0 : wrongOrigin.status).toBe(403);

    const { grant: second } = await grantFor(url, headers);
    const wrongRoute = await connectWs(`${baseWs}/events/other`, second, {
      origin: ORIGIN,
    });
    expect(wrongRoute.ok).toBe(false);
    expect(wrongRoute.ok ? 0 : wrongRoute.status).toBe(200);

    const { grant: third } = await grantFor(url, headers);
    const noOrigin = await connectWs(wsUrl, third, {});
    expect(noOrigin.ok).toBe(false);
    expect(noOrigin.ok ? 0 : noOrigin.status).toBe(403);

    const { grant: fourth } = await grantFor(url, headers);
    const extra = await connectWs(wsUrl, fourth, {
      protocols: [PROTOCOL, `decaf-grant.${fourth}`, "extra"],
      origin: ORIGIN,
    });
    expect(extra.ok).toBe(false);
    expect(extra.ok ? 0 : extra.status).toBe(400);

    const { grant: fifth } = await grantFor(url, headers);
    const accepted = await connectWs(wsUrl, fifth, { origin: ORIGIN });
    expect(accepted.ok).toBe(true);
    if (accepted.ok) consumers.push({ close: () => accepted.client.close() });
    expect(accepted.ok && accepted.client.socket.protocol).toBe(PROTOCOL);

    const replay = await connectWs(wsUrl, fifth, { origin: ORIGIN });
    expect(replay.ok).toBe(false);
    expect(replay.ok ? 0 : replay.status).toBe(403);

    const noIdentity = await fetch(`${url}/subscribe`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ topics: ["ProcessStep.*"], grant: true }),
    });
    expect(noIdentity.status).toBe(400);
    expect(liveStreams()).toBe(1);
  });

  it("gates subscribe and upgrade separately with authenticate and admit", async () => {
    const admitted: string[] = [];
    const { url, wsUrl, registry } = await makeBackend({
      subscriptionMode: true,
      authenticate: true,
      stream: {
        admit: (request: any) => {
          admitted.push(`${request.url}:${request.headers["x-admit"] ?? ""}`);
          return request.headers["x-admit"] === "yes";
        },
      },
    });
    const headers = {
      authorization: "Bearer bob",
      "x-correlation-id": "tab",
      origin: ORIGIN,
    };

    const anonymous = await subscribe(url, { origin: ORIGIN }, {
      topics: ["ProcessStep.*"],
      grant: true,
    });
    expect(anonymous.status).toBe(401);

    const notAdmitted = await subscribe(url, headers, {
      topics: ["ProcessStep.*"],
      grant: true,
    });
    expect(notAdmitted.status).toBe(403);

    const granted = await subscribe(
      url,
      { ...headers, "x-admit": "yes" },
      { topics: ["ProcessStep.*"], grant: true }
    );
    expect(granted.status).toBe(201);
    expect(registry.topicsFor("user:bob:tab")).toEqual(["ProcessStep.*"]);

    const refusedUpgrade = await connectWs(wsUrl, granted.body.grant, {
      origin: ORIGIN,
    });
    expect(refusedUpgrade.ok).toBe(false);
    expect(refusedUpgrade.ok ? 0 : refusedUpgrade.status).toBe(403);

    const ws = await trackWs(wsUrl, granted.body.grant, {
      origin: ORIGIN,
      headers: { "x-admit": "yes" },
    });
    expect(await waitFor(() => liveStreams() === 1)).toBe(true);
    const step = newProcessStep();
    await Repository.forModel(ProcessStep).create(step);
    expect(await waitFor(() => ws.messages.length === 1)).toBe(true);
    expect(ws.messages[0][2]).toBe(step.id);
    expect(admitted.some((entry) => entry.endsWith("/events:yes"))).toBe(true);
    expect(admitted.some((entry) => entry.includes("subscribe"))).toBe(true);

    const replay = await connectWs(wsUrl, granted.body.grant, {
      origin: ORIGIN,
      headers: { "x-admit": "yes" },
    });
    expect(replay.ok).toBe(false);
    expect(replay.ok ? 0 : replay.status).toBe(403);

    await unsubscribe(url, { ...headers, "x-admit": "yes" });
    ws.close();
    expect(await waitFor(() => ws.isClosed())).toBe(true);
  });

  it("shares one registry across carriers and only the current claim cleans up", async () => {
    const claims: Array<{ url: string; fingerprint: string; upgrade?: string }> = [];
    const { url, wsUrl, registry } = await makeBackend({
      subscriptionMode: true,
      stream: {
        onClaim: (request: any, fingerprint: string) => {
          claims.push({
            url: request.url,
            fingerprint,
            upgrade: request.headers?.upgrade,
          });
        },
      },
    });
    const headers = { "x-correlation-id": "shared", origin: ORIGIN };
    await subscribe(url, headers, { topics: ["ProcessStep.*"] });
    const sse = await trackSse(url, headers);
    expect(await waitFor(() => liveStreams() === 1)).toBe(true);

    const { grant } = await grantFor(url, headers, ["ProcessStep.*"]);
    const ws = await trackWs(wsUrl, grant, { origin: ORIGIN });
    expect(await waitFor(() => sse.ended())).toBe(true);
    expect(await waitFor(() => liveStreams() === 1)).toBe(true);
    expect(claims.map((claim) => claim.fingerprint)).toEqual([
      "cid:shared",
      "cid:shared",
    ]);
    expect(claims[0].upgrade).toBeUndefined();
    expect(claims[1].upgrade).toBe("websocket");

    const first = newProcessStep();
    await Repository.forModel(ProcessStep).create(first);
    expect(await waitFor(() => ws.messages.length === 1)).toBe(true);
    expect(ws.messages[0][2]).toBe(first.id);
    expect(sse.events).toEqual([]);

    const { grant: nextGrant } = await grantFor(url, headers, ["ProcessStep.*"]);
    const ws2 = await trackWs(wsUrl, nextGrant, { origin: ORIGIN });
    expect(await waitFor(() => ws.isClosed())).toBe(true);
    expect((await ws.closed).code).toBe(1000);
    expect(await waitFor(() => liveStreams() === 1)).toBe(true);
    expect(registry.topicsFor("cid:shared")).toEqual(["ProcessStep.*"]);

    const second = newProcessStep();
    await Repository.forModel(ProcessStep).create(second);
    expect(await waitFor(() => ws2.messages.length === 1)).toBe(true);
    expect(ws2.messages[0][2]).toBe(second.id);
    expect(ws.messages).toHaveLength(1);

    ws2.close();
    expect(await waitFor(() => ws2.isClosed())).toBe(true);
    expect(await waitFor(() => liveStreams() === 0)).toBe(true);
    expect(await waitFor(() => registry.topicsFor("cid:shared").length === 0)).toBe(
      true
    );
  });

  it("recovers from drops and restores grant-reserved topics after an old close", async () => {
    const { url, wsUrl, registry } = await makeBackend({
      subscriptionMode: true,
    });
    const headers = { "x-correlation-id": "reconnect", origin: ORIGIN };
    const { grant: firstGrant } = await grantFor(url, headers, [
      "ProcessStep.*",
    ]);
    const ws1 = await trackWs(wsUrl, firstGrant, { origin: ORIGIN });
    expect(await waitFor(() => liveStreams() === 1)).toBe(true);

    const { grant: secondGrant } = await grantFor(url, headers, [
      "ProcessStep.*",
    ]);
    ws1.close();
    expect(await waitFor(() => ws1.isClosed())).toBe(true);
    expect(await waitFor(() => liveStreams() === 0)).toBe(true);
    expect(await waitFor(() => registry.topicsFor("cid:reconnect").length === 0)).toBe(
      true
    );

    const ws2 = await trackWs(wsUrl, secondGrant, { origin: ORIGIN });
    expect(await waitFor(() => liveStreams() === 1)).toBe(true);
    expect(await waitFor(() => registry.topicsFor("cid:reconnect").length === 1)).toBe(
      true
    );
    const step = newProcessStep();
    await Repository.forModel(ProcessStep).create(step);
    expect(await waitFor(() => ws2.messages.length === 1)).toBe(true);
    expect(ws2.messages[0][2]).toBe(step.id);

    ws2.socket.terminate();
    expect(await waitFor(() => liveStreams() === 0)).toBe(true);
    expect(await waitFor(() => registry.topicsFor("cid:reconnect").length === 0)).toBe(
      true
    );

    const { grant: thirdGrant } = await grantFor(url, headers, [
      "ProcessStep.*",
    ]);
    const ws3 = await trackWs(wsUrl, thirdGrant, { origin: ORIGIN });
    const second = newProcessStep();
    await Repository.forModel(ProcessStep).create(second);
    expect(await waitFor(() => ws3.messages.length === 1)).toBe(true);
    expect(ws3.messages[0][2]).toBe(second.id);
    ws3.close();
    expect(await waitFor(() => liveStreams() === 0)).toBe(true);
  });

  it("closes policy-violating messages with 1008 and cleans up on orderly close", async () => {
    const { url, wsUrl, registry } = await makeBackend({
      subscriptionMode: true,
    });
    const headers = { "x-correlation-id": "policy", origin: ORIGIN };
    const { grant } = await grantFor(url, headers, ["ProcessStep.*"]);
    const ws = await trackWs(wsUrl, grant, { origin: ORIGIN });
    expect(await waitFor(() => liveStreams() === 1)).toBe(true);

    ws.socket.send("hello");
    const close = await ws.closed;
    expect(close.code).toBe(1008);
    expect(await waitFor(() => liveStreams() === 0)).toBe(true);
    expect(await waitFor(() => registry.topicsFor("cid:policy").length === 0)).toBe(
      true
    );

    const { grant: nextGrant } = await grantFor(url, headers, [
      "ProcessStep.*",
    ]);
    const orderly = await trackWs(wsUrl, nextGrant, { origin: ORIGIN });
    expect(await waitFor(() => liveStreams() === 1)).toBe(true);
    orderly.socket.close(1000, "bye");
    expect((await orderly.closed).code).toBe(1000);
    expect(await waitFor(() => liveStreams() === 0)).toBe(true);
    expect(await waitFor(() => registry.topicsFor("cid:policy").length === 0)).toBe(
      true
    );
  });

  it("drops a reader that stopped reading while a healthy reader continues", async () => {
    const { url, wsUrl } = await makeBackend({
      subscriptionMode: true,
      stream: {
        limits: {
          behindBytes: 4096,
          stalledMs: 100,
          sendingGraceMs: 5000,
        },
      },
    });
    const slowHeaders = { "x-correlation-id": "slow", origin: ORIGIN };
    const fastHeaders = { "x-correlation-id": "fast", origin: ORIGIN };
    const { grant: slowGrant } = await grantFor(url, slowHeaders, [
      "ProcessStep.*",
    ]);
    const { grant: fastGrant } = await grantFor(url, fastHeaders, [
      "ProcessStep.*",
    ]);
    const slow = await trackWs(wsUrl, slowGrant, { origin: ORIGIN });
    const fast = await trackWs(wsUrl, fastGrant, { origin: ORIGIN });
    expect(await waitFor(() => liveStreams() === 2)).toBe(true);

    (slow.socket as any)._socket.pause();
    const big = "x".repeat(96 * 1024);
    for (let i = 0; i < 200; i++) {
      if (liveStreams() < 2) break;
      await emitLarge(`slow-${i}`, big);
    }
    expect(await waitFor(() => liveStreams() === 1, 15000)).toBe(true);

    const last = newProcessStep();
    await Repository.forModel(ProcessStep).create(last);
    expect(
      await waitFor(() =>
        fast.messages.some((message) => message[2] === last.id)
      )
    ).toBe(true);
    expect(fast.socket.readyState).toBe(WebSocket.OPEN);
  });

  it("closes open sockets with 1001 and detaches when the application closes", async () => {
    const { app, url, wsUrl } = await makeBackend({
      subscriptionMode: true,
    });
    const headers = { "x-correlation-id": "shutdown", origin: ORIGIN };
    const { grant } = await grantFor(url, headers, ["ProcessStep.*"]);
    const ws = await trackWs(wsUrl, grant, { origin: ORIGIN });
    expect(await waitFor(() => liveStreams() === 1)).toBe(true);
    const server = app.getHttpServer();

    await app.close();
    expect((await ws.closed).code).toBe(1001);
    expect(server.listenerCount("upgrade")).toBe(0);
    expect(String(server.shouldUpgradeCallback)).toContain("listenerCount");
  });
});
