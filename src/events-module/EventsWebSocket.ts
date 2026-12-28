import { Inject, Injectable, OnModuleDestroy, OnModuleInit, Optional } from "@nestjs/common";
import { HttpAdapterHost } from "@nestjs/core";
import { Adapter } from "@decaf-ts/core";
import { Logging } from "@decaf-ts/logging";
import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import type { WebSocket, WebSocketServer } from "ws";
import type { ObserverEventsOptions } from "../types";
import {
  LISTENING_ADAPTERS_FLAVOURS,
  OBSERVER_EVENTS_OPTIONS,
  OBSERVER_EVENTS_PATH,
} from "./constant";
import { EventsStream } from "./EventsStream";
import {
  ObserverSubscriptionRegistry,
  type ObserverGrant,
} from "./ObserverSubscriptionRegistry";
import { normalizeStreamPath, requestOrigin } from "./utils";

const EVENTS_PROTOCOL = "decaf-events.v1";
const GRANT_PROTOCOL_PREFIX = "decaf-grant.";
const GRANT_PATTERN = /^[A-Za-z0-9_-]+$/;
const TOKEN_PATTERN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

const HEARTBEAT_INTERVAL_MS = 15000;

const DEFAULT_LIMITS = {
  messageBytes: 1024 * 1024,
  behindBytes: 1024 * 1024,
  stalledMs: 10_000,
  sendingGraceMs: 120_000,
};

interface ParsedProtocols {
  grant: string;
}

function pathOf(request: IncomingMessage): string {
  const raw = request.url ?? "";
  const path = /^https?:\/\//i.test(raw)
    ? new URL(raw).pathname
    : raw.split("?")[0];
  return normalizeStreamPath(path || "/");
}

function parseProtocols(
  header: string | string[] | undefined
): ParsedProtocols | undefined {
  if (header === undefined) return undefined;
  const raw = Array.isArray(header) ? header.join(",") : header;
  const tokens = raw.split(",").map((token) => token.trim());
  if (tokens.length !== 2 || tokens.some((token) => !TOKEN_PATTERN.test(token)))
    return undefined;
  if (tokens.filter((token) => token === EVENTS_PROTOCOL).length !== 1)
    return undefined;
  const offers = tokens.filter((token) =>
    token.startsWith(GRANT_PROTOCOL_PREFIX)
  );
  if (offers.length !== 1) return undefined;
  const grant = offers[0].slice(GRANT_PROTOCOL_PREFIX.length);
  if (!grant || !GRANT_PATTERN.test(grant)) return undefined;
  return { grant };
}

function waitingBytes(socket: WebSocket): number {
  const state = (socket as unknown as {
    _socket?: { _handle?: { writeQueueSize?: unknown } };
  })._socket;
  const queued = state?._handle?.writeQueueSize;
  return typeof queued === "number" && Number.isFinite(queued)
    ? Math.max(0, queued)
    : socket.bufferedAmount;
}

