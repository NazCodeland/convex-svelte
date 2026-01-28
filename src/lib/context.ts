// src/lib/context.ts
import { getContext, setContext } from 'svelte';
import type { ConvexSvelteClient } from './client.js';

const CONVEX_CONTEXT_KEY = Symbol('convex-client');

export function setConvexClient(client: ConvexSvelteClient) {
	setContext(CONVEX_CONTEXT_KEY, client);
}

export function useConvexClient(): ConvexSvelteClient {
	const client = getContext<ConvexSvelteClient>(CONVEX_CONTEXT_KEY);
	if (!client) {
		throw new Error(
			'Convex client not found. Did you forget to wrap your app in <ConvexProvider client={convex}>?'
		);
	}
	return client;
}
