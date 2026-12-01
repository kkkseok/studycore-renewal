"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { computeMonth } from "@/domains/report/calc/aggregate";
import { previousMonth } from "@/domains/report/service";
import type { ClassAverage, ComputedMonth, ReportViewData } from "@/domains/report/model";
import { DayDetailModal } from "./DayDetailModal";
import { DOW, deltaSentence, dowOf, fmtHM, pad2, ymLabel } from "./format";

/**
 * 월간 학습 리포트 화면 (학생 /my/report · 학부모 링크 /report/[token] · 원장 상담 화면 공용)
 * 숫자·규칙은 대시보드(report.studycore.kr)와 같다. 반 평균은 업로드 때 저장한 값.
 *
 * 순서(원장 인터뷰 2026-12-01: 상담 때 가장 먼저 보는 것 = 이번 달 순공부시간 + 지난달 대비):
 * 요약 → 반 비교 → 달력 → 자세히(평일·주말). 확인할 것이 있을 때만 안내를 띄운다.
 * correctionHref: 원장 화면에서만 — 확인 필요 안내에 "보정하러 가기" 링크
 */
export function ReportView({
  data,
  initialMonth,
  correctionHref,
}: {
  data: ReportViewData;
  initialMonth?: string;
  correctionHref?: string;
}) {
  const studentMonths = useMemo(() => Object.keys(data.student.months).sort(), [data.student.months]);
  const [month, setMonth] = useState(() =>
    initialMonth && data.student.months[initialMonth] ? initialMonth : studentMonths[studentMonths.length - 1]
  );
  const [openDate, setOpenDate] = useState<string | null>(null);

  const getCorr = (_key: string, date: string) => data.corrections[date] ?? null;
  const ds = { openDays: data.openDays };
  const current = month ? computeMonth(data.student, month, ds, getCorr) : null;
  const previous = month ? computeMonth(data.student, previousMonth(month), ds, getCorr) : null;
  const idx = studentMonths.indexOf(month);

  const profile = data.student.profile;
  const meta = [profile?.grade, profile?.school, data.student.seat ? `${data.student.seat}번 좌석` : null]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-subhead font-bold text-ink">{data.student.name} 학생</p>
          {meta && <p className="text-caption text-muted">{meta}</p>}
        </div>
        {current && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setMonth(studentMonths[idx - 1])}
              disabled={idx <= 0}
              aria-label="이전 달"
              className="p-2 text-ink hover:bg-stone disabled:opacity-30 transition-colors duration-200 cursor-pointer disabled:cursor-default"
            >
              <ChevronLeft className="h-5 w-5" aria-hidden />
            </button>
            <h2 className="min-w-28 text-center text-subhead font-bold text-ink">{ymLabel(month)}</h2>
            <button
              type="button"
              onClick={() => setMonth(studentMonths[idx + 1])}
              disabled={idx >= studentMonths.length - 1}
              aria-label="다음 달"
              className="p-2 text-ink hover:bg-stone disabled:opacity-30 transition-colors duration-200 cursor-pointer disabled:cursor-default"
            >
              <ChevronRight className="h-5 w-5" aria-hidden />
            </button>
          </div>
        )}
      </div>

      {!current ? (
        <p className="border border-rule bg-white px-4 py-10 text-center text-body text-muted">
          아직 학습 기록이 없습니다. 출결 기록이 쌓이면 이곳에서 월간 리포트를 볼 수 있습니다.
        </p>
      ) : (
        <>
          {current.provisionalDays > 0 && <PendingNotice m={current} correctionHref={correctionHref} />}
          <SummaryCards m={current} prev={previous} />
          <ClassCompare name={data.student.name} m={current} ca={data.classAverages[month] ?? null} />
          <Calendar month={month} m={current} openDays={data.openDays[month] ?? []} onOpen={setOpenDate} />
          <MoreDetails m={current} />

          {openDate && current.days[openDate] && (
            <DayDetailModal date={openDate} day={current.days[openDate]} onClose={() => setOpenDate(null)} />
          )}
        </>
      )}
    </div>
  );
}

/** 퇴실 기록이 없어 임시로 계산된 날이 있을 때만 */
function PendingNotice({ m, correctionHref }: { m: ComputedMonth; correctionHref?: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border border-[var(--color-status-warning-border)] bg-[var(--color-status-warning-bg)] px-3 py-2">
      <p className="text-body text-ink">
        <span className="font-bold">확인 필요 {m.provisionalDays}일</span>
        <span className="text-muted"> · 퇴실 기록이 없어 임시 시간 {fmtHM(m.provisionalNetSec)}이 포함돼 있어요</span>
      </p>
      {correctionHref && (
        <Link
          href={correctionHref}
          className="text-body font-medium text-navy underline hover:text-teal-dark transition-colors duration-200 cursor-pointer"
        >
          보정하러 가기
        </Link>
      )}
    </div>
  );
}

