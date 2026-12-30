import { it } from "@decaf-ts/for-testing";
import {
  HAS_LINKED_FOR_EXPRESS,
  assertServerOverridesSingleOwner,
} from "./server-overrides.matrix-helper";

(HAS_LINKED_FOR_EXPRESS ? describe : describe.skip)("server overrides import order (for-http/server -> for-nest -> for-express)", () => {
  it("keeps for-http/server as the single owner", async () => {
    await assertServerOverridesSingleOwner([
      {
        name: "for-http/server",
        load: () => import("@decaf-ts/for-http/server"),
      },
      {
        name: "for-nest",
        load: () => import("../../src"),
      },
      {
        name: "for-express",
        load: () => import("../../../for-express/lib/esm/index.js"),
      },
    ]);
  });
});
