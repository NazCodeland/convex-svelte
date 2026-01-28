import { type BaseConvexClient } from 'convex/browser';
import type { Value } from 'convex/values';
import {
type PaginatedQueryToken,
type QueryToken,
serializePaginatedPathAndArgs,
canonicalizeUdfPath
} from './udf_path_utils';
import {
type PaginatedQueryResult,
type PaginationStatus,
asPaginationResult
} from './pagination';

type QueryPageKey = number;

type LocalPaginatedQuery = {
token: PaginatedQueryToken;
canonicalizedUdfPath: string;
args: Record<string, Value>;
numSubscribers: number;
options: { initialNumItems: number };
nextPageKey: QueryPageKey;
pageKeys: QueryPageKey[];
pageKeyToQuery: Map<QueryPageKey, { queryToken: QueryToken; unsubscribe: () => void }>;
ongoingSplits: Map<QueryPageKey, [QueryPageKey, QueryPageKey]>;
skip: boolean;
id: number;
};

export interface SubscribeToPaginatedQueryOptions {
initialNumItems: number;
id: number;
}

type AnyPaginatedQueryResult = PaginatedQueryResult<Value>;

export type PaginatedQueryModification =
| { kind: 'Updated'; result: AnyPaginatedQueryResult | undefined }
| { kind: 'Removed' };

export type ExtendedTransition = {
queries: { token: string }[];
paginatedQueries: Array<{
token: PaginatedQueryToken;
modification: PaginatedQueryModification;
}>;
};

