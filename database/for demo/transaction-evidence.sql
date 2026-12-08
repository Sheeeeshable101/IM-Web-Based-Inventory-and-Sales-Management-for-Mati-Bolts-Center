CREATE TEMP TABLE IF NOT EXISTS assignment_transaction_probe (
  event_id text PRIMARY KEY,
  description text NOT NULL
) ON COMMIT PRESERVE ROWS;

TRUNCATE TABLE pg_temp.assignment_transaction_probe;

BEGIN;
INSERT INTO pg_temp.assignment_transaction_probe (event_id, description)
VALUES ('commit-case', 'This row should persist after COMMIT.');
COMMIT;

BEGIN;
INSERT INTO pg_temp.assignment_transaction_probe (event_id, description)
VALUES ('rollback-case', 'This row should be discarded by ROLLBACK.');
ROLLBACK;

SELECT
  'COMMIT' AS transaction_result,
  COUNT(*) AS persisted_rows
FROM pg_temp.assignment_transaction_probe
WHERE event_id = 'commit-case'
UNION ALL
SELECT
  'ROLLBACK',
  COUNT(*)
FROM pg_temp.assignment_transaction_probe
WHERE event_id = 'rollback-case'
ORDER BY transaction_result;
