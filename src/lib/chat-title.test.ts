import { describe, expect, it } from "vitest";
import { publicChatTitle } from "./chat-title";

describe("publicChatTitle", () => {
  it("drops an environment label from the tenant name", () => {
    expect(publicChatTitle("EA Global Water Staging")).toBe("EA Global Water");
    expect(publicChatTitle("Staging")).toBe("EA Global Water");
  });

  it("keeps an explicit title after the same cleanup", () => {
    expect(publicChatTitle("Staging", "EA Global Water")).toBe("EA Global Water");
  });
});
