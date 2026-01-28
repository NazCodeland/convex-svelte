import {
	type FunctionReference,
	type FunctionArgs,
	type FunctionReturnType,
	getFunctionName
} from 'convex/server';
import { useConvexClient } from './context.js';
import { convexToJson, type Value } from 'convex/values';
import { useQueries, type RequestForQueries } from './use_queries.svelte.js';
import type { OptimisticLocalStore } from 'convex/browser';

// --------------------------------------------------------------------------
// Types & Utilities matching convex-js/src/react/use_paginated_query.ts
// --------------------------------------------------------------------------

export type BetterOmit<T, K extends keyof T> = { [P in Exclude<keyof T, K>]: T[P] };
export type Expand<T> = T extends infer O ? { [K in keyof O]: O[K] } : never;

// Helper to determine if a query is a valid paginated query
// It must accept `paginationOpts` and return a result with `page`, `isDone`, etc.
export type PaginationOptions = {
	numItems: number;
	cursor: string | null;
	// The id is used to ensure that the query journal is unique for each
	// execution of the query.
	id: number;
};

export type PaginationResult<T> = {
	page: T[];
	isDone: boolean;
	continueCursor: string;
	splitCursor?: string;
	pageStatus?: 'SplitRecommended' | 'SplitRequired' | null;
};

export type PaginatedQueryReference = FunctionReference<
	'query',
	'public',
	{ paginationOpts: PaginationOptions },
	PaginationResult<any>
>;

export type PaginatedQueryArgs<Query extends PaginatedQueryReference> = Expand<
	BetterOmit<FunctionArgs<Query>, 'paginationOpts'>
>;

export type PaginatedQueryItem<Query extends PaginatedQueryReference> =
	FunctionReturnType<Query>['page'][number];

// A basic comparator for Convex Values to support insertAtPosition sorting.
// Matches the behavior of `convex/values` compareValues for primitives.
function compareValues(a: Value, b: Value): number {
	if (a === b) return 0;
	if (a === null) return -1;
	if (b === null) return 1;
	if (typeof a === 'number' && typeof b === 'number') return a - b;
	if (typeof a === 'string' && typeof b === 'string') return a < b ? -1 : 1;
	if (typeof a === 'boolean' && typeof b === 'boolean') return (a ? 1 : 0) - (b ? 1 : 0);
	if (typeof a === 'bigint' && typeof b === 'bigint') return a < b ? -1 : 1;
	// For objects/arrays, we fallback to 0 (equal) to avoid crashing,
	// as full structural comparison is complex to inline.
	return 0;
}

// --------------------------------------------------------------------------
// Main Hook Implementation
// --------------------------------------------------------------------------

let paginationId = 0;
function nextPaginationId(): number {
	paginationId++;
	return paginationId;
}

type QueryPageKey = number;

type UsePaginatedQueryState = {
	query: FunctionReference<'query'>;
	args: Record<string, Value>;
	id: number;
	nextPageKey: QueryPageKey;
	pageKeys: QueryPageKey[];
	queries: Record<
		QueryPageKey,
		{
			query: FunctionReference<'query'>;
			args: { paginationOpts: any };
		}
	>;
	ongoingSplits: Record<QueryPageKey, [QueryPageKey, QueryPageKey]>;
	skip: boolean;
};

function createInitialState(
	query: FunctionReference<'query'>,
	argsObject: Record<string, Value>,
	initialNumItems: number,
	skip: boolean
): UsePaginatedQueryState {
	const id = nextPaginationId();
	return {
		query,
		args: argsObject,
		id,
		nextPageKey: 1,
		pageKeys: skip ? [] : [0],
		queries: skip
			? {}
			: {
					0: {
						query,
						args: {
							...argsObject,
							paginationOpts: {
								numItems: initialNumItems,
								cursor: null,
								id
							}
						}
					}
				},
		ongoingSplits: {},
		skip
	};
}

