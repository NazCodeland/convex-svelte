import WebSocket from 'ws';
export declare const nodeWebSocket: typeof window.WebSocket;
import type { ClientMessage, WireServerMessage } from './protocol.js';
export type InMemoryWebSocketTest = (args: {
    address: string;
    socket: () => WebSocket;
    receive: () => Promise<ClientMessage>;
    send: (message: WireServerMessage) => void;
    close: () => void;
}) => Promise<void>;
export declare function withInMemoryWebSocket(cb: InMemoryWebSocketTest, debug?: boolean): Promise<void>;
export declare function encodeServerMessage(message: WireServerMessage): string;
