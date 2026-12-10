import { addColumn, type Migration, type DatabaseConnection } from '@/lib/migrations/helpers';

function persistReviewReasonCode(connection: DatabaseConnection) {
  // RTM3-M02: hold reasons other than clock drift (unknown_catalogue_grant,
  // not_permitted, unknown_topic, …) were computed at insert time but never
  // stored, so the parent review surface could only reconstruct the clock-drift
  // case. Persist the authoritative reason on the row so every held attempt can
  // explain itself before a parent approves it. Legacy rows stay NULL and fall
  // back to the derived clock-drift reason for backward compatibility.
  addColumn(connection, 'attempts', 'reviewReasonCode', 'TEXT');
}

export const migration: Migration = {
  id: 5,
  name: 'persist_review_reason_code',
  checksumSource: 'persist_review_reason_code:v1:2026-07-12',
  up: persistReviewReasonCode
};
