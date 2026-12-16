import type { Prisma } from "@prisma/client";
import type { SessionUser } from "@/lib/auth";

/** Prisma filter for leads: agents only reach the leads they own. */
export function leadScope(session: Pick<SessionUser, "id" | "role">) {
  return session.role === "AGENT" ? { ownerUserId: session.id } : {};
}

/** A lead that gets an agent moves from "New lead" or "Unassigned" to "Assigned". Later stages, and tenants without an "Assigned" stage, are left alone. */
export async function moveToAssignedStage(db: Prisma.TransactionClient, tenantId: string, where: { id: string } | { contactId: string }) {
  const assigned = await db.pipelineStage.findUnique({ where: { tenantId_key: { tenantId, key: "assigned" } }, select: { id: true } });
  if (!assigned) return;
  await db.lead.updateMany({ where: { tenantId, ...where, stage: { is: { key: { in: ["new_lead", "unassigned"] } } } }, data: { stageId: assigned.id } });
}
