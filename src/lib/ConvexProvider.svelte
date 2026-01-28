<!-- src/lib/ConvexProvider.svelte -->
<script lang="ts">
	import type { ConvexSvelteClient } from './client.js';
	import { setConvexClient } from './context.js';
	import type { Snippet } from 'svelte';

	// Strict typing ensures you get an error if you forget the 'client' prop
	let { client, children }: { client: ConvexSvelteClient; children: Snippet } = $props();

	setConvexClient(client);
</script>

{@render children()}
