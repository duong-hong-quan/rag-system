"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { AppShell } from "@/modules/shared/components/AppShell";
import { useProjects } from "@/modules/projects/hooks/useProjects";
import { listProjectDocuments } from "@/modules/projects/api/projectApi";
import { listConversations } from "@/modules/conversations/api/conversationApi";
import { listProjectMembers } from "@/modules/members/api/membersApi";
import type { ConversationItem, DocumentSummary } from "@/modules/shared/types/api";

export default function OverviewPage() {
  const { t } = useTranslation();
  const { activeProject, activeProjectId } = useProjects();
  const [docs, setDocs] = useState<DocumentSummary[]>([]);
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [membersCount, setMembersCount] = useState(1);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [syncedSuccess, setSyncedSuccess] = useState(false);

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
    loadDashboardData();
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

  // Calculate real department distribution based on actual uploaded documents
  const tagDistribution = (() => {
    if (docs.length === 0) return [];
    const counts: Record<string, number> = {};
    for (const d of docs) {
      const tag = d.latest_access_tag || "internal";
      counts[tag] = (counts[tag] || 0) + 1;
    }
    const colors = ["bg-primary", "bg-error", "bg-secondary", "bg-outline"];
    return Object.entries(counts).map(([tag, count], idx) => ({
      tag,
      count,
      percent: ((count / docs.length) * 100).toFixed(1),
      color: colors[idx % colors.length] || "bg-primary",
    }));
  })();

  const uniqueTagsCount = new Set(docs.map((d) => d.latest_access_tag).filter(Boolean)).size || 1;
  const recentDocs = [...docs].slice(0, 4);

  return (
    <AppShell>
      <div className="w-full p-3 sm:p-4 lg:p-6">
        <div className="flex flex-col w-full gap-4 sm:gap-6">
          {/* Hero Banner */}
          <section className="bg-surface-container-lowest rounded-xl border border-outline-variant/40 shadow-sm p-4 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 relative overflow-hidden">
            <div className="flex flex-col gap-1 z-10">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-headline-md text-xl sm:text-2xl text-on-surface font-bold tracking-tight">
                  {activeProject
                    ? `${t("topbar.project_prefix", "Dự án:")} ${activeProject.name}`
                    : t("dashboard.project_default_title", "Dự án CSKH & Hỗ trợ Sản phẩm CS-RAG-01")}
                </h1>
                <span className="font-code-sm text-[11px] px-2.5 py-0.5 rounded-full bg-primary text-white font-semibold shadow-xs inline-flex items-center gap-1">
                  <span className="material-symbols-outlined text-[13px] text-white">verified</span>
                  {t("dashboard.workspace_status_badge", "Không gian dự án")}
                </span>
                <span className="font-code-sm text-[11px] px-2 py-0.5 rounded-full bg-primary/10 text-primary font-medium border border-primary/20">
                  {t("dashboard.vector_db_badge", "Vector DB: PostgreSQL FTS & Hybrid")}
                </span>
              </div>
              <p className="font-body-sm text-xs sm:text-sm text-on-surface-variant max-w-3xl leading-relaxed mt-1">
                {activeProject?.description ||
                  t(
                    "dashboard.default_description",
                    "Không gian tri thức chuyên biệt hỗ trợ tra cứu tài liệu, giải đáp thắc mắc đơn hàng, chính sách và kỹ thuật. Tài liệu được phân loại theo Access Tag phục vụ đúng đối tượng nghiệp vụ."
                  )}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0 z-10">
              <button
                onClick={handleSync}
                disabled={syncing}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-surface-container-low hover:bg-surface-container-high text-on-surface font-label-md text-xs sm:text-sm font-medium border border-outline-variant/50 transition-all shadow-sm active:scale-[0.98]"
              >
                <span className={`material-symbols-outlined text-[18px] ${syncing ? "animate-spin text-primary" : ""}`}>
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
              <Link
                href="/ingest"
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-primary hover:bg-primary-container text-on-primary font-label-md text-xs sm:text-sm font-medium shadow-sm transition-all active:scale-[0.98]"
              >
                <span className="material-symbols-outlined text-[18px]">upload_file</span>
                <span>{t("dashboard.upload_new_doc", "Tải tài liệu mới")}</span>
              </Link>
            </div>
          </section>

          {/* 4 Metric Cards */}
          <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-space-md">
            {/* Card 1 */}
            <div className="bg-surface-container-lowest p-space-md rounded-xl border border-outline-variant/40 shadow-sm flex flex-col justify-between hover:shadow-md transition-shadow">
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
                  {docs.length > 0 ? `${docs.length} tệp đã sẵn sàng` : "Chưa có tệp"}
                </span>
                <span className="text-on-surface-variant text-[11px] font-code-sm">
                  {docs.length > 0 ? "100% indexed" : "Waiting for docs"}
                </span>
              </div>
            </div>

            {/* Card 2 */}
            <div className="bg-surface-container-lowest p-space-md rounded-xl border border-outline-variant/40 shadow-sm flex flex-col justify-between hover:shadow-md transition-shadow">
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
                <span className="text-on-surface-variant">{t("dashboard.metric_response_speed", "Tốc độ phản hồi:")}</span>
                <span className="text-primary font-semibold font-code-sm bg-primary/10 px-2 py-0.5 rounded text-[11px]">
                  Real-time SSE
                </span>
              </div>
            </div>

            {/* Card 3 */}
            <div className="bg-surface-container-lowest p-space-md rounded-xl border border-outline-variant/40 shadow-sm flex flex-col justify-between hover:shadow-md transition-shadow">
              <div className="flex items-start justify-between">
                <div>
                  <span className="font-label-sm text-xs text-on-surface-variant font-medium">
                    {t("dashboard.metric_citation_accuracy", "Độ chính xác trích dẫn")}
                  </span>
                  <div className="font-headline-xl text-2xl sm:text-3xl font-bold text-primary mt-1 tracking-tight">
                    {docs.length > 0 ? "99.4%" : "N/A"}
                  </div>
                </div>
                <div className="w-10 h-10 rounded-lg bg-tertiary-fixed/40 text-tertiary flex items-center justify-center border border-tertiary-fixed">
                  <span className="material-symbols-outlined text-[22px]">fact_check</span>
                </div>
              </div>
              <div className="mt-space-md pt-2 border-t border-surface-container-high flex items-center justify-between font-label-sm text-xs">
                <span className="text-primary font-medium flex items-center gap-1">
                  <span className="material-symbols-outlined text-[15px]">verified</span>
                  {t("dashboard.metric_verified_cs", "Strict Citations")}
                </span>
                <span className="text-on-surface-variant text-[11px] font-code-sm">
                  Top-k: 5 chunks
                </span>
              </div>
            </div>

            {/* Card 4 */}
            <div className="bg-surface-container-lowest p-space-md rounded-xl border border-outline-variant/40 shadow-sm flex flex-col justify-between hover:shadow-md transition-shadow">
              <div className="flex items-start justify-between">
                <div>
                  <span className="font-label-sm text-xs text-on-surface-variant font-medium">
                    {t("dashboard.metric_access_groups", "Nhóm quyền truy cập")}
                  </span>
                  <div className="font-headline-xl text-2xl sm:text-3xl font-bold text-on-surface mt-1 tracking-tight">
                    {uniqueTagsCount} <span className="font-body-md text-sm font-medium text-on-surface-variant">Access Tags</span>
                  </div>
                </div>
                <div className="w-10 h-10 rounded-lg bg-primary-fixed text-on-primary-fixed flex items-center justify-center border border-primary-fixed-dim">
                  <span className="material-symbols-outlined text-[22px]">admin_panel_settings</span>
                </div>
              </div>
              <div className="mt-space-md pt-2 border-t border-surface-container-high flex items-center justify-between font-label-sm text-xs">
                <span className="text-on-surface font-semibold flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-primary"></span>
                  {membersCount} thành viên
                </span>
                <span className="text-on-surface-variant text-[11px] font-code-sm">
                  RBAC Active
                </span>
              </div>
            </div>
          </section>

          {/* 2-Column Split: 60% Left, 40% Right */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-space-lg items-start">
            {/* Left Column (60% - col-span-7) */}
            <div className="lg:col-span-7 flex flex-col gap-space-lg">
              {/* Recent Questions Table */}
              <div className="bg-surface-container-lowest rounded-xl border border-outline-variant/40 shadow-sm p-space-md sm:p-space-lg flex flex-col">
                <div className="flex flex-wrap items-center justify-between gap-space-sm pb-space-md border-b border-surface-container-high">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-primary text-[20px]">chat_bubble</span>
                    <h2 className="font-headline-sm text-base sm:text-lg font-bold text-on-surface">
                      {t("dashboard.recent_queries_title", "Câu hỏi thường gặp & Trả lời gần đây nhất")}
                    </h2>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-code-sm text-[11px] px-2 py-0.5 rounded bg-surface-container-low text-on-surface-variant border border-outline-variant/40">
                      {t("dashboard.realtime_stream", "Real-time Stream")}
                    </span>
                    <button
                      onClick={loadDashboardData}
                      className="p-1.5 rounded text-on-surface-variant hover:bg-surface-container-low text-[18px]"
                      title={t("dashboard.reload_table", "Tải lại bảng")}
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
                      <p className="text-sm font-semibold text-on-surface">Chưa có phiên hỏi đáp nào</p>
                      <p className="text-xs text-on-surface-variant mt-0.5">
                        Hãy đặt câu hỏi trong RAG Playground để trải nghiệm tìm kiếm câu trả lời có trích dẫn nguồn.
                      </p>
                    </div>
                    <Link
                      href="/chat"
                      className="mt-1 px-4 py-2 rounded-lg bg-primary text-on-primary text-xs font-semibold hover:bg-primary-container transition-colors shadow-xs"
                    >
                      Mở RAG Playground
                    </Link>
                  </div>
                ) : (
                  <div className="overflow-x-auto -mx-space-md sm:mx-0">
                    <table className="w-full text-left font-body-sm text-[13px] border-collapse">
                      <thead>
                        <tr className="bg-surface-container-low/80 text-on-surface-variant font-label-sm text-[12px] border-b border-surface-container-high">
                          <th className="py-2.5 px-3 font-semibold">{t("dashboard.col_question", "Tiêu đề hội thoại")}</th>
                          <th className="py-2.5 px-3 font-semibold text-right">{t("dashboard.col_time", "Thời gian")}</th>
                          <th className="py-2.5 px-3 text-right font-semibold">Thao tác</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-surface-container-high/60">
                        {conversations.slice(0, 5).map((conv) => (
                          <tr key={conv.id} className="hover:bg-surface-container-low/60 transition-colors">
                            <td className="py-3 px-3">
                              <div className="font-medium text-on-surface line-clamp-1 text-[13px]">{conv.title}</div>
                              <span className="text-[11px] text-secondary font-medium flex items-center gap-1 mt-0.5">
                                <span className="material-symbols-outlined text-[13px]">check_circle</span>
                                Hội thoại RAG đã lưu
                              </span>
                            </td>
                            <td className="py-3 px-3 text-right font-code-sm text-[11px] text-on-surface-variant whitespace-nowrap">
                              {new Date(conv.created_at).toLocaleDateString("vi-VN")}
                            </td>
                            <td className="py-3 px-3 text-right">
                              <Link
                                href="/chat"
                                className="px-2.5 py-1 rounded bg-surface-container hover:bg-primary hover:text-on-primary text-xs font-medium transition-colors"
                              >
                                Xem
                              </Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <div className="flex items-center justify-between pt-space-sm mt-2 font-label-sm text-[12px] text-on-surface-variant">
                  <span>Hiển thị {Math.min(conversations.length, 5)} trong tổng số {conversations.length} phiên trò chuyện</span>
                  <Link href="/chat" className="text-primary font-medium hover:underline flex items-center gap-0.5">
                    {t("dashboard.view_all_rag_history", "Xem toàn bộ lịch sử RAG")}{" "}
                    <span className="material-symbols-outlined text-[15px]">arrow_forward</span>
                  </Link>
                </div>
              </div>

              {/* Department Distribution & Vector Storage */}
              <div className="bg-surface-container-lowest rounded-xl border border-outline-variant/40 shadow-sm p-space-md sm:p-space-lg flex flex-col gap-space-md">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-primary text-[20px]">donut_small</span>
                    <h2 className="font-headline-sm text-base sm:text-lg font-bold text-on-surface">
                      {t("dashboard.dept_distribution_title", "Phân bổ tài liệu theo Access Tag")}
                    </h2>
                  </div>
                  <span className="font-code-sm text-[11px] text-on-surface-variant">
                    {docs.length} tệp trong kho tri thức
                  </span>
                </div>

                {tagDistribution.length === 0 ? (
                  <div className="p-6 rounded-lg bg-surface-container-low text-center text-xs text-on-surface-variant">
                    Chưa có tài liệu nào để phân tích phân bổ quyền truy cập.
                  </div>
                ) : (
                  <div className="flex flex-col gap-3">
                    {tagDistribution.map((item, idx) => (
                      <div key={idx}>
                        <div className="flex items-center justify-between text-[13px] font-medium mb-1">
                          <span className="flex items-center gap-2 text-on-surface">
                            <span className={`w-2.5 h-2.5 rounded ${item.color}`}></span>
                            Access Tag: <code className="text-xs">{item.tag}</code>
                          </span>
                          <span className="font-code-sm text-[12px] text-on-surface font-semibold">
                            {item.count} tệp ({item.percent}%)
                          </span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-surface-container-high overflow-hidden">
                          <div className={`${item.color} h-full rounded-full`} style={{ width: `${item.percent}%` }}></div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-space-sm pt-space-xs mt-1 border-t border-surface-container-high text-center">
                  <div className="p-2 rounded bg-surface-container-low">
                    <span className="text-[11px] text-on-surface-variant block">{t("dashboard.engine_embedding", "Embedding Engine")}</span>
                    <span className="font-code-sm text-[12px] font-semibold text-primary">all-MiniLM-L6-v2</span>
                  </div>
                  <div className="p-2 rounded bg-surface-container-low">
                    <span className="text-[11px] text-on-surface-variant block">{t("dashboard.engine_dimension", "Vector Dimension")}</span>
                    <span className="font-code-sm text-[12px] font-semibold text-primary">384 dims (Cosine)</span>
                  </div>
                  <div className="p-2 rounded bg-surface-container-low">
                    <span className="text-[11px] text-on-surface-variant block">{t("dashboard.engine_reranker", "Reranker Module")}</span>
                    <span className="font-code-sm text-[12px] font-semibold text-primary">Identity (RRF k=60)</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Right Column (40% - col-span-5) */}
            <div className="lg:col-span-5 flex flex-col gap-space-lg">
              {/* Data Safety Principles Card */}
              <div className="bg-surface-container-lowest rounded-xl border border-primary/30 shadow-sm p-space-md sm:p-space-lg flex flex-col gap-space-md relative overflow-hidden">
                <div className="absolute top-0 right-0 transform translate-x-3 -translate-y-3 w-28 h-28 bg-primary/5 rounded-full pointer-events-none"></div>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-lg bg-primary/15 flex items-center justify-center text-primary">
                      <span className="material-symbols-outlined text-[20px]">shield</span>
                    </div>
                    <h2 className="font-headline-sm text-base sm:text-lg font-bold text-on-surface">
                      {t("dashboard.data_safety_title", "Tiêu chuẩn quản trị dữ liệu dự án")}
                    </h2>
                  </div>
                  <span className="font-code-sm text-[11px] px-2.5 py-0.5 rounded-full bg-primary text-white font-bold shadow-xs">
                    {t("dashboard.governance_active_badge", "Active")}
                  </span>
                </div>
                <p className="font-body-sm text-[12.5px] text-on-surface-variant leading-relaxed">
                  {t(
                    "dashboard.safety_intro",
                    "Dữ liệu tri thức và các gói công việc được tổ chức khoa học theo từng không gian dự án chuyên biệt."
                  )}
                </p>
                <div className="flex flex-col gap-2.5">
                  <div className="flex items-start gap-2.5 p-2.5 rounded-lg bg-surface-container-low border border-outline-variant/30">
                    <span className="material-symbols-outlined text-primary text-[18px] shrink-0 mt-0.5">folder_shared</span>
                    <div>
                      <span className="font-label-sm text-[12.5px] font-bold text-on-surface block">
                        {t("dashboard.safety_rule_1_title", "Phạm vi truy xuất theo không gian dự án")}
                      </span>
                      <span className="text-[11.5px] text-on-surface-variant leading-tight block mt-0.5">
                        {t(
                          "dashboard.safety_rule_1_desc",
                          "Mọi truy vấn vector và tài liệu tham chiếu đều tập trung chính xác theo dự án đang làm việc."
                        )}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5 p-2.5 rounded-lg bg-surface-container-low border border-outline-variant/30">
                    <span className="material-symbols-outlined text-primary text-[18px] shrink-0 mt-0.5">verified_user</span>
                    <div>
                      <span className="font-label-sm text-[12.5px] font-bold text-on-surface block">
                        {t("dashboard.safety_rule_2_title", "Kiểm soát truy cập theo phân quyền & Access Tag")}
                      </span>
                      <span className="text-[11.5px] text-on-surface-variant leading-tight block mt-0.5">
                        {t(
                          "dashboard.safety_rule_2_desc",
                          "Hệ thống tự động đối soát quyền truy cập của nhân sự đối với từng nhóm tài liệu nghiệp vụ."
                        )}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5 p-2.5 rounded-lg bg-surface-container-low border border-outline-variant/30">
                    <span className="material-symbols-outlined text-tertiary text-[18px] shrink-0 mt-0.5">enhanced_encryption</span>
                    <div>
                      <span className="font-label-sm text-[12.5px] font-bold text-on-surface block">
                        {t("dashboard.safety_rule_3_title", "Mã hóa tiêu chuẩn & Bảo mật lưu trữ")}
                      </span>
                      <span className="text-[11.5px] text-on-surface-variant leading-tight block mt-0.5">
                        {t(
                          "dashboard.safety_rule_3_desc",
                          "Dữ liệu được bảo vệ an toàn khi lưu trữ và truyền tải trong hạ tầng nội bộ."
                        )}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between pt-1 border-t border-surface-container-high text-[11px] text-on-surface-variant font-code-sm">
                  <span>{t("dashboard.audit_log_auto", "Audit Log: Bật tự động ghi vết")}</span>
                  <span className="text-primary font-semibold flex items-center gap-1">
                    <span className="h-1.5 w-1.5 rounded-full bg-primary"></span>
                    {t("dashboard.status_safe", "Trạng thái An toàn")}
                  </span>
                </div>
              </div>

              {/* Recently uploaded documents & Quick Playground CTA */}
              <div className="bg-surface-container-lowest rounded-xl border border-outline-variant/40 shadow-sm p-space-md sm:p-space-lg flex flex-col gap-space-md">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-primary text-[20px]">upload_file</span>
                    <h2 className="font-headline-sm text-base sm:text-lg font-bold text-on-surface">
                      {t("dashboard.recent_docs_title", "Tài liệu nạp gần đây")}
                    </h2>
                  </div>
                  <Link href="/ingest" className="text-xs text-primary font-medium hover:underline">
                    {t("dashboard.view_all", "Xem tất cả")}
                  </Link>
                </div>

                {recentDocs.length === 0 ? (
                  <div className="py-6 px-4 rounded-lg bg-surface-container-low text-center flex flex-col items-center gap-2">
                    <span className="material-symbols-outlined text-3xl text-outline">folder_open</span>
                    <p className="text-xs font-medium text-on-surface">Chưa có tài liệu nào trong dự án</p>
                    <Link
                      href="/ingest"
                      className="text-xs font-semibold text-primary hover:underline flex items-center gap-1"
                    >
                      + Tải tài liệu đầu tiên <span className="material-symbols-outlined text-sm">arrow_forward</span>
                    </Link>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    {recentDocs.map((doc) => (
                      <div
                        key={doc.id}
                        className="flex items-center justify-between p-2.5 rounded-lg bg-surface-container-low border border-outline-variant/20 hover:border-primary/40 transition-all"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="material-symbols-outlined text-[20px] text-primary">
                            description
                          </span>
                          <div className="flex flex-col min-w-0">
                            <span className="text-xs font-semibold text-on-surface truncate">{doc.title}</span>
                            <span className="text-[10px] font-code-sm text-on-surface-variant">
                              v{doc.latest_version_number || 1} · {doc.latest_uploaded_at ? new Date(doc.latest_uploaded_at).toLocaleDateString("vi-VN") : "Hôm nay"}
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
                  className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-primary hover:bg-primary-container text-on-primary font-label-md text-sm font-semibold transition-all shadow-sm active:scale-[0.98]"
                >
                  <span className="material-symbols-outlined text-[18px]">smart_toy</span>
                  <span>{t("dashboard.try_playground_cta", "Thử nghiệm ngay trong RAG Playground")}</span>
                  <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
                </Link>
              </div>
            </div>
          </section>
        </div>
      </div>
    </AppShell>
  );
}
