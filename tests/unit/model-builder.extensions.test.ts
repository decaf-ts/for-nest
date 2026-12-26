import { it } from "@decaf-ts/for-testing";
import "reflect-metadata";
import { ModelBuilder } from "@decaf-ts/decorator-validation";
import { AUTH_META_KEY } from "../../src/auth/constants";
import {
  FOR_NEST_EXTENSION,
  installForNest,
  uninstallForNest,
} from "../../src/extensions";

describe("for-nest ModelBuilder extensions", () => {
  afterEach(() => {
    uninstallForNest();
  });

  it("attaches Auth metadata through builder helpers", () => {
    const installation = installForNest();
    expect(installation.name).toBe(FOR_NEST_EXTENSION);
    const builder = ModelBuilder.builder();
    builder.setName("AuthBuilderModel");
    expect(builder.Auth("ResourceName")).toBe(builder);

    const Dynamic = builder.build();

    expect(Reflect.getMetadata(AUTH_META_KEY, Dynamic)).toEqual("ResourceName");
  });

  it("restores ModelBuilder on dispose and reinstalls from the Auth decorator trigger", () => {
    const originalBuild = ModelBuilder.prototype.build;
    const first = installForNest();
    expect(ModelBuilder.prototype.Auth).toBeDefined();
    expect((ModelBuilder.prototype as any).__hasClassDecoratorSupport).toBe(
      true
    );
    expect(installForNest()).toBe(first);

    first.dispose();
    expect(ModelBuilder.prototype.Auth).toBeUndefined();
    expect(ModelBuilder.prototype.build).toBe(originalBuild);
    expect(
      (ModelBuilder.prototype as any).__hasClassDecoratorSupport
    ).toBeUndefined();

    const reinstalled = installForNest();
    expect(reinstalled).not.toBe(first);

    uninstallForNest();
    uninstallForNest();
    expect(ModelBuilder.prototype.Auth).toBeUndefined();
  });
});
