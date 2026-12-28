<script lang="ts">
    import { goto } from "$app/navigation";
    import { resolve } from "$app/paths";
    import { createRoom } from "#lib/client/create.ts";
    import { parseRoomCode } from "#lib/room/code.ts";

    let roomName = $state("");
    let hostName = $state("");
    let joinCode = $state("");
    let error = $state("");

    const open = (code: string) => goto(resolve("/room/[code]", { code }));

    async function create(event: SubmitEvent) {
        event.preventDefault();
        error = "";
        try {
            await open(await createRoom(roomName, hostName));
        } catch (e) {
            error = e instanceof Error ? e.message : "Create failed";
        }
    }

    function join(event: SubmitEvent) {
        event.preventDefault();
        const code = parseRoomCode(joinCode);
        if (code) open(code);
        else error = "That isn't a valid room code";
    }
</script>

<form onsubmit={create}>
    <input bind:value={roomName} placeholder="Room name" required />
    <input bind:value={hostName} placeholder="Your name" required />
    <button>Create room</button>
</form>

<form onsubmit={join}>
    <input bind:value={joinCode} placeholder="Room code" required />
    <button>Join</button>
</form>

<p>{error}</p>
