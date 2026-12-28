<script lang="ts">
    import { onMount } from "svelte";
    import { page } from "$app/state";
    import { PUBLIC_PARTY_HOST } from "$app/env/public";
    import { RoomClient } from "#lib/client/room.svelte.ts";

    let client = $state.raw<RoomClient>();
    let name = $state("");

    onMount(() => {
        client = new RoomClient(PUBLIC_PARTY_HOST, page.params.code!);
        return () => client?.dispose();
    });

    function join(event: SubmitEvent) {
        event.preventDefault();
        client?.join(name);
    }
</script>

{#if client}
    <p>Status: {client.status} {client.error}</p>

    {#if client.status === "needs_name"}
        <form onsubmit={join}>
            <input bind:value={name} placeholder="Your name" required />
            <button>Join</button>
        </form>
    {:else if client.status === "joined" && client.room}
        <h1>{client.room.name} ({client.room.code})</h1>
        <ul>
            {#each Object.values(client.room.members) as member (member.id)}
                <li>{member.name}: {member.role}, {member.connected}</li>
            {/each}
        </ul>
        <button onclick={() => client?.leave()}>Leave</button>
    {/if}
{/if}
