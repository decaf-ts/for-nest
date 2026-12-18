import {
  ArgumentsHost,
  BadGatewayException,
  BadRequestException,
  Catch,
  ConflictException,
  ExceptionFilter,
  ForbiddenException,
  GatewayTimeoutException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  MethodNotAllowedException,
  NotAcceptableException,
  NotFoundException,
  Optional,
  PayloadTooLargeException,
  RequestTimeoutException,
  ServiceUnavailableException,
  UnauthorizedException,
  UnprocessableEntityException,
  UnsupportedMediaTypeException,
} from "@nestjs/common";
import { ContextIdFactory, ModuleRef } from "@nestjs/core";
import {
  BadRequestError,
  BaseError,
  ConflictError,
  InternalError,
  ValidationError,
} from "@decaf-ts/db-decorators";
import { LoggedEnvironment, Logging } from "@decaf-ts/logging";
import {
  AuthorizationError,
  ConnectionError,
  ForbiddenError,
  PersistenceKeys,
  UnsupportedError,
} from "@decaf-ts/core";
import {
  BadGatewayError,
  GatewayTimeoutError,
  MethodNotAllowedError,
  NotAcceptableError,
  PayloadTooLargeError,
  RequestTimeoutError,
  TooManyRequestsError,
  UnsupportedMediaTypeError,
  type RequestLogger,
} from "@decaf-ts/for-http/server";
import { DecafRequestContext } from "../../request/DecafRequestContext";

/**
 * @description Maps well-known NestJS `HttpException` subclasses (as guards, pipes, or
 * other framework-level code would throw them) onto the equivalent decaf-ts `BaseError`.
 * @summary Only `BaseError` instances carry the `.code` the response body relies on, so
 * without this map every non-decaf exception — including perfectly legitimate ones like a
 * guard's `ForbiddenException` — would be flattened into a generic 500 `InternalError`.
 */
const HTTP_EXCEPTION_TO_DECAF_ERROR = new Map<
  new (...args: any[]) => HttpException,
  (msg: string) => BaseError
>([
  [UnauthorizedException, (msg) => new AuthorizationError(msg)],
  [ForbiddenException, (msg) => new ForbiddenError(msg)],
  [BadRequestException, (msg) => new BadRequestError(msg)],
  [ConflictException, (msg) => new ConflictError(msg)],
  [UnprocessableEntityException, (msg) => new ValidationError(msg)],
  [MethodNotAllowedException, (msg) => new MethodNotAllowedError(msg)],
  [NotAcceptableException, (msg) => new NotAcceptableError(msg)],
  [RequestTimeoutException, (msg) => new RequestTimeoutError(msg)],
  [PayloadTooLargeException, (msg) => new PayloadTooLargeError(msg)],
  [UnsupportedMediaTypeException, (msg) => new UnsupportedMediaTypeError(msg)],
  [InternalServerErrorException, (msg) => new InternalError(msg)],
  [BadGatewayException, (msg) => new BadGatewayError(msg)],
  [ServiceUnavailableException, (msg) => new ConnectionError(msg)],
  [GatewayTimeoutException, (msg) => new GatewayTimeoutError(msg)],
]);

@Catch()
@Injectable()
export class DecafExceptionFilter implements ExceptionFilter {
  constructor(@Optional() protected readonly moduleRef?: ModuleRef) {}

  async catch(exception: Error, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse();
    const request = ctx.getRequest();

    const isProduction = LoggedEnvironment.env === "production";
    let statusCode;

    if (
      exception instanceof NotFoundException ||
      exception instanceof UnsupportedError
    ) {
      // deliberate: unknown routes / unsupported operations answer 406, keeping 404 for
      // "record not found" (NotFoundError)
      exception = new NotAcceptableError(exception.message);
    } else if (!(exception instanceof BaseError)) {
      const toDecafError = this.decafErrorFor(exception);
      if (toDecafError) {
        exception = toDecafError(exception.message);
      } else if ((exception as any).status === 429) {
        exception = new TooManyRequestsError(exception.message);
      } else if (exception instanceof HttpException) {
        // A recognized but unmapped HttpException (e.g. thrown by a guard or
        // pipe) — preserve its real status instead of flattening it to 500.
        statusCode = exception.getStatus();
      } else {
        exception = new InternalError(exception.message);
      }
    }

    await this.logError(request, exception);
    if (exception instanceof AuthorizationError) {
      await this.logAuthAction(request, exception);
    }

    const code = (exception as BaseError).code || statusCode;
    // decaf `BaseError` subclasses never assign `this.name`, so it keeps
    // `Error.name` ("Error"). Use the runtime class to recover the real error
    // identity and emit the `[Name][code]` form the HttpAdapter client parses
    // back into the same error class, masking the message in production.
    const errorName =
      (exception as any)?.constructor?.name || exception.name || "Error";

    response.status(code).json({
      status: code,
      error: isProduction ? `[${errorName}][${code}]` : exception.message,
      timestamp: new Date().toISOString(),
      path: request.url,
      method: request.method,
    });
  }

