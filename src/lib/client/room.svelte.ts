import type { MemberId, MemberToken } from "#lib/room/identity.ts";
import type { ClientMessage, ErrorCode, ServerMessage } from "#lib/room/protocol.ts";
import type { Room } from "#lib/room/types.ts";
import PartySocket from "partysocket";

type Session = { name: string; token?: MemberToken };
type Status = "connecting" | "needs_name" | "joined" | "replaced" | "not_found" | "closed" | "left";

const key = (code: string) => `pta:${code}`;

export function saveSession(code: string, session: Session) {
  localStorage.setItem(key(code), JSON.stringify(session));
}

function loadSession(code: string): Session | null {
  try {
    return JSON.parse(localStorage.getItem(key(code)) ?? "null");
  } catch {
    return null;
  }
}

export class RoomClient {
  status = $state<Status>("connecting");
  room = $state.raw<Room | null>(null);
  memberId = $state<MemberId | null>(null);
  error = $state<ErrorCode | null>(null);

  #code: string;
  #socket: PartySocket;
  #session: Session | null;
  #disposed = false;

  constructor(host: string, code: string) {
    this.#code = code;
    this.#session = loadSession(code);
    this.#socket = new PartySocket({ host, party: "room", room: code });

    this.#socket.addEventListener("open", () => this.#sendJoin());
    this.#socket.addEventListener("message", (e) => this.#receive(JSON.parse(e.data)));
    this.#socket.addEventListener("close", (e) => this.#closed(e.code));
  }

  join(name: string) {
    this.#session = { name };
    this.error = null;
    if (this.#socket.readyState === WebSocket.OPEN) this.#sendJoin();
  }

  leave() {
    this.#send({ type: "leave" });
    localStorage.removeItem(key(this.#code));
    this.status = "left";
    this.dispose();
  }

  dispose() {
    this.#disposed = true;
    this.#socket.close();
  }

  #sendJoin() {
    if (!this.#session) {
      this.status = "needs_name";
      return;
    }
    this.#send({ type: "join", ...this.#session });
  }

  #send(message: ClientMessage) {
    // PartySocket queues while offline, which would send messages before the join
    if (this.#socket.readyState === WebSocket.OPEN) this.#socket.send(JSON.stringify(message));
  }

  #receive(message: ServerMessage) {
    switch (message.type) {
      case "joined":
        this.#session = {
          name: this.#session!.name,
          token: message.credentials.token,
        };
        saveSession(this.#code, this.#session);
        this.memberId = message.credentials.memberId;
        this.room = message.room;
        this.status = "joined";
        this.error = null;
        break;
      case "state":
        this.room = message.room;
        break;
      case "error":
        this.error = message.code;
        if (message.code === "not_found" && this.status !== "joined") {
          this.error = null;
          this.status = "not_found";
          this.dispose();
          break;
        }
        if (message.code === "invalid_token") {
          localStorage.removeItem(key(this.#code));
          this.#session = null;
          this.status = "needs_name";
        } else if (message.code === "rejoin_required") {
          this.#sendJoin();
        } else if (this.status !== "joined") {
          this.status = "needs_name"; // e.g. invalid_name, room_full
        }

        break;
    }
  }

  #closed(code: number) {
    if (this.#disposed) return;

    const final = ({ 4001: "replaced", 4004: "not_found", 1000: "closed" } as const)[code];
    this.status = final ?? "connecting";
    if (final) this.dispose();
  }
}
