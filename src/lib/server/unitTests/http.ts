import { domainErrorResponse, type DomainErrorRule } from '@/lib/server/http/responses';
import {
  UnitTestConflictError,
  UnitTestContentError,
  UnitTestForbiddenError,
  UnitTestNotFoundError,
  UnitTestStaleError,
  UnitTestValidationError
} from '@/lib/server/unitTests/store';

// One mapping from the unit-test errors to HTTP for every route: a locked
// test is 403, a page that fell behind 409 with the current state.
const UNIT_TEST_ERRORS: readonly DomainErrorRule[] = [
  { types: [UnitTestStaleError], status: 409, code: 'stale', extra: (error) => ({ state: (error as UnitTestStaleError).payload }) },
  { types: [UnitTestForbiddenError], status: 403, code: 'forbidden' },
  { types: [UnitTestNotFoundError], status: 404, code: 'not_found' },
  { types: [UnitTestConflictError], status: 409, code: 'conflict' },
  { types: [UnitTestValidationError, UnitTestContentError], status: 400, code: 'invalid' }
];

export function unitTestErrorResponse(error: unknown) {
  return domainErrorResponse(error, 'Unit test', UNIT_TEST_ERRORS);
}

export const validAttemptId = (id: string) => /^ut_[0-9a-f-]{36}$/u.test(id);
