/** One idle renderer, prepared after startup and consumed by the next channel open. */
export class PreparedPlayer<T> {
  private idle: { view: T; ready: Promise<void> } | null = null;
  constructor(private create: () => { view: T; ready: Promise<void> }, private destroy: (view: T) => void) {}
  prepare(): void {
    if (this.idle) return;
    const entry = this.create();
    this.idle = entry;
    void entry.ready.catch(() => {
      if (this.idle === entry) { this.idle = null; this.destroy(entry.view); }
    });
  }
  take(): { view: T; ready: Promise<void> } {
    const entry = this.idle;
    this.idle = null;
    return entry || this.create();
  }
  clear(): void {
    const entry = this.idle;
    this.idle = null;
    if (entry) this.destroy(entry.view);
  }
}
