import cors from "cors";
import express, { NextFunction, Request, Response } from "express";
import multer from "multer";
import { env } from "./config/env";
import documentsRoutes from "./routes/documents.routes";
import healthRoutes from "./routes/health.routes";
import questionsRoutes from "./routes/questions.routes";
import { HttpError } from "./services/document.service";

export function createApp() {
  const app = express();

  app.use(cors());
  app.use(express.json());

  app.use("/", healthRoutes);
  app.use("/api/documents", documentsRoutes);
  app.use("/api/questions", questionsRoutes);

  // Centralized error handler so Multer & validation errors return clean JSON
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        res.status(413).json({
          error: `File exceeds maximum allowed size of ${env.MAX_FILE_SIZE_BYTES} bytes.`,
        });
        return;
      }
      res.status(400).json({ error: err.message });
      return;
    }

    if (err instanceof HttpError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }

    if (err instanceof SyntaxError && "status" in err && (err as { status?: number }).status === 400) {
      res.status(400).json({ error: "Invalid JSON payload." });
      return;
    }

    console.error("Unhandled API error:", err);
    res.status(500).json({ error: "Internal server error." });
  });

  return app;
}
