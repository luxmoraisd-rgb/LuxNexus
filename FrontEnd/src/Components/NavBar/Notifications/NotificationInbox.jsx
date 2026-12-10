import { useEffect, useRef, useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  Bell,
  Check,
  CheckCheck,
  ExternalLink,
  Sparkles,
  X,
  MessageSquare,
  AtSign,
  CheckSquare,
  Layers,
  Clock,
} from "lucide-react";
import { inboxApi } from "../../SideBar/SubSideBar/Inbox/inboxApi";
import "./NotificationInbox.css";

const STORAGE_KEYS = {
  READ_IDS: "nexus_read_notification_ids",
};

const NotificationInbox = ({ theme = "dark" }) => {
  const navigate = useNavigate();
  const [isOpen, setIsOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [readIds, setReadIds] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.READ_IDS);
      return saved ? new Set(JSON.parse(saved)) : new Set();
    } catch {
      return new Set();
    }
  });

  const containerRef = useRef(null);
  const knownNotificationIdsRef = useRef(null);

  // Load unread notifications from the inbox API.
  const loadNotifications = async ({ notifyNew = false } = {}) => {
    try {
      const data = await inboxApi.getAll();
      const currentNotifications = Array.isArray(data) ? data : [];
      setNotifications(currentNotifications);

      const knownIds = knownNotificationIdsRef.current;
      if (knownIds === null) {
        knownNotificationIdsRef.current = new Set(
          currentNotifications.map((item) => item.id)
        );
        return;
      }

      const newNotifications = currentNotifications.filter(
        (item) => item.id && !knownIds.has(item.id)
      );
      currentNotifications.forEach((item) => knownIds.add(item.id));

      if (
        notifyNew &&
        typeof window !== "undefined" &&
        "Notification" in window &&
        window.Notification.permission === "granted"
      ) {
        newNotifications.forEach((item) => {
          if (item.isSent || item.unread === false) return;

          try {
            const browserNotification = new window.Notification(
              item.title || "New Nexus notification",
              {
                body: [item.author, item.snippet].filter(Boolean).join(": "),
                tag: `nexus-notification-${item.id}`,
              }
            );
            browserNotification.onclick = () => {
              window.focus();
              navigate("/work/inbox");
              browserNotification.close();
            };
          } catch (err) {
            console.warn("Unable to display a browser notification:", err);
          }
        });
      }
    } catch (err) {
      console.warn("Unable to fetch notifications from inbox API:", err);
      setNotifications([]);
    }
  };

  useEffect(() => {
    loadNotifications();

    const handleSync = () => {
      loadNotifications({ notifyNew: true });
    };

    const pollId = window.setInterval(
      () => loadNotifications({ notifyNew: true }),
      30_000
    );
    window.addEventListener("nexus:notifications-changed", handleSync);
    window.addEventListener("focus", handleSync);
    return () => {
      window.clearInterval(pollId);
      window.removeEventListener("nexus:notifications-changed", handleSync);
      window.removeEventListener("focus", handleSync);
    };
  }, []);

  // Filter unread notifications only
  const unreadNotifications = useMemo(() => {
    return notifications.filter(
      (n) => n.unread && !n.archived && !n.deleted && !readIds.has(n.id)
    );
  }, [notifications, readIds]);

  const unreadCount = unreadNotifications.length;

  // Handle outside click & Esc key
  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (!containerRef.current?.contains(e.target)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener("pointerdown", handleOutsideClick);
      document.addEventListener("keydown", handleKeyDown);
    }
    return () => {
      document.removeEventListener("pointerdown", handleOutsideClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  // Mark single notification as read
  const handleMarkAsRead = async (id, e) => {
    if (e) e.stopPropagation();

    const nextReadIds = new Set(readIds);
    nextReadIds.add(id);
    setReadIds(nextReadIds);

    try {
      localStorage.setItem(STORAGE_KEYS.READ_IDS, JSON.stringify([...nextReadIds]));
    } catch {}

    setNotifications((prev) =>
      prev.map((item) => (item.id === id ? { ...item, unread: false } : item))
    );

    window.dispatchEvent(
      new CustomEvent("nexus:notifications-changed", { detail: { id, unread: false } })
    );

    try {
      await inboxApi.markAsRead(id, false);
    } catch {}
  };

  // Mark all unread notifications as read
  const handleMarkAllAsRead = async () => {
    const allIds = unreadNotifications.map((n) => n.id);
    const nextReadIds = new Set([...readIds, ...allIds]);
    setReadIds(nextReadIds);

    try {
      localStorage.setItem(STORAGE_KEYS.READ_IDS, JSON.stringify([...nextReadIds]));
    } catch {}

    setNotifications((prev) =>
      prev.map((item) => ({ ...item, unread: false }))
    );

    window.dispatchEvent(
      new CustomEvent("nexus:notifications-changed", { detail: { allRead: true } })
    );

    try {
      await inboxApi.markAllAsRead();
    } catch {}
  };

  // Navigate to Inbox
  const handleOpenInbox = (notifId) => {
    if (notifId) {
      handleMarkAsRead(notifId);
    }
    setIsOpen(false);
    navigate("/work/inbox");
  };

  const getNotifIcon = (type) => {
    switch (type) {
      case "mention":
        return <AtSign size={13} />;
      case "task":
        return <CheckSquare size={13} />;
      case "review":
        return <Layers size={13} />;
      default:
        return <MessageSquare size={13} />;
    }
  };

  return (
    <div className="notification-inbox" data-theme={theme} ref={containerRef}>
      {/* Bell Toggle Icon Button with Unread Badge */}
      <button
        type="button"
        className={`notification-toggle ${isOpen ? "active" : ""}`}
        data-theme={theme}
        aria-label={`Notifications (${unreadCount} unread)`}
        title={unreadCount > 0 ? `${unreadCount} unread notification${unreadCount === 1 ? "" : "s"}` : "Notifications"}
        aria-expanded={isOpen}
        onClick={() => setIsOpen((prev) => !prev)}
      >
        <Bell size={18} />
        {unreadCount > 0 && (
          <span className="notification-badge" aria-hidden="true">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {/* Popover Dropdown */}
      {isOpen && (
        <div
          className="notification-dropdown"
          data-theme={theme}
          role="dialog"
          aria-label="Unread notifications"
        >
          <div className="unread-notifications-view">
              {/* Header */}
              <div className="notification-header">
                <div className="notification-header-title-group">
                  <h3>Notifications</h3>
                  {unreadCount > 0 ? (
                    <span className="unread-pill-count">
                      {unreadCount} unread
                    </span>
                  ) : (
                    <span className="unread-pill-count caught-up">
                      0 unread
                    </span>
                  )}
                </div>

                <div className="notification-header-actions">
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      className="notif-header-action-btn"
                      onClick={handleMarkAllAsRead}
                      title="Mark all as read"
                      aria-label="Mark all unread notifications as read"
                    >
                      <CheckCheck size={16} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="notification-close"
                    aria-label="Close notifications"
                    title="Close"
                    onClick={() => setIsOpen(false)}
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>

              {/* Unread Notifications List */}
              <div className="notification-list unread-list">
                {unreadCount > 0 ? (
                  unreadNotifications.map((item) => (
                    <div
                      key={item.id}
                      className="unread-notif-item"
                      onClick={() => handleOpenInbox(item.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          handleOpenInbox(item.id);
                        }
                      }}
                      title="Click to view in Inbox"
                    >
                      {/* Avatar */}
                      <div
                        className="notif-avatar"
                        style={{ background: item.avatarColor || "#6366f1" }}
                      >
                        {item.avatar || item.author?.[0] || "N"}
                        <span className="notif-type-badge">
                          {getNotifIcon(item.type)}
                        </span>
                      </div>

                      {/* Content */}
                      <div className="notif-content">
                        <div className="notif-content-top">
                          <span className="notif-author">{item.author}</span>
                          <span className="notif-time">
                            <Clock size={11} />
                            {item.time || item.date}
                          </span>
                        </div>

                        <div className="notif-title-row">
                          <span className="notif-title">{item.title}</span>
                          <span className="notif-unread-dot" title="Unread" />
                        </div>

                        {item.snippet && (
                          <p className="notif-snippet">{item.snippet}</p>
                        )}

                        {item.tags && item.tags.length > 0 && (
                          <div className="notif-tags-strip">
                            {item.tags.map((tag) => (
                              <span key={tag} className="notif-tag-pill">
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Quick mark as read button */}
                      <button
                        type="button"
                        className="notif-mark-read-btn"
                        onClick={(e) => handleMarkAsRead(item.id, e)}
                        title="Mark as read"
                        aria-label={`Mark "${item.title}" as read`}
                      >
                        <Check size={14} />
                      </button>
                    </div>
                  ))
                ) : (
                  /* Empty state when 0 unread */
                  <div className="notif-empty-state">
                    <div className="notif-empty-icon-wrap">
                      <Sparkles size={26} className="notif-empty-icon" />
                    </div>
                    <h4>All caught up!</h4>
                    <p>You have no unread notifications right now.</p>
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="notification-footer">
                <button
                  type="button"
                  className="notif-footer-inbox-btn"
                  onClick={() => handleOpenInbox()}
                  title="Open full Inbox"
                >
                  <span>Open Inbox</span>
                  <ExternalLink size={13} />
                </button>
              </div>
            </div>
        </div>
      )}
    </div>
  );
};

export default NotificationInbox;
