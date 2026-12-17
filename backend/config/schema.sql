-- Abj Boyz core schema — Supabase / Postgres

CREATE TABLE IF NOT EXISTS players (
    id              BIGSERIAL PRIMARY KEY,
    device_id       VARCHAR(128) NOT NULL UNIQUE,  -- generated client-side, stored in localStorage; IS the account
    gender          VARCHAR(10) NOT NULL CHECK (gender IN ('male', 'female')),
    godfather_path  VARCHAR(64) NOT NULL,
    wallet_balance  BIGINT NOT NULL DEFAULT 0,
    reputation      INT NOT NULL DEFAULT 50,
    job_rank        INT NOT NULL DEFAULT 1,
    account_frozen  BOOLEAN NOT NULL DEFAULT FALSE,
    last_active_at  TIMESTAMPTZ DEFAULT NOW(),
    created_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS player_skills (
    id          BIGSERIAL PRIMARY KEY,
    player_id   BIGINT NOT NULL REFERENCES players(id),
    skill_name  VARCHAR(64) NOT NULL,
    level       INT NOT NULL DEFAULT 0,
    UNIQUE (player_id, skill_name)
);

CREATE TABLE IF NOT EXISTS evidence_log (
    id          BIGSERIAL PRIMARY KEY,
    player_id   BIGINT NOT NULL REFERENCES players(id),
    job_id      BIGINT NULL,
    weight      INT NOT NULL,
    cleared     BOOLEAN NOT NULL DEFAULT FALSE,
    cleared_at  TIMESTAMPTZ NULL,
    created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS jobs (
    id          BIGSERIAL PRIMARY KEY,
    player_id   BIGINT NOT NULL REFERENCES players(id),
    job_type    VARCHAR(64) NOT NULL,
    source      VARCHAR(10) NOT NULL CHECK (source IN ('boss', 'freelance')),
    target_type VARCHAR(10) NOT NULL CHECK (target_type IN ('npc', 'player')),
    target_id   BIGINT NULL,
    success     BOOLEAN NULL,
    payout      BIGINT NULL,
    created_at  TIMESTAMPTZ DEFAULT NOW(),
    resolved_at TIMESTAMPTZ NULL
);

CREATE TABLE IF NOT EXISTS bail_requests (
    id              BIGSERIAL PRIMARY KEY,
    player_id       BIGINT NOT NULL REFERENCES players(id),
    amount_needed   BIGINT NOT NULL,
    amount_raised   BIGINT NOT NULL DEFAULT 0,
    is_complete     BOOLEAN NOT NULL DEFAULT FALSE,
    created_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bail_contributions (
    id              BIGSERIAL PRIMARY KEY,
    bail_request_id BIGINT NOT NULL REFERENCES bail_requests(id),
    contributor_id  BIGINT NULL REFERENCES players(id),
    amount          BIGINT NOT NULL,
    is_real_money   BOOLEAN NOT NULL DEFAULT FALSE,
    created_at      TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- RPC functions. These exist because the app connects with the
-- publishable (anon) key, which talks to Supabase over REST —
-- there's no client-side BEGIN/COMMIT across tables that way.
-- Putting the multi-step logic in a Postgres function keeps each
-- one atomic: it either fully succeeds or fully rolls back, same
-- guarantee the old mysql2 transactions gave us.
-- ============================================================

CREATE OR REPLACE FUNCTION attempt_job(
    p_player_id BIGINT,
    p_job_type VARCHAR,
    p_source VARCHAR,
    p_target_type VARCHAR,
    p_target_id BIGINT,
    p_base_payout BIGINT,
    p_base_success_chance NUMERIC,
    p_affinity NUMERIC
) RETURNS JSON AS $$
DECLARE
    v_player RECORD;
    v_skill_level INT;
    v_source_bonus NUMERIC;
    v_skill_bonus NUMERIC;
    v_success_chance NUMERIC;
    v_success BOOLEAN;
    v_payout BIGINT := 0;
    v_skill_delta INT := 0;
    v_evidence_weight INT := 0;
    v_job_id BIGINT;
BEGIN
    SELECT * INTO v_player FROM players WHERE id = p_player_id FOR UPDATE;
    IF v_player.account_frozen THEN
        RETURN json_build_object('error', 'account is frozen — you need bail before doing jobs');
    END IF;

    SELECT level INTO v_skill_level FROM player_skills
        WHERE player_id = p_player_id AND skill_name = p_job_type;
    IF v_skill_level IS NULL THEN
        INSERT INTO player_skills (player_id, skill_name, level) VALUES (p_player_id, p_job_type, 0);
        v_skill_level := 0;
    END IF;

    v_source_bonus := CASE WHEN p_source = 'boss' THEN 0.25 ELSE 0 END;
    v_skill_bonus := LEAST(v_skill_level * 0.02, 0.4);
    v_success_chance := LEAST(p_base_success_chance + v_source_bonus + v_skill_bonus * p_affinity, 0.95);

    v_success := random() < v_success_chance;

    IF v_success THEN
        v_payout := CASE WHEN p_source = 'boss' THEN FLOOR(p_base_payout * 0.6) ELSE p_base_payout END;
    END IF;

    IF p_source = 'freelance' THEN
        v_skill_delta := CASE WHEN v_success THEN 4 ELSE -2 END;
    ELSE
        v_skill_delta := CASE WHEN v_success THEN 1 ELSE 0 END;
    END IF;

    IF NOT v_success THEN
        v_evidence_weight := CASE WHEN p_source = 'freelance' THEN 15 ELSE 3 END;
    END IF;

    UPDATE player_skills SET level = GREATEST(level + v_skill_delta, 0)
        WHERE player_id = p_player_id AND skill_name = p_job_type;

    UPDATE players SET wallet_balance = wallet_balance + v_payout, last_active_at = NOW()
        WHERE id = p_player_id;

    INSERT INTO jobs (player_id, job_type, source, target_type, target_id, success, payout, resolved_at)
        VALUES (p_player_id, p_job_type, p_source, p_target_type, p_target_id, v_success, v_payout, NOW())
        RETURNING id INTO v_job_id;

    IF v_evidence_weight > 0 THEN
        INSERT INTO evidence_log (player_id, job_id, weight) VALUES (p_player_id, v_job_id, v_evidence_weight);
    END IF;

    RETURN json_build_object(
        'success', v_success,
        'payout', v_payout,
        'success_chance_used', v_success_chance,
        'skill_delta', v_skill_delta,
        'evidence_added', v_evidence_weight
    );
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION pay_efcc_fine(
    p_player_id BIGINT,
    p_fine_per_point BIGINT
) RETURNS JSON AS $$
DECLARE
    v_player RECORD;
    v_total_evidence INT;
    v_fine_cost BIGINT;
BEGIN
    SELECT * INTO v_player FROM players WHERE id = p_player_id FOR UPDATE;

    SELECT COALESCE(SUM(weight), 0) INTO v_total_evidence
        FROM evidence_log WHERE player_id = p_player_id AND cleared = FALSE;

    IF v_total_evidence = 0 THEN
        RETURN json_build_object('error', 'no evidence to clear');
    END IF;

    v_fine_cost := v_total_evidence * p_fine_per_point;
    IF v_player.wallet_balance < v_fine_cost THEN
        RETURN json_build_object('error', 'insufficient funds for fine', 'fine_cost', v_fine_cost);
    END IF;

    UPDATE evidence_log SET cleared = TRUE, cleared_at = NOW()
        WHERE player_id = p_player_id AND cleared = FALSE;

    UPDATE players SET wallet_balance = wallet_balance - v_fine_cost WHERE id = p_player_id;

    RETURN json_build_object('fine_paid', v_fine_cost, 'evidence_cleared', v_total_evidence);
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION contribute_to_bail(
    p_bail_id BIGINT,
    p_contributor_id BIGINT,
    p_amount BIGINT
) RETURNS JSON AS $$
DECLARE
    v_contributor RECORD;
    v_bail RECORD;
    v_new_raised BIGINT;
    v_is_complete BOOLEAN;
BEGIN
    IF p_amount IS NULL OR p_amount <= 0 THEN
        RETURN json_build_object('error', 'amount must be a positive integer');
    END IF;

    SELECT * INTO v_contributor FROM players WHERE id = p_contributor_id FOR UPDATE;
    IF v_contributor.wallet_balance < p_amount THEN
        RETURN json_build_object('error', 'insufficient funds');
    END IF;

    SELECT * INTO v_bail FROM bail_requests WHERE id = p_bail_id FOR UPDATE;
    IF v_bail IS NULL OR v_bail.is_complete THEN
        RETURN json_build_object('error', 'bail request not active');
    END IF;

    UPDATE players SET wallet_balance = wallet_balance - p_amount WHERE id = p_contributor_id;

    INSERT INTO bail_contributions (bail_request_id, contributor_id, amount)
        VALUES (p_bail_id, p_contributor_id, p_amount);

    v_new_raised := v_bail.amount_raised + p_amount;
    v_is_complete := v_new_raised >= v_bail.amount_needed;

    UPDATE bail_requests SET amount_raised = v_new_raised, is_complete = v_is_complete WHERE id = p_bail_id;

    IF v_is_complete THEN
        UPDATE players SET account_frozen = FALSE WHERE id = v_bail.player_id;
    END IF;

    RETURN json_build_object('amount_raised', v_new_raised, 'amount_needed', v_bail.amount_needed, 'is_complete', v_is_complete);
END;
$$ LANGUAGE plpgsql;
