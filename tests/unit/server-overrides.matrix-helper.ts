import { Adapter, Context } from "@decaf-ts/core";

export type OverrideLoader = () => Promise<unknown>;

export async function assertServerOverridesSingleOwner(
  loaders: Array<{ name: string; load: OverrideLoader }>
): Promise<void> {
  for (const { load } of loaders) {
    await load();
    expect((Adapter as any).transformerFor).toBeUndefined();
    expect((Adapter as any).flavoursToTransform).toBeUndefined();
    expect((Context as any).prototype.toResponse).toBeUndefined();
  }

  const {
    installForHttp,
    uninstallForHttp,
    requestToContextTransformer,
    transformerFor,
    flavoursToTransform,
    toResponse,
  } = await import("@decaf-ts/for-http/server");

  try {
    const installation = installForHttp();
    expect(installForHttp()).toBe(installation);
    expect((Adapter as any).transformerFor).toBe(transformerFor);
    expect((Adapter as any).flavoursToTransform).toBe(flavoursToTransform);
    expect(typeof (Context as any).prototype.toResponse).toBe("function");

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
    const toResponseProto = (Context as any).prototype.toResponse;
    const returned = toResponseProto.call(
      { pending: () => pending },
      res
    );
    expect(returned).toBe(res);
    expect(calls).toEqual([["x-pending-task", JSON.stringify(pending)]]);
    expect(toResponseProto.call({ pending: () => pending }, null)).toBeNull();
    expect(
      toResponseProto.call({ pending: () => pending }, undefined)
    ).toBeUndefined();
    const noHeader: Record<string, unknown> = {};
    expect(
      toResponseProto.call({ pending: () => pending }, noHeader)
    ).toBe(noHeader);

    uninstallForHttp();
    expect((Adapter as any).transformerFor).toBeUndefined();
    expect((Adapter as any).flavoursToTransform).toBeUndefined();
    expect((Context as any).prototype.toResponse).toBeUndefined();

    expect(flavoursToTransform()).toContain("ram");
    expect(transformerFor("matrix-nest-order")).toBe(MatrixTransformer);
    const freeCalls: unknown[][] = [];
    const freeRes = {
      header: (...args: unknown[]) => {
        freeCalls.push(args);
      },
    };
    expect(toResponse({ pending: () => pending }, freeRes)).toBe(freeRes);
    expect(freeCalls).toEqual([["x-pending-task", JSON.stringify(pending)]]);
  } finally {
    uninstallForHttp();
  }
}
