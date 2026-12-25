import "reflect-metadata";
import { jest } from "@jest/globals";
import { it } from "@decaf-ts/for-testing";
import { NestFactory } from "@nestjs/core";
import { INestApplication } from "@nestjs/common";
import { Adapter, Service } from "@decaf-ts/core";
import {
  TaskBuilder,
  TaskEventType,
  TaskModel,
  TaskStatus,
} from "@decaf-ts/core/tasks";
import { TaskService } from "@decaf-ts/core";
import { dateFromFormat } from "@decaf-ts/decorator-validation";
import { Logging, LogLevel } from "@decaf-ts/logging";
import { NestBootstraper, NestBackedLogger } from "../../src";
import {
  NEST_LOG_TASK_ADAPTER_ALIAS,
  NestLogTaskAppModule,
  nestLogTaskService,
} from "./fixtures/task-logging-app.module";

jest.setTimeout(120000);

const parseTs = (value: any): number => {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number") return value;
  if (typeof value === "string") {
    for (const format of [
      "dd-MM-yyyy HH:mm:ss:S",
      "dd/MM/yyyy HH:mm:ss:S",
    ]) {
      const parsed = dateFromFormat(value, format).getTime();
      if (!Number.isNaN(parsed)) return parsed;
    }
    return new Date(value).getTime();
  }
  return new Date(value).getTime();
};

const captureConsole = () => {
  const calls: { method: string; text: string }[] = [];
  const spy = (method: string) =>
    jest
      .spyOn(console, method as any)
      .mockImplementation((...args: any[]) => {
        calls.push({ method, text: args.map((a) => String(a)).join(" ") });
      });
  const spies = ["log", "warn", "error", "debug", "trace"].map(spy);
  return {
    calls,
    callsFor: (needle: string) =>
      calls.filter((call) => call.text.includes(needle)),
    restore: () => spies.forEach((s) => s.mockRestore()),
  };
};

const fakeNestLogger = () => ({
  log: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
  debug: jest.fn(),
  verbose: jest.fn(),
  fatal: jest.fn(),
});

