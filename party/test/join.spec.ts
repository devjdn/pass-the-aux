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

test("Rejects an unknown token", async () => {
  const { code } = await createTestRoom();
  const socket = await connect(code);
  socket.send({ type: "join", name: "Guest", token: "not-a-real-token" });

  expect(await socket.expectNext("error")).toMatchObject({ code: "invalid_token" });
});

test("Rejects a second join on the same socket", async () => {
  const { code } = await createTestRoom();
  const socket = await connect(code);
  socket.send({ type: "join", name: "Guest" });
  socket.send({ type: "join", name: "Guest" });

  // Order isn't guaranteed: the rejection is immediate, the join waits on storage
  const types = [(await socket.next()).type, (await socket.next()).type].sort();
  expect(types).toEqual(["error", "joined"]);
});
