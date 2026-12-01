-- 066: 월간 학습 리포트(rpt_*) 표를 홈페이지 원장 계정도 읽고 쓸 수 있게 (Phase 15 단계 2)
--
-- rpt_* 표는 studycore-dashboard(report.studycore.kr)가 만든 표다. 지금 정책은
-- 대시보드 전용 이메일 화이트리스트(rpt_is_admin, rpt_admins)만 허용한다.
-- 홈페이지 /admin/reports에서 원장이 업로드·보정하려면 홈페이지 원장(활성 admin)도 허용해야 한다.
-- 병행 기간 동안 대시보드 정책(rpt_*_admin)은 그대로 둔다 — 정책은 OR로 합쳐진다.
-- 조교·학생·공개 키는 여전히 접근 불가 (학부모 조회는 rpt_get_report 함수만).
-- 롤백: 아래 세 정책 DROP

CREATE POLICY rpt_meta_homepage_admin ON public.rpt_meta
  FOR ALL TO authenticated
  USING (get_user_role() = 'admin' AND is_active_user())
  WITH CHECK (get_user_role() = 'admin' AND is_active_user());

CREATE POLICY rpt_students_homepage_admin ON public.rpt_students
  FOR ALL TO authenticated
  USING (get_user_role() = 'admin' AND is_active_user())
  WITH CHECK (get_user_role() = 'admin' AND is_active_user());

CREATE POLICY rpt_corrections_homepage_admin ON public.rpt_corrections
  FOR ALL TO authenticated
  USING (get_user_role() = 'admin' AND is_active_user())
  WITH CHECK (get_user_role() = 'admin' AND is_active_user());