describe("for-nest task logging integration", () => {
  let app: INestApplication;
  let service: TaskService<any>;
  let engine: any;

  beforeAll(async () => {
    app = await NestFactory.create(NestLogTaskAppModule, { logger: false });
    await app.init();
    service = nestLogTaskService();
    engine = service.client;
  });

  afterAll(async () => {
    try {
      await app?.close();
    } finally {
      Adapter.unregister(NEST_LOG_TASK_ADAPTER_ALIAS);
      Adapter.unregister("ram");
    }
  });

  it("persists handler this.log/ctx.logger and engine logs once in console, logTail, and LOG events", async () => {
    const consoleCapture = captureConsole();
    const before = new Date();
    try {
      const taskModel = new TaskBuilder()
        .setClassification("nest-log-atomic")
        .setInput({})
        .setMaxAttempts(1)
        .build();
      const { task: pushed, tracker } = await engine.push(taskModel, true);
      await expect(tracker.wait()).resolves.toBe(21);
      const after = new Date();

      const finished = await service.read(pushed.id);
      expect(finished.status).toBe(TaskStatus.SUCCEEDED);
      const tail = finished.logTail ?? [];
      expect(tail.length).toBeGreaterThan(0);

      const byMsg = (msg: string) => tail.filter((e: any) => e.msg === msg);
      const thisEntries = byMsg("nest-this-log");
      const ctxEntries = byMsg("nest-ctx-log");
      const errorEntries = byMsg("nest-error-log");
      expect(thisEntries).toHaveLength(1);
      expect(ctxEntries).toHaveLength(1);
      expect(errorEntries).toHaveLength(1);
      expect(thisEntries[0].level).toBe(LogLevel.info);
      expect(thisEntries[0].meta).toEqual({ from: "this" });
      expect(thisEntries[0].step).toBeUndefined();
      expect(ctxEntries[0].level).toBe(LogLevel.warn);
      expect(ctxEntries[0].meta).toEqual({ from: "ctx" });
      expect(errorEntries[0].meta).toEqual({
        extra: 3,
        error: {
          name: "Error",
          message: "nest-boom",
          stack: expect.any(String),
        },
      });

      for (const entry of [...thisEntries, ...ctxEntries, ...errorEntries]) {
        expect(entry.step).toBeUndefined();
        expect(entry.msg).not.toMatch(
          /INFO|WARN|ERROR|DEBUG|\d{4}-\d{2}-\d{2}/
        );
        const ts = parseTs(entry.ts);
        expect(ts).toBeGreaterThanOrEqual(before.getTime() - 3000);
        expect(ts).toBeLessThanOrEqual(after.getTime() + 3000);
      }

      const engineLogs = tail.filter((e: any) => e.step === undefined);
      expect(
        engineLogs.some(
          (e: any) =>
            typeof e.msg === "string" &&
            e.msg.includes(`task ${pushed.id} success state ${TaskStatus.SUCCEEDED}`)
        )
      ).toBe(true);
      expect(
        engineLogs.filter(
          (e: any) =>
            typeof e.msg === "string" &&
            e.msg.includes("success state")
        )
      ).toHaveLength(1);

      const consoleThis = consoleCapture.callsFor("nest-this-log");
      const consoleCtx = consoleCapture.callsFor("nest-ctx-log");
      const consoleErr = consoleCapture.callsFor("nest-error-log");
      expect(consoleThis).toHaveLength(1);
      expect(consoleCtx).toHaveLength(1);
      expect(consoleErr).toHaveLength(1);
      expect(consoleThis[0].text.split("nest-this-log").length - 1).toBe(1);
      expect(consoleThis[0].text).toMatch(/INFO /);
      expect(consoleCtx[0].text.split("nest-ctx-log").length - 1).toBe(1);
      expect(consoleCtx[0].text).toMatch(/WARN /);
      expect(consoleErr[0].text.split("ERROR ").length - 1).toBe(1);

      const events = await engine.events.select().execute();
      const logPayloads: any[] = [];
      for (const evt of events) {
        if (
          evt.taskId !== pushed.id ||
          evt.classification !== TaskEventType.LOG
        )
          continue;
        const payload: any = evt.payload;
        if (Array.isArray(payload)) logPayloads.push(...payload);
        else if (typeof payload === "string") {
          try {
            logPayloads.push(...(JSON.parse(payload) as any[]));
          } catch {
            // ignore malformed payloads
          }
        }
      }
      expect(logPayloads.length).toBeGreaterThan(0);
      for (const msg of ["nest-this-log", "nest-ctx-log", "nest-error-log"]) {
        const matches = logPayloads.filter((e) => e.msg === msg);
        expect(matches).toHaveLength(1);
        expect(matches[0].step).toBeUndefined();
        expect(matches[0].msg).not.toMatch(
          /INFO|WARN|ERROR|DEBUG|\d{4}-\d{2}-\d{2}/
        );
      }
      expect(
        logPayloads.some(
          (e) =>
            typeof e.msg === "string" &&
            e.msg.includes(`task ${pushed.id} success state`)
        )
      ).toBe(true);
      expect(engine.droppedLogs).toBe(0);
    } finally {
      consoleCapture.restore();
    }
  });
});

