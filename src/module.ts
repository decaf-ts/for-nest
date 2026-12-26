import { installForNest } from "./extensions";
import { DynamicModule, ForwardReference, Module, Type } from "@nestjs/common";
import { DecafModuleOptions } from "./types";
import { DecafCoreModule } from "./core-module";
import { Adapter } from "@decaf-ts/core";
import { getModuleFor } from "./decaf-model/index";
import { DecafStreamModule } from "./events-module";

/**
 * @publicApi
 */
@Module({})
export class DecafModule {
  static async forRootAsync(
    options: DecafModuleOptions
  ): Promise<DynamicModule> {
    installForNest();
    const { autoControllers, autoServices } = options;

    const adapters: Adapter<any, any, any, any>[] =
      await DecafCoreModule.bootPersistence(options);
    const flavours = adapters.map((adapter) => adapter.flavour);

    const imports:
      | (
          | DynamicModule
          | Type<any>
          | Promise<DynamicModule>
          | ForwardReference<any>
        )[]
      | undefined = [DecafCoreModule.forRoot(options)];

    if (autoControllers) {
      flavours.forEach((flavour) => {
        imports.push(
          getModuleFor(flavour).forRoot(flavour, {
            autoServices,
            controllerExposure: options.controllerExposure,
            controllerFilter: options.controllerFilter,
            controllerConfig: options.controllerConfig,
            aggregations: options.aggregations,
            idInUrl: options.idInUrl,
          })
        );
      });
    }

    if (options.observerOptions?.enableObserverEvents) {
      imports.push(
        DecafStreamModule.forFlavours(
          options.observerOptions.observerFlavours || flavours,
          options.observerOptions.observerApiPath ?? "/events",
          options.observerOptions
        )
      );
    }

    return {
      module: DecafModule,
      imports: imports,
    };
  }
}

export async function runMigrations(): Promise<void> {}
