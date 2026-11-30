-- ============================================
-- 상담 관리 고도화 (Phase 14)
--
-- 1) consultations: 문의일·접수 경로·유입·프로그램·다음 조치·종료 결과 등 컬럼 추가
-- 2) consultation_logs: 시각이 붙는 상담 기록 (추가만, 수정·삭제 없음)
-- 3) add_consultation_log(): "기록 + 다음 조치일"을 한 번에 저장 (스태프 전용)
-- 4) 기존 행 보정 (문의일, 접수 경로, 유입, 프로그램, 종료 결과)
--
-- 기존 컬럼 status / is_target / exclude_reason / enrolled 의 의미는 바꾸지 않는다
-- (광고 주간·매일 루틴이 읽는다).
--
-- 배포 순서: 이 마이그레이션을 먼저 적용한 뒤 어드민 코드를 배포한다.
-- 기존(뭄바이)·새(서울) 프로젝트에 똑같이 적용한다 (Phase 13 본 전환 전).
-- ============================================
BEGIN;

SET LOCAL lock_timeout = '5s';

-- 아래 보정 UPDATE가 updated_at을 건드리지 않게 한다 (종료일을 updated_at에서 가져오므로).
-- 트랜잭션 끝에서 다시 켠다.
ALTER TABLE public.consultations DISABLE TRIGGER tr_consultations_updated_at;

-- ─────────────────────────────────────────────
-- 1) consultations 컬럼
-- ─────────────────────────────────────────────

-- 이름 없는 단순 문의(번호만 남은 전화 등)를 기록할 수 있게 한다.
ALTER TABLE public.consultations ALTER COLUMN name DROP NOT NULL;

ALTER TABLE public.consultations
  ADD COLUMN IF NOT EXISTS inquired_at DATE,
  ADD COLUMN IF NOT EXISTS intake_channel TEXT NOT NULL DEFAULT 'web',
  ADD COLUMN IF NOT EXISTS inflow TEXT,
  ADD COLUMN IF NOT EXISTS program TEXT,
  ADD COLUMN IF NOT EXISTS season_year INT,
  ADD COLUMN IF NOT EXISTS contact_channel TEXT,
  ADD COLUMN IF NOT EXISTS next_action_at DATE,
  ADD COLUMN IF NOT EXISTS next_action_note TEXT,
  ADD COLUMN IF NOT EXISTS outcome TEXT,
  ADD COLUMN IF NOT EXISTS not_enrolled_reason TEXT,
  ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS student_key UUID,
  ADD COLUMN IF NOT EXISTS profile_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS purge_after DATE,
  ADD COLUMN IF NOT EXISTS anonymized_at TIMESTAMPTZ;

-- 문의일: 기존 행은 신청 시각(KST)의 날짜, 이후 기본값은 오늘(KST)
UPDATE public.consultations
SET inquired_at = (created_at AT TIME ZONE 'Asia/Seoul')::date
WHERE inquired_at IS NULL;

ALTER TABLE public.consultations
  ALTER COLUMN inquired_at SET DEFAULT ((now() AT TIME ZONE 'Asia/Seoul')::date),
  ALTER COLUMN inquired_at SET NOT NULL;

ALTER TABLE public.consultations
  DROP CONSTRAINT IF EXISTS consultations_intake_channel_check,
  DROP CONSTRAINT IF EXISTS consultations_inflow_check,
  DROP CONSTRAINT IF EXISTS consultations_program_check,
  DROP CONSTRAINT IF EXISTS consultations_contact_channel_check,
  DROP CONSTRAINT IF EXISTS consultations_outcome_check,
  DROP CONSTRAINT IF EXISTS consultations_not_enrolled_reason_check;

