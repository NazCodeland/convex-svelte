/* eslint-disable no-console */
import type { Value } from 'convex/values';

export type UdfType = 'query' | 'mutation' | 'action' | 'any';
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const INFO_COLOR = 'color:rgb(0, 145, 255)';

function prefix_for_source(source: UdfType) {
switch (source) {
case 'query': return 'Q';
case 'mutation': return 'M';
case 'action': return 'A';
case 'any': return '?';
}
}

export type Logger = {
logVerbose(...args: any[]): void;
log(...args: any[]): void;
warn(...args: any[]): void;
error(...args: any[]): void;
};

export class DefaultLogger implements Logger {
private _onLogLineFuncs: Record<string, (level: LogLevel, ...args: any[]) => void>;
private _verbose: boolean;

constructor(options: { verbose: boolean }) {
this._onLogLineFuncs = {};
this._verbose = options.verbose;
}

addLogLineListener(func: (level: LogLevel, ...args: any[]) => void): () => void {
let id = Math.random().toString(36).substring(2, 15);
while (this._onLogLineFuncs[id] !== undefined) {
id = Math.random().toString(36).substring(2, 15);
}
this._onLogLineFuncs[id] = func;
return () => {
delete this._onLogLineFuncs[id];
};
}

logVerbose(...args: any[]) {
if (this._verbose) {
for (const func of Object.values(this._onLogLineFuncs)) {
func('debug', `${new Date().toISOString()}`, ...args);
}
}
}

log(...args: any[]) {
for (const func of Object.values(this._onLogLineFuncs)) {
func('info', ...args);
}
}

warn(...args: any[]) {
for (const func of Object.values(this._onLogLineFuncs)) {
func('warn', ...args);
}
}

error(...args: any[]) {
for (const func of Object.values(this._onLogLineFuncs)) {
func('error', ...args);
}
}
}

export function instantiateDefaultLogger(options: { verbose: boolean }): Logger {
const logger = new DefaultLogger(options);
logger.addLogLineListener((level, ...args) => {
switch (level) {
case 'debug': console.debug(...args); break;
case 'info': console.log(...args); break;
case 'warn': console.warn(...args); break;
case 'error': console.error(...args); break;
default: console.log(...args);
}
});
return logger;
}

export function instantiateNoopLogger(options: { verbose: boolean }): Logger {
return new DefaultLogger(options);
}