describe("for-nest enableLogger decaf bridge", () => {
  const originalFactory = (Logging as any)._factory;
  const originalLevel = Logging.getConfig().level;

  afterEach(() => {
    Logging.setFactory(originalFactory);
    if (Logging.getConfig().level !== originalLevel) {
      Logging.setConfig({ level: originalLevel });
    }
  });

  it("preserves console output and does not wrap decaf loggers when bridgeDecafLogging is omitted", () => {
    const appStub = { useLogger: jest.fn() } as unknown as INestApplication;
    const nestLogger = fakeNestLogger();
    const consoleCapture = captureConsole();
    try {
      const returned = NestBootstraper.initialize(appStub).enableLogger(
        nestLogger as any
      );
      expect(returned).toBe(NestBootstraper);
      expect(appStub.useLogger).toHaveBeenCalledWith(nestLogger);
      expect((Logging as any)._factory).toBe(originalFactory);

      const decaf = Logging.for("BridgeDefault");
      decaf.info("no-bridge-console-line", { a: 1 });
      expect(consoleCapture.callsFor("no-bridge-console-line")).toHaveLength(1);
      expect(nestLogger.log).not.toHaveBeenCalled();
      expect(nestLogger.error).not.toHaveBeenCalled();
    } finally {
      consoleCapture.restore();
    }
  });

  it("routes decaf loggers to the Nest logger once without double formatting and honors level config", () => {
    const appStub = { useLogger: jest.fn() } as unknown as INestApplication;
    const nestLogger = fakeNestLogger();
    const consoleCapture = captureConsole();
    try {
      NestBootstraper.initialize(appStub).enableLogger(nestLogger as any, {
        bridgeDecafLogging: true,
      });
      expect(appStub.useLogger).toHaveBeenCalledWith(nestLogger);
      expect((Logging as any)._factory).not.toBe(originalFactory);
      expect(Logging.getConfig().level).toBe(originalLevel);

      const decaf = Logging.for("BridgeService");
      decaf.info("bridge-info-line", { a: 1 });
      decaf.warn("bridge-warn-line", { w: 2 });
      decaf.error("bridge-error-line", new Error("bridge-boom"), { e: 3 });
      decaf.fatal("bridge-fatal-line", new Error("fatal-boom"));

      expect(nestLogger.log).toHaveBeenCalledTimes(1);
      const infoCall = nestLogger.log.mock.calls[0];
      expect(infoCall[0]).toBe("bridge-info-line");
      expect(infoCall).toContainEqual({ a: 1 });
      expect(infoCall[infoCall.length - 1]).toContain("BridgeService");
      expect(infoCall[0]).not.toMatch(/INFO|WARN|ERROR|\d{4}-\d{2}-\d{2}/);

      expect(nestLogger.warn).toHaveBeenCalledTimes(1);
      expect(nestLogger.warn.mock.calls[0][0]).toBe("bridge-warn-line");

      expect(nestLogger.error).toHaveBeenCalledTimes(1);
      const errorCall = nestLogger.error.mock.calls[0];
      expect(errorCall[0]).toBe("bridge-error-line");
      expect(errorCall[1]).toBeInstanceOf(Error);
      expect((errorCall[1] as Error).message).toBe("bridge-boom");
      expect(errorCall[0]).not.toMatch(/ERROR|\d{4}-\d{2}-\d{2}/);

      expect(nestLogger.fatal).toHaveBeenCalledTimes(1);
      expect(nestLogger.fatal.mock.calls[0][0]).toBe("bridge-fatal-line");

      expect(consoleCapture.callsFor("bridge-info-line")).toHaveLength(0);
      expect(consoleCapture.callsFor("bridge-warn-line")).toHaveLength(0);
      expect(consoleCapture.callsFor("bridge-error-line")).toHaveLength(0);

      const levelLogger = new NestBackedLogger(nestLogger as any, "LevelCtx", {
        level: LogLevel.error,
      });
      levelLogger.info("filtered-by-level");
      levelLogger.debug("filtered-debug");
      levelLogger.error("passed-error");
      expect(nestLogger.log).toHaveBeenCalledTimes(1);
      expect(nestLogger.error).toHaveBeenCalledTimes(2);
      expect(nestLogger.error.mock.calls[1][0]).toBe("passed-error");
    } finally {
      consoleCapture.restore();
    }
  });
});
