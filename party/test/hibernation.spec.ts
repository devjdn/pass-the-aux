import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { RoomCode } from "../../src/lib/room/code";
import { closeAllSockets, connect, createTestRoom, GRACE_MS, runAlarm, sleep } from "./helpers";

afterEach(closeAllSockets);

const roomStub = (code: RoomCode) => env.Room.get(env.Room.idFromName(code));

describe("Surviving hibernation", () => {
  test("Restores the room and member ids after eviction", async () => {
    const { code, credentials } = await createTestRoom();
    const hostId = credentials.memberId;

    const guest = await connect(code);
    guest.send({ type: "join", name: "Guest" });
    const { room } = await guest.expectNext("joined");
    // The host hasn't connected yet, so this is the reconnecting status
    const awayStatus = room.members[hostId].connected;

    const host = await connect(code);
    host.send({ type: "join", name: "Host", token: credentials.token });
    await host.expectNext("joined");

    await evictDurableObject(roomStub(code));
    host.close();

    // Skips earlier broadcasts until the one caused by the close arrives
    await vi.waitFor(async () => {
      const message = await guest.next();
      expect(message).toMatchObject({
        type: "state",
        room: { members: { [hostId]: { connected: awayStatus } } },
      });
    });
  });

  test("Still closes an abandoned room after eviction", async () => {
    const { code } = await createTestRoom();
    const guest = await connect(code);
    guest.send({ type: "join", name: "Guest" });
    await guest.expectNext("joined");

    await evictDurableObject(roomStub(code));
    await sleep(GRACE_MS + 20);
    await runAlarm(code);

    expect((await guest.closed).code).toBe(1000);
    const stored = await runInDurableObject(roomStub(code), (_instance, state) =>
      state.storage.list(),
    );
    expect(stored.size).toBe(0);
  });
});
