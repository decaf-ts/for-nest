import { UseFilters, UseInterceptors } from "@nestjs/common";
import { DecafExceptionFilter } from "./DecafErrorFilter";
import { DecafResponseInterceptor } from "../../request/index";

// No ModuleRef available at decoration time, so this instance falls back to
// Logging.get() rather than the request-bound context logger; prefer
// NestBootstraper.useGlobalFilters() for context-aware error logging.
/**
 * @description Nest decorator that applies the Decaf exception filter.
 * @summary Nest decorator that applies the Decaf exception filter.
 * @returns {any} The resulting value.
 */
export function UseDecafFilter() {
  return UseFilters(new DecafExceptionFilter());
}

/**
 * @description Nest decorator that applies Decaf response header handling.
 * @summary Nest decorator that applies Decaf response header handling.
 * @returns {any} The resulting value.
 */
export function UseDecafHeaders() {
  return UseInterceptors(DecafResponseInterceptor);
}
