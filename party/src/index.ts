import {
  getServerByName,
  routePartykitRequest,
  Server,
  WSMessage,
  type Connection,
} from "partyserver";
import type { RoomErrorCode, Room as RoomState } from "../../src/lib/room/types";
import { generateRoomCode, isRoomCode, RoomCode } from "../../src/lib/room/code";
import {
  createCredentials,
  MemberCredentials,
  type MemberId,
  type MemberToken,
} from "../../src/lib/room/identity";
import {
  createRoom,
  setConnection,
  joinRoom,
  nextExpiryAt,
  expireStale,
  setLocked,
  setRole,
  leaveRoom,
} from "../../src/lib/room/room";
import { ConnectionStatus } from "../../src/lib/room/connection";
import {
  type CreateRoomResponse,
  parseClientMessage,
  type ClientMessage,
  type ErrorCode,
  type ServerMessage,
} from "../../src/lib/room/protocol";
import { hashToken } from "./tokens";
import { can } from "../../src/lib/room/permissions";
import { corsHeaders, preflight } from "./cors";

const MAX_MESSAGE_CHARS = 2_000;
const tokenKey = async (token: MemberToken) => `token:${await hashToken(token)}`;
const MAX_CODE_ATTEMPTS = 5;
const json = (body: unknown, status = 200) => Response.json(body, { status });

export type InitResult =
  | { ok: true; credentials: MemberCredentials }
  | { ok: false; code: "code_taken" | RoomErrorCode; message: string };

export class Room extends Server {
  static options = { hibernate: true };

  room: RoomState | null = null;

  private readonly connecting = new Set<Connection["id"]>();

  async onStart() {
    this.room = (await this.ctx.storage.get<RoomState>("room")) ?? null;
  }

  private send(connection: Connection, message: ServerMessage) {
    connection.send(JSON.stringify(message));
  }

  private sendError(connection: Connection, code: ErrorCode, message: string) {
    this.send(connection, { type: "error", code, message });
  }

  private checkMemberIdOf(connection: Connection): MemberId | null {
    const state = connection.state as { memberId?: MemberId } | null;
    if (!state) return null;
    return state.memberId ?? null;
  }

  private async save(next: RoomState) {
    this.room = next;
    await this.ctx.storage.put("room", next);
  }

  async init(input: {
    roomCode: RoomCode;
    roomName: string;
    hostName: string;
  }): Promise<InitResult> {
    const credentials = createCredentials();
    const hostTokenKey = await tokenKey(credentials.token);

    if (this.room) return { ok: false, code: "code_taken", message: "Room code already in use" };

    const graceMs = Number(this.env.RECONNECT_GRACE_MS) || 30_000;

    const now = Date.now();
    const created = createRoom({
      code: input.roomCode,
      name: input.roomName,
      hostId: credentials.memberId,
      hostName: input.hostName,
      now,
      config: {
        reconnectGraceMs: graceMs,
      },
    });
    if (!created.ok) return { ok: false, code: created.code, message: created.message };

    const pending = setConnection(
      created.room,
      credentials.memberId,
      ConnectionStatus.Reconnecting,
      now,
    );
    if (!pending.ok) return { ok: false, code: pending.code, message: pending.message };

    await this.commit(pending.room, { [hostTokenKey]: credentials.memberId });

    return { ok: true, credentials };
  }

  private async scheduleAlarm(room?: RoomState): Promise<void> {
    if (!room) return;

    const when = nextExpiryAt(room);

    if (when !== null) {
      await this.ctx.storage.setAlarm(when);
    } else {
      await this.ctx.storage.deleteAlarm();
    }
  }

  private async commit(
    next: RoomState,
    extra: Record<string, unknown> = {},
    removeKeys: string[] = [],
  ) {
    this.room = next;

    try {
      const writes: Promise<unknown>[] = [this.ctx.storage.put({ room: next, ...extra })];
      if (removeKeys.length > 0) writes.push(this.ctx.storage.delete(removeKeys));
      await Promise.all(writes);
    } catch (error) {
      this.ctx.abort("storage write failed");
      throw error;
    }
    await this.scheduleAlarm(next);
  }

  onConnect(connection: Connection) {
    if (!this.room) {
      this.sendError(connection, "not_found", "No matching room exists.");
      connection.close(4004, "room not found");
    }
  }

