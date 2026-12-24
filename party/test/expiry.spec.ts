import { afterEach, describe, expect, test } from "vitest";
import { GRACE_MS, closeAllSockets, connect, createTestRoom, runAlarm, sleep } from "./helpers";

afterEach(closeAllSockets);

async function joinMember(code: Parameters<typeof connect>[0], name: string, token?: string) {
  const socket = await connect(code);
  socket.send({ type: "join", name, ...(token ? { token } : {}) });
  const joined = await socket.expectNext("joined");
  return { socket, ...joined.credentials };
}

describe("Expiry", () => {
  test("An expired guest loses their token", async () => {
    const created = await createTestRoom();
    const { code } = created;
    await joinMember(code, "Host", created.credentials.token);
    const guest = await joinMember(code, "Guest");

    guest.socket.close();
    await sleep(GRACE_MS + 100);
    await runAlarm(code);

    const retry = await connect(code);
    retry.send({ type: "join", name: "Guest", token: guest.token });
    expect(await retry.expectNext("error")).toMatchObject({ code: "invalid_token" });
  });

  test("An expired host closes the room and wipes it", async () => {
    const { code } = await createTestRoom(); // the host never joins
    const guest = await joinMember(code, "Guest");

    await sleep(GRACE_MS + 100);
    await runAlarm(code);

    expect((await guest.socket.closed).code).toBe(1000);

    const again = await connect(code);
    expect(await again.expectNext("error")).toMatchObject({ code: "not_found" });
    expect((await again.closed).code).toBe(4004);
  });
});