export class PaginatedQueryClient {
private paginatedQuerySet: Map<PaginatedQueryToken, LocalPaginatedQuery> = new Map();
private lastTransitionTs: number;

constructor(
private client: BaseConvexClient,
private onTransition: (transition: ExtendedTransition) => void
) {
this.lastTransitionTs = 0;
// Hook into the BaseClient''s transition
(this.client as any).addOnTransitionHandler((transition: any) =>
this.onBaseTransition(transition)
);
}

subscribe(
name: string,
args: Record<string, Value>,
options: SubscribeToPaginatedQueryOptions
): {
paginatedQueryToken: PaginatedQueryToken;
unsubscribe: () => void;
} {
const canonicalizedUdfPath = canonicalizeUdfPath(name);
const token = serializePaginatedPathAndArgs(canonicalizedUdfPath, args, options);

const unsubscribe = () => this.removePaginatedQuerySubscriber(token);

const existingEntry = this.paginatedQuerySet.get(token);
if (existingEntry) {
existingEntry.numSubscribers += 1;
return { paginatedQueryToken: token, unsubscribe };
}

this.paginatedQuerySet.set(token, {
token,
canonicalizedUdfPath,
args,
numSubscribers: 1,
options: { initialNumItems: options.initialNumItems },
nextPageKey: 0,
pageKeys: [],
pageKeyToQuery: new Map(),
ongoingSplits: new Map(),
skip: false,
id: options.id
});

this.addPageToPaginatedQuery(token, null, options.initialNumItems);

return { paginatedQueryToken: token, unsubscribe };
}

localQueryResult(
name: string,
args: Record<string, Value>,
options: { initialNumItems: number; id: number }
): AnyPaginatedQueryResult | undefined {
const canonicalizedUdfPath = canonicalizeUdfPath(name);
const token = serializePaginatedPathAndArgs(canonicalizedUdfPath, args, options);
return this.localQueryResultByToken(token);
}

localQueryResultByToken(token: PaginatedQueryToken): AnyPaginatedQueryResult | undefined {
const paginatedQuery = this.paginatedQuerySet.get(token);
if (!paginatedQuery) {
return undefined;
}

const activePages = this.activePageQueryTokens(paginatedQuery);
if (activePages.length === 0) {
return {
results: [],
status: 'LoadingFirstPage',
loadMore: (numItems: number) => this.loadMoreOfPaginatedQuery(token, numItems)
};
}

let allResults: Value[] = [];
let hasUndefined = false;
let isDone = false;

for (const pageToken of activePages) {
const result = (this.client as any).localQueryResultByToken(pageToken);
if (result === undefined) {
hasUndefined = true;
isDone = false;
continue;
}
const paginationResult = asPaginationResult(result);
allResults = allResults.concat(paginationResult.page);
isDone = !!paginationResult.isDone;
}

let status: PaginationStatus;
if (hasUndefined) {
status = allResults.length === 0 ? 'LoadingFirstPage' : 'LoadingMore';
} else if (isDone) {
status = 'Exhausted';
} else {
status = 'CanLoadMore';
}

return {
results: allResults,
status,
loadMore: (numItems: number) => this.loadMoreOfPaginatedQuery(token, numItems)
};
}

private onBaseTransition(transition: any) {
this.lastTransitionTs = Date.now();
const changedBaseTokens = transition.queries.map((q: any) => q.token);
const changed = this.queriesContainingTokens(changedBaseTokens);

let paginatedQueries: Array<{
token: PaginatedQueryToken;
modification: PaginatedQueryModification;
}> = [];

if (changed.length > 0) {
this.processPaginatedQuerySplits(changed, (token) =>
(this.client as any).localQueryResultByToken(token)
);

paginatedQueries = changed.map((token) => ({
token,
modification: {
kind: 'Updated' as const,
result: this.localQueryResultByToken(token)
}
}));
}

const extendedTransition: ExtendedTransition = {
queries: transition.queries,
paginatedQueries
};

this.onTransition(extendedTransition);
}

private loadMoreOfPaginatedQuery(token: PaginatedQueryToken, numItems: number): boolean {
const paginatedQuery = this.paginatedQuerySet.get(token);
if (!paginatedQuery) throw new Error('Query lost');

const lastPageToken = this.queryTokenForLastPageOfPaginatedQuery(token);
const lastPageResult = (this.client as any).localQueryResultByToken(lastPageToken);

if (!lastPageResult) return false;

const paginationResult = asPaginationResult(lastPageResult);
if (paginationResult.isDone) return false;

this.addPageToPaginatedQuery(token, paginationResult.continueCursor, numItems);

const loadMoreTransition: ExtendedTransition = {
queries: [],
paginatedQueries: [
{
token,
modification: {
kind: 'Updated' as const,
result: this.localQueryResultByToken(token)
}
}
]
};
this.onTransition(loadMoreTransition);

return true;
}

private queriesContainingTokens(queryTokens: QueryToken[]): PaginatedQueryToken[] {
if (queryTokens.length === 0) return [];
const changed: PaginatedQueryToken[] = [];
const queryTokenSet = new Set(queryTokens);

for (const [paginatedToken, paginatedQuery] of this.paginatedQuerySet) {
for (const pageToken of this.allQueryTokens(paginatedQuery)) {
if (queryTokenSet.has(pageToken)) {
changed.push(paginatedToken);
break;
}
}
}
return changed;
}

private processPaginatedQuerySplits(
changed: PaginatedQueryToken[],
getResult: (token: QueryToken) => Value | undefined
): void {
for (const paginatedQueryToken of changed) {
const paginatedQuery = this.paginatedQuerySet.get(paginatedQueryToken);
if (!paginatedQuery) continue;

const { ongoingSplits, pageKeyToQuery, pageKeys } = paginatedQuery;

for (const [pageKey, [splitKey1, splitKey2]] of ongoingSplits) {
const bothNewPagesLoaded =
getResult(pageKeyToQuery.get(splitKey1)!.queryToken) !== undefined &&
getResult(pageKeyToQuery.get(splitKey2)!.queryToken) !== undefined;

if (bothNewPagesLoaded) {
this.completePaginatedQuerySplit(paginatedQuery, pageKey, splitKey1, splitKey2);
}
}

for (const pageKey of pageKeys) {
if (ongoingSplits.has(pageKey)) continue;

const pageToken = pageKeyToQuery.get(pageKey)!.queryToken;
const pageResult = getResult(pageToken);
if (!pageResult) continue;
const result = asPaginationResult(pageResult);

const shouldSplit =
result.splitCursor &&
(result.pageStatus === 'SplitRecommended' ||
result.pageStatus === 'SplitRequired' ||
(Array.isArray(result.page) &&
result.page.length > paginatedQuery.options.initialNumItems * 2));

if (shouldSplit) {
this.splitPaginatedQueryPage(
paginatedQuery,
pageKey,
result.splitCursor!,
result.continueCursor
);
}
}
}
}

private splitPaginatedQueryPage(
paginatedQuery: LocalPaginatedQuery,
pageKey: QueryPageKey,
splitCursor: string,
continueCursor: string | null
): void {
const splitKey1 = paginatedQuery.nextPageKey++;
const splitKey2 = paginatedQuery.nextPageKey++;

const paginationOpts: Value = {
cursor: continueCursor,
numItems: paginatedQuery.options.initialNumItems,
id: paginatedQuery.id
};

const firstSubscription = this.client.subscribe(paginatedQuery.canonicalizedUdfPath, {
...paginatedQuery.args,
paginationOpts: {
...paginationOpts,
cursor: null,
endCursor: splitCursor
}
});
paginatedQuery.pageKeyToQuery.set(splitKey1, firstSubscription);

const secondSubscription = this.client.subscribe(paginatedQuery.canonicalizedUdfPath, {
...paginatedQuery.args,
paginationOpts: {
...paginationOpts,
cursor: splitCursor,
endCursor: continueCursor
}
});
paginatedQuery.pageKeyToQuery.set(splitKey2, secondSubscription);

paginatedQuery.ongoingSplits.set(pageKey, [splitKey1, splitKey2]);
}

private addPageToPaginatedQuery(
token: PaginatedQueryToken,
continueCursor: string | null,
numItems: number
): { queryToken: QueryToken; unsubscribe: () => void } {
const paginatedQuery = this.paginatedQuerySet.get(token);
if (!paginatedQuery) throw new Error('Missing query');

const pageKey = paginatedQuery.nextPageKey++;
const paginationOpts: Value = {
cursor: continueCursor,
numItems,
id: paginatedQuery.id
};

const subscription = this.client.subscribe(paginatedQuery.canonicalizedUdfPath, {
...paginatedQuery.args,
paginationOpts
});

paginatedQuery.pageKeys.push(pageKey);
paginatedQuery.pageKeyToQuery.set(pageKey, subscription);
return subscription;
}

private removePaginatedQuerySubscriber(token: PaginatedQueryToken): void {
const paginatedQuery = this.paginatedQuerySet.get(token);
if (!paginatedQuery) return;
paginatedQuery.numSubscribers -= 1;
if (paginatedQuery.numSubscribers > 0) return;

for (const subscription of paginatedQuery.pageKeyToQuery.values()) {
subscription.unsubscribe();
}
this.paginatedQuerySet.delete(token);
}

private completePaginatedQuerySplit(
paginatedQuery: LocalPaginatedQuery,
pageKey: QueryPageKey,
splitKey1: QueryPageKey,
splitKey2: QueryPageKey
): void {
const originalQuery = paginatedQuery.pageKeyToQuery.get(pageKey)!;
paginatedQuery.pageKeyToQuery.delete(pageKey);
const pageIndex = paginatedQuery.pageKeys.indexOf(pageKey);
paginatedQuery.pageKeys.splice(pageIndex, 1, splitKey1, splitKey2);
paginatedQuery.ongoingSplits.delete(pageKey);
originalQuery.unsubscribe();
}

private activePageQueryTokens(paginatedQuery: LocalPaginatedQuery): QueryToken[] {
return paginatedQuery.pageKeys.map(
(pageKey) => paginatedQuery.pageKeyToQuery.get(pageKey)!.queryToken
);
}

private allQueryTokens(paginatedQuery: LocalPaginatedQuery): QueryToken[] {
return Array.from(paginatedQuery.pageKeyToQuery.values()).map((sub) => sub.queryToken);
}

private queryTokenForLastPageOfPaginatedQuery(token: PaginatedQueryToken): QueryToken {
const paginatedQuery = this.paginatedQuerySet.get(token);
if (!paginatedQuery) throw new Error('Missing query');
const lastPageKey = paginatedQuery.pageKeys[paginatedQuery.pageKeys.length - 1];
return paginatedQuery.pageKeyToQuery.get(lastPageKey)!.queryToken;
}
}
