"use client";

import type { ReportLinkCandidate } from "@/domains/report/model";

/** 명부 학생 한 줄 설명: "OO고 · 고2 · 12번 좌석 · …1234" */
export function candidateMeta(c: ReportLinkCandidate): string {
  return [c.school, c.grade, c.seat ? `${c.seat}번 좌석` : null, c.phoneLast4 ? `…${c.phoneLast4}` : null]
    .filter(Boolean)
    .join(" · ");
}

export const MATCH_LABEL: Record<ReportLinkCandidate["match"], string> = {
  phone: "번호 일치",
  name: "이름만 일치",
  manual: "직접 찾음",
};

/** 근거 표시 — 연결 완료와 헷갈리지 않게 색 없이 글자로 */
export function MatchTag({ match }: { match: ReportLinkCandidate["match"] }) {
  return (
    <span
      className={`inline-block border px-1.5 text-caption ${
        match === "phone" ? "border-navy text-navy" : "border-rule text-muted"
      }`}
    >
      {MATCH_LABEL[match]}
    </span>
  );
}

/** 명부에서 이름으로 찾기 (후보가 없을 때) */
export function StudentSearch({
  students,
  term,
  onTerm,
  onPick,
  disabled,
}: {
  students: ReportLinkCandidate[];
  term: string;
  onTerm: (v: string) => void;
  onPick: (c: ReportLinkCandidate) => void;
  disabled?: boolean;
}) {
  const q = term.trim();
  const hits = q ? students.filter((s) => s.name.includes(q)).slice(0, 8) : [];
  return (
    <div>
      <input
        value={term}
        onChange={(e) => onTerm(e.target.value)}
        placeholder="명부에서 이름으로 찾기"
        aria-label="명부에서 이름으로 찾기"
        className="input-admin w-full"
        disabled={disabled}
      />
      {q && (
        <ul className="mt-1 max-h-56 overflow-y-auto border border-rule bg-white">
          {hits.length === 0 ? (
            <li className="px-3 py-2 text-body text-muted">연결 안 된 명부 학생 중에 &quot;{q}&quot;이(가) 없습니다.</li>
          ) : (
            hits.map((s) => (
              <li key={s.key}>
                <button
                  type="button"
                  onClick={() => onPick(s)}
                  disabled={disabled}
                  className="flex w-full flex-wrap items-baseline gap-x-2 px-3 py-2 text-left hover:bg-stone transition-colors duration-200 cursor-pointer"
                >
                  <span className="text-body text-ink">{s.name}</span>
                  <span className="text-caption text-muted">{candidateMeta(s)}</span>
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
