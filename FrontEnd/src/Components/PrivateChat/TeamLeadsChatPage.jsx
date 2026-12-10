import { useCallback, useEffect, useState } from "react";
import { Loader2, MessageCircle, ShieldCheck, Users } from "lucide-react";
import chatApi from "./chatApi";
import { openPrivateChat } from "./chatEvents";
import "./ChatWindowHost.css";

const TeamLeadsChatPage = () => {
  const [conversation, setConversation] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadConversation = useCallback(async () => {
    try {
      const response = await chatApi.getTeamLeads();
      setConversation(response.conversation);
      setError("");
    } catch (requestError) {
      setConversation(null);
      setError(
        requestError.response?.data?.detail ||
          "You are not authorized to access this channel.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const initialLoad = window.setTimeout(() => loadConversation(), 0);
    const timer = window.setInterval(() => loadConversation(), 6000);
    return () => {
      window.clearTimeout(initialLoad);
      window.clearInterval(timer);
    };
  }, [loadConversation]);

  return (
    <section className="nexus-chat-hub">
      <header className="nexus-chat-hub__header">
        <div>
          <span className="nexus-chat-hub__eyebrow">PEOPLE · LEADERSHIP</span>
          <h1>Team Leads Chat</h1>
          <p>A private channel for approved project Team Leads.</p>
        </div>
        <span className="nexus-chat-hub__security"><ShieldCheck size={14} /> Role protected</span>
      </header>

      {loading ? (
        <div className="nexus-chat-hub__state">
          <Loader2 className="nexus-chat-spin" size={22} />
          <span>Checking channel access…</span>
        </div>
      ) : error ? (
        <div className="nexus-chat-hub__error" role="alert">{error}</div>
      ) : (
        <article className="nexus-chat-hub__card nexus-chat-hub__lead-card">
          <div className="nexus-chat-hub__team-icon"><ShieldCheck size={19} /></div>
          <div className="nexus-chat-hub__team-copy">
            <h2>{conversation?.title || "Project Team Leads"}</h2>
            <span><Users size={13} /> {conversation?.members?.length || 0} authorized leads</span>
          </div>
          {conversation?.unread_count > 0 && (
            <span className="nexus-chat-hub__unread">
              {conversation.unread_count}
            </span>
          )}
          <button
            type="button"
            className="nexus-chat-hub__open"
            onClick={() => openPrivateChat({ type: "team_leads" })}
          >
            <MessageCircle size={16} />
            Open channel
          </button>
        </article>
      )}
    </section>
  );
};

export default TeamLeadsChatPage;
