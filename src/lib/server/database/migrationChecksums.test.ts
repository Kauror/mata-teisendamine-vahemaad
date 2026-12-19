import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { runMigrations } from '@/lib/db';

// The migrations live one per file (review 10.12). A deployed database refuses
// to start when a migration's id, name or checksumSource changes, so the
// checksums every production database already holds are pinned here.
const PINNED = [
  '1:legacy_schema_baseline:78ff64f9d5a77f4ff3c061a406fdd07ba0965f44d0094fa8736d885b3a40890f',
  '2:offline_protocol_v2_foundation:2af0a309dc01bfbbe0c74980b992c2fe96fc2631c4e16c9f3a55f73c2e22cc36',
  '3:reward_settlement_state:f0c894e30673259998552dfc6e8a1824fa818dccc846de7504975e4abaa82c81',
  '4:neutralize_reward_settlement_heuristic:2ca632e5034d8931a99fcd8c871a9a365751f01522213896e1dbba412bb0defb',
  '5:persist_review_reason_code:7897bde033a2c1cf132789dc58347fda021334b43db4693bfbf2389cf28540b2',
  '6:attempt_fingerprint:7fc66deca5c27866e51a82071655fd9c946027ea010bc207129cbabca7bf5680',
  '7:attempt_stats_window_index:b2e9a4b94bbe5bd90926a16a85cd45fc283e63d54fcb2913df76f40490e9b393',
  '8:streak_freezes:bf98cdfb7b84104c2f0aa1afb5f9c9df16b9f3dd05da7fb63e631e90c49bb0da',
  '9:english_vocabulary:6a8111c03c7dba7778b4ad73cb8304851ab5c23d81d4054caadcc6927f6313a4',
  '10:english_vocabulary_studied_words:4795717db81cf956ef58b290d15585f135a69b196018487c176e21f9e5b3132c',
  '11:store_purchases_item_index:27b4d4e76a47101b1dba7060faf85d63e19e49046e92e615b3a6751a0ae0fc88',
  '12:textbook_framework:8b3c9c487662358cdf774f097f4a662c0efd0ed60acba818a035290992eaf6c0',
  '13:kaardimang:5453fb53c6186d297e68311128ad4dad62bb7f405bdc39d73c99a4562bb1afed',
  '14:kaardimang_competition:989d0bd7abca23c7ff7949506843ff1deff486760fa07de6d5d75275b3a24d19',
  '15:kaardimang_cancelled_competitions:aaf3a5ea1888a6e7b139b397bd309e44e58b3745fed66aebf09082ff4256f842',
  '16:kaardimang_notices:f7079f2672512ffa316e6c7bd37c0695b784409c5e053606501a457b7d443ce3',
  '17:english_unit_tests:478aeb3a98d19c01fc68879c33f1967feaebfa16a3904e402370a125c0e72f3c',
  '18:store_purchase_client_id:b4c5f3e7435af1e3e27063c755ecf9114c8b8f6d0cb5fec214579b1085f775da',
  '19:parent_session_revocations:5ad7d1969d4ab4c8c463c89ab8b03d303e6b89da5a3f807403e7738f7c97d025',
  '20:remediation_spaced_review:d0f427929cb5f821c7ef1bad8a9880756a78288c04ba1d931bf5648be011127d',
  '21:english_unit_test_unlocks:73ca54ffcae16a071103a3a97b0bd29259086ae65759ed04edac838a4674a5e7',
  '22:learning_activity_indexes:c7f1268aaa251547adfb138e8f92f3c75c5563e7be25ff7256dc6d170ca1baa1',
  '23:sticker_album:4c53d7b121666a51b5c00478a7263f50a6f4b206e147a3afe4a87afdf1afa533',
  '24:korrutusmang:427ff14c462c2068883928652101748656568a7aae3ade0795bb6116cf70f8d6',
  '25:korrutusmang_game:752b47c7d39560e329c56a447171faee5484b1a86cbdbbffd3c4366d22aa623e',
  '26:korrutusmang_new_crowns:6fc23d9b08cc9dbbc82510d432d2fa0c382199412927a3863765376df76ba910',
  '27:point_gift_client_id:ed5836e8e0e394747c62cf39b45d3eb4e603c5497320dc62206f97a41ac5da61',
  '28:team_goal:3dbb2c98ab875f20879735f7552f94684a50fc974918d5d81ef702fa2b6fbd5e',
  '29:client_errors:554d7d90f456d8b86241b3e574898327a6de5447b9a0cb898d1255b4a6edbcaf',
  '30:content_runway_notices:cb05d45e6565d977af102d64fbf47b2ff194f0db51e64bc3ecf6a988f58bcb98',
  '31:punktid:2cddf1dd137553af6e74d134870d4ee6b0db1dc5e32467f26248d6439a3d279b'
].join('\n');

describe('migration checksums', () => {
  it('match the ones applied to existing databases', () => {
    const connection = new Database(':memory:');
    try {
      runMigrations(connection);
      const rows = connection.prepare('SELECT id, name, checksum FROM schema_migrations ORDER BY id').all() as Array<{ id: number; name: string; checksum: string }>;
      expect(rows.map((row) => `${row.id}:${row.name}:${row.checksum}`).join('\n')).toBe(PINNED);
    } finally {
      connection.close();
    }
  });
});
