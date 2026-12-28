import { Adapter, ConfigOf, ContextOf } from "@decaf-ts/core";
import { Constructor } from "@decaf-ts/decoration";
import { ExecutionContext, Type } from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import {
  RequestToContextTransformer,
  type ModelControllerFactoryConfig,
  type AuthHandler as AuthHandlerBase,
} from "@decaf-ts/for-http/server";
import { DecafRequestContext } from "./request/index";

export interface DecafRequestHandler<
  C extends DecafRequestContext = DecafRequestContext,
> {
  handle(context: C, req: Request, res: Response): Promise<void>;
}

/**
 * @description Optional hooks and bounds shared by the observer event carriers
 * @summary Lets the application authorize a stream request, validate and rewrite
 * its topics, be told when a requester claims the stream, and tune the WebSocket
 * delivery bounds. Every member is optional; without them the defaults keep the
 * existing SSE contract unchanged.
 * @interface ObserverStreamOptions
 * @memberOf module:for-nest.events
 */
export interface ObserverStreamOptions {
  /**
   * Decides whether a subscribe request or WebSocket upgrade is admitted.
   * Returning false (or throwing) rejects the request: the subscribe endpoint
   * answers 403 and the upgrade is refused before the 101 handshake. It runs
   * again on the WebSocket upgrade to recheck the admission.
   */
  admit?: (request: IncomingMessage) => boolean | Promise<boolean>;

  /**
   * Rewrites or validates the requested topic list before it is stored. Runs on
   * every subscribe request, including one that only asks for a WebSocket grant.
   * The returned list is what the registry stores and the response reports.
   */
  acceptTopics?: (request: IncomingMessage, topics: string[]) => Promise<string[]>;

  /**
   * Called when a stream claims a requester fingerprint. For a WebSocket upgrade
   * the request is the upgrade request and the fingerprint comes from the grant
   * that admitted it.
   */
  onClaim?: (request: IncomingMessage, fingerprint: string) => void;

  /**
   * Optional bounds for stream handling. `topics`, when set, caps the accepted
   * topic list on subscribe; the WebSocket delivery bounds default to 1 MiB
   * messages, 1 MiB pending bytes, a 10 s stall timeout and a 120 s writing grace.
   */
  limits?: {
    topics?: number;
    messageBytes?: number;
    behindBytes?: number;
    stalledMs?: number;
    sendingGraceMs?: number;
  };
}

export interface ObserverEventsOptions {
  /**
   * Enables or disables stream events globally
   */
  enableObserverEvents?: boolean;

  /**
   * Enables explicit subscription registration and per-subscriber filtering.
   * Broadcast remains the default when omitted or false.
   */
  subscriptionMode?: boolean;

  /**
   * Runs the registered auth handler (AuthInterceptor) on the SSE stream and on
   * the subscribe/unsubscribe endpoints. The authenticated user then scopes the
   * requester fingerprint (`user:<user>:<x-correlation-id>`). A rejected stream
   * gets the auth handler's HTTP error (e.g. 401).
   */
  authenticate?: boolean;

  /**
   * Enables the optional WebSocket carrier at the mounted stream root.
   * Requires the optional peer dependency `ws`. Off by default; when omitted the
   * stream stays on SSE and `ws` is never loaded.
   */
  websocket?: boolean;

  /**
   * Optional hooks and bounds shared by the SSE and WebSocket carriers.
   */
  stream?: ObserverStreamOptions;

  /**
   * List of adapter flavours that will emit stream events
   * If omitted, all registered flavours may be used
   */
  observerFlavours?: any[];

  /**
   * Stream endpoint path (SSE endpoints and the WebSocket upgrade root)
   * @default "/events"
   */
  observerApiPath?: string;
}

/**
 * @publicApi
 */
export type DecafModuleOptions<
  CONF = any,
  A extends Adapter<CONF, any, any, any> = Adapter<CONF, any, any, any>,
> = {
  conf: [
    Constructor<A>,
    ConfigOf<A>,
    ...args:
      | any[]
      | [
          ...any[],
          (
            | RequestToContextTransformer<ContextOf<A>>
            | Constructor<RequestToContextTransformer<ContextOf<A>>>
          ),
        ],
  ][];
  alias?: string;
  autoControllers: boolean;
  autoServices?: boolean;
  controllerExposure?: Record<string, boolean | string[]>;
  controllerFilter?: (model: Constructor<any>) => boolean;
  controllerConfig?: Record<string, ModelControllerFactoryConfig>;
  observerOptions?: ObserverEventsOptions;
  aggregations?: boolean;
  /**
   * Default for every generated controller: create with the primary key in the URL
   * (`POST /<table>/<pk...>`) instead of the REST default `POST /<table>`. Must match the
   * HttpAdapter client's `idInUrl`. Per model it can be set with `@controllerConfig({ idInUrl })`
   * or the `controllerConfig` option.
   */
  idInUrl?: boolean;
  handlers?: Type<DecafRequestHandler>[];
  initialization?: () => Promise<void>;
};

/**
 * NestJS-narrowed alias for the base {@link AuthHandlerBase} class from
 * `@decaf-ts/for-http/server`, specializing the execution context to
 * `ExecutionContext` and the request context to {@link DecafRequestContext}.
 *
 * Concrete handlers extend this class and override `extractFromRequest`.
 *
 * @example
 * export class CustomAuthHandler extends AuthHandler {
 *   protected extractFromRequest(request: any) {
 *     const req = ctx.switchToHttp().getRequest();
 *     const userRole = req.headers.authorization?.split(" ")[1] as string;
 *     if (!userRole) throw new AuthorizationError("Unauthenticated");
 *     return { user: userRole, roles: [userRole] };
 *   }
 * }
 *
 * // auth.module.ts
 * @Global()
 * @Module({
 *  providers: [
 *    AuthInterceptor,
 *    CustomAuthHandler,
 *    { provide: AUTH_HANDLER, useClass: CustomAuthHandler },
 *  ],
 *  exports: [AUTH_HANDLER, AuthInterceptor],
 * })
 * export class AuthModule {}
 */
export type AuthHandler<
  EC = ExecutionContext,
  C extends DecafRequestContext = DecafRequestContext,
> = AuthHandlerBase<EC, C>;
