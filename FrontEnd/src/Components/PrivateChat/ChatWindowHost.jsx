import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDownToLine,
  Check,
  CheckCheck,
  ChevronDown,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  MessageCircle,
  Minimize2,
  Paperclip,
  Send,
  ShieldCheck,
  X,
} from "lucide-react";
import chatApi from "./chatApi";
import { OPEN_PRIVATE_CHAT_EVENT } from "./chatEvents";
import "./ChatWindowHost.css";

const WINDOW_WIDTH = 390;
const WINDOW_HEIGHT = 530;
const MAX_UPLOAD_COUNT = 10;
const MAX_FILE_SIZE = 25 * 1024 * 1024;
const MAX_TOTAL_FILE_SIZE = 100 * 1024 * 1024;

const getChannelKey = (channel) => {
  if (channel.type === "direct") return `direct:${channel.memberId}`;
  if (channel.type === "team") return `team:${channel.teamId}`;
  if (channel.type === "team_leads") return "team_leads";
  return "";
};

const getInitialPosition = (index, width = WINDOW_WIDTH) => ({
  x: Math.max(8, Math.min(window.innerWidth - width - 18, window.innerWidth - width - 28 - index * 30)),
  y: Math.min(110 + index * 28, Math.max(12, window.innerHeight - 180)),
});

const clampPosition = (position, dimensions) => ({
  x: Math.min(Math.max(8, position.x), Math.max(8, window.innerWidth - dimensions.width - 8)),
  y: Math.min(Math.max(72, position.y), Math.max(72, window.innerHeight - dimensions.height - 8)),
});

const getErrorMessage = (error) =>
  error.response?.data?.detail ||
  error.response?.data?.content ||
  error.response?.data?.files ||
  "Chat request failed. Check your connection and try again.";

