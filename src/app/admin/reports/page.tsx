"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/common/Button";
import { AttendanceUploadCard } from "@/components/admin/reports/AttendanceUploadCard";
import { RosterUploadCard } from "@/components/admin/reports/RosterUploadCard";
import { CheckoutFlagList } from "@/components/admin/reports/CheckoutFlagList";
import { ymLabel } from "@/components/admin/reports/ExcelPicker";
import { ReportSendCard } from "@/components/admin/reports/ReportSendCard";
import { AccountLinkCard } from "@/components/admin/reports/AccountLinkCard";
import { MonthlyStudentsChart } from "@/components/admin/reports/MonthlyStudentsChart";
import { RetentionNotice } from "@/components/admin/reports/RetentionNotice";
import { createBrowserClient } from "@/lib/supabase/client";
import { logger } from "@/lib/logger";
import { collectCheckoutFlags, loadReportDataset } from "@/domains/report/service";
import type { ReportCorrection, ReportDataset } from "@/domains/report/model";

type Tab = "upload" | "checkout" | "link" | "send";

/** 월간 작업 순서대로 번호 (업로드 → 보정 → 발송). 계정 연결은 주 1회~월 1회 따로 */
const TABS: { key: Tab; label: string }[] = [
  { key: "upload", label: "1 업로드" },
  { key: "checkout", label: "2 퇴실 보정" },
  { key: "link", label: "3 계정 연결" },
  { key: "send", label: "4 알림톡 발송" },
];
const isTab = (v: string | null): v is Tab => TABS.some((t) => t.key === v);

/**
 * 월간 학습 리포트 관리 (Phase 15). 기능마다 쓰는 때가 달라 탭으로 나눈다(2026-12-01 원장 요청).
 * 탭은 주소(?tab=)에 남겨 새로고침·다른 화면의 링크(상담 화면 "보정하러 가기", 회원 상세 "계정 연결")가 그 탭으로 열린다.
 * 탭 내용은 모두 그려 두고 보이는 것만 바꾼다 — 탭을 오가도 업로드 미리보기·발송 진행 상황이 사라지지 않게.
 */
