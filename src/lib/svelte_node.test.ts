/**
 * @vitest-environment node
 */
import { test, expect } from 'vitest';
import { Long } from '../browser/sync/long.js';
import { ConvexSvelteClient } from './client.js';
import type { ClientMessage, QuerySetModification, WireServerMessage } from '../browser/sync/protocol.js';
import { nodeWebSocket, withInMemoryWebSocket } from '../browser/sync/client_node_test_helpers.js';
import { anyApi } from 'convex/server';

const testSvelteClient = (address: string) =>
  new ConvexSvelteClient(address, {
    webSocketConstructor: nodeWebSocket,
    unsavedChangesWarning: false
  });

test('ConvexSvelteClient ends subscriptions on close', async () => {
  await withInMemoryWebSocket(async ({ address, receive, send }) => {
    const client = testSvelteClient(address);
    const watch = client.watchQuery(anyApi.myQuery.default, {});
    let timesCallbackRan = 0;
    watch.onUpdate(() => timesCallbackRan++);

    expect((await receive()).type).toEqual('Connect');
    const modify = expectQuerySetModification(await receive());
    expect(modify.modifications).toEqual([
      {
        args: [{}],
        queryId: 0,
        type: 'Add',
        udfPath: 'myQuery:default'
      }
    ]);
    expect(timesCallbackRan).toEqual(0);

    send(transition());

    // After the callback has been registered but before the callback has been
    // run, close the client.
    const closePromise = client.close();

    expect(timesCallbackRan).toEqual(0);

    // After the internal client has closed, say nothing.
    await closePromise;
    expect(timesCallbackRan).toEqual(0);
  });
});

const expectQuerySetModification = (message: ClientMessage): QuerySetModification => {
  expect(message.type).toEqual('ModifyQuerySet');
  if (message.type !== 'ModifyQuerySet') throw new Error('Wrong message!');
  return message;
};

function transition(): WireServerMessage {
  return {
    type: 'Transition',
    startVersion: { querySet: 0, identity: 0, ts: Long.fromNumber(0) },
    endVersion: { querySet: 1, identity: 0, ts: Long.fromNumber(1) },
    modifications: [
      {
        type: 'QueryUpdated',
        queryId: 0,
        value: 0.0,
        logLines: [],
        journal: null
      }
    ]
  };
}