  async onMessage(connection: Connection, raw: WSMessage) {
    if (typeof raw !== "string" || raw.length > MAX_MESSAGE_CHARS) {
      return this.sendError(connection, "invalid_message", "Invalid message.");
    }

    const msg = parseClientMessage(raw);
    if (!msg) {
      return this.sendError(connection, "invalid_message", "Invalid message.");
    }
    if (!this.room) return this.sendError(connection, "not_found", "Couldn't find that room.");

    if (msg.type === "join") return this.handleJoin(connection, msg);

    const memberId = this.checkMemberIdOf(connection);
    const member = memberId ? this.room.members[memberId] : undefined;
    if (!member) return this.sendError(connection, "not_joined", "User hasn't joined.");
    if (!can(member.role, msg.type))
      return this.sendError(connection, "forbidden", "You can't do this action.");

    switch (msg.type) {
      case "leave":
        return this.handleLeave(connection, member.id);
      case "presence":
        return this.handlePresence(connection, member.id, msg);
      case "room:lock":
        return this.handleLock(connection, msg);
      case "member:role":
        return this.handleRole(connection, msg);
    }
  }

  private async handleJoin(connection: Connection, msg: Extract<ClientMessage, { type: "join" }>) {
    if (this.checkMemberIdOf(connection) || this.connecting.has(connection.id)) {
      return this.sendError(connection, "invalid_message", "Already joined this room.");
    }

    this.connecting.add(connection.id);

    try {
      let credentials: MemberCredentials | null = null;

      if (msg.token !== undefined) {
        const memberId = await this.ctx.storage.get<MemberId>(await tokenKey(msg.token));
        if (!memberId)
          return this.sendError(connection, "invalid_token", "No member found with this token.");

        credentials = { memberId, token: msg.token };
      }

      const isResume = credentials !== null;
      credentials ??= createCredentials();
      const newTokenKey = isResume ? null : await tokenKey(credentials.token);

      const room = this.room;
      if (!room) return this.sendError(connection, "not_found", "Cannot find room.");

      const result = joinRoom(room, credentials.memberId, msg.name, Date.now());
      if (!result.ok) return this.sendError(connection, result.code, result.message);

      await this.commit(
        result.room,
        newTokenKey ? { [newTokenKey]: credentials.memberId } : undefined,
      );

      connection.setState({ memberId: credentials.memberId });
      for (const other of this.getConnections()) {
        if (other.id !== connection.id && this.checkMemberIdOf(other) === credentials.memberId) {
          other.close(4001, "replaced by a newer connection");
        }
      }

      this.send(connection, { type: "joined", credentials, room: result.room });
      this.broadcast(JSON.stringify({ type: "state", room: result.room } satisfies ServerMessage), [
        connection.id,
      ]);
    } finally {
      this.connecting.delete(connection.id);
    }
  }

  private async handlePresence(
    connection: Connection,
    memberId: MemberId,
    msg: Extract<ClientMessage, { type: "presence" }>,
  ) {
    const room = this.room;
    if (!room) return this.sendError(connection, "not_found", "Cannot find room.");

    const result = setConnection(room, memberId, msg.status, Date.now());
    if (!result.ok) return this.sendError(connection, result.code, result.message);
    const next = result.room;

    await this.commit(next);
    this.broadcast(JSON.stringify({ type: "state", room: next } satisfies ServerMessage));
  }

  private async handleLock(
    connection: Connection,
    msg: Extract<ClientMessage, { type: "room:lock" }>,
  ) {
    const room = this.room;
    if (!room) return this.sendError(connection, "not_found", "Cannot find room.");

    const result = setLocked(room, !msg.joinable);
    if (!result.ok) return this.sendError(connection, result.code, result.message);

    const next = result.room;

    await this.commit(next);
    this.broadcast(JSON.stringify({ type: "state", room: next } satisfies ServerMessage));
  }

  private async handleRole(
    connection: Connection,
    msg: Extract<ClientMessage, { type: "member:role" }>,
  ) {
    const room = this.room;
    if (!room) return this.sendError(connection, "not_found", "Cannot find room.");

    const result = setRole(room, msg.memberId, msg.role);
    if (!result.ok) return this.sendError(connection, result.code, result.message);

    const next = result.room;

    await this.commit(next);
    this.broadcast(JSON.stringify({ type: "state", room: next } satisfies ServerMessage));
  }

