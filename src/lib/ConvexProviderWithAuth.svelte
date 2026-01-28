<script lang="ts">
import type { Snippet } from 'svelte';
import type { ConvexSvelteClient } from './client.js';
import { setConvexAuth } from './ConvexAuthState.svelte.js';
import { setConvexClient } from './context.js';

// The shape expected from the auth adapter (like Clerk/Auth0/Custom)
type AuthAdapter = {
isLoading: boolean;
isAuthenticated: boolean;
fetchAccessToken: (args: { forceRefreshToken: boolean }) => Promise<string | null>;
};

let {
client,
useAuth,
children
}: {
client: ConvexSvelteClient;
useAuth: () => AuthAdapter;
children: Snippet;
} = $props();

// 1. Initialize the Auth Adapter
const auth = useAuth();

// 2. Internal state for Convex's handshake status
let isConvexAuthenticated = $state<boolean | null>(null);

// 3. Effect to sync Auth Provider -> Convex Client
$effect(() => {
if (auth.isLoading) {
// If provider goes back to loading, reset our state
isConvexAuthenticated = null;
return;
}

if (!auth.isAuthenticated) {
// User logged out
client.clearAuth();
isConvexAuthenticated = false;
return;
}

// User is authenticated in provider, tell Convex to fetch token
client.setAuth(auth.fetchAccessToken, (wasAuthenticated) => {
isConvexAuthenticated = wasAuthenticated;
});

// Cleanup on teardown
return () => {
client.clearAuth();
isConvexAuthenticated = null;
};
});

// 4. Create the Derived Context State
const contextState = {
get isLoading() {
return isConvexAuthenticated === null;
},
get isAuthenticated() {
return auth.isAuthenticated && (isConvexAuthenticated ?? false);
}
};

// 5. Set Contexts (Both Client and Auth)
setConvexAuth(contextState);
setConvexClient(client);
</script>

{@render children()}