function DeltaLine({ cur, prev, onDark }: { cur: number; prev: number | null | undefined; onDark?: boolean }) {
  const d = deltaSentence(cur, prev);
  const color =
    d.tone === "up" ? (onDark ? "text-teal" : "text-teal-dark") : onDark ? "text-on-dark-muted" : "text-muted";
  return <p className={`mt-1 break-keep text-body tabular-nums ${color}`}>{d.text}</p>;
}

function SummaryCards({ m, prev }: { m: ComputedMonth; prev: ComputedMonth | null }) {
  const absent = Math.max(0, m.openDays - m.attendanceDays);
  return (
    <div className="grid grid-cols-2 gap-2 lg:grid-cols-[2fr_1fr_1fr]">
      <div className="col-span-2 bg-navy px-5 py-4 lg:col-span-1">
        <p className="text-body text-on-dark-muted">이번 달 순공부시간</p>
        <p className="mt-1 text-fluid-h2 font-bold tabular-nums text-white">{fmtHM(m.totalNetSec)}</p>
        <DeltaLine cur={m.totalNetSec} prev={prev?.totalNetSec} onDark />
      </div>
      <div className="border border-rule bg-white px-4 py-4">
        <p className="text-body text-muted">출석</p>
        <p className="mt-1 text-fluid-h3 font-bold tabular-nums text-ink">
          {m.attendanceDays}
          <span className="text-body font-normal text-muted"> / {m.openDays}일</span>
        </p>
        <p className="mt-1 text-body text-muted">결석 {absent}일</p>
      </div>
      <div className="border border-rule bg-white px-4 py-4">
        <p className="text-body text-muted">공부한 날 하루 평균</p>
        <p className="mt-1 text-fluid-h3 font-bold tabular-nums text-ink">{fmtHM(m.dailyAvgSec)}</p>
        <DeltaLine cur={m.dailyAvgSec} prev={prev?.dailyAvgSec} />
      </div>
    </div>
  );
}

function ClassCompare({ name, m, ca }: { name: string; m: ComputedMonth; ca: ClassAverage | null }) {
  if (!ca || !ca.studentCount) return null;
  return (
    <div className="border border-rule bg-white p-4">
      <p className="break-keep text-body font-bold text-ink">
        같은 반과 비교{" "}
        <span className="text-caption font-normal text-muted">
          이번 달 비교 대상 {ca.studentCount}명 · 다른 학생 이름은 보이지 않아요
        </span>
      </p>
      <div className="mt-3 grid gap-5 md:grid-cols-2">
        <CompareRow name={name} label="이번 달 순공부시간" mine={m.totalNetSec} avg={ca.totalNetSec} top={ca.top20TotalNetSec} />
        <CompareRow name={name} label="공부한 날 하루 평균" mine={m.dailyAvgSec} avg={ca.dailyAvgSec} top={ca.top20DailyAvgSec} />
      </div>
    </div>
  );
}

function CompareRow({
  name,
  label,
  mine,
  avg,
  top,
}: {
  name: string;
  label: string;
  mine: number;
  avg: number;
  top?: number;
}) {
  const max = Math.max(mine, avg, top || 0, 1);
  const diff = mine - avg;
  const near = Math.abs(diff) < 60;
  const rows: [string, number, string][] = [
    [name, mine, "bg-navy"],
    ["반 평균", avg, "bg-muted"],
    // 상위 20% 학생들의 평균(aggregate.topMean) — 경계값이 아니다
    ...(top ? [["상위 20% 평균", top, "bg-teal"] as [string, number, string]] : []),
  ];
  return (
    <div>
      <p className="mb-1 text-caption text-muted">{label}</p>
      <div className="space-y-1">
        {rows.map(([rowName, val, color], i) => (
          <div key={i} className="grid grid-cols-[6.5rem_1fr_auto] items-center gap-2">
            <span className={`truncate text-caption ${i === 0 ? "font-bold text-ink" : "text-ink"}`}>{rowName}</span>
            <div className="h-3 bg-stone">
              <div className={`h-full ${color}`} style={{ width: `${(val / max) * 100}%` }} />
            </div>
            <span className="w-24 text-right text-caption tabular-nums text-ink">{fmtHM(val)}</span>
          </div>
        ))}
      </div>
      <p className={`mt-1 text-body ${!near && diff > 0 ? "text-teal-dark" : "text-muted"}`}>
        {near ? "반 평균과 비슷해요" : `반 평균보다 ${fmtHM(Math.abs(diff))} ${diff > 0 ? "많아요" : "적어요"}`}
      </p>
    </div>
  );
}

/** 칸 종류 = 범례 종류 (색과 글자를 함께 써서 색만으로 구분하지 않는다) */
const CELL = {
  study: "bg-teal/15",
  pending: "bg-[var(--color-status-warning-bg)]",
  absent: "bg-stone",
  off: "bg-white",
} as const;
/** 범례 견본은 칸보다 진하게 (작은 사각형은 연한 색이 안 보임) */
const SWATCH = {
  study: "bg-teal/50",
  pending: "bg-[var(--color-status-warning)]",
  absent: "bg-rule",
  off: "bg-white",
} as const;

