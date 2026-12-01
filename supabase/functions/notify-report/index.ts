/**
 * 월간 학습 리포트 알림톡 Edge Function (Phase 15 단계 4)
 *
 * 호출처: src/app/api/notify/route.ts (type "report"). 대상·번호·링크·본문은 그쪽이 DB로 계산해 넘긴다.
 * 받은 건은 응답 뒤에 이어서 보낸다(EdgeRuntime.waitUntil) — 140건이면 1분 남짓이라 요청이 기다리지 않게.
 * 한 건마다 report_sends 상태(sent/failed)를 갱신하고 notification_logs에 남긴다(링크 토큰은 남기지 않음).
 *
 * 알림톡 템플릿 ID는 Supabase secret REPORT_TEMPLATE_ID (Solapi 검수 승인 후 등록).
 * 없으면 아무것도 보내지 않고 503 — 호출측이 선점한 건을 실패로 돌린다.
 * 알림톡이 실패하면 같은 번호로 LMS를 보낸다(_shared/alimtalk.ts).
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { sendAlimtalk } from "../_shared/alimtalk.ts";
import { corsHeaders, handleCors } from "../_shared/cors.ts";
import { rejectUnlessServiceRole } from "../_shared/auth.ts";
import { logNotification } from "../_shared/notification-logger.ts";

interface ReportJob {
  sendId: string;
  to: string;
  recipientName: string;
  audience: "guardian" | "student";
  variables: Record<string, string>;
  fallbackText: string;
  logText: string;
}

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

const MAX_JOBS = 500;
const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

function isJob(j: unknown): j is ReportJob {
  const x = j as ReportJob;
  return (
    !!x && typeof x.sendId === "string" && typeof x.to === "string" && typeof x.fallbackText === "string" &&
    typeof x.logText === "string" && typeof x.variables === "object" && x.variables !== null
  );
}

async function runJobs(jobs: ReportJob[], templateId: string, sentBy: string | undefined) {
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  let sent = 0;
  let failed = 0;
  for (const job of jobs) {
    let result: Awaited<ReturnType<typeof sendAlimtalk>>;
    try {
      result = await sendAlimtalk({
        to: job.to,
        templateCode: templateId,
        variables: job.variables,
        omitRequestText: true,
        fallbackMessage: job.fallbackText,
        fallbackSubject: `[스터디코어1.0] ${job.variables["월"] ?? ""} 학습 리포트`,
      });
    } catch (e) {
      result = { success: false, error: e instanceof Error ? e.message : String(e) };
    }
    if (result.success) sent++;
    else failed++;

    const now = new Date().toISOString();
    const { error: updateError } = await supabase
      .from("report_sends")
      .update({
        status: result.success ? "sent" : "failed",
        sent_via: result.success ? result.sentVia ?? "alimtalk" : null,
        error: result.success ? null : (result.error ?? "발송 실패").slice(0, 500),
        sent_at: result.success ? now : null,
        updated_at: now,
      })
      .eq("id", job.sendId);
    if (updateError) console.error("report_sends 갱신 실패:", job.sendId, updateError.message);

    await logNotification({
      type: result.sentVia === "sms" ? "sms" : "alimtalk",
      recipient_phone: job.to,
      recipient_name: job.recipientName,
      message: job.logText,
      template_code: templateId,
      status: result.success ? "sent" : "failed",
      error_message: result.success ? undefined : result.error,
      sent_by: sentBy,
      metadata: {
        trigger: "report",
        month: job.variables["월"],
        audience: job.audience,
        reportSendId: job.sendId,
        sentVia: result.sentVia,
        alimtalkError: result.alimtalkError,
      },
    });

    await new Promise((r) => setTimeout(r, 100)); // Solapi 속도 제한
  }
  console.log(`notify-report 완료: 성공 ${sent} · 실패 ${failed}`);
}

serve(async (req: Request) => {
  const corsResponse = handleCors(req);
  if (corsResponse) return corsResponse;

  const unauthorized = rejectUnlessServiceRole(req);
  if (unauthorized) return unauthorized;

  let body: { jobs?: unknown; sentBy?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: "잘못된 요청 형식입니다." }, 400);
  }
  const jobs = Array.isArray(body.jobs) ? body.jobs : [];
  if (!jobs.length || jobs.length > MAX_JOBS || !jobs.every(isJob)) {
    return json({ error: `발송 목록이 비었거나 형식이 맞지 않습니다(최대 ${MAX_JOBS}건).` }, 400);
  }

  const templateId = Deno.env.get("REPORT_TEMPLATE_ID");
  if (!templateId) {
    return json({ error: "리포트 알림톡 템플릿 ID(REPORT_TEMPLATE_ID)가 설정되지 않았습니다." }, 503);
  }

  const work = runJobs(jobs, templateId, body.sentBy).catch((e) => console.error("notify-report 실패:", e));
  if (typeof EdgeRuntime !== "undefined" && EdgeRuntime?.waitUntil) {
    EdgeRuntime.waitUntil(work);
    return json({ accepted: jobs.length }, 202);
  }
  await work; // 로컬 실행 등 waitUntil이 없으면 끝까지 기다린다
  return json({ accepted: jobs.length }, 200);
});
