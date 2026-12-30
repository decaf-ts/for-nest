import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import { Adapter, Context } from "@decaf-ts/core";

export type OverrideLoader = () => Promise<unknown>;

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
const SIBLING_FOR_EXPRESS_ENTRY = path.resolve(
  CURRENT_DIR,
  "../../../for-express/lib/esm/index.js"
);
const LINKED_CORE_DEPENDENCY = path.resolve(
  CURRENT_DIR,
  "../../node_modules/@decaf-ts/core"
);

export const HAS_LINKED_FOR_EXPRESS =
  fs.existsSync(SIBLING_FOR_EXPRESS_ENTRY) &&
  fs.existsSync(LINKED_CORE_DEPENDENCY) &&
  fs.lstatSync(LINKED_CORE_DEPENDENCY).isSymbolicLink();

export async function assertServerOverridesSingleOwner(
  loaders: Array<{ name: string; load: OverrideLoader }>
): Promise<void> {
  let baseline:
    | {
        transformerFor: unknown;
        flavoursToTransform: unknown;
        toResponse: unknown;
      }
    | undefined;

  for (const { load } of loaders) {
    await load();
    const current = {
      transformerFor: (Adapter as any).transformerFor,
      flavoursToTransform: (Adapter as any).flavoursToTransform,
      toResponse: (Context as any).prototype.toResponse,
    };
    expect(typeof current.transformerFor).toBe("function");
    expect(typeof current.flavoursToTransform).toBe("function");
    expect(typeof current.toResponse).toBe("function");
    if (!baseline) {
      baseline = current;
    } else {
      expect(current.transformerFor).toBe(baseline.transformerFor);
      expect(current.flavoursToTransform).toBe(
        baseline.flavoursToTransform
      );
      expect(current.toResponse).toBe(baseline.toResponse);
    }
  }

  const { requestToContextTransformer } = await import(
    "@decaf-ts/for-http/server"
  );
  expect((Adapter as any).flavoursToTransform()).toContain("ram");
  const ramTransformer = (Adapter as any).transformerFor("ram");
  expect(ramTransformer).toBeDefined();
  expect((ramTransformer as any).name).toBe("RamTransformer");

  class MatrixTransformer {}
  requestToContextTransformer("matrix-nest-order")(MatrixTransformer);
  expect((Adapter as any).transformerFor("matrix-nest-order")).toBe(
    MatrixTransformer
  );

  const calls: unknown[][] = [];
  const res = {
    header: (...args: unknown[]) => {
      calls.push(args);
    },
  };
  const pending = { id: "pending-1" };
  const toResponse = (Context as any).prototype.toResponse;
  const returned = toResponse.call({ pending: () => pending }, res);
  expect(returned).toBe(res);
  expect(calls).toEqual([["x-pending-task", JSON.stringify(pending)]]);
  expect(toResponse.call({ pending: () => pending }, null)).toBeNull();
  expect(toResponse.call({ pending: () => pending }, undefined)).toBeUndefined();
  const noHeader: Record<string, unknown> = {};
  expect(toResponse.call({ pending: () => pending }, noHeader)).toBe(noHeader);
}
