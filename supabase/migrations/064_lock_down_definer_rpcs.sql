-- 064: 공개(anon) 키로 실행되던 SECURITY DEFINER 함수 잠금 (2026-12-01 저장소 점검)
--
-- Postgres는 새 함수에 PUBLIC EXECUTE를 기본으로 주고, Supabase는 anon·authenticated에도 준다.
-- 아래 함수는 그 기본값이 그대로 남아 브라우저의 공개 키로 누구나 호출할 수 있었다.
--   * set_staff_password + get_profile_by_username: 원장 비밀번호를 바꿔 원장으로 로그인 가능
--   * verify_staff_password / unlock_account / record_login_attempt / check_account_lockout:
--     5회 잠금 우회·무제한 비밀번호 추측·남의 계정 잠그기
--   * get_audit_logs / cleanup_*: 감사 로그 열람·삭제
--   * check_rate_limit: 호출자가 창 길이를 정해 남의 IP를 장기 차단 가능
--   * create_audit_log: 남의 id로 감사 로그 위조
--
-- 앱이 쓰는 호출처 (변경 후에도 동작):
--   set_staff_password → api/admin/create-staff (service_role)
--   check_rate_limit   → lib/rate-limit.ts (이 변경과 함께 createAdminClient로 호출하도록 수정)
--   unlock_account     → e2e/global-setup.ts (service_role)
--   create_audit_log   → lib/audit.ts (로그인한 스태프 본인 세션)
--   authenticate_staff → 그대로 anon 허용 (로그인 전 호출). 내부에서 부르는 함수는 소유자 권한으로 실행되므로 영향 없음
-- 롤백: 각 함수에 GRANT EXECUTE ... TO anon, authenticated (create_audit_log는 이전 본문으로 되돌림)

-- 1) service_role 전용으로
REVOKE EXECUTE ON FUNCTION public.set_staff_password(uuid, text, text, boolean) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.get_profile_by_username(text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.verify_staff_password(text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.unlock_account(text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.record_login_attempt(text, boolean, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.check_account_lockout(text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.get_audit_logs(integer, integer, text, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.cleanup_old_audit_logs() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.cleanup_old_login_attempts() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.cleanup_rate_limits() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.check_rate_limit(text, integer, integer) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.set_staff_password(uuid, text, text, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_profile_by_username(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.verify_staff_password(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.unlock_account(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_login_attempt(text, boolean, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.check_account_lockout(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_audit_logs(integer, integer, text, text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.cleanup_old_audit_logs() TO service_role;
GRANT EXECUTE ON FUNCTION public.cleanup_old_login_attempts() TO service_role;
GRANT EXECUTE ON FUNCTION public.cleanup_rate_limits() TO service_role;
GRANT EXECUTE ON FUNCTION public.check_rate_limit(text, integer, integer) TO service_role;

-- 2) create_audit_log: 본인(활성 스태프) 이름으로만 기록. service_role(서버)은 허용
CREATE OR REPLACE FUNCTION public.create_audit_log(
  p_actor_id uuid,
  p_action text,
  p_resource_type text,
  p_resource_id uuid DEFAULT NULL::uuid,
  p_changes jsonb DEFAULT NULL::jsonb,
  p_metadata jsonb DEFAULT NULL::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_actor_name TEXT;
  v_log_id UUID;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND (p_actor_id IS DISTINCT FROM auth.uid() OR NOT is_staff()) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  SELECT name INTO v_actor_name
  FROM profiles
  WHERE id = p_actor_id;

  INSERT INTO audit_logs (actor_id, actor_name, action, resource_type, resource_id, changes, metadata)
  VALUES (p_actor_id, v_actor_name, p_action, p_resource_type, p_resource_id, p_changes, p_metadata)
  RETURNING id INTO v_log_id;

  RETURN v_log_id;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.create_audit_log(uuid, text, text, uuid, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_audit_log(uuid, text, text, uuid, jsonb, jsonb) TO authenticated, service_role;
