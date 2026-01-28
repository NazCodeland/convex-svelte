// src/lib/queries_observer.ts
import { convexToJson, type Value } from 'convex/values';
import type { PaginatedWatch, Watch } from './client.js';
import type { QueryJournal } from 'convex/browser';
import { type FunctionReference, getFunctionName } from 'convex/server';
import type { RequestForQueries } from './use_queries.svelte.js';
import type { PaginatedQueryResult } from './internal/pagination.js';
import type { SubscribeToPaginatedQueryOptions } from './internal/paginated_query_client.js';

export type { PaginatedQueryResult, SubscribeToPaginatedQueryOptions };

type Identifier = string;
type QuerySignature = string;

// The definition of what the component WANTS
type QueryDefinition = {
	query: FunctionReference<'query'>;
	args: Record<string, Value>;
	paginationOptions?: SubscribeToPaginatedQueryOptions;
};

// The actual running subscription (SHARED between components)
type ActiveWatch = {
	watch: Watch<Value> | PaginatedWatch<Value>;
	unsubscribe: () => void;
	refCount: number;
	signature: QuerySignature;
};

export interface CreateWatch {
	(
		query: FunctionReference<'query'>,
		args: Record<string, Value>,
		options: {
			journal?: QueryJournal;
			paginationOptions?: SubscribeToPaginatedQueryOptions;
		}
	): Watch<Value> | PaginatedWatch<Value>;
}

export class QueriesObserver {
	public createWatch: CreateWatch;

	// Map: Component ID -> What they want
	private queries: Record<Identifier, QueryDefinition>;

	// Map: Query Signature -> The running subscription
	private activeWatches: Record<QuerySignature, ActiveWatch>;

	private listeners: Set<() => void>;

	constructor(createWatch: CreateWatch) {
		this.createWatch = createWatch;
		this.queries = {};
		this.activeWatches = {};
		this.listeners = new Set();
	}

	// Create a unique string key for the query + args
	private makeSignature(def: QueryDefinition): QuerySignature {
		const queryName = getFunctionName(def.query);
		const argsHash = JSON.stringify(convexToJson(def.args));
		const pageHash = def.paginationOptions ? JSON.stringify(def.paginationOptions) : '';
		return `${queryName}::${argsHash}::${pageHash}`;
	}

	setQueries(newQueries: Record<Identifier, QueryDefinition>) {
		const oldIdentifiers = new Set(Object.keys(this.queries));

		for (const identifier of Object.keys(newQueries)) {
			const newDef = newQueries[identifier];
			const newSignature = this.makeSignature(newDef);

			const oldDef = this.queries[identifier];
			const oldSignature = oldDef ? this.makeSignature(oldDef) : null;

			if (newSignature !== oldSignature) {
				// 1. Remove reference to old query (if existed)
				if (oldSignature) {
					this.removeRef(oldSignature);
				}
				// 2. Add reference to new query
				this.addRef(newSignature, newDef);

				// 3. Update internal map
				this.queries[identifier] = newDef;
			}

			oldIdentifiers.delete(identifier);
		}

		// Prune removed queries
		for (const identifier of oldIdentifiers) {
			const oldDef = this.queries[identifier];
			const oldSignature = this.makeSignature(oldDef);
			this.removeRef(oldSignature);
			delete this.queries[identifier];
		}
	}

	subscribe(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}

	getLocalResults(
		queries: RequestForQueries
	): Record<Identifier, Value | undefined | Error | PaginatedQueryResult<Value>> {
		const result: Record<Identifier, Value | Error | undefined | PaginatedQueryResult<Value>> = {};

		for (const identifier of Object.keys(queries)) {
			// Look up what this identifier is supposed to be watching
			const def = this.queries[identifier];
			if (!def) {
				result[identifier] = undefined;
				continue;
			}

			// Find the shared watch via signature
			const signature = this.makeSignature(def);
			const active = this.activeWatches[signature];

			if (!active) {
				result[identifier] = undefined;
				continue;
			}

			try {
				result[identifier] = active.watch.localQueryResult();
			} catch (e) {
				if (e instanceof Error) {
					result[identifier] = e;
				} else {
					throw e;
				}
			}
		}
		return result;
	}

	setCreateWatch(createWatch: CreateWatch) {
// Hot-swap the engine (used for Auth changes)
this.createWatch = createWatch;

// Snapshot current queries with their journals
const currentQueries: Array<{
identifier: string;
def: QueryDefinition;
journal?: any;
}> = [];

for (const identifier of Object.keys(this.queries)) {
const def = this.queries[identifier];
const signature = this.makeSignature(def);
const active = this.activeWatches[signature];
const journal = active && 'journal' in active.watch ? (active.watch as any).journal() : undefined;
currentQueries.push({ identifier, def, journal });
}

// Destroy all old watches
for (const signature of Object.keys(this.activeWatches)) {
this.activeWatches[signature].unsubscribe();
}
this.activeWatches = {};

// Recreate watches with new createWatch function
for (const { identifier, def, journal } of currentQueries) {
const signature = this.makeSignature(def);
if (!this.activeWatches[signature]) {
const { query, args, paginationOptions } = def;
const watch = this.createWatch(query, args, {
...(journal ? { journal } : {}),
...(paginationOptions ? { paginationOptions } : {})
});
const unsubscribe = watch.onUpdate(() => this.notifyListeners());
this.activeWatches[signature] = {
watch,
unsubscribe,
refCount: 1,
signature
};
} else {
// Same signature, just increment ref count
this.activeWatches[signature].refCount++;
}
}
}

	destroy() {
		for (const signature of Object.keys(this.activeWatches)) {
			this.activeWatches[signature].unsubscribe();
		}
		this.activeWatches = {};
		this.queries = {};
		this.listeners = new Set();
	}

	private addRef(signature: QuerySignature, def: QueryDefinition) {
		if (!this.activeWatches[signature]) {
			// FIRST SUBSCRIBER: Create the real network watch
			const { query, args, paginationOptions } = def;

			// Optional: We could pass a journal here if needed
			const watch = this.createWatch(query, args, {
				...(paginationOptions ? { paginationOptions } : {})
			});

			const unsubscribe = watch.onUpdate(() => this.notifyListeners());

			this.activeWatches[signature] = {
				watch,
				unsubscribe,
				refCount: 1,
				signature
			};
		} else {
			// SUBSEQUENT SUBSCRIBER: Just count it
			this.activeWatches[signature].refCount++;
		}
	}

	private removeRef(signature: QuerySignature) {
		const info = this.activeWatches[signature];
		if (!info) return; // Should not happen

		info.refCount--;
		if (info.refCount <= 0) {
			// LAST SUBSCRIBER LEFT: Kill the network watch
			info.unsubscribe();
			delete this.activeWatches[signature];
		}
	}

	private notifyListeners(): void {
		for (const listener of this.listeners) listener();
	}
}

