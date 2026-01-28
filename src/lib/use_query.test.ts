/**
 * @vitest-environment happy-dom
 */
import { test, describe } from 'vitest';
import { useQuery } from './client.svelte.js';
import { anyApi } from 'convex/server';
import type { FunctionReference } from 'convex/server';

// Type-only tests - these ensure TypeScript compilation works correctly

describe('useQuery types', () => {
  test('Queries with arguments', () => {
    // @ts-expect-error - Should require args
    const makeQuery = (query: FunctionReference<'query', 'public', { x: number }>) => {
      // This should be a type error
      useQuery(query);
    };

    // Valid usage
    const validQuery = () => {
      useQuery(anyApi.myQuery.default, { x: 42 });
    };

    // @ts-expect-error - Wrong arg type
    const wrongType = () => {
      useQuery(anyApi.myQuery.default, { x: 'not a number' });
    };
  });

  test('Queries without arguments', () => {
    // Valid: empty args
    const emptyArgs = () => {
      useQuery(anyApi.myQuery.default, {});
    };

    // Valid: eliding args
    const noArgs = () => {
      useQuery(anyApi.myQuery.default);
    };

    // @ts-expect-error - Adding args when none expected
    const extraArgs = () => {
      useQuery(anyApi.myQuery.default, { x: 1 });
    };
  });

  test('Skip functionality', () => {
    // Valid: using 'skip'
    const withSkip = () => {
      useQuery(anyApi.myQuery.default, 'skip');
    };

    // Valid: conditional skip
    const conditionalSkip = () => {
      const x: number | null = null;
      useQuery(anyApi.myQuery.default, x === null ? 'skip' : { x });
    };
  });
});
