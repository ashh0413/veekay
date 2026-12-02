-- Offline production candidate. Apply with a dedicated migration owner to a new database.
BEGIN;

CREATE ROLE veekay_intake_writer NOLOGIN;
CREATE ROLE veekay_intake_dispatcher NOLOGIN;
CREATE ROLE veekay_intake_operator NOLOGIN;
CREATE ROLE veekay_intake_janitor NOLOGIN;
CREATE SCHEMA veekay_intake;
REVOKE ALL ON SCHEMA veekay_intake FROM PUBLIC;

CREATE TABLE veekay_intake.enquiry (
    receipt uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    request_key uuid UNIQUE NOT NULL,
    fingerprint bytea NOT NULL CHECK (octet_length(fingerprint) = 32),
    intent text NOT NULL CHECK (intent IN ('quote', 'technical', 'sample', 'showroom', 'service', 'compatibility')),
    sealed_context bytea NOT NULL CHECK (octet_length(sealed_context) BETWEEN 32 AND 16384),
    received_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL CHECK (expires_at > received_at),
    status text NOT NULL DEFAULT 'unassigned' CHECK (status IN ('unassigned', 'assigned', 'resolved'))
);
CREATE INDEX enquiry_expiry ON veekay_intake.enquiry (expires_at);

CREATE TABLE veekay_intake.equipment_line (
    receipt uuid NOT NULL REFERENCES veekay_intake.enquiry ON DELETE CASCADE,
    model_id text NOT NULL CHECK (char_length(model_id) BETWEEN 1 AND 96 AND model_id COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    quantity smallint NOT NULL CHECK (quantity BETWEEN 1 AND 99),
    role text NOT NULL CHECK (role IN ('alternative', 'required')),
    position smallint NOT NULL CHECK (position BETWEEN 1 AND 8),
    PRIMARY KEY (receipt, model_id),
    UNIQUE (receipt, position)
);

CREATE TABLE veekay_intake.outbox (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    receipt uuid UNIQUE NOT NULL REFERENCES veekay_intake.enquiry ON DELETE CASCADE,
    desk text NOT NULL CHECK (desk IN ('sales', 'technical', 'showroom', 'service')),
    state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'leased', 'sent', 'failed')),
    available_at timestamptz NOT NULL,
    attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
    lease_until timestamptz,
    lease_token uuid,
    failure_code text CHECK (failure_code IN ('dispatch_failed', 'lease_expired')),
    CHECK ((state = 'leased' AND lease_until IS NOT NULL AND lease_token IS NOT NULL)
        OR (state <> 'leased' AND lease_until IS NULL AND lease_token IS NULL))
);
CREATE INDEX outbox_active ON veekay_intake.outbox (available_at, id) WHERE state IN ('pending', 'leased');

