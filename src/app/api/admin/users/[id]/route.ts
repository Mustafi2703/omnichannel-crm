import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { hashPassword, requireRole } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { fromApiError, idSchema } from "@/lib/api";

type Context = { params: Promise<{ id: string }> };

const updateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  role: z.enum(["OWNER", "ADMIN", "AGENT"]).optional(),
  isActive: z.boolean().optional(),
  password: z.string().min(12).max(128).optional(),
});

export async function PATCH(req: Request, ctx: Context) {
  try {
    const session = await requireRole("OWNER", "ADMIN");
    const id = idSchema.parse((await ctx.params).id);
    const input = updateSchema.parse(await req.json());
    const user = await prisma.user.findFirst({ where: { id, tenantId: session.tenantId } });
    if (!user) return NextResponse.json({ error: { code: "NOT_FOUND", message: "User not found" } }, { status: 404 });
    if (id === session.id && input.isActive === false) {
      return NextResponse.json({ error: { code: "VALIDATION_ERROR", message: "You cannot deactivate yourself" } }, { status: 400 });
    }
    if (id === session.id && input.password) {
      return NextResponse.json({ error: { code: "VALIDATION_ERROR", message: "Change your own password from the account page" } }, { status: 400 });
    }
    if (session.role !== "OWNER" && (input.role === "OWNER" || user.role === "OWNER")) {
      return NextResponse.json({ error: { code: "FORBIDDEN", message: "Only the owner can manage owners" } }, { status: 403 });
    }
    const updated = await prisma.user.update({
      where: { id },
      data: {
        ...(input.name ? { name: input.name } : {}),
        ...(input.role ? { role: input.role } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(input.password
          ? { passwordHash: await hashPassword(input.password), mustChangePassword: true, passwordChangedAt: new Date() }
          : {}),
      },
      select: { id: true, email: true, name: true, role: true, isActive: true, mustChangePassword: true },
    });
    await audit({
      tenantId: session.tenantId,
      actorUserId: session.id,
      action: input.password ? "password_reset" : "update",
      entityType: "user",
      entityId: id,
      before: { role: user.role, isActive: user.isActive },
      after: { role: updated.role, isActive: updated.isActive, passwordReset: Boolean(input.password) },
    });
    return NextResponse.json({ user: updated });
  } catch (error) {
    return fromApiError(error);
  }
}
