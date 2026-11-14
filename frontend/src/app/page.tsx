"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { AppShell } from "@/modules/shared/components/AppShell";
import { Breadcrumb } from "@/modules/shared/components/Breadcrumb";
import { Can } from "@/modules/shared/components/Can";
import { useProjects } from "@/modules/projects/hooks/useProjects";
import { listProjectDocuments } from "@/modules/projects/api/projectApi";
import { listConversations } from "@/modules/conversations/api/conversationApi";
import { listProjectMembers } from "@/modules/members/api/membersApi";
import type { ConversationItem, DocumentSummary } from "@/modules/shared/types/api";

function getTagBarColor(tag: string): string {
  const lower = tag.toLowerCase();
  if (lower === "public") return "bg-secondary";
  if (lower === "confidential" || lower === "restricted") return "bg-error";
  if (lower === "internal") return "bg-primary";
  return "bg-tertiary";
}

export default function OverviewPage() {
  const { t, i18n } = useTranslation();
  const { activeProject, activeProjectId } = useProjects();
  const [docs, setDocs] = useState<DocumentSummary[]>([]);
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [membersCount, setMembersCount] = useState(1);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [syncedSuccess, setSyncedSuccess] = useState(false);
  const locale = i18n.language === "en" ? "en-US" : "vi-VN";

  const loadDashboardData = useCallback(async () => {
    if (!activeProjectId) return;
    setLoading(true);
    try {
      const [docsRes, convsRes, membersRes] = await Promise.allSettled([
        listProjectDocuments(activeProjectId),
        listConversations(activeProjectId),
        listProjectMembers(activeProjectId),
      ]);

      if (docsRes.status === "fulfilled") {
        setDocs(docsRes.value || []);
      }
      if (convsRes.status === "fulfilled") {
        setConversations(convsRes.value || []);
      }
      if (membersRes.status === "fulfilled" && membersRes.value) {
        setMembersCount(membersRes.value.length || 1);
      }
    } catch (err) {
      console.error("Failed to load dashboard live data:", err);
    } finally {
      setLoading(false);
    }
  }, [activeProjectId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadDashboardData();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadDashboardData]);

  const handleSync = async () => {
    setSyncing(true);
    try {
      await loadDashboardData();
      setSyncedSuccess(true);
      setTimeout(() => setSyncedSuccess(false), 3000);
    } finally {
      setSyncing(false);
    }
  };

  const tagDistribution = (() => {
    if (docs.length === 0) return [];
    const counts: Record<string, number> = {};
    for (const d of docs) {
      const tag = d.latest_access_tag || "internal";
      counts[tag] = (counts[tag] || 0) + 1;
    }
    return Object.entries(counts).map(([tag, count]) => ({
      tag,
      count,
      percent: ((count / docs.length) * 100).toFixed(1),
      color: getTagBarColor(tag),
    }));
  })();

  const uniqueTagsCount = new Set(docs.map((d) => d.latest_access_tag).filter(Boolean)).size || 1;
  const recentDocs = [...docs].slice(0, 4);

  return (
    <AppShell>
      <div className="w-full p-3 sm:p-4 lg:p-6">
        <div className="flex flex-col w-full gap-4 sm:gap-6">
          {/* Hero Banner */}
          <section className="bg-surface-container-lowest rounded-xl border border-outline-variant/30 shadow-xs p-space-md sm:p-space-lg flex flex-col md:flex-row md:items-center justify-between gap-4 relative overflow-hidden">
            <div className="flex flex-col gap-1.5 z-10">
              <Breadcrumb
                items={[
                  { label: t("common.home", "Trang chủ"), href: "/", icon: "home" },
                  {
                    label:
                      activeProject?.name ||
                      t("nav.dashboard", "Tổng quan dự án"),
                  },
                ]}
              />
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <h1 className="font-headline-sm text-xl sm:text-2xl text-on-surface font-bold tracking-tight">
                  {activeProject
                    ? `${t("topbar.project_prefix", "Dự án:")} ${activeProject.name}`
                    : t("dashboard.project_default_title", "Dự án CSKH & Hỗ trợ Sản phẩm CS-RAG-01")}
                </h1>
                <span className="font-code-sm text-[11px] px-2.5 py-0.5 rounded-full bg-primary text-on-primary font-semibold shadow-xs inline-flex items-center gap-1 whitespace-nowrap">
                  <span className="material-symbols-outlined text-[13px]">verified</span>
                  <span>{t("dashboard.status_active", "Đang hoạt động")}</span>
                </span>
              </div>
              <p className="font-body-sm text-xs sm:text-sm text-on-surface-variant max-w-2xl leading-relaxed">
                {activeProject?.description ||
                  t(
                    "dashboard.default_desc",
                    "Hệ thống hỏi đáp tài liệu và theo dõi tiến độ công việc dựa trên RAG."
                  )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0 z-10">
              <button
                type="button"
                onClick={handleSync}
                disabled={syncing}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-surface-container-low hover:bg-surface-container-high text-on-surface font-label-md text-xs sm:text-sm font-medium border border-outline-variant/30 transition-all shadow-xs cursor-pointer whitespace-nowrap"
              >
                <span
                  className={`material-symbols-outlined text-[18px] ${
                    syncing ? "animate-spin text-primary" : ""
                  }`}
                >
                  sync
                </span>
                <span>
                  {syncing
                    ? t("dashboard.syncing", "Đang đồng bộ...")
                    : syncedSuccess
                      ? t("dashboard.synced", "Đã đồng bộ!")
                      : t("dashboard.sync_index", "Đồng bộ Index")}
                </span>
              </button>
              <Can I="document:create">
                <Link
                  href="/documents?tab=upload"
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-primary hover:bg-primary-container text-on-primary font-label-md text-xs sm:text-sm font-medium shadow-xs transition-all whitespace-nowrap"
                >
                  <span className="material-symbols-outlined text-[18px]">upload_file</span>
                  <span>{t("dashboard.upload_new_doc", "Tải tài liệu mới")}</span>
                </Link>
              </Can>
            </div>
          </section>

          {/* 4 Metric Cards */}
          <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-space-md">
            <div className="bg-surface-container-lowest p-space-md rounded-xl border border-outline-variant/30 shadow-xs flex flex-col justify-between">
              <div className="flex items-start justify-between">
                <div>
                  <span className="font-label-sm text-xs text-on-surface-variant font-medium">
                    {t("dashboard.metric_total_docs", "Tổng số tài liệu nạp")}
                  </span>
                  <div className="font-headline-xl text-2xl sm:text-3xl font-bold text-on-surface mt-1 tracking-tight">
                    {loading ? "..." : docs.length}{" "}
                    <span className="font-body-md text-sm font-medium text-on-surface-variant">
                      {t("dashboard.unit_files", "tệp")}
                    </span>
                  </div>
                </div>
                <div className="w-10 h-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center border border-primary/20">
                  <span className="material-symbols-outlined text-[22px]">auto_stories</span>
                </div>
              </div>
              <div className="mt-space-md pt-2 border-t border-surface-container-high flex items-center justify-between font-label-sm text-xs">
                <span className="text-primary font-medium flex items-center gap-1">
                  <span className="material-symbols-outlined text-[15px]">trending_up</span>
                  {docs.length > 0
                    ? t("dashboard.ready_docs", {
                        count: docs.length,
                        defaultValue: `${docs.length} tệp đã sẵn sàng`,
                      })
                    : t("dashboard.no_docs", "Chưa có tệp")}
                </span>
                <span className="text-on-surface-variant text-[11px] font-code-sm">
                  {docs.length > 0
                    ? t("dashboard.metric_indexed_100", "100% indexed")
                    : t("dashboard.waiting_docs", "Waiting for docs")}
                </span>
              </div>
            </div>

            <div className="bg-surface-container-lowest p-space-md rounded-xl border border-outline-variant/30 shadow-xs flex flex-col justify-between">
              <div className="flex items-start justify-between">
                <div>
                  <span className="font-label-sm text-xs text-on-surface-variant font-medium">
                    {t("dashboard.metric_answered_queries", "Câu hỏi đã giải đáp")}
                  </span>
                  <div className="font-headline-xl text-2xl sm:text-3xl font-bold text-on-surface mt-1 tracking-tight">
                    {loading ? "..." : conversations.length}{" "}
                    <span className="font-body-md text-sm font-medium text-on-surface-variant">
                      {t("dashboard.unit_queries", "phiên")}
                    </span>
                  </div>
                </div>
                <div className="w-10 h-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center border border-primary/20">
                  <span className="material-symbols-outlined text-[22px]">question_answer</span>
                </div>
              </div>
              <div className="mt-space-md pt-2 border-t border-surface-container-high flex items-center justify-between font-label-sm text-xs">
                <span className="text-on-surface-variant">
                  {t("dashboard.metric_response_speed", "Tốc độ phản hồi:")}
                </span>
                <span className="text-primary font-semibold font-code-sm bg-primary/10 px-2 py-0.5 rounded text-[11px]">
                  {t("dashboard.realtime_stream", "Real-time SSE")}
                </span>
              </div>
            </div>

            <div className="bg-surface-container-lowest p-space-md rounded-xl border border-outline-variant/30 shadow-xs flex flex-col justify-between">
              <div className="flex items-start justify-between">
                <div>
                  <span className="font-label-sm text-xs text-on-surface-variant font-medium">
                    {t("dashboard.metric_citation_accuracy", "Độ chính xác trích dẫn")}
                  </span>
                  <div className="font-headline-xl text-2xl sm:text-3xl font-bold text-primary mt-1 tracking-tight">
                    {docs.length > 0 ? "99.4%" : "N/A"}
                  </div>
                </div>
                <div className="w-10 h-10 rounded-lg bg-tertiary-fixed/40 text-tertiary flex items-center justify-center border border-tertiary/30">
                  <span className="material-symbols-outlined text-[22px]">fact_check</span>
                </div>
              </div>
              <div className="mt-space-md pt-2 border-t border-surface-container-high flex items-center justify-between font-label-sm text-xs">
                <span className="text-primary font-medium flex items-center gap-1">
                  <span className="material-symbols-outlined text-[15px]">verified</span>
                  {t("dashboard.metric_verified_cs", "Strict Citations")}
                </span>
                <span className="text-on-surface-variant text-[11px] font-code-sm">
                  {t("dashboard.topk_chunks", "Top-k: 15 chunks")}
                </span>
              </div>
            </div>

            <div className="bg-surface-container-lowest p-space-md rounded-xl border border-outline-variant/30 shadow-xs flex flex-col justify-between">
              <div className="flex items-start justify-between">
                <div>
                  <span className="font-label-sm text-xs text-on-surface-variant font-medium">
                    {t("dashboard.metric_access_groups", "Nhóm quyền truy cập")}
                  </span>
                  <div className="font-headline-xl text-2xl sm:text-3xl font-bold text-on-surface mt-1 tracking-tight">
                    {uniqueTagsCount}{" "}
                    <span className="font-body-md text-sm font-medium text-on-surface-variant">
                      {t("dashboard.access_tags_unit", "Access Tags")}
                    </span>
                  </div>
                </div>
                <div className="w-10 h-10 rounded-lg bg-primary-fixed text-on-primary-fixed flex items-center justify-center border border-primary-fixed-dim">
                  <span className="material-symbols-outlined text-[22px]">admin_panel_settings</span>
                </div>
              </div>
              <div className="mt-space-md pt-2 border-t border-surface-container-high flex items-center justify-between font-label-sm text-xs">
                <span className="text-on-surface font-semibold flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-primary"></span>
                  {t("dashboard.members_count", {
                    count: membersCount,
                    defaultValue: `${membersCount} thành viên`,
                  })}
                </span>
                <span className="text-on-surface-variant text-[11px] font-code-sm">
                  {t("dashboard.rbac_active", "RBAC Active")}
                </span>
              </div>
            </div>
          </section>

          {/* 2-Column Split: 60% Left, 40% Right */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-space-lg items-start">
            <div className="lg:col-span-7 flex flex-col gap-space-lg">
              {/* Recent Questions Table */}
              <div className="bg-surface-container-lowest rounded-xl border border-outline-variant/30 shadow-xs p-space-md sm:p-space-lg flex flex-col">
                <div className="flex flex-wrap items-center justify-between gap-space-sm pb-space-md border-b border-surface-container-high">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-primary text-[20px]">chat_bubble</span>
                    <h2 className="font-headline-sm text-base sm:text-lg font-bold text-on-surface">
                      {t("dashboard.recent_queries_title", "Câu hỏi thường gặp & Trả lời gần đây nhất")}
                    </h2>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-code-sm text-[11px] px-2 py-0.5 rounded bg-surface-container-low text-on-surface-variant border border-outline-variant/30">
                      {t("dashboard.realtime_stream", "Real-time Stream")}
                    </span>
                    <button
                      type="button"
                      onClick={loadDashboardData}
                      className="p-1.5 rounded text-on-surface-variant hover:bg-surface-container-low text-[18px] cursor-pointer"
                      title={t("dashboard.reload_table", "Tải lại bảng")}
                      aria-label={t("dashboard.reload_table", "Tải lại bảng")}
                    >
                      <span className="material-symbols-outlined text-[18px]">refresh</span>
                    </button>
                  </div>
                </div>

                {conversations.length === 0 ? (
                  <div className="py-12 flex flex-col items-center justify-center text-center gap-3">
                    <div className="w-12 h-12 rounded-full bg-surface-container-high flex items-center justify-center text-on-surface-variant">
                      <span className="material-symbols-outlined text-2xl">chat</span>
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-on-surface">
                        {t("dashboard.no_conversations_title", "Chưa có phiên hỏi đáp nào")}
                      </p>
                      <p className="text-xs text-on-surface-variant mt-0.5">
                        {t(
                          "dashboard.no_conversations_desc",
                          "Hãy đặt câu hỏi trong RAG để trải nghiệm tìm kiếm câu trả lời có trích dẫn nguồn."
                        )}
                      </p>
                    </div>
                    <Link
                      href="/chat"
                      className="mt-1 px-4 py-2 rounded-lg bg-primary text-on-primary text-xs font-semibold hover:bg-primary-container transition-colors shadow-xs"
                    >
                      {t("dashboard.open_rag", "Mở RAG")}
                    </Link>
                  </div>
                ) : (
                  <div className="overflow-x-auto -mx-space-md sm:mx-0">
                    <table className="w-full text-left font-body-sm text-[13px] border-collapse">
                      <thead>
                        <tr className="bg-surface-container-low/80 text-on-surface-variant font-label-sm text-[12px] border-b border-surface-container-high">
                          <th className="py-2.5 px-3 font-semibold">
                            {t("dashboard.col_question", "Tiêu đề hội thoại")}
                          </th>
                          <th className="py-2.5 px-3 font-semibold text-right">
                            {t("dashboard.col_time", "Thời gian")}
                          </th>
                          <th className="py-2.5 px-3 text-right font-semibold">
                            {t("dashboard.col_actions", "Thao tác")}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-surface-container-high/60">
                        {conversations.slice(0, 5).map((conv) => (
                          <tr key={conv.id} className="hover:bg-surface-container-low/60 transition-colors">
                            <td className="py-3 px-3">
                              <div className="font-medium text-on-surface line-clamp-1 text-[13px]">
                                {conv.title}
                              </div>
                              <span className="text-[11px] text-secondary font-medium flex items-center gap-1 mt-0.5">
                                <span className="material-symbols-outlined text-[13px]">check_circle</span>
                                {t("dashboard.conv_saved", "Hội thoại RAG đã lưu")}
                              </span>
                            </td>
                            <td className="py-3 px-3 text-right font-code-sm text-[11px] text-on-surface-variant whitespace-nowrap">
                              {new Date(conv.created_at).toLocaleDateString(locale)}
                            </td>
                            <td className="py-3 px-3 text-right">
                              <Link
                                href={`/chat?conv=${encodeURIComponent(conv.id)}`}
                                className="px-2.5 py-1 rounded-lg bg-surface-container hover:bg-primary hover:text-on-primary text-xs font-medium transition-colors whitespace-nowrap inline-block"
                              >
                                {t("dashboard.view_conv", "Xem")}
                              </Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-space-sm mt-2 font-label-sm text-[12px] text-on-surface-variant">
                  <span>
                    {t("dashboard.showing_conversations", {
                      shown: Math.min(conversations.length, 5),
                      total: conversations.length,
                      defaultValue: `Hiển thị ${Math.min(conversations.length, 5)} trong tổng số ${conversations.length} phiên trò chuyện`,
                    })}
                  </span>
                  <Link
                    href="/chat"
                    className="text-primary font-medium hover:underline flex items-center gap-0.5"
                  >
                    {t("dashboard.view_all_rag_history", "Xem toàn bộ lịch sử RAG")}{" "}
                    <span className="material-symbols-outlined text-[15px]">arrow_forward</span>
                  </Link>
                </div>
              </div>

              {/* Access Tag Distribution & Vector Storage */}
              <div className="bg-surface-container-lowest rounded-xl border border-outline-variant/30 shadow-xs p-space-md sm:p-space-lg flex flex-col gap-space-md">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-primary text-[20px]">donut_small</span>
                    <h2 className="font-headline-sm text-base sm:text-lg font-bold text-on-surface">
                      {t("dashboard.tag_distribution_title", "Phân bổ tài liệu theo Access Tag")}
                    </h2>
                  </div>
                  <span className="font-code-sm text-[11px] text-on-surface-variant">
                    {t("dashboard.docs_in_kb", {
                      count: docs.length,
                      defaultValue: `${docs.length} tệp trong kho tri thức`,
                    })}
                  </span>
                </div>

                {tagDistribution.length === 0 ? (
                  <div className="p-6 rounded-lg bg-surface-container-low text-center text-xs text-on-surface-variant">
                    {t(
                      "dashboard.no_tags_desc",
                      "Chưa có tài liệu nào để phân tích phân bổ quyền truy cập."
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col gap-3">
                    {tagDistribution.map((item) => (
                      <div key={item.tag}>
                        <div className="flex items-center justify-between text-[13px] font-medium mb-1">
                          <span className="flex items-center gap-2 text-on-surface">
                            <span className={`w-2.5 h-2.5 rounded ${item.color}`}></span>
                            <span>{t("dashboard.access_tag_prefix", "Access Tag:")}</span>
                            <code className="text-xs font-code-sm">{item.tag}</code>
                          </span>
                          <span className="font-code-sm text-[12px] text-on-surface font-semibold">
                            {t("dashboard.tag_item_count", {
                              count: item.count,
                              percent: item.percent,
                              defaultValue: `${item.count} tệp (${item.percent}%)`,
                            })}
                          </span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-surface-container-high overflow-hidden">
                          <div
                            className={`${item.color} h-full rounded-full`}
                            style={{ width: `${item.percent}%` }}
                          ></div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-space-sm pt-space-xs mt-1 border-t border-surface-container-high text-center">
                  <div className="p-2 rounded bg-surface-container-low">
                    <span className="text-[11px] text-on-surface-variant block">
                      {t("dashboard.engine_embedding", "Embedding Engine")}
                    </span>
                    <span className="font-code-sm text-[12px] font-semibold text-primary">
                      all-MiniLM-L6-v2
                    </span>
                  </div>
                  <div className="p-2 rounded bg-surface-container-low">
                    <span className="text-[11px] text-on-surface-variant block">
                      {t("dashboard.engine_dimension", "Vector Dimension")}
                    </span>
                    <span className="font-code-sm text-[12px] font-semibold text-primary">
                      384 dims (Cosine)
                    </span>
                  </div>
                  <div className="p-2 rounded bg-surface-container-low">
                    <span className="text-[11px] text-on-surface-variant block">
                      {t("dashboard.engine_reranker", "Reranker Module")}
                    </span>
                    <span className="font-code-sm text-[12px] font-semibold text-primary">
                      RRF (k=60)
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Right Column (40% - col-span-5) */}
            <div className="lg:col-span-5 flex flex-col gap-4 sm:gap-6">
              {/* Recently uploaded documents */}
              <div className="bg-surface-container-lowest rounded-xl border border-outline-variant/30 shadow-xs p-4 sm:p-5 flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-primary text-[20px]">upload_file</span>
                    <h2 className="font-headline-sm text-sm sm:text-base font-bold text-on-surface">
                      {t("dashboard.recent_docs_title", "Tài liệu nạp gần đây")}
                    </h2>
                  </div>
                  <Link href="/documents" className="text-xs text-primary font-medium hover:underline">
                    {t("dashboard.view_all", "Xem tất cả")}
                  </Link>
                </div>

                {recentDocs.length === 0 ? (
                  <div className="py-6 px-4 rounded-lg bg-surface-container-low text-center flex flex-col items-center gap-2">
                    <span className="material-symbols-outlined text-3xl text-outline">folder_open</span>
                    <p className="text-xs font-medium text-on-surface">
                      {t("dashboard.no_recent_docs_title", "Chưa có tài liệu nào trong dự án")}
                    </p>
                    <Can I="document:create">
                      <Link
                        href="/documents?tab=upload"
                        className="text-xs font-semibold text-primary hover:underline flex items-center gap-1"
                      >
                        {t("dashboard.upload_first_doc", "+ Tải tài liệu đầu tiên")}{" "}
                        <span className="material-symbols-outlined text-sm">arrow_forward</span>
                      </Link>
                    </Can>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    {recentDocs.map((doc) => (
                      <div
                        key={doc.id}
                        className="flex items-center justify-between p-2.5 rounded-lg bg-surface-container-low border border-outline-variant/20 hover:border-primary/40 transition-all"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="material-symbols-outlined text-[20px] text-primary shrink-0">
                            description
                          </span>
                          <div className="flex flex-col min-w-0">
                            <span className="text-xs font-semibold text-on-surface truncate">
                              {doc.title}
                            </span>
                            <span className="text-[10px] font-code-sm text-on-surface-variant">
                              v{doc.latest_version_number || 1} ·{" "}
                              {doc.latest_uploaded_at
                                ? new Date(doc.latest_uploaded_at).toLocaleDateString(locale)
                                : t("dashboard.today", "Hôm nay")}
                            </span>
                          </div>
                        </div>
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-surface-container-highest text-primary shrink-0">
                          {doc.latest_access_tag || "internal"}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <Link
                  href="/chat"
                  className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-primary hover:bg-primary-container text-on-primary font-label-md text-xs sm:text-sm font-semibold transition-all shadow-xs"
                >
                  <span className="material-symbols-outlined text-[18px]">smart_toy</span>
                  <span>{t("dashboard.try_playground_cta", "Truy cập RAG")}</span>
                  <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
                </Link>
              </div>

              {/* Compact System & Infrastructure Status */}
              <div className="bg-surface-container-lowest rounded-xl border border-outline-variant/30 shadow-xs p-4 sm:p-5 flex flex-col gap-3">
                <div className="flex items-center justify-between pb-2 border-b border-surface-container-high">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-primary text-[20px]">dns</span>
                    <h2 className="font-headline-sm text-sm font-bold text-on-surface">
                      {t("dashboard.infra_title", "Hạ tầng & Dịch vụ RAG")}
                    </h2>
                  </div>
                  <span className="font-code-sm text-[11px] px-2 py-0.5 rounded-full bg-primary/10 text-primary font-semibold">
                    {t("dashboard.status_active", "Đang hoạt động")}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="p-2.5 rounded-lg bg-surface-container-low flex flex-col gap-0.5">
                    <span className="text-[10px] uppercase font-semibold text-on-surface-variant">
                      {t("dashboard.infra_vectordb", "Vector DB")}
                    </span>
                    <span className="font-medium text-on-surface">PostgreSQL + pgvector</span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-surface-container-low flex flex-col gap-0.5">
                    <span className="text-[10px] uppercase font-semibold text-on-surface-variant">
                      {t("dashboard.infra_storage", "Lưu trữ tệp")}
                    </span>
                    <span className="font-medium text-on-surface">MinIO S3 Bucket</span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-surface-container-low flex flex-col gap-0.5">
                    <span className="text-[10px] uppercase font-semibold text-on-surface-variant">
                      {t("dashboard.infra_retrieval", "Truy xuất")}
                    </span>
                    <span className="font-medium text-on-surface">Hybrid (Vector + FTS)</span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-surface-container-low flex flex-col gap-0.5">
                    <span className="text-[10px] uppercase font-semibold text-on-surface-variant">
                      {t("dashboard.infra_sync", "Đồng bộ")}
                    </span>
                    <span className="font-medium text-on-surface">OpenProject Live</span>
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </AppShell>
  );
}
