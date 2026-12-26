import "./install-for-nest";
import "../src/overrides";

import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { NestFactory, ModuleRef } from "@nestjs/core";
import { DecafExceptionFilter, DecafModule } from "../src/index";
import { RamTransformer } from "@decaf-ts/for-http/server";
// @ts-expect-error path
import { RamAdapter } from "@decaf-ts/core/ram";

export async function getApp() {
  const config = new DocumentBuilder()
    .setTitle("Cats example")
    .setDescription("The cats API description")
    .setVersion("1.0")
    .addTag("cats")
    .build();
  const app = await NestFactory.create(
    DecafModule.forRootAsync({
      conf: [[RamAdapter, {}, new RamTransformer()]],
      autoControllers: true,
      autoServices: false,
    })
  );
  const documentFactory = () => SwaggerModule.createDocument(app, config);
  SwaggerModule.setup("api", app, documentFactory);

  app.useGlobalFilters(
    new DecafExceptionFilter(app.get(ModuleRef, { strict: false }))
  );
  await app.init();
  return app;
}
