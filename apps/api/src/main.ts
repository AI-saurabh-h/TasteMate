import "reflect-metadata";
import { Logger } from "@nestjs/common";
import type { NextFunction, Request, Response } from "express";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";

async function bootstrap(): Promise<void> {
  const port = Number(process.env.PORT ?? "3001");
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535");
  }

  const app = await NestFactory.create(AppModule);
  const log = new Logger("Http");
  app.use((req: Request, res: Response, next: NextFunction) => {
    const started = performance.now();
    res.on("finish", () => {
      if (req.path === "/health") return;
      log.log(
        JSON.stringify({
          event: "http_request_completed",
          method: req.method,
          status: res.statusCode,
          durationMs: Math.round(performance.now() - started),
        }),
      );
    });
    next();
  });
  app.enableShutdownHooks();
  await app.listen(port, process.env.API_BIND_HOST ?? "0.0.0.0");
}

void bootstrap().catch((error: unknown) => {
  Logger.error(
    error instanceof Error ? error.name : "StartupError",
    "Bootstrap",
  );
  process.exitCode = 1;
});
