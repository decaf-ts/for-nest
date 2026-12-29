import { jest } from "@jest/globals";
import { it } from "@decaf-ts/for-testing";
import "../../src/decoration";
import "../../src/overrides";

import {
  Adapter,
  column,
  ModelService,
  pk,
  Service,
  table,
} from "@decaf-ts/core";
import { RamAdapter, RamFlavour } from "@decaf-ts/core/ram";
import { uses } from "@decaf-ts/decoration";
import {
  Model,
  model,
  required,
  type ModelArg,
} from "@decaf-ts/decorator-validation";
import { PATH_METADATA } from "@nestjs/common/constants";

import { buildModelController, getModuleFor } from "../../src";

RamAdapter.decoration();
Adapter.setCurrent(RamFlavour);
new RamAdapter();

@uses("ram")
@table("bmc_exposed_models")
@model()
class BmcExposedModel extends Model {
  constructor(data?: ModelArg<BmcExposedModel>) {
    super(data);
  }

  @pk({ type: String, generated: false })
  id!: string;

  @required()
  @column()
  label!: string;
}

@uses("ram")
@table("bmc_suppressed_models")
@model()
class BmcSuppressedModel extends Model {
  constructor(data?: ModelArg<BmcSuppressedModel>) {
    super(data);
  }

  @pk({ type: String, generated: false })
  id!: string;

  @required()
  @column()
  label!: string;
}

@uses("ram")
@table("bmc_filtered_models")
@model()
class BmcFilteredModel extends Model {
  constructor(data?: ModelArg<BmcFilteredModel>) {
    super(data);
  }

  @pk({ type: String, generated: false })
  id!: string;

  @required()
  @column()
  label!: string;
}

function controllerPaths(controller: any): string[] {
  const proto = controller.prototype ?? {};
  return Object.getOwnPropertyNames(proto)
    .filter((name) => name !== "constructor")
    .flatMap((name) => {
      const descriptor = Object.getOwnPropertyDescriptor(proto, name);
      if (!descriptor || typeof descriptor.value !== "function") return [];
      const path = Reflect.getMetadata(PATH_METADATA, descriptor.value);
      if (Array.isArray(path)) return path.filter((entry) => typeof entry === "string");
      return typeof path === "string" ? [path] : [];
    });
}

describe("buildModelController and DecafModelModule exposure/filter contract (SAA-4802 WP3)", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("returns a generated controller and warms ModelService for an exposed model", () => {
    const controller = buildModelController(BmcExposedModel as any);
    expect(typeof controller).toBe("function");
    expect(Reflect.getMetadata(PATH_METADATA, controller)).toBe(
      "bmc-exposed-models"
    );
    expect(ModelService.getService(BmcExposedModel as any)).toBeInstanceOf(
      ModelService
    );
    expect(Service.get(`${(BmcExposedModel as any).name}Service`)).toBeDefined();
  });

  it("suppresses controller generation and does not warm ModelService when controllerExposure is false or flavour-mismatched", () => {
    expect(
      buildModelController(BmcSuppressedModel as any, {
        controllerExposure: { BmcSuppressedModel: false },
      })
    ).toBeUndefined();
    expect(() => ModelService.getService(BmcSuppressedModel as any)).toThrow();

    expect(
      buildModelController(BmcExposedModel as any, {
        flavour: "ram",
        controllerExposure: { BmcExposedModel: ["postgres"] },
      })
    ).toBeUndefined();

    expect(
      typeof buildModelController(BmcExposedModel as any, {
        flavour: "ram",
        controllerExposure: { BmcExposedModel: ["ram"] },
      })
    ).toBe("function");
  });

  it("passes globalDefaults to the controller factory so allowGroupingQueries:false removes grouping routes", () => {
    const withoutGrouping = buildModelController(BmcExposedModel as any, {
      globalDefaults: { allowGroupingQueries: false },
    });
    const withGrouping = buildModelController(BmcExposedModel as any, {
      globalDefaults: { allowGroupingQueries: true },
    });

    expect(controllerPaths(withoutGrouping).some((path) => path.includes("countOf"))).toBe(false);
    expect(controllerPaths(withoutGrouping).some((path) => path.includes("groupOf"))).toBe(false);
    expect(controllerPaths(withGrouping).some((path) => path.includes("countOf"))).toBe(true);
    expect(controllerPaths(withGrouping).some((path) => path.includes("groupOf"))).toBe(true);
  });

  it("applies controllerExposure, controllerFilter, and aggregations:false in DecafModelModule.forRoot", () => {
    const module = getModuleFor("ram").forRoot("ram", {
      controllerExposure: { BmcSuppressedModel: false },
      controllerFilter: (model) => model.name !== "BmcFilteredModel",
      autoServices: false,
      aggregations: false,
    });
    const controllers = (module.controllers ?? []) as any[];
    const names = controllers.map((controller) => controller.name);

    expect(names).toContain("DynamicBmcExposedModelController");
    expect(names).not.toContain("DynamicBmcSuppressedModelController");
    expect(names).not.toContain("DynamicBmcFilteredModelController");

    const exposed = controllers.find(
      (controller) => controller.name === "DynamicBmcExposedModelController"
    );
    expect(controllerPaths(exposed).some((path) => path.includes("countOf"))).toBe(false);
  });
});
