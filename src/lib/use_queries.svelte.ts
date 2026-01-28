// src/lib/use_queries.svelte.ts
import type { Value } from 'convex/values';
import type { FunctionReference } from 'convex/server';
import type { QueryJournal } from 'convex/browser';
import { useConvexClient } from './context.js';
import {
	QueriesObserver,
	type CreateWatch,
	type SubscribeToPaginatedQueryOptions
} from './queries_observer.js';
import { useSubscription } from './use_subscription.svelte.js';

export type RequestForQueries = Record<
	string,
	{
		query: FunctionReference<'query'>;
		args: Record<string, Value>;
		paginationOptions?: SubscribeToPaginatedQueryOptions;
	}
>;

export function useQueries(queriesGetter: () => RequestForQueries) {
	const convex = useConvexClient();
	const createWatch: CreateWatch = (
		query: FunctionReference<'query'>,
		args: Record<string, Value>,
		{ journal, paginationOptions }
	) => {
		if (paginationOptions) {
			return convex.watchPaginatedQuery(query, args, paginationOptions);
		} else {
			return convex.watchQuery(query, args, journal ? { journal } : {});
		}
	};

	const observer = $state(new QueriesObserver(createWatch));

	$effect(() => {
		observer.setCreateWatch(createWatch);
	});

	$effect(() => {
		return () => observer.destroy();
	});

	const queries = $derived(queriesGetter());

	// ✅ Inline useSubscription logic to avoid reactivity issues
	const state = $state<Record<string, Value | Error | undefined>>({});

	$effect(() => {
		let didUnsubscribe = false;

		const checkForUpdates = () => {
			if (didUnsubscribe) return;
			const newValue = observer.getLocalResults(queries);
			// Update state with new value
			Object.assign(state, newValue);
		};

		observer.setQueries(queries);
		const unsubscribe = observer.subscribe(checkForUpdates);

		// Check immediately
		checkForUpdates();

		return () => {
			didUnsubscribe = true;
			unsubscribe();
		};
	});

	return state;
}