export function usePaginatedQuery<Query extends PaginatedQueryReference>(
	query: Query,
	args: PaginatedQueryArgs<Query> | 'skip',
	options: { initialNumItems: number }
) {
	const client = useConvexClient();
	const logger = client.logger;

	if (typeof options?.initialNumItems !== 'number' || options.initialNumItems < 0) {
		throw new Error(
			`\`options.initialNumItems\` must be a positive number. Received \`${options?.initialNumItems}\`.`
		);
	}

	const skip = args === 'skip';
	const argsObject = skip ? {} : (args as Record<string, Value>);

	let state = $state<UsePaginatedQueryState>(
		createInitialState(query, argsObject, options.initialNumItems, skip)
	);

	$effect(() => {
		if (
			getFunctionName(query) !== getFunctionName(state.query) ||
			JSON.stringify(convexToJson(argsObject)) !== JSON.stringify(convexToJson(state.args)) ||
			skip !== state.skip
		) {
			state = createInitialState(query, argsObject, options.initialNumItems, skip);
		}
	});

	const resultsObject = useQueries(() => {
		const reqs: RequestForQueries = {};
		for (const key in state.queries) {
			reqs[key] = {
				query: state.queries[key].query,
				args: state.queries[key].args,
				paginationOptions: state.queries[key].args.paginationOpts
			};
		}
		return reqs;
	});

	const derivedResult = $derived.by(() => {
		const allItems: any[] = [];
		let lastResult: PaginationResult<any> | undefined = undefined;

		for (const pageKey of state.pageKeys) {
			const rawResult = resultsObject[pageKey.toString()];

			if (rawResult === undefined) {
				lastResult = undefined;
				break;
			}

			if (rawResult instanceof Error) {
				if (rawResult.message.includes('InvalidCursor')) {
					logger.warn(
						'usePaginatedQuery hit error, resetting pagination state: ' + rawResult.message
					);
					setTimeout(() => {
						state = createInitialState(query, argsObject, options.initialNumItems, skip);
					}, 0);
					return { items: [], lastResult: undefined };
				}
				throw rawResult;
			}

			const currResult = rawResult as PaginationResult<any>;

			const ongoingSplit = state.ongoingSplits[pageKey];
			if (ongoingSplit) {
				if (
					resultsObject[ongoingSplit[0]] !== undefined &&
					resultsObject[ongoingSplit[1]] !== undefined
				) {
					queueMicrotask(() => {
						const queries = { ...state.queries };
						delete queries[pageKey];
						const pageIndex = state.pageKeys.indexOf(pageKey);
						const newKeys = [...state.pageKeys];
						newKeys.splice(pageIndex, 1, ...ongoingSplit);
						const newSplits = { ...state.ongoingSplits };
						delete newSplits[pageKey];
						state = { ...state, queries, pageKeys: newKeys, ongoingSplits: newSplits };
					});
				}
			} else if (
				currResult.splitCursor &&
				(currResult.pageStatus === 'SplitRecommended' ||
					currResult.pageStatus === 'SplitRequired' ||
					currResult.page.length > options.initialNumItems * 2)
			) {
				queueMicrotask(() => {
					if (!currResult.splitCursor) return;
					const splitKey1 = state.nextPageKey;
					const splitKey2 = state.nextPageKey + 1;
					const newQueries = { ...state.queries };

					newQueries[splitKey1] = {
						query: state.query,
						args: {
							...state.args,
							paginationOpts: {
								...state.queries[pageKey].args.paginationOpts,
								endCursor: currResult.splitCursor
							}
						}
					};
					newQueries[splitKey2] = {
						query: state.query,
						args: {
							...state.args,
							paginationOpts: {
								...state.queries[pageKey].args.paginationOpts,
								cursor: currResult.splitCursor,
								endCursor: currResult.continueCursor
							}
						}
					};

					const newSplits = { ...state.ongoingSplits };
					newSplits[pageKey] = [splitKey1, splitKey2];

					state = {
						...state,
						nextPageKey: state.nextPageKey + 2,
						queries: newQueries,
						ongoingSplits: newSplits
					};
				});
			}

			if (currResult.pageStatus === 'SplitRequired') {
				return { items: allItems, lastResult: undefined };
			}

			allItems.push(...currResult.page);
			lastResult = currResult;
		}

		return { items: allItems, lastResult };
	});

	return {
		get results() {
			return derivedResult.items;
		},
		get status() {
			const { lastResult } = derivedResult;
			if (lastResult === undefined) {
				return state.nextPageKey === 1 ? 'LoadingFirstPage' : 'LoadingMore';
			}
			if (lastResult.isDone) {
				return 'Exhausted';
			}
			return 'CanLoadMore';
		},
		get isLoading() {
			const { lastResult } = derivedResult;
			return lastResult === undefined;
		},
		loadMore: (numItems: number) => {
			const { lastResult } = derivedResult;
			if (lastResult && !lastResult.isDone) {
				const pageKey = state.nextPageKey;
				const newQueries = { ...state.queries };
				newQueries[pageKey] = {
					query: state.query,
					args: {
						...state.args,
						paginationOpts: {
							numItems,
							cursor: lastResult.continueCursor,
							id: state.id
						}
					}
				};
				state = {
					...state,
					nextPageKey: state.nextPageKey + 1,
					pageKeys: [...state.pageKeys, pageKey],
					queries: newQueries
				};
			}
		}
	};
}

