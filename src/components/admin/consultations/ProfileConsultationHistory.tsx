"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getConsultationsForProfile } from "@/domains/consultation/service";
import {
  INFLOW_LABELS,
  INTAKE_CHANNEL_LABELS,
  LOG_METHOD_LABELS,
  type Consultation,
  type ConsultationLog,
} from "@/domains/consultation/model";
import { createBrowserClient } from "@/lib/supabase/client";
import { formatLogTime, programLabel, stateLabel } from "./labels";

/**
 * 재원생의 등록 전 문의(상담 화면에서 이 재원생과 연결한 문의)와 그 기록.
 * 재원생 상담 기록(Counseling) 아래에 붙여 등록 전·후를 한 흐름으로 본다.
 */
export function ProfileConsultationHistory({ profileId }: { profileId: string }) {
  const supabase = createBrowserClient();
  const [items, setItems] = useState<
    Array<{ consultation: Consultation; logs: ConsultationLog[] }>
  >([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    let cancelled = false;
    getConsultationsForProfile(supabase, profileId)
      .then((data) => {
        if (cancelled) return;
        setItems(data);
        setState("ready");
      })
      .catch(() => {
        if (!cancelled) setState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [supabase, profileId]);

  return (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-subhead font-bold text-ink">등록 전 문의</h3>
        <Link
          href="/admin/consultations"
          className="text-caption text-muted hover:text-ink transition-colors duration-200 cursor-pointer"
        >
          상담 화면에서 연결
        </Link>
      </div>

      {state === "loading" ? (
        <p className="text-body text-muted">불러오는 중...</p>
      ) : state === "error" ? (
        <p className="text-body text-[var(--color-status-error)]">
          등록 전 문의를 불러오지 못했습니다.
        </p>
      ) : items.length === 0 ? (
        <div className="border border-rule bg-white py-8 text-center">
          <p className="text-body text-muted">
            연결된 문의가 없습니다. 상담 화면의 문의 상세에서 이 재원생과 연결할 수 있습니다.
          </p>
        </div>
      ) : (
        items.map(({ consultation: c, logs }) => (
          <div key={c.id} className="border border-rule bg-white card-md space-y-3">
            <div>
              <div className="flex items-baseline justify-between gap-3">
                <p className="text-body font-medium text-ink">
                  {c.inquired_at} 문의 · {programLabel(c.program, c.season_year)} ·{" "}
                  {stateLabel(c.status, c.outcome)}
                </p>
                <Link
                  href={`/admin/consultations?id=${c.id}`}
                  className="shrink-0 text-caption text-navy underline hover:text-teal-dark transition-colors duration-200 cursor-pointer"
                >
                  이 문의 열기
                </Link>
              </div>
              <p className="text-caption text-muted">
                {INTAKE_CHANNEL_LABELS[c.intake_channel]} 접수
                {c.inflow ? ` · ${INFLOW_LABELS[c.inflow]}` : ""}
              </p>
            </div>
            {c.message && (
              <p className="whitespace-pre-wrap text-body text-ink leading-prose">
                {c.message}
              </p>
            )}
            {logs.length > 0 && (
              <ol className="space-y-2">
                {logs.map((log) => (
                  <li key={log.id} className="border-l-2 border-rule pl-3">
                    <p className="text-caption text-muted">
                      {formatLogTime(log.contacted_at)} · {LOG_METHOD_LABELS[log.method]}
                      {log.author?.name ? ` · ${log.author.name}` : ""}
                    </p>
                    <p className="whitespace-pre-wrap text-body text-ink leading-prose">
                      {log.content}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </div>
        ))
      )}
    </section>
  );
}
