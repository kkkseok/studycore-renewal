import crypto from "node:crypto";
import { NextRequest, NextResponse, after } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import {
  submitConsultation,
  notifyConsultationCreated,
} from "@/domains/consultation/service";
import {
  consultationFormSchema,
  type ConsultationFormInput,
} from "@/domains/consultation/model";
import {
  extractFbpFbcFromCookieHeader,
  sendMetaLeadEvent,
} from "@/lib/meta/capi";
import { isActiveLandingSlug } from "@/domains/landing/service";
import { checkRateLimitDB, CONSULT_RATE_LIMIT } from "@/lib/rate-limit";
import { logger } from "@/lib/logger";

/**
 * 광고 랜딩페이지 리드 수집 API (서버사이드)
 *
 * 대상: public/landing/studycore-summer-landing.html 등 광고 랜딩페이지의 리드 폼.
 * 랜딩 폼이 보내는 payload(phoneNumber / custom_data / utm_* )를 표준 상담 입력으로
 * 매핑한 뒤, 홈페이지 상담과 동일한 submitConsultation 파이프라인으로 처리한다.
 *   → consultations 테이블 저장(source/utm/marketing_consent 포함)
 *   → 관리자 알림톡(notify-consult Edge Function)
 *   → 어드민 /admin/consultations 에서 "광고 유입"으로 확인
 *
 * 같은 오리진(Next public/)에서 서빙되므로 CORS 헤더는 불필요하다.
 */

interface LandingLeadPayload {
  name?: string;
  phoneNumber?: string;
  clinic_id?: string;
  landing_page_id?: string;
  inflowUrl?: string;
  utm_source?: string | null;
  utm_medium?: string | null;
  utm_campaign?: string | null;
  utm_content?: string | null;
  utm_term?: string | null;
  custom_data?: {
    product?: string;
    event_period?: string;
    school?: string;
    grade?: string;
    price?: number;
    price_discounted?: number;
    price_note?: string;
    capacity?: number;
    marketing_consent?: boolean;
    fbclid?: string | null;
  };
}

export async function POST(request: NextRequest) {
  try {
    // 0. Rate limiting (IP 기준, 상담 신청과 동일 정책: 1분 3회)
    const forwarded = request.headers.get("x-forwarded-for");
    const ip = forwarded?.split(",")[0]?.trim() || "unknown";
    // check_rate_limit은 service_role 전용(064) — 공개 키로 남의 IP 카운터를 조작하지 못하게
    const rateClient = await createAdminClient();
    const rateLimitResult = await checkRateLimitDB(
      rateClient,
      `lead:${ip}`,
      CONSULT_RATE_LIMIT
    );

    if (!rateLimitResult.success) {
      const retryAfter = Math.ceil(
        (rateLimitResult.resetTime - Date.now()) / 1000
      );
      return NextResponse.json(
        {
          success: false,
          error: "너무 많은 요청입니다. 잠시 후 다시 시도해 주세요.",
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(retryAfter),
            "X-RateLimit-Remaining": "0",
            "X-RateLimit-Reset": String(rateLimitResult.resetTime),
          },
        }
      );
    }

    // 1. 요청 본문 파싱
    const body = (await request.json()) as LandingLeadPayload;
    const cd = body.custom_data ?? {};

    // 2. 랜딩 payload → 표준 상담 입력으로 매핑
    //    광고 리드는 상담 유형을 "프로그램 문의"(program)로 고정하고,
    //    유입 경로/추적값은 source·utm 컬럼에 보존한다.
    const formInput: ConsultationFormInput = {
      name: (body.name ?? "").trim(),
      phone: (body.phoneNumber ?? "").trim(),
      school: cd.school?.trim() || undefined,
      grade: cd.grade?.trim() || undefined,
      consultType: "program",
      source: body.landing_page_id || "ad",
      utm: {
        landing_page_id: body.landing_page_id ?? null,
        inflow_url: body.inflowUrl ?? null,
        utm_source: body.utm_source ?? null,
        utm_medium: body.utm_medium ?? null,
        utm_campaign: body.utm_campaign ?? null,
        utm_content: body.utm_content ?? null,
        utm_term: body.utm_term ?? null,
        fbclid: cd.fbclid ?? null,
        product: cd.product ?? null,
      },
      marketingConsent: Boolean(cd.marketing_consent),
    };

    // 3. 유효성 검사 (이름/전화번호 형식 등)
    const validation = consultationFormSchema.safeParse(formInput);
    if (!validation.success) {
      return NextResponse.json(
        { success: false, error: validation.error.issues[0].message },
        { status: 400 }
      );
    }

    // 4. RLS 우회 클라이언트로 저장 (비로그인 인입 허용). 알림은 응답 후 처리(deferNotify).
    const supabase = await createAdminClient();

    // 유입 경로(source)는 활성 랜딩 slug일 때만 받는다. 임의 값이 광고 집계·안내 문자 조건을 흐리지 않게.
    // 조회 오류면 리드를 잃지 않도록 받은 값을 그대로 둔다
    const leadInput: ConsultationFormInput = { ...validation.data };
    if (leadInput.source && leadInput.source !== "ad") {
      try {
        if (!(await isActiveLandingSlug(supabase, leadInput.source))) leadInput.source = "ad";
      } catch (e) {
        logger.exception(e, "webhook/lead 랜딩 slug 확인 실패 — 받은 source 유지");
      }
    }

    const result = await submitConsultation(supabase, leadInput, {
      deferNotify: true,
    });

    if (!result.success || !result.consultation) {
      return NextResponse.json(
        { success: false, error: result.error },
        { status: 500 }
      );
    }

    // 5. 알림톡/SMS(Edge Function) + Meta CAPI는 사용자 응답을 막지 않도록 백그라운드(after)로 처리.
    //    같은 event_id를 응답으로 내려 랜딩의 브라우저 픽셀(fbq Lead)과 공유 → 중복 제거.
    //    _fbp/_fbc 쿠키는 랜딩 픽셀이 생성 → 같은 오리진이라 이 요청 cookie에 자동 포함됨.
    //    (헤더 파생값은 응답 반환 전에 미리 추출해 클로저로 캡처한다.)
    const consultation = result.consultation;
    const eventId = crypto.randomUUID();
    const { fbp, fbc } = extractFbpFbcFromCookieHeader(
      request.headers.get("cookie")
    );
    const userAgent = request.headers.get("user-agent") ?? undefined;
    const fallbackBase =
      process.env.NEXT_PUBLIC_SITE_URL ?? "https://studycore.kr";
    const eventSourceUrl =
      body.inflowUrl ||
      request.headers.get("referer") ||
      `${request.headers.get("origin") ?? fallbackBase}/landing/${
        body.landing_page_id ?? ""
      }`;

    after(async () => {
      await notifyConsultationCreated(consultation);
      await sendMetaLeadEvent({
        eventId,
        eventSourceUrl,
        user: {
          firstName: validation.data.name,
          phone: validation.data.phone,
          country: "kr",
          externalId: validation.data.phone.replace(/\D/g, ""),
          ip: ip !== "unknown" ? ip : undefined,
          userAgent,
          fbp,
          fbc,
        },
      });
    });

    // 6. 성공 응답 (랜딩 게이트웨이는 eventId로 fbq Lead 발사 + response.ok 확인)
    return NextResponse.json({
      success: true,
      message: "신청이 접수되었습니다.",
      consultationId: consultation.id,
      eventId,
    });
  } catch (error) {
    console.error("리드 수집 API 오류:", error);
    return NextResponse.json(
      {
        success: false,
        error: "서버 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.",
      },
      { status: 500 }
    );
  }
}
