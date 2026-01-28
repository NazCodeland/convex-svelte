// src/lib/useMutation.ts
import type { FunctionReference, FunctionArgs, FunctionReturnType } from 'convex/server';
import type { OptimisticUpdate } from 'convex/browser';
import { useConvexClient } from './context.js';
import type { MutationOptions } from './client.js';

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
		return await client.mutation(mutation, args, options);
	};

	mutator.withOptimisticUpdate = (optimisticUpdate: OptimisticUpdate<FunctionArgs<Mutation>>) => {
		const optimisticMutator = async (args: FunctionArgs<Mutation>) => {
			return await client.mutation(mutation, args, { optimisticUpdate });
		};
		optimisticMutator.withOptimisticUpdate = mutator.withOptimisticUpdate;
		return optimisticMutator as SvelteMutation<Mutation>;
	};

	return mutator as SvelteMutation<Mutation>;
}