function Calendar({
  month,
  m,
  openDays,
  onOpen,
}: {
  month: string;
  m: ComputedMonth;
  openDays: string[];
  onOpen: (date: string) => void;
}) {
  const y = Number(month.slice(0, 4));
  const mo = Number(month.slice(5, 7));
  const total = new Date(y, mo, 0).getDate();
  const first = dowOf(`${month}-01`);
  const open = new Set(openDays);
  // 마지막 운영일 이후(아직 기록이 올라오지 않은 날)는 휴무로 표시하지 않는다
  const lastOpen = openDays.length ? openDays[openDays.length - 1] : "";
  const cells: (string | null)[] = [
    ...Array.from({ length: first }, () => null),
    ...Array.from({ length: total }, (_, i) => `${month}-${pad2(i + 1)}`),
  ];

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-muted">
        {(
          [
            [SWATCH.study, "공부한 날"],
            [SWATCH.pending, "확인 필요"],
            [SWATCH.absent, "결석"],
            [SWATCH.off, "휴무"],
          ] as const
        ).map(([cls, label]) => (
          <span key={label} className="inline-flex items-center gap-1">
            <span className={`inline-block h-4 w-4 shrink-0 border border-muted ${cls}`} />
            {label}
          </span>
        ))}
        <span className="ml-auto">공부한 날을 누르면 입·퇴실 기록을 봅니다</span>
      </div>
      <div className="grid grid-cols-7 border-l border-t border-rule bg-white">
        {DOW.map((d, i) => (
          <div
            key={d}
            className={`border-b border-r border-rule bg-stone/60 py-1 text-center text-caption ${
              i === 0 ? "text-[var(--color-status-error)]" : "text-muted"
            }`}
          >
            {d}
          </div>
        ))}
        {cells.map((date, i) => {
          if (!date) return <div key={`e${i}`} className="min-h-16 border-b border-r border-rule bg-white" />;
          const info = m.days[date];
          const dayNum = Number(date.slice(8));
          if (!info) {
            const isOpen = open.has(date);
            const label = isOpen ? "결석" : date <= lastOpen ? "휴무" : "";
            return (
              <div
                key={date}
                className={`min-h-16 border-b border-r border-rule p-1.5 ${isOpen ? CELL.absent : CELL.off}`}
              >
                <p className="text-caption text-muted">{dayNum}</p>
                {label && <p className="mt-1 text-caption text-muted">{label}</p>}
              </div>
            );
          }
          return (
            <button
              key={date}
              type="button"
              onClick={() => onOpen(date)}
              className={`min-h-16 border-b border-r border-rule p-1.5 text-left transition-colors duration-200 cursor-pointer ${
                info.provisional
                  ? `${CELL.pending} hover:bg-[var(--color-status-warning-border)]`
                  : `${CELL.study} hover:bg-teal/30`
              }`}
              aria-label={`${dayNum}일 ${fmtHM(info.netSec)}${info.provisional ? " 확인 필요" : ""}`}
            >
              <p className="text-caption text-ink">{dayNum}</p>
              <p className="mt-1 text-caption font-medium leading-ui tabular-nums text-navy">{fmtHM(info.netSec)}</p>
              {info.provisional && <p className="text-caption text-[var(--color-status-warning)]">확인 필요</p>}
              {info.corrected && <p className="text-caption text-muted">보정됨</p>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** 보조 지표는 접어 둔다 */
function MoreDetails({ m }: { m: ComputedMonth }) {
  return (
    <details className="border border-rule bg-white">
      <summary className="cursor-pointer px-4 py-3 text-body text-ink hover:bg-stone transition-colors duration-200">
        자세히 보기 <span className="text-caption text-muted">평일·주말 평균, 가장 많이 공부한 날</span>
      </summary>
      <dl className="grid gap-x-6 gap-y-2 border-t border-rule px-4 py-3 text-body sm:grid-cols-2">
        <div className="flex justify-between gap-3">
          <dt className="text-muted">평일 하루 평균</dt>
          <dd className="tabular-nums text-ink">{fmtHM(m.weekdayAvgSec)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted">주말 하루 평균</dt>
          <dd className="tabular-nums text-ink">{fmtHM(m.weekendAvgSec)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted">가장 많이 공부한 날</dt>
          <dd className="tabular-nums text-ink">
            {m.maxDay
              ? `${Number(m.maxDay.date.slice(5, 7))}월 ${Number(m.maxDay.date.slice(8))}일 · ${fmtHM(m.maxDay.netSec)}`
              : "-"}
          </dd>
        </div>
        {m.correctedDays > 0 && (
          <div className="flex justify-between gap-3">
            <dt className="text-muted">보정한 날</dt>
            <dd className="tabular-nums text-ink">{m.correctedDays}일</dd>
          </div>
        )}
      </dl>
      <p className="border-t border-rule px-4 py-2 text-caption text-muted">
        순공부시간은 입실부터 퇴실까지에서 외출 시간을 뺀 시간입니다. 자정을 넘겨 새벽 5시 전까지 공부한 시간은 전날로 셉니다.
      </p>
    </details>
  );
}
