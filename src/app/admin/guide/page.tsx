"use client";

import { createElement, useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Plus,
  Trash2,
  GripVertical,
  FileText,
  Loader2,
  Eye,
  EyeOff,
  Edit,
  ChevronDown,
  Paperclip,
  BookOpen,
  BookMarked,
  GraduationCap,
  Clock,
  UtensilsCrossed,
  Rocket,
  Users,
  Settings,
  HelpCircle,
  Lightbulb,
  Shield,
  Bell,
  Calendar,
  MapPin,
  Phone,
} from "lucide-react";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
  DragOverlay,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { restrictToVerticalAxis } from "@dnd-kit/modifiers";
import { Button } from "@/components/common/Button";
import { ConfirmModal } from "@/components/admin/ConfirmModal";
import { useToast } from "@/components/common/Toast";
import { createBrowserClient } from "@/lib/supabase/client";
import { useUserStore } from "@/stores/useUserStore";
import {
  getSectionList,
  updateSection,
  deleteSection,
  updateSectionOrders,
} from "@/domains/guide/service";
import type { GuideSection, GuideSectionType } from "@/domains/guide/model";
import { cn } from "@/lib/utils";
import { sanitizeHtml } from "@/lib/sanitize";

const GUIDE_TABS: { type: GuideSectionType; label: string }[] = [
  { type: "onboarding", label: "조교 온보딩" },
  { type: "manual", label: "재원생 매뉴얼" },
  { type: "guidance_template", label: "안내 템플릿" },
];

const ICON_MAP: Record<string, React.ComponentType<{ size?: number; className?: string }>> = {
  FileText, BookOpen, BookMarked, GraduationCap, Clock,
  UtensilsCrossed, Rocket, Users, Settings, HelpCircle,
  Lightbulb, Shield, Bell, Calendar, MapPin, Phone,
};

function getIcon(name: string) {
  return ICON_MAP[name] || FileText;
}

function IconByName({ name, size = 16, className }: { name?: string; size?: number; className?: string }) {
  return createElement(getIcon(name || "FileText"), { size, className });
}

