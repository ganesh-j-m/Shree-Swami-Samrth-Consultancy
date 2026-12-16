
import { env } from "./config/env";
import { createApp } from "./app";
import { prisma } from "./lib/prisma";
import { startScheduler } from "./services/alerts";

const app = createApp();

let isShuttingDown = false;
let shutdownTimer: NodeJS.Timeout | null = null;

async function startServer() {
  try {
    // Verify database connectivity before accepting requests.
    await prisma.$queryRaw`SELECT 1`;

    const server = app.listen(env.PORT, () => {
      console.log(
        `API listening on http://localhost:${env.PORT} (env=${env.NODE_ENV})`
      );

      console.log(
        `Payments=${env.PAYMENT_MODE}, Storage=${env.STORAGE_DRIVER}`
      );

      if (env.PAYMENT_MODE === "mock") {
        console.warn(
          "WARNING: PAYMENT_MODE=mock — never use this in production."
        );
      }
    });

    server.on("error", async (error: NodeJS.ErrnoException) => {
      console.error("Server error:", error);

      if (error.code === "EADDRINUSE") {
        console.error(`Port ${env.PORT} is already in use.`);
      }

      await prisma.$disconnect();
      process.exit(1);
    });

    const schedulerTimer = env.ENABLE_SCHEDULER
      ? startScheduler()
      : null;

    async function shutdown(signal: string) {
      if (isShuttingDown) return;

      isShuttingDown = true;

      console.log(`${signal} received. Graceful shutdown started.`);

      if (schedulerTimer) {
        clearInterval(schedulerTimer);
      }

      shutdownTimer = setTimeout(() => {
        console.error("Graceful shutdown timed out.");
        process.exit(1);
      }, 10000);

      shutdownTimer.unref();

      server.close(async (error) => {
        if (error) {
          console.error("Error closing HTTP server:", error);
          process.exitCode = 1;
        }

        try {
          await prisma.$disconnect();
          console.log("Database disconnected successfully.");
        } catch (disconnectError) {
          console.error("Database disconnect failed:", disconnectError);
          process.exitCode = 1;
        } finally {
          if (shutdownTimer) {
            clearTimeout(shutdownTimer);
          }

          process.exit();
        }
      });
    }

    process.on("SIGTERM", () => {
      void shutdown("SIGTERM");
    });

    process.on("SIGINT", () => {
      void shutdown("SIGINT");
    });
  } catch (error) {
    console.error("Failed to start API server:", error);

    await prisma.$disconnect().catch((disconnectError) => {
      console.error("Database disconnect failed:", disconnectError);
    });

    process.exit(1);
  }
}

void startServer();
