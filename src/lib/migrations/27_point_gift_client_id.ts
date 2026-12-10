import { addColumn, type Migration, type DatabaseConnection } from '@/lib/migrations/helpers';

// A gift's retry key gets its own column (review 10.12), like a purchase's
// clientPurchaseId, instead of a lookup by JSON field. Only the giver's 'sent'
// row carries it. Gifts made before keep it in metadataJson too and are copied
// over; should one id ever appear twice, the oldest row keeps it.
function addPointGiftClientId(connection: DatabaseConnection) {
  addColumn(connection, 'point_ledger', 'clientGiftId', 'TEXT');
  connection.exec(`
    UPDATE point_ledger SET clientGiftId = json_extract(metadataJson, '$.clientGiftId')
    WHERE id IN (
      SELECT MIN(id) FROM point_ledger
      WHERE source = 'point_gift' AND json_valid(metadataJson)
        AND json_extract(metadataJson, '$.direction') = 'sent'
        AND json_extract(metadataJson, '$.clientGiftId') IS NOT NULL
      GROUP BY json_extract(metadataJson, '$.clientGiftId')
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_point_ledger_client_gift_id
      ON point_ledger(clientGiftId) WHERE clientGiftId IS NOT NULL;
  `);
}

export const migration: Migration = {
  id: 27,
  name: 'point_gift_client_id',
  checksumSource: 'point_gift_client_id:v1:2026-12-10',
  up: addPointGiftClientId
};
