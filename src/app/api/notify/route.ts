import { NextRequest, NextResponse } from "next/server";
import { createClient, createAdminClient, createServiceRoleClient } from "@/lib/supabase/server";
import { hasAdminAccess, isStaffRole } from "@/lib/constants";
import { AUDIT_ACTIONS, AUDIT_RESOURCES, createAuditLog } from "@/lib/audit";
import { failReportSends, prepareReportSends, prepareReportTestSend } from "@/domains/report/service";

/**
 * 알림 발송 API Route (서버사이드)
 *
 * 클라이언트는 식별자(questionId/noticeId)와 최소 입력만 보내고,
 * 실제 메시지 본문·수신자는 서버에서 DB로 재계산해 Edge Function에 전달한다.
 *
 * 권한 매트릭스
 * - question: 인증된 사용자(학생/스태프). 본인 작성 질문만 알림 발송 가능.
 * - answer:  스태프(조교 포함). 수신자·본문은 서버가 질문에서 다시 계산한다.
 * - notice:  admin만.
 * - custom:  admin만. recipients/message는 서버에서 한도(개수·길이) 검증.
 * - report:  admin만. 클라이언트는 월만 보낸다. 대상·번호·링크·본문은 서버가 리포트 데이터로 계산(sendMonthlyReports).
 * - report_test: admin만. 월·학생 키·받을 번호 하나. 발송 기록(report_sends)에 넣지 않고 결과를 기다려 돌려준다.
 */

const VALID_TYPES = new Set(["question", "answer", "notice", "custom", "report", "report_test"]);
const ADMIN_ONLY_TYPES = new Set(["notice", "custom", "report", "report_test"]);
const MAX_CUSTOM_RECIPIENTS = 500;
const MAX_CUSTOM_MESSAGE_LENGTH = 1000;

interface CustomRecipient {
  userId?: string;
  name?: string;
  phone?: string;
  isParent?: boolean;
}

