import { LoggerService } from "@nestjs/common";
import {
  LogLevel,
  Logging,
  LoggingConfig,
  LogRecord,
  MiniLogger,
} from "@decaf-ts/logging";

/**
 * @description Options for {@link NestBootstraper.enableLogger}.
 * @summary Controls whether enabling the Nest logger also installs decaf's logging factory bridge. The default omits bridging so existing behavior (Nest logs only, with no automatic wrapping of decaf loggers) is preserved.
 * @interface EnableLoggerOptions
 * @property {boolean} [bridgeDecafLogging=false] - When `true`, calls {@link installNestBackedLogging} with the Nest logger so decaf task/engine/handler logs route to the Nest logger sink without double formatting.
 * @memberOf module:for-nest.logging
 */
export interface EnableLoggerOptions {
  bridgeDecafLogging?: boolean;
}

/**
 * @description Decaf {@link MiniLogger} subclass that forwards log records to a NestJS {@link LoggerService}.
 * @summary Overrides the protected `emit` hook so decaf log records are passed to Nest as raw message, error, meta and context values instead of being rendered with decaf's timestamp/level formatting. Context arrays are joined with `.` and passed as the trailing Nest context string; action records map to `log` with an optional `(code)` suffix; `fatal`, `critical` and `error` map to Nest `error` (`fatal` to Nest `fatal` when the service exposes it), `warn` to `warn`, `debug` to `debug`, `verbose`/`trace`/`silly`/`benchmark` to `verbose`, and `info`/unknown to `log`. Missing methods on a minimal `LoggerService` fall back to `log`.
 * @param {LoggerService} nestLogger - The Nest logger service that receives emitted records.
 * @param {string} [context] - Optional initial logger context.
 * @param {Partial<LoggingConfig>} [conf] - Optional decaf logging configuration overrides.
 * @class NestBackedLogger
 * @extends {MiniLogger}
 * @example
 * ```typescript
 * import { Logger } from "@nestjs/common";
 * import { NestBackedLogger } from "@decaf-ts/for-nest";
 *
 * const decaf = new NestBackedLogger(new Logger("App"), "MyService");
 * decaf.info("request handled", { requestId: "abc" });
 * ```
 */
export class NestBackedLogger extends MiniLogger {
  constructor(
    private readonly nestLogger: LoggerService,
    context?: string,
    conf?: Partial<LoggingConfig>
  ) {
    super(context, conf);
  }

  /**
   * @description Emits a decaf log record to the backing Nest logger.
   * @summary Resolves the message from `record.filteredMessage ?? record.message`, joins a non-empty `record.context` array with `.` as the Nest context, and forwards action records to Nest `log` (appending ` (${actionCode})` when present). Otherwise dispatches level-specific Nest methods through {@link NestBackedLogger.callNestError} for `fatal`/`critical`/`error` and {@link NestBackedLogger.callNest} for `warn`, `debug`, `verbose`/`trace`/`silly`/`benchmark`, and `info`/default (`log`). No decaf timestamp or level rendering is added.
   * @param {LogRecord} record - The decaf log record to forward.
   * @returns {void}
   */
  protected override emit(record: LogRecord): void {
    const context = record.context?.length
      ? record.context.join(".")
      : undefined;
    const meta = record.meta;
    const message = record.filteredMessage ?? record.message;
    if (record.action !== undefined) {
      const actionMessage =
        record.actionCode !== undefined
          ? `${record.action} (${record.actionCode})`
          : record.action;
      this.callNest("log", actionMessage, meta, context);
      return;
    }
    switch (record.level) {
      case LogLevel.fatal:
      case LogLevel.critical:
      case LogLevel.error:
        this.callNestError(record, message, meta, context);
        return;
      case LogLevel.warn:
        this.callNest("warn", message, meta, context);
        return;
      case LogLevel.debug:
        this.callNest("debug", message, meta, context);
        return;
      case LogLevel.verbose:
      case LogLevel.trace:
      case LogLevel.silly:
      case LogLevel.benchmark:
        this.callNest("verbose", message, meta, context);
        return;
      case LogLevel.info:
      default:
        this.callNest("log", message, meta, context);
    }
  }

  /**
   * @description Invokes a Nest logger method with message, optional meta and optional context.
   * @summary Looks up `method` on the backing logger and falls back to `log` when absent; skips the call when no callable method exists. Builds positional arguments as `[message]`, then `meta` when defined, then `context` when truthy.
   * @param {"log" | "warn" | "debug" | "verbose"} method - The preferred Nest logger method.
   * @param {string} message - The message to emit.
   * @param {unknown} meta - Optional metadata forwarded as the next positional argument.
   * @param {string} [context] - Optional context string forwarded last.
   * @returns {void}
   */
  private callNest(
    method: "log" | "warn" | "debug" | "verbose",
    message: string,
    meta: unknown,
    context: string | undefined
  ): void {
    const target = this.nestLogger as unknown as Record<
      string,
      ((...args: any[]) => void) | undefined
    >;
    const fn = target[method] ?? target.log;
    if (typeof fn !== "function") return;
    const args: unknown[] = [message];
    if (meta !== undefined) args.push(meta);
    if (context) args.push(context);
    fn.apply(this.nestLogger, args);
  }

  /**
   * @description Invokes the Nest error/fatal logger method preserving error, meta and context.
   * @summary Uses Nest `fatal` only when the record level is `fatal` and the backing logger exposes a `fatal` method; otherwise uses `error` with fallbacks to `error` then `log`. Assembles positional arguments as `[message]`, then `record.error` when present, then `meta` when defined, then `context` when truthy.
   * @param {LogRecord} record - The log record containing the optional error and level.
   * @param {string} message - The message to emit.
   * @param {unknown} meta - Optional metadata forwarded after a potential error.
   * @param {string} [context] - Optional context string forwarded last.
   * @returns {void}
   */
  private callNestError(
    record: LogRecord,
    message: string,
    meta: unknown,
    context: string | undefined
  ): void {
    const target = this.nestLogger as unknown as Record<
      string,
      ((...args: any[]) => void) | undefined
    >;
    const method =
      record.level === LogLevel.fatal && typeof target.fatal === "function"
        ? "fatal"
        : "error";
    const fn = target[method] ?? target.error ?? target.log;
    if (typeof fn !== "function") return;
    const args: unknown[] = [message];
    if (record.error) args.push(record.error);
    if (meta !== undefined) args.push(meta);
    if (context) args.push(context);
    fn.apply(this.nestLogger, args);
  }
}

/**
 * @description Installs a decaf logging factory that routes all decaf loggers through a Nest logger.
 * @summary Calls `Logging.setFactory` with a factory creating a {@link NestBackedLogger} bound to `nestLogger` for every `(object, config)` request, so future decaf task, engine and handler loggers emit through the Nest {@link LoggerService} without decaf's own formatting.
 * @param {LoggerService} nestLogger - The Nest logger that backs the installed factory.
 * @returns {void}
 * @function installNestBackedLogging
 * @memberOf module:for-nest.logging
 * @example
 * ```typescript
 * import { Logger } from "@nestjs/common";
 * import { installNestBackedLogging } from "@decaf-ts/for-nest";
 *
 * installNestBackedLogging(new Logger("Decaf"));
 * ```
 */
export function installNestBackedLogging(nestLogger: LoggerService): void {
  Logging.setFactory(
    (object?: string, config?: Partial<LoggingConfig>) =>
      new NestBackedLogger(nestLogger, object, config)
  );
}
