import { Request, Response } from "express";
import { checkDatabaseHealth } from "../db/pool";

/**
 * GET /health
 * Verifies that the API process is running and can reach PostgreSQL.
 */
export async function getHealth(_req: Request, res: Response): Promise<void> {
  const dbConnected = await checkDatabaseHealth();

  if (!dbConnected) {
    res.status(503).json({
      status: "degraded",
      database: "disconnected",
      timestamp: new Date().toISOString(),
    });
    return;
  }

  res.status(200).json({
    status: "ok",
    database: "connected",
    timestamp: new Date().toISOString(),
  });
}
