import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { actionIdFrom, parseLearner, publicErrorResponse, rateLimitedResponse, readJsonObject, revisionFrom } from '@/lib/server/http/responses';
import { vocabErrorResponse } from '@/lib/server/vocabulary/http';
import { unitTestErrorResponse } from '@/lib/server/unitTests/http';
import { textbookErrorResponse } from '@/lib/server/textbook/http';
import { VocabForbiddenError, VocabStaleError } from '@/lib/server/vocabulary/sessions';
import { VocabConflictError, VocabNotFoundError, VocabValidationError } from '@/lib/server/vocabulary/units';
import { VocabRuleError } from '@/lib/vocabulary/engine';
import { SpreadsheetError } from '@/lib/server/vocabulary/spreadsheet';
import { UnitTestConflictError, UnitTestForbiddenError, UnitTestNotFoundError, UnitTestStaleError, UnitTestValidationError } from '@/lib/server/unitTests/store';
import { UnitTestContentError } from '@/lib/unitTests/validate';
import { TextbookApiError } from '@/lib/server/textbook/context';
import { ACTION_ID_PATTERN } from '@/lib/textbook/api';

// The shared HTTP glue (audit 4.12 P3): every known domain error keeps the
// status and body its module always gave it; an unexpected error is a 500.

async function shape(response: Response) {
  return { status: response.status, body: await response.json() };
}

const SERVER_ERROR = { status: 500, body: { code: 'server_error', message: 'Midagi läks valesti. Proovi uuesti.' } };

describe('shared HTTP responses', () => {
  it('keeps a plain domain error\'s message and status; an unexpected error is a 500 with the fallback', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await shape(publicErrorResponse(new Error('Tähti ei ole piisavalt.'), 'Ostu ei saanud teha.', 409))).toEqual({ status: 409, body: { message: 'Tähti ei ole piisavalt.' } });
    expect(await shape(publicErrorResponse(new Error('Vale summa.'), 'x', 400))).toEqual({ status: 400, body: { message: 'Vale summa.' } });
    expect(await shape(publicErrorResponse(new TypeError("Cannot read properties of null (reading 'x')"), 'Ostu ei saanud teha.', 409))).toEqual({ status: 500, body: { message: 'Ostu ei saanud teha.' } });
    expect(await shape(publicErrorResponse(Object.assign(new RangeError('SQLITE_BUSY'), { code: 'SQLITE_BUSY' }), 'Viga.', 400))).toEqual({ status: 500, body: { message: 'Viga.' } });
    expect(await shape(publicErrorResponse('boom', 'Viga.', 400))).toEqual({ status: 500, body: { message: 'Viga.' } });
    log.mockRestore();
  });

  it('maps every vocabulary error exactly as before', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const view = { id: 'vs_1' } as unknown as ConstructorParameters<typeof VocabStaleError>[1];
    expect(await shape(vocabErrorResponse(new VocabStaleError('Vana.', view)))).toEqual({ status: 409, body: { code: 'stale', message: 'Vana.', session: { id: 'vs_1' } } });
    expect(await shape(vocabErrorResponse(new VocabForbiddenError('Lukus.')))).toEqual({ status: 403, body: { code: 'forbidden', message: 'Lukus.' } });
    expect(await shape(vocabErrorResponse(new VocabNotFoundError('Ei leitud.')))).toEqual({ status: 404, body: { code: 'not_found', message: 'Ei leitud.' } });
    expect(await shape(vocabErrorResponse(new VocabConflictError('Konflikt.')))).toEqual({ status: 409, body: { code: 'conflict', message: 'Konflikt.' } });
    for (const error of [new VocabValidationError('Vigane.'), new VocabRuleError('Vigane.'), new SpreadsheetError('Vigane.')]) {
      expect(await shape(vocabErrorResponse(error))).toEqual({ status: 400, body: { code: 'invalid', message: 'Vigane.' } });
    }
    expect(await shape(vocabErrorResponse(new Error('plain')))).toEqual(SERVER_ERROR);
    log.mockRestore();
  });

  it('maps every kontrolltöö error exactly as before', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const stale = new UnitTestStaleError('Muutunud.', { id: 'ut_1' } as unknown as ConstructorParameters<typeof UnitTestStaleError>[1]);
    expect(await shape(unitTestErrorResponse(stale))).toEqual({ status: 409, body: { code: 'stale', message: 'Muutunud.', state: { id: 'ut_1' } } });
    expect(await shape(unitTestErrorResponse(new UnitTestForbiddenError('Lukus.')))).toEqual({ status: 403, body: { code: 'forbidden', message: 'Lukus.' } });
    expect(await shape(unitTestErrorResponse(new UnitTestNotFoundError('Ei leitud.')))).toEqual({ status: 404, body: { code: 'not_found', message: 'Ei leitud.' } });
    expect(await shape(unitTestErrorResponse(new UnitTestConflictError('Konflikt.')))).toEqual({ status: 409, body: { code: 'conflict', message: 'Konflikt.' } });
    expect(await shape(unitTestErrorResponse(new UnitTestValidationError('Vigane.')))).toEqual({ status: 400, body: { code: 'invalid', message: 'Vigane.' } });
    expect(await shape(unitTestErrorResponse(new UnitTestContentError(['x'])))).toMatchObject({ status: 400, body: { code: 'invalid' } });
    expect(await shape(unitTestErrorResponse(new TypeError('x')))).toEqual(SERVER_ERROR);
    log.mockRestore();
  });

  it('maps textbook errors by their code and anything else to a 500', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await shape(textbookErrorResponse(new TextbookApiError('invalid_request', 'Päring on vigane.')))).toEqual({ status: 400, body: { code: 'invalid_request', message: 'Päring on vigane.' } });
    expect(await shape(textbookErrorResponse(new Error('x')))).toEqual(SERVER_ERROR);
    log.mockRestore();
  });

  it('reads an action body, its retry key and revision with the module\'s own error', async () => {
    const invalid = (message: string) => new TextbookApiError('invalid_request', message);
    const request = (body: string) => new NextRequest('https://example.test/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body });
    expect(await readJsonObject(request('{"a":1}'), invalid)).toEqual({ a: 1 });
    await expect(readJsonObject(request('[1]'), invalid)).rejects.toThrow('Päring on vigane.');
    await expect(readJsonObject(request('{'), invalid)).rejects.toThrow('Päring on vigane.');
    expect(actionIdFrom({ actionId: 'a1b2c3d4e5' }, ACTION_ID_PATTERN, invalid)).toBe('a1b2c3d4e5');
    expect(() => actionIdFrom({ actionId: 'x' }, ACTION_ID_PATTERN, invalid)).toThrow('Tegevuse tunnus puudub.');
    expect(revisionFrom({ revision: 3 }, invalid, 'Puudub.')).toBe(3);
    for (const revision of [-1, 1.5, '3', null]) expect(() => revisionFrom({ revision }, invalid, 'Puudub.')).toThrow('Puudub.');
  });

  it('gives the login routes one 429 and parses a learner', async () => {
    const response = rateLimitedResponse({ retryAfterSeconds: 120 });
    expect(await shape(response)).toEqual({ status: 429, body: { code: 'rate_limited', message: 'Liiga palju katseid.' } });
    expect(response.headers.get('Retry-After')).toBe('120');
    expect(rateLimitedResponse(new Error('x'), 'Proovi hiljem.').headers.get('Retry-After')).toBe('60');
    expect([parseLearner('kiur'), parseLearner('kirsi'), parseLearner('KIUR'), parseLearner(null), parseLearner('preview')]).toEqual(['kiur', 'kirsi', null, null, null]);
  });
});
