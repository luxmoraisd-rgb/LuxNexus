import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  Users,
  UserPlus,
  Search,
  Mail,
  MapPin,
  Hash,
  Phone,
  Briefcase,
  Layers,
  Clock,
  CheckCircle,
  LayoutGrid,
  List,
  Plus,
  Trash2,
  Edit,
  X,
  ExternalLink,
  Loader2,
  RefreshCw,
  Code2,
  Palette,
  Bug,
  Database,
  BriefcaseBusiness,
  ChartNoAxesCombined,
  Layers3,
  Rocket,
  ShieldCheck,
  Sparkles,
  MessageCircle,
  ListTodo,
} from "lucide-react";
import peopleApi from "./peopleApi";
import {
  addProjectMember,
  fetchProjectMembers,
  removeProjectMember,
} from "../Projects/projectsApi";
import { openPrivateChat } from "../../../PrivateChat/chatEvents";
import chatApi from "../../../PrivateChat/chatApi";
import TeamChatDirectory from "../../../PrivateChat/TeamChatDirectory";
import TeamLeadsChatPage from "../../../PrivateChat/TeamLeadsChatPage";
import "./people.css";

const PROJECT_ICONS = [
  Layers,
  Code2,
  Palette,
  Bug,
  Database,
  BriefcaseBusiness,
  ChartNoAxesCombined,
  Rocket,
  ShieldCheck,
  Sparkles,
  Layers3,
];

const getAvatarImageSource = (avatar) => {
  if (typeof avatar !== "string") return "";
  const value = avatar.trim();
  return /^(https?:\/\/|data:image\/|blob:|\/)/i.test(value) ? value : "";
};

function MemberAvatar({ member, className, style }) {
  const imageSource = getAvatarImageSource(member.avatar);
  const [failedImageSource, setFailedImageSource] = useState("");

  if (imageSource && failedImageSource !== imageSource) {
    return (
      <img
        className={`${className} member-avatar-image`}
        src={imageSource}
        alt=""
        aria-label={`${member.name} profile`}
        style={style}
        onError={() => setFailedImageSource(imageSource)}
      />
    );
  }

  return (
    <div className={className} style={style}>
      {member.avatar && member.avatar.length <= 2
        ? member.avatar
        : member.name.slice(0, 2).toUpperCase()}
    </div>
  );
}

const getInvitationExpiryLabel = (expiresAt, currentDate) => {
  const expirationDate = new Date(expiresAt);
  if (Number.isNaN(expirationDate.getTime())) return null;

  const expirationDay = Date.UTC(
    expirationDate.getFullYear(),
    expirationDate.getMonth(),
    expirationDate.getDate()
  );
  const today = Date.UTC(
    currentDate.getFullYear(),
    currentDate.getMonth(),
    currentDate.getDate()
  );
  const daysLeft = Math.max(0, Math.round((expirationDay - today) / 86400000) - 1);
  return daysLeft > 0 ? `${daysLeft} days left` : "Expiring soon";
};

const getIdentityValue = (identity) => {
  if (!identity || typeof identity !== "object") return identity || "";
  return (
    identity.id ||
    identity._id ||
    identity.email ||
    identity.username ||
    identity.name ||
    ""
  );
};

const getMembershipError = (error, fallback) => {
  const data = error.response?.data;
  if (typeof data?.detail === "string") return data.detail;
  if (typeof data?.error === "string") return data.error;
  if (data && typeof data === "object") {
    const firstError = Object.values(data)
      .flat()
      .find((value) => typeof value === "string");
    if (firstError) return firstError;
  }
  return fallback;
};

