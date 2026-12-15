import { Router } from "express";
import type { Database } from "./_shared.js";
import { registerGrowthRoutes } from "./health/growth.js";
import { registerMilestoneRoutes } from "./health/milestones.js";
import { registerSummaryRoutes } from "./health/summary.js";
import { registerVaccineRoutes } from "./health/vaccines.js";

export function createHealthRouter(database: Database) {
  const router = Router();
  registerSummaryRoutes(router, database);
  registerGrowthRoutes(router, database);
  registerVaccineRoutes(router, database);
  registerMilestoneRoutes(router, database);
  return router;
}
