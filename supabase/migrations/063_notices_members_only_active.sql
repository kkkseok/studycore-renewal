-- 063_notices_members_only_active.sql
-- 회원 전용 공지(visibility = 'members_only')가 로그인만 하면 누구에게나 읽혔다.
-- 정책 "Authenticated users can read all published notices"의 조건이 is_published = true 뿐이라
-- 카카오로 가입만 하고 승인 대기(pending)인 계정, 비활성(inactive) 재원생, 폐지된 역할도
-- 화면 대신 API로 회원 전용 공지를 조회할 수 있었다.
--
-- 바꾼 뒤: 게시된 공지 중 public은 그대로 누구나(별도 정책 "Anyone can read public published notices"),
--          members_only는 활성 재원생과 활성 스태프만.
-- notice_attachments의 조회 정책은 notices를 EXISTS로 다시 조회하므로(그 조회에도 notices RLS가 적용)
-- 이 변경만으로 회원 전용 공지의 첨부 목록도 같은 기준으로 막힌다.
-- (첨부 파일 자체는 공개 버킷 notice-attachments에 있어 URL을 알면 받을 수 있다 — 이번 범위 밖)

BEGIN;

ALTER POLICY "Authenticated users can read all published notices" ON public.notices
  USING (
    is_published = true
    AND (
      visibility = 'public'
      OR public.is_staff()
      OR (public.get_user_role() = 'student' AND public.is_active_user())
    )
  );

COMMIT;
