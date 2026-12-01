"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ReportDataset } from "@/domains/report/model";

/**
 * 월별 출결 학생 수 (학습 리포트 관리 화면 맨 위, 2026-12-01 원장 요청)
 * 막대 하나 = 한 달에 출결 기록이 있는 학생 수. 첫 달~마지막 달 사이에 빠진 달은 빈칸으로 남겨 업로드 누락이 보이게 한다.
 * 계열이 하나라 범례는 두지 않고 제목이 이름을 대신한다. 정확한 값은 막대 위 숫자, 마우스 올림(제목 줄에 표시), 막대마다 화면 낭독용 이름.
 * 마우스 올림 설명을 막대 위에 띄우면 가로 스크롤 영역에 잘리므로 제목 줄 오른쪽에 쓴다.
 * 막대 끝은 둥글리지 않는다(브랜드 규칙: radius 0).
 *
 * 기간: 기본 "최근 12개월"(최근 달이 늘 오른쪽 끝에 보이게). 고를 것이 있을 때만 버튼을 보인다 —
 * 12개월이 넘거나 두 해 이상에 걸칠 때. 연도 버튼은 데이터가 있는 해만. 고른 기간은 이 그래프에만 적용하고 기억하지 않는다.
 */

export interface MonthBar {
  ym: string;
  count: number;
  openDays: number;
  has: boolean;
}
export type ChartRange = "recent" | "all" | `${number}`;

const RECENT_MONTHS = 12;

/** 첫 달~마지막 달을 빈 달까지 채운 막대 목록 */
export function monthBars(dataset: Pick<ReportDataset, "months" | "students" | "openDays">): MonthBar[] {
  if (!dataset.months.length) return [];
  const first = dataset.months[0];
  const last = dataset.months[dataset.months.length - 1];
  const out: MonthBar[] = [];
  let y = Number(first.slice(0, 4));
  let m = Number(first.slice(5, 7));
  for (;;) {
    const ym = `${y}-${String(m).padStart(2, "0")}`;
    const count = dataset.students.filter((s) => s.months[ym]).length;
    out.push({ ym, count, openDays: (dataset.openDays[ym] ?? []).length, has: count > 0 });
    if (ym >= last || out.length > 600) break;
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

/** 고를 수 있는 기간 버튼 (고를 것이 없으면 빈 배열) */
export function rangeOptions(bars: MonthBar[]): { key: ChartRange; label: string }[] {
  const years = [...new Set(bars.map((b) => b.ym.slice(0, 4)))].sort().reverse();
  if (bars.length <= RECENT_MONTHS && years.length <= 1) return [];
  return [
    { key: "recent", label: `최근 ${RECENT_MONTHS}개월` },
    ...(years.length > 1 ? years.map((y) => ({ key: y as ChartRange, label: `${y}년` })) : []),
    { key: "all", label: "전체" },
  ];
}

export function pickRange(bars: MonthBar[], range: ChartRange): MonthBar[] {
  if (range === "all") return bars;
  if (range === "recent") return bars.slice(-RECENT_MONTHS);
  return bars.filter((b) => b.ym.startsWith(`${range}-`));
}

export function MonthlyStudentsChart({ dataset }: { dataset: ReportDataset }) {
  const [hover, setHover] = useState<string | null>(null);
  const [range, setRange] = useState<ChartRange>("recent");
  const scrollRef = useRef<HTMLDivElement>(null);

  const all = useMemo(() => monthBars(dataset), [dataset]);
  const options = useMemo(() => rangeOptions(all), [all]);
  const bars = useMemo(() => pickRange(all, range), [all, range]);

  // 막대가 많아 가로로 넘치면 최근 달(오른쪽 끝)부터 보이게
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [bars]);

  if (!bars.length) return null;
  const max = Math.max(...bars.map((b) => b.count), 1);
  const latest = all[all.length - 1].ym;
  const missing = bars.filter((b) => !b.has).length;
  const hovered = hover ? bars.find((b) => b.ym === hover) : null;

  return (
    <section aria-label="월별 출결 학생 수" className="border border-rule bg-white px-4 pb-3 pt-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="text-body font-bold text-ink">
          월별 출결 학생 수{" "}
          <span className="text-caption font-normal text-muted">
            {ymLong(bars[0].ym)} ~ {ymLong(bars[bars.length - 1].ym)}
            {missing > 0 && ` · 빠진 달 ${missing}개`}
          </span>
        </p>
        {options.length > 0 && (
          <div role="group" aria-label="기간" className="flex flex-wrap">
            {options.map((o) => {
              const on = range === o.key;
              return (
                <button
                  key={o.key}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setRange(o.key)}
                  className={`-ml-px border px-2.5 py-1 text-caption first:ml-0 transition-colors duration-200 cursor-pointer ${
                    on ? "relative z-10 border-navy bg-navy text-white" : "border-rule bg-white text-ink hover:bg-stone"
                  }`}
                >
                  {o.label}
                </button>
              );
            })}
          </div>
        )}
      </div>
      <p className="mb-1 text-caption tabular-nums text-muted" aria-live="polite">
        {hovered
          ? `${ymLong(hovered.ym)} · ${hovered.has ? `학생 ${hovered.count}명 · 개원일 ${hovered.openDays}일` : "출결 없음"}`
          : "막대에 마우스를 올리면 개원일이 보입니다"}
      </p>

      {/* 위 숫자 + 막대(높이 비례) + 아래 월. 넘치면 가로 스크롤 */}
      <div ref={scrollRef} className="overflow-x-auto">
        <div className="flex w-full min-w-max items-end gap-1 border-b border-rule" style={{ height: 100 }}>
          {bars.map((b) => {
            const on = b.ym === latest || hover === b.ym;
            return (
              <div
                key={b.ym}
                tabIndex={0}
                role="img"
                aria-label={`${ymLong(b.ym)} ${b.has ? `학생 ${b.count}명` : "출결 없음"}`}
                onMouseEnter={() => setHover(b.ym)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(b.ym)}
                onBlur={() => setHover(null)}
                className="flex h-full min-w-12 flex-1 cursor-default flex-col items-center justify-end outline-none focus-visible:bg-stone"
              >
                <span className={`text-caption tabular-nums ${on ? "font-bold text-ink" : "text-muted"}`}>
                  {b.has ? b.count : "-"}
                </span>
                <div
                  className={`mt-0.5 w-8 transition-colors duration-200 ${on ? "bg-navy" : "bg-teal-dark"}`}
                  style={{ height: b.has ? `${Math.max(3, (b.count / max) * 70)}px` : 0 }}
                />
              </div>
            );
          })}
        </div>
        <div className="flex w-full min-w-max gap-1 pt-1" aria-hidden>
          {bars.map((b, i) => (
            <span
              key={b.ym}
              className={`min-w-12 flex-1 text-center text-caption leading-ui ${
                b.ym === latest ? "font-bold text-ink" : "text-muted"
              }`}
            >
              {Number(b.ym.slice(5, 7))}월
              {(i === 0 || b.ym.endsWith("-01")) && <span className="block">{b.ym.slice(0, 4)}</span>}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}

function ymLong(ym: string): string {
  return `${ym.slice(0, 4)}년 ${Number(ym.slice(5, 7))}월`;
}
