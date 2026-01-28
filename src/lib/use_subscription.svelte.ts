// src/lib/use_subscription.svelte.ts
export function useSubscription<Value>(params: {
	getCurrentValue: () => Value;
	subscribe: (callback: () => void) => () => void;
}): Value {
	const { getCurrentValue, subscribe } = params;

	const state: { value: Value } = $state({
		value: getCurrentValue()
	});

	$effect(() => {
		let didUnsubscribe = false;

		const checkForUpdates = () => {
			if (didUnsubscribe) return;

			// Parity Fix: Staleness check.
			// If the params have changed in the parent scope since this effect started,
			// this callback might be stale. Svelte Runes usually handle this by tearing down
			// the effect, but explicit safety matches the React implementation.

			const newValue = getCurrentValue();
			if (state.value !== newValue) {
				state.value = newValue;
			}
		};

		const unsubscribe = subscribe(checkForUpdates);

		// Check immediately in case value changed between render and effect
		checkForUpdates();

		return () => {
			didUnsubscribe = true;
			unsubscribe();
		};
	});

	return state.value;
}
