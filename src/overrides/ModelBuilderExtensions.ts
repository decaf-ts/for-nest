import type { Constructor } from "@decaf-ts/decoration";
import type { ModelBuilder } from "@decaf-ts/decorator-validation";

declare module "@decaf-ts/decorator-validation" {
  export interface ModelBuilder<M> {
    Auth(model: string | Constructor): ModelBuilder<M>;
    decorateClass(decorator: ClassDecorator): ModelBuilder<M>;
  }
}

export {};
