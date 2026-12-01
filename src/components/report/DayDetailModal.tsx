"use client";

import { BaseModal } from "@/components/common/BaseModal";
import type { ComputedDay } from "@/domains/report/model";
import { DOW, dowOf, fmtClock, fmtHM, minsFrom6 } from "./format";

const AUTO = new Set(["자동퇴장", "미복귀"]);
/** 타임라인 범위: 06:00 ~ 익일 01:00 (19시간) */
const SPAN_MIN = 1140;
/** 눈금: 06시부터 몇 분 뒤인지 → 실제 위치에 놓는다 */
const TICKS: [string, number][] = [
  ["06시", 0],
  ["12시", 360],
  ["18시", 720],
  ["24시", 1080],
];

/** 일자 상세: 순공부·체류·외출, 입퇴장 구간 (대시보드 일자 모달과 같은 내용) */
export function DayDetailModal({
  date,
  day,
  onClose,
}: {
  date: string;
  day: ComputedDay;
  onClose: () => void;
}) {
  const events = day.corrected ? day.correction?.events : undefined;

  return (
    <BaseModal isOpen onClose={onClose} maxWidth="md" ariaLabel="일자 상세">
      <div className="bg-white p-5">
        <p className="text-subhead font-bold text-ink">
          {Number(date.slice(5, 7))}월 {Number(date.slice(8))}일{" "}
          <span className="text-body font-normal text-muted">({DOW[dowOf(date)]}요일)</span>
        </p>

        {day.corrected && (
          <p className="mt-2 border border-[var(--color-status-success-border)] bg-[var(--color-status-success-bg)] px-3 py-2 text-caption text-[var(--color-status-success)]">
            확인 완료 — 입·외출 기록을 반영한 시간입니다.
          </p>
        )}
        {!day.corrected && day.provisional && (
          <p className="mt-2 border border-[var(--color-status-warning-border)] bg-[var(--color-status-warning-bg)] px-3 py-2 text-caption text-[var(--color-status-warning)]">
            확인 필요 — 퇴실 기록이 없어 지금 시간은 임시로 계산되었습니다. 확인 후 더 정확해집니다.
          </p>
        )}

        <div className="mt-4 grid grid-cols-3 border border-rule">
          {(
            [
              ["순공부", day.netSec, true],
              ["총 체류", day.totalSec, false],
              ["외출(제외)", day.excludedSec, false],
            ] as const
          ).map(([label, sec, main]) => (
            <div key={label} className="border-r border-rule px-3 py-2 last:border-r-0">
              <p className="text-caption text-muted">{label}</p>
              <p className={`text-body font-bold tabular-nums ${main ? "text-navy" : "text-ink"}`}>{fmtHM(sec)}</p>
            </div>
          ))}
        </div>

        <dl className="mt-3 space-y-1 text-body">
          <div className="flex justify-between">
            <dt className="text-muted">첫 입장 / 마지막 퇴장</dt>
            <dd className="tabular-nums text-ink">
              {fmtClock(day.firstIn)} ~ {fmtClock(day.lastOut)}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted">외출 횟수</dt>
            <dd className="tabular-nums text-ink">{day.outings}회</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted">입퇴장 기록</dt>
            <dd className="tabular-nums text-ink">{day.sessions.length}건</dd>
          </div>
        </dl>

        {events ? (
          <div className="mt-4 border border-rule px-3 py-2">
            <p className="mb-1 text-caption text-muted">시간 계산 내역</p>
            <ul className="space-y-1">
              {events.slice(0, -1).map((a, i) => {
                const b = events[i + 1];
                const study = a.type === "entry" || a.type === "reentry";
                return (
                  <li key={i} className="flex justify-between text-caption tabular-nums">
                    <span className={study ? "text-navy" : "text-muted"}>
                      {study ? "공부" : "외출"} {fmtClock(a.clock)} → {fmtClock(b.clock)}
                    </span>
                    <span className="text-ink">{fmtHM(b.sec - a.sec)}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : (
          <div className="mt-4 space-y-2">
            {day.sessions.map((s, i) => {
              const warn = AUTO.has(String(s.reason));
              const inM = minsFrom6(s.in);
              const outM = minsFrom6(s.out);
              return (
                <div
                  key={i}
                  className={`border px-3 py-2 ${
                    warn ? "border-[var(--color-status-warning-border)]" : "border-rule"
                  }`}
                >
                  <div className="flex justify-between text-body tabular-nums">
                    <span className="text-ink">
                      {fmtClock(s.in)} → {fmtClock(s.out)}
                    </span>
                    <span className="font-medium text-navy">
                      {s.provisional ? `임시 ${fmtHM(s.totalSec)}` : `순 ${fmtHM(s.netSec)}`}
                    </span>
                  </div>
                  <p className="text-caption text-muted">
                    {[
                      `체류 ${fmtHM(s.totalSec)}`,
                      s.outings ? `외출 ${s.outings}회` : null,
                      s.seat ? `${s.seat}번 좌석` : null,
                      s.reason ? String(s.reason) : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  {inM != null && outM != null && outM > inM && (
                    <div className="mt-2">
                      <p className="mb-0.5 text-caption text-muted">
                        머문 시간대{s.outings ? " · 외출 포함" : ""}
                      </p>
                      <div className="relative h-2 bg-stone">
                        <div
                          className={`absolute inset-y-0 ${warn ? "bg-[var(--color-status-warning)]" : "bg-teal"}`}
                          style={{
                            left: `${Math.max(0, (inM / SPAN_MIN) * 100)}%`,
                            width: `${Math.min(100, ((outM - inM) / SPAN_MIN) * 100)}%`,
                          }}
                        />
                      </div>
                      <div className="relative mt-0.5 h-4 text-caption text-muted">
                        {TICKS.map(([label, min]) => (
                          <span
                            key={label}
                            className="absolute -translate-x-1/2 whitespace-nowrap first:translate-x-0 last:-translate-x-full"
                            style={{ left: `${(min / SPAN_MIN) * 100}%` }}
                          >
                            {label}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </BaseModal>
  );
}
