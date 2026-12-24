import { afterEach, describe, expect, test, vi } from "vitest";
import { closeAllSockets, connect, createTestRoom } from "./helpers";

afterEach(closeAllSockets);

async function setUp() {
  const { code, credentials } = await createTestRoom();

  const host = await connect(code);
  host.send({ type: "join", name: "Host", token: credentials.token });
  await host.expectNext("joined");

  const guest = await connect(code);
  guest.send({ type: "join", name: "Guest" });
  const joined = await guest.expectNext("joined");

  return { code, host, guest, guestCredentials: joined.credentials };
}

describe("Leaving a room", () => {
  test("Disconnects a guest and revokes their token", async () => {
    const { code, host, guest, guestCredentials } = await setUp();
    guest.send({ type: "leave" });

    expect((await guest.closed).code).toBe(4002);
    await vi.waitFor(async () => {
      expect(await host.next()).toMatchObject({
        type: "state",
        room: { members: { [guestCredentials.memberId]: { connected: "disconnected" } } },
      });
    });

    const returning = await connect(code);
    returning.send({ type: "join", name: "Guest", token: guestCredentials.token });
    expect(await returning.expectNext("error")).toMatchObject({ code: "invalid_token" });
  });

  test("Closes the room when the host leaves", async () => {
    const { host, guest } = await setUp();
    host.send({ type: "leave" });

    expect((await guest.closed).code).toBe(1000);
  });
});
