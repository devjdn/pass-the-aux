import { afterEach, describe, expect, test, vi } from "vitest";
import { closeAllSockets, connect, createTestRoom } from "./helpers";

afterEach(closeAllSockets);

describe("Locking a room", () => {
  test("Refuses new guests but lets existing members resume", async () => {
    const { code, credentials } = await createTestRoom();

    const host = await connect(code);
    host.send({ type: "join", name: "Host", token: credentials.token });
    await host.expectNext("joined");

    const guest = await connect(code);
    guest.send({ type: "join", name: "Guest" });
    const joined = await guest.expectNext("joined");

    host.send({ type: "room:lock", joinable: false });
    await vi.waitFor(async () => {
      expect(await guest.next()).toMatchObject({ type: "state", room: { joinable: false } });
    });

    const stranger = await connect(code);
    stranger.send({ type: "join", name: "Stranger" });
    expect(await stranger.expectNext("error")).toMatchObject({ code: "room_locked" });

    const resumed = await connect(code);
    resumed.send({ type: "join", name: "Guest", token: joined.credentials.token });
    await resumed.expectNext("joined");
  });
});
