import { jest } from "@jest/globals";
import { it } from "@decaf-ts/for-testing";
import "../../src/decoration";
import "../../src/overrides";

import { BaseModel, column, ModelService, pk, Repository, Service, table } from "@decaf-ts/core";
import { BaseError, InternalError, composed } from "@decaf-ts/db-decorators";
import { description } from "@decaf-ts/decoration";
import { model } from "@decaf-ts/decorator-validation";

import { FromModelController } from "../../src/decaf-model/FromModelController";
import { createRouteHandler } from "../../src/decaf-model/utils";

@table("nest_helper_plain")
@model()
@description("Plain nest helper model")
class NestPlainModel extends BaseModel {
  @pk()
  @description("Plain id description")
  id!: string;

  @column()
  name!: string;
}

@table("nest_helper_composed")
@model()
@description("Composed nest helper model")
class NestComposedModel extends BaseModel {
  @pk()
  @composed(["code", "market"], ":")
  id!: string;

  @column()
  code!: string;

  @column()
  @description("Market identifier")
  market!: string;
}

describe("FromModelController shared helper delegation (nest)", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe("getRouteParametersFromModel", () => {
    it("derives the path, description and api properties for a plain model", () => {
      const result = FromModelController.getRouteParametersFromModel(
        NestPlainModel
      );
      expect(result.path).toBe(":id");
      expect(result.description).toBe("Plain nest helper model");
      expect(result.apiProperties).toEqual([
        expect.objectContaining({
          name: "id",
          description: "Plain id description",
          required: true,
          type: String,
        }),
      ]);
      expect(result.getPK("abc")).toBe("abc");
    });

    it("derives composed keys and joins them with the declared separator", () => {
      const result = FromModelController.getRouteParametersFromModel(
        NestComposedModel
      );
      expect(result.path).toBe(":code/:market");
      expect(result.description).toBe("Composed nest helper model");
      expect(result.apiProperties.map((prop) => prop.name)).toEqual([
        "code",
        "market",
      ]);
      expect(result.apiProperties[1].description).toBe("Market identifier");
      expect(result.getPK("P1", "M2")).toBe("P1:M2");
    });
  });

  describe("getPersistence", () => {
    it("resolves Service -> ModelService -> Repository in order", () => {
      const service = { kind: "service" };
      const serviceSpy = jest
        .spyOn(Service, "get")
        .mockImplementation((() => service) as any);
      const modelServiceSpy = jest.spyOn(ModelService, "getService");
      const repoSpy = jest.spyOn(Repository, "forModel");

      expect(FromModelController.getPersistence(NestPlainModel as any)).toBe(
        service
      );
      expect(serviceSpy).toHaveBeenCalledWith(NestPlainModel);
      expect(modelServiceSpy).not.toHaveBeenCalled();
      expect(repoSpy).not.toHaveBeenCalled();
    });

    it("falls back to ModelService and then Repository", () => {
      jest.spyOn(Service, "get").mockImplementation(() => {
        throw new InternalError("no service");
      });
      const modelService = { kind: "modelService" };
      const modelServiceSpy = jest
        .spyOn(ModelService, "getService")
        .mockImplementation((() => modelService) as any);
      const repoSpy = jest.spyOn(Repository, "forModel");

      expect(FromModelController.getPersistence(NestPlainModel as any)).toBe(
        modelService
      );
      expect(modelServiceSpy).toHaveBeenCalledWith(NestPlainModel);
      expect(repoSpy).not.toHaveBeenCalled();

      modelServiceSpy.mockImplementation(() => {
        throw new InternalError("no model service");
      });
      const repository = { kind: "repository" };
      jest
        .spyOn(Repository, "forModel")
        .mockImplementation((() => repository) as any);

      expect(FromModelController.getPersistence(NestPlainModel as any)).toBe(
        repository
      );
    });
  });

  describe("toDecafError normalization through createRouteHandler", () => {
    function fakeController(persistence: any) {
      const logger = { debug: jest.fn(), error: jest.fn() };
      return {
        log: { for: jest.fn(() => logger) },
        logger,
        ctx: {},
        persistence: jest.fn(() => persistence),
      };
    }

    it("rethrows BaseErrors unchanged and wraps plain/non-Error values", async () => {
      const pathParams = { valuesInOrder: [1] } as any;
      const queryParams = { direction: "asc", limit: 10, offset: 0 } as any;

      const baseFailure = new InternalError("already decaf");
      const basePersistence: any = Object.create(Repository.prototype);
      basePersistence.custom = jest.fn().mockRejectedValue(baseFailure);
      const baseHandler = createRouteHandler("custom");
      await expect(
        baseHandler.call(fakeController(basePersistence), pathParams, queryParams)
      ).rejects.toBe(baseFailure);

      const errorPersistence: any = Object.create(Repository.prototype);
      errorPersistence.custom = jest.fn().mockRejectedValue(new Error("boom"));
      const errorHandler = createRouteHandler("custom");
      await expect(
        errorHandler.call(fakeController(errorPersistence), pathParams, queryParams)
      ).rejects.toMatchObject({
        message: expect.stringContaining('Custom query "custom" failed: boom'),
      });
      expect(baseFailure).toBeInstanceOf(BaseError);

      const valuePersistence: any = Object.create(Repository.prototype);
      valuePersistence.custom = jest.fn().mockRejectedValue("plain failure");
      const valueHandler = createRouteHandler("custom");
      await expect(
        valueHandler.call(fakeController(valuePersistence), pathParams, queryParams)
      ).rejects.toMatchObject({
        message: expect.stringContaining('Custom query "custom" failed'),
      });
    });
  });
});
