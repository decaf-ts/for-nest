import { Adapter, Observer, ObserverFilter } from "@decaf-ts/core";
import type { Constructor } from "@decaf-ts/decoration";
import type { Logger } from "@decaf-ts/logging";
import type { IncomingMessage } from "node:http";
import type { ObserverEventsOptions } from "../types";
import {
  ConnectionClaim,
  ObserverSubscriptionRegistry,
} from "./ObserverSubscriptionRegistry";
import {
  eventTopicFor,
  fingerprintLabel,
  normalizeEventResponse,
} from "./utils";

/**
 * @description Dependencies shared by every events stream carrier
 * @typedef {Object} EventsStreamContext
 * @property {string} label - Short carrier name used in logs (`SSE` or `WS`)
 * @property {Adapter[]} adapters - The adapters observed for events
 * @property {ObserverEventsOptions} options - Observer events configuration
 * @property {ObserverSubscriptionRegistry} registry - Topic-subscription registry
 * @property {string} fingerprint - The resolved requester fingerprint
 * @property {IncomingMessage} request - The request that opened the stream
 * @property {Logger} logger - Logger used by the carrier
 * @memberOf module:for-nest.events
 */
export interface EventsStreamContext {
  label: string;
  adapters: Adapter<any, any, any, any>[];
  options: ObserverEventsOptions;
  registry: ObserverSubscriptionRegistry;
  fingerprint: string;
  request: IncomingMessage;
  logger: Logger;
}

/**
 * @description What a carrier does with a stream's events and eviction
 * @typedef {Object} EventsStreamHandlers
 * @property {function(unknown): void|Promise<void>} emit - Delivers one normalized event payload
 * @property {function(): void} [onEvict] - Called when a newer stream takes over the fingerprint
 * @memberOf module:for-nest.events
 */
export interface EventsStreamHandlers {
  emit: (payload: any) => void | Promise<void>;
  onEvict?: () => void;
}

/**
 * @description Per-stream filtering and topic scope options
 * @typedef {Object} EventsStreamTarget
 * @property {string} [scope] - Model or topic prefix the stream is restricted to
 * @property {boolean} [raw] - Deliver raw observer arguments instead of the normalized tuple
 * @property {string[]} [restoreTopics] - Accepted topics reserved by a grant to restore on claim
 * @memberOf module:for-nest.events
 */
export interface EventsStreamTarget {
  scope?: string;
  raw?: boolean;
  restoreTopics?: string[];
}

/**
 * @description Shared observation lifecycle for the SSE and WebSocket carriers
 * @summary Registers one observer on every listening adapter, applies the topic
 * filter in subscription mode, claims the requester fingerprint and tears both
 * down when the stream ends. A stream that was superseded by a newer claim does
 * not remove the newer stream's subscriptions.
 * @class EventsStream
 * @memberOf module:for-nest.events
 */
export class EventsStream {
  readonly observerId: string;
  private readonly logger: Logger;
  private observer?: Observer;
  private claim?: ConnectionClaim;
  private closed = false;

  constructor(private readonly context: EventsStreamContext) {
    this.logger = context.logger;
    this.observerId =
      `B-${Math.random().toString(36).slice(2, 8)}`.toUpperCase();
  }

  /**
   * @description Starts observing adapters for the stream
   * @summary Claims the requester fingerprint in subscription mode, invokes the
   * `onClaim` hook, restores grant-reserved topics when given, and registers an
   * observer on every listening adapter.
   * @param {EventsStreamHandlers} handlers - Event delivery and eviction callbacks
   * @param {EventsStreamTarget} [target={}] - Scope, raw mode and reserved topics
   */
  open(handlers: EventsStreamHandlers, target: EventsStreamTarget = {}): void {
    if (this.closed) return;
    const {
      label,
      adapters,
      options,
      registry,
      fingerprint,
      request,
      logger,
    } = this.context;
    const { scope, raw, restoreTopics } = target;
    const subscriptionMode = Boolean(options.subscriptionMode);

    logger.info(
      `Creating ${label} observer: ${this.observerId} (fingerprint ${fingerprintLabel(fingerprint)})`
    );

    if (subscriptionMode) {
      this.claim = registry.claimConnection(fingerprint, () => {
        logger.info(
          `${label} observer ${this.observerId} superseded by a newer stream of the same client (fingerprint ${fingerprintLabel(fingerprint)})`
        );
        handlers.onEvict?.();
      });
      if (this.claim) {
        try {
          options.stream?.onClaim?.(request, fingerprint);
          if (restoreTopics) registry.upsert(fingerprint, restoreTopics);
        } catch (e) {
          this.claim?.release();
          this.claim = undefined;
          throw e;
        }
      }
    }

    const observerId = this.observerId;
    const cb = new (class implements Observer {
      observerId = observerId;
      refresh(...args: any[]): Promise<void> {
        logger.debug(
          `${label} observer ${this.observerId} received refresh event`
        );
        return Promise.resolve().then(async () => {
          const payload = raw ? args : normalizeEventResponse(args);
          await handlers.emit(payload);
          if (!raw) {
            logger.debug(
              `${label} observer ${this.observerId} event pushed to client`
            );
          }
        });
      }
    })();
    this.observer = cb;

    const filter: ObserverFilter | undefined = subscriptionMode
      ? (model: string | Constructor, event: any, id: any, ..._rest: any[]) => {
          const topic = eventTopicFor(model, event, id);
          if (!topic) return false;
          if (scope && topic !== scope && !topic.startsWith(`${scope}.`))
            return false;
          return registry.matches(fingerprint, topic);
        }
      : undefined;

    logger.verbose(
      `Registering observer ${observerId} across ${adapters.length} adapter(s)`
    );
    for (const adapter of adapters) {
      const adapterName = adapter?.constructor?.name ?? "UnknownAdapter";
      try {
        logger.debug(
          `Registering observer ${observerId} in adapter ${adapterName}`
        );
        adapter.observe(cb, filter);
      } catch (e: any) {
        logger.debug(
          `Failed to register observer ${observerId} in adapter ${adapterName}: ${e?.message || e}`
        );
        logger.error(e);
      }
    }
  }

  /**
   * @description Stops observing and releases the stream's claim
   * @summary Unregisters the observer from every adapter and releases the
   * requester fingerprint only when this stream still holds the current claim;
   * a superseded stream leaves the newer stream's subscriptions alone.
   */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    const { label, adapters, registry, fingerprint, logger } = this.context;
    logger.debug(`Cleaning up ${label} observer ${this.observerId}`);

    if (this.observer) {
      for (const adapter of adapters) {
        const adapterName = adapter?.constructor?.name ?? "UnknownAdapter";
        try {
          logger.debug(
            `Unregistering observer ${this.observerId} from adapter ${adapterName}`
          );
          adapter.unObserve(this.observer);
        } catch (e: any) {
          logger.debug(
            `Failed during cleanup of observer ${this.observerId} in adapter ${adapterName}: ${e?.message || e}`
          );
          logger.error(e);
        }
      }
      this.observer = undefined;
    }
    if (this.claim?.release()) registry.remove(fingerprint);
    this.claim = undefined;
  }
}