function refuse(socket: Duplex, status: string): void {
  if (socket.destroyed) return;
  socket.once("finish", () => socket.destroy());
  socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

/**
 * @description WebSocket carrier for Decaf observer events
 * @summary Attaches an upgrade listener to the Nest HTTP server on the mounted
 * stream root and admits an upgrade only after checking the
 * `Sec-WebSocket-Protocol` offer (`decaf-events.v1` plus a single
 * `decaf-grant.<grant>` value), the `admit` stream hook and the single-use grant
 * issued by the subscribe endpoint. The upgrade selects only `decaf-events.v1`,
 * delivers the same normalized tuple as the SSE stream and bounds delivery with
 * native ping/pong liveness, a stalled-writer watchdog and pending-byte limits.
 * `ws` is loaded dynamically only when {@link ObserverEventsOptions.websocket}
 * is enabled.
 * @class EventsWebSocket
 * @memberOf module:for-nest.events
 */
@Injectable()
export class EventsWebSocket implements OnModuleInit, OnModuleDestroy {
  private readonly adapters: Adapter<any, any, any, any>[];
  private readonly routePath: string;
  private readonly logger = Logging.for(EventsWebSocket.name);
  private readonly sockets = new Set<WebSocket>();
  private wss?: WebSocketServer;
  private httpServer?: Server;
  private previousShouldUpgrade?: ((request: IncomingMessage) => boolean) | undefined;
  private attached = false;
  private stopping = false;

  private readonly upgradeHandler = (
    request: IncomingMessage,
    socket: Duplex,
    head: Buffer
  ): void => {
    void this.handleUpgrade(request, socket, head);
  };

  constructor(
    private readonly httpAdapterHost: HttpAdapterHost,
    @Inject(LISTENING_ADAPTERS_FLAVOURS) flavours: string[],
    @Inject(OBSERVER_EVENTS_OPTIONS) private readonly options: ObserverEventsOptions,
    private readonly registry: ObserverSubscriptionRegistry,
    @Optional()
    @Inject(OBSERVER_EVENTS_PATH)
    routePath?: string
  ) {
    this.adapters = flavours.map((flavour) => (Adapter as any).get(flavour));
    this.routePath = normalizeStreamPath(
      routePath ?? options.observerApiPath ?? "/events"
    );
  }

  /**
   * @description Loads `ws` and attaches the upgrade listener to the HTTP server
   * @summary Runs only when the WebSocket carrier is enabled. Fails clearly when
   * the optional `ws` peer is missing and leaves the stream on SSE when the
   * running Node.js version cannot filter upgrade requests.
   */
  async onModuleInit(): Promise<void> {
    if (!this.options.websocket || this.stopping) return;
    let loaded: any;
    try {
      loaded = await import("ws");
    } catch (e) {
      throw new Error(
        "WebSocket observer events require the optional peer dependency 'ws'. Install it or disable observerOptions.websocket.",
        { cause: e }
      );
    }
    const ws = loaded?.default ?? loaded;
    const WebSocketServerCtor = loaded?.WebSocketServer ?? ws?.WebSocketServer;
    if (typeof WebSocketServerCtor !== "function") {
      throw new Error("The installed 'ws' package does not expose WebSocketServer");
    }
    const limits = this.limits();
    this.wss = new WebSocketServerCtor({
      noServer: true,
      clientTracking: false,
      maxPayload: limits.messageBytes,
      perMessageDeflate: false,
      closeTimeout: 1_000,
      handleProtocols: (protocols: Set<string>) =>
        protocols.has(EVENTS_PROTOCOL) ? EVENTS_PROTOCOL : false,
    });

    const httpAdapter = this.httpAdapterHost?.httpAdapter;
    const server = httpAdapter?.getHttpServer?.() as Server | undefined;
    if (!server) {
      this.logger.warn(
        "WebSocket stream not attached: no HTTP server is available"
      );
      return;
    }
    const carrier = server as Server & {
      shouldUpgradeCallback?: (request: IncomingMessage) => boolean;
    };
    if (typeof carrier.shouldUpgradeCallback !== "function") {
      this.logger.warn(
        "WebSocket stream not attached: this Node.js version cannot filter upgrade requests"
      );
      return;
    }
    this.httpServer = server;
    this.previousShouldUpgrade = carrier.shouldUpgradeCallback;
    carrier.shouldUpgradeCallback = (request) =>
      pathOf(request) === this.routePath;
    server.on("upgrade", this.upgradeHandler);
    this.attached = true;
  }

  /**
   * @description Stops accepting upgrades and closes every open WebSocket
   * @summary Detaches the upgrade listener, restores the previous upgrade
   * callback and closes every socket with code 1001 (server stopping).
   */
  onModuleDestroy(): void {
    this.close();
  }

  /**
   * @description Closes the WebSocket carrier
   * @summary Detaches from the HTTP server and asks every socket to close with
   * code 1001; the stream cleanup releases each claim and subscriptions.
   */
  close(): void {
    if (this.stopping) return;
    this.stopping = true;
    for (const socket of this.sockets) {
      try {
        if (socket.readyState === socket.OPEN)
          socket.close(1001, "server stopping");
        else socket.terminate();
      } catch {
        socket.terminate();
      }
    }
    if (this.attached && this.httpServer) {
      this.httpServer.off("upgrade", this.upgradeHandler);
      const carrier = this.httpServer as Server & {
        shouldUpgradeCallback?: (request: IncomingMessage) => boolean;
      };
      if (this.previousShouldUpgrade)
        carrier.shouldUpgradeCallback = this.previousShouldUpgrade;
      else delete carrier.shouldUpgradeCallback;
      this.attached = false;
    }
    try {
      this.wss?.close();
    } catch {
      // the server never listened, nothing else to release
    }
  }

  private limits() {
    return {
      ...DEFAULT_LIMITS,
      ...(this.options.stream?.limits ?? {}),
    };
  }

  private async handleUpgrade(
    request: IncomingMessage,
    socket: Duplex,
    head: Buffer
  ): Promise<void> {
    if (pathOf(request) !== this.routePath) return;
    socket.on("error", () => socket.destroy());
    if (!this.wss || this.stopping) {
      return refuse(socket, "503 Service Unavailable");
    }
    const parsed = parseProtocols(request.headers["sec-websocket-protocol"]);
    if (!parsed) {
      this.logger.debug("WebSocket upgrade refused: invalid protocol offer");
      return refuse(socket, "400 Bad Request");
    }
    let admitted: boolean;
    try {
      const admit = this.options.stream?.admit;
      admitted = admit ? Boolean(await admit(request)) : true;
    } catch {
      admitted = false;
    }
    if (!admitted) {
      this.logger.debug("WebSocket upgrade refused: admission rejected");
      return refuse(socket, "403 Forbidden");
    }
    const grant = this.registry.consumeGrant(parsed.grant, {
      route: this.routePath,
      origin: requestOrigin(request),
    });
    if (!grant) {
      this.logger.debug("WebSocket upgrade refused: invalid or replayed grant");
      return refuse(socket, "403 Forbidden");
    }
    if (this.stopping || socket.destroyed) {
      return refuse(socket, "503 Service Unavailable");
    }
    try {
      this.wss.handleUpgrade(request, socket, head, (accepted) =>
        this.accept(accepted, grant, request)
      );
    } catch (e) {
      this.logger.error(e as Error);
      refuse(socket, "500 Internal Server Error");
    }
  }

  private accept(
    socket: WebSocket,
    grant: ObserverGrant,
    request: IncomingMessage
  ): void {
    const limits = this.limits();
    const logger = this.logger;
    let closed = false;
    const sending = new Set<() => void>();
    let bytesSinceLife = 0;
    let alive = true;
    let lifeAt = Date.now();
    let lastWaiting = waitingBytes(socket);
    let movedAt = Date.now();

    const life = (): void => {
      alive = true;
      lifeAt = Date.now();
      bytesSinceLife = 0;
    };
    const finishSends = (): void => {
      for (const settle of [...sending]) settle();
    };
    const send = (text: string): Promise<void> =>
      new Promise<void>((resolve) => {
        if (closed || socket.readyState !== socket.OPEN) return resolve();
        let done = false;
        const settle = (): void => {
          if (done) return;
          done = true;
          sending.delete(settle);
          resolve();
        };
        const idle = sending.size === 0;
        sending.add(settle);
        bytesSinceLife += Buffer.byteLength(text, "utf8");
        try {
          socket.send(text, (error?: Error) => {
            if (error) socket.terminate();
            settle();
          });
        } catch {
          socket.terminate();
          settle();
        }
        if (idle) {
          movedAt = Date.now();
          lastWaiting = waitingBytes(socket);
        }
      });

    const watch = setInterval(() => {
      if (closed) return;
      if (!sending.size) {
        lastWaiting = waitingBytes(socket);
        movedAt = Date.now();
        return;
      }
      const waiting = waitingBytes(socket);
      if (waiting < lastWaiting) {
        lastWaiting = waiting;
        movedAt = Date.now();
        return;
      }
      if (waiting > lastWaiting) lastWaiting = waiting;
      if (Date.now() - movedAt >= limits.stalledMs) {
        socket.terminate();
        finishSends();
      }
    }, Math.min(500, Math.max(10, Math.floor(limits.stalledMs / 10))));
    watch.unref?.();

    const beat = setInterval(() => {
      if (closed) return;
      const stillWriting =
        (sending.size > 0 || bytesSinceLife > 0) &&
        Date.now() - lifeAt < limits.sendingGraceMs;
      if (!alive && !stillWriting) {
        socket.terminate();
        finishSends();
        return;
      }
      alive = false;
      try {
        socket.ping();
      } catch {
        socket.terminate();
      }
    }, HEARTBEAT_INTERVAL_MS);
    beat.unref?.();

    socket.on("pong", life);
    socket.on("error", () => {
      socket.terminate();
    });
    socket.on("message", () => {
      logger.debug("WebSocket client sent a message; closing policy violation");
      if (socket.readyState === socket.OPEN)
        socket.close(1008, "bad message");
    });

    const stream = new EventsStream({
      label: "WS",
      adapters: this.adapters,
      options: this.options,
      registry: this.registry,
      fingerprint: grant.fingerprint,
      request,
      logger,
    });
    const cleanup = (): void => {
      if (closed) return;
      closed = true;
      clearInterval(watch);
      clearInterval(beat);
      finishSends();
      this.sockets.delete(socket);
      stream.close();
    };
    socket.on("close", cleanup);
    this.sockets.add(socket);

    try {
      stream.open(
        {
          emit: (payload) => {
            if (closed || socket.readyState !== socket.OPEN) return;
            if (waitingBytes(socket) > limits.behindBytes) {
              logger.debug("WebSocket client fell behind; dropping it");
              socket.terminate();
              finishSends();
              return;
            }
            let text: string;
            try {
              text = JSON.stringify(payload);
            } catch (e) {
              logger.error(e as Error);
              socket.terminate();
              return;
            }
            return send(text);
          },
          onEvict: () => {
            if (socket.readyState === socket.OPEN)
              socket.close(1000, "superseded");
          },
        },
        { restoreTopics: grant.topics }
      );
    } catch (e) {
      logger.error(e as Error);
      stream.close();
      if (socket.readyState === socket.OPEN)
        socket.close(1011, "server error");
    }
  }
}
