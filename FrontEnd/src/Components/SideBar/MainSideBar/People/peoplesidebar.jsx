import { useState } from "react";
import { MessageCircle, ShieldCheck } from "lucide-react";
import SubSidebarAurora from "../../Common/SubSidebarAurora";
import "./peoplesidebar.css";

const PeopleSidebar = ({
  activeItem: propActiveItem,
  onNavigate,
  currentUser,
  rolePermissions,
}) => {
  const [internalActiveItem, setInternalActiveItem] = useState("Members");
  const [teamExpanded, setTeamExpanded] = useState(true);

  const activeItem = propActiveItem || internalActiveItem;
  const effectiveRole =
    rolePermissions?.current_role || currentUser?.role || "user";

  const handleNavigate = (item) => {
    setInternalActiveItem(item);
    if (onNavigate) {
      onNavigate(item);
    }
  };

  return (
    <aside className="people-sidebar">
      <PeopleSidebar.Header title="People" />

      <PeopleSidebar.Content>
        <PeopleSidebar.TeamSection
          expanded={teamExpanded}
          onToggle={() => setTeamExpanded(!teamExpanded)}
          onNavigate={handleNavigate}
          activeItem={activeItem}
          canUseTeamLeadsChat={effectiveRole === "team_lead"}
        />
      </PeopleSidebar.Content>

      <SubSidebarAurora />
    </aside>
  );
};

/* -----------------------------------
   Header Component
----------------------------------- */

PeopleSidebar.Header = ({ title }) => {
  return (
    <div className="people-sidebar__header">
      {title}
    </div>
  );
};

/* -----------------------------------
   Content Component
----------------------------------- */

PeopleSidebar.Content = ({ children }) => {
  return (
    <div className="people-sidebar__content">
      {children}
    </div>
  );
};

/* -----------------------------------
   Team Section
----------------------------------- */

PeopleSidebar.TeamSection = ({
  expanded,
  onToggle,
  onNavigate,
  activeItem,
  canUseTeamLeadsChat,
}) => {
  return (
    <div className="people-sidebar__team">
      <button
        className="people-sidebar__team-header"
        onClick={onToggle}
        aria-expanded={expanded}
      >
        <span
          className={`people-sidebar__arrow ${
            expanded ? "people-sidebar__arrow--expanded" : ""
          }`}
        />

        <span className="people-sidebar__team-title">
          Team
        </span>
      </button>

      {expanded && (
        <div className="people-sidebar__team-content">
          <button
            className={`people-sidebar__sub-item ${
              activeItem === "Members"
                ? "people-sidebar__sub-item--active"
                : ""
            }`}
            onClick={() => onNavigate("Members")}
          >
            Members
          </button>

          <button
            className={`people-sidebar__sub-item ${
              activeItem === "Teams"
                ? "people-sidebar__sub-item--active"
                : ""
            }`}
            onClick={() => onNavigate("Teams")}
          >
            Teams & Squads
          </button>
          <button
            className={`people-sidebar__sub-item people-sidebar__chat-item ${
              activeItem === "Team Chat"
                ? "people-sidebar__sub-item--active"
                : ""
            }`}
            onClick={() => onNavigate("Team Chat")}
          >
            <MessageCircle size={14} />
            Team Chat
          </button>
          {canUseTeamLeadsChat && (
            <button
              className={`people-sidebar__sub-item people-sidebar__chat-item ${
                activeItem === "Team Leads Chat"
                  ? "people-sidebar__sub-item--active"
                  : ""
              }`}
              onClick={() => onNavigate("Team Leads Chat")}
            >
              <ShieldCheck size={14} />
              Team Leads Chat
            </button>
          )}
          <button
            className={`people-sidebar__sub-item ${
              activeItem === "Invitations"
                ? "people-sidebar__sub-item--active"
                : ""
            }`}
            onClick={() => onNavigate("Invitations")}
          >
            Invitations
          </button>
        </div>
      )}
    </div>
  );
};
export default PeopleSidebar;