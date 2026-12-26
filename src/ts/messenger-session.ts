/** Ephemeral only. Switching principal, signing out or reloading erases message
 * drafts. No browser storage, analytics, timers or backend dependencies. */
export class MessengerSession {
  private owner = "";
  private generation = 0;
  private drafts = new Map<string, string>();
  unreadOnly = false;
  enter(uid: string): void {
    if (uid === this.owner) return;
    this.owner = uid;
    this.generation++;
    this.drafts.clear();
    this.unreadOnly = false;
  }
  stamp(uid: string): number { return uid && uid === this.owner ? this.generation : -1; }
  valid(uid: string, generation: number): boolean {
    return generation >= 0 && this.stamp(uid) === generation;
  }
  get(uid: string, key: string): string {
    return uid && uid === this.owner ? this.drafts.get(key) || "" : "";
  }
  set(uid: string, key: string, text: string): void {
    if (!uid || uid !== this.owner || !key) return;
    this.drafts.delete(key);
    if (!text) return;
    this.drafts.set(key, text.slice(0, 2000));
    if (this.drafts.size > 64) this.drafts.delete(this.drafts.keys().next().value!);
  }
  get size(): number { return this.drafts.size; }
}
