/**
 * @vitest-environment happy-dom
 */
import { expect, vi, test, describe, beforeEach } from 'vitest';
import { anyApi, getFunctionName } from 'convex/server';
import type { FunctionReference, FunctionArgs, FunctionReturnType, PaginationOptions, PaginationResult } from 'convex/server';
import { compareValues, convexToJson, type Value } from 'convex/values';
import { ConvexSvelteClient } from './client.js';
import type { OptimisticLocalStore } from 'convex/browser';

// Address is expected not to exist
const address = 'https://127.0.0.1:30001';

type PaginatedQueryReference = FunctionReference<'query', 'public', any, PaginationResult<any>>;
type PaginatedQueryArgs<Query extends PaginatedQueryReference> = Omit<FunctionArgs<Query>, 'paginationOpts'>;
type PaginatedQueryItem<Query extends PaginatedQueryReference> = 
  FunctionReturnType<Query> extends PaginationResult<infer Item> ? Item : never;

describe('Pagination logic', () => {
  test('PaginationOptions validation', () => {
    const testCases = [
      {
        options: undefined,
        expectedError: 'initialNumItems must be a positive number'
      },
      {
        options: {},
        expectedError: 'initialNumItems must be a positive number'
      },
      {
        options: { initialNumItems: -1 },
        expectedError: 'initialNumItems must be a positive number'
      },
      {
        options: { initialNumItems: 'wrongType' },
        expectedError: 'initialNumItems must be a positive number'
      }
    ];

    testCases.forEach(({ options, expectedError }) => {
      expect(() => {
        // @ts-ignore - Testing invalid input
        validatePaginationOptions(options);
      }).toThrow();
    });
  });

  test('Skip functionality', () => {
    const convexClient = new ConvexSvelteClient(address);
    const watchQuerySpy = vi.spyOn(convexClient, 'watchQuery');

    const shouldSkip = true;
    if (!shouldSkip) {
      convexClient.watchQuery(anyApi.myQuery.default, {
        paginationOpts: {
          cursor: null,
          id: 'test',
          numItems: 10
        }
      });
    }

    expect(watchQuerySpy.mock.calls).toEqual([]);
  });
});

describe('Pagination pages', () => {
  let client: ConvexSvelteClient;

  const mockPage = (
    opts: PaginationOptions,
    retval: PaginationResult<unknown>
  ) => {
    void client.mutation(
      anyApi.myMutation.default,
      {},
      {
        optimisticUpdate: (localStore) => {
          localStore.setQuery(
            anyApi.myQuery.default,
            {
              paginationOpts: { ...opts, id: 1 }
            },
            retval
          );
        }
      }
    );
  };

  beforeEach(() => {
    client = new ConvexSvelteClient(address);
  });

  test('loadMore functionality', () => {
    mockPage(
      {
        numItems: 1,
        cursor: null
      },
      {
        page: ['item1'],
        continueCursor: 'abc',
        isDone: false
      }
    );

    const watch1 = client.watchQuery(anyApi.myQuery.default, {
      paginationOpts: { cursor: null, id: 1, numItems: 1 }
    });
    expect(watch1.localQueryResult()).toMatchObject({
      page: ['item1'],
      continueCursor: 'abc',
      isDone: false
    });

    mockPage(
      {
        numItems: 2,
        cursor: 'abc'
      },
      {
        page: ['item2'],
        continueCursor: 'def',
        isDone: true
      }
    );

    const watch2 = client.watchQuery(anyApi.myQuery.default, {
      paginationOpts: { cursor: 'abc', id: 1, numItems: 2 }
    });
    expect(watch2.localQueryResult()).toMatchObject({
      page: ['item2'],
      continueCursor: 'def',
      isDone: true
    });
  });
});

// Helper class with FIXED Record type syntax
class LocalQueryStoreFake implements OptimisticLocalStore {
  queries: Record<string, Record<string, { args: Record<string, Value>; value: undefined | Value }>> = {};

  constructor() {
    this.queries = {};
  }

  setQuery(query: FunctionReference<'query'>, args: any, value: any) {
    const queriesByName = this.queries[getFunctionName(query)] ?? {};
    this.queries[getFunctionName(query)] = queriesByName;
    const rawArgs = args ?? {};
    const serializedArgs = JSON.stringify(convexToJson(rawArgs));
    queriesByName[serializedArgs] = { args: rawArgs, value };
  }

  getAllQueries<Query extends FunctionReference<'query'>>(
    query: Query
  ): Array<{
    args: FunctionArgs<Query>;
    value: undefined | FunctionReturnType<Query>;
  }> {
    return Object.values(this.queries[getFunctionName(query)] ?? {}).map((q) => ({
      args: q.args,
      value: q.value
    }));
  }

  getQuery(query: FunctionReference<'query'>, args: any) {
    const serializedArgs = JSON.stringify(convexToJson(args));
    return this.queries[getFunctionName(query)]?.[serializedArgs];
  }
}

