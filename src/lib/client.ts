// src/lib/client.ts
import {
	BaseConvexClient,
	type BaseConvexClientOptions,
	type ConnectionState,
	type OptimisticUpdate
} from 'convex/browser';
import { type Value } from 'convex/values';
import {
	type FunctionArgs,
	type FunctionReference,
	type FunctionReturnType,
	getFunctionName
} from 'convex/server';
import {
	instantiateDefaultLogger,
	instantiateNoopLogger,
	type Logger
} from './internal/logging.js';
import {
	PaginatedQueryClient,
	type ExtendedTransition
} from './internal/paginated_query_client.js';
import type { PaginatedQueryResult } from './internal/pagination.js';
import type { PaginatedQueryToken, QueryToken } from './internal/udf_path_utils.js';

const DEFAULT_EXTEND_SUBSCRIPTION_FOR = 5_000;

export type AuthTokenFetcher = (args: { forceRefreshToken: boolean }) => Promise<string | null>;
export type UserIdentityAttributes = { [key: string]: any };

export interface Watch<T> {
	onUpdate(callback: () => void): () => void;
	localQueryResult(): T | undefined;
	localQueryLogs(): string[] | undefined;
	journal(): any | undefined;
}

export interface PaginatedWatch<T> {
	onUpdate(callback: () => void): () => void;
	localQueryResult(): PaginatedQueryResult<T> | undefined;
}

export interface WatchQueryOptions {
	journal?: any;
	componentPath?: string;
}

export interface WatchPaginatedQueryOptions {
	initialNumItems: number;
	id: number;
	componentPath?: string;
}

export interface MutationOptions<Args extends Record<string, Value>> {
	optimisticUpdate?: OptimisticUpdate<Args> | undefined;
}

export interface ConvexSvelteClientOptions extends BaseConvexClientOptions {
	logger?: Logger | boolean;
}

export interface ConvexQueryOptions<Query extends FunctionReference<'query'>> {
	query: Query;
	args?: FunctionArgs<Query>;
	extendSubscriptionFor?: number;
}

export class ConvexSvelteClient {
	private address: string;
	private _logger: Logger;
	private _sync: BaseConvexClient | undefined;
	private _paginatedQueryClient: PaginatedQueryClient | undefined;
	private listeners = new Map<QueryToken | PaginatedQueryToken, Set<() => void>>();
	private closed = false;
	private options: ConvexSvelteClientOptions;
	private adminAuth?: string;
	private fakeUserIdentity?: UserIdentityAttributes;

	constructor(address: string, options?: ConvexSvelteClientOptions) {
		if (address === undefined) throw new Error('No address provided.');
		if (typeof address !== 'string' || !address.includes('://')) {
			throw new Error(`Invalid address: ${address}`);
		}
		this.address = address;
		this._logger =
			options?.logger === false
				? instantiateNoopLogger({ verbose: options?.verbose ?? false })
				: options?.logger !== true && options?.logger
					? options.logger
					: instantiateDefaultLogger({ verbose: options?.verbose ?? false });
		this.options = { ...options, logger: this._logger };
	}

	get url() {
		return this.address;
	}
	get logger() {
		return this._logger;
	}

	get sync(): BaseConvexClient {
		if (this.closed) throw new Error('Client is closed.');
		if (this._sync) return this._sync;
		this._sync = new BaseConvexClient(this.address, () => {}, this.options);
		if (this.adminAuth) {
			(this._sync as any).setAdminAuth(this.adminAuth, this.fakeUserIdentity);
		}
		this._paginatedQueryClient = new PaginatedQueryClient(this._sync, (transition) =>
			this.handleTransition(transition)
		);
		return this._sync;
	}

	get paginatedQueryClient() {
		this.sync;
		if (!this._paginatedQueryClient) throw new Error('Paginated client failed to init');
		return this._paginatedQueryClient;
	}

	private handleTransition(transition: ExtendedTransition) {
		const simple = transition.queries.map((q) => q.token);
		const paginated = transition.paginatedQueries.map((q) => q.token);
		const allTokens = [...simple, ...paginated];
		for (const token of allTokens) {
			const callbacks = this.listeners.get(token);
			if (callbacks) callbacks.forEach((cb) => cb());
		}
	}

	setAuth(fetchToken: AuthTokenFetcher, onChange?: (isAuthenticated: boolean) => void) {
		this.sync.setAuth(fetchToken, onChange || (() => {}));
	}

