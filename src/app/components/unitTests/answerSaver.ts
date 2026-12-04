import type { ChildAttemptView } from '@/lib/server/unitTests/store';
import type { Answers } from '@/lib/unitTests/types';

// The kontrolltöö page's saving, kept apart from React so it can be tested.
//
// Changes are collected and sent one request at a time (never two in flight),
// so a slow answer can never make the next save look stale. If the server
// still answers "stale" (another tab), the saver takes the server's revision
// and sends its own unsaved changes again instead of throwing them away.
//
// Leaving the page (hiding it, closing it, switching apps) flushes what is
// left through the same queue. The flush used to go out at once, beside a save
// that was already in flight, carrying the revision from before that save: the
// server answered 409 and the flush dropped it, so the last answers were lost
// whenever the phone killed the backgrounded page (audit 4.12 #21). Now the
// flush waits for the save in flight and goes with the revision it returned,
// and every request is keepalive, so neither dies with the page.

export type SaveReply = { ok: boolean; status: number; body: Record<string, unknown> };
export type SavePayload = { revision: number; answers: Answers; submit: boolean };
export type SaveTransport = (attemptId: string, payload: SavePayload) => Promise<SaveReply>;

export type SaveEvents = {
  saving(): void;
  // A save went through. `previous` is the view the request was sent from.
  saved(next: ChildAttemptView, previous: ChildAttemptView, submit: boolean): void;
  // The test changed state under the page (handed in, sent back, graded).
  conflict(state: ChildAttemptView, message: string): void;
  // Could not save; `retry` sends again. A null message means the network.
  failed(message: string | null, retry: () => void): void;
};

const STALE_RETRIES = 2;

export class UnitTestAnswerSaver {
  private dirty: Answers = {};
  private revision = 0;
  private current: ChildAttemptView | null = null;
  private chain: Promise<boolean> = Promise.resolve(true);

  constructor(private readonly transport: SaveTransport, private readonly events: SaveEvents) {}

  get view() {
    return this.current;
  }

  get unsaved(): Answers {
    return this.dirty;
  }

  hasUnsaved() {
    return Object.keys(this.dirty).length > 0;
  }

  // The page took a new view from the server. While answering, edits the
  // server has not seen yet stay pending (keepLocal).
  adopt(next: ChildAttemptView, keepLocal = false) {
    this.current = next;
    this.revision = next.revision;
    if (!keepLocal) this.dirty = {};
  }

  change(key: string, value: string) {
    this.dirty = { ...this.dirty, [key]: value };
  }

  // Requests go out one after another, never in parallel.
  enqueue(submit: boolean): Promise<boolean> {
    const run = this.chain.then(() => this.sendNow(submit), () => this.sendNow(submit));
    this.chain = run;
    return run;
  }

  // Leaving the page: send what is left, behind any save in flight.
  flush(): Promise<boolean> | null {
    if (!this.current || !this.hasUnsaved()) return null;
    return this.enqueue(false);
  }

  private async sendNow(submit: boolean, attempt = 0): Promise<boolean> {
    const current = this.current;
    if (!current) return false;
    const changes = this.dirty;
    if (!submit && Object.keys(changes).length === 0) return true;
    this.dirty = {};
    this.events.saving();
    let reply: SaveReply;
    try {
      reply = await this.transport(current.id, { revision: this.revision, answers: changes, submit });
    } catch {
      this.dirty = { ...changes, ...this.dirty };
      this.events.failed(null, () => void this.enqueue(submit));
      return false;
    }
    const { body } = reply;
    if (reply.ok) {
      const next = body as unknown as ChildAttemptView;
      this.revision = next.revision;
      this.current = next;
      this.events.saved(next, current, submit);
      return true;
    }
    this.dirty = { ...changes, ...this.dirty };
    const state = body.state as ChildAttemptView | undefined;
    const message = typeof body.message === 'string' ? body.message : null;
    if (reply.status === 409 && state && state.status === current.status && attempt < STALE_RETRIES) {
      // Another tab saved in between: take its revision and send ours again.
      this.revision = state.revision;
      this.current = state;
      return this.sendNow(submit, attempt + 1);
    }
    if (reply.status === 409 && state) {
      this.events.conflict(state, message ?? 'Kontrolltöö on vahepeal muutunud.');
      return false;
    }
    this.events.failed(message ?? 'Vastuseid ei saanud salvestada. Proovi uuesti.', () => void this.enqueue(submit));
    return false;
  }
}
