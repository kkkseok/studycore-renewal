-- 067: 리포트 학생 ↔ 홈페이지 계정 연결 + 학생 본인 리포트 조회 (Phase 15 단계 3)
--
-- 1) rpt_students.profile_id: 원장이 확정하는 연결(자동 연결 안 함). 한 계정은 한 리포트 학생에만.
--    대시보드·홈페이지 업로드는 이 칸을 보내지 않으므로(upsert는 보낸 칸만 갱신) 연결이 유지된다.
-- 2) rpt_get_my_report(): 로그인한 활성 재원생 본인의 리포트만. 학부모용 rpt_get_report와 같은 모양이며
--    연락처·주소·전화 뒷4는 내보내지 않는다. rpt_students 표 자체는 학생에게 열지 않는다(행에 보호자 번호·주소가 있음).
-- 롤백: DROP FUNCTION public.rpt_get_my_report(); DROP INDEX rpt_students_profile_id_key; ALTER TABLE rpt_students DROP COLUMN profile_id;

ALTER TABLE public.rpt_students
  ADD COLUMN IF NOT EXISTS profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS rpt_students_profile_id_key
  ON public.rpt_students (profile_id) WHERE profile_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.rpt_get_my_report()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_student public.rpt_students;
  v_meta public.rpt_meta;
  v_corr jsonb;
BEGIN
  IF auth.uid() IS NULL OR get_user_role() <> 'student' OR NOT is_active_user() THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_student FROM public.rpt_students WHERE profile_id = auth.uid() LIMIT 1;
  IF NOT FOUND THEN
    RETURN NULL;   -- 아직 연결되지 않음
  END IF;

  SELECT * INTO v_meta FROM public.rpt_meta WHERE id = 1;

  SELECT coalesce(jsonb_object_agg(c.date, c.payload), '{}'::jsonb) INTO v_corr
    FROM public.rpt_corrections c WHERE c.student_key = v_student.key;

  RETURN jsonb_build_object(
    'student', jsonb_build_object(
      'key', v_student.key, 'name', v_student.name, 'seat', v_student.seat,
      'profile', jsonb_build_object(
        'grade',      v_student.profile ->> 'grade',
        'school',     v_student.profile ->> 'school',
        'status',     v_student.profile ->> 'status',
        'enrolledAt', v_student.profile ->> 'enrolledAt'
      ),
      'months', coalesce(v_student.data -> 'months', '{}'::jsonb)
    ),
    'months', coalesce(v_meta.months, '[]'::jsonb),
    'openDays', coalesce(v_meta.open_days, '{}'::jsonb),
    'classAverages', coalesce(v_meta.class_averages, '{}'::jsonb),
    'corrections', v_corr
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.rpt_get_my_report() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpt_get_my_report() TO authenticated;
