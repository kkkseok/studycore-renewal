-- 068: 월간 리포트 개인 링크·발송 기록 (Phase 15 단계 4)
--
-- report_links: 받는 사람(학생/보호자)마다 따로 만드는 열람 링크. 토큰 원문은 저장하지 않고 sha256만.
--   링크 확인·열람 기록은 서버(service_role)가 한다. 공개 키·학생은 이 표를 못 본다.
-- report_sends: 같은 달·같은 학생·같은 받는 사람에게 한 번만 보내도록 선점(UNIQUE). 실패한 건만 다시 보낸다.
--   번호는 원문 대신 sha256(숫자만) — 발송 뒤 번호가 바뀌었는지 비교용. 번호 원문은 notification_logs에 있다.
-- 원장(활성 admin)은 조회와 링크 폐기(revoked_at)만. 발송 기록 쓰기는 서버만.
-- 롤백: DROP TABLE public.report_sends; DROP TABLE public.report_links;

CREATE TABLE IF NOT EXISTS public.report_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  student_key text NOT NULL,
  month text NOT NULL CHECK (month ~ '^[0-9]{4}-[0-9]{2}$'),
  audience text NOT NULL CHECK (audience IN ('guardian', 'student')),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  open_count integer NOT NULL DEFAULT 0,
  first_opened_at timestamptz,
  last_opened_at timestamptz,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS report_links_student_month_idx ON public.report_links (student_key, month);

CREATE TABLE IF NOT EXISTS public.report_sends (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_key text NOT NULL,
  month text NOT NULL CHECK (month ~ '^[0-9]{4}-[0-9]{2}$'),
  audience text NOT NULL CHECK (audience IN ('guardian', 'student')),
  link_id uuid REFERENCES public.report_links(id) ON DELETE SET NULL,
  phone_hash text NOT NULL,
  status text NOT NULL CHECK (status IN ('pending', 'sent', 'failed')),
  sent_via text CHECK (sent_via IN ('alimtalk', 'sms')),
  error text,
  attempts integer NOT NULL DEFAULT 1,
  sent_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (student_key, month, audience)
);
CREATE INDEX IF NOT EXISTS report_sends_month_idx ON public.report_sends (month);

ALTER TABLE public.report_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.report_sends ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.report_links, public.report_sends FROM anon;

DROP POLICY IF EXISTS report_links_admin_select ON public.report_links;
CREATE POLICY report_links_admin_select ON public.report_links
  FOR SELECT TO authenticated
  USING (get_user_role() = 'admin' AND is_active_user());

DROP POLICY IF EXISTS report_links_admin_revoke ON public.report_links;
CREATE POLICY report_links_admin_revoke ON public.report_links
  FOR UPDATE TO authenticated
  USING (get_user_role() = 'admin' AND is_active_user())
  WITH CHECK (get_user_role() = 'admin' AND is_active_user());

-- 원장 화면은 revoked_at만 바꾼다. 다른 칸(토큰·기한·학생)은 표 권한으로 막는다
REVOKE UPDATE ON public.report_links FROM authenticated;
GRANT UPDATE (revoked_at) ON public.report_links TO authenticated;
REVOKE INSERT, DELETE ON public.report_links FROM authenticated;

DROP POLICY IF EXISTS report_sends_admin_select ON public.report_sends;
CREATE POLICY report_sends_admin_select ON public.report_sends
  FOR SELECT TO authenticated
  USING (get_user_role() = 'admin' AND is_active_user());

REVOKE INSERT, UPDATE, DELETE ON public.report_sends FROM authenticated;