ALTER TABLE public.consultations
  ADD CONSTRAINT consultations_intake_channel_check
    CHECK (intake_channel IN ('web', 'kakao', 'phone', 'visit', 'dm')),
  ADD CONSTRAINT consultations_inflow_check
    CHECK (inflow IS NULL OR inflow IN (
      'ad_instagram', 'ad_danggeun', 'ad_naver', 'naver_search', 'instagram',
      'referral', 'signage', 'returning', 'other', 'unknown'
    )),
  ADD CONSTRAINT consultations_program_check
    CHECK (program IS NULL OR program IN ('semester', 'summer', 'winter', 'nsu', 'none')),
  ADD CONSTRAINT consultations_contact_channel_check
    CHECK (contact_channel IS NULL OR contact_channel IN ('kakao', 'phone', 'sms', 'dm')),
  ADD CONSTRAINT consultations_outcome_check
    CHECK (outcome IS NULL OR outcome IN ('enrolled', 'not_enrolled', 'no_contact')),
  -- 미등록 사유는 미등록일 때만. (과거 행은 사유를 모르므로 NULL 허용, 새 입력은 앱에서 필수)
  ADD CONSTRAINT consultations_not_enrolled_reason_check
    CHECK (
      not_enrolled_reason IS NULL
      OR (
        outcome = 'not_enrolled'
        AND not_enrolled_reason IN (
          'cost', 'schedule', 'distance', 'other_place', 'student_refused',
          'cancelled', 'no_response', 'other'
        )
      )
    );

COMMENT ON COLUMN public.consultations.inquired_at IS '문의일 (KST 날짜). 웹은 신청일, 수동 접수는 입력값';
COMMENT ON COLUMN public.consultations.intake_channel IS '접수 경로: web | kakao | phone | visit | dm';
COMMENT ON COLUMN public.consultations.inflow IS '최초 인지 경로: ad_instagram | ad_danggeun | ad_naver | naver_search | instagram | referral | signage | returning(기존 재원·재등록) | other | unknown. NULL=미확인';
COMMENT ON COLUMN public.consultations.program IS '관심 프로그램: semester | summer | winter | nsu | none(해당 없음). NULL=미확인';
COMMENT ON COLUMN public.consultations.season_year IS '시즌 상품의 연도 (예: 윈터 2027)';
COMMENT ON COLUMN public.consultations.contact_channel IS '주 연락 수단: kakao | phone | sms | dm';
COMMENT ON COLUMN public.consultations.next_action_at IS '다음 조치일';
COMMENT ON COLUMN public.consultations.outcome IS '종료 결과: enrolled | not_enrolled | no_contact. enrolled·is_target과는 앱(service)에서 동기화';
COMMENT ON COLUMN public.consultations.not_enrolled_reason IS '미등록 사유: cost | schedule | distance | other_place | student_refused | cancelled(접수 후 취소) | no_response(상담 후 응답 없음) | other';
COMMENT ON COLUMN public.consultations.student_key IS '같은 학생의 문의를 묶는 키 (수동 연결)';
COMMENT ON COLUMN public.consultations.profile_id IS '등록해 재원생이 된 경우의 profiles.id';
COMMENT ON COLUMN public.consultations.purge_after IS '개인정보 삭제 예정일 (미등록·연락 두절: 종료일 + 1년)';

CREATE INDEX IF NOT EXISTS idx_consultations_next_action
  ON public.consultations (next_action_at) WHERE status <> 'done';
CREATE INDEX IF NOT EXISTS idx_consultations_phone ON public.consultations (phone);
CREATE INDEX IF NOT EXISTS idx_consultations_student_key
  ON public.consultations (student_key) WHERE student_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_consultations_profile_id
  ON public.consultations (profile_id) WHERE profile_id IS NOT NULL;

-- 공개 INSERT(anon 키로 REST 직접 호출)로 결과·연결 값을 미리 채워 넣지 못하게 한다.
-- 스태프의 수동 접수도 이 정책으로 INSERT한다 (결과 값 없이 접수만).
DROP POLICY IF EXISTS "Anyone can create consultation" ON public.consultations;
CREATE POLICY "Anyone can create consultation"
  ON public.consultations FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    is_target IS NULL
    AND exclude_reason IS NULL
    AND enrolled IS NULL
    AND outcome IS NULL
    AND not_enrolled_reason IS NULL
    AND closed_at IS NULL
    AND student_key IS NULL
    AND profile_id IS NULL
    AND purge_after IS NULL
    AND anonymized_at IS NULL
    AND (created_by IS NULL OR created_by = auth.uid())
  );

