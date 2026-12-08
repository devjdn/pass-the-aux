import { afterEach, describe, expect, test } from "vitest";
import { generateRoomCode } from "../../src/lib/room/code";
import { closeAllSockets, connect, createTestRoom } from "./helpers";

afterEach(closeAllSockets);

describe("Connecting to a room", () => {
  test("Closes with 4004 when the room does not exist", async () => {
    const socket = await connect(generateRoomCode());

    expect(await socket.expectNext("error")).toMatchObject({ code: "not_found" });
    expect((await socket.closed).code).toBe(4004);
  });
});

describe("Joining a room", () => {
  test("Lets a guest join and returns their credentials", async () => {
    const { code } = await createTestRoom();
    const socket = await connect(code);
    socket.send({ type: "join", name: "Guest" });

    const joined = await socket.expectNext("joined");
    expect(joined.credentials.memberId).toBeTruthy();
    expect(joined.credentials.token).toBeTruthy();
    expect(joined.room.code).toBe(code);
    expect(Object.keys(joined.room.members)).toHaveLength(2);
  });
});
