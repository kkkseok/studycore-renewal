"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Plus, Search } from "lucide-react";
import { Badge, Button, Pagination } from "@/components/common";
import { useToast } from "@/components/common/Toast";
import { ConsultationDetailPanel } from "@/components/admin/consultations/ConsultationDetailPanel";
import { ConsultationIntakeModal } from "@/components/admin/consultations/ConsultationIntakeModal";
import {
  STATUS_BADGE_VARIANT,
  diffDays,
  displayName,
  programLabel,
  shortDate,
  stateLabel,
  toKSTDate,
} from "@/components/admin/consultations/labels";
import {
  getConsultation,
  getConsultationList,
  getConsultationTabCounts,
} from "@/domains/consultation/service";
import {
  INFLOW_LABELS,
  INTAKE_CHANNEL_LABELS,
  todayKST,
  type Consultation,
  type ConsultationListItem,
  type ConsultationTab,
} from "@/domains/consultation/model";
import { createBrowserClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { useUserStore } from "@/stores/useUserStore";

const TABS: Array<{ value: ConsultationTab; label: string }> = [
  { value: "todo", label: "할 일" },
  { value: "active", label: "진행 중" },
  { value: "closed", label: "종료" },
  { value: "all", label: "전체" },
];

const EMPTY_TEXT: Record<ConsultationTab, string> = {
  todo: "지금 연락할 문의가 없습니다.",
  active: "진행 중인 문의가 없습니다.",
  closed: "종료된 문의가 없습니다.",
  all: "상담 문의가 없습니다.",
};

const PAGE_SIZE = 20;

/** 다음 조치일 표시: 지났으면 강조 */
function NextAction({ item, today }: { item: ConsultationListItem; today: string }) {
  if (item.status === "done") return <span className="text-muted">-</span>;
  if (!item.next_action_at) {
    return item.status === "new" ? (
      <span className="text-[var(--color-status-warning)]">첫 연락 필요</span>
    ) : (
      <span className="text-muted">미정</span>
    );
  }
  const late = diffDays(item.next_action_at, today);
  return (
    <span className={late > 0 ? "text-[var(--color-status-error)]" : "text-ink"}>
      {shortDate(item.next_action_at)}
      {late > 0 ? ` (${late}일 지남)` : late === 0 ? " (오늘)" : ""}
    </span>
  );
}

export default function AdminConsultationsPage() {
  const supabase = createBrowserClient();
  const { toast } = useToast();
  // 종료·판정·연결·삭제·기본정보 수정은 원장 권한. 조교는 조회와 접수·기록만
  const { canAccessAdmin } = useUserStore();

  const [items, setItems] = useState<ConsultationListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Record<ConsultationTab, number> | null>(null);
  const [tab, setTab] = useState<ConsultationTab>("todo");
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Consultation | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isIntakeOpen, setIsIntakeOpen] = useState(false);

  const today = todayKST();

  // 늦게 도착한 이전 조회 응답이 최신 화면을 덮어쓰지 않도록 마지막 조회만 반영
  const fetchSeq = useRef(0);

  const fetchData = useCallback(
    async (options?: { silent?: boolean }) => {
      const seq = ++fetchSeq.current;
      if (!options?.silent) setIsLoading(true);
      try {
        const [list, tabCounts] = await Promise.all([
          getConsultationList(supabase, { tab, search, page, pageSize: PAGE_SIZE }),
          getConsultationTabCounts(supabase),
        ]);
        if (seq !== fetchSeq.current) return;
        setItems(list.consultations);
        setTotal(list.total);
        setCounts(tabCounts);
      } catch {
        if (seq === fetchSeq.current) {
          toast({ variant: "error", description: "상담 목록을 불러오지 못했습니다." });
        }
      } finally {
        if (seq === fetchSeq.current) setIsLoading(false);
      }
    },
    [supabase, tab, search, page, toast]
  );

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // 검색어 입력이 멈추면 반영
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const handleTabChange = (next: ConsultationTab) => {
    setTab(next);
    setPage(1);
  };

  const handleChanged = (updated: Consultation) => {
    setSelected(updated);
    // 탭 이동(예: 할 일 → 진행 중)·건수·마지막 기록이 바뀌므로 목록을 조용히 다시 불러온다
    void fetchData({ silent: true });
  };

  const handleDeleted = () => {
    setSelected(null);
    void fetchData({ silent: true });
  };

  const handleOpenOther = async (id: string) => {
    try {
      const other = await getConsultation(supabase, id);
      if (other) setSelected(other);
      else toast({ variant: "error", description: "문의를 찾을 수 없습니다." });
    } catch {
      toast({ variant: "error", description: "문의를 불러오지 못했습니다." });
    }
  };

  const handleCreated = (created: Consultation) => {
    setIsIntakeOpen(false);
    setSelected(created);
    void fetchData({ silent: true });
  };

  const totalPages = Math.ceil(total / PAGE_SIZE);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <p className="text-secondary text-muted">
          입소·견학 문의의 연락 기록과 결과를 관리합니다.
        </p>
        <Button type="button" size="sm" onClick={() => setIsIntakeOpen(true)}>
          <Plus className="mr-1 h-4 w-4" />
          문의 추가
        </Button>
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="상담 목록 구분">
          {TABS.map((t) => (
            <button
              key={t.value}
              type="button"
              role="tab"
              aria-selected={tab === t.value}
              onClick={() => handleTabChange(t.value)}
              className={cn(
                "border px-3 py-1.5 text-body cursor-pointer transition-colors duration-200",
                tab === t.value
                  ? "border-navy bg-navy text-white"
                  : "border-rule bg-white text-ink hover:border-navy"
              )}
            >
              {t.label}
              {counts && <span className="ml-1.5 text-caption">{counts[t.value]}</span>}
            </button>
          ))}
        </div>
        <label className="relative block w-full sm:w-64">
          <span className="sr-only">이름 또는 연락처 검색</span>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input
            className="input-admin"
            // input-admin의 좌우 패딩보다 우선해 아이콘 자리를 비운다
            style={{ paddingLeft: "2rem" }}
            placeholder="이름 또는 연락처"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
        </label>
      </div>

      <div
        className={cn(
          "grid gap-4 items-start",
          selected && "xl:grid-cols-[minmax(0,1fr)_440px]"
        )}
      >
        <div className={cn(selected && "hidden xl:block")}>
          <div className="border border-rule bg-white overflow-x-auto">
            <table className="w-full min-w-[640px] text-left">
              <thead>
                <tr className="border-b border-rule bg-stone text-caption text-muted">
                  <th className="px-3 py-2 font-normal">이름</th>
                  <th className="px-3 py-2 font-normal">프로그램 · 유입</th>
                  <th className="px-3 py-2 font-normal">마지막 기록</th>
                  <th className="px-3 py-2 font-normal whitespace-nowrap">다음 조치</th>
                  <th className="px-3 py-2 font-normal whitespace-nowrap">문의일</th>
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-10 text-center text-body text-muted">
                      불러오는 중...
                    </td>
                  </tr>
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-10 text-center text-body text-muted">
                      {search ? "검색 결과가 없습니다." : EMPTY_TEXT[tab]}
                    </td>
                  </tr>
                ) : (
                  items.map((item) => {
                    const elapsed = diffDays(item.inquired_at, today);
                    return (
                      <tr
                        key={item.id}
                        tabIndex={0}
                        aria-selected={selected?.id === item.id}
                        onClick={() => setSelected(item)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setSelected(item);
                          }
                        }}
                        className={cn(
                          "border-b border-rule last:border-b-0 cursor-pointer transition-colors duration-200 align-top",
                          selected?.id === item.id ? "bg-stone" : "hover:bg-stone"
                        )}
                      >
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-1.5">
                            <span className="text-body font-medium text-ink whitespace-nowrap">
                              {displayName(item.name)}
                            </span>
                            <Badge variant={STATUS_BADGE_VARIANT[item.status]} size="sm">
                              {stateLabel(item.status, item.outcome)}
                            </Badge>
                          </div>
                          <p className="text-caption text-muted">
                            {item.grade || "학년 미확인"} ·{" "}
                            {INTAKE_CHANNEL_LABELS[item.intake_channel]}
                          </p>
                        </td>
                        <td className="px-3 py-2.5">
                          <p className="text-body text-ink whitespace-nowrap">
                            {programLabel(item.program, item.season_year)}
                          </p>
                          <p className="text-caption text-muted whitespace-nowrap">
                            {item.inflow ? INFLOW_LABELS[item.inflow] : "유입 미확인"}
                          </p>
                        </td>
                        <td className="px-3 py-2.5">
                          {item.last_log ? (
                            <>
                              <p className="text-body text-ink line-clamp-2">
                                {item.last_log.content}
                              </p>
                              <p className="text-caption text-muted">
                                {shortDate(toKSTDate(item.last_log.created_at))}
                              </p>
                            </>
                          ) : (
                            <p className="text-body text-muted line-clamp-2">
                              {item.message || "기록 없음"}
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-body whitespace-nowrap">
                          <NextAction item={item} today={today} />
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <p className="text-body text-ink">{shortDate(item.inquired_at)}</p>
                          {item.status !== "done" && (
                            <p className="text-caption text-muted">
                              {elapsed <= 0 ? "오늘" : `${elapsed}일째`}
                            </p>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="mt-4">
              <Pagination currentPage={page} totalPages={totalPages} onPageChange={setPage} />
            </div>
          )}
        </div>

        {selected && (
          <div className="xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:overflow-y-auto">
            <ConsultationDetailPanel
              consultation={selected}
              canManage={canAccessAdmin}
              onChanged={handleChanged}
              onDeleted={handleDeleted}
              onClose={() => setSelected(null)}
              onOpenOther={handleOpenOther}
            />
          </div>
        )}
      </div>

      <ConsultationIntakeModal
        isOpen={isIntakeOpen}
        canManage={canAccessAdmin}
        onClose={() => setIsIntakeOpen(false)}
        onCreated={handleCreated}
      />
    </div>
  );
}
