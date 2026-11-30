-- 061_consultations_active_staff_rls.sql
-- 상담(consultations) 정책이 역할만 확인하고 계정 상태(active)는 확인하지 않았다.
-- 비활성화된 스태프의 세션이 남아 있으면 화면은 middleware가 막아도 REST로는
-- 문의자 이름·연락처를 직접 조회·수정·삭제할 수 있었다.
-- consultation_logs 정책과 RPC(add_consultation_log, set_consultation_next_action)는
-- 이미 is_active_user()를 확인하므로 같은 기준으로 맞춘다.
--
-- 역할 목록은 그대로 둔다(mentor 제거는 RLS 정리 작업에서 따로 한다).
-- INSERT 정책("Anyone can create consultation")은 공개 상담 신청이 쓰므로 건드리지 않는다.

BEGIN;

ALTER POLICY "Staff can read consultations" ON public.consultations
  USING (public.is_staff() AND public.is_active_user());

ALTER POLICY "Admin and mentor can update consultations" ON public.consultations
  USING (
    public.get_user_role() IN ('admin', 'mentor')
    AND public.is_active_user()
  );

ALTER POLICY "Admin and mentor can delete consultations" ON public.consultations
  USING (
    public.get_user_role() IN ('admin', 'mentor')
    AND public.is_active_user()
  );

-- 다음 조치 메모 길이: 화면(zod)만 200자로 막고 있어 RPC를 직접 부르면 제한이 없었다
ALTER TABLE public.consultations
  ADD CONSTRAINT consultations_next_action_note_len
  CHECK (next_action_note IS NULL OR char_length(next_action_note) <= 200);

COMMIT;
