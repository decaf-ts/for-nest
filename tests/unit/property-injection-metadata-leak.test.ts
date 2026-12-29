import "reflect-metadata";
import { it } from "@decaf-ts/for-testing";
import { Test } from "@nestjs/testing";
import { DecorationKeys, Metadata } from "@decaf-ts/decoration";
import { service } from "@decaf-ts/core";
import "../../src/decoration";

describe("for-nest @service property injection metadata isolation", () => {
  it("does not leak property DI metadata from the original constructor to the wrapped service, and boots in Nest DI", async () => {
    @service("SAA5656MetadataOwnerService")
    class MetadataOwnerService {
      static marker = "owner-static";
      static describe() {
        return `marker:${this.marker}`;
      }

      @service("harness-agents")
      agents!: unknown;
    }

    const original = (MetadataOwnerService as any)[
      DecorationKeys.CONSTRUCTOR
    ] as typeof MetadataOwnerService;
    Metadata.get(original);

    expect(
      Reflect.getMetadata("self:properties_metadata", original)
    ).toEqual([{ key: "agents", type: "harness-agents" }]);

    expect(Object.getPrototypeOf(MetadataOwnerService)).toBe(
      Function.prototype
    );
    expect(
      Reflect.hasOwnMetadata("self:properties_metadata", MetadataOwnerService)
    ).toBe(false);
    expect(
      Reflect.hasMetadata("self:properties_metadata", MetadataOwnerService)
    ).toBe(false);
    expect(
      Reflect.getMetadata("self:properties_metadata", MetadataOwnerService)
    ).toBeUndefined();

    expect(MetadataOwnerService.marker).toBe("owner-static");
    expect(MetadataOwnerService.describe()).toBe("marker:owner-static");
    expect(
      Object.prototype.hasOwnProperty.call(MetadataOwnerService, "marker")
    ).toBe(true);

    const moduleRef = await Test.createTestingModule({
      providers: [MetadataOwnerService],
    }).compile();
    try {
      const instance = moduleRef.get(MetadataOwnerService);
      expect(instance).toBeInstanceOf(original);
      expect(instance).toBeInstanceOf(MetadataOwnerService);
    } finally {
      await moduleRef.close();
    }
  });
});
