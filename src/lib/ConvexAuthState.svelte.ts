import { getContext, setContext } from 'svelte';

const CONVEX_AUTH_KEY = Symbol('convex-auth');

export type ConvexAuthState = {
isLoading: boolean;
isAuthenticated: boolean;
};

export function setConvexAuth(state: ConvexAuthState) {
setContext(CONVEX_AUTH_KEY, state);
}

export function useConvexAuth(): ConvexAuthState {
const context = getContext<ConvexAuthState>(CONVEX_AUTH_KEY);
if (!context) {
throw new Error(
'ConvexAuth context not found. Are you wrapped in <ConvexProviderWithAuth>?'
);
}
return context;
}