-- ─────────────────────────────────────────────
-- 2) consultation_logs
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.consultation_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  consultation_id UUID NOT NULL REFERENCES public.consultations(id) ON DELETE CASCADE,
  author_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  method TEXT NOT NULL DEFAULT 'memo'
    CHECK (method IN ('call', 'kakao', 'visit', 'sms', 'memo')),
  content TEXT NOT NULL CHECK (char_length(content) BETWEEN 1 AND 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_consultation_logs_consultation
  ON public.consultation_logs (consultation_id, created_at);

COMMENT ON TABLE public.consultation_logs IS '상담 기록 (상담 1건에 여러 줄, 추가만 가능). 작성은 add_consultation_log() 경유';

ALTER TABLE public.consultation_logs ENABLE ROW LEVEL SECURITY;

-- 조회: 활성 스태프. 작성은 아래 함수(SECURITY DEFINER)로만, 수정·삭제 정책은 두지 않는다.
DROP POLICY IF EXISTS "Staff can read consultation logs" ON public.consultation_logs;
CREATE POLICY "Staff can read consultation logs"
  ON public.consultation_logs FOR SELECT
  TO authenticated
  USING (public.is_staff() AND public.is_active_user());

-- ─────────────────────────────────────────────
-- 3) 기록 + 다음 조치일을 한 번에 저장
--    - 활성 스태프(원장·조교)만
--    - 신규(new) 건은 연락함(contacted)으로 바꾼다. 종료(done) 건은 상태를 건드리지 않는다
--    - p_next_action_at 이 NULL이면 다음 조치를 비운다
-- ─────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.add_consultation_log(
  p_consultation_id UUID,
  p_method TEXT,
  p_content TEXT,
  p_next_action_at DATE DEFAULT NULL,
  p_next_action_note TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_log_id UUID;
  v_content TEXT := btrim(coalesce(p_content, ''));
BEGIN
  IF auth.uid() IS NULL OR NOT (public.is_staff() AND public.is_active_user()) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  IF v_content = '' THEN
    RAISE EXCEPTION 'EMPTY_CONTENT' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.consultations WHERE id = p_consultation_id) THEN
    RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.consultation_logs (consultation_id, author_id, method, content)
  VALUES (p_consultation_id, auth.uid(), coalesce(p_method, 'memo'), v_content)
  RETURNING id INTO v_log_id;

  UPDATE public.consultations
  SET status = CASE WHEN status = 'new' THEN 'contacted' ELSE status END,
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

REVOKE ALL ON FUNCTION public.add_consultation_log(UUID, TEXT, TEXT, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_consultation_log(UUID, TEXT, TEXT, DATE, TEXT) TO authenticated;

-- ─────────────────────────────────────────────
-- 4) 기존 행 보정
-- ─────────────────────────────────────────────

-- 유입: Meta 광고(utm_source=meta 또는 fbclid 있음)로 온 웹 리드
UPDATE public.consultations
SET inflow = 'ad_instagram'
WHERE inflow IS NULL
  AND source <> 'homepage'
  AND (lower(coalesce(utm->>'utm_source', '')) IN ('meta', 'facebook', 'instagram', 'fb', 'ig')
       OR coalesce(utm->>'fbclid', '') <> '');

-- 프로그램·시즌: 랜딩 slug에서 (winter-2027, lp_studycore_summer_2026 등)
UPDATE public.consultations
SET program = CASE WHEN source ~* 'winter' THEN 'winter' ELSE 'summer' END,
    season_year = nullif(substring(source from '(20[0-9]{2})'), '')::int
WHERE program IS NULL
  AND source ~* '(winter|summer)';

-- 종료 결과: 종료(done) 건 중 등록 여부가 판정된 것만. 미판정(enrolled IS NULL)은 그대로 둔다.
UPDATE public.consultations
SET outcome = CASE
      WHEN enrolled IS TRUE THEN 'enrolled'
      WHEN is_target IS FALSE AND exclude_reason = 'no_contact' THEN 'no_contact'
      ELSE 'not_enrolled'
    END,
    closed_at = coalesce(closed_at, updated_at)
WHERE status = 'done'
  AND outcome IS NULL
  AND enrolled IS NOT NULL;

-- 삭제 예정일: 미등록·연락 두절로 종료된 건은 종료일 + 1년 (처리방침 "상담 완료 후 1년")
UPDATE public.consultations
SET purge_after = ((closed_at AT TIME ZONE 'Asia/Seoul')::date + INTERVAL '1 year')::date
WHERE outcome IN ('not_enrolled', 'no_contact')
  AND closed_at IS NOT NULL
  AND purge_after IS NULL;

ALTER TABLE public.consultations ENABLE TRIGGER tr_consultations_updated_at;

COMMIT;
