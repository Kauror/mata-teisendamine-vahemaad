import { describe, expect, it } from 'vitest';
import type { ChildAttemptView } from '@/lib/server/unitTests/store';
import type { Answers } from '@/lib/unitTests/types';
import { UnitTestAnswerSaver, type SavePayload, type SaveReply } from './answerSaver';

// A stand-in for saveUnitTestAnswers: a request whose revision is not the
// current one is refused with 409 and the current state, as the route does.
function fakeServer() {
  let revision = 1;
  let answers: Answers = {};
  const view = (): ChildAttemptView => ({ id: 'attempt-1', status: 'in_progress', revision, answers } as unknown as ChildAttemptView);
  const requests: SavePayload[] = [];
  const held: Array<() => void> = [];
  let holdNext = false;

  const handle = (payload: SavePayload): SaveReply => {
    if (payload.revision !== revision) {
      return { ok: false, status: 409, body: { message: 'Kontrolltöö on vahepeal muutunud.', state: view() } };
    }
    answers = { ...answers, ...payload.answers };
    revision += 1;
    return { ok: true, status: 200, body: view() as unknown as Record<string, unknown> };
  };

  return {
    view,
    requests,
    get answers() { return answers; },
    // The next request reaches the server only when release() is called.
    holdNextRequest() { holdNext = true; },
    async release() {
      while (held.length === 0) await new Promise((resolve) => setTimeout(resolve, 0));
      held.shift()!();
    },
    transport: (_id: string, payload: SavePayload) => {
      requests.push(payload);
      if (holdNext) {
        holdNext = false;
        return new Promise<SaveReply>((resolve) => held.push(() => resolve(handle(payload))));
      }
      return Promise.resolve(handle(payload));
    }
  };
}

const quiet = { saving() {}, saved() {}, conflict() {}, failed() {} };

describe('kontrolltöö saving (audit 4.12 #21)', () => {
  it('a flush while a save is in flight still lands the newest answers', async () => {
    const server = fakeServer();
    const saver = new UnitTestAnswerSaver(server.transport, quiet);
    saver.adopt(server.view());

    // The autosave of the first answer is slow…
    saver.change('q1', 'cat');
    server.holdNextRequest();
    const first = saver.enqueue(false);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(server.requests).toEqual([{ revision: 1, answers: { q1: 'cat' }, submit: false }]);
    // …the child writes the last answer and switches apps meanwhile.
    saver.change('q2', 'dog');
    const flushed = saver.flush();
    expect(flushed).not.toBeNull();

    // The flush must not overtake the save in flight.
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(server.requests).toHaveLength(1);
    await server.release();
    await first;
    await expect(flushed).resolves.toBe(true);

    expect(server.answers).toEqual({ q1: 'cat', q2: 'dog' });
    expect(saver.hasUnsaved()).toBe(false);
    // Never two requests in flight: the flush went with the revision the
    // first save returned, so the server did not have to refuse it.
    expect(server.requests.map((request) => request.revision)).toEqual([1, 2]);
  });

  it('a save refused as stale is sent again with the server revision', async () => {
    const server = fakeServer();
    const saver = new UnitTestAnswerSaver(server.transport, quiet);
    // The page holds an older revision than the server (another tab saved).
    saver.adopt({ ...server.view(), revision: 0 } as ChildAttemptView);

    saver.change('q1', 'cat');
    await expect(saver.flush()).resolves.toBe(true);
    expect(server.answers).toEqual({ q1: 'cat' });
    expect(server.requests.map((request) => request.revision)).toEqual([0, 1]);
  });

  it('nothing to flush sends nothing', () => {
    const server = fakeServer();
    const saver = new UnitTestAnswerSaver(server.transport, quiet);
    saver.adopt(server.view());
    expect(saver.flush()).toBeNull();
    expect(server.requests).toHaveLength(0);
  });

  it('keeps the answers when the network fails, and the retry sends them', async () => {
    const server = fakeServer();
    let retry: (() => void) | null = null;
    let fail = true;
    const saver = new UnitTestAnswerSaver(
      (id, payload) => (fail ? Promise.reject(new Error('offline')) : server.transport(id, payload)),
      { ...quiet, failed: (_message, again) => { retry = again; } }
    );
    saver.adopt(server.view());
    saver.change('q1', 'cat');
    await expect(saver.enqueue(false)).resolves.toBe(false);
    expect(saver.unsaved).toEqual({ q1: 'cat' });

    fail = false;
    expect(retry).not.toBeNull();
    retry!();
    await saver.flush();
    expect(server.answers).toEqual({ q1: 'cat' });
  });
});
