import type { Migration } from '@/lib/migrations/helpers';
import { migration as m01 } from '@/lib/migrations/01_legacy_schema_baseline';
import { migration as m02 } from '@/lib/migrations/02_offline_protocol_v2_foundation';
import { migration as m03 } from '@/lib/migrations/03_reward_settlement_state';
import { migration as m04 } from '@/lib/migrations/04_neutralize_reward_settlement_heuristic';
import { migration as m05 } from '@/lib/migrations/05_persist_review_reason_code';
import { migration as m06 } from '@/lib/migrations/06_attempt_fingerprint';
import { migration as m07 } from '@/lib/migrations/07_attempt_stats_window_index';
import { migration as m08 } from '@/lib/migrations/08_streak_freezes';
import { migration as m09 } from '@/lib/migrations/09_english_vocabulary';
import { migration as m10 } from '@/lib/migrations/10_english_vocabulary_studied_words';
import { migration as m11 } from '@/lib/migrations/11_store_purchases_item_index';
import { migration as m12 } from '@/lib/migrations/12_textbook_framework';
import { migration as m13 } from '@/lib/migrations/13_kaardimang';
import { migration as m14 } from '@/lib/migrations/14_kaardimang_competition';
import { migration as m15 } from '@/lib/migrations/15_kaardimang_cancelled_competitions';
import { migration as m16 } from '@/lib/migrations/16_kaardimang_notices';
import { migration as m17 } from '@/lib/migrations/17_english_unit_tests';
import { migration as m18 } from '@/lib/migrations/18_store_purchase_client_id';
import { migration as m19 } from '@/lib/migrations/19_parent_session_revocations';
import { migration as m20 } from '@/lib/migrations/20_remediation_spaced_review';
import { migration as m21 } from '@/lib/migrations/21_english_unit_test_unlocks';
import { migration as m22 } from '@/lib/migrations/22_learning_activity_indexes';
import { migration as m23 } from '@/lib/migrations/23_sticker_album';
import { migration as m24 } from '@/lib/migrations/24_korrutusmang';
import { migration as m25 } from '@/lib/migrations/25_korrutusmang_game';
import { migration as m26 } from '@/lib/migrations/26_korrutusmang_new_crowns';
import { migration as m27 } from '@/lib/migrations/27_point_gift_client_id';
import { migration as m28 } from '@/lib/migrations/28_team_goal';
import { migration as m29 } from '@/lib/migrations/29_client_errors';
import { migration as m30 } from '@/lib/migrations/30_content_runway_notices';
import { migration as m31 } from '@/lib/migrations/31_punktid';

// Every schema migration, in the order they run. A migration is never edited
// once shipped: its id, name and checksumSource are checked against every
// database it already ran on (migrationChecksums.test.ts).
export const migrations: Migration[] = [
  m01,
  m02,
  m03,
  m04,
  m05,
  m06,
  m07,
  m08,
  m09,
  m10,
  m11,
  m12,
  m13,
  m14,
  m15,
  m16,
  m17,
  m18,
  m19,
  m20,
  m21,
  m22,
  m23,
  m24,
  m25,
  m26,
  m27,
  m28,
  m29,
  m30,
  m31
];

export type { DatabaseConnection, Migration } from '@/lib/migrations/helpers';
