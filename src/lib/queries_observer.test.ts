import { test, beforeEach, afterEach, expect, vi, type MockedFunction } from 'vitest';
import { QueriesObserver } from './queries_observer.js';
import type { FunctionReference } from 'convex/server';
import { anyApi, getFunctionName } from 'convex/server';
import type { Value } from 'convex/values';

class FakeWatch<T> {
  value: T | undefined = undefined;
  private callbacks: Set<() => void> = new Set();
  private _journal: any = undefined;

  setValue(value: T) {
    this.value = value;
    this.notifyCallbacks();
  }

  setJournal(journal: any) {
    this._journal = journal;
  }

  journal(): any {
    return this._journal;
  }

  localQueryResult(): T | undefined {
    return this.value;
  }

  onUpdate(callback: () => void): () => void {
    this.callbacks.add(callback);
    return () => {
      this.callbacks.delete(callback);
    };
  }

  numCallbacks(): number {
    return this.callbacks.size;
  }

  private notifyCallbacks() {
    for (const callback of this.callbacks) {
      callback();
    }
  }
}

let queriesObserver: QueriesObserver;
let createWatch: MockedFunction<(query: FunctionReference<'query'>, args: Record<string, Value>) => FakeWatch<any>>;
let listener: MockedFunction<() => void>;

beforeEach(() => {
  createWatch = vi.fn(() => new FakeWatch<any>()) as any;
  queriesObserver = new QueriesObserver(createWatch);
  listener = vi.fn() as any;
  queriesObserver.subscribe(listener);
});

afterEach(() => {
  queriesObserver.destroy();
});

test('getLocalResults', () => {
  const queries = {
    query: {
      query: anyApi.myQuery.default,
      args: {}
    }
  };
  queriesObserver.setQueries(queries);
  expect(queriesObserver.getLocalResults(queries)).toStrictEqual({
    query: undefined
  });
  expect(listener.mock.calls.length).toBe(0);

  createWatch.mock.results[0].value.setValue('query value');
  expect(listener.mock.calls.length).toBe(1);
  createWatch.mockImplementation(() => {
    const watch = new FakeWatch<any>();
    watch.value = 'query value';
    return watch;
  });
  expect(queriesObserver.getLocalResults(queries)).toStrictEqual({
    query: 'query value'
  });
});

test('If the query changes, only stay subscribed to the second query', () => {
  queriesObserver.setQueries({
    query: {
      query: anyApi.myQuery.default,
      args: {}
    }
  });

  queriesObserver.setQueries({
    query: {
      query: anyApi.myQuery2.default,
      args: {}
    }
  });

  expect(listener.mock.calls.length).toBe(0);
  expect(createWatch.mock.calls.length).toBe(2);
  expect(createWatch.mock.results[0].value.numCallbacks()).toBe(0);
  expect(createWatch.mock.results[1].value.numCallbacks()).toBe(1);
});

test('If the query args change, only stay subscribed to the second args', () => {
  queriesObserver.setQueries({
    query: {
      query: anyApi.myQuery.default,
      args: { arg: 'first arg' }
    }
  });

  queriesObserver.setQueries({
    query: {
      query: anyApi.myQuery.default,
      args: { arg: 'new arg' }
    }
  });

  expect(listener.mock.calls.length).toBe(0);
  expect(createWatch.mock.calls.length).toBe(2);
  expect(createWatch.mock.results[0].value.numCallbacks()).toBe(0);
  expect(createWatch.mock.results[1].value.numCallbacks()).toBe(1);
});

test('If the query does not change, we only have one subscription', () => {
  queriesObserver.setQueries({
    query: {
      query: anyApi.myQuery.default,
      args: { arg1: 'arg1', arg2: 1, arg3: {} }
    }
  });
  expect(createWatch.mock.calls.length).toBe(1);
  expect(createWatch.mock.results[0].value.numCallbacks()).toBe(1);

  queriesObserver.setQueries({
    query: {
      query: anyApi.myQuery.default,
      args: { arg1: 'arg1', arg2: 1, arg3: {} }
    }
  });
  expect(createWatch.mock.calls.length).toBe(1);
  expect(createWatch.mock.results[0].value.numCallbacks()).toBe(1);
});

test('destroy unsubscribes from all queries', async () => {
  queriesObserver.setQueries({
    query: {
      query: anyApi.myQuery.default,
      args: {}
    }
  });

  queriesObserver.destroy();

  expect(createWatch.mock.calls.length).toBe(1);
  expect(createWatch.mock.results[0].value.numCallbacks()).toBe(0);
});

test('swapping createWatch recreates subscriptions', async () => {
  queriesObserver.setQueries({
    query: {
      query: anyApi.myQuery.default,
      args: {}
    }
  });
  expect(createWatch.mock.calls.length).toBe(1);
  expect(createWatch.mock.results[0].value.numCallbacks()).toBe(1);
  createWatch.mock.results[0].value.setJournal('query journal');

  const createWatch2 = vi.fn(() => new FakeWatch<any>()) as any;
  queriesObserver.setCreateWatch(createWatch2);

  expect(createWatch.mock.calls.length).toBe(1);
  expect(createWatch.mock.results[0].value.numCallbacks()).toBe(0);

  expect(createWatch2.mock.calls.length).toBe(1);
  expect(createWatch2.mock.results[0].value.numCallbacks()).toBe(1);
  expect(createWatch2.mock.calls[0]).toEqual([
    anyApi.myQuery.default,
    {},
    { journal: 'query journal' }
  ]);
});
