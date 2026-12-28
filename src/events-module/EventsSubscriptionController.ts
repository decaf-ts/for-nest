import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Inject,
  Optional,
  Post,
} from "@nestjs/common";
import { UUID } from "@decaf-ts/core";
import type { IncomingMessage } from "node:http";
import { DecafRequestContext } from "../request";
import { DecafController } from "../controllers";
import { DecafServerCtx } from "../constants";
import { OBSERVER_EVENTS_OPTIONS, OBSERVER_EVENTS_PATH } from "./constant";
import type { ObserverEventsOptions } from "../types";
import {
  fingerprintLabel,
  normalizeStreamPath,
  requestOrigin,
  resolveRequesterFingerprint,
  type RequesterFingerprint,
} from "./utils";
import { ObserverSubscriptionRegistry } from "./ObserverSubscriptionRegistry";

/**
 * @description REST payload for subscribing a stream client to topics
 * @summary The request body accepted by the subscribe endpoint: an optional list
 * of webhook-style topic patterns and an optional request for a single-use
 * WebSocket admission grant.
 * @typedef {Object} SubscriptionPayload
 * @property {string[]} [topics] - The topics to subscribe the requester to
 * @property {boolean} [grant] - Ask for a single-use WebSocket admission grant
 * @memberOf module:for-nest.events
 */
type SubscriptionPayload = {
  topics?: string[];
  grant?: boolean;
};

/**
 * @description REST controller managing stream topic subscriptions and WebSocket grants
 * @summary Exposes `POST subscribe` and `POST unsubscribe` endpoints that upsert or
 * remove the requester's topic subscriptions in the {@link ObserverSubscriptionRegistry}.
 * Both endpoints no-op with `{ enabled: false }` when subscription mode is disabled.
 * When the WebSocket carrier is enabled, a subscribe request with `grant: true`
 * also returns a single-use admission grant bound to the authenticated identity,
 * correlation, route and Origin; in broadcast mode that grant-only request creates
 * no subscription.
 * @class EventsSubscriptionController
 * @param {DecafRequestContext} clientContext - The active request context
 * @param {ObserverEventsOptions} options - Observer events configuration (injected via {@link OBSERVER_EVENTS_OPTIONS})
 * @param {ObserverSubscriptionRegistry} registry - The topic-subscription registry
 * @param {string} [routePath] - The normalized stream mount path (injected via {@link OBSERVER_EVENTS_PATH})
 * @memberOf module:for-nest.events
 */
@Controller()
export class EventsSubscriptionController extends DecafController<DecafServerCtx> {
  constructor(
    clientContext: DecafRequestContext,
    @Inject(OBSERVER_EVENTS_OPTIONS) private readonly options: ObserverEventsOptions,
    private readonly registry: ObserverSubscriptionRegistry,
    @Optional()
    @Inject(OBSERVER_EVENTS_PATH)
    private readonly routePath?: string
  ) {
    super(clientContext, EventsSubscriptionController.name);
  }

  /**
   * @description Resolves the request's requester fingerprint
   * @summary Delegates to {@link resolveRequesterFingerprint}, falling back to a
   * freshly generated id so every anonymous request still gets a stable key.
   * @returns {RequesterFingerprint} The resolved fingerprint and its resolution kind
   */
  private resolveFingerprint(): RequesterFingerprint {
    return resolveRequesterFingerprint(
      {
        getOrUndefined: (key: string) =>
          this.clientContext.getOrUndefined(key as any),
        headers: this.clientContext.headers,
      },
      `${UUID.instance.generate()}`
    );
  }

  private request(): IncomingMessage {
    return (this.clientContext.request ??
      ({ headers: this.clientContext.headers ?? {} } as IncomingMessage)) as unknown as IncomingMessage;
  }

  private resolveRoute(): string {
    if (this.routePath) return normalizeStreamPath(this.routePath);
    if (this.options.observerApiPath)
      return normalizeStreamPath(this.options.observerApiPath);
    const request = this.request() as any;
    const raw = String(request?.originalUrl ?? request?.url ?? "/events");
    const pathname = raw.split("?")[0].replace(/\/(subscribe|unsubscribe)\/?$/, "");
    return normalizeStreamPath(pathname || "/events");
  }

  private async admit(request: IncomingMessage): Promise<void> {
    const admit = this.options.stream?.admit;
    if (!admit) return;
    let allowed: boolean;
    try {
      allowed = Boolean(await admit(request));
    } catch {
      allowed = false;
    }
    if (!allowed) throw new ForbiddenException("Stream request rejected");
  }

