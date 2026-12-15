import { Router } from "express";
import type { Database as Db } from "./_shared.js";
import { registerEntryRoutes } from "./logs/entries.js";
import { registerFoodRoutes } from "./logs/foods.js";
import { registerTimerRoutes } from "./logs/timers.js";

export function createLogRouter(db: Db) {
  const router = Router();
  registerEntryRoutes(router, db);
  registerTimerRoutes(router, db);
  registerFoodRoutes(router, db);
  return router;
}
