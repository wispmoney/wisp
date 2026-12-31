DO $$
DECLARE
  columns text;
  picked text;
BEGIN
  SELECT string_agg(quote_ident(column_name), ', '),
         string_agg(
           CASE column_name
             WHEN 'id' THEN 'gen_random_uuid()'
             WHEN 'stableIdentityKey' THEN $q$md5('trial' || n) || md5('key' || n)$q$
             WHEN 'stableIdentityGroupKey' THEN $q$md5('trial' || n) || md5('group' || n)$q$
             WHEN 'bookingDate' THEN $q$date '2026-10-04' - n / 4$q$
             WHEN 'valueDate' THEN $q$date '2026-10-04' - n / 4$q$
             WHEN 'transactionDate' THEN 'NULL::date'
             WHEN 'amount' THEN '3 + (n * 37 % 9000) / 100.0'
             WHEN 'amountInBaseCurrency' THEN '3 + (n * 37 % 9000) / 100.0'
             WHEN 'providerTransactionId' THEN 'NULL'
             WHEN 'entryReference' THEN 'NULL'
             ELSE 's.' || quote_ident(column_name)
           END, ', ')
    INTO columns, picked
    FROM information_schema.columns
   WHERE table_name = 'bank_transactions' AND is_generated = 'NEVER';
  EXECUTE format(
    'WITH payments AS (
       SELECT t.*, count(*) OVER (PARTITION BY t."bankAccountId") AS size
         FROM bank_transactions t
         JOIN bank_accounts a ON a.id = t."bankAccountId"
         JOIN bank_connections c ON c.id = a."bankConnectionId"
         JOIN accounts o ON o.id = c."accountId"
        WHERE o.email = ''home-accounts@test.com'' AND t."creditDebitIndicator" = ''DBIT''),
     source AS (
       SELECT p.*, row_number() OVER (ORDER BY id) - 1 AS slot
         FROM payments p WHERE size = (SELECT max(size) FROM payments))
     INSERT INTO bank_transactions (%s)
     SELECT %s FROM generate_series(1, 1200) n JOIN source s ON s.slot = n %% s.size',
    columns, picked);
END $$;
SELECT count(*) AS payments FROM bank_transactions;