// --------------------------------------------------------------------------
// Optimistic Helpers
// --------------------------------------------------------------------------

/**
 * Optimistically update the values in a paginated list.
 */
export function optimisticallyUpdateValueInPaginatedQuery<Query extends PaginatedQueryReference>(
	localStore: OptimisticLocalStore,
	query: Query,
	args: PaginatedQueryArgs<Query>,
	updateValue: (currentValue: PaginatedQueryItem<Query>) => PaginatedQueryItem<Query>
): void {
	const expectedArgs = JSON.stringify(convexToJson(args as Value));

	for (const queryResult of localStore.getAllQueries(query)) {
		if (queryResult.value !== undefined) {
			const { paginationOpts: _, ...innerArgs } = queryResult.args as {
				paginationOpts: PaginationOptions;
			};
			if (JSON.stringify(convexToJson(innerArgs as Value)) === expectedArgs) {
				const value = queryResult.value as PaginationResult<any>;
				if (typeof value === 'object' && value !== null && Array.isArray(value.page)) {
					localStore.setQuery(query, queryResult.args, {
						...value,
						page: value.page.map(updateValue)
					});
				}
			}
		}
	}
}

/**
 * Updates a paginated query to insert an element at the top of the list.
 */
export function insertAtTop<Query extends PaginatedQueryReference>(options: {
	paginatedQuery: Query;
	argsToMatch?: Partial<PaginatedQueryArgs<Query>>;
	localQueryStore: OptimisticLocalStore;
	item: PaginatedQueryItem<Query>;
}) {
	const { paginatedQuery, argsToMatch, localQueryStore, item } = options;
	const queries = localQueryStore.getAllQueries(paginatedQuery);
	const queriesThatMatch = queries.filter((q) => {
		if (argsToMatch === undefined) return true;
		return Object.keys(argsToMatch).every(
			(k) => compareValues((argsToMatch as any)[k], (q.args as any)[k]) === 0
		);
	});
	// Find the very first page (cursor is null)
	const firstPage = queriesThatMatch.find((q) => (q.args as any).paginationOpts.cursor === null);

	if (firstPage === undefined || firstPage.value === undefined) {
		return;
	}

	const value = firstPage.value as PaginationResult<any>;
	localQueryStore.setQuery(paginatedQuery, firstPage.args, {
		...value,
		page: [item, ...value.page]
	});
}

/**
 * Updates a paginated query to insert an element at the bottom of the list.
 */
export function insertAtBottomIfLoaded<Query extends PaginatedQueryReference>(options: {
	paginatedQuery: Query;
	argsToMatch?: Partial<PaginatedQueryArgs<Query>>;
	localQueryStore: OptimisticLocalStore;
	item: PaginatedQueryItem<Query>;
}) {
	const { paginatedQuery, localQueryStore, item, argsToMatch } = options;
	const queries = localQueryStore.getAllQueries(paginatedQuery);
	const queriesThatMatch = queries.filter((q) => {
		if (argsToMatch === undefined) return true;
		return Object.keys(argsToMatch).every(
			(k) => compareValues((argsToMatch as any)[k], (q.args as any)[k]) === 0
		);
	});

	const lastPage = queriesThatMatch.find((q) => q.value !== undefined && (q.value as any).isDone);

	if (lastPage === undefined) {
		return;
	}

	const value = lastPage.value as PaginationResult<any>;
	localQueryStore.setQuery(paginatedQuery, lastPage.args, {
		...value,
		page: [...value.page, item]
	});
}

/**
 * Insert an item at a specific position based on a sort key.
 */
