import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
} from "@nestjs/common";
import { Observable, tap } from "rxjs";
import { DecafRequestContext } from "./DecafRequestContext";

/**
 * @description Nest interceptor that formats Decaf responses and errors.
 * @summary Nest interceptor that formats Decaf responses and errors.
 */
@Injectable()
export class DecafResponseInterceptor implements NestInterceptor {
  constructor(protected ctx: DecafRequestContext) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    let response = context.switchToHttp().getResponse();

    return next.handle().pipe(
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      tap((data) => {
        response = this.ctx.toResponse(response);
      })
    );
  }
}
