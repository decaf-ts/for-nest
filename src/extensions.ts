import {
  defineExtension,
  Metadata,
  type Constructor,
} from "@decaf-ts/decoration";
import { PACKAGE_NAME, VERSION } from "./version";
import { ModelBuilder } from "@decaf-ts/decorator-validation";
import { installForHttp } from "@decaf-ts/for-http/server";
import { Auth } from "./auth/decorators";
import { registerNestDecorations } from "./decoration";
import { registerFeatureFlagRouteGuardExtension } from "./route-gates/extension";

/**
 * @description Extension pack identifier for `@decaf-ts/for-nest`
 * @summary Name used when registering the for-nest extension pack with the decoration registry
 * @const FOR_NEST_EXTENSION
 * @memberOf module:for-nest
 */
export const FOR_NEST_EXTENSION = "@decaf-ts/for-nest";

/**
 * @description Installation handle returned by {@link installForNest}
 * @summary Carries the extension name and disposes the installed ModelBuilder extensions.
 * @interface ForNestInstallation
 * @memberOf module:for-nest
 */
export interface ForNestInstallation {
  readonly name: string;
  dispose(): void;
}

let installation: ForNestInstallation | undefined;

let libraryRegistered = false;

/**
 * @description Registers the package version in decoration metadata
 * @summary Temporarily allows metadata re-registration, registers the package name and version, and restores the previous policy in a `finally` block so the global flag cannot leak when registration throws. Runs once per module instance.
 * @function registerLibraryVersion
 * @memberOf module:for-nest
 */
function registerLibraryVersion(): void {
  if (libraryRegistered) return;
  Metadata.allowReregistration(true);
  try {
    Metadata.registerLibrary(PACKAGE_NAME, VERSION);
  } finally {
    Metadata.allowReregistration(false);
  }
  libraryRegistered = true;
}

/**
 * @description ModelBuilder prototype extension that records a class decorator
 * @summary Queues a class decorator on the builder so it is applied when the builder builds the model, and returns the builder for chaining.
 * @function builderDecorateClass
 * @memberOf module:for-nest
 */
function builderDecorateClass(
  this: ModelBuilder<any>,
  decorator: ClassDecorator
) {
  if (!(this as any)._classDecorators) {
    (this as any)._classDecorators = [];
  }
  (this as any)._classDecorators.push(decorator);
  return this;
}

/**
 * @description ModelBuilder prototype extension that applies the Nest `Auth` model decorator
 * @summary Records the `Auth` class decorator for the given model on the builder.
 * @function builderAuth
 * @memberOf module:for-nest
 */
function builderAuth(
  this: ModelBuilder<any>,
  model: string | Constructor
) {
  return this.decorateClass(Auth(model));
}

const CLASS_DECORATOR_SUPPORT = Symbol.for(
  "@decaf-ts/class-decorator-support"
);

/**
 * @description Shared class-decorator support bookkeeping stored on the ModelBuilder prototype
 * @summary Tracks the number of installed extension packs referencing the shared `decorateClass`/`build` overrides and holds the disposer that restores them when the last reference is released.
 * @interface ClassDecoratorSupport
 * @memberOf module:for-nest
 */
interface ClassDecoratorSupport {
  refs: number;
  dispose: () => void;
}

/**
 * @description Acquires a reference to the shared ModelBuilder class-decorator support
 * @summary Installs the shared `decorateClass`/`build` extensions on first use, or increments their existing reference count, and returns a release handle. Releasing decrements the reference count and disposes the shared extensions only when the last holder releases them.
 * @param {object} prototype The ModelBuilder prototype carrying the shared support record.
 * @param {string} owner The extension pack name used when registering the override extensions.
 * @returns {object} A handle with a `release` function that releases this holder's reference.
 * @function acquireClassDecoratorSupport
 * @memberOf module:for-nest
 */
