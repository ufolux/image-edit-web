/** 撤销和重做。快照必须是不可变数据。 */
export class History<T> {
  private items: T[] = [];
  private at = -1;
  constructor(private limit = 60) {}

  reset(first: T): void {
    this.items = [first];
    this.at = 0;
  }
  /** 和当前状态一样时不记，返回是否真的记了。 */
  push(next: T): boolean {
    if (this.at >= 0 && JSON.stringify(this.items[this.at]) === JSON.stringify(next)) return false;
    this.items = [...this.items.slice(0, this.at + 1), next].slice(-this.limit);
    this.at = this.items.length - 1;
    return true;
  }
  get current(): T { return this.items[this.at]; }
  get canUndo(): boolean { return this.at > 0; }
  get canRedo(): boolean { return this.at < this.items.length - 1; }
  undo(): T | undefined { return this.canUndo ? this.items[--this.at] : undefined; }
  redo(): T | undefined { return this.canRedo ? this.items[++this.at] : undefined; }
}
