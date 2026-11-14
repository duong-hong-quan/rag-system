"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Popover, message } from "antd";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type NotificationItem,
} from "@/modules/notifications/api/notificationsApi";

function formatRelativeTime(dateString: string, t: TFunction, lang: string): string {
  try {
    const date = new Date(dateString);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffSec = Math.floor(diffMs / 1000);
    const diffMin = Math.floor(diffSec / 60);
    const diffHours = Math.floor(diffMin / 60);
    const diffDays = Math.floor(diffHours / 24);

    if (diffSec < 60) return t("notifications.time_just_now", "Vừa xong");
    if (diffMin < 60) {
      return t("notifications.time_minutes_ago", {
        count: diffMin,
        defaultValue: `${diffMin} phút trước`,
      });
    }
    if (diffHours < 24) {
      return t("notifications.time_hours_ago", {
        count: diffHours,
        defaultValue: `${diffHours} giờ trước`,
      });
    }
    if (diffDays === 1) return t("notifications.time_yesterday", "Hôm qua");
    if (diffDays < 7) {
      return t("notifications.time_days_ago", {
        count: diffDays,
        defaultValue: `${diffDays} ngày trước`,
      });
    }
    const locale = lang === "en" ? "en-US" : "vi-VN";
    return date.toLocaleDateString(locale, { month: "numeric", day: "numeric" });
  } catch {
    return dateString;
  }
}

function getTypeIcon(type: string): { icon: string; color: string; bg: string } {
  switch (type) {
    case "success":
      return {
        icon: "check_circle",
        color: "text-secondary",
        bg: "bg-secondary-container/25",
      };
    case "warning":
      return {
        icon: "warning",
        color: "text-tertiary",
        bg: "bg-tertiary-fixed/40",
      };
    case "error":
      return {
        icon: "error",
        color: "text-error",
        bg: "bg-error-container/45",
      };
    default:
      return {
        icon: "info",
        color: "text-primary",
        bg: "bg-primary/10",
      };
  }
}

export function NotificationPopover() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const loadNotifications = useCallback(async () => {
    try {
      const data = await fetchNotifications(30);
      setNotifications(data.items || []);
      setUnreadCount(data.unread_count || 0);
    } catch {
      // Background fetch failure should remain non-blocking
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadNotifications();
    }, 0);
    const interval = setInterval(loadNotifications, 25000);
    return () => {
      clearTimeout(timer);
      clearInterval(interval);
    };
  }, [loadNotifications]);

  const handleNotificationClick = async (notif: NotificationItem) => {
    if (!notif.is_read) {
      try {
        await markNotificationRead(notif.id);
        setNotifications((prev) =>
          prev.map((n) => (n.id === notif.id ? { ...n, is_read: true } : n))
        );
        setUnreadCount((prev) => Math.max(0, prev - 1));
      } catch {
        // Non-blocking
      }
    }
    setOpen(false);
    if (notif.link) {
      router.push(notif.link);
    }
  };

  const handleMarkAllRead = async () => {
    setLoading(true);
    try {
      await markAllNotificationsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadCount(0);
    } catch {
      message.error(t("common.error_occurred", "Đã có lỗi xảy ra, vui lòng thử lại."));
    } finally {
      setLoading(false);
    }
  };

  const content = (
    <div className="w-[330px] sm:w-[376px] max-h-[480px] flex flex-col text-on-surface bg-surface-container-lowest">
      {/* Popover Header */}
      <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-outline-variant/20 bg-surface-container-low">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-xs sm:text-sm text-on-surface">
            {t("notifications.title", "Thông báo")}
          </span>
          {unreadCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-primary text-on-primary">
              {unreadCount}
            </span>
          )}
        </div>
        {unreadCount > 0 && (
          <button
            type="button"
            onClick={handleMarkAllRead}
            disabled={loading}
            className="text-[11px] text-primary hover:underline font-medium transition-colors cursor-pointer disabled:opacity-50"
          >
            {t("notifications.mark_all_read", "Đã đọc tất cả")}
          </button>
        )}
      </div>

      {/* Notifications List */}
      <div className="overflow-y-auto max-h-[380px] divide-y divide-outline-variant/20">
        {notifications.length > 0 ? (
          notifications.map((notif) => {
            const { icon, color, bg } = getTypeIcon(notif.type);
            return (
              <div
                key={notif.id}
                onClick={() => handleNotificationClick(notif)}
                className={`flex items-start gap-3 p-3 transition-colors cursor-pointer ${
                  notif.is_read
                    ? "hover:bg-surface-container-high"
                    : "bg-primary/5 hover:bg-primary/10"
                }`}
              >
                <div className={`p-2 rounded-lg ${bg} shrink-0 mt-0.5`}>
                  <span className={`material-symbols-outlined text-[18px] ${color}`}>
                    {icon}
                  </span>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`text-xs truncate ${
                        notif.is_read
                          ? "text-on-surface font-semibold"
                          : "text-on-surface font-bold"
                      }`}
                    >
                      {notif.title}
                    </span>
                    {!notif.is_read && (
                      <span className="h-2 w-2 rounded-full bg-primary shrink-0"></span>
                    )}
                  </div>
                  <p className="text-[11px] text-on-surface-variant line-clamp-2 mt-0.5 font-normal leading-relaxed">
                    {notif.message}
                  </p>
                  <span className="text-[10px] text-outline font-code-sm mt-1 block">
                    {formatRelativeTime(notif.created_at, t, i18n.language)}
                  </span>
                </div>
              </div>
            );
          })
        ) : (
          <div className="py-8 text-center text-on-surface-variant flex flex-col items-center">
            <span className="material-symbols-outlined text-outline text-[32px] mb-1">
              notifications_none
            </span>
            <span className="text-xs">
              {t("notifications.empty", "Không có thông báo mới")}
            </span>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <Popover
      content={content}
      trigger="click"
      open={open}
      onOpenChange={setOpen}
      placement="bottomRight"
      classNames={{ root: "notifications-popover" }}
      styles={{ container: { padding: 0, borderRadius: 12, overflow: "hidden" } }}
    >
      <button
        type="button"
        className="relative p-1.5 rounded-lg text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface transition-colors cursor-pointer"
        title={t("topbar.notifications_tooltip", "Thông báo hệ thống")}
        aria-label={t("topbar.notifications_tooltip", "Thông báo hệ thống")}
      >
        <span className="material-symbols-outlined text-[20px]">notifications</span>
        {unreadCount > 0 && (
          <span className="absolute top-1 right-1 flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-primary"></span>
          </span>
        )}
      </button>
    </Popover>
  );
}
