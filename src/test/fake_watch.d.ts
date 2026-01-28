import type { QueryJournal } from 'convex/browser';
export default class FakeWatch<T> {
    callbacks: Set<() => void>;
    value: T | undefined;
    journalValue: QueryJournal | undefined;
    constructor();
    setValue(newValue: T | undefined): void;
    setJournal(journal: QueryJournal | undefined): void;
    numCallbacks(): number;
    onUpdate(callback: () => void): () => void;
    localQueryResult(): T | undefined;
    localQueryLogs(): string[] | undefined;
    journal(): QueryJournal | undefined;
}
