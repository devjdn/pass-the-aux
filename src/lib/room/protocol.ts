import type { RoomCode } from "./code";
import type { ConnectionStatus } from "./connection";
import type { MemberCredentials, MemberId, MemberToken } from "./identity";
import type { Role, Room, RoomErrorCode } from "./types";

/** Contains only the statuses that a client can say */
export type ClientPresence = Extract<ConnectionStatus, "connected" | "away">;

/** Client-to-server */
export type ClientMessage =
  /** Anyone. A stored token resumes an existing member; otherwise a new guest is created. */
  | { type: "join"; name: string; token?: MemberToken }
  /** Any member. Skips the reconnect grace period and leaves straight away. */
  | { type: "leave" }
  /** Any member. Reports whether the tab is visible. */
  | { type: "presence"; status: ClientPresence }
  /** Host only. Sets whether new members can join. */
  | { type: "room:lock"; joinable: boolean }
  /** Host only. Changes another member's role; the host role can't be assigned this way. */
  | { type: "member:role"; memberId: MemberId; role: Exclude<Role, "host"> };

/** Errors caused by a malformed or out-of-sequence message, not by room rules. */
export type ProtocolErrorCode = "invalid_message" | "not_joined";
export type ErrorCode = RoomErrorCode | ProtocolErrorCode;

/** Server-to-client */
export type ServerMessage =
  /** Only to the member who just joined, since it carries their private credentials. */
  | { type: "joined"; credentials: MemberCredentials; room: Room }
  /** To everyone in the room after any change, so all clients stay in sync. */
  | { type: "state"; room: Room }
  /** Only to the connection whose message caused it. */
  | { type: "error"; code: ErrorCode; message: string };

export type CreateRoomResponse = {
  code: RoomCode;
  credentials: MemberCredentials;
};

const CLIENT_PRESENCE = ["connected", "away"] as const satisfies readonly ClientPresence[];
const ASSIGNABLE_ROLES = ["dj", "guest"] as const satisfies readonly Exclude<Role, "host">[];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isOneOf<T extends string>(allowed: readonly T[], value: unknown): value is T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value);
}

export function parseClientMessage(raw: string): ClientMessage | null {
  let data: unknown;

  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }

  if (!isRecord(data)) return null;

  switch (data.type) {
    case "join": {
      if (typeof data.name !== "string") return null;
      if (data.token === undefined || data.token === null) return { type: "join", name: data.name };
      if (typeof data.token !== "string" || data.token === "") return null;
      return {
        type: "join",
        name: data.name,
        token: data.token as MemberToken,
      };
    }
    case "leave": {
      return { type: "leave" };
    }
    case "presence": {
      return isOneOf(CLIENT_PRESENCE, data.status)
        ? { type: "presence", status: data.status }
        : null;
    }
    case "room:lock": {
      return typeof data.joinable === "boolean"
        ? { type: "room:lock", joinable: data.joinable }
        : null;
    }
    case "member:role": {
      if (typeof data.memberId !== "string" || data.memberId === "") return null;
      if (!isOneOf(ASSIGNABLE_ROLES, data.role)) return null;
      return {
        type: "member:role",
        memberId: data.memberId as MemberId,
        role: data.role,
      };
    }
    default:
      return null;
  }
}

// TODO: queue/vote/playback-related protocols and stuff related to kicking/banning
