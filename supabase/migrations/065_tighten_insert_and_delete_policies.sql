-- 065: 공개 키로 직접 쓰기·조교 삭제를 막는 정책 정리 (2026-12-01 저장소 점검)
--
-- 1) consultations INSERT: anon이 REST로 바로 넣을 수 있었다 → 횟수 제한·입력 검사를 건너뛴
--    가짜 리드가 광고 집계에 섞임. 웹 신청(/api/consult·/api/webhook/lead)은 service_role로 저장하므로
--    이 정책이 필요 없다. 남는 호출처는 스태프 수동 접수(createManualConsultation, 로그인 세션)뿐
--    → 활성 스태프만, 기존 칸 제한은 그대로 유지
-- 2) notification_logs INSERT: WITH CHECK (true)라 누구나 가짜 "발송함" 기록을 넣어
--    그 번호의 신청자 안내(30일 중복 방지)를 막을 수 있었다. 쓰는 쪽은 Edge Function(service_role,
--    RLS 우회)뿐이고 앱 코드에는 INSERT 호출처가 없다 → 정책 삭제
-- 3) questions DELETE: is_staff()라 조교도 REST로 아무 질문이나 지울 수 있었다(규칙: 원장만)
--    → 원장(활성)만. 작성자 본인의 답변 전 질문 삭제 정책은 그대로
-- 롤백: 아래 DROP한 정책을 이전 정의로 다시 CREATE (백업: .studycore-migration/backup-065-*)

-- 1) 상담 직접 입력: 활성 스태프만
DROP POLICY IF EXISTS "Anyone can create consultation" ON public.consultations;
CREATE POLICY "Staff can create consultation" ON public.consultations
  FOR INSERT TO authenticated
  WITH CHECK (
    is_staff() AND is_active_user()
    AND is_target IS NULL AND exclude_reason IS NULL AND enrolled IS NULL AND outcome IS NULL
    AND not_enrolled_reason IS NULL AND closed_at IS NULL AND student_key IS NULL
    AND profile_id IS NULL AND purge_after IS NULL AND anonymized_at IS NULL
    AND (created_by IS NULL OR created_by = auth.uid())
  );

-- 2) 발송 기록 직접 입력 금지 (service_role은 RLS를 우회하므로 Edge Function 기록은 그대로)
DROP POLICY IF EXISTS "notification_logs_insert_service" ON public.notification_logs;

-- 3) 질문 삭제: 원장만
DROP POLICY IF EXISTS "Staff can delete questions" ON public.questions;
CREATE POLICY "Admin can delete questions" ON public.questions
  FOR DELETE TO authenticated
  USING (get_user_role() = 'admin' AND is_active_user());
