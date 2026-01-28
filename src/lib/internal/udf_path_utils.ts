import { convexToJson, type Value } from 'convex/values';

export type QueryToken = string;
export type PaginatedQueryToken = string;

// Simplified implementation of internal Convex logic
export function canonicalizeUdfPath(path: string): string {
return path;
}

export function serializePaginatedPathAndArgs(
path: string,
args: Record<string, Value>,
paginationOptions: { initialNumItems: number; id: number }
): string {
const argsJson = convexToJson(args);
const optsJson = convexToJson(paginationOptions as any);
return JSON.stringify({ path, args: argsJson, opts: optsJson });
}
