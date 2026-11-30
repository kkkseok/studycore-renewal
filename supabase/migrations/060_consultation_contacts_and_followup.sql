-- ============================================
-- 상담 관리 보완 (Phase 14, 구현 후 누락 점검)
--
-- 1) consultations: 주 연락처의 주인(phone_owner)·보조 연락처(alt_phone)·마지막 연락 시각(last_contact_at)
-- 2) consultation_logs: 실제 상담 일시(contacted_at) — 기록을 몰아서 입력해도 통화 시점이 남는다
-- 3) add_consultation_log(): 상담 일시 인자 추가, 메모(memo)는 상태를 바꾸지 않는다
-- 4) set_consultation_next_action(): 기록 없이 다음 조치일·내용만 바꾼다 (활성 스태프)
--
-- 기존 phone 은 "주 연락처"로 의미를 그대로 둔다 (알림톡·30일 중복 방지·광고 루틴이 사용).
-- 기존(뭄바이)·새(서울) 프로젝트에 똑같이 적용한다.
-- ============================================
BEGIN;

SET LOCAL lock_timeout = '5s';

-- 아래 컬럼 추가·보정이 updated_at을 건드리지 않게 한다. 트랜잭션 끝에서 다시 켠다.
ALTER TABLE public.consultations DISABLE TRIGGER tr_consultations_updated_at;

-- ─────────────────────────────────────────────
-- 1) consultations
-- ─────────────────────────────────────────────
ALTER TABLE public.consultations
  ADD COLUMN IF NOT EXISTS phone_owner TEXT,
  ADD COLUMN IF NOT EXISTS alt_phone TEXT,
  ADD COLUMN IF NOT EXISTS last_contact_at TIMESTAMPTZ;

ALTER TABLE public.consultations
  DROP CONSTRAINT IF EXISTS consultations_phone_owner_check;
ALTER TABLE public.consultations
  ADD CONSTRAINT consultations_phone_owner_check
  CHECK (phone_owner IS NULL OR phone_owner IN ('student', 'parent'));

ALTER TABLE public.consultations
  DROP CONSTRAINT IF EXISTS consultations_alt_phone_check;
ALTER TABLE public.consultations
  ADD CONSTRAINT consultations_alt_phone_check
  CHECK (alt_phone IS NULL OR alt_phone ~ '^[0-9]{9,11}$');

COMMENT ON COLUMN public.consultations.phone_owner IS '주 연락처(phone)가 누구 번호인지: student/parent, NULL=미확인';
COMMENT ON COLUMN public.consultations.alt_phone IS '보조 연락처 (숫자만). phone_owner가 parent면 학생 번호, student면 학부모 번호';
COMMENT ON COLUMN public.consultations.last_contact_at IS '마지막 실제 연락 시각 (메모 제외). add_consultation_log()가 갱신';

CREATE INDEX IF NOT EXISTS idx_consultations_alt_phone
  ON public.consultations (alt_phone) WHERE alt_phone IS NOT NULL;

-- ─────────────────────────────────────────────
-- 2) consultation_logs.contacted_at
-- ─────────────────────────────────────────────
ALTER TABLE public.consultation_logs
  ADD COLUMN IF NOT EXISTS contacted_at TIMESTAMPTZ;

UPDATE public.consultation_logs SET contacted_at = created_at WHERE contacted_at IS NULL;

ALTER TABLE public.consultation_logs
  ALTER COLUMN contacted_at SET DEFAULT now(),
  ALTER COLUMN contacted_at SET NOT NULL;

COMMENT ON COLUMN public.consultation_logs.contacted_at IS '실제 상담 일시 (입력 시각 created_at과 다를 수 있음)';

CREATE INDEX IF NOT EXISTS idx_consultation_logs_contacted
  ON public.consultation_logs (consultation_id, contacted_at);

-- 이미 있는 기록으로 마지막 연락 시각 보정
UPDATE public.consultations c
SET last_contact_at = l.last_at
FROM (
  SELECT consultation_id, max(contacted_at) AS last_at
  FROM public.consultation_logs
  WHERE method <> 'memo'
  GROUP BY consultation_id
) l
WHERE l.consultation_id = c.id
  AND c.last_contact_at IS NULL;

