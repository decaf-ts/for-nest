import { it } from "@decaf-ts/for-testing";
import { assertServerOverridesSingleOwner } from "./server-overrides.matrix-helper";

describe("server overrides import order (for-express -> for-http/server -> for-nest)", () => {
  it("keeps for-http/server as the single owner", async () => {
    await assertServerOverridesSingleOwner([
      {
        name: "for-express",
        load: () => import("../../../for-express/lib/esm/index.js"),
      },
      {
        name: "for-http/server",
        load: () => import("@decaf-ts/for-http/server"),
      },
      {
        name: "for-nest",
        load: () => import("../../src"),
      },
    ]);
  });
});
