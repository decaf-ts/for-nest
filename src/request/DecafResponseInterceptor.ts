import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
} from "@nestjs/common";
import { Observable, tap } from "rxjs";
import { toResponse } from "@decaf-ts/for-http/server";
import { DecafRequestContext } from "./DecafRequestContext";

@Injectable()
export class DecafResponseInterceptor implements NestInterceptor {
  constructor(protected ctx: DecafRequestContext) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    let response = context.switchToHttp().getResponse();

    return next.handle().pipe(
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      tap((data) => {
        response = toResponse(this.ctx, response);
      })
    );
  }
}
