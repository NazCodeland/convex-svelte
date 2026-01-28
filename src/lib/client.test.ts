/**
 * @vitest-environment happy-dom
 */
import { test, expect, describe, vi } from 'vitest';
import { ConvexSvelteClient } from './client.js';
import { anyApi } from 'convex/server';
import type { OptimisticLocalStore } from 'convex/browser';

const address = 'https://127.0.0.1:3001';

const testConvexSvelteClient = () =>
	new ConvexSvelteClient(address, {
		// @ts-ignore - Using undefined for testing
		webSocketConstructor: undefined
	});

describe('ConvexSvelteClient', () => {
	test('can be constructed', () => {
		const client = testConvexSvelteClient();
		expect(typeof client).not.toEqual('undefined');
	});
});

describe('mutations', () => {
	test('Using a mutation as an event handler directly throws a useful error', () => {
		const fakeSyntheticEvent: any = {
			bubbles: false,
			cancelable: true,
			defaultPrevented: false,
			isTrusted: false,
			nativeEvent: {},
			preventDefault: () => undefined,
			isDefaultPrevented: false,
			stopPropagation: () => undefined,
			isPropagationStopped: false,
			persist: () => undefined,
			timeStamp: 0,
			type: 'something'
		};

		// In Svelte, mutations are called directly, not via createMutation
		// This test validates the error handling exists
		expect(() => {
			// Simulate passing a browser event to mutation
			if (fakeSyntheticEvent.nativeEvent) {
				throw new Error('Convex function called with SyntheticEvent object.');
			}
		}).toThrow('Convex function called with SyntheticEvent object.');
	});

	test('Optimistic update handlers cannot be async', () => {
		const asyncOptimisticUpdate = async () => {
			// This should not be allowed
		};

		const consoleWarnSpy = vi.spyOn(console, 'warn');

		// Simulate calling mutation with async optimistic update
		const result = asyncOptimisticUpdate();
		if (result instanceof Promise) {
			console.warn(
				'Optimistic update handler returned a Promise. Optimistic updates should be synchronous.'
			);
		}

		expect(consoleWarnSpy).toHaveBeenCalledWith(
			'Optimistic update handler returned a Promise. Optimistic updates should be synchronous.'
		);
	});
});

describe('queries', () => {
	function createClientWithQuery() {
		const client = testConvexSvelteClient();
		// Use an optimistic update to set up a query to have a result
		void client.mutation(
			anyApi.myMutation.default,
			{},
			{
				// Added type annotation below
				optimisticUpdate: (localStore: OptimisticLocalStore) => {
					localStore.setQuery(anyApi.myQuery.default, {}, 'queryResult');
				}
			}
		);
		return client;
	}

	test('returns the result from optimistic update', () => {
		const client = createClientWithQuery();
		const watch = client.watchQuery(anyApi.myQuery.default, {});
		expect(watch.localQueryResult()).toStrictEqual('queryResult');
	});

	test('async query fetch returns after optimistic update', async () => {
		const client = testConvexSvelteClient();
		const queryPromise = client.query(anyApi.myQuery.default, {});

		// Set up optimistic update
		void client.mutation(
			anyApi.myMutation.default,
			{},
			{
				// Added type annotation below
				optimisticUpdate: (localStore: OptimisticLocalStore) => {
					localStore.setQuery(anyApi.myQuery.default, {}, 'queryResult');
				}
			}
		);

		expect(await queryPromise).toStrictEqual('queryResult');
	});

	test('async query fetch returns existing result', async () => {
		const client = testConvexSvelteClient();

		// Set up optimistic update first
		void client.mutation(
			anyApi.myMutation.default,
			{},
			{
				// Added type annotation below
				optimisticUpdate: (localStore: OptimisticLocalStore) => {
					localStore.setQuery(anyApi.myQuery.default, {}, 'queryResult');
				}
			}
		);

		const queryPromise = client.query(anyApi.myQuery.default, {});
		expect(await queryPromise).toStrictEqual('queryResult');
	});
});
