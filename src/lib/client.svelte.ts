// convex-svelte/src/lib/client.svelte.ts
import { type FunctionReference, type FunctionArgs, type FunctionReturnType } from 'convex/server';
import { type ConvexClientOptions, type OptimisticUpdate } from 'convex/browser';
import { ConvexSvelteClient, type MutationOptions } from './client.js';
import { useConvexClient as useContextClient, setConvexClient } from './context.js';
import { useQueries, type RequestForQueries } from './use_queries.svelte.js';

// Exports
export { setConvexClient } from './context.js';
export { usePaginatedQuery } from './use_paginated_query.svelte.js';
export { useQueries, type RequestForQueries }; // Exported for parity with convex/react
export const useConvexClient = useContextClient;
export const useConvex = useContextClient;

// --- Types ---
export type UseQueryOptions<Query extends FunctionReference<'query'>> = {
	initialData?: FunctionReturnType<Query>;
	keepPreviousData?: boolean;
};

export type UseQueryResult<Query extends FunctionReference<'query'>> = {
	data: FunctionReturnType<Query> | undefined;
	error: Error | undefined;
	isLoading: boolean;
	isStale: boolean;
};

export const setupConvex = (url: string, options: ConvexClientOptions = {}) => {
	if (!url || typeof url !== 'string') {
		throw new Error('Expected string url property for setupConvex');
	}
	const client = new ConvexSvelteClient(url, options);
	setConvexClient(client);

	$effect(() => {
		return () => {
			client.close();
		};
	});
};

// --- Type Logic for useQuery ---

// Helper type to check for empty objects (matches Convex's internal logic)
type EmptyObject = Record<string, never>;

// Robust Argument Type:
// 1. If Query has NO args: 'args' is optional (args?:).
// 2. If Query HAS args: 'args' is required (args:).
// 3. 'options' is always optional and comes last.
type UseQueryArgs<Query extends FunctionReference<'query'>> = Query['_args'] extends EmptyObject
	? [
			args?: FunctionArgs<Query> | 'skip' | (() => FunctionArgs<Query> | 'skip'),
			options?: UseQueryOptions<Query> | (() => UseQueryOptions<Query>)
		]
	: [
			args: FunctionArgs<Query> | 'skip' | (() => FunctionArgs<Query> | 'skip'),
			options?: UseQueryOptions<Query> | (() => UseQueryOptions<Query>)
		];

export function useQuery<Query extends FunctionReference<'query'>>(
	query: Query,
	...argsAndOptions: UseQueryArgs<Query>
): UseQueryResult<Query> {
	const [args, options] = argsAndOptions;

	const results = useQueries(() => {
		const valRaw = args === undefined ? {} : args;
		const val = typeof valRaw === 'function' ? (valRaw as any)() : valRaw;

		if (val === 'skip') {
			return {} as RequestForQueries;
		}

		return {
			query: {
				query: query,
				args: val
			}
		} as RequestForQueries;
	});

	const queryResult = $derived.by(() => {
		const result = results.query;
		const currentOptions = typeof options === 'function' ? options() : options || {};

		const valRaw = args === undefined ? {} : args;
		const val = typeof valRaw === 'function' ? (valRaw as any)() : valRaw;
		const isSkipped = val === 'skip';

		// Handle skipped queries
		if (isSkipped) {
			return {
				data: undefined,
				error: undefined,
				isLoading: false,
				isStale: false
			};
		}

		if (result instanceof Error) {
			return {
				data: undefined,
				error: result,
				isLoading: false,
				isStale: false
			};
		}

		if (result === undefined) {
			if (currentOptions.initialData !== undefined) {
				return {
					data: currentOptions.initialData,
					error: undefined,
					isLoading: false,
					isStale: true
				};
			}
			return {
				data: undefined,
				error: undefined,
				isLoading: true,
				isStale: false
			};
		}

		return {
			data: result,
			error: undefined,
			isLoading: false,
			isStale: false
		};
	});

	// ✅ Return a getter object to preserve reactivity
	return {
		get data() {
			return queryResult.data;
		},
		get error() {
			return queryResult.error;
		},
		get isLoading() {
			return queryResult.isLoading;
		},
		get isStale() {
			return queryResult.isStale;
		}
	} as UseQueryResult<Query>;
}

// ... Mutations and Actions ...
function assertNotAccidentalArgument(value: any) {
	if (
		typeof value === 'object' &&
		value !== null &&
		'bubbles' in value &&
		'persist' in value &&
		'isDefaultPrevented' in value
	) {
		throw new Error(
			`Convex function called with SyntheticEvent object. Did you use a Convex function as an event handler directly? Wrap the function like \`() => myMutation()\`.`
		);
	}
}

export interface SvelteMutation<Mutation extends FunctionReference<'mutation'>> {
	(
		args: FunctionArgs<Mutation>,
		options?: MutationOptions<FunctionArgs<Mutation>>
	): Promise<FunctionReturnType<Mutation>>;
	withOptimisticUpdate(
		optimisticUpdate: OptimisticUpdate<FunctionArgs<Mutation>>
	): SvelteMutation<Mutation>;
}

export function useMutation<Mutation extends FunctionReference<'mutation'>>(
	mutation: Mutation
): SvelteMutation<Mutation> {
	const client = useConvexClient();

	const mutator = async (
		args: FunctionArgs<Mutation>,
		options?: MutationOptions<FunctionArgs<Mutation>>
	) => {
		assertNotAccidentalArgument(args);
		return await client.mutation(mutation, args, options);
	};

	mutator.withOptimisticUpdate = (optimisticUpdate: OptimisticUpdate<FunctionArgs<Mutation>>) => {
		const optimisticMutator = async (args: FunctionArgs<Mutation>) => {
			assertNotAccidentalArgument(args);
			return await client.mutation(mutation, args, { optimisticUpdate });
		};
		optimisticMutator.withOptimisticUpdate = mutator.withOptimisticUpdate;
		return optimisticMutator as SvelteMutation<Mutation>;
	};

	return mutator as SvelteMutation<Mutation>;
}

export function useAction<Action extends FunctionReference<'action'>>(action: Action) {
	const client = useConvexClient();
	return async (args: FunctionArgs<Action>) => {
		assertNotAccidentalArgument(args);
		return await client.action(action, args);
	};
}

export function useConvexConnectionState() {
	const client = useConvexClient();
	let state = $state(client.connectionState());

	$effect(() => {
		return client.subscribeToConnectionState((newState) => {
			state = newState;
		});
	});

	return {
		get state() {
			return state;
		}
	};
}
