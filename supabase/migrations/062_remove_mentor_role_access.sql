-- 062_remove_mentor_role_access.sql
-- 멘토(mentor) 역할 폐지 (Phase 14 D, 멘토 제거 5단계).
-- 2026-11-30 기준 멘토 계정 2개는 모두 inactive. 역할 값 자체는 과거 답변 작성자 표시를 위해
-- profiles.role 데이터와 CHECK 제약(profiles_role_check)에 남겨 두고, 어떤 권한도 주지 않는다.
--
-- 1. is_staff(): 멘토 제외 + 활성 계정만 (061과 같은 기준. is_staff()를 쓰는 정책 13개가 함께 막힌다)
-- 2. authenticate_staff(): 멘토 계정의 스태프 로그인 거부 (그 외 로직은 그대로)
-- 3. 정책의 역할 목록에서 'mentor' 제거: public 24개 + storage 16개
--    정책 표현식에서 'mentor'::text 항목만 빼고 나머지는 바꾸지 않는다.
--    (역할만 확인하고 계정 상태는 보지 않는 인라인 정책은 이번 범위 밖 — 비활성 스태프가 이제 없음)

BEGIN;

-- 1 ------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_staff()
 RETURNS boolean
 LANGUAGE sql
 SECURITY DEFINER
AS $function$
  SELECT get_user_role() IN ('admin', 'assistant') AND is_active_user();
$function$;

-- 2 ------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.authenticate_staff(p_username text, p_password text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
  v_failed_count INT;
  v_last_failed TIMESTAMPTZ;
  v_lockout_threshold INT := 5;
  v_lockout_duration INTERVAL := '15 minutes';
  v_user_id UUID;
  v_is_valid BOOLEAN;
  v_must_change BOOLEAN;
  v_profile JSONB;
  v_role TEXT;
BEGIN
  SELECT COUNT(*), MAX(attempted_at)
  INTO v_failed_count, v_last_failed
  FROM login_attempts
  WHERE username = p_username
    AND success = false
    AND attempted_at > NOW() - v_lockout_duration;

  IF v_failed_count >= v_lockout_threshold THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'ACCOUNT_LOCKED',
      'unlock_at', (v_last_failed + v_lockout_duration)
    );
  END IF;

  SELECT sc.user_id,
         (sc.password_hash = crypt(p_password, sc.password_hash)),
         sc.must_change_password
  INTO v_user_id, v_is_valid, v_must_change
  FROM staff_credentials sc
  WHERE sc.username = p_username;

  IF v_user_id IS NULL OR NOT v_is_valid THEN
    INSERT INTO login_attempts (username, success) VALUES (p_username, false);
    RETURN jsonb_build_object('success', false, 'error', 'INVALID_CREDENTIALS');
  END IF;

  SELECT to_jsonb(p.*) INTO v_profile FROM profiles p WHERE p.id = v_user_id;
  IF v_profile IS NULL THEN
    INSERT INTO login_attempts (username, success) VALUES (p_username, false);
    RETURN jsonb_build_object('success', false, 'error', 'INVALID_CREDENTIALS');
  END IF;

  v_role := v_profile->>'role';
  -- mentor는 폐지된 역할 (062)
  IF v_role NOT IN ('admin', 'assistant') THEN
    INSERT INTO login_attempts (username, success) VALUES (p_username, false);
    RETURN jsonb_build_object('success', false, 'error', 'INVALID_CREDENTIALS');
  END IF;

  INSERT INTO login_attempts (username, success) VALUES (p_username, true);
  DELETE FROM login_attempts
  WHERE username = p_username
    AND success = false
    AND attempted_at < NOW() - v_lockout_duration;

  RETURN jsonb_build_object(
    'success', true,
    'profile', v_profile,
    'must_change_password', COALESCE(v_must_change, false)
  );
END;
$function$;

-- 3 ------------------------------------------------------------------
DO $migration$
DECLARE
  r RECORD;
  v_qual TEXT;
  v_check TEXT;
  v_sql TEXT;
  v_count INT := 0;
BEGIN
  FOR r IN
    SELECT schemaname, tablename, policyname, qual, with_check
    FROM pg_policies
    WHERE schemaname IN ('public', 'storage')
      AND (coalesce(qual, '') || coalesce(with_check, '')) LIKE '%''mentor''::text%'
  LOOP
    -- ARRAY[..., 'mentor'::text, ...]에서 mentor 항목만 뺀다 (앞뒤 쉼표 처리)
    v_qual := regexp_replace(r.qual, '''mentor''::text,\s*', '', 'g');
    v_qual := regexp_replace(v_qual, ',\s*''mentor''::text', '', 'g');
    v_check := regexp_replace(r.with_check, '''mentor''::text,\s*', '', 'g');
    v_check := regexp_replace(v_check, ',\s*''mentor''::text', '', 'g');

    IF coalesce(v_qual, '') LIKE '%mentor%' OR coalesce(v_check, '') LIKE '%mentor%' THEN
      RAISE EXCEPTION 'mentor 제거 실패(예상하지 못한 형태): %.% "%"',
        r.schemaname, r.tablename, r.policyname;
    END IF;

    v_sql := format('ALTER POLICY %I ON %I.%I', r.policyname, r.schemaname, r.tablename);
    IF v_qual IS NOT NULL THEN
      v_sql := v_sql || format(' USING (%s)', v_qual);
    END IF;
    IF v_check IS NOT NULL THEN
      v_sql := v_sql || format(' WITH CHECK (%s)', v_check);
    END IF;
    EXECUTE v_sql;
    v_count := v_count + 1;
  END LOOP;

  RAISE NOTICE 'mentor 제거 정책 수: %', v_count;

  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname IN ('public', 'storage')
      AND (coalesce(qual, '') || coalesce(with_check, '')) LIKE '%mentor%'
  ) THEN
    RAISE EXCEPTION 'mentor를 참조하는 정책이 남아 있음';
  END IF;
END
$migration$;

COMMIT;
