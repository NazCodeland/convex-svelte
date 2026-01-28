<script lang="ts">
import { useConvexAuth } from './ConvexAuthState.svelte.js';
import type { Snippet } from 'svelte';

let { children }: { children: Snippet } = $props();
const auth = useConvexAuth();
</script>

{#if !auth.isLoading && !auth.isAuthenticated}
{@render children()}
{/if}
