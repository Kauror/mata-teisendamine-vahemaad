import { type Migration } from '@/lib/migrations/helpers';

// Punktid (Dots, KO 19.12): two family members play one long game, a move at
// a time. punktid_moves is the truth; positionJson on the game is a cache
// that replaying the moves rebuilds (lib/punktid/engine.ts).
//
// kind 'family' games are between two of the four family players and count
// in the scoreboard; the partial unique index lets a pair (pairKey, the two
// ids sorted, e.g. 'kaur:kiur') have only one running game, even when two
// phones challenge at the same moment. kind 'local' (a later step) is a game
// on one device: owner plays against opponentName, and pairKey stays null.
export const migration: Migration = {
  id: 31,
  name: 'punktid',
  checksumSource: 'punktid:v1:2026-12-19',
  up: (connection) => {
    connection.exec(`
      CREATE TABLE IF NOT EXISTS punktid_games (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('family', 'local')),
        owner TEXT CHECK (owner IS NULL OR owner IN ('kiur', 'kirsi', 'kaur', 'kairi')),
        opponentName TEXT,
        -- Seat 0 moves first: in a family game the challenged player.
        player0 TEXT CHECK (player0 IS NULL OR player0 IN ('kiur', 'kirsi', 'kaur', 'kairi')),
        player1 TEXT CHECK (player1 IS NULL OR player1 IN ('kiur', 'kirsi', 'kaur', 'kairi')),
        challenger TEXT CHECK (challenger IS NULL OR challenger IN ('kiur', 'kirsi', 'kaur', 'kairi')),
        pairKey TEXT,
        size INTEGER NOT NULL,
        mode TEXT NOT NULL CHECK (mode IN ('endless', 'target')),
        target INTEGER CHECK (target IS NULL OR target > 0),
        status TEXT NOT NULL CHECK (status IN ('running', 'finished')),
        turn INTEGER NOT NULL CHECK (turn IN (0, 1)),
        moveCount INTEGER NOT NULL DEFAULT 0,
        score0 INTEGER NOT NULL DEFAULT 0,
        score1 INTEGER NOT NULL DEFAULT 0,
        passesInRow INTEGER NOT NULL DEFAULT 0,
        positionJson TEXT NOT NULL,
        -- 0 or 1 for a win, NULL for a draw or a running game.
        winnerSeat INTEGER CHECK (winnerSeat IS NULL OR winnerSeat IN (0, 1)),
        endReason TEXT CHECK (endReason IS NULL OR endReason IN ('target', 'passes', 'full', 'surrender')),
        startActionId TEXT NOT NULL UNIQUE,
        startedAt TEXT NOT NULL,
        lastMoveAt TEXT,
        finishedAt TEXT,
        -- Turn reminders (1 hour, then 24 hours): how many were sent for the
        -- turn that began at move reminderMoveCount.
        reminderMoveCount INTEGER,
        remindersSent INTEGER NOT NULL DEFAULT 0,
        CHECK (kind = 'local' OR (player0 IS NOT NULL AND player1 IS NOT NULL AND player0 <> player1 AND pairKey IS NOT NULL)),
        CHECK ((status = 'finished') = (endReason IS NOT NULL))
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_punktid_games_running_pair
        ON punktid_games(pairKey) WHERE status = 'running' AND kind = 'family';
      CREATE INDEX IF NOT EXISTS idx_punktid_games_status
        ON punktid_games(status, kind);

      CREATE TABLE IF NOT EXISTS punktid_moves (
        gameId TEXT NOT NULL REFERENCES punktid_games(id) ON DELETE CASCADE,
        moveNo INTEGER NOT NULL,
        seat INTEGER NOT NULL CHECK (seat IN (0, 1)),
        player TEXT,
        kind TEXT NOT NULL CHECK (kind IN ('dot', 'pass', 'surrender')),
        x INTEGER,
        y INTEGER,
        captured INTEGER NOT NULL DEFAULT 0,
        actionId TEXT NOT NULL,
        createdAt TEXT NOT NULL,
        PRIMARY KEY (gameId, moveNo),
        UNIQUE (gameId, actionId),
        CHECK ((kind = 'dot') = (x IS NOT NULL AND y IS NOT NULL))
      );

      CREATE TABLE IF NOT EXISTS punktid_players (
        player TEXT PRIMARY KEY CHECK (player IN ('kiur', 'kirsi', 'kaur', 'kairi')),
        color TEXT NOT NULL,
        updatedAt TEXT NOT NULL
      );
    `);
  }
};