  /**
   * @description Subscribes the requester to a set of webhook topics
   * @summary Upserts the requester's topic subscriptions in the registry and returns
   * the stored (sanitized) topics plus a truncated fingerprint label. When the
   * WebSocket carrier is enabled and `grant` is true it also issues a single-use
   * grant bound to the requester fingerprint, route, Origin and accepted topics.
   * Returns `{ enabled: false }` when subscription mode is disabled and no grant
   * was requested.
   * @param {SubscriptionPayload} body - The topics to subscribe to and optional grant request
   * @returns {Promise<Record<string, any>>} `{ enabled, fingerprint, topics, grant? }` or `{ enabled: false, grant? }`
   * @throws {ForbiddenException} When the `admit` stream hook rejects the request
   * @throws {BadRequestException} When the grant has no stable requester identity or the topic limit is exceeded
   * @mermaid
   * sequenceDiagram
   *   participant Client
   *   participant Controller as EventsSubscriptionController
   *   participant Registry as ObserverSubscriptionRegistry
   *   Client->>Controller: POST subscribe { topics, grant? }
   *   alt subscription mode disabled and no grant requested
   *     Controller-->>Client: { enabled: false }
   *   else
   *     Controller->>Controller: admit(request)
   *     Controller->>Controller: acceptTopics(request, topics)
   *     Controller->>Controller: resolveFingerprint()
   *     alt subscription mode enabled
   *       Controller->>Registry: upsert(fingerprint, topics)
   *       Registry-->>Controller: record
   *     end
   *     opt grant requested and WebSocket enabled
   *       Controller->>Registry: issueGrant(fingerprint, route, origin, topics)
   *       Registry-->>Controller: grant
   *     end
   *     Controller-->>Client: { fingerprint, topics, grant? }
   *   end
   */
  @Post("subscribe")
  async subscribe(@Body() body: SubscriptionPayload): Promise<Record<string, any>> {
    const needsGrant = Boolean(this.options.websocket) && body?.grant === true;
    if (!this.options.subscriptionMode && !needsGrant) {
      return { enabled: false };
    }
    const request = this.request();
    await this.admit(request);

    const requested = Array.isArray(body?.topics)
      ? body.topics.filter((topic): topic is string => typeof topic === "string")
      : [];
    let topics = requested;
    const acceptTopics = this.options.stream?.acceptTopics;
    if (acceptTopics) {
      const accepted = await acceptTopics(request, requested);
      topics = Array.isArray(accepted)
        ? accepted.filter((topic): topic is string => typeof topic === "string")
        : [];
    }
    const limit = this.options.stream?.limits?.topics;
    if (typeof limit === "number" && topics.length > limit) {
      throw new BadRequestException(
        `"topics" must be a list of at most ${limit}`
      );
    }

    if (!this.options.subscriptionMode) {
      const response: Record<string, any> = { enabled: false };
      if (needsGrant) {
        const fingerprint = this.requireStableFingerprint();
        const grant = this.registry.issueGrant(
          fingerprint,
          this.resolveRoute(),
          requestOrigin(request),
          []
        );
        response.grant = grant.grant;
      }
      return response;
    }

    const resolved = this.resolveFingerprint();
    const fingerprint = needsGrant
      ? this.requireStableFingerprint(resolved)
      : resolved.value;
    const record = this.registry.upsert(fingerprint, topics);
    const accepted = this.registry.topicsFor(record.fingerprint);
    const response: Record<string, any> = {
      fingerprint: fingerprintLabel(record.fingerprint),
      topics: accepted,
    };
    if (needsGrant) {
      const grant = this.registry.issueGrant(
        fingerprint,
        this.resolveRoute(),
        requestOrigin(request),
        accepted
      );
      response.grant = grant.grant;
    } else {
      this.registry.updateGrantTopics(fingerprint, accepted);
    }
    return response;
  }

  private requireStableFingerprint(
    resolved: RequesterFingerprint = this.resolveFingerprint()
  ): string {
    if (resolved.kind === "connection") {
      throw new BadRequestException(
        "A stable requester identity or x-correlation-id header is required for a stream grant"
      );
    }
    return resolved.value;
  }

  /**
   * @description Removes the requester's topic subscriptions
   * @summary Deletes the requester's record from the registry, invalidates any
   * pending WebSocket grant and reports whether a subscription existed. Returns
   * `{ enabled: false }` when subscription mode is disabled.
   * @returns {Record<string, any>} `{ enabled, unsubscribed, fingerprint }` or `{ enabled: false }`
   */
  @Post("unsubscribe")
  unsubscribe(): Record<string, any> {
    if (!this.options.subscriptionMode) {
      if (this.options.websocket) {
        this.registry.revokeGrants(this.resolveFingerprint().value);
      }
      return { enabled: false };
    }
    const fingerprint = this.resolveFingerprint().value;
    this.registry.revokeGrants(fingerprint);
    return {
      unsubscribed: this.registry.remove(fingerprint),
      fingerprint: fingerprintLabel(fingerprint),
    };
  }
}
