/**
 * @description Stream events module for for-nest
 * @summary Exposes the classes that expose Decaf's Observer pattern as NestJS event
 * streams over HTTP (SSE by default, optional WebSocket): the {@link EventsController}
 * and {@link EventsSubscriptionController} request handlers, the
 * {@link ObserverSubscriptionRegistry} that tracks topic subscriptions and WebSocket
 * grants per requester fingerprint, the {@link DecafStreamModule} that wires them into
 * a Nest application and the module-level {@link ObserverEventsOptions}.
 * @namespace events
 * @memberOf module:for-nest
 */
export * from "./EventsController";
export * from "./EventsSubscriptionController";
export * from "./DecafStreamModule";
export * from "./ObserverSubscriptionRegistry";
export * from "./constant";
