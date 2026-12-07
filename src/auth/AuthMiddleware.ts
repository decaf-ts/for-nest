import {
  Inject,
  Injectable,
  NestMiddleware,
  Optional,
  Scope,
} from "@nestjs/common";
import { AUTH_HANDLER } from "./constants";
import type { AuthHandler } from "../types";
import { DecafRequestContext } from "../request/DecafRequestContext";
import { contextualizeRequestContext } from "../request/contextualize";

@Injectable({ scope: Scope.REQUEST })
export class AuthMiddleware implements NestMiddleware {
  constructor(
    @Optional()
    @Inject(AUTH_HANDLER)
    private readonly authHandler: AuthHandler | undefined,
    private readonly requestContext: DecafRequestContext
  ) {}

  async use(req: any, _res: any, next: () => void | Promise<void>): Promise<void> {
    contextualizeRequestContext(this.requestContext, req);
    if (this.authHandler) {
      try {
        // `prime` verifies the presented credential before binding any identity
        // (SAA-2971 F-1). A failed verification must not be thrown from here:
        // Nest exception filters do not cover middleware, so throwing would
        // surface an unhandled 500. Instead the handler records `verified: false`
        // on the context, and the route's verified-auth gate rejects the request.
        await this.authHandler.prime(req, this.requestContext as any);
      } catch {
        // Invalid credentials stay unverified; verification failures are
        // surfaced (401) by the route gate / AuthInterceptor. Credential-less
        // requests remain anonymous for the explicit `auth: "optional"` mode.
      }
    }
    await next();
  }
}
