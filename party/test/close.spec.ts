import { afterEach, describe, expect, test } from "vitest";
import type { Room } from "../../src/lib/room/types";
import type { MemberId } from "../../src/lib/room/identity";
import { ConnectionStatus } from "../../src/lib/room/connection";
import { closeAllSockets, connect, createTestRoom, getAlarm } from "./helpers";

afterEach(closeAllSockets);

const statusOf = (room: Room, memberId: MemberId) => room.members[memberId].connected;

async function joinGuest(code: Parameters<typeof connect>[0], name: string, token?: string) {
  const socket = await connect(code);
  socket.send({ type: "join", name, ...(token ? { token } : {}) });
  const joined = await socket.expectNext("joined");
  return { socket, ...joined.credentials };
}

describe("Closing a socket", () => {
  test("Marks a guest as reconnecting and tells everyone else", async () => {
    const { code } = await createTestRoom();
    const guest = await joinGuest(code, "Guest");
    const observer = await joinGuest(code, "Observer");

    guest.socket.close();

    const update = await observer.socket.expectNext("state");
    expect(statusOf(update.room, guest.memberId)).toBe(ConnectionStatus.Reconnecting);
    expect(statusOf(update.room, observer.memberId)).toBe(ConnectionStatus.Connected);
  });

  test("Marks the host as reconnecting too", async () => {
    const created = await createTestRoom();
    const { code } = created;
    const host = await joinGuest(code, "Host", created.credentials.token);
    const observer = await joinGuest(code, "Observer");

    host.socket.close();

    const update = await observer.socket.expectNext("state");
    expect(statusOf(update.room, host.memberId)).toBe(ConnectionStatus.Reconnecting);
  });

  test("Ignores a socket that never joined", async () => {
    const { code } = await createTestRoom();
    const observer = await joinGuest(code, "Observer");

    const lurker = await connect(code);
    lurker.close();
    await lurker.closed;

    // The first state observer sees should come from Late joining, not from the lurker leaving
    await joinGuest(code, "Late");
    const update = await observer.socket.expectNext("state");
    expect(Object.keys(update.room.members)).toHaveLength(3);
  });

  test("Leaves a member connected when a newer connection replaced the socket", async () => {
    const { code } = await createTestRoom();
    const guest = await joinGuest(code, "Guest");
    const observer = await joinGuest(code, "Observer");

    await joinGuest(code, "Guest", guest.token);
    expect((await guest.socket.closed).code).toBe(4001);

    const update = await observer.socket.expectNext("state");
    expect(statusOf(update.room, guest.memberId)).toBe(ConnectionStatus.Connected);
  });
});

describe("Alarm scheduling", () => {
  test("Schedules an alarm when a member becomes reconnecting", async () => {
    const created = await createTestRoom();
    const { code } = created;
    await joinGuest(code, "Host", created.credentials.token);
    const guest = await joinGuest(code, "Guest");
    const observer = await joinGuest(code, "Observer");
    expect(await getAlarm(code)).toBeNull();

    guest.socket.close();
    await observer.socket.expectNext("state");

    expect(await getAlarm(code)).toBeGreaterThan(Date.now());
  });

  test("Clears the alarm once everyone is connected again", async () => {
    const created = await createTestRoom();
    const { code } = created;
    await joinGuest(code, "Host", created.credentials.token);
    const guest = await joinGuest(code, "Guest");
    const observer = await joinGuest(code, "Observer");

    guest.socket.close();
    await observer.socket.expectNext("state");
    expect(await getAlarm(code)).not.toBeNull();

    await joinGuest(code, "Guest", guest.token);

    expect(await getAlarm(code)).toBeNull();
  });
});