export async function POST(request: NextRequest) {
  try {
    // 1. 인증
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { success: false, error: "로그인이 필요합니다." },
        { status: 401 }
      );
    }

    // 2. 요청 파싱 + 타입 검증
    let body: Record<string, unknown>;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "잘못된 요청 형식입니다." },
        { status: 400 }
      );
    }

    const type = body.type as string | undefined;
    if (!type || !VALID_TYPES.has(type)) {
      return NextResponse.json(
        { success: false, error: "지원하지 않는 알림 타입입니다." },
        { status: 400 }
      );
    }

    // 3. 역할 조회 + 권한 매트릭스
    const { data: profile } = await supabase
      .from("profiles")
      .select("role, name")
      .eq("id", user.id)
      .single();
    const userRole = profile?.role;

    if (ADMIN_ONLY_TYPES.has(type) && !hasAdminAccess(userRole)) {
      return NextResponse.json(
        { success: false, error: "관리자 권한이 필요합니다." },
        { status: 403 }
      );
    }

    // 답변 알림은 답변 권한이 있는 스태프 전체(조교 포함)
    if (type === "answer" && !isStaffRole(userRole)) {
      return NextResponse.json(
        { success: false, error: "스태프 권한이 필요합니다." },
        { status: 403 }
      );
    }

    const adminClient = await createAdminClient();

    if (type === "report") {
      return await sendMonthlyReports(createServiceRoleClient(), supabase, user.id, body.month);
    }
    if (type === "report_test") {
      return await sendReportTest(createServiceRoleClient(), supabase, user.id, body);
    }

    let functionName: string;
    let edgeFunctionBody: Record<string, unknown>;

    // 4. type별 서버 재계산
    if (type === "question") {
      const questionId = body.questionId as string | undefined;
      if (!questionId) {
        return NextResponse.json(
          { success: false, error: "questionId가 필요합니다." },
          { status: 400 }
        );
      }

      const { data: q } = await adminClient
        .from("questions")
        .select("author_id, title")
        .eq("id", questionId)
        .single();

      if (!q) {
        return NextResponse.json(
          { success: false, error: "질문을 찾을 수 없습니다." },
          { status: 404 }
        );
      }

      // 본인이 작성한 질문에 대해서만 알림 발송 허용
      if (q.author_id !== user.id) {
        return NextResponse.json(
          { success: false, error: "본인 질문이 아닙니다." },
          { status: 403 }
        );
      }

      functionName = "notify-question";
      edgeFunctionBody = {
        questionId,
        studentName: profile?.name || "학생",
        title: q.title,
      };
    } else if (type === "answer") {
      const questionId = body.questionId as string | undefined;
      if (!questionId) {
        return NextResponse.json(
          { success: false, error: "questionId가 필요합니다." },
          { status: 400 }
        );
      }

      const { data: q } = await adminClient
        .from("questions")
        .select("author_id, title")
        .eq("id", questionId)
        .single();

      if (!q) {
        return NextResponse.json(
          { success: false, error: "질문을 찾을 수 없습니다." },
          { status: 404 }
        );
      }

      functionName = "notify-answer";
      edgeFunctionBody = {
        questionId,
        studentId: q.author_id,
        mentorName: profile?.name || "스터디코어",
        questionTitle: q.title,
      };
    } else if (type === "notice") {
      const noticeId = body.noticeId as string | undefined;
      const noticeTitle = body.noticeTitle as string | undefined;
      const includeParents = body.includeParents === true;

      if (!noticeId || !noticeTitle) {
        return NextResponse.json(
          { success: false, error: "noticeId, noticeTitle이 필요합니다." },
          { status: 400 }
        );
      }

      const { data: students, error: queryError } = await adminClient
        .from("profiles")
        .select("id, name, phone, parent_phone")
        .eq("role", "student")
        .eq("status", "active")
        .not("phone", "is", null);

      if (queryError || !students || students.length === 0) {
        return NextResponse.json(
          { success: false, error: "발송 대상 재원생이 없습니다." },
          { status: 400 }
        );
      }

      const recipients: { userId: string; name: string; phone: string; isParent?: boolean }[] = [];
      for (const s of students) {
        if (s.phone) {
          recipients.push({ userId: s.id, name: s.name, phone: s.phone });
        }
        if (includeParents && s.parent_phone) {
          recipients.push({
            userId: s.id,
            name: `${s.name} 학부모`,
            phone: s.parent_phone,
            isParent: true,
          });
        }
      }

      const noticeUrl = `https://www.studycore.kr/notices/${noticeId}`;
      functionName = "send-kakao-alimtalk";
      edgeFunctionBody = {
        type: "notice",
        recipients,
        noticeTitle,
        noticeUrl,
        message: `[스터디코어] 새 공지사항: ${noticeTitle}\n\n${noticeUrl}`,
        sentBy: user.id,
      };
    } else {
      // type === "custom"
      const recipients = body.recipients as CustomRecipient[] | undefined;
      const message = body.message as string | undefined;

      if (!Array.isArray(recipients) || recipients.length === 0) {
        return NextResponse.json(
          { success: false, error: "수신자가 필요합니다." },
          { status: 400 }
        );
      }
      if (recipients.length > MAX_CUSTOM_RECIPIENTS) {
        return NextResponse.json(
          { success: false, error: `한 번에 최대 ${MAX_CUSTOM_RECIPIENTS}명까지 발송 가능합니다.` },
          { status: 400 }
        );
      }
      if (!message || typeof message !== "string" || message.trim().length === 0) {
        return NextResponse.json(
          { success: false, error: "메시지가 필요합니다." },
          { status: 400 }
        );
      }
      if (message.length > MAX_CUSTOM_MESSAGE_LENGTH) {
        return NextResponse.json(
          { success: false, error: `메시지는 최대 ${MAX_CUSTOM_MESSAGE_LENGTH}자까지 가능합니다.` },
          { status: 400 }
        );
      }

      // 모든 수신자가 phone을 가지는지 검증 (서버 측 형식 검증)
      const validRecipients = recipients.filter(
        (r) => typeof r?.phone === "string" && r.phone.trim().length > 0
      );
      if (validRecipients.length === 0) {
        return NextResponse.json(
          { success: false, error: "유효한 전화번호가 없습니다." },
          { status: 400 }
        );
      }

      functionName = "send-kakao-alimtalk";
      edgeFunctionBody = {
        type: "custom",
        recipients: validRecipients,
        message,
        sentBy: user.id,
      };
    }

    // 5. Service Role Key로 Edge Function 호출
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !serviceRoleKey) {
      return NextResponse.json(
        { success: false, error: "서버 설정 오류" },
        { status: 500 }
      );
    }

    const response = await fetch(
      `${supabaseUrl}/functions/v1/${functionName}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${serviceRoleKey}`,
        },
        body: JSON.stringify(edgeFunctionBody),
      }
    );

    const result = await response.json();

    if (!response.ok) {
      return NextResponse.json(
        { success: false, error: result.error || "알림 발송 실패" },
        { status: response.status }
      );
    }

    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    console.error("알림 API 오류:", error);
    return NextResponse.json(
      { success: false, error: "서버 오류가 발생했습니다." },
      { status: 500 }
    );
  }
}

type ServerClient = Awaited<ReturnType<typeof createClient>>;
type AdminClient = ReturnType<typeof createServiceRoleClient>;

/**
 * 월간 리포트 알림톡 (Phase 15 단계 4).
 * 대상 계산·링크 생성·발송 선점은 여기서 끝내고, 실제 발송은 notify-report가 응답 뒤에 이어서 한다
 * (140건 ≈ 1분이라 이 요청이 기다리지 않는다). 원장 화면은 report_sends 상태를 다시 읽어 결과를 본다.
 */