const ScrollableSelect = ({ ariaLabel, options, value, onChange }) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const selectedOption = options.find((option) => option.value === value);

  useEffect(() => {
    if (!isOpen) return undefined;

    menuRef.current
      ?.querySelector('[aria-selected="true"]')
      ?.focus();

    const handlePointerDown = (event) => {
      if (!containerRef.current?.contains(event.target)) setIsOpen(false);
    };

    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [isOpen]);

  const closeMenu = () => {
    setIsOpen(false);
    triggerRef.current?.focus();
  };

  const handleTriggerKeyDown = (event) => {
    if (["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) {
      event.preventDefault();
      setIsOpen(true);
    }
  };

  const handleOptionKeyDown = (event, index) => {
    let nextIndex;
    if (event.key === "ArrowDown") nextIndex = Math.min(index + 1, options.length - 1);
    else if (event.key === "ArrowUp") nextIndex = Math.max(index - 1, 0);
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = options.length - 1;
    else if (event.key === "Escape") {
      event.preventDefault();
      closeMenu();
    }

    if (nextIndex !== undefined) {
      event.preventDefault();
      const optionElements = menuRef.current?.querySelectorAll('[role="option"]');
      optionElements?.[nextIndex]?.focus();
    }
  };

  return (
    <div className="people-scroll-select" ref={containerRef}>
      <button
        type="button"
        className="form-control people-scroll-select-trigger"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((open) => !open)}
        onKeyDown={handleTriggerKeyDown}
        ref={triggerRef}
      >
        <span>{selectedOption?.label || "Select an option"}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {isOpen && (
        <div
          className="people-scroll-select-menu"
          role="listbox"
          aria-label={ariaLabel}
          ref={menuRef}
        >
          {options.map((option, index) => (
            <button
              type="button"
              className="people-scroll-select-option"
              role="option"
              aria-selected={option.value === value}
              key={option.value}
              onClick={() => {
                onChange(option.value);
                closeMenu();
              }}
              onKeyDown={(event) => handleOptionKeyDown(event, index)}
            >
              {option.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export const PeoplePage = ({
  theme = "dark",
  activeTab = "members",
  onTabChange,
  currentUser,
  rolePermissions,
}) => {
  const sanitizeTab = (tab) => (tab === "workspace" ? "members" : tab || "members");
  const [internalTab, setInternalTab] = useState(sanitizeTab(activeTab));
  const currentTab = onTabChange ? sanitizeTab(activeTab) : internalTab;

  const handleTabSwitch = (tab) => {
    if (onTabChange) onTabChange(tab);
    else setInternalTab(tab);
  };

  // Data states
  const [members, setMembers] = useState([]);
  const [teams, setTeams] = useState([]);
  const [invitations, setInvitations] = useState([]);
  const [teamManagement, setTeamManagement] = useState({
    teamId: "",
    members: [],
    availableMembers: [],
    selectedMemberId: "",
    isLoading: false,
    isSaving: false,
    error: "",
  });
  const [stats, setStats] = useState({
    totalMembers: 0,
    activeNow: 0,
    totalTeams: 0,
    pendingInvitations: 0,
  });

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [countdownDate, setCountdownDate] = useState(() => new Date());

  // Filters & display mode
  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [deptFilter, setDeptFilter] = useState("all");
  const [viewMode, setViewMode] = useState("grid"); // 'grid' | 'table'

  // Modals & Drawers
  const [selectedMember, setSelectedMember] = useState(null);
  const [employeeIdDraft, setEmployeeIdDraft] = useState("");
  const [isEditingEmployeeId, setIsEditingEmployeeId] = useState(false);
  const [isSavingEmployeeId, setIsSavingEmployeeId] = useState(false);
  const [employeeIdError, setEmployeeIdError] = useState("");
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [showTeamModal, setShowTeamModal] = useState(false);
  const [toastMessage, setToastMessage] = useState(null);
  const [unreadByMember, setUnreadByMember] = useState({});
  const [completedTasksMember, setCompletedTasksMember] = useState(null);
  const [completedTasks, setCompletedTasks] = useState([]);
  const [completedTasksLoading, setCompletedTasksLoading] = useState(false);
  const [completedTasksError, setCompletedTasksError] = useState("");

  useEffect(() => {
    setEmployeeIdDraft(selectedMember?.employeeId || "");
    setIsEditingEmployeeId(false);
    setEmployeeIdError("");
  }, [selectedMember?.id, selectedMember?.employeeId]);

  // Invite Form
  const [inviteForm, setInviteForm] = useState({
    email: "",
    role: "user",
    department: "Engineering",
    team: "",
  });
  const [isInviting, setIsInviting] = useState(false);

  // Team Form
  const [teamForm, setTeamForm] = useState({
    name: "",
    description: "",
    department: "Engineering",
    lead: "",
    tags: "",
  });
  const [isCreatingTeam, setIsCreatingTeam] = useState(false);

  const effectiveRole =
    rolePermissions?.current_role || currentUser?.role || "user";
  const isAdmin = effectiveRole === "admin";
  const isTeamLead = effectiveRole === "team_lead";
  const leadTeams = useMemo(() => {
    if (!isTeamLead) return [];
    const currentUserId = String(currentUser?.id ?? currentUser?._id ?? "");
    const identities = [
      currentUserId,
      currentUser?.email,
      currentUser?.username,
      currentUser?.name,
    ]
      .filter(Boolean)
      .map((identity) => String(identity).trim().toLowerCase());
    return teams.filter((team) => {
      const leadIdentity = String(getIdentityValue(team.lead)).trim().toLowerCase();
      return identities.includes(leadIdentity);
    });
  }, [teams, currentUser, isTeamLead]);
  const [invitationTeamSelections, setInvitationTeamSelections] = useState({});
  const [approvingInvitationEmail, setApprovingInvitationEmail] = useState("");

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  const loadData = async (silent = false) => {
    if (!silent) setIsLoading(true);
    try {
      const [membersData, teamsData, invitesData, statsData] =
        await Promise.all([
          peopleApi.getMembers(),
          peopleApi.getTeams(),
          peopleApi.getInvitations(),
          peopleApi.getStats(),
        ]);
      setMembers(membersData);
      setTeams(teamsData);
      setInvitations(invitesData);
      setStats(statsData);
    } catch (err) {
      console.warn("[PeoplePage] Error fetching data:", err);
    } finally {
      if (!silent) setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  const handleManageTeamMembers = async (team) => {
    if (teamManagement.teamId === team.id) {
      setTeamManagement({
        teamId: "",
        members: [],
        availableMembers: [],
        selectedMemberId: "",
        isLoading: false,
        isSaving: false,
        error: "",
      });
      return;
    }

    setTeamManagement({
      teamId: team.id,
      members: [],
      availableMembers: [],
      selectedMemberId: "",
      isLoading: true,
      isSaving: false,
      error: "",
    });
    try {
      const result = await fetchProjectMembers(team.id);
      setTeamManagement((current) =>
        current.teamId === team.id
          ? {
              ...current,
              members: result.members || [],
              availableMembers: result.available_members || [],
              isLoading: false,
            }
          : current
      );
    } catch (error) {
      setTeamManagement((current) =>
        current.teamId === team.id
          ? {
              ...current,
              isLoading: false,
              error: getMembershipError(
                error,
                "Unable to load project members."
              ),
            }
          : current
      );
    }
  };

  const handleAddTeamMember = async (team) => {
    const memberId = teamManagement.selectedMemberId;
    if (!memberId) return;
    setTeamManagement((current) =>
      current.teamId === team.id
        ? { ...current, isSaving: true, error: "" }
        : current
    );
    try {
      await addProjectMember(team.id, memberId);
      const result = await fetchProjectMembers(team.id);
      setTeamManagement((current) =>
        current.teamId === team.id
          ? {
              ...current,
              members: result.members || [],
              availableMembers: result.available_members || [],
              selectedMemberId: "",
              isSaving: false,
            }
          : current
      );
      await loadData(true);
      showToast("Employee added to the team.");
    } catch (error) {
      setTeamManagement((current) =>
        current.teamId === team.id
          ? {
              ...current,
              isSaving: false,
              error: getMembershipError(error, "Unable to add this employee."),
            }
          : current
      );
    }
  };

  const handleRemoveTeamMember = async (team, member) => {
    if (
      !window.confirm(
        `Remove ${member.name} from ${team.name}? They will lose access to this project.`
      )
    ) {
      return;
    }
    setTeamManagement((current) =>
      current.teamId === team.id
        ? { ...current, isSaving: true, error: "" }
        : current
    );
    try {
      await removeProjectMember(team.id, member.id);
      const result = await fetchProjectMembers(team.id);
      setTeamManagement((current) =>
        current.teamId === team.id
          ? {
              ...current,
              members: result.members || [],
              availableMembers: result.available_members || [],
              isSaving: false,
            }
          : current
      );
      await loadData(true);
      showToast(`${member.name} was removed from ${team.name}.`);
    } catch (error) {
      setTeamManagement((current) =>
        current.teamId === team.id
          ? {
              ...current,
              isSaving: false,
              error: getMembershipError(error, "Unable to remove this employee."),
            }
          : current
      );
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    let active = true;
    const refreshLivePeopleData = async () => {
      try {
        const freshMembers = await peopleApi.getMembersFresh();
        if (!active) return;
        setMembers(freshMembers);
      } catch (error) {
        if (active) {
          console.warn("[PeoplePage] Unable to refresh task counts:", error);
        }
      }
      try {
        const unreadResponse = await chatApi.getDirectUnread();
        if (!active) return;
        setUnreadByMember(unreadResponse.unread_by_member || {});
      } catch (error) {
        if (active) {
          console.warn("[PeoplePage] Unable to refresh direct-message unread counts:", error);
        }
      }
    };
    refreshLivePeopleData();
    const timer = window.setInterval(refreshLivePeopleData, 12000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const now = new Date();
    const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const timer = setTimeout(
      () => setCountdownDate(new Date()),
      nextMidnight.getTime() - now.getTime()
    );
    return () => clearTimeout(timer);
  }, [countdownDate]);

  const handleRefresh = () => {
    setIsRefreshing(true);
    loadData(true);
  };

  const filteredMembers = useMemo(() => {
    return members.filter((m) => {
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const corpus = `${m.name} ${m.username} ${m.email} ${m.employeeId || ""} ${m.jobTitle} ${m.department} ${m.team || ""} ${m.location}`.toLowerCase();
        if (!corpus.includes(q)) return false;
      }
      if (roleFilter !== "all" && m.role?.toLowerCase() !== roleFilter) {
        return false;
      }
      if (
        deptFilter !== "all" &&
        !m.department?.toLowerCase().includes(deptFilter.toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }, [members, searchQuery, roleFilter, deptFilter]);

  // Unique departments for filter dropdown
  const departments = useMemo(() => {
    const set = new Set();
    members.forEach((m) => {
      if (m.department) set.add(m.department);
    });
    return Array.from(set);
  }, [members]);

  // Handle Invite Submit
  const handleInviteSubmit = async (e) => {
    e.preventDefault();
    if (!inviteForm.email.trim()) return;
    setIsInviting(true);
    try {
      const res = await peopleApi.sendInvitation(inviteForm);
      showToast(res.message || `Invitation sent to ${inviteForm.email}`);
      setShowInviteModal(false);
      setInviteForm({
        email: "",
        role: "user",
        department: "Engineering",
        team: "",
      });
      loadData(true);
    } catch (err) {
      showToast("Failed to send invitation. Please try again.");
    } finally {
      setIsInviting(false);
    }
  };

  // Handle Create Team Submit
  const handleTeamSubmit = async (e) => {
    e.preventDefault();
    if (!teamForm.name.trim()) return;
    setIsCreatingTeam(true);
    try {
      const payload = {
        ...teamForm,
        tags: teamForm.tags.split(",").map((t) => t.trim()).filter(Boolean),
      };
      await peopleApi.createTeam(payload);
      showToast(`Team "${teamForm.name}" created successfully`);
      setShowTeamModal(false);
      setTeamForm({
        name: "",
        description: "",
        department: "Engineering",
        lead: "Team Lead",
        tags: "Full-Stack, Sprints",
      });
      loadData(true);
    } catch (err) {
      showToast("Failed to create team.");
    } finally {
      setIsCreatingTeam(false);
    }
  };

  const handleTeamModalKeyDown = (event) => {
    if (event.key !== "Tab") return;

    const focusableElements = event.currentTarget.querySelectorAll(
      'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
    );
    const firstElement = focusableElements[0];
    const lastElement = focusableElements[focusableElements.length - 1];

    if (event.shiftKey && document.activeElement === firstElement) {
      event.preventDefault();
      lastElement.focus();
    } else if (!event.shiftKey && document.activeElement === lastElement) {
      event.preventDefault();
      firstElement.focus();
    }
  };

  // Revoke invite
  const handleRevokeInvite = async (email) => {
    if (!window.confirm(`Are you sure you want to revoke the invitation for ${email}?`)) {
      return;
    }

    try {
      const response = await peopleApi.revokeInvitation(email);
      showToast(`Invitation for ${email} revoked`);
      setInvitations((prev) => prev.filter((i) => i.email !== email));
      if (Number.isFinite(response?.pendingInvitations)) {
        setStats((prev) => ({
          ...prev,
          pendingInvitations: response.pendingInvitations,
        }));
      }
    } catch {
      showToast("Failed to revoke invitation");
    }
  };

  const handleApproveInvite = async (invitation) => {
    const team =
      invitationTeamSelections[invitation.email] || invitation.team || "";
    if (!team || !leadTeams.some((leadTeam) => leadTeam.name === team)) {
      showToast("Choose a team that you lead before accepting this invitation.");
      return;
    }

    setApprovingInvitationEmail(invitation.email);
    try {
      const approved = await peopleApi.approveInvitation(invitation.email, team);
      setInvitations((previous) =>
        previous.map((item) =>
          item.email === invitation.email
            ? { ...item, team: approved.team, leadApproved: true }
            : item
        )
      );
      showToast(
        `Invitation assigned to ${approved.team}. The invited employee must still accept their email link.`
      );
    } catch (error) {
      showToast(
        error.response?.data?.error ||
          "Unable to accept this invitation for your team."
      );
    } finally {
      setApprovingInvitationEmail("");
    }
  };

  // Update member role
  const handleRoleChange = async (userId, newRole) => {
    try {
      await peopleApi.updateMember(userId, { role: newRole });
      showToast("Member role updated");
      setMembers((prev) =>
        prev.map((m) => (m.id === userId ? { ...m, role: newRole } : m))
      );
      if (selectedMember && selectedMember.id === userId) {
        setSelectedMember((prev) => ({ ...prev, role: newRole }));
      }
    } catch {
      showToast("Failed to update role");
    }
  };

  // Update member team assignment (admin only)
  const handleTeamChange = async (userId, newTeam) => {
    try {
      await peopleApi.updateMember(userId, { team: newTeam });
      showToast(`Assigned squad updated to "${newTeam}"`);
      setMembers((prev) =>
        prev.map((m) =>
          m.id === userId ? { ...m, team: newTeam, teams: [newTeam] } : m
        )
      );
      if (selectedMember && selectedMember.id === userId) {
        setSelectedMember((prev) => ({ ...prev, team: newTeam, teams: [newTeam] }));
      }
    } catch {
      showToast("Failed to update squad assignment");
    }
  };

  const handleEmployeeIdSave = async () => {
    const employeeId = employeeIdDraft.trim().toUpperCase();
    if (!/^LUX-SD-(CHN|BNG|HYD)-(?:00[1-9]|0[1-9]\d|[1-9]\d{2})$/.test(employeeId)) {
      setEmployeeIdError("Employee ID number must be from 001 to 999.");
      return;
    }

    setIsSavingEmployeeId(true);
    setEmployeeIdError("");
    try {
      const updated = await peopleApi.updateMember(selectedMember.id, {
        employeeId,
      });
      setMembers((previous) =>
        previous.map((member) =>
          member.id === selectedMember.id
            ? { ...member, employeeId: updated.employeeId }
            : member
        )
      );
      setSelectedMember((previous) => ({
        ...previous,
        employeeId: updated.employeeId,
      }));
      setIsEditingEmployeeId(false);
      showToast("Employee ID updated");
    } catch (error) {
      setEmployeeIdError(
        error.response?.data?.error || "Failed to update Employee ID."
      );
    } finally {
      setIsSavingEmployeeId(false);
    }
  };

  const handleShowCompletedTasks = async (member, event) => {
    event?.stopPropagation();
    setSelectedMember(null);
    setCompletedTasksMember(member);
    setCompletedTasks([]);
    setCompletedTasksError("");
    setCompletedTasksLoading(true);
    try {
      const response = await peopleApi.getCompletedTasks(member.id);
      setCompletedTasks(response.tasks || []);
    } catch (error) {
      setCompletedTasksError(
        error.response?.data?.detail ||
          "Unable to load this member's completed tasks.",
      );
    } finally {
      setCompletedTasksLoading(false);
    }
  };

  const openMemberChat = (member, event) => {
    event?.stopPropagation();
    openPrivateChat({ type: "direct", memberId: member.id });
  };

  const isCurrentMember = (member) =>
    String(currentUser?.id ?? currentUser?._id ?? "") === String(member.id);

  if (currentTab === "team-chat") {
    return <TeamChatDirectory />;
  }
  if (currentTab === "team-leads-chat") {
    return <TeamLeadsChatPage />;
  }

  return (
    <div className="people-page-root" data-theme={theme}>
      {/* Toast Alert */}
      {toastMessage && (
        <div className="people-toast">
          <CheckCircle size={16} color="#10b981" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* =========================================================
         1. HERO HEADER
      ========================================================= */}
      <header className="people-header">
        <div className="people-title-group">
          <h1>
            <Users size={26} color="#6366f1" />
            <span>People & Teams</span>
          </h1>
          <p className="people-subtitle">
            Manage your organization directory, collaborate across squads, and invite teammates to Nexus.
          </p>
        </div>

        <div className="people-header-actions">
          <button
            type="button"
            className="people-btn people-btn-secondary"
            onClick={handleRefresh}
            title="Refresh directory"
            aria-label="Refresh directory"
          >
            <RefreshCw size={14} className={isRefreshing ? "spinning" : ""} />
          </button>

          {currentTab === "teams" && isAdmin ? (
            <button
              type="button"
              className="people-btn people-btn-primary"
              onClick={() => setShowTeamModal(true)}
            >
              <Plus size={16} />
              <span>Create Team</span>
            </button>
          ) : isAdmin ? (
            <button
              type="button"
              className="people-btn people-btn-primary"
              onClick={() => setShowInviteModal(true)}
            >
              <UserPlus size={16} />
              <span>Invite Person</span>
            </button>
          ) : null}
        </div>
      </header>

      {/* =========================================================
         2. STATS RIBBON
      ========================================================= */}
      <section className="people-stats-ribbon">
        <div className="stat-card">
          <div
            className="stat-icon-wrap"
            style={{ background: "rgba(99, 102, 241, 0.12)", color: "#6366f1" }}
          >
            <Users size={20} />
          </div>
          <div className="stat-info">
            <span className="stat-value">{stats.totalMembers || members.length}</span>
            <span className="stat-label">Total Colleagues</span>
          </div>
        </div>

        <div className="stat-card">
          <div
            className="stat-icon-wrap"
            style={{ background: "rgba(16, 185, 129, 0.12)", color: "#10b981" }}
          >
            <CheckCircle size={20} />
          </div>
          <div className="stat-info">
            <span className="stat-value">{stats.activeNow || members.length}</span>
            <span className="stat-label">Active on Platform</span>
          </div>
        </div>

        <div className="stat-card">
          <div
            className="stat-icon-wrap"
            style={{ background: "rgba(245, 158, 11, 0.12)", color: "#f59e0b" }}
          >
            <Layers size={20} />
          </div>
          <div className="stat-info">
            <span className="stat-value">{stats.totalTeams || teams.length}</span>
            <span className="stat-label">Functional Teams</span>
          </div>
        </div>

        <div className="stat-card">
          <div
            className="stat-icon-wrap"
            style={{ background: "rgba(236, 72, 153, 0.12)", color: "#ec4899" }}
          >
            <Clock size={20} />
          </div>
          <div className="stat-info">
            <span className="stat-value">{stats.pendingInvitations ?? invitations.length}</span>
            <span className="stat-label">Pending Invitations</span>
          </div>
        </div>
      </section>

      {/* =========================================================
         3. TABS NAVIGATION
      ========================================================= */}
      <nav className="people-nav-strip">
        <div className="people-tabs">
          <button
            type="button"
            className={`people-tab-btn ${currentTab === "members" ? "active" : ""}`}
            onClick={() => handleTabSwitch("members")}
          >
            <Users size={15} />
            <span>Directory ({members.length})</span>
          </button>

          <button
            type="button"
            className={`people-tab-btn ${currentTab === "teams" ? "active" : ""}`}
            onClick={() => handleTabSwitch("teams")}
          >
            <Layers size={15} />
            <span>Teams & Squads ({teams.length})</span>
          </button>

          <button
            type="button"
            className={`people-tab-btn ${currentTab === "invitations" ? "active" : ""}`}
            onClick={() => handleTabSwitch("invitations")}
          >
            <Mail size={15} />
            <span>Pending Invites ({invitations.length})</span>
          </button>
        </div>
      </nav>

      {/* =========================================================
         TAB 1: DIRECTORY (MEMBERS)
      ========================================================= */}
      {currentTab === "members" && (
        <div className="tab-pane-content">
          {/* Filter Bar */}
          <div className="people-filter-toolbar">
            <div className="people-search-box">
              <Search size={15} color="#94a3b8" />
              <input
                type="text"
                className="people-search-input"
                placeholder="Search colleagues by name, role, email, skill..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              {searchQuery && (
                <button
                  type="button"
                  style={{ background: "none", border: "none", cursor: "pointer", color: "#94a3b8" }}
                  onClick={() => setSearchQuery("")}
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <select
              className="people-filter-select"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
            >
              <option value="all">All Roles</option>
              <option value="admin">Admin</option>
              <option value="team_lead">Team Lead</option>
              <option value="user">Member</option>
            </select>

            <select
              className="people-filter-select"
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
            >
              <option value="all">All Departments</option>
              {departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>

            <div className="view-mode-toggle">
              <button
                type="button"
                className={`mode-btn ${viewMode === "grid" ? "active" : ""}`}
                onClick={() => setViewMode("grid")}
                title="Grid Cards View"
              >
                <LayoutGrid size={15} />
              </button>
              <button
                type="button"
                className={`mode-btn ${viewMode === "table" ? "active" : ""}`}
                onClick={() => setViewMode("table")}
                title="Table List View"
              >
                <List size={15} />
              </button>
            </div>
          </div>

          <div className="people-scope-banner scope-admin">
            <div className="scope-banner-content">
              <Layers size={16} className="scope-icon team-icon" />
              <span className="scope-text">
                <strong>Workspace Directory:</strong> Showing all <strong>{filteredMembers.length}</strong> colleagues across teams.
              </span>
            </div>
            <span className="admin-status-pill">All Members Visible</span>
          </div>

          {/* Members List Display */}
          {isLoading ? (
            <div style={{ textAlign: "center", padding: "60px 0", color: "#94a3b8" }}>
              <Loader2 size={32} className="spinning" color="#6366f1" style={{ margin: "0 auto 12px auto" }} />
              <p>Loading directory from database...</p>
            </div>
          ) : filteredMembers.length === 0 ? (
            <div style={{ textAlign: "center", padding: "60px 0", color: "#94a3b8" }}>
              <Users size={36} color="#94a3b8" style={{ margin: "0 auto 10px auto" }} />
              <h3>No team members match your filter</h3>
              <p>Try clearing your search query or role filter.</p>
            </div>
          ) : viewMode === "grid" ? (
            <div className="members-grid">
              {filteredMembers.map((member, index) => (
                <div
                  key={member.id}
                  className="member-card"
                  style={{ "--member-card-index": Math.min(index, 10) }}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedMember(member)}
                  onKeyDown={(event) => {
                    if (event.target.closest("button, a, input, textarea, select")) {
                      return;
                    }
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setSelectedMember(member);
                    }
                  }}
                >
                  <div className="card-top-row">
                    <div className="card-avatar-wrap">
                      <MemberAvatar
                        member={member}
                        className="card-avatar"
                        style={{ backgroundColor: member.avatarColor }}
                      />
                      <span
                        className={`status-dot${member.isOnline ? " status-dot--active" : ""}`}
                        title={member.isOnline ? "Active now" : "Inactive"}
                        aria-label={member.isOnline ? "Active now" : "Inactive"}
                      />
                    </div>

                    <span className={`role-badge ${member.role}`}>
                      {member.role === "admin" ? "Admin" : member.role === "team_lead" ? "Lead" : "Member"}
                    </span>
                  </div>

                  <div className="card-identity">
                    <h3 className="card-name">{member.name}</h3>
                    <p className="card-title">{member.jobTitle}</p>
                  </div>

                  <div className="card-team-badge" title={`Team: ${member.team || "Unassigned"}`}>
                    <Layers size={12} className="team-badge-icon" />
                    <span className="team-badge-text">{member.team || "Unassigned"}</span>
                  </div>

                  <div className="card-meta-list">
                    <div className="meta-row">
                      <Mail size={13} />
                      <span>{member.email}</span>
                    </div>
                    <div className="meta-row">
                      <Hash size={13} />
                      <span>{member.employeeId || "Not assigned"}</span>
                    </div>
                    <div className="meta-row">
                      <MapPin size={13} />
                      <span>{member.location}</span>
                    </div>
                  </div>

                  <div className="card-footer-stats">
                    <span className="footer-dept-tag">{member.department}</span>
                    <div className="member-card-chat-actions">
                      <button
                        type="button"
                        className="footer-tasks-count"
                        onClick={(event) => handleShowCompletedTasks(member, event)}
                        aria-label={`See ${member.tasksCount} completed tasks for ${member.name}`}
                      >
                        <ListTodo size={13} />
                        {member.tasksCount} completed
                        <span>See tasks</span>
                      </button>
                      {!isCurrentMember(member) && (
                        <button
                          type="button"
                          className="member-chat-button"
                          title={`Chat with ${member.name}`}
                          aria-label={`Chat with ${member.name}`}
                          onClick={(event) => openMemberChat(member, event)}
                        >
                          <MessageCircle size={15} />
                          {unreadByMember[member.id] > 0 && (
                            <span className="member-chat-unread">
                              {unreadByMember[member.id]}
                            </span>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="members-table-wrap">
              <table className="members-table">
                <thead>
                  <tr>
                    <th>Colleague</th>
                    <th>Employee ID</th>
                    <th>Team / Squad</th>
                    <th>Role</th>
                    <th>Department</th>
                    <th>Location</th>
                    <th>Tasks</th>
                    <th>Joined</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredMembers.map((member) => (
                    <tr
                      key={member.id}
                      onClick={() => setSelectedMember(member)}
                      style={{ cursor: "pointer" }}
                    >
                      <td>
                        <div className="table-person-cell">
                          <MemberAvatar
                            member={member}
                            className="table-avatar"
                            style={{ backgroundColor: member.avatarColor }}
                          />
                          <div className="table-person-meta">
                            <span className="table-name">{member.name}</span>
                            <span className="table-email">{member.email}</span>
                          </div>
                        </div>
                      </td>
                      <td>{member.employeeId || "Not assigned"}</td>
                      <td>
                        <div className="table-team-badge">
                          <Layers size={12} />
                          <span>{member.team || "Unassigned"}</span>
                        </div>
                      </td>
                      <td>
                        <span className={`role-badge ${member.role}`}>
                          {member.role === "admin" ? "Admin" : member.role === "team_lead" ? "Lead" : "Member"}
                        </span>
                      </td>
                      <td>{member.department}</td>
                      <td>{member.location}</td>
                      <td>
                        <div className="member-table-task-actions">
                          <button
                            type="button"
                            className="footer-tasks-count"
                            onClick={(event) => handleShowCompletedTasks(member, event)}
                            aria-label={`See ${member.tasksCount} completed tasks for ${member.name}`}
                          >
                            {member.tasksCount} completed
                          </button>
                          {!isCurrentMember(member) && (
                            <button
                              type="button"
                              className="member-chat-button"
                              title={`Chat with ${member.name}`}
                              aria-label={`Chat with ${member.name}`}
                              onClick={(event) => openMemberChat(member, event)}
                            >
                              <MessageCircle size={15} />
                              {unreadByMember[member.id] > 0 && (
                                <span className="member-chat-unread">
                                  {unreadByMember[member.id]}
                                </span>
                              )}
                            </button>
                          )}
                        </div>
                      </td>
                      <td style={{ color: "#94a3b8" }}>{member.joinedDate}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* =========================================================
         TAB 2: TEAMS & SQUADS
      ========================================================= */}
      {currentTab === "teams" && (
        <div className="tab-pane-content teams-page-panel">
          <div className="teams-grid">
            {teams.map((team, index) => {
              const ProjectIcon = PROJECT_ICONS[index % PROJECT_ICONS.length];
              const canManageMembers =
                isAdmin || leadTeams.some((leadTeam) => leadTeam.id === team.id);
              const projectLeadIdentity = String(
                getIdentityValue(team.lead)
              ).trim().toLowerCase();
              return (
              <article
                key={team.id}
                className="team-card"
                style={{
                  "--project-card-index": Math.min(index, 8),
                  "--project-icon-hue": `${index * 37}deg`,
                }}
              >
                <div className="project-card-accent" />
                <div className="project-team-card-top">
                  <div className="project-team-icon"><ProjectIcon size={19} /></div>
                  <div className="project-team-heading">
                    <span className="project-team-key" title="Project key: a short identifier used to recognize and reference this project">
                      {team.key || "PROJECT"}
                    </span>
                    <span className="project-team-status">{team.status || "Active"}</span>
                  </div>
                </div>

                <div className="team-card-header">
                  <h3 className="team-name">{team.name}</h3>
                  <span className="footer-dept-tag">{team.department}</span>
                </div>
                <p className="team-desc">{team.description || "A shared project space for this team."}</p>

                <div className="project-team-stats">
                  <div>
                    <span>Project lead</span>
                    <strong>
                      {typeof team.lead === "object"
                        ? team.lead?.name ||
                          team.lead?.email ||
                          team.lead?.username ||
                          "Not assigned"
                        : team.lead || "Not assigned"}
                    </strong>
                  </div>
                  <div>
                    <span>Team members</span>
                    <strong>{team.memberCount || 0}</strong>
                  </div>
                </div>

                <div className="project-team-roster-heading">
                  <span>People on this project</span>
                  <span>{(team.members || []).length}</span>
                </div>
                <div className="project-team-members" aria-label={`${team.name} project members`}>
                  {(team.members || []).map((member, memberIndex) => (
                    <div
                      className="project-team-member"
                      key={member.id}
                      style={{ "--member-index": Math.min(memberIndex, 8) }}
                    >
                      <span className="project-team-avatar">{member.avatar}</span>
                      <span className="project-team-member-info">
                        <strong>{member.name}</strong>
                        <small>{member.role === "team_lead" ? "Team Lead" : member.role === "admin" ? "Admin" : "Member"}</small>
                      </span>
                    </div>
                  ))}
                  {(team.members || []).length === 0 && (
                    <span className="project-team-empty">No members assigned yet</span>
                  )}
                </div>
                {canManageMembers && (
                  <div className="team-member-management">
                    <button
                      type="button"
                      className="team-member-manage-toggle"
                      onClick={() => handleManageTeamMembers(team)}
                      aria-expanded={teamManagement.teamId === team.id}
                    >
                      <Users size={14} aria-hidden="true" />
                      {teamManagement.teamId === team.id
                        ? "Close member manager"
                        : "Manage members"}
                    </button>
                    {teamManagement.teamId === team.id && (
                      <div className="team-member-manager">
                        {teamManagement.error && (
                          <p className="team-member-manager-error" role="alert">
                            {teamManagement.error}
                          </p>
                        )}
                        {teamManagement.isLoading ? (
                          <p className="team-member-manager-status">
                            Loading members…
                          </p>
                        ) : (
                          <>
                            <div className="team-member-add-row">
                              <select
                                aria-label={`Choose an employee to add to ${team.name}`}
                                value={teamManagement.selectedMemberId}
                                disabled={
                                  teamManagement.isSaving ||
                                  teamManagement.availableMembers.length === 0
                                }
                                onChange={(event) =>
                                  setTeamManagement((current) => ({
                                    ...current,
                                    selectedMemberId: event.target.value,
                                  }))
                                }
                              >
                                <option value="">
                                  {teamManagement.availableMembers.length
                                    ? "Choose an employee"
                                    : "No available employees"}
                                </option>
                                {teamManagement.availableMembers.map((member) => (
                                  <option key={member.id} value={member.id}>
                                    {member.name}
                                    {member.employee_id
                                      ? ` · ${member.employee_id}`
                                      : ""}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                className="team-member-add-button"
                                disabled={
                                  teamManagement.isSaving ||
                                  !teamManagement.selectedMemberId
                                }
                                onClick={() => handleAddTeamMember(team)}
                              >
                                <UserPlus size={14} aria-hidden="true" />
                                Add
                              </button>
                            </div>
                            {teamManagement.members.map((member) => {
                              const memberIdentities = [
                                member.id,
                                member.email,
                                member.employee_id,
                                member.name,
                              ]
                                .filter(Boolean)
                                .map((identity) =>
                                  String(identity).trim().toLowerCase()
                                );
                              const isProjectLead =
                                memberIdentities.includes(projectLeadIdentity);
                              return (
                                <div
                                  className="team-member-manage-row"
                                  key={member.id}
                                >
                                  <span>
                                    <strong>{member.name}</strong>
                                    <small>
                                      {member.role === "team_lead"
                                        ? "Team Lead"
                                        : member.role === "admin"
                                          ? "Admin"
                                          : member.employee_id || "Employee"}
                                    </small>
                                  </span>
                                  <button
                                    type="button"
                                    className="team-member-remove-button"
                                    aria-label={`Remove ${member.name} from ${team.name}`}
                                    disabled={
                                      teamManagement.isSaving || isProjectLead
                                    }
                                    title={
                                      isProjectLead
                                        ? "Reassign the project lead before removing them."
                                        : `Remove ${member.name}`
                                    }
                                    onClick={() =>
                                      handleRemoveTeamMember(team, member)
                                    }
                                  >
                                    <Trash2 size={14} aria-hidden="true" />
                                  </button>
                                </div>
                              );
                            })}
                            {teamManagement.members.length === 0 && (
                              <p className="team-member-manager-status">
                                No employees are assigned to this team.
                              </p>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </article>
              );
            })}
          </div>
        </div>
      )}

      {/* =========================================================
         TAB 3: INVITATIONS
      ========================================================= */}
      {currentTab === "invitations" && (
        <div className="tab-pane-content">
          <div className="invitations-card-wrap">
            <div className="invite-banner">
              <div>
                <h3 style={{ margin: "0 0 4px 0" }}>Pending Team Invitations</h3>
                <p style={{ margin: 0, fontSize: "13px", color: "#94a3b8" }}>
                  Invited teammates receive a secure invitation link to join the Nexus workspace.
                </p>
              </div>
            </div>

            {invitations.length === 0 ? (
              <div style={{ textAlign: "center", padding: "40px 0", color: "#94a3b8" }}>
                <Mail size={32} color="#94a3b8" style={{ margin: "0 auto 10px auto" }} />
                <p>No pending invitations. All invited members have joined!</p>
              </div>
            ) : (
              <div className="invite-list">
                {invitations.map((inv) => {
                  const expiresIn = getInvitationExpiryLabel(inv.expiresAt, countdownDate);
                  return (
                    <div key={inv.id || inv.email} className="invite-row">
                      <div className="invite-left">
                        <Mail size={18} color="#6366f1" />
                        <div>
                          <div className="invite-email">{inv.email}</div>
                          <div className="invite-meta">
                            Invited as {inv.role} • {inv.department}
                            {inv.team ? ` • Team ${inv.team}` : ""}
                            {inv.leadApproved ? " • Team lead approved" : ""}
                            {` • ${expiresIn || inv.expiresIn}`}
                          </div>
                        </div>
                      </div>

                      <div className="invite-actions">
                        {isTeamLead && (
                          <>
                            <select
                              className="invite-team-select"
                              aria-label={`Assign ${inv.email} to a team`}
                              value={
                                invitationTeamSelections[inv.email] ??
                                (leadTeams.some((team) => team.name === inv.team)
                                  ? inv.team
                                  : "")
                              }
                              onChange={(event) =>
                                setInvitationTeamSelections((previous) => ({
                                  ...previous,
                                  [inv.email]: event.target.value,
                                }))
                              }
                              disabled={leadTeams.length === 0 || inv.leadApproved}
                            >
                              <option value="">
                                {leadTeams.length ? "Choose your team" : "No teams led"}
                              </option>
                              {leadTeams.map((team) => (
                                <option key={team.id || team.name} value={team.name}>
                                  {team.name}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              className="invite-accept-btn"
                              onClick={() => handleApproveInvite(inv)}
                              disabled={
                                inv.leadApproved ||
                                leadTeams.length === 0 ||
                                approvingInvitationEmail === inv.email
                              }
                            >
                              {approvingInvitationEmail === inv.email
                                ? "Accepting…"
                                : inv.leadApproved
                                  ? "Approved"
                                  : "Accept"}
                            </button>
                          </>
                        )}
                        {isAdmin && (
                          <button
                            type="button"
                            className="revoke-btn"
                            onClick={() => handleRevokeInvite(inv.email)}
                          >
                            Revoke
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}


      {/* =========================================================
         MEMBER DETAIL DRAWER / MODAL
      ========================================================= */}
      {completedTasksMember && (
        <div
          className="people-modal-backdrop"
          onClick={() => setCompletedTasksMember(null)}
        >
          <section
            className="people-modal-card people-completed-tasks-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="completed-tasks-title"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="people-modal-header">
              <div>
                <h3 id="completed-tasks-title">{completedTasksMember.name}'s completed tasks</h3>
                <span className="completed-tasks-count">
                  {completedTasksMember.tasksCount} completed
                </span>
              </div>
              <button
                type="button"
                className="people-modal-close"
                aria-label="Close completed tasks"
                onClick={() => setCompletedTasksMember(null)}
              >
                ×
              </button>
            </header>
            <div className="people-modal-body completed-tasks-body">
              {completedTasksLoading ? (
                <div className="completed-tasks-state">
                  <Loader2 className="spinning" size={20} />
                  Loading completed tasks…
                </div>
              ) : completedTasksError ? (
                <div className="completed-tasks-error" role="alert">
                  {completedTasksError}
                </div>
              ) : completedTasks.length ? (
                <div className="completed-task-list">
                  {completedTasks.map((task) => (
                    <article className="completed-task-row" key={`${task.source}-${task.id}`}>
                      <span className="completed-task-check"><CheckCircle size={15} /></span>
                      <span className="completed-task-info">
                        <strong>{task.title}</strong>
                        <small>
                          {task.taskKey ? `${task.taskKey} · ` : ""}
                          {task.source}
                          {task.completedAt
                            ? ` · ${new Date(task.completedAt).toLocaleDateString()}`
                            : ""}
                        </small>
                      </span>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="completed-tasks-state">
                  <ListTodo size={22} />
                  No completed tasks are available to you.
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {selectedMember && (
        <div
          className="people-modal-backdrop"
          onClick={() => setSelectedMember(null)}
        >
          <div
            className="people-modal-card"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 540 }}
          >
            <div className="people-modal-header">
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <MemberAvatar
                  member={selectedMember}
                  className="table-avatar"
                  style={{
                    backgroundColor: selectedMember.avatarColor,
                    width: 44,
                    height: 44,
                    fontSize: 16,
                  }}
                />
                <div>
                  <h3 style={{ margin: 0 }}>{selectedMember.name}</h3>
                  <span style={{ fontSize: 12, color: "#94a3b8" }}>
                    {selectedMember.jobTitle}
                  </span>
                </div>
              </div>
              <button
                type="button"
                className="people-modal-close"
                onClick={() => setSelectedMember(null)}
              >
                ×
              </button>
            </div>

            <div className="people-modal-body">
              <div className="form-group">
                <label>About</label>
                <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5 }}>
                  {selectedMember.bio}
                </p>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
                <div className="form-group">
                  <label>Email</label>
                  <span style={{ fontSize: 13 }}>{selectedMember.email}</span>
                </div>
                <div className="form-group">
                  <label>Employee ID</label>
                  {isEditingEmployeeId ? (
                    <>
                      <input
                        className="form-control"
                        type="text"
                        maxLength={15}
                        value={employeeIdDraft}
                        onChange={(event) => {
                          setEmployeeIdDraft(event.target.value.toUpperCase());
                          setEmployeeIdError("");
                        }}
                        aria-label="Employee ID"
                        aria-invalid={Boolean(employeeIdError)}
                        aria-describedby={employeeIdError ? "people-employee-id-error" : undefined}
                      />
                      {employeeIdError && (
                        <span id="people-employee-id-error" role="alert">
                          {employeeIdError}
                        </span>
                      )}
                      <div style={{ display: "flex", gap: 8 }}>
                        <button
                          type="button"
                          className="people-btn people-btn-primary"
                          onClick={handleEmployeeIdSave}
                          disabled={isSavingEmployeeId}
                        >
                          {isSavingEmployeeId ? "Saving..." : "Save ID"}
                        </button>
                        <button
                          type="button"
                          className="people-btn people-btn-secondary"
                          onClick={() => {
                            setEmployeeIdDraft(selectedMember.employeeId || "");
                            setEmployeeIdError("");
                            setIsEditingEmployeeId(false);
                          }}
                          disabled={isSavingEmployeeId}
                        >
                          Cancel
                        </button>
                      </div>
                    </>
                  ) : (
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span style={{ fontSize: 13 }}>{selectedMember.employeeId || "Not assigned"}</span>
                      {selectedMember.can_edit_employee_id && (
                        <button
                          type="button"
                          className="people-btn people-btn-secondary"
                          onClick={() => setIsEditingEmployeeId(true)}
                        >
                          Edit
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <div className="form-group">
                  <label>Assigned Squad / Team</label>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, color: "#818cf8", fontWeight: 600, fontSize: 13 }}>
                    <Layers size={14} />
                    <span>{selectedMember.team || "Unassigned"}</span>
                  </div>
                </div>
                <div className="form-group">
                  <label>Department</label>
                  <span style={{ fontSize: 13 }}>{selectedMember.department}</span>
                </div>
                <div className="form-group">
                  <label>Location</label>
                  <span style={{ fontSize: 13 }}>{selectedMember.location}</span>
                </div>
                <div className="form-group">
                  <label>Member Since</label>
                  <span style={{ fontSize: 13 }}>{selectedMember.joinedDate}</span>
                </div>
                <div className="form-group">
                  <label>Completed Work</label>
                  <button
                    type="button"
                    className="member-profile-task-link"
                    onClick={() => handleShowCompletedTasks(selectedMember)}
                  >
                    {selectedMember.tasksCount} completed tasks
                  </button>
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginTop: 14 }}>
                {isAdmin && (
                  <>
                    <div className="form-group">
                      <label>Workspace Role (Permissions)</label>
                      <select
                        className="form-control"
                        value={selectedMember.role}
                        onChange={(e) => handleRoleChange(selectedMember.id, e.target.value)}
                      >
                        <option value="admin">Admin (Full Workspace Permissions)</option>
                        <option value="team_lead">Team Lead (Full Workspace Permissions)</option>
                        <option value="user">Member</option>
                      </select>
                    </div>
                    <div className="form-group">
                      <label>Reassign Squad / Team</label>
                      <select
                        className="form-control"
                        value={selectedMember.team || ""}
                        onChange={(e) => handleTeamChange(selectedMember.id, e.target.value)}
                      >
                        <option value="">Unassigned</option>
                        {teams.map((t) => (
                          <option key={t.id || t.name} value={t.name}>{t.name}</option>
                        ))}
                      </select>
                    </div>
                  </>
                )}
              </div>
            </div>

            <div className="people-modal-footer">
              <button
                type="button"
                className="people-btn people-btn-secondary"
                onClick={() => setSelectedMember(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================
         INVITE PERSON MODAL
      ========================================================= */}
      {showInviteModal && (
        <div
          className="people-modal-backdrop"
          onClick={() => setShowInviteModal(false)}
        >
          <div
            className="people-modal-card"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="people-modal-header">
              <h3>Invite Colleague to Nexus</h3>
              <button
                type="button"
                className="people-modal-close"
                onClick={() => setShowInviteModal(false)}
              >
                ×
              </button>
            </div>

            <form onSubmit={handleInviteSubmit}>
              <div className="people-modal-body">
                <div className="form-group">
                  <label>Email Address</label>
                  <input
                    type="email"
                    required
                    className="form-control"
                    placeholder="colleague@nexusapp.io"
                    value={inviteForm.email}
                    onChange={(e) =>
                      setInviteForm({ ...inviteForm, email: e.target.value })
                    }
                  />
                </div>

                <div className="form-group">
                  <label>Workspace Role</label>
                  <ScrollableSelect
                    ariaLabel="Workspace Role"
                    value={inviteForm.role}
                    onChange={(role) =>
                      setInviteForm({ ...inviteForm, role })
                    }
                    options={[
                      { value: "user", label: "Member (Full Workspace Permissions)" },
                      { value: "team_lead", label: "Team Lead (Full Workspace Permissions)" },
                      { value: "admin", label: "Admin" },
                    ]}
                  />
                </div>

                <div className="form-group">
                  <label>Assign to Team / Squad</label>
                  <ScrollableSelect
                    ariaLabel="Assign to Team / Squad"
                    value={inviteForm.team}
                    onChange={(team) =>
                      setInviteForm({ ...inviteForm, team })
                    }
                    options={[
                      { value: "", label: "Unassigned" },
                      ...teams.map((team) => ({ value: team.name, label: team.name })),
                    ]}
                  />
                </div>

                <div className="form-group">
                  <label>Department / Function</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="Engineering, Design, DevOps..."
                    value={inviteForm.department}
                    onChange={(e) =>
                      setInviteForm({
                        ...inviteForm,
                        department: e.target.value,
                      })
                    }
                  />
                </div>
              </div>

              <div className="people-modal-footer">
                <button
                  type="button"
                  className="people-btn people-btn-secondary"
                  onClick={() => setShowInviteModal(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isInviting}
                  className="people-btn people-btn-primary"
                >
                  {isInviting ? (
                    <Loader2 size={14} className="spinning" />
                  ) : (
                    <UserPlus size={14} />
                  )}
                  <span>Send Invitation</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================
         CREATE TEAM MODAL
      ========================================================= */}
      {showTeamModal && isAdmin && (
        <div
          className="people-modal-backdrop"
          onClick={() => setShowTeamModal(false)}
        >
          <div
            className="people-modal-card"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={handleTeamModalKeyDown}
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-team-title"
          >
            <div className="people-modal-header">
              <h3 id="create-team-title">Create New Team / Squad</h3>
              <button
                type="button"
                className="people-modal-close"
                onClick={() => setShowTeamModal(false)}
              >
                ×
              </button>
            </div>

            <form onSubmit={handleTeamSubmit}>
              <div className="people-modal-body">
                <div className="form-group">
                  <label htmlFor="create-team-name">Team Name</label>
                  <input
                    id="create-team-name"
                    type="text"
                    required
                    className="form-control"
                    placeholder="e.g. Mobile Engineering, Growth Squad"
                    value={teamForm.name}
                    autoFocus
                    onChange={(e) =>
                      setTeamForm({ ...teamForm, name: e.target.value })
                    }
                  />
                </div>

                <div className="form-group">
                  <label>Mission / Description</label>
                  <textarea
                    rows={3}
                    className="form-control"
                    placeholder="What does this squad focus on?"
                    value={teamForm.description}
                    onChange={(e) =>
                      setTeamForm({ ...teamForm, description: e.target.value })
                    }
                  />
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  <div className="form-group">
                    <label>Department</label>
                    <input
                      type="text"
                      className="form-control"
                      value={teamForm.department}
                      onChange={(e) =>
                        setTeamForm({ ...teamForm, department: e.target.value })
                      }
                    />
                  </div>
                  <div className="form-group">
                    <label>Team Lead</label>
                    <input
                      type="text"
                      className="form-control"
                      value={teamForm.lead}
                      onChange={(e) =>
                        setTeamForm({ ...teamForm, lead: e.target.value })
                      }
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label>Tags (comma separated)</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="React, Backend, Sprints"
                    value={teamForm.tags}
                    onChange={(e) =>
                      setTeamForm({ ...teamForm, tags: e.target.value })
                    }
                  />
                </div>
              </div>

              <div className="people-modal-footer">
                <button
                  type="button"
                  className="people-btn people-btn-secondary"
                  onClick={() => setShowTeamModal(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCreatingTeam}
                  className="people-btn people-btn-primary"
                >
                  {isCreatingTeam ? (
                    <Loader2 size={14} className="spinning" />
                  ) : (
                    <Plus size={14} />
                  )}
                  <span>Create Team</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default PeoplePage;
