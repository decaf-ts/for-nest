import { Metadata } from "@decaf-ts/decoration";

import { DECAF_EXPOSE } from "../../constants";

/**
 * @description Marks a model method or property for exposure through a generated controller.
 * @summary Marks a model method or property for exposure through a generated controller.
 * @param {any} flavours - The flavours input.
 * @returns {any} The resulting value.
 */
export function expose(...flavours: string[]) {
  return function expose(target: any) {
    Metadata.set(
      target,
      DECAF_EXPOSE,
      (flavours.length ? flavours : true) as any
    );
    return target;
  };
}
