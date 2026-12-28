import { Controller, DynamicModule, Module, Type } from "@nestjs/common";
import { EventsController } from "./EventsController";
import { RouterModule } from "@nestjs/core";
import {
  LISTENING_ADAPTERS_FLAVOURS,
  OBSERVER_EVENTS_OPTIONS,
  OBSERVER_EVENTS_PATH,
} from "./constant";
import { ObserverSubscriptionRegistry } from "./ObserverSubscriptionRegistry";
import { ObserverEventsOptions } from "../types";
import { EventsSubscriptionController } from "./EventsSubscriptionController";
import { EventsWebSocket } from "./EventsWebSocket";
import { Auth } from "../auth/decorators";
import { normalizeStreamPath } from "./utils";

/**
 * @description Returns an authenticated variant of an events controller
 * @summary Subclasses the controller with {@link Auth} (AuthInterceptor), leaving
 * the shared class untouched so apps with and without authentication can coexist.
 * @param {Type} controller - The controller to authenticate
 * @returns {Type} The authenticated controller
 */
function authenticated<T extends Type<any>>(controller: T): T {
  @Auth()
  @Controller()
  class AuthenticatedEventsController extends controller {}
  Object.defineProperty(AuthenticatedEventsController, "name", {
    value: `Authenticated${controller.name}`,
  });
  return AuthenticatedEventsController;
}

/**
 * @description NestJS dynamic module wiring the observer events stack into an application
 * @summary Creates a NestJS module that registers the {@link EventsController} (and,
 * when subscription mode or WebSocket is enabled, the
 * {@link EventsSubscriptionController}) under a given router path, together with the
 * {@link ObserverSubscriptionRegistry} provider and the adapter flavours and options
 * used to observe and stream events. When `options.websocket` is truthy it also
 * registers the optional WebSocket carrier on the same mounted root.
 * @class DecafStreamModule
 * @memberOf module:for-nest.events
 */
@Module({})
export class DecafStreamModule {
  /**
   * @description Builds the dynamic observer events module for the given adapter flavours
   * @summary Returns a {@link DynamicModule} exposing the SSE controllers under the
   * given `path` (default `events`), with the {@link ObserverSubscriptionRegistry} and
   * the flavour/options providers registered. The subscription controller is added
   * when `options.subscriptionMode` or `options.websocket` is truthy; the WebSocket
   * carrier is registered only when `options.websocket` is truthy.
   * @param {string[]} flavours - The adapter flavours to observe events on
   * @param {string} [path=events] - The router path the stream endpoints and WebSocket upgrade are mounted on
   * @param {ObserverEventsOptions} [options={}] - Observer events configuration
   * @returns {DynamicModule} The configured dynamic module
   * @mermaid
   * sequenceDiagram
   *   participant App
   *   participant Module as DecafStreamModule
   *   participant Router as RouterModule
   *   App->>Module: forFlavours(flavours, path, options)
   *   Module->>Router: register({ path, module })
   *   alt options.subscriptionMode or options.websocket
   *     Module->>Module: add EventsSubscriptionController
   *   end
   *   opt options.websocket
   *     Module->>Module: add EventsWebSocket
   *   end
   *   Module->>Module: register ObserverSubscriptionRegistry
   *   Module-->>App: DynamicModule
   */
  static forFlavours(
    flavours: string[],
    path: string = "events",
    options: ObserverEventsOptions = {}
  ): DynamicModule {
    const secure = <T extends Type<any>>(controller: T): T =>
      options.authenticate ? authenticated(controller) : controller;
    const routePath = normalizeStreamPath(path);
    const mountPath = routePath === "/" ? "" : routePath.slice(1);
    const controllers: Type<any>[] = [secure(EventsController)];
    if (options.subscriptionMode || options.websocket) {
      controllers.push(secure(EventsSubscriptionController));
    }
    const providers: any[] = [
      ObserverSubscriptionRegistry,
      {
        provide: LISTENING_ADAPTERS_FLAVOURS,
        useValue: flavours ?? [],
      },
      {
        provide: OBSERVER_EVENTS_OPTIONS,
        useValue: options ?? {},
      },
      {
        provide: OBSERVER_EVENTS_PATH,
        useValue: routePath,
      },
    ];
    if (options.websocket) {
      providers.push(EventsWebSocket);
    }
    return {
      module: DecafStreamModule,
      controllers,
      imports: [
        RouterModule.register([
          {
            path: mountPath,
            module: DecafStreamModule,
          },
        ]),
      ],
      providers,
    };
  }
}