/* ── 드래그 가능한 섹션 행 ── */
function SortableGuideSection({
  section,
  isExpanded,
  canAccessAdmin,
  onToggleExpanded,
  onToggleVisibility,
  onDelete,
}: {
  section: GuideSection;
  isExpanded: boolean;
  canAccessAdmin: boolean;
  onToggleExpanded: () => void;
  onToggleVisibility: (section: GuideSection) => void;
  onDelete: (id: string) => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: section.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
  };

  return (
    <div ref={setNodeRef} style={style} className="bg-white">
      {/* 헤더 행 */}
      <div
        className="flex items-center gap-2 px-3 py-3 hover:bg-stone/50 transition-colors duration-200 cursor-pointer sm:gap-3 sm:px-4"
        onClick={onToggleExpanded}
      >
        {canAccessAdmin ? (
          <button
            {...attributes}
            {...listeners}
            onClick={(e) => e.stopPropagation()}
            className="p-1 -m-1 text-muted hover:text-ink cursor-grab active:cursor-grabbing transition-colors flex-shrink-0"
            title="드래그하여 순서 변경"
          >
            <GripVertical className="h-4 w-4" />
          </button>
        ) : (
          <GripVertical className="h-4 w-4 text-muted flex-shrink-0" />
        )}
        {/* 휴대폰: 순서 번호·배지는 숨겨 제목 폭을 확보 (숨김 여부는 눈 아이콘이 보여 준다) */}
        <span className="hidden font-mono text-caption text-muted w-6 text-right flex-shrink-0 sm:inline">
          {section.order_index}
        </span>
        <IconByName name={section.icon} size={16} className="text-teal flex-shrink-0" />
        <span className="text-body font-medium text-ink truncate flex-1">
          {section.title}
        </span>

        {/* 뱃지들 */}
        {section.category && section.category !== "일반" && (
          <span className="hidden text-caption bg-teal/10 text-teal px-1.5 py-0.5 flex-shrink-0 sm:inline">
            {section.category}
          </span>
        )}
        {!section.is_visible && (
          <span className="hidden text-caption bg-stone text-muted px-1.5 py-0.5 flex-shrink-0 sm:inline">
            숨김
          </span>
        )}
        {section.attachments && section.attachments.length > 0 && (
          <span className="hidden items-center gap-1 text-caption bg-navy/5 text-navy px-1.5 py-0.5 flex-shrink-0 sm:flex">
            <Paperclip size={10} />
            {section.attachments.length}
          </span>
        )}

        {/* 액션 버튼 (admin만) */}
        {canAccessAdmin && (
          <div className="flex items-center gap-1 flex-shrink-0 sm:ml-2 sm:gap-1.5">
            <button
              onClick={(e) => {
                e.stopPropagation();
                onToggleVisibility(section);
              }}
              className="p-1 text-muted hover:text-ink transition-colors duration-200 cursor-pointer"
              title={section.is_visible ? "숨기기" : "표시하기"}
              aria-label={section.is_visible ? "숨기기" : "표시하기"}
            >
              {section.is_visible ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
            </button>
            <Link
              href={`/admin/guide/${section.id}/edit`}
              onClick={(e) => e.stopPropagation()}
              aria-label="수정"
              title="수정"
              className="p-1 text-muted hover:text-ink transition-colors duration-200 cursor-pointer"
            >
              <Edit className="h-4 w-4" />
            </Link>
            <button
              onClick={(e) => {
                e.stopPropagation();
                onDelete(section.id);
              }}
              aria-label="삭제"
              title="삭제"
              className="p-1 text-muted hover:text-red-500 transition-colors duration-200 cursor-pointer"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        )}

        <ChevronDown
          className={cn(
            "h-4 w-4 text-muted transition-transform duration-200 flex-shrink-0",
            isExpanded && "rotate-180"
          )}
        />
      </div>

      {/* 펼침 영역 — 콘텐츠 미리보기 */}
      {isExpanded && (
        <div className="px-4 pb-4 pt-1 border-t border-rule bg-stone/30">
          {section.content_html ? (
            <div
              className="prose prose-sm max-w-none text-muted prose-headings:font-serif prose-a:text-teal"
              dangerouslySetInnerHTML={{ __html: sanitizeHtml(section.content_html) }}
            />
          ) : (
            <p className="whitespace-pre-wrap text-muted text-body">
              {section.content}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export default function AdminGuidePage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const supabase = createBrowserClient();
  const { showToast } = useToast();
  const { canAccessAdmin } = useUserStore();

  const [sections, setSections] = useState<GuideSection[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);

  const activeType = (searchParams.get("type") || "onboarding") as GuideSectionType;

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const setActiveType = (type: GuideSectionType) => {
    router.push(`/admin/guide?type=${type}`);
  };

  const fetchSections = async () => {
    setIsLoading(true);
    const result = await getSectionList(supabase, activeType);
    if (result.success) {
      setSections(result.sections);
    } else {
      showToast(result.error || "섹션 목록을 불러오지 못했습니다.", "error");
    }
    setIsLoading(false);
  };

  useEffect(() => {
    fetchSections();
    setExpandedId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeType]);

  const handleToggleVisibility = async (section: GuideSection) => {
    const result = await updateSection(supabase, section.id, {
      is_visible: !section.is_visible,
    });
    if (result.success) {
      showToast(
        section.is_visible ? "섹션이 숨김 처리되었습니다." : "섹션이 표시됩니다.",
        "success"
      );
      await fetchSections();
    } else {
      showToast("상태 변경에 실패했습니다.", "error");
    }
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    setIsDeleting(true);
    const result = await deleteSection(supabase, deleteId);
    if (result.success) {
      showToast("섹션이 삭제되었습니다.", "success");
      setDeleteId(null);
      if (expandedId === deleteId) setExpandedId(null);
      await fetchSections();
    } else {
      showToast(result.error || "섹션 삭제에 실패했습니다.", "error");
    }
    setIsDeleting(false);
  };

  const handleDragStart = useCallback((event: DragStartEvent) => {
    setActiveId(event.active.id as string);
    setExpandedId(null);
  }, []);

  const handleDragEnd = useCallback(async (event: DragEndEvent) => {
    setActiveId(null);
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const oldIndex = sections.findIndex((s) => s.id === active.id);
    const newIndex = sections.findIndex((s) => s.id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;

    const reordered = arrayMove(sections, oldIndex, newIndex);
    // 낙관적 업데이트 — order_index도 새 위치로 동기화
    const optimistic = reordered.map((s, i) => ({ ...s, order_index: i + 1 }));
    setSections(optimistic);

    const orders = optimistic.map((s) => ({ id: s.id, order_index: s.order_index }));
    const result = await updateSectionOrders(supabase, orders);
    if (!result.success) {
      showToast(result.error || "순서 변경에 실패했습니다.", "error");
      await fetchSections();
    }
  }, [sections, supabase, showToast]);

  const activeSection = activeId ? sections.find((s) => s.id === activeId) : null;

  return (
    <div className="max-w-4xl space-y-6">
      {/* 타입 탭 — 휴대폰에서 줄바꿈 대신 가로 스크롤 */}
      <div className="flex overflow-x-auto border-b border-rule">
        {GUIDE_TABS.map((tab) => (
          <button
            key={tab.type}
            type="button"
            onClick={() => setActiveType(tab.type)}
            aria-pressed={activeType === tab.type}
            // 문자열 결합: cn()은 text-body(크기)와 text-navy(색)를 같은 묶음으로 보고 하나를 지운다
            className={`shrink-0 whitespace-nowrap border-b-2 px-3 py-3 text-body font-medium transition-colors duration-200 cursor-pointer sm:px-4 ${
              activeType === tab.type
                ? "border-navy text-navy"
                : "border-transparent text-muted hover:text-ink"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* 상단 */}
      <div className="flex items-center justify-between">
        <p className="text-muted text-body">
          {activeType === "onboarding"
            ? "조교 온보딩 문서를 관리합니다."
            : activeType === "manual"
              ? "재원생 이용 매뉴얼을 관리합니다."
              : "상황별 안내 문서를 관리합니다."}
        </p>
        {canAccessAdmin && (
          <Link href={`/admin/guide/new?type=${activeType}`}>
            <Button variant="primary">
              <Plus className="mr-2 h-4 w-4" />
              섹션 추가
            </Button>
          </Link>
        )}
      </div>

      {/* 섹션 아코디언 리스트 */}
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        modifiers={[restrictToVerticalAxis]}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
      >
        <div className="border border-rule bg-white divide-y divide-rule">
          {isLoading ? (
            <div className="py-12 text-center">
              <Loader2 className="mx-auto h-8 w-8 animate-spin text-muted" />
              <p className="mt-4 text-muted">로딩 중...</p>
            </div>
          ) : sections.length === 0 ? (
            <div className="py-12 text-center">
              <FileText className="mx-auto h-12 w-12 text-muted" />
              <p className="mt-4 text-muted">등록된 문서가 없습니다.</p>
            </div>
          ) : (
            <SortableContext
              items={sections.map((s) => s.id)}
              strategy={verticalListSortingStrategy}
            >
              {sections.map((section) => (
                <SortableGuideSection
                  key={section.id}
                  section={section}
                  isExpanded={expandedId === section.id}
                  canAccessAdmin={canAccessAdmin}
                  onToggleExpanded={() =>
                    setExpandedId(expandedId === section.id ? null : section.id)
                  }
                  onToggleVisibility={handleToggleVisibility}
                  onDelete={setDeleteId}
                />
              ))}
            </SortableContext>
          )}
        </div>

        {/* 드래그 오버레이 */}
        <DragOverlay>
          {activeSection ? (
            <div className="bg-white border border-brand px-4 py-3 text-body font-medium text-ink flex items-center gap-2">
              <IconByName name={activeSection.icon} size={16} className="text-teal flex-shrink-0" />
              <span className="truncate">{activeSection.title}</span>
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      {/* 삭제 확인 모달 */}
      <ConfirmModal
        isOpen={!!deleteId}
        onClose={() => setDeleteId(null)}
        onConfirm={handleDelete}
        title="섹션 삭제"
        description="이 섹션을 삭제하시겠습니까?"
        confirmText="삭제"
        variant="danger"
        isLoading={isDeleting}
      />
    </div>
  );
}
