"use client";

import { useMemo, useState } from "react";
import type { ReportDataset } from "@/domains/report/model";

/**
 * 월별 출결 학생 수 (학습 리포트 관리 화면 맨 위, 2026-12-01 원장 요청)
 * 막대 하나 = 한 달에 출결 기록이 있는 학생 수. 첫 달~마지막 달 사이에 빠진 달은 빈칸으로 남겨 업로드 누락이 보이게 한다.
 * 계열이 하나라 범례는 두지 않고 제목이 이름을 대신한다. 정확한 값은 막대 위 숫자, 마우스 올림(제목 줄에 표시), 화면 낭독용 표.
 * 마우스 올림 설명을 막대 위에 띄우면 가로 스크롤 영역에 잘리므로 제목 줄 오른쪽에 쓴다.
 * 막대 끝은 둥글리지 않는다(브랜드 규칙: radius 0).
 */
export function MonthlyStudentsChart({ dataset }: { dataset: ReportDataset }) {
  const [hover, setHover] = useState<string | null>(null);

  const bars = useMemo(() => {
    if (!dataset.months.length) return [];
    const first = dataset.months[0];
    const last = dataset.months[dataset.months.length - 1];
    const out: { ym: string; count: number; openDays: number; has: boolean }[] = [];
    let y = Number(first.slice(0, 4));
    let m = Number(first.slice(5, 7));
    for (;;) {
      const ym = `${y}-${String(m).padStart(2, "0")}`;
      const count = dataset.students.filter((s) => s.months[ym]).length;
      out.push({ ym, count, openDays: (dataset.openDays[ym] ?? []).length, has: count > 0 });
      if (ym >= last || out.length > 120) break;
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }
    return out;
  }, [dataset]);

  if (!bars.length) return null;
  const max = Math.max(...bars.map((b) => b.count), 1);
  const latest = bars[bars.length - 1].ym;
  const missing = bars.filter((b) => !b.has).length;
  const hovered = hover ? bars.find((b) => b.ym === hover) : null;

  return (
    <section aria-label="월별 출결 학생 수" className="border border-rule bg-white px-4 pb-3 pt-3">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-body font-bold text-ink">
          월별 출결 학생 수{" "}
          <span className="text-caption font-normal text-muted">
            {ymLong(bars[0].ym)} ~ {ymLong(latest)}
            {missing > 0 && ` · 빠진 달 ${missing}개`}
          </span>
        </p>
        <p className="text-caption tabular-nums text-muted" aria-live="polite">
          {hovered
            ? `${ymLong(hovered.ym)} · ${hovered.has ? `학생 ${hovered.count}명 · 개원일 ${hovered.openDays}일` : "출결 없음"}`
            : "막대에 마우스를 올리면 개원일이 보입니다"}
        </p>
      </div>

      {/* 위 숫자 + 막대(높이 비례) + 아래 월. 휴대폰에서는 가로 스크롤 */}
      <div className="overflow-x-auto">
        <div className="flex w-full min-w-max items-end gap-1 border-b border-rule" style={{ height: 100 }}>
          {bars.map((b) => {
            const isLatest = b.ym === latest;
            const on = isLatest || hover === b.ym;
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
              className={`min-w-12 flex-1 text-center text-caption leading-ui ${b.ym === latest ? "font-bold text-ink" : "text-muted"}`}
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
