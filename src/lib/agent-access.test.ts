import { describe, expect, it } from "vitest";
import { leadScope } from "@/lib/lead-access";
import { toDateTimeInput } from "@/lib/utils";

describe("leadScope", () => {
  it("limits agents to the leads they own", () => {
    expect(leadScope({ id: "u1", role: "AGENT" })).toEqual({ ownerUserId: "u1" });
  });
  it("leaves owners and admins unrestricted", () => {
    expect(leadScope({ id: "u1", role: "ADMIN" })).toEqual({});
    expect(leadScope({ id: "u1", role: "OWNER" })).toEqual({});
  });
});

describe("toDateTimeInput", () => {
  it("survives being edited and saved without moving the event", () => {
    const iso = "2026-12-16T11:30:00.000Z";
    expect(new Date(toDateTimeInput(iso)).toISOString()).toBe(iso);
    expect(toDateTimeInput(null)).toBe("");
  });
});
