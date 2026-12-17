import cors from "cors";
import express from "express";
import healthRoutes from "./routes/health.routes";

export function createApp() {
  const app = express();

  app.use(cors());
  app.use(express.json());

  app.use("/", healthRoutes);

  return app;
}
