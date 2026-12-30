import express from "express"
import {
  copilotChat,
  copilotChatStream,
  listSessions,
  createSession,
  getSession,
  renameSession,
  deleteSession,
  getExpenses,
  addExpense,
  deleteExpense,
  travelAgentTurn,
  travelAgentApply,
  travelAgentCancel,
} from "../controllers/copilotController.js"
import { protect } from "../middlewares/authMiddleware.js"
import { requirePermission } from "../middlewares/rbac.js"
import { PERMISSIONS } from "../constants/rbac.js"
import { aiOptimizeRateLimiter, aiRateLimiter } from "../middlewares/rateLimiter.js"
import { requirePlanLimit, trackAiUsageOnSuccess } from "../middlewares/tenant.js"
import { copilotRequestSkipsAiMeter } from "../services/copilot/copilotTravelActions.js"
import { devAiQuotaBypassEnabled } from "../config/devAiQuota.js"

const router = express.Router()
const canAi = requirePermission(PERMISSIONS.AI_USE)
const canExpenses = requirePermission(PERMISSIONS.EXPENSES_MANAGE)

export function meterCopilotAi(req, res, next) {
  if (copilotRequestSkipsAiMeter(req.body) || devAiQuotaBypassEnabled(process.env, req.hostname)) {
    req.skipAiUsage = true
    return next()
  }
  return requirePlanLimit("aiRequests")(req, res, next)
}

const aiGuard = [protect, canAi, meterCopilotAi, trackAiUsageOnSuccess, aiRateLimiter]

router.post("/", ...aiGuard, copilotChat)
router.post("/stream", ...aiGuard, copilotChatStream)
router.post("/agent", ...aiGuard, travelAgentTurn)
router.post("/agent/apply", ...aiGuard, aiOptimizeRateLimiter, travelAgentApply)
router.post("/agent/cancel", ...aiGuard, travelAgentCancel)

router.get("/sessions", protect, canAi, listSessions)
router.post("/sessions", protect, canAi, createSession)
router.get("/sessions/:id", protect, canAi, getSession)
router.patch("/sessions/:id", protect, canAi, renameSession)
router.delete("/sessions/:id", protect, canAi, deleteSession)

router.get("/expenses/:itineraryId", protect, canExpenses, getExpenses)
router.post("/expenses/:itineraryId", protect, canExpenses, addExpense)
router.delete("/expenses/:itineraryId/:expenseId", protect, canExpenses, deleteExpense)

export default router
