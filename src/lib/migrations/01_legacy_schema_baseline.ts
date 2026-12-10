import { type Migration } from '@/lib/migrations/helpers';
import { applyLegacySchema } from '@/lib/migrations/legacySchema';

export const migration: Migration = {
  id: 1,
  name: 'legacy_schema_baseline',
  checksumSource: 'legacy_schema_baseline:v1:2026-07-11',
  up: applyLegacySchema
};