export default function AdminReportsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  const tab: Tab = isTab(tabParam) ? tabParam : "upload";

  const [dataset, setDataset] = useState<ReportDataset | null>(null);
  const [corrections, setCorrections] = useState<Record<string, ReportCorrection>>({});
  const [loadError, setLoadError] = useState(false);
  const [unlinkedCount, setUnlinkedCount] = useState<number | null>(null);
  // 보정 탭이 보는 월. null이면 최근 달. 발송 탭 "보정하러 가기"와 다른 화면 링크(?month=)가 정한다
  // (각 탭이 월을 따로 들고 있어 10월 발송에서 넘어가면 11월 보정이 열렸다)
  // 주소(?month=)에도 남겨 새로고침·다시 들어와도 같은 달이 열린다. 전체 월("")은 month=all
  const [checkoutMonth, setCheckoutMonth] = useState<string | null>(() => {
    const m = searchParams.get("month");
    return m === "all" ? "" : m;
  });
  // 발송 탭에서 보정으로 넘어온 달 — 보정 탭에 "발송으로 돌아가기"를 보인다
  const [sendReturnMonth, setSendReturnMonth] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoadError(false);
    try {
      const r = await loadReportDataset(createBrowserClient());
      setDataset(r.dataset);
      setCorrections(r.corrections);
    } catch (e) {
      logger.exception(e, "admin/reports 리포트 데이터 조회 실패");
      setLoadError(true);
    }
  }, []);

  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect -- 첫 진입 조회
  }, [load]);

  const setTab = (t: Tab, month: string | null = checkoutMonth) => {
    const sp = new URLSearchParams({ tab: t });
    if (month !== null) sp.set("month", month || "all");
    router.replace(`/admin/reports?${sp.toString()}`, { scroll: false });
  };

  const handleCorrectionChanged = (key: string, date: string, c: ReportCorrection | null) => {
    setCorrections((prev) => {
      const next = { ...prev };
      if (c) next[`${key}|${date}`] = c;
      else delete next[`${key}|${date}`];
      return next;
    });
  };

  // 탭 옆 숫자: 최근 달의 확인 안 한 퇴실 미체크, 연결 안 된 계정
  const latestMonth = dataset?.months[dataset.months.length - 1] ?? null;
  const pendingCheckout = useMemo(
    () =>
      dataset && latestMonth
        ? collectCheckoutFlags(dataset, corrections, latestMonth).filter((f) => !f.corrected).length
        : 0,
    [dataset, corrections, latestMonth]
  );
  const badge: Partial<Record<Tab, number>> = { checkout: pendingCheckout, link: unlinkedCount ?? 0 };

  if (loadError) {
    return (
      <div className="border border-rule bg-white px-4 py-10 text-center">
        <p className="text-body text-ink">리포트 데이터를 불러오지 못했습니다.</p>
        <div className="mt-3">
          <Button size="sm" variant="ghost" onClick={() => void load()}>
            다시 시도
          </Button>
        </div>
      </div>
    );
  }

  if (!dataset) {
    return <p className="border border-rule bg-white px-4 py-10 text-center text-body text-muted">불러오는 중…</p>;
  }

  // 주소로 들어온 월이 데이터에 없으면 최근 달 ("" = 전체 월)
  const shownCheckoutMonth =
    checkoutMonth !== null && (checkoutMonth === "" || dataset.months.includes(checkoutMonth))
      ? checkoutMonth
      : (latestMonth ?? "");

  return (
    <div className="space-y-5">
      {dataset.months.length ? (
        <MonthlyStudentsChart dataset={dataset} />
      ) : (
        <p className="border border-rule bg-white px-4 py-6 text-center text-body text-muted">
          아직 올린 출결이 없습니다. 1 업로드에서 출결 엑셀을 올려 주세요.
        </p>
      )}

      {/* 휴대폰에서는 줄바꿈 대신 가로 스크롤 (가이드 화면 탭과 같은 모양) */}
      <div role="tablist" aria-label="학습 리포트 작업" className="flex overflow-x-auto border-b border-rule">
        {TABS.map((t) => {
          const active = tab === t.key;
          const n = badge[t.key] ?? 0;
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              id={`tab-${t.key}`}
              aria-selected={active}
              aria-controls={`panel-${t.key}`}
              onClick={() => {
                setSendReturnMonth(null);
                setTab(t.key);
              }}
              className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-3 text-body font-medium transition-colors duration-200 cursor-pointer sm:px-4 ${
                active ? "border-navy text-navy" : "border-transparent text-muted hover:text-ink"
              }`}
            >
              {t.label}
              {n > 0 && (
                <span className="min-w-5 bg-[var(--color-status-warning-bg)] px-1.5 text-caption tabular-nums text-[var(--color-status-warning)]">
                  {n}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" id="panel-upload" aria-labelledby="tab-upload" hidden={tab !== "upload"}>
        <div className="grid gap-4 lg:grid-cols-2">
          <AttendanceUploadCard dataset={dataset} onSaved={() => void load()} />
          <RosterUploadCard dataset={dataset} onSaved={() => void load()} />
        </div>
        <RetentionNotice dataset={dataset} onDone={() => void load()} />
      </div>

      <div role="tabpanel" id="panel-checkout" aria-labelledby="tab-checkout" hidden={tab !== "checkout"}>
        {sendReturnMonth && (
          <button
            type="button"
            onClick={() => {
              setSendReturnMonth(null);
              setTab("send");
            }}
            className="mb-3 text-body font-medium text-navy underline hover:text-teal-dark transition-colors duration-200 cursor-pointer"
          >
            ← {ymLabel(sendReturnMonth)} 발송으로 돌아가기
          </button>
        )}
        <CheckoutFlagList
          dataset={dataset}
          corrections={corrections}
          month={shownCheckoutMonth}
          onMonthChange={(m) => {
            setCheckoutMonth(m);
            setTab("checkout", m);
          }}
          onCorrectionChanged={handleCorrectionChanged}
        />
      </div>

      <div role="tabpanel" id="panel-link" aria-labelledby="tab-link" hidden={tab !== "link"}>
        <AccountLinkCard onUnlinkedCount={setUnlinkedCount} />
      </div>

      <div role="tabpanel" id="panel-send" aria-labelledby="tab-send" hidden={tab !== "send"}>
        <ReportSendCard
          dataset={dataset}
          corrections={corrections}
          onGoCheckout={(m) => {
            setCheckoutMonth(m);
            setSendReturnMonth(m);
            setTab("checkout", m);
          }}
        />
      </div>
    </div>
  );
}