  private async handleLeave(connection: Connection, memberId: MemberId) {
    const tokens = await this.ctx.storage.list<MemberId>({ prefix: "token:" });
    const tokenKeys = [...tokens].filter(([, id]) => id === memberId).map(([key]) => key);

    const room = this.room;
    if (!room) return this.sendError(connection, "not_found", "Cannot find room.");

    const result = leaveRoom(room, memberId, Date.now());
    if (!result.ok) return this.sendError(connection, result.code, result.message);
    const next = result.room;

    // Host left under the "close" policy
    if (next.closed) return this.closeAndWipe(next);

    await this.commit(next, {}, tokenKeys);

    // Clear each socket's member id first, so onClose ignores it
    for (const other of this.getConnections()) {
      if (this.checkMemberIdOf(other) !== memberId) continue;
      other.setState(null);
      other.close(4002, "Left the room");
    }

    this.broadcast(JSON.stringify({ type: "state", room: next } satisfies ServerMessage));
  }

  async onClose(connection: Connection) {
    const id = this.checkMemberIdOf(connection);
    const room = this.room;
    if (!id || !room || room.closed) return;

    for (const other of this.getConnections()) {
      if (other.id !== connection.id && this.checkMemberIdOf(other) === id) return;
    }

    const result = setConnection(room, id, ConnectionStatus.Reconnecting, Date.now());
    if (!result.ok) return console.error(result.message);

    await this.commit(result.room);
    this.broadcast(JSON.stringify({ type: "state", room: result.room } satisfies ServerMessage));
  }

  async onAlarm() {
    const room = this.room;
    if (!room || room.closed) return;

    const next = expireStale(room, Date.now());
    if (next === room) return this.scheduleAlarm(room);
    if (next.closed) return this.closeAndWipe(next);

    const expired = new Set<MemberId>(
      (Object.keys(next.members) as MemberId[]).filter(
        (id) =>
          room.members[id]?.connected !== ConnectionStatus.Disconnected &&
          next.members[id]?.connected === ConnectionStatus.Disconnected,
      ),
    );

    const tokens = await this.ctx.storage.list<MemberId>({ prefix: "token:" });
    const staleKeys = [...tokens].filter(([, id]) => expired.has(id)).map(([key]) => key);

    await this.commit(next, undefined, staleKeys);
    this.broadcast(JSON.stringify({ type: "state", room: next } satisfies ServerMessage));
  }

  private async closeAndWipe(next: RoomState) {
    this.broadcast(JSON.stringify({ type: "state", room: next } satisfies ServerMessage));
    this.room = null; // before closing sockets, so each onClose hits its guard and returns

    for (const socket of this.getConnections()) {
      socket.close(1000, "Room closed");
    }

    try {
      await this.ctx.storage.deleteAll();
      await this.ctx.storage.deleteAlarm();
    } catch (error) {
      this.ctx.abort("failed to clear closed room");
      throw error;
    }
  }
}

async function handleCreateRoom(request: Request, env: Env): Promise<Response> {
  const body = (await request.json().catch(() => null)) as {
    roomName?: unknown;
    hostName?: unknown;
  } | null;
  if (typeof body?.roomName !== "string" || typeof body?.hostName !== "string") {
    return json({ error: "invalid_request" }, 400);
  }

  for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt++) {
    const code = generateRoomCode();
    const stub = await getServerByName(env.Room, code);
    const result = await stub.init({
      roomCode: code,
      roomName: body.roomName,
      hostName: body.hostName,
    });

    if (result.ok)
      return json({ code, credentials: result.credentials } satisfies CreateRoomResponse, 201);
    if (result.code !== "code_taken")
      return json({ error: result.code, message: result.message }, 400);
  }

  return json({ error: "no_free_code" }, 503);
}

export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/rooms") {
      if (request.method === "OPTIONS") return preflight(env.ALLOWED_ORIGIN);

      if (request.method === "POST") {
        const result = await handleCreateRoom(request, env);
        const response = new Response(result.body, result);
        for (const [name, value] of Object.entries(corsHeaders(env.ALLOWED_ORIGIN))) {
          response.headers.set(name, value);
        }
        return response;
      }
    }

    return (
      (await routePartykitRequest(request, env, {
        onBeforeConnect: (_req, lobby) =>
          isRoomCode(lobby.name) ? undefined : new Response("Bad Room Code", { status: 400 }),
      })) ?? new Response("Not Found", { status: 404 })
    );
  },
} satisfies ExportedHandler<Env>;