  /**
   * @description Finds the decaf-ts `BaseError` constructor mapped to this exception's type, if any.
   * @summary Walks `HTTP_EXCEPTION_TO_DECAF_ERROR` with `instanceof` (rather than a straight
   * `Map.get`) so subclasses of a mapped exception are matched too.
   */
  protected decafErrorFor(
    exception: Error
  ): ((msg: string) => BaseError) | undefined {
    for (const [type, factory] of HTTP_EXCEPTION_TO_DECAF_ERROR) {
      if (exception instanceof type) return factory;
    }
    return undefined;
  }

  /**
   * @description Logs the exception without ever letting logging failures block the response.
   * @summary A guard (or middleware/CORS check) can throw before any decaf-aware provider ran,
   * so the request-bound Context may not exist yet — or the resolved logger's `.error()` itself
   * could throw (broken transport, formatter bug, etc.). Either way the client-facing error
   * response below must still go out, so every failure mode here is swallowed, falling back to
   * the plain `Logging.get()` logger and, as a last resort, doing nothing at all.
   */
  protected async logError(
    request: Record<string, any>,
    exception: Error
  ): Promise<void> {
    const message = `Unhandled error on ${request?.method} ${request?.url}`;
    try {
      const log = await this.resolveLogger(request);
      log.error(message, exception);
    } catch {
      try {
        Logging.get().error(message, exception);
      } catch {
        // logging is unavailable — the response is still sent below
      }
    }
  }

  /**
   * @description Resolves the originating request's decaf-ts request-scoped Context, if any.
   * @summary Global filters are singletons, so the request-scoped {@link DecafRequestContext}
   * can't be constructor-injected. Instead, this looks up the same request's context id and
   * re-resolves the already-accumulated instance through `ModuleRef`. Returns `undefined` when
   * the filter wasn't constructed with a `ModuleRef` (e.g. manually `new`'d) or no request-scoped
   * context exists for this request (e.g. the error happened before any decaf-aware provider ran,
   * as is the case when a guard rejects the request before interceptors get to bind context).
   */
  protected async resolveRequestContext(
    request: Record<string, any>
  ): Promise<DecafRequestContext | undefined> {
    if (!this.moduleRef) return undefined;
    try {
      const contextId = ContextIdFactory.getByRequest(request);
      return await this.moduleRef.resolve(DecafRequestContext, contextId, {
        strict: false,
      });
    } catch {
      return undefined;
    }
  }

  /**
   * @description Resolves the logger bound to the originating request's decaf-ts Context.
   * @summary Falls back to the generic `Logging.get()` logger when no request-scoped context
   * could be resolved for this request.
   */
  protected async resolveLogger(
    request: Record<string, any>
  ): Promise<RequestLogger> {
    const requestContext = await this.resolveRequestContext(request);
    if (requestContext?.logger) return requestContext.logger;
    return Logging.get() as unknown as RequestLogger;
  }

  /**
   * @description Action-logs every `AuthorizationError` that reaches this filter, regardless of
   * where it originated (an `AuthHandler.authorize()` failure, a guard throwing
   * `UnauthorizedException` directly, or business logic in a controller/service).
   * @summary Reads the in-flight operation off the request-scoped Context (set by
   * `contextualizeRequestContext` as `"<method> <url>"`) when available, falling back to
   * building the same shape directly from the raw request. Never lets a logging failure block
   * the error response already handled by `logError`/`catch`.
   */
  protected async logAuthAction(
    request: Record<string, any>,
    exception: AuthorizationError
  ): Promise<void> {
    try {
      const requestContext = await this.resolveRequestContext(request);
      const log = requestContext?.logger ?? (Logging.get() as unknown as RequestLogger);
      const operation =
        requestContext?.getOrUndefined("operation" as any) ??
        `${request?.method} ${request?.url}`;
      log.action(PersistenceKeys.FORBIDDEN, exception.code, {
        operation,
        error: exception.message,
      });
    } catch {
      // logging is unavailable — the response is still sent by the caller
    }
  }
}
