import type { QueryJournal } from 'convex/browser';

export default class FakeWatch<T> {
  callbacks: Set<() => void>;
  value: T | undefined;
  journalValue: QueryJournal | undefined;

  constructor() {
    this.callbacks = new Set();
    this.value = undefined;
    this.journalValue = undefined;
  }

  setValue(newValue: T | undefined) {
    this.value = newValue;
    for (const callback of this.callbacks) {
      callback();
    }
  }

  setJournal(journal: QueryJournal | undefined) {
    this.journalValue = journal;
  }

  numCallbacks(): number {
    return this.callbacks.size;
  }

  onUpdate(callback: () => void) {
    this.callbacks.add(callback);
    return () => {
      this.callbacks.delete(callback);
      if (this.numCallbacks() === 0) {
        this.journalValue = undefined;
      }
    };
  }

  localQueryResult(): T | undefined {
    return this.value;
  }

  localQueryLogs(): string[] | undefined {
    return undefined;
  }

  journal(): QueryJournal | undefined {
    return this.journalValue;
  }
}