CREATE TABLE veekay_intake.operator_event (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    receipt uuid NOT NULL REFERENCES veekay_intake.enquiry ON DELETE CASCADE,
    actor_id uuid NOT NULL,
    from_status text NOT NULL,
    to_status text NOT NULL,
    occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE FUNCTION veekay_intake.accept_enquiry(
    p_request_key uuid, p_fingerprint bytea, p_intent text, p_lines jsonb,
    p_sealed_context bytea, p_retention_days integer
)
RETURNS TABLE (receipt uuid, reused boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    accepted_at timestamptz := clock_timestamp();
    lead_receipt uuid;
    previous_fingerprint bytea;
    lead_desk text;
BEGIN
    IF p_request_key IS NULL OR substring(p_request_key::text FROM 15 FOR 1) <> '4'
        OR substring(p_request_key::text FROM 20 FOR 1) NOT IN ('8', '9', 'a', 'b')
        OR octet_length(p_fingerprint) IS DISTINCT FROM 32
        OR p_intent IS NULL OR p_intent NOT IN ('quote', 'technical', 'sample', 'showroom', 'service', 'compatibility')
        OR p_sealed_context IS NULL OR octet_length(p_sealed_context) NOT BETWEEN 32 AND 16384
        OR p_retention_days IS NULL OR p_retention_days NOT BETWEEN 1 AND 365
        OR jsonb_typeof(p_lines) IS DISTINCT FROM 'array'
    THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid enquiry';
    END IF;
    IF jsonb_array_length(p_lines) > 8
        OR (p_intent = 'quote' AND jsonb_array_length(p_lines) = 0)
        OR EXISTS (
        SELECT 1 FROM jsonb_array_elements(p_lines) AS line(value)
        WHERE CASE WHEN jsonb_typeof(value) <> 'object' THEN true ELSE
            NOT (value ?& ARRAY['model_id', 'quantity', 'role'])
            OR value - ARRAY['model_id', 'quantity', 'role'] <> '{}'::jsonb
            OR jsonb_typeof(value->'model_id') IS DISTINCT FROM 'string'
            OR char_length(value->>'model_id') NOT BETWEEN 1 AND 96
            OR (value->>'model_id') COLLATE "C" !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
            OR jsonb_typeof(value->'quantity') IS DISTINCT FROM 'number'
            OR value->>'quantity' !~ '^[1-9][0-9]?$'
            OR jsonb_typeof(value->'role') IS DISTINCT FROM 'string'
            OR value->>'role' NOT IN ('alternative', 'required')
        END
    ) OR (SELECT count(DISTINCT value->>'model_id') FROM jsonb_array_elements(p_lines)) <> jsonb_array_length(p_lines)
    THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid equipment lines';
    END IF;

    INSERT INTO veekay_intake.enquiry AS new_enquiry (request_key, fingerprint, intent, sealed_context, received_at, expires_at)
    VALUES (p_request_key, p_fingerprint, p_intent, p_sealed_context, accepted_at, accepted_at + make_interval(days => p_retention_days))
    ON CONFLICT (request_key) DO NOTHING RETURNING new_enquiry.receipt INTO lead_receipt;
    IF NOT FOUND THEN
        SELECT e.receipt, e.fingerprint INTO lead_receipt, previous_fingerprint
        FROM veekay_intake.enquiry e WHERE e.request_key = p_request_key;
        IF NOT FOUND THEN
            RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'Retry this request';
        END IF;
        IF previous_fingerprint <> p_fingerprint THEN
            RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'Request key conflict';
        END IF;
        RETURN QUERY SELECT lead_receipt, true;
        RETURN;
    END IF;

    INSERT INTO veekay_intake.equipment_line (receipt, model_id, quantity, role, position)
    SELECT lead_receipt, value->>'model_id', (value->>'quantity')::smallint, value->>'role', ordinal::smallint
    FROM jsonb_array_elements(p_lines) WITH ORDINALITY AS line(value, ordinal);
    lead_desk := CASE p_intent WHEN 'quote' THEN 'sales' WHEN 'showroom' THEN 'showroom'
        WHEN 'service' THEN 'service' WHEN 'compatibility' THEN 'service' ELSE 'technical' END;
    INSERT INTO veekay_intake.outbox (receipt, desk, available_at)
    VALUES (lead_receipt, lead_desk, accepted_at);
    RETURN QUERY SELECT lead_receipt, false;
END $$;

CREATE FUNCTION veekay_intake.claim_dispatch()
RETURNS TABLE (dispatch_id uuid, receipt uuid, desk text, token uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE checked_at timestamptz := clock_timestamp();
BEGIN
    WITH exhausted AS (
        SELECT o.id FROM veekay_intake.outbox o
        WHERE o.state = 'leased' AND o.lease_until <= checked_at AND o.attempts >= 5
        ORDER BY o.lease_until FOR UPDATE SKIP LOCKED LIMIT 50
    )
    UPDATE veekay_intake.outbox o
    SET state = 'failed', lease_token = NULL, lease_until = NULL, failure_code = 'lease_expired'
    FROM exhausted WHERE o.id = exhausted.id;

    RETURN QUERY
    WITH due AS (
        SELECT o.id
        FROM veekay_intake.outbox o JOIN veekay_intake.enquiry e USING (receipt)
        WHERE o.available_at <= checked_at AND e.expires_at > checked_at
            AND o.attempts < 5
            AND (o.state = 'pending' OR (o.state = 'leased' AND o.lease_until <= checked_at))
        ORDER BY o.available_at, o.id FOR UPDATE OF o SKIP LOCKED LIMIT 1
    )
    UPDATE veekay_intake.outbox o
    SET state = 'leased', attempts = o.attempts + 1, lease_token = gen_random_uuid(),
        lease_until = clock_timestamp() + interval '2 minutes'
    FROM due WHERE o.id = due.id
    RETURNING o.id, o.receipt, o.desk, o.lease_token;
END $$;

CREATE FUNCTION veekay_intake.finish_dispatch(p_id uuid, p_token uuid, p_delivered boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
    UPDATE veekay_intake.outbox o
    SET state = CASE WHEN p_delivered THEN 'sent' WHEN o.attempts >= 5 THEN 'failed' ELSE 'pending' END,
        available_at = clock_timestamp() + pow(2, o.attempts - 1) * interval '1 minute',
        lease_token = NULL,
        lease_until = NULL,
        failure_code = CASE WHEN p_delivered THEN NULL ELSE 'dispatch_failed' END
    WHERE o.id = p_id AND o.lease_token = p_token AND o.state = 'leased'
        AND o.lease_until > clock_timestamp() AND p_delivered IS NOT NULL;
    RETURN FOUND;
END $$;

CREATE VIEW veekay_intake.operator_queue AS
SELECT e.receipt, e.intent, e.status, e.received_at, o.desk, o.state AS delivery_state, o.attempts, o.failure_code
FROM veekay_intake.enquiry e JOIN veekay_intake.outbox o USING (receipt)
WHERE e.expires_at > statement_timestamp();

CREATE VIEW veekay_intake.operator_lines AS
SELECT l.receipt, l.model_id, l.quantity, l.role, l.position
FROM veekay_intake.equipment_line l JOIN veekay_intake.enquiry e USING (receipt)
WHERE e.expires_at > statement_timestamp();

CREATE FUNCTION veekay_intake.advance_enquiry(p_receipt uuid, p_actor uuid, p_next_status text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE previous_status text;
BEGIN
    SELECT e.status INTO previous_status FROM veekay_intake.enquiry e
    WHERE e.receipt = p_receipt AND e.expires_at > clock_timestamp() FOR UPDATE;
    IF NOT FOUND OR p_actor IS NULL OR p_next_status IS NULL OR NOT (
        (previous_status = 'unassigned' AND p_next_status = 'assigned')
        OR (previous_status = 'assigned' AND p_next_status = 'resolved')
    ) THEN
        RETURN false;
    END IF;
    UPDATE veekay_intake.enquiry SET status = p_next_status WHERE receipt = p_receipt;
    INSERT INTO veekay_intake.operator_event (receipt, actor_id, from_status, to_status)
    VALUES (p_receipt, p_actor, previous_status, p_next_status);
    RETURN true;
END $$;

CREATE FUNCTION veekay_intake.purge_expired(p_limit integer)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE removed integer;
BEGIN
    IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 200 THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid batch limit';
    END IF;
    WITH expired AS (
        SELECT e.receipt FROM veekay_intake.enquiry e WHERE e.expires_at <= statement_timestamp()
        ORDER BY e.expires_at FOR UPDATE SKIP LOCKED LIMIT p_limit
    )
    DELETE FROM veekay_intake.enquiry e USING expired WHERE e.receipt = expired.receipt;
    GET DIAGNOSTICS removed = ROW_COUNT;
    RETURN removed;
END $$;

REVOKE ALL ON ALL TABLES IN SCHEMA veekay_intake FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA veekay_intake FROM PUBLIC;
GRANT USAGE ON SCHEMA veekay_intake TO veekay_intake_writer, veekay_intake_dispatcher, veekay_intake_operator, veekay_intake_janitor;
GRANT EXECUTE ON FUNCTION veekay_intake.accept_enquiry(uuid, bytea, text, jsonb, bytea, integer) TO veekay_intake_writer;
GRANT EXECUTE ON FUNCTION veekay_intake.claim_dispatch(), veekay_intake.finish_dispatch(uuid, uuid, boolean) TO veekay_intake_dispatcher;
GRANT SELECT ON veekay_intake.operator_queue, veekay_intake.operator_lines TO veekay_intake_operator;
GRANT EXECUTE ON FUNCTION veekay_intake.advance_enquiry(uuid, uuid, text) TO veekay_intake_operator;
GRANT EXECUTE ON FUNCTION veekay_intake.purge_expired(integer) TO veekay_intake_janitor;

COMMIT;
