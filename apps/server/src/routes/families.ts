import { Router } from "express";
import type { Database } from "./_shared.js";
import { registerChildrenRoutes } from "./families/children.js";
import { registerFamilyCrudRoutes } from "./families/familyCrud.js";
import { registerInviteRoutes } from "./families/invites.js";
import { registerMemberRoutes } from "./families/members.js";

export function createFamilyRouter(database: Database) {
  const router = Router();
  registerFamilyCrudRoutes(router, database);
  registerMemberRoutes(router, database);
  registerInviteRoutes(router, database);
  registerChildrenRoutes(router, database);
  return router;
}