async function sendMonthlyReports(admin: AdminClient, supabase: ServerClient, userId: string, monthInput: unknown) {
  const month = typeof monthInput === "string" && /^\d{4}-\d{2}$/.test(monthInput) ? monthInput : null;
  if (!month) {
    return NextResponse.json({ success: false, error: "month(YYYY-MM)가 필요합니다." }, { status: 400 });
  }
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;
  if (!supabaseUrl || !serviceRoleKey || !siteUrl) {
    return NextResponse.json({ success: false, error: "서버 설정 오류" }, { status: 500 });
  }

  let plan: Awaited<ReturnType<typeof prepareReportSends>>;
  try {
    plan = await prepareReportSends(admin, { month, sentBy: userId, siteUrl });
  } catch (e) {
    console.error("리포트 발송 준비 실패:", e);
    const message = e instanceof Error ? e.message : "발송 준비에 실패했습니다.";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
  const summary = {
    queued: plan.jobs.length,
    alreadySent: plan.alreadySent,
    inProgress: plan.inProgress,
    noPhone: plan.noPhone,
  };
  if (!plan.jobs.length) return NextResponse.json({ success: true, ...summary });

  const sendIds = plan.jobs.map((j) => j.sendId).filter((id): id is string => !!id);
  let edgeError: string | null = null;
  try {
    const res = await fetch(`${supabaseUrl}/functions/v1/notify-report`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${serviceRoleKey}` },
      body: JSON.stringify({ jobs: plan.jobs, sentBy: userId }),
    });
    if (!res.ok) {
      const r = (await res.json().catch(() => ({}))) as { error?: string };
      edgeError = r.error || `발송 함수 오류 (${res.status})`;
    }
  } catch (e) {
    edgeError = e instanceof Error ? e.message : String(e);
  }

  if (edgeError) {
    await failReportSends(admin, sendIds, edgeError);
    return NextResponse.json({ success: false, error: edgeError, ...summary }, { status: 502 });
  }

  await createAuditLog(supabase, {
    actorId: userId,
    action: AUDIT_ACTIONS.REPORT_SEND,
    resourceType: AUDIT_RESOURCES.REPORT,
    changes: { month, queued: summary.queued },
  });
  return NextResponse.json({ success: true, ...summary });
}

/**
 * 리포트 시험 발송 한 건 (원장 번호로 먼저 받아 보기).
 * 실제 발송과 같은 Edge Function·같은 본문을 쓰되, 응답을 기다려 성공·실패·수단(알림톡/문자)을 바로 돌려준다.
 */
async function sendReportTest(admin: AdminClient, supabase: ServerClient, userId: string, body: Record<string, unknown>) {
  const month = typeof body.month === "string" && /^\d{4}-\d{2}$/.test(body.month) ? body.month : null;
  const studentKey = typeof body.studentKey === "string" && body.studentKey.length <= 100 ? body.studentKey : null;
  const phone = typeof body.phone === "string" && body.phone.length <= 20 ? body.phone : null;
  if (!month || !studentKey || !phone) {
    return NextResponse.json({ success: false, error: "월·학생·받을 번호가 필요합니다." }, { status: 400 });
  }
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;
  if (!supabaseUrl || !serviceRoleKey || !siteUrl) {
    return NextResponse.json({ success: false, error: "서버 설정 오류" }, { status: 500 });
  }

  let job;
  try {
    job = await prepareReportTestSend(admin, { month, studentKey, phone, sentBy: userId, siteUrl });
  } catch (e) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : "준비 실패" }, { status: 400 });
  }

  let result: { sent?: number; failed?: number; results?: { success: boolean; sentVia?: string; error?: string }[]; error?: string };
  try {
    const res = await fetch(`${supabaseUrl}/functions/v1/notify-report`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${serviceRoleKey}` },
      body: JSON.stringify({ jobs: [job], sentBy: userId, wait: true, test: true }),
    });
    result = await res.json().catch(() => ({}));
    if (!res.ok) {
      return NextResponse.json(
        { success: false, error: result.error || `발송 함수 오류 (${res.status})` },
        { status: 502 }
      );
    }
  } catch (e) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }

  const one = result.results?.[0];
  await createAuditLog(supabase, {
    actorId: userId,
    action: AUDIT_ACTIONS.REPORT_TEST_SEND,
    resourceType: AUDIT_RESOURCES.REPORT,
    changes: { month, success: !!one?.success, sentVia: one?.sentVia ?? null },
  });
  return NextResponse.json({
    success: !!one?.success,
    sentVia: one?.sentVia ?? null,
    error: one?.success ? undefined : one?.error ?? "발송 결과를 받지 못했습니다.",
  });
}
