import { afterEach, describe, expect, test, vi } from "vitest";
import { closeAllSockets, connect, createTestRoom } from "./helpers";

afterEach(closeAllSockets);

describe("Presence", () => {
  test("Shows others when a member goes away and comes back", async () => {
    const { code } = await createTestRoom();

    const observer = await connect(code);
    observer.send({ type: "join", name: "Observer" });
    await observer.expectNext("joined");

    const guest = await connect(code);
    guest.send({ type: "join", name: "Guest" });
    const { credentials } = await guest.expectNext("joined");

    for (const status of ["away", "connected"]) {
      guest.send({ type: "presence", status });

      // Skips earlier broadcasts until this change arrives
      await vi.waitFor(async () => {
        expect(await observer.next()).toMatchObject({
          type: "state",
          room: { members: { [credentials.memberId]: { connected: status } } },
        });
      });
    }
  });
});
