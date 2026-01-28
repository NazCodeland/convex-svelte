/**
 * @vitest-environment happy-dom
 */
import { test, expect, vi, describe } from 'vitest';
import { QueriesObserver } from './queries_observer.js';
import type { RequestForQueries } from './use_queries.svelte.js';
import FakeWatch from '../test/fake_watch.js';
import { anyApi, type FunctionReference, getFunctionName } from 'convex/server';

describe('useQueries behavior', () => {
  test('Adding a new query', () => {
    const values: Record<string, unknown> = {};
    const createWatch = vi.fn((query: FunctionReference<'query'>) => {
      const watch = new FakeWatch<any>();
      watch.value = values[getFunctionName(query)];
      return watch;
    }) as any;

    const observer = new QueriesObserver(createWatch);
    const listener = vi.fn();
    observer.subscribe(listener);

    // Request 1 query
    let queries: RequestForQueries = {
      query1: {
        query: anyApi.query1.default,
        args: {}
      }
    };
    observer.setQueries(queries);

    // Initially the query is loading (undefined)
    expect(observer.getLocalResults(queries)).toStrictEqual({
      query1: undefined
    });
    expect(createWatch.mock.calls.length).toBe(1);

    // When the query loads, we get the result
    values.query1 = 'query1 result';
    createWatch.mock.results[0].value.setValue('query1 result');
    
    expect(observer.getLocalResults(queries)).toStrictEqual({
      query1: 'query1 result'
    });

    // Add a second query, it's initially loading
    queries = {
      query1: {
        query: anyApi.query1.default,
        args: {}
      },
      query2: {
        query: anyApi.query2.default,
        args: {}
      }
    };
    observer.setQueries(queries);
    
    expect(observer.getLocalResults(queries)).toStrictEqual({
      query1: 'query1 result',
      query2: undefined
    });
    expect(createWatch.mock.calls.length).toBe(2);

    // When the second query resolves, we also get the result
    values.query2 = 'query2 result';
    createWatch.mock.results[1].value.setValue('query2 result');
    
    expect(observer.getLocalResults(queries)).toStrictEqual({
      query1: 'query1 result',
      query2: 'query2 result'
    });

    observer.destroy();
  });

  test('Swapping queries and unsubscribing', () => {
    const createWatch = vi.fn(() => new FakeWatch<any>()) as any;
    
    const observer = new QueriesObserver(createWatch);
    const listener = vi.fn();
    observer.subscribe(listener);

    // Request 1 query
    let queries: RequestForQueries = {
      query: {
        query: anyApi.query1.default,
        args: {}
      }
    };
    observer.setQueries(queries);

    // One watch was created and we're listening to it
    expect(createWatch.mock.calls.length).toBe(1);
    expect(createWatch.mock.results[0].value.numCallbacks()).toBe(1);

    // Switch to a different query
    queries = {
      query1: {
        query: anyApi.query2.default,
        args: {}
      }
    };
    observer.setQueries(queries);

    // Now 2 different watches have been created and we're only listening to the second
    expect(createWatch.mock.calls.length).toBe(2);
    expect(createWatch.mock.results[0].value.numCallbacks()).toBe(0);
    expect(createWatch.mock.results[1].value.numCallbacks()).toBe(1);

    // After destroy, we've unsubscribed to all queries
    observer.destroy();
    expect(createWatch.mock.calls.length).toBe(2);
    expect(createWatch.mock.results[0].value.numCallbacks()).toBe(0);
    expect(createWatch.mock.results[1].value.numCallbacks()).toBe(0);
  });

  test('Local results on initial render', () => {
    const value: string | undefined = 'query1 result';
    const createWatch = vi.fn(() => {
      const watch = new FakeWatch<any>();
      watch.value = value;
      return watch;
    }) as any;

    const observer = new QueriesObserver(createWatch);

    // Request 1 query
    const queries: RequestForQueries = {
      query1: {
        query: anyApi.query1.default,
        args: {}
      }
    };
    observer.setQueries(queries);

    // We immediately get the value
    const result = observer.getLocalResults(queries);
    expect(result.query1).toEqual(value);
    expect(result).toStrictEqual({
      query1: 'query1 result'
    });
    expect(createWatch.mock.calls.length).toBe(1);

    observer.destroy();
  });
});