	clearAuth() {
		this.sync.clearAuth();
	}

	setAdminAuth(token: string, identity?: UserIdentityAttributes) {
		this.adminAuth = token;
		this.fakeUserIdentity = identity;
		if (this._sync) (this._sync as any).setAdminAuth(token, identity);
	}

	watchQuery<Query extends FunctionReference<'query'>>(
		query: Query,
		args: FunctionArgs<Query>,
		options: WatchQueryOptions = {}
	): Watch<FunctionReturnType<Query>> {
		const name = getFunctionName(query);
		return {
			onUpdate: (callback) => {
				const { queryToken, unsubscribe } = this.sync.subscribe(name, args, options);
				this.addListener(queryToken, callback);
				return () => {
					this.removeListener(queryToken, callback);
					unsubscribe();
				};
			},
			localQueryResult: () => (this._sync ? this._sync.localQueryResult(name, args) : undefined),
			// Fix: Cast to any because localQueryLogs is internal/protected in BaseConvexClient
			localQueryLogs: () =>
				this._sync ? (this._sync as any).localQueryLogs(name, args) : undefined,
			journal: () => (this._sync ? this._sync.queryJournal(name, args) : undefined)
		};
	}

	prewarmQuery<Query extends FunctionReference<'query'>>(queryOptions: ConvexQueryOptions<Query>) {
		const extendSubscriptionFor =
			queryOptions.extendSubscriptionFor ?? DEFAULT_EXTEND_SUBSCRIPTION_FOR;
		const watch = this.watchQuery(queryOptions.query, queryOptions.args || ({} as any));
		const unsubscribe = watch.onUpdate(() => {});
		setTimeout(unsubscribe, extendSubscriptionFor);
	}

	watchPaginatedQuery<Query extends FunctionReference<'query'>>(
		query: Query,
		args: FunctionArgs<Query>,
		options: WatchPaginatedQueryOptions
	): PaginatedWatch<FunctionReturnType<Query>> {
		const name = getFunctionName(query);
		return {
			onUpdate: (callback) => {
				const { paginatedQueryToken, unsubscribe } = this.paginatedQueryClient.subscribe(
					name,
					args,
					options
				);
				this.addListener(paginatedQueryToken, callback);
				return () => {
					this.removeListener(paginatedQueryToken, callback);
					unsubscribe();
				};
			},
			localQueryResult: () => this.paginatedQueryClient.localQueryResult(name, args, options) as any
		};
	}

	async query<Query extends FunctionReference<'query'>>(
		query: Query,
		args: FunctionArgs<Query>
	): Promise<FunctionReturnType<Query>> {
		const watch = this.watchQuery(query, args);
		const existing = watch.localQueryResult();
		if (existing !== undefined) return existing;
		return new Promise((resolve, reject) => {
			const unsubscribe = watch.onUpdate(() => {
				unsubscribe();
				try {
					const res = watch.localQueryResult();
					if (res === undefined) reject(new Error('No result'));
					else resolve(res);
				} catch (e) {
					reject(e);
				}
			});
		});
	}

	mutation<Mutation extends FunctionReference<'mutation'>>(
		mutation: Mutation,
		args: FunctionArgs<Mutation>,
		options?: any
	): Promise<FunctionReturnType<Mutation>> {
		return this.sync.mutation(getFunctionName(mutation), args, options);
	}

	action<Action extends FunctionReference<'action'>>(
		action: Action,
		args: FunctionArgs<Action>
	): Promise<FunctionReturnType<Action>> {
		return this.sync.action(getFunctionName(action), args);
	}

	connectionState(): ConnectionState {
		return this.sync.connectionState();
	}

	subscribeToConnectionState(cb: (connectionState: ConnectionState) => void): () => void {
		return this.sync.subscribeToConnectionState(cb);
	}

	async close() {
		this.closed = true;
		this.listeners.clear();
		this._paginatedQueryClient = undefined;
		if (this._sync) {
			await this._sync.close();
			this._sync = undefined;
		}
	}

	private addListener(token: string, callback: () => void) {
		let set = this.listeners.get(token);
		if (!set) {
			set = new Set();
			this.listeners.set(token, set);
		}
		set.add(callback);
	}

	private removeListener(token: string, callback: () => void) {
		if (this.closed) return;
		const set = this.listeners.get(token);
		if (set) {
			set.delete(callback);
			if (set.size === 0) this.listeners.delete(token);
		}
	}
}
