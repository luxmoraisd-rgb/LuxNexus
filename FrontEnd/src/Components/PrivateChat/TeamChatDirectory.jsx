import { useCallback, useEffect, useState } from "react";
import { Loader2, MessageCircle, Users } from "lucide-react";
import chatApi from "./chatApi";
import { openPrivateChat } from "./chatEvents";
import "./ChatWindowHost.css";

const TeamChatDirectory = () => {
  const [teams, setTeams] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadTeams = useCallback(async () => {
    try {
      const response = await chatApi.getTeams();
      setTeams(response.teams || []);
      setError("");
    } catch (requestError) {
      setError(
        requestError.response?.data?.detail ||
          "Unable to load your team conversations.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const initialLoad = window.setTimeout(() => loadTeams(), 0);
    const timer = window.setInterval(() => loadTeams(), 6000);
    return () => {
      window.clearTimeout(initialLoad);
      window.clearInterval(timer);
    };
  }, [loadTeams]);

  return (
    <section className="nexus-chat-hub">
      <header className="nexus-chat-hub__header">
        <div>
          <span className="nexus-chat-hub__eyebrow">PEOPLE · TEAM</span>
          <h1>Team Chat</h1>
          <p>Private conversations for teams you belong to.</p>
        </div>
        <span className="nexus-chat-hub__security">Membership protected</span>
      </header>

      {error && <div className="nexus-chat-hub__error" role="alert">{error}</div>}
      {loading ? (
        <div className="nexus-chat-hub__state">
          <Loader2 className="nexus-chat-spin" size={22} />
          <span>Loading your teams…</span>
        </div>
      ) : teams.length ? (
        <div className="nexus-chat-hub__grid">
          {teams.map((team) => (
            <article className="nexus-chat-hub__card" key={team.id}>
              <div className="nexus-chat-hub__team-icon"><Users size={19} /></div>
              <div className="nexus-chat-hub__team-copy">
                <h2>{team.name}</h2>
                <span>{team.members?.length || 0} members</span>
              </div>
              {team.unread_count > 0 && (
                <span className="nexus-chat-hub__unread" aria-label={`${team.unread_count} unread messages`}>
                  {team.unread_count}
                </span>
              )}
              <button
                type="button"
                className="nexus-chat-hub__open"
                onClick={() => openPrivateChat({ type: "team", teamId: team.id })}
              >
                <MessageCircle size={16} />
                Open chat
              </button>
            </article>
          ))}
        </div>
      ) : !error ? (
        <div className="nexus-chat-hub__state">
          <Users size={25} />
          <strong>No team chats available</strong>
          <span>You’ll see a chat here when you’re assigned to a team.</span>
        </div>
      ) : null}
    </section>
  );
};

export default TeamChatDirectory;
