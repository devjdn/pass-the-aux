import { afterEach, describe, expect, test, vi } from "vitest";
import { closeAllSockets, connect, createTestRoom } from "./helpers";

afterEach(closeAllSockets);

describe("Member roles", () => {
  test("Lets only the host change a role", async () => {
    const { code, credentials } = await createTestRoom();

    const host = await connect(code);
    host.send({ type: "join", name: "Host", token: credentials.token });
    await host.expectNext("joined");

    const guest = await connect(code);
    guest.send({ type: "join", name: "Guest" });
    const joined = await guest.expectNext("joined");
    const guestId = joined.credentials.memberId;

    guest.send({ type: "member:role", memberId: guestId, role: "dj" });
    expect(await guest.expectNext("error")).toMatchObject({ code: "forbidden" });

    host.send({ type: "member:role", memberId: guestId, role: "dj" });
    await vi.waitFor(async () => {
      expect(await guest.next()).toMatchObject({
        type: "state",
        room: { members: { [guestId]: { role: "dj" } } },
      });
    });
  });
});
