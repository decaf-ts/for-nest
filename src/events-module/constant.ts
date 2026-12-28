export const LISTENING_ADAPTERS_FLAVOURS = Symbol(
  "LISTENING_ADAPTERS_FLAVOURS"
);

export const OBSERVER_EVENTS_OPTIONS = Symbol("OBSERVER_EVENTS_OPTIONS");

/**
 * @description Injection token for the normalized stream mount path
 * @summary Holds the normalized HTTP path the stream module is mounted on, so
 * WebSocket grants bind to the same route the upgrade is received on.
 * @constant OBSERVER_EVENTS_PATH
 * @memberOf module:for-nest.events
 */
export const OBSERVER_EVENTS_PATH = Symbol("OBSERVER_EVENTS_PATH");
