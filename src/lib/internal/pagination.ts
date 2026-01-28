import type { Value } from 'convex/values';

export type PaginationStatus =
| 'LoadingFirstPage'
| 'CanLoadMore'
| 'LoadingMore'
| 'Exhausted';

export type PaginatedQueryResult<T> = {
results: T[];
status: PaginationStatus;
loadMore: LoadMoreOfPaginatedQuery;
};

export type LoadMoreOfPaginatedQuery = (numItems: number) => boolean;

// Helper to cast raw values to PaginationResult
export function asPaginationResult(value: Value): any {
if (
typeof value !== 'object' ||
value === null ||
!Array.isArray((value as any).page) ||
typeof (value as any).isDone !== 'boolean' ||
typeof (value as any).continueCursor !== 'string'
) {
throw new Error(`Not a valid paginated query result: ${value?.toString()}`);
}
return value;
}
