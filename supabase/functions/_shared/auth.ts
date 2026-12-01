/**
 * Edge Function 호출자 확인: 서버(service_role)만 허용
 *
 * 함수 입구(verify_jwt=true)는 서명이 맞는 JWT면 공개 anon 키도 통과시킨다.
 * anon 키는 브라우저 코드에 들어 있으므로, 그대로 두면 누구나 학원 번호로 문자를 보낼 수 있다.
 * 서명은 입구가 이미 검증했으므로 여기서는 JWT의 role 값만 본다.
 * 호출처: src/app/api/notify/route.ts(notify-report 포함), src/domains/consultation/service.ts (둘 다 SUPABASE_SERVICE_ROLE_KEY)
 */
import { corsHeaders } from "./cors.ts";

function jwtRole(authorization: string | null): string | null {
  const token = (authorization ?? "").replace(/^Bearer\s+/i, "");
  const payload = token.split(".")[1];
  if (!payload) return null;
  try {
    const b64 = payload.replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    return JSON.parse(atob(padded))?.role ?? null;
  } catch {
    return null;
  }
}

/** service_role이 아니면 401 응답을, 맞으면 null을 돌려준다 */
export function rejectUnlessServiceRole(req: Request): Response | null {
  if (jwtRole(req.headers.get("Authorization")) === "service_role") return null;
  return new Response(JSON.stringify({ error: "Unauthorized" }), {
    status: 401,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
