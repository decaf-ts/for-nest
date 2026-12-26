import "../install-for-nest";
import { it } from "@decaf-ts/for-testing";
import { Adapter, column, pk, table } from "@decaf-ts/core";
import { RamAdapter, RamFlavour } from "@decaf-ts/core/ram";
import { Model, model, type ModelArg } from "@decaf-ts/decorator-validation";
import {
  appendRouteGate,
  routeGatesFor,
  type RouteGateMetadata,
} from "@decaf-ts/for-http/server";
import { FromModelController } from "../../src/decaf-model/FromModelController";

/**
 * @summary Regression: route gates must not leak between generated
 * controllers of different models (SAA-2432 C3, RG2/RG7/RG12).
 * @description `FromModelController.create` emits a fresh
 * `class DynamicModelController` for every model. Those classes initially share
 * the same `name` and the same `toString()`, and `Metadata.Symbol()` is built
 * from `[ctor.toString(), ctor.name]`. `FromModelController.create` now renames
 * each generated controller (`Dynamic${modelClazzName}Controller`) before any
 * gate metadata is written, so each model's gates live in their own Decaf
 * metadata bucket. This test guards that isolation permanently: a gate declared
 * on model A must never become visible to the controller generated for model B.
 */

RamAdapter.decoration();
Adapter.setCurrent(RamFlavour);
new RamAdapter();

function requestGate(
  keys: string[],
  overrides: Partial<RouteGateMetadata> = {}
): RouteGateMetadata {
  return {
    keys,
    match: "any",
    phase: "request",
    hideAs: 404,
    source: "model",
    ...overrides,
  };
}

@table("rg-isolation-alpha")
@model()
class AlphaModel extends Model {
  @pk({ type: String, generated: false })
  id!: string;

  @column()
  name!: string;

  constructor(arg?: ModelArg<AlphaModel>) {
    super(arg);
  }
}

@table("rg-isolation-beta")
@model()
class BetaModel extends Model {
  @pk({ type: String, generated: false })
  id!: string;

  @column()
  name!: string;

  constructor(arg?: ModelArg<BetaModel>) {
    super(arg);
  }
}

appendRouteGate(AlphaModel, requestGate(["alpha.flag"], { source: "model" }));
appendRouteGate(BetaModel, requestGate(["beta.flag"], { source: "model" }));

describe("generated route-gate isolation (per-model controller metadata)", () => {
  it("keeps each model's gates scoped to its own generated controller", () => {
    const AlphaController = FromModelController.create(AlphaModel);
    const BetaController = FromModelController.create(BetaModel);

    const alphaKeys = routeGatesFor(AlphaController, "create")
      .map((gate) => gate.keys.join(","))
      .sort();
    const betaKeys = routeGatesFor(BetaController, "create")
      .map((gate) => gate.keys.join(","))
      .sort();

    expect(alphaKeys).toEqual(["alpha.flag"]);
    expect(betaKeys).toEqual(["beta.flag"]);
  });
});
