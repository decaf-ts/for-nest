/**
 * @module for-nest/decoration
 * @summary Nest flavour decoration extensions.
 * @description Registers the Nest-specific extensions onto the framework
 * decoration registry: injectable/inject mappings, validation/column-to-Swagger
 * `ApiProperty` mappings and the `@auth` model decorator. The `@auth` extension
 * is registered eagerly at import time; the remaining Nest extensions are
 * registered by `registerNestDecorations`, which is idempotent.
 */
import {
  DefaultInjectablesConfig,
  InjectableConfig,
  InjectablesKeys,
  InjectOptions,
} from "@decaf-ts/injectable-decorators";
import { Inject, Injectable, Scope } from "@nestjs/common";
import { Constructor, Decoration, DecorationKeys } from "@decaf-ts/decoration";
import { ValidationKeys } from "@decaf-ts/decorator-validation";
import { PersistenceKeys } from "@decaf-ts/core";
import { ApiProperty } from "./overrides/decoration";
import { Auth } from "./auth/decorators";


let nestDecorationsRegistered = false;
let authDecorationRegistered = false;

/**
 * @description Registers the Nest `@auth` model decorator extension
 * @summary Extends the framework decoration registry with the Nest `Auth` decorator for `PersistenceKeys.AUTH`. Idempotent: repeated calls are no-ops. Invoked at import time and by {@link registerNestDecorations}.
 * @function registerAuthDecoration
 * @memberOf module:for-nest
 */
function registerAuthDecoration(): void {
  if (authDecorationRegistered) return;
  authDecorationRegistered = true;
  Decoration.for(PersistenceKeys.AUTH).extend({ decorator: Auth }).apply();
}

/**
 * @description Registers the Nest flavour decoration extensions
 * @summary Extends the shared decoration registry with the Nest injectable/inject decorators, validation-to-Swagger `ApiProperty` mappings and the `@auth` model decorator. The `@auth` decorator is also registered eagerly at import time. Idempotent: repeated calls are no-ops.
 * @function registerNestDecorations
 * @memberOf module:for-nest
 */
export function registerNestDecorations(): void {
  registerAuthDecoration();
  if (nestDecorationsRegistered) return;
  nestDecorationsRegistered = true;

  Decoration.for(InjectablesKeys.INJECTABLE)
    .extend({
      decorator: function nestInjectable(
        category: string | Constructor,
        cfg?: InjectableConfig
      ) {
        cfg =
          cfg ||
          (typeof category === "object"
            ? Object.assign(
                category as Record<any, any>,
                DefaultInjectablesConfig
              )
            : DefaultInjectablesConfig);
        return Injectable({
          scope: cfg.singleton ? Scope.DEFAULT : Scope.REQUEST,
          durable: cfg.singleton ? undefined : true,
        });
      },
    })
    .apply();

  Decoration.for(InjectablesKeys.INJECT)
    .extend({
      decorator: function nestInject(
        category: symbol | string | Constructor,
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        cfg: InjectOptions
      ) {
        return function innerNestInject(
          target: object,
          propertyKey?: any,
          descriptor?: any
        ) {
          return Inject(category || (target as Constructor))(
            target,
            propertyKey,
            descriptor
          );
        };
      },
    })
    .apply();

  Decoration.for(ValidationKeys.REQUIRED)
    .extend(
      ApiProperty({
        required: true,
      })
    )
    .apply();

  Decoration.for(ValidationKeys.MAX)
    .extend({
      decorator: function maxDec(max: number) {
        return ApiProperty({ maximum: max, required: false });
      },
    })
    .apply();

  Decoration.for(ValidationKeys.MIN)
    .extend({
      decorator: function minDec(min: number) {
        return ApiProperty({ minimum: min, required: false });
      },
    })
    .apply();

  Decoration.for(ValidationKeys.MAX_LENGTH)
    .extend({
      decorator: function maxLengthDec(max: number) {
        return ApiProperty({ maxLength: max, required: false });
      },
    })
    .apply();

  Decoration.for(ValidationKeys.MIN_LENGTH)
    .extend({
      decorator: function minLengthDec(min: number) {
        return ApiProperty({ minLength: min, required: false });
      },
    })
    .apply();

  Decoration.for(ValidationKeys.TYPE)
    .extend({
      decorator: function typeDec(
        type:
          | (Constructor | (() => Constructor))[]
          | Constructor
          | (() => Constructor)
      ) {
        return (target: object, prop: any) => {
          type = Array.isArray(type) ? type[0] : type;
          if (typeof type === "function" && !type.name)
            type = (type as () => Constructor)();
          return ApiProperty({
            type: type as any,
            required: false,
          })(target, prop);
        };
      },
    })
    .apply();
  //
  // Decoration.for(ValidationKeys.LIST)
  //   .extend({
  //     decorator: function listDec(
  //       clazz:
  //         | Constructor
  //         | (() => Constructor)
  //         | (Constructor | (() => Constructor))[],
  //       // eslint-disable-next-line @typescript-eslint/no-unused-vars
  //       collection: "Array" | "Set" = "Array"
  //     ) {
  //       return (target: object, prop: any) => {
  //         clazz = Array.isArray(clazz) ? clazz[0] : clazz;
  //         if (typeof clazz === "function" && !clazz.name)
  //           clazz = (clazz as () => Constructor)();
  //         return ApiProperty({ type: [clazz as any] })(target, prop);
  //       };
  //     },
  //   })
  //   .apply();
  // //
  Decoration.for(ValidationKeys.DATE)
    .extend({
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      decorator: function dateDec(format: string) {
        return ApiProperty({
          type: String,
          format: "date-time",
          required: false,
          // example: parseDate(format, new Date()),
        });
      },
    })
    .apply();

  Decoration.for(ValidationKeys.ENUM)
    .extend({
      decorator: function optionDec(options: string[] | Record<string, any>) {
        const opts = Array.isArray(options) ? options : Object.values(options);
        return ApiProperty({
          enum: opts,
          required: false,
        });
      },
    })
    .apply();

  Decoration.for(ValidationKeys.PATTERN)
    .extend({
      decorator: function patternDec(pat: RegExp | string) {
        return ApiProperty({
          pattern: typeof pat === "string" ? pat : pat.source,
          required: false,
        });
      },
    })
    .apply();

  Decoration.for(PersistenceKeys.COLUMN)
    .extend({
      decorator: function columnDec(name: string) {
        return ApiProperty({
          name: name,
          required: false,
        });
      },
    })
    .apply();

  Decoration.for(DecorationKeys.DESCRIPTION)
    .extend({
      decorator: function descriptionDec(description: string) {
        return ApiProperty({
          description: description,
          required: false,
        });
      },
    })
    .apply();
}

// Register the `@auth` framework extension on import so hand-written controllers
// cannot silently lose authentication when decorated before bootstrap.
registerAuthDecoration();
