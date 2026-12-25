/**
 * @description NestJS logging bridge exports for for-nest.
 * @summary Groups the {@link NestBackedLogger} adapter, its {@link EnableLoggerOptions} configuration and the {@link installNestBackedLogging} factory installer, which let decaf task, engine and handler logs be forwarded to a NestJS `LoggerService` without double formatting.
 * @namespace logging
 * @memberOf module:for-nest
 */
export * from "./NestBackedLogger";
