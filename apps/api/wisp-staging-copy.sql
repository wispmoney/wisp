DO $staging_copy$
DECLARE
    owner_id uuid := nullif(current_setting('staging_copy.owner_account_id', true), '')::uuid;
    rule record;
    unruled text;
    left_over bigint;
BEGIN
    IF owner_id IS NULL THEN
        RAISE EXCEPTION 'staging_copy.owner_account_id is not set';
    END IF;

    CREATE TEMP TABLE staging_copy_rules (
        position serial,
        table_name text PRIMARY KEY,
        kind text NOT NULL CHECK (kind IN ('owned', 'shared', 'global')),
        keep text CHECK ((kind = 'global') = (keep IS NULL))
    ) ON COMMIT DROP;
    INSERT INTO staging_copy_rules (table_name, kind, keep) VALUES
        ('accounts', 'owned', 't."id" = $1'),
        ('personal_access_tokens', 'owned', 't."accountId" = $1'),
        ('closed_tasks', 'owned', 't."accountId" = $1'),
        ('push_preferences', 'owned', 't."accountId" = $1'),
        ('push_subscriptions', 'owned', 't."accountId" = $1'),
        ('recurring_continuation_unlinks', 'owned', 't."accountId" = $1'),
        ('recurring_series_hides', 'owned', 't."accountId" = $1'),
        ('recurring_series_cancellations', 'owned', 't."accountId" = $1'),
        ('recurring_snapshots', 'owned', 't."accountId" = $1'),
        ('bank_import_layouts', 'owned', 't."accountId" = $1'),
        ('bank_import_layout_proposals', 'owned', 't."accountId" = $1'),
        ('bank_import_layout_misses', 'owned', 't."accountId" = $1'),
        ('bank_requests', 'owned', 't."accountId" = $1'),
        ('data_exports', 'owned', 't."accountId" = $1'),
        ('ai_usage_records', 'owned', 't."accountId" = $1'),
        -- docs/staging-feed.md, "The filter": operator changes keep no other account's link.
        ('operator_changes', 'owned', 't."operatorId" = $1 AND (t."accountId" IS NULL OR t."accountId" = $1)'),
        ('merchants', 'owned', 't."accountId" = $1'),
        ('bank_connections', 'owned', 't."accountId" = $1'),
        ('bank_sync_runs', 'owned',
            'EXISTS (SELECT 1 FROM bank_connections c WHERE c."id" = t."bankConnectionId" AND c."accountId" = $1)'),
        ('bank_accounts', 'owned',
            'EXISTS (SELECT 1 FROM bank_connections c WHERE c."id" = t."bankConnectionId" AND c."accountId" = $1)'),
        ('bank_account_kept_apart', 'owned', 't."accountId" = $1'),
        ('bank_account_balances', 'owned',
            'EXISTS (SELECT 1 FROM bank_accounts a JOIN bank_connections c ON c."id" = a."bankConnectionId"
                WHERE a."id" = t."bankAccountId" AND c."accountId" = $1)'),
        ('bank_imports', 'owned',
            't."accountId" = $1 AND EXISTS (SELECT 1 FROM bank_connections c WHERE c."id" = t."bankConnectionId" AND c."accountId" = $1)'),
        ('bank_transactions', 'owned',
            'EXISTS (SELECT 1 FROM bank_accounts a JOIN bank_connections c ON c."id" = a."bankConnectionId"
                WHERE a."id" = t."bankAccountId" AND c."accountId" = $1)'),
        ('bank_import_doubtful_rows', 'owned',
            'EXISTS (SELECT 1 FROM bank_imports i WHERE i."id" = t."importId" AND i."accountId" = $1)
                AND EXISTS (SELECT 1 FROM bank_accounts a JOIN bank_connections c ON c."id" = a."bankConnectionId"
                    WHERE a."id" = t."bankAccountId" AND c."accountId" = $1)'),
        ('tags', 'owned', 't."accountId" = $1'),
        ('bank_transaction_tags', 'owned',
            'EXISTS (SELECT 1 FROM tags g WHERE g."id" = t."tagId" AND g."accountId" = $1)
                AND EXISTS (SELECT 1 FROM bank_transactions x JOIN bank_accounts a ON a."id" = x."bankAccountId"
                    JOIN bank_connections c ON c."id" = a."bankConnectionId"
                    WHERE x."id" = t."transactionId" AND c."accountId" = $1)'),
        ('correction_undos', 'owned', 't."accountId" = $1'),
        ('correction_undo_rows', 'owned',
            'EXISTS (SELECT 1 FROM correction_undos u WHERE u."id" = t."undoId" AND u."accountId" = $1)
                AND EXISTS (SELECT 1 FROM bank_transactions x JOIN bank_accounts a ON a."id" = x."bankAccountId"
                    JOIN bank_connections c ON c."id" = a."bankConnectionId"
                    WHERE x."id" = t."transactionId" AND c."accountId" = $1)'),
        ('bank_account_join_undos', 'owned', 't."accountId" = $1'),
        ('bank_account_join_undo_rows', 'owned',
            'EXISTS (SELECT 1 FROM bank_account_join_undos u WHERE u."id" = t."undoId" AND u."accountId" = $1)'),
        -- docs/staging-feed.md, "The filter": rules run in list order, and four shared tables keep no rows.
        ('bank_history_changes', 'owned', 't."accountId" = $1'),
        ('merchant_logos', 'shared', 'EXISTS (SELECT 1 FROM merchants m WHERE m."logoId" = t."id")'),
        ('bank_logos', 'shared',
            'EXISTS (SELECT 1 FROM bank_connections c WHERE c."aspspCountry" = t."country" AND c."aspspName" = t."name")'),
        ('account_tallies', 'shared', 'false'),
        ('web_vital_samples', 'shared', 'false'),
        ('brave_search_months', 'shared', 'false'),
        ('pending_provider_deletes', 'shared', 'false'),
        ('bank_transaction_fx_rates', 'global', NULL),
        ('operator_settings', 'global', NULL),
        ('sign_up_days', 'global', NULL),
        ('migrations', 'global', NULL),
        ('typeorm_metadata', 'global', NULL);

    SELECT string_agg(format('%I.%I', n.nspname, c.relname), ', ' ORDER BY n.nspname, c.relname)
    INTO unruled
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'p', 'm', 'f')
        AND NOT c.relispartition
        AND n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
        AND n.nspname NOT LIKE 'pg_temp_%'
        AND n.nspname NOT LIKE 'pg_toast_temp_%'
        AND NOT (n.nspname = 'public' AND c.relname IN (SELECT table_name FROM staging_copy_rules));
    IF unruled IS NOT NULL THEN
        RAISE EXCEPTION 'no staging copy rule for: %', unruled;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM accounts WHERE "id" = owner_id) THEN
        RAISE EXCEPTION 'owner account % not found', owner_id;
    END IF;

    FOR rule IN
        SELECT r.* FROM staging_copy_rules r
        WHERE r.kind <> 'global' AND to_regclass(format('public.%I', r.table_name)) IS NOT NULL
        ORDER BY r.position
    LOOP
        EXECUTE format('DELETE FROM public.%I t WHERE (%s) IS NOT TRUE', rule.table_name, rule.keep) USING owner_id;
    END LOOP;

    IF (SELECT count(*) FROM accounts) <> 1 OR NOT EXISTS (SELECT 1 FROM accounts WHERE "id" = owner_id) THEN
        RAISE EXCEPTION 'the copy does not hold exactly the owner account';
    END IF;
    FOR rule IN
        SELECT r.* FROM staging_copy_rules r
        WHERE r.kind <> 'global' AND to_regclass(format('public.%I', r.table_name)) IS NOT NULL
        ORDER BY r.position
    LOOP
        EXECUTE format('SELECT count(*) FROM public.%I t WHERE (%s) IS NOT TRUE', rule.table_name, rule.keep)
        INTO left_over USING owner_id;
        IF left_over <> 0 THEN
            RAISE EXCEPTION '% rows of % fail their staging copy rule', left_over, rule.table_name;
        END IF;
    END LOOP;
END
$staging_copy$;
