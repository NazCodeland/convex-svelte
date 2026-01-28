// convex-svelte/src/lib/ConvexAuthState.test.ts
/**
 * @vitest-environment happy-dom
 */
import { expect, vi, test, describe, afterEach } from 'vitest';
import { ConvexSvelteClient } from './client.js';
import { jwtEncode } from '../vendor/jwt-encode/index.js';

// Mock timers to control token expiration and refetch scheduling
vi.useFakeTimers();

const flushPromises = async () => {
	// Advancing timers helps resolve pending promises that are waiting on setImmediate/setTimeout
	await vi.advanceTimersByTimeAsync(0);
};

function mockServerConfirmsAuth(client: ConvexSvelteClient, oldIdentityVersion: number) {
	const syncClient = client.sync as any;
	const querySetVersion = syncClient['remoteQuerySet']['version'];
	syncClient['authenticationManager'].onTransition({
		type: 'Transition',
		startVersion: {
			...querySetVersion,
			identity: oldIdentityVersion
		},
		endVersion: {
			...querySetVersion,
			identity: oldIdentityVersion + 1
		},
		modifications: []
	});
}

describe('ConvexSvelteClient auth', () => {
	// Clean up timers after each test to prevent side effects
	afterEach(() => {
		vi.clearAllTimers();
	});

	test('setAuth legacy signature typechecks and does not throw', async () => {
		const convex = new ConvexSvelteClient('https://127.0.0.1:3001');
		await convex.setAuth(async () => 'foo');
		expect(true).toBe(true);
	});

	test('Tokens must be valid JWT', async () => {
		const client = new ConvexSvelteClient('https://127.0.0.1:3001');
		const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {
			// Do nothing
		});

		let tokenId = 0;
		client.setAuth(
			async () => 'foo' + tokenId++, // simulate a new token on every fetch
			() => {
				// Do nothing
			}
		);

		// Wait for token
		await flushPromises();

		// Server confirms it
		mockServerConfirmsAuth(client, 0);

		// Wait for token with `forceRefreshToken: true`
		await flushPromises();

		// Server confirms it
		mockServerConfirmsAuth(client, 1);

		expect(consoleSpy).toHaveBeenCalledWith(
			'Auth token is not a valid JWT, cannot refetch the token'
		);
		consoleSpy.mockRestore();
	});

	test('Tokens are used to schedule refetch', async () => {
		const client = new ConvexSvelteClient('https://127.0.0.1:3001');
		const tokenLifetimeSeconds = 60;
		let tokenId = 0;
		const tokenFetcher = vi.fn(async () =>
			jwtEncode(
				{ iat: 1234500, exp: 1234500 + tokenLifetimeSeconds },
				'secret' + tokenId++ // simulate a new token on every fetch
			)
		);
		client.setAuth(tokenFetcher, () => {
			// Do nothing
		});

		// Wait for token
		await flushPromises();

		// Server confirms it
		mockServerConfirmsAuth(client, 0);

		// Wait for token with `forceRefreshToken: true`
		await flushPromises();

		// Confirm refetched token
		mockServerConfirmsAuth(client, 1);

		expect(tokenFetcher).toHaveBeenCalledTimes(2);

		// Check that next refetch happens in time
		// Advance time by the token lifetime to trigger the scheduled refetch
		await vi.advanceTimersByTimeAsync(tokenLifetimeSeconds * 1000);

		expect(tokenFetcher).toHaveBeenCalledTimes(3);
	});
});
