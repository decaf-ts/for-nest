import { applyDecorators, SetMetadata, UseInterceptors } from "@nestjs/common";
import { ApiBearerAuth, ApiSecurity } from "@nestjs/swagger";
import { Constructor } from "@decaf-ts/decoration";

import {
  AUTH_META_KEY,
  IS_PUBLIC_KEY,
  REQUIRED_NAMESPACES_KEY,
  REQUIRED_ROLES_KEY,
} from "./constants";
import { AuthInterceptor } from "./AuthInterceptor";

/**
 * @description Nest decorator marking a route as requiring authenticated access.
 * @summary Nest decorator marking a route as requiring authenticated access.
 * @param {any} model - The model input.
 * @returns {any} The resulting value.
 */
export function Auth(model?: string | Constructor) {
  const resource = model
    ? typeof model === "string"
      ? model
      : model.name
    : undefined;
  const decs = [ApiBearerAuth(), UseInterceptors(AuthInterceptor)];
  if (resource) decs.push(SetMetadata(AUTH_META_KEY, resource));
  return applyDecorators(...decs);
}

/**
 * @description Nest decorator marking a route as publicly accessible without authentication.
 * @summary Nest decorator marking a route as publicly accessible without authentication.
 * @returns {any} The resulting value.
 */
export function Public() {
  return applyDecorators(SetMetadata(IS_PUBLIC_KEY, true));
}

/**
 * @description Nest decorator requiring the caller to hold one of the specified roles.
 * @summary Nest decorator requiring the caller to hold one of the specified roles.
 * @param {any} roles - The roles input.
 * @returns {any} The resulting value.
 */
export function RequireRoles(...roles: string[]) {
  return applyDecorators(
    ApiSecurity("bearer"),
    SetMetadata(REQUIRED_ROLES_KEY, roles),
    UseInterceptors(AuthInterceptor)
  );
}

/**
 * @description Nest decorator requiring access to the specified namespaces.
 * @summary Nest decorator requiring access to the specified namespaces.
 * @param {any} namespaces - The namespaces input.
 * @returns {any} The resulting value.
 */
export function RequireNamespaces(...namespaces: string[]) {
  return applyDecorators(
    ApiSecurity("bearer"),
    SetMetadata(REQUIRED_NAMESPACES_KEY, namespaces),
    UseInterceptors(AuthInterceptor)
  );
}
