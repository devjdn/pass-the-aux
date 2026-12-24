import { afterEach, describe, expect, test } from "vitest";
import { closeAllSockets, createTestRoom, getAlarm } from "./helpers";

afterEach(closeAllSockets);

describe("Alarm for a new room", () => {
  test("Schedules a join deadline for the pending host", async () => {
    const { code } = await createTestRoom();

    expect(await getAlarm(code)).toBeGreaterThan(Date.now());
  });
});
