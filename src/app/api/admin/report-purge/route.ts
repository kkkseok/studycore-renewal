import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceRoleClient } from "@/lib/supabase/server";
import { hasAdminAccess } from "@/lib/constants";
import { AUDIT_ACTIONS, AUDIT_RESOURCES, createAuditLog } from "@/lib/audit";
import { purgeExpiredReportStudents } from "@/domains/report/service";

/**
 * 리포트 보유 기간 정리 (마지막 출결 후 1년, 2026-12-01 원장 결정)
 * 원장(활성 admin)만. 화면이 보낸 학생 키 중 서버가 다시 계산해 기간이 지난 학생만 지운다.
 * 지우는 표: rpt_corrections · report_sends · report_links · rpt_students (원장 RLS로는 발송 기록을 못 지워 service_role로)
 */
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });

  const { data: profile } = await supabase.from("profiles").select("role, status").eq("id", user.id).single();
  if (!profile || !hasAdminAccess(profile.role) || profile.status !== "active") {
    return NextResponse.json({ error: "관리자 권한이 필요합니다." }, { status: 403 });
  }

  let keys: unknown;
  try {
    keys = (await request.json())?.keys;
  } catch {
    return NextResponse.json({ error: "잘못된 요청 형식입니다." }, { status: 400 });
  }
  if (!Array.isArray(keys) || !keys.length || keys.length > 1000 || !keys.every((k) => typeof k === "string" && k.length <= 100)) {
    return NextResponse.json({ error: "지울 학생 목록이 필요합니다." }, { status: 400 });
  }

  try {
    const result = await purgeExpiredReportStudents(createServiceRoleClient(), keys as string[]);
    await createAuditLog(supabase, {
      actorId: user.id,
      action: AUDIT_ACTIONS.REPORT_PURGE,
      resourceType: AUDIT_RESOURCES.REPORT,
      changes: { deleted: result.deleted, skipped: result.skipped },
    });
    return NextResponse.json({ success: true, ...result });
  } catch (e) {
    console.error("리포트 기록 정리 실패:", e);
    return NextResponse.json(
      { success: false, error: e instanceof Error ? e.message : "정리하지 못했습니다." },
      { status: 500 }
    );
  }
}