function acquireClassDecoratorSupport(
  prototype: any,
  owner: string
): { release: () => void } {
  const release = (
    support: ClassDecoratorSupport,
    disposeWhenEmpty: () => void
  ) => {
    if (support.refs <= 0) return;
    support.refs -= 1;
    if (support.refs === 0) {
      disposeWhenEmpty();
    }
  };
  const existing = prototype[CLASS_DECORATOR_SUPPORT] as
    | ClassDecoratorSupport
    | undefined;
  if (existing) {
    existing.refs += 1;
    return {
      release: () =>
        release(existing, () => {
          existing.dispose();
          if (prototype[CLASS_DECORATOR_SUPPORT] === existing) {
            delete prototype[CLASS_DECORATOR_SUPPORT];
          }
          delete prototype.__hasClassDecoratorSupport;
        }),
    };
  }
  const disposers: Array<() => void> = [];
  try {
    if (typeof prototype.decorateClass !== "function") {
      disposers.push(
        defineExtension(
          ModelBuilder,
          "prototype",
          "decorateClass",
          builderDecorateClass,
          {
            owner,
            onConflict: "override",
          }
        )
      );
    }
    const originalBuild = prototype.build;
    const wrappedBuild = function (this: ModelBuilder<any>) {
      let result = originalBuild.call(this);
      const decorators = (this as any)._classDecorators;
      if (decorators?.length) {
        for (const decorator of decorators) {
          const decorated = decorator(result as any) as typeof result | void;
          if (decorated) {
            result = decorated;
          }
        }
      }
      return result;
    };
    disposers.push(
      defineExtension(ModelBuilder, "prototype", "build", wrappedBuild, {
        owner,
        onConflict: "override",
      })
    );
  } catch (error) {
    for (const dispose of disposers.reverse()) dispose();
    throw error;
  }
  const support: ClassDecoratorSupport = {
    refs: 1,
    dispose: () => {
      for (const dispose of [...disposers].reverse()) dispose();
      disposers.length = 0;
    },
  };
  prototype[CLASS_DECORATOR_SUPPORT] = support;
  prototype.__hasClassDecoratorSupport = true;
  return {
    release: () =>
      release(support, () => {
        support.dispose();
        if (prototype[CLASS_DECORATOR_SUPPORT] === support) {
          delete prototype[CLASS_DECORATOR_SUPPORT];
        }
        delete prototype.__hasClassDecoratorSupport;
      }),
  };
}

/**
 * @description Installs the for-nest extension pack
 * @summary Installs for-http, registers the Nest decorations and feature-flag route guard extension, and adds the ModelBuilder `Auth` extension plus the shared class-decorator support. The class-decorator support is reference-counted so other extension packs can share it independently. Idempotent: repeated calls return the existing installation.
 * @returns {ForNestInstallation} The active installation handle.
 * @function installForNest
 * @memberOf module:for-nest
 */
export function installForNest(): ForNestInstallation {
  registerLibraryVersion();
  installForHttp();
  if (installation) return installation;
  registerNestDecorations();
  registerFeatureFlagRouteGuardExtension();
  const prototype = ModelBuilder.prototype as any;
  const disposers: Array<() => void> = [];
  let classDecoratorSupport: { release: () => void } | undefined;
  try {
    disposers.push(
      defineExtension(ModelBuilder, "prototype", "Auth", builderAuth, {
        owner: FOR_NEST_EXTENSION,
        onConflict: "override",
      })
    );
    classDecoratorSupport = acquireClassDecoratorSupport(
      prototype,
      FOR_NEST_EXTENSION
    );
  } catch (error) {
    classDecoratorSupport?.release();
    for (const dispose of disposers.reverse()) dispose();
    throw error;
  }
  const handle: ForNestInstallation = {
    name: FOR_NEST_EXTENSION,
    dispose() {
      if (installation !== handle) return;
      for (const dispose of [...disposers].reverse()) dispose();
      disposers.length = 0;
      classDecoratorSupport?.release();
      classDecoratorSupport = undefined;
      installation = undefined;
    },
  };
  installation = handle;
  return handle;
}

/**
 * @description Uninstalls the for-nest extension pack
 * @summary Disposes the active installation, releases its reference to the shared class-decorator support (disposing that support only when the last reference is released), and clears cached registration so a later install re-registers the extension.
 * @function uninstallForNest
 * @memberOf module:for-nest
 */
export function uninstallForNest(): void {
  installation?.dispose();
  installation = undefined;
}
