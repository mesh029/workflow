type CacheRecord<T> = {
  value: T;
  expiresAt: number;
};

export class DecisionCache<T> {
  private readonly store = new Map<string, CacheRecord<T>>();

  constructor(private readonly ttlMs: number) {}

  get(key: string): T | undefined {
    const record = this.store.get(key);
    if (!record) return undefined;
    if (record.expiresAt < Date.now()) {
      this.store.delete(key);
      return undefined;
    }
    return record.value;
  }

  set(key: string, value: T) {
    this.store.set(key, {
      value,
      expiresAt: Date.now() + this.ttlMs,
    });
  }

  delete(key: string) {
    this.store.delete(key);
  }
}
