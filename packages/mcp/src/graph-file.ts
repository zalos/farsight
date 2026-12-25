import { statSync } from 'node:fs';

export type GraphFileChange<T> = { state: 'reloaded'; previous: T; current: T } | { state: 'stale'; current: T };

/** A stable file costs one stat per call. Failed or racing writes never replace the loaded value. */
export class GraphFile<T> {
  current: T;
  private identity: string;

  constructor(
    private readonly path: string,
    private readonly load: () => T,
    private readonly identify = () => {
      const s = statSync(path, { bigint: true });
      return `${s.ino}:${s.size}:${s.mtimeNs}:${s.ctimeNs}`;
    },
  ) {
    this.identity = identify();
    this.current = load();
  }

  check(force = false): GraphFileChange<T> | undefined {
    try {
      const before = this.identify();
      if (!force && before === this.identity) return undefined;
      const current = this.load();
      // An external writer may have replaced the file while it was being read.
      if (before !== this.identify()) return { state: 'stale', current: this.current };
      const previous = this.current;
      this.current = current;
      this.identity = before;
      return { state: 'reloaded', previous, current };
    } catch {
      // Keep the old identity too: the next call retries this same interrupted write.
      return { state: 'stale', current: this.current };
    }
  }

  /** A tool in this process wrote the file; do not announce it again on the next call. */
  identityNow(): string {
    return this.identify();
  }

  accept(current: T, identity = this.identify()): void {
    this.current = current;
    this.identity = identity;
  }
}
