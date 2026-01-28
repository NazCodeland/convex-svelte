export {
	useConvexClient,
	useConvex,
	setupConvex,
	useQuery,
	useQueries,
	type RequestForQueries,
	usePaginatedQuery,
	useMutation,
	useAction,
	useConvexConnectionState
} from './client.svelte.js';
export { useConvexAuth, type ConvexAuthState } from './ConvexAuthState.svelte.js';
export { ConvexSvelteClient } from './client.js';
export { default as ConvexProvider } from './ConvexProvider.svelte';
export { default as ConvexProviderWithAuth } from './ConvexProviderWithAuth.svelte';
export { default as Authenticated } from './Authenticated.svelte';
export { default as Unauthenticated } from './Unauthenticated.svelte';
export { default as AuthLoading } from './AuthLoading.svelte';

// Pagination optimistic helpers
export {
	optimisticallyUpdateValueInPaginatedQuery,
	insertAtTop,
	insertAtBottomIfLoaded,
	insertAtPosition
} from './use_paginated_query.svelte.js';

// Pagination types
export type {
	PaginatedQueryReference,
	PaginatedQueryArgs,
	PaginatedQueryItem
} from './use_paginated_query.svelte.js';