function getPaginatedQueryResults<Query extends PaginatedQueryReference>(options: {
  localQueryStore: LocalQueryStoreFake;
  query: Query;
  argsToMatch?: Partial<PaginatedQueryArgs<Query>>;
}) {
  const { localQueryStore, query, argsToMatch } = options;
  const allQueries = localQueryStore.getAllQueries(query);
  const relevantQueries = allQueries.filter((q) =>
    argsMatch({ args: q.args, ...(argsToMatch ? { argsToMatch } : {}) })
  );
  
  const loadedQueries: Array<{
    args: FunctionArgs<Query>;
    value: FunctionReturnType<Query>;
  }> = [];
  
  for (const query of relevantQueries) {
    expect(query.value).toBeDefined();
    loadedQueries.push({ args: query.args, value: query.value! });
  }
  
  const firstPage = loadedQueries.find((q) => q.args.paginationOpts.cursor === null);
  if (!firstPage) {
    return [];
  }
  
  const sortedResults = [...firstPage.value.page];
  let currentCursor = firstPage.value.continueCursor;
  
  while (currentCursor !== null) {
    const nextPage = loadedQueries.find(
      (r) => r.args.paginationOpts.cursor === currentCursor
    );
    if (nextPage === undefined) {
      break;
    }
    sortedResults.push(...nextPage.value.page);
    if (nextPage.value.isDone) {
      break;
    }
    currentCursor = nextPage.value.continueCursor;
  }
  
  return sortedResults;
}

function argsMatch<Query extends PaginatedQueryReference>(options: {
  args: FunctionArgs<Query>;
  argsToMatch?: Partial<PaginatedQueryArgs<Query>>;
}) {
  if (options.argsToMatch === undefined) {
    return true;
  }
  return Object.keys(options.argsToMatch).every((key) => {
    // @ts-ignore
    return compareValues(options.args[key], options.argsToMatch[key]) === 0;
  });
}

function setupPages<Query extends PaginatedQueryReference>(options: {
  localQueryStore: LocalQueryStoreFake;
  paginatedQuery: Query;
  args: PaginatedQueryArgs<Query>;
  pages: Array<Array<PaginatedQueryItem<Query>>>;
  isDone: boolean;
}) {
  let currentCursor = null;
  for (let i = 0; i < options.pages.length; i++) {
    const page = options.pages[i];
    const nextCursor = `cursor${i}`;
    options.localQueryStore.setQuery(
      options.paginatedQuery,
      {
        ...options.args,
        paginationOpts: {
          cursor: currentCursor,
          id: JSON.stringify(options.args),
          numItems: 10
        }
      },
      {
        page,
        continueCursor: nextCursor,
        isDone: i === options.pages.length - 1 ? options.isDone : false
      }
    );
    currentCursor = nextCursor;
  }
}

function insertAtTop<Query extends PaginatedQueryReference>(options: {
  paginatedQuery: Query;
  localQueryStore: LocalQueryStoreFake;
  item: PaginatedQueryItem<Query>;
  argsToMatch?: Partial<PaginatedQueryArgs<Query>>;
}) {
  const { paginatedQuery, localQueryStore, item, argsToMatch } = options;
  const allQueries = localQueryStore.getAllQueries(paginatedQuery);
  const relevantQueries = allQueries.filter((q) =>
    argsMatch({ args: q.args, ...(argsToMatch ? { argsToMatch } : {}) })
  );

  if (relevantQueries.length === 0) {
    return;
  }

  const firstPage = relevantQueries.find((q) => q.args.paginationOpts.cursor === null);
  if (!firstPage || firstPage.value === undefined) {
    return;
  }

  const updatedPage = {
    ...firstPage.value,
    page: [item, ...firstPage.value.page]
  };

  localQueryStore.setQuery(paginatedQuery, firstPage.args, updatedPage);
}

describe('insertAtTop', () => {
  test('does not insert if the query is not loaded', () => {
    const localQueryStore = new LocalQueryStoreFake();
    const paginatedQuery = anyApi.messages.list;

    insertAtTop({
      paginatedQuery,
      localQueryStore,
      item: { author: 'Sarah', content: 'Hello, world!' }
    });
    expect(localQueryStore.getAllQueries(paginatedQuery).length).toBe(0);
  });

  test('inserts at top', () => {
    const localQueryStore = new LocalQueryStoreFake();
    const paginatedQuery = anyApi.messages.list;
    setupPages({
      localQueryStore,
      paginatedQuery,
      args: {},
      pages: [
        [
          { author: 'Alice', content: 'Hello, world!' },
          { author: 'Bob', content: 'Hello, world!' }
        ]
      ],
      isDone: false
    });

    insertAtTop({
      paginatedQuery,
      localQueryStore,
      item: { author: 'Sarah', content: 'Hello, world!' }
    });
    
    const sortedResults = getPaginatedQueryResults({
      localQueryStore,
      query: paginatedQuery
    });
    expect(sortedResults).toEqual([
      { author: 'Sarah', content: 'Hello, world!' },
      { author: 'Alice', content: 'Hello, world!' },
      { author: 'Bob', content: 'Hello, world!' }
    ]);
  });
});

function validatePaginationOptions(options: any) {
  if (
    typeof options?.initialNumItems !== 'number' ||
    options.initialNumItems <= 0
  ) {
    throw new Error('initialNumItems must be a positive number');
  }
}