export function insertAtPosition<Query extends PaginatedQueryReference>(options: {
	paginatedQuery: Query;
	argsToMatch?: Partial<PaginatedQueryArgs<Query>>;
	sortOrder: 'asc' | 'desc';
	sortKeyFromItem: (element: PaginatedQueryItem<Query>) => Value | Value[];
	localQueryStore: OptimisticLocalStore;
	item: PaginatedQueryItem<Query>;
}) {
	const { paginatedQuery, sortOrder, sortKeyFromItem, localQueryStore, item, argsToMatch } =
		options;

	const queries = localQueryStore.getAllQueries(paginatedQuery);

	// Group pages by their logical query ID (excluding actual cursor)
	const queryGroups: Record<string, any[]> = {};

	for (const query of queries) {
		if (
			argsToMatch !== undefined &&
			!Object.keys(argsToMatch).every(
				(k) => compareValues((argsToMatch as any)[k], (query.args as any)[k]) === 0
			)
		) {
			continue;
		}

		// Create a key based on args + pagination ID
		const keyObj = { ...query.args };
		// @ts-ignore
		keyObj.paginationOpts = (query.args as any).paginationOpts.id;
		const key = JSON.stringify(convexToJson(keyObj as any));

		queryGroups[key] ??= [];
		queryGroups[key].push(query);
	}

	for (const pageQueries of Object.values(queryGroups)) {
		insertAtPositionInPages({
			pageQueries,
			paginatedQuery,
			sortOrder,
			sortKeyFromItem,
			localQueryStore,
			item
		});
	}
}

function insertAtPositionInPages<Query extends PaginatedQueryReference>(options: {
	pageQueries: any[];
	paginatedQuery: Query;
	sortOrder: 'asc' | 'desc';
	sortKeyFromItem: (element: PaginatedQueryItem<Query>) => Value | Value[];
	localQueryStore: OptimisticLocalStore;
	item: PaginatedQueryItem<Query>;
}) {
	const { pageQueries, sortOrder, sortKeyFromItem, localQueryStore, item, paginatedQuery } =
		options;

	const insertedKey = sortKeyFromItem(item);

	// Filter and sort loaded pages
	const loadedPages = pageQueries.filter((q) => q.value !== undefined && q.value.page.length > 0);

	const sortedPages = loadedPages.sort((a, b) => {
		const aKey = sortKeyFromItem(a.value.page[0]);
		const bKey = sortKeyFromItem(b.value.page[0]);
		if (sortOrder === 'asc') {
			return compareValues(aKey, bKey);
		} else {
			return compareValues(bKey, aKey);
		}
	});

	// Check bounds
	const firstLoadedPage = sortedPages[0];
	if (!firstLoadedPage) return; // Empty or not loaded

	const firstPageKey = sortKeyFromItem(firstLoadedPage.value.page[0]);
	const isBeforeFirstPage =
		sortOrder === 'asc'
			? compareValues(insertedKey, firstPageKey) <= 0
			: compareValues(insertedKey, firstPageKey) >= 0;

	if (isBeforeFirstPage) {
		// Only insert if it's the absolute start (cursor is null)
		if (firstLoadedPage.args.paginationOpts.cursor === null) {
			localQueryStore.setQuery(paginatedQuery, firstLoadedPage.args, {
				...firstLoadedPage.value,
				page: [item, ...firstLoadedPage.value.page]
			});
		}
		return;
	}

	const lastLoadedPage = sortedPages[sortedPages.length - 1];
	const lastPageKey = sortKeyFromItem(
		lastLoadedPage.value.page[lastLoadedPage.value.page.length - 1]
	);

	const isAfterLastPage =
		sortOrder === 'asc'
			? compareValues(insertedKey, lastPageKey) >= 0
			: compareValues(insertedKey, lastPageKey) <= 0;

	if (isAfterLastPage) {
		if (lastLoadedPage.value.isDone) {
			localQueryStore.setQuery(paginatedQuery, lastLoadedPage.args, {
				...lastLoadedPage.value,
				page: [...lastLoadedPage.value.page, item]
			});
		}
		return;
	}

	// Find insertion point in middle pages
	const successorPageIndex = sortedPages.findIndex((p) =>
		sortOrder === 'asc'
			? compareValues(sortKeyFromItem(p.value.page[0]), insertedKey) > 0
			: compareValues(sortKeyFromItem(p.value.page[0]), insertedKey) < 0
	);

	const pageToUpdate =
		successorPageIndex === -1
			? sortedPages[sortedPages.length - 1]
			: sortedPages[successorPageIndex - 1];

	if (!pageToUpdate) return;

	const indexWithinPage = pageToUpdate.value.page.findIndex((e: any) =>
		sortOrder === 'asc'
			? compareValues(sortKeyFromItem(e), insertedKey) >= 0
			: compareValues(sortKeyFromItem(e), insertedKey) <= 0
	);

	const newPage =
		indexWithinPage === -1
			? [...pageToUpdate.value.page, item]
			: [
					...pageToUpdate.value.page.slice(0, indexWithinPage),
					item,
					...pageToUpdate.value.page.slice(indexWithinPage)
				];

	localQueryStore.setQuery(paginatedQuery, pageToUpdate.args, {
		...pageToUpdate.value,
		page: newPage
	});
}
