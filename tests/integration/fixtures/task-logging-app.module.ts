import {
  Injectable,
  Module,
  OnApplicationShutdown,
  OnModuleInit,
} from "@nestjs/common";
import {
  service,
  Service,
  task,
  TaskContext,
  TaskHandler,
  TaskModel,
  TaskService,
} from "@decaf-ts/core";
import { RamAdapter } from "@decaf-ts/core/ram";

RamAdapter.decoration();

export const NEST_LOG_TASK_ADAPTER_ALIAS = "_nest_log_task_engine";

const adapter = new RamAdapter({} as any, NEST_LOG_TASK_ADAPTER_ALIAS);

@task("nest-log-atomic")
export class NestLogAtomicHandler extends TaskHandler<void, number> {
  async run(_input: void, ctx: TaskContext) {
    this.log.info("nest-this-log", { from: "this" });
    ctx.logger.warn("nest-ctx-log", { from: "ctx" });
    ctx.logger.error("nest-error-log", new Error("nest-boom"), { extra: 3 });
    return 21;
  }
}

export class NestLogTaskService extends TaskService<any> {
  override async initialize() {
    return super.initialize({
      adapter,
      workerId: "nest-log-task-fixture",
      pollMsIdle: 20,
      pollMsBusy: 10,
      leaseMs: 5000,
      logTailMax: 500,
      streamBufferSize: 50,
      maxLoggingBuffer: 500,
      loggingBufferTruncation: 100,
      autoShutdown: { enabled: false },
    } as any);
  }
}
service(TaskModel)(NestLogTaskService);

export function nestLogTaskService(): TaskService<any> {
  return Service.get<TaskService<any>, TaskModel>(TaskModel);
}

@Injectable()
class NestLogBootstrap implements OnModuleInit, OnApplicationShutdown {
  async onModuleInit() {
    await Service.boot();
    const engine = nestLogTaskService().client;
    if (!(await engine.isRunning())) await engine.start();
  }

  async onApplicationShutdown() {
    await Service.shutdown();
  }
}

@Module({ providers: [NestLogBootstrap] })
export class NestLogTaskAppModule {}
