import { DynamicModule, Module, Provider } from "@nestjs/common";
import { Adapter, ModelService } from "@decaf-ts/core";
import { Logging } from "@decaf-ts/logging";
import { FromModelController } from "./FromModelController";
import { DecafModuleOptions } from "../types";
import { Model, ModelConstructor } from "@decaf-ts/decorator-validation";
import { Metadata } from "@decaf-ts/decoration";
import { DECAF_EXPOSE } from "../constants";
import type { ModelControllerFactoryConfig } from "@decaf-ts/for-http/server";

/**
 * @description Options controlling generation of a model controller.
 * @summary Options controlling generation of a model controller.
 */
export interface ModelControllerBuildOptions {
  controllerExposure?: Record<string, boolean | string[]>;
  controllerConfig?: Record<string, ModelControllerFactoryConfig>;
  globalDefaults?: Partial<ModelControllerFactoryConfig>;
  flavour?: string;
}

function isExposedValue(value: unknown, flavour?: string): boolean {
  if (typeof value === "undefined") return true;
  if (value === true) return true;
  if (Array.isArray(value)) {
    return typeof flavour === "string" && value.includes(flavour);
  }
  return false;
}

/**
 * @description Builds a Nest controller exposing CRUD routes for a model.
 * @summary Builds a Nest controller exposing CRUD routes for a model.
 * @param {any} model - The model input.
 * @param {any} options - The options input.
 * @returns {any} The resulting value.
 */
export function buildModelController(
  model: ModelConstructor<any>,
  options: ModelControllerBuildOptions = {}
): ReturnType<typeof FromModelController.create> | undefined {
  const override = options.controllerExposure?.[model.name];
  const value =
    typeof override !== "undefined"
      ? override
      : Metadata.get(model, Metadata.key(DECAF_EXPOSE));
  if (!isExposedValue(value, options.flavour)) return undefined;
  ModelService.forModel(model as any);
  return FromModelController.create(
    model,
    options.controllerConfig,
    options.globalDefaults
  );
}

/**
 * @description Returns the Nest module associated with a model or repository.
 * @summary Returns the Nest module associated with a model or repository.
 * @param {any} flavour - The flavour input.
 * @returns {any} The resulting value.
 */
export function getModuleFor(flavour: string) {
  @Module({})
  class DecafModelModule {
    static readonly log = Logging.for(DecafModelModule.name).for(flavour);

    static createModelServices<T extends Model<boolean>>(
      models: ModelConstructor<T>[]
    ): Provider[] {
      return models.map((model) => ({
        provide: `${model.name}Service`,
        useFactory: () => ModelService.forModel(model as any),
      }));
    }

    static isExposed(
      model: ModelConstructor<any>,
      exposure?: Record<string, boolean | string[]>
    ): boolean {
      const override = exposure?.[model.name];
      const value =
        typeof override !== "undefined"
          ? override
          : Metadata.get(model, Metadata.key(DECAF_EXPOSE));
      return isExposedValue(value, flavour);
    }

    static forRoot(
      flavour: string,
      options: Partial<DecafModuleOptions> = {}
    ): DynamicModule {
      const log = this.log.for(this.forRoot);
      log.info(`Generating controllers for flavour...`);

      const trackedModels = Adapter.models(flavour).filter(
        (model) =>
          this.isExposed(model, options.controllerExposure) &&
          (options.controllerFilter ? options.controllerFilter(model) : true)
      );

      let modelServices: Provider[] = [];
      if (options.autoServices) {
        log.info("Auto-services enabled. Initializing service generation.");
        modelServices = this.createModelServices(trackedModels);
        log.info(
          `Auto-services completed. ${modelServices.length} services initialized.`
        );
      }

      const globalDefaults: Partial<ModelControllerFactoryConfig> = {};
      if (options.aggregations === false) {
        globalDefaults.allowGroupingQueries = false;
      }
      if (typeof options.idInUrl === "boolean") {
        globalDefaults.idInUrl = options.idInUrl;
      }

      const controllers = trackedModels
        .map((model) =>
          buildModelController(model, {
            flavour,
            controllerExposure: options.controllerExposure,
            controllerConfig: options.controllerConfig,
            globalDefaults,
          })
        )
        .filter(
          (
            controller
          ): controller is NonNullable<typeof controller> =>
            controller !== undefined
        );
      log.info(`Generated ${controllers.length} controllers`);

      return {
        module: DecafModelModule,
        controllers,
        providers: [
          ...modelServices,
        ],
      };
    }
  }
  Object.assign(DecafModelModule, "name", {
    value: `DecafModule${flavour}`,
  });
  return DecafModelModule;
}