-- ─────────────────────────────────────────────
-- 3) 기록 + 다음 조치일 저장 (인자 추가라 기존 5-인자 함수를 지우고 다시 만든다)
--    - 활성 스태프(원장·조교)만
--    - 전화·카톡·방문·문자 기록은 신규(new) 건을 연락함(contacted)으로 바꾸고 마지막 연락 시각을 갱신
--    - 메모(memo)는 상태·마지막 연락 시각을 바꾸지 않는다 (접수·인적사항 확인은 상담이 아님)
--    - 종료(done) 건은 상태·다음 조치를 건드리지 않는다
--    - p_next_action_at 이 NULL이면 다음 조치를 비운다
--    - p_contacted_at 이 NULL이면 지금. 미래 시각은 거부
-- ─────────────────────────────────────────────
DROP FUNCTION IF EXISTS public.add_consultation_log(UUID, TEXT, TEXT, DATE, TEXT);

CREATE OR REPLACE FUNCTION public.add_consultation_log(
  p_consultation_id UUID,
  p_method TEXT,
  p_content TEXT,
  p_next_action_at DATE DEFAULT NULL,
  p_next_action_note TEXT DEFAULT NULL,
  p_contacted_at TIMESTAMPTZ DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_log_id UUID;
  v_content TEXT := btrim(coalesce(p_content, ''));
  v_method TEXT := coalesce(p_method, 'memo');
  v_at TIMESTAMPTZ := coalesce(p_contacted_at, now());
BEGIN
  IF auth.uid() IS NULL OR NOT (public.is_staff() AND public.is_active_user()) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  IF v_content = '' THEN
    RAISE EXCEPTION 'EMPTY_CONTENT' USING ERRCODE = '22023';
  END IF;

  IF v_at > now() + INTERVAL '5 minutes' THEN
    RAISE EXCEPTION 'FUTURE_CONTACTED_AT' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.consultations WHERE id = p_consultation_id) THEN
    RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.consultation_logs (consultation_id, author_id, method, content, contacted_at)
  VALUES (p_consultation_id, auth.uid(), v_method, v_content, v_at)
  RETURNING id INTO v_log_id;

  UPDATE public.consultations
  SET status = CASE WHEN status = 'new' AND v_method <> 'memo' THEN 'contacted' ELSE status END,
      last_contact_at = CASE
        WHEN v_method = 'memo' THEN last_contact_at
        ELSE greatest(coalesce(last_contact_at, v_at), v_at)
      END,
      next_action_at = CASE WHEN status = 'done' THEN next_action_at ELSE p_next_action_at END,
      next_action_note = CASE
        WHEN status = 'done' THEN next_action_note
        WHEN p_next_action_at IS NULL THEN NULL
        ELSE nullif(btrim(coalesce(p_next_action_note, '')), '')
      END
  WHERE id = p_consultation_id;

  RETURN v_log_id;
END;
$$;

REVOKE ALL ON FUNCTION public.add_consultation_log(UUID, TEXT, TEXT, DATE, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_consultation_log(UUID, TEXT, TEXT, DATE, TEXT, TIMESTAMPTZ) TO authenticated;

-- ─────────────────────────────────────────────
-- 4) 다음 조치일·내용만 바꾸기 (기록 없이). 종료 건은 거부
-- ─────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.set_consultation_next_action(
  p_consultation_id UUID,
  p_next_action_at DATE DEFAULT NULL,
  p_next_action_note TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_status TEXT;
BEGIN
  IF auth.uid() IS NULL OR NOT (public.is_staff() AND public.is_active_user()) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  SELECT status INTO v_status FROM public.consultations WHERE id = p_consultation_id;
  IF v_status IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  IF v_status = 'done' THEN
    RAISE EXCEPTION 'CLOSED' USING ERRCODE = '22023';
  END IF;

  UPDATE public.consultations
  SET next_action_at = p_next_action_at,
      next_action_note = CASE
        WHEN p_next_action_at IS NULL THEN NULL
        ELSE nullif(btrim(coalesce(p_next_action_note, '')), '')
      END
  WHERE id = p_consultation_id;
END;
$$;

REVOKE ALL ON FUNCTION public.set_consultation_next_action(UUID, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_consultation_next_action(UUID, DATE, TEXT) TO authenticated;

ALTER TABLE public.consultations ENABLE TRIGGER tr_consultations_updated_at;

COMMIT;