const MessageText = ({ content }) => (
  <span className="nexus-chat-message__text">
    {String(content || "").split(/(https?:\/\/[^\s]+)/g).map((part, index) =>
      /^https?:\/\//i.test(part) ? (
        <a
          href={part}
          key={`${part}-${index}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          {part}
        </a>
      ) : (
        <span key={index}>{part}</span>
      ),
    )}
  </span>
);

const AttachmentPreview = ({ attachment }) => {
  const [previewUrl, setPreviewUrl] = useState("");
  const [downloadError, setDownloadError] = useState("");
  const isImage = attachment.content_type?.startsWith("image/");

  useEffect(() => {
    if (!isImage) return undefined;
    let active = true;
    let objectUrl = "";
    chatApi.getAttachment(attachment.id)
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setPreviewUrl(objectUrl);
      })
      .catch(() => {
        if (active) setDownloadError("Preview unavailable");
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [attachment.id, isImage]);

  const download = async () => {
    try {
      const blob = await chatApi.getAttachment(attachment.id);
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = attachment.filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      setDownloadError("");
    } catch (error) {
      setDownloadError(getErrorMessage(error));
    }
  };

  return (
    <div className="nexus-chat-attachment">
      {isImage && previewUrl ? (
        <a href={previewUrl} target="_blank" rel="noopener noreferrer">
          <img src={previewUrl} alt={attachment.filename} />
        </a>
      ) : (
        <button type="button" onClick={download} className="nexus-chat-attachment__download">
          <ImageIcon size={16} />
          <span>{attachment.filename}</span>
          <ArrowDownToLine size={15} />
        </button>
      )}
      {downloadError && <small role="alert">{downloadError}</small>}
    </div>
  );
};

const FloatingChatWindow = ({
  item,
  currentUser,
  zIndex,
  onClose,
  onFocus,
}) => {
  const channel = item.channel;
  const windowRef = useRef(null);
  const messageListRef = useRef(null);
  const dragRef = useRef(null);
  const latestTimestampRef = useRef("");
  const minimizedRef = useRef(false);
  const [conversation, setConversation] = useState(null);
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const [pendingFiles, setPendingFiles] = useState([]);
  const [mentions, setMentions] = useState([]);
  const [mentionQuery, setMentionQuery] = useState(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState("");
  const [minimized, setMinimized] = useState(false);
  const [maximized, setMaximized] = useState(false);
  const [dimensions, setDimensions] = useState(() => ({
    width: Math.min(WINDOW_WIDTH, Math.max(280, window.innerWidth - 16)),
    height: Math.min(WINDOW_HEIGHT, Math.max(360, window.innerHeight - 100)),
  }));
  const [position, setPosition] = useState(() => getInitialPosition(
    item.index,
    Math.min(WINDOW_WIDTH, Math.max(280, window.innerWidth - 16)),
  ));
  const [restoreGeometry, setRestoreGeometry] = useState(null);

  useEffect(() => {
    minimizedRef.current = minimized;
  }, [minimized]);

  const scrollToBottom = useCallback(() => {
    if (messageListRef.current) {
      messageListRef.current.scrollTop = messageListRef.current.scrollHeight;
    }
  }, []);

  useEffect(() => {
    let active = true;

    const refresh = async (initial = false) => {
      try {
        const params = !initial && latestTimestampRef.current
          ? { after: latestTimestampRef.current }
          : {};
        const response = await chatApi.getMessages(channel, params);
        if (!active) return;
        setConversation(response.conversation);
        setHasMore(response.has_more);
        if (initial) {
          setMessages(response.messages || []);
          latestTimestampRef.current =
            response.messages?.at(-1)?.created_at || "";
        } else if (response.messages?.length) {
          setMessages((existing) => {
            const existingIds = new Set(existing.map((message) => message.id));
            const fresh = response.messages.filter(
              (message) => !existingIds.has(message.id),
            );
            return fresh.length ? [...existing, ...fresh] : existing;
          });
          latestTimestampRef.current =
            response.messages.at(-1)?.created_at || latestTimestampRef.current;
        }
        setUnreadCount(response.unread_count || 0);
        setError("");

        if (!minimizedRef.current && response.unread_count > 0) {
          const readResponse = await chatApi.markRead(channel);
          if (active) setUnreadCount(readResponse.unread_count || 0);
        }
      } catch (requestError) {
        if (active) setError(getErrorMessage(requestError));
      } finally {
        if (active && initial) setLoading(false);
      }
    };

    refresh(true);
    const timer = window.setInterval(() => refresh(false), 2500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [channel]);

  useEffect(() => {
    if (!minimized) scrollToBottom();
  }, [messages, minimized, scrollToBottom]);

  useEffect(() => {
    if (minimized || maximized || !windowRef.current) return undefined;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width < 10 || height < 10) return;
      const next = {
        width: Math.min(width, window.innerWidth - 16),
        height: Math.min(height, window.innerHeight - 80),
      };
      setDimensions((current) =>
        Math.abs(current.width - next.width) > 2 ||
        Math.abs(current.height - next.height) > 2
          ? next
          : current,
      );
      setPosition((current) => clampPosition(current, next));
    });
    observer.observe(windowRef.current);
    return () => observer.disconnect();
  }, [maximized, minimized]);

  useEffect(() => {
    const onResize = () => {
      setDimensions((current) => ({
        width: Math.min(current.width, Math.max(280, window.innerWidth - 16)),
        height: Math.min(current.height, Math.max(360, window.innerHeight - 80)),
      }));
      if (maximized) {
        setPosition({ x: 8, y: 72 });
      } else {
        setPosition((current) => clampPosition(current, dimensions));
      }
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [dimensions, maximized]);

  useEffect(() => {
    const move = (event) => {
      if (!dragRef.current) return;
      const next = {
        x: dragRef.current.x + event.clientX - dragRef.current.pointerX,
        y: dragRef.current.y + event.clientY - dragRef.current.pointerY,
      };
      setPosition(clampPosition(next, dimensions));
    };
    const stop = () => {
      dragRef.current = null;
      document.body.classList.remove("nexus-chat-dragging");
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", stop);
    document.addEventListener("pointercancel", stop);
    return () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", stop);
      document.removeEventListener("pointercancel", stop);
      document.body.classList.remove("nexus-chat-dragging");
    };
  }, [dimensions]);

  const startDrag = (event) => {
    if (maximized || event.target.closest("button")) return;
    event.preventDefault();
    dragRef.current = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      x: position.x,
      y: position.y,
    };
    document.body.classList.add("nexus-chat-dragging");
    onFocus();
  };

  const toggleMaximize = () => {
    if (maximized) {
      if (restoreGeometry) {
        setPosition(restoreGeometry.position);
        setDimensions(restoreGeometry.dimensions);
      }
      setMaximized(false);
      return;
    }
    setRestoreGeometry({ position, dimensions });
    setPosition({ x: 8, y: 72 });
    setDimensions({
      width: Math.max(280, window.innerWidth - 16),
      height: Math.max(360, window.innerHeight - 84),
    });
    setMaximized(true);
    setMinimized(false);
  };

  const loadOlderMessages = async () => {
    const firstMessage = messages[0];
    if (!firstMessage || loadingOlder) return;
    setLoadingOlder(true);
    const list = messageListRef.current;
    const oldHeight = list?.scrollHeight || 0;
    try {
      const response = await chatApi.getMessages(channel, {
        before: firstMessage.created_at,
      });
      setMessages((existing) => {
        const existingIds = new Set(existing.map((message) => message.id));
        return [
          ...response.messages.filter((message) => !existingIds.has(message.id)),
          ...existing,
        ];
      });
      setHasMore(response.has_more);
      requestAnimationFrame(() => {
        if (list) list.scrollTop = list.scrollHeight - oldHeight;
      });
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setLoadingOlder(false);
    }
  };

  const handleDraftChange = (event) => {
    const value = event.target.value;
    setDraft(value);
    if (channel.type === "direct") {
      setMentionQuery(null);
      return;
    }
    const match = value.match(/(?:^|\s)@([\w.-]*)$/);
    setMentionQuery(match ? match[1].toLowerCase() : null);
  };

  const insertMention = (member) => {
    const match = draft.match(/(?:^|\s)@([\w.-]*)$/);
    const start = match ? draft.length - match[0].length : draft.length;
    const leadingSpace = match?.[0].startsWith(" ") ? " " : "";
    const mentionText = `@${member.name.replace(/\s+/g, ".")} `;
    setDraft(`${draft.slice(0, start)}${leadingSpace}${mentionText}`);
    setMentions((existing) =>
      existing.includes(member.id) ? existing : [...existing, member.id],
    );
    setMentionQuery(null);
  };

  const selectFiles = (event) => {
    const selected = [...event.target.files];
    event.target.value = "";
    const combined = [...pendingFiles, ...selected];
    if (combined.length > MAX_UPLOAD_COUNT) {
      setError("A message can include up to 10 attachments.");
      return;
    }
    if (combined.some((file) => file.size > MAX_FILE_SIZE)) {
      setError("Each attachment must be 25 MB or smaller.");
      return;
    }
    if (combined.reduce((total, file) => total + file.size, 0) > MAX_TOTAL_FILE_SIZE) {
      setError("The combined attachments must be 100 MB or smaller.");
      return;
    }
    setPendingFiles(combined);
    setError("");
  };

  const sendMessage = async (event) => {
    event.preventDefault();
    const content = draft.trim();
    if ((!content && !pendingFiles.length) || sending) return;
    setSending(true);
    setError("");
    try {
      const response = await chatApi.sendMessage(channel, {
        content,
        files: pendingFiles,
        mentions,
      });
      setMessages((existing) => [...existing, response.message]);
      latestTimestampRef.current = response.message.created_at;
      setDraft("");
      setPendingFiles([]);
      setMentions([]);
      setMentionQuery(null);
      setUnreadCount(0);
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setSending(false);
    }
  };

  const members = conversation?.members || [];
  const mentionMatches = mentionQuery === null
    ? []
    : members
      .filter((member) =>
        `${member.name} ${member.email}`.toLowerCase().includes(mentionQuery),
      )
      .slice(0, 6);
  const title =
    conversation?.title ||
    (channel.type === "team" ? "Team chat" :
      channel.type === "team_leads" ? "Project Team Leads" : item.title || "Direct message");
  const style = {
    left: `${position.x}px`,
    top: `${position.y}px`,
    width: `${dimensions.width}px`,
    height: minimized ? "54px" : `${dimensions.height}px`,
    zIndex,
    resize: minimized || maximized ? "none" : "both",
  };

  return (
    <section
      ref={windowRef}
      className={`nexus-chat-window${minimized ? " is-minimized" : ""}${maximized ? " is-maximized" : ""}`}
      style={style}
      onPointerDown={onFocus}
      aria-label={`${title} chat window`}
    >
      <header className="nexus-chat-window__header" onPointerDown={startDrag}>
        <div className="nexus-chat-window__identity">
          <span className="nexus-chat-window__avatar">
            {channel.type === "team_leads" ? <ShieldCheck size={17} /> : <MessageCircle size={17} />}
          </span>
          <div className="nexus-chat-window__heading">
            <strong>{title}</strong>
            <span>{channel.type === "direct" ? "Private message" : `${members.length} authorized members`}</span>
          </div>
          {unreadCount > 0 && (
            <span className="nexus-chat-window__unread">{unreadCount}</span>
          )}
        </div>
        <div className="nexus-chat-window__controls">
          <button type="button" title={minimized ? "Restore chat" : "Minimize"} aria-label={minimized ? "Restore chat" : "Minimize"} onClick={() => setMinimized((value) => !value)}>
            <ChevronDown size={16} />
          </button>
          <button type="button" title={maximized ? "Restore size" : "Maximize"} aria-label={maximized ? "Restore size" : "Maximize"} onClick={toggleMaximize}>
            {maximized ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
          <button type="button" title="Close chat" aria-label="Close chat" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
      </header>

      {!minimized && (
        <>
          <div className="nexus-chat-window__privacy">
            <ShieldCheck size={13} />
            <span>{channel.type === "direct" ? "Only you and this member can see messages" : "Conversation membership is verified by Nexus"}</span>
          </div>
          <div className="nexus-chat-window__messages" ref={messageListRef} role="log" aria-live="polite">
            {hasMore && (
              <button
                type="button"
                className="nexus-chat-window__older"
                onClick={loadOlderMessages}
                disabled={loadingOlder}
              >
                {loadingOlder ? <Loader2 className="nexus-chat-spin" size={14} /> : "Load earlier messages"}
              </button>
            )}
            {loading ? (
              <div className="nexus-chat-window__state"><Loader2 className="nexus-chat-spin" size={20} />Loading conversation…</div>
            ) : messages.length ? (
              messages.map((message) => {
                const isOwnMessage = String(message.sender.id) === String(currentUser?.id);
                const otherMembers = (conversation?.members || [])
                  .filter((member) => member.id !== message.sender.id)
                  .map((member) => member.id);
                const isRead = otherMembers.length > 0 &&
                  otherMembers.every((memberId) => message.read_by?.includes(memberId));
                return (
                  <article
                    className={`nexus-chat-message${isOwnMessage ? " is-own" : ""}`}
                    key={message.id}
                  >
                    <div className="nexus-chat-message__meta">
                      <strong>{isOwnMessage ? "You" : message.sender.name}</strong>
                      <time dateTime={message.created_at}>
                        {new Date(message.created_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                      </time>
                    </div>
                    {message.content && <MessageText content={message.content} />}
                    {message.attachments?.length > 0 && (
                      <div className="nexus-chat-message__attachments">
                        {message.attachments.map((attachment) => (
                          <AttachmentPreview attachment={attachment} key={attachment.id} />
                        ))}
                      </div>
                    )}
                    {isOwnMessage && (
                      <span className="nexus-chat-message__read" title={isRead ? "Read by everyone" : "Sent"}>
                        {isRead ? <CheckCheck size={12} /> : <Check size={12} />}
                        {isRead ? "Read" : "Sent"}
                      </span>
                    )}
                  </article>
                );
              })
            ) : (
              <div className="nexus-chat-window__state">
                <MessageCircle size={22} />
                <strong>Start the conversation</strong>
                <span>Your messages will appear here.</span>
              </div>
            )}
          </div>

          {error && <div className="nexus-chat-window__error" role="alert">{error}</div>}
          {pendingFiles.length > 0 && (
            <div className="nexus-chat-window__pending-files">
              {pendingFiles.map((file, index) => (
                <span key={`${file.name}-${index}`}>
                  <Paperclip size={13} /> {file.name}
                  <button
                    type="button"
                    aria-label={`Remove ${file.name}`}
                    onClick={() => setPendingFiles((existing) => existing.filter((_, fileIndex) => fileIndex !== index))}
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}

          <form className="nexus-chat-window__composer" onSubmit={sendMessage}>
            {mentionMatches.length > 0 && (
              <div className="nexus-chat-window__mentions" role="listbox" aria-label="Mention a member">
                {mentionMatches.map((member) => (
                  <button
                    type="button"
                    role="option"
                    aria-selected="false"
                    key={member.id}
                    onClick={() => insertMention(member)}
                  >
                    <span>{member.name}</span>
                    <small>{member.role === "team_lead" ? "Team Lead" : member.email}</small>
                  </button>
                ))}
              </div>
            )}
            <textarea
              value={draft}
              onChange={handleDraftChange}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  sendMessage(event);
                }
              }}
              placeholder="Write a message…"
              aria-label="Write a message"
              maxLength={5000}
              rows={2}
            />
            <div className="nexus-chat-window__composer-actions">
              <label className="nexus-chat-window__file-button" title="Attach files">
                <Paperclip size={17} />
                <input type="file" multiple onChange={selectFiles} />
              </label>
              <span className="nexus-chat-window__hint">
                {channel.type !== "direct" && <><span>@ mention</span><span className="nexus-chat-window__separator">·</span></>}
                Enter to send
              </span>
              <button
                type="submit"
                className="nexus-chat-window__send"
                aria-label="Send message"
                disabled={sending || (!draft.trim() && !pendingFiles.length)}
              >
                {sending ? <Loader2 className="nexus-chat-spin" size={16} /> : <Send size={16} />}
              </button>
            </div>
          </form>
        </>
      )}
    </section>
  );
};

const ChatWindowHost = ({ currentUser }) => {
  const [windows, setWindows] = useState([]);
  const zIndexRef = useRef(1501);

  useEffect(() => {
    const openWindow = (event) => {
      const channel = event.detail || {};
      const key = getChannelKey(channel);
      if (!key) return;
      setWindows((existing) => {
        const found = existing.some((item) => item.key === key);
        if (found) {
          zIndexRef.current += 1;
          return existing.map((item) =>
            item.key === key ? { ...item, zIndex: zIndexRef.current } : item,
          );
        }
        const index = existing.length;
        return [
          ...existing,
          {
            key,
            channel,
            index,
            zIndex: ++zIndexRef.current,
          },
        ];
      });
    };
    window.addEventListener(OPEN_PRIVATE_CHAT_EVENT, openWindow);
    return () => window.removeEventListener(OPEN_PRIVATE_CHAT_EVENT, openWindow);
  }, []);

  const focusWindow = useCallback((key) => {
    zIndexRef.current += 1;
    setWindows((existing) =>
      existing.map((item) =>
        item.key === key ? { ...item, zIndex: zIndexRef.current } : item,
      ),
    );
  }, []);

  return (
    <div className="nexus-chat-host" aria-live="polite">
      {windows.map((item) => (
        <FloatingChatWindow
          key={item.key}
          item={item}
          currentUser={currentUser}
          zIndex={item.zIndex}
          onFocus={() => focusWindow(item.key)}
          onClose={() => setWindows((existing) => existing.filter((entry) => entry.key !== item.key))}
        />
      ))}
    </div>
  );
};

export default ChatWindowHost;
