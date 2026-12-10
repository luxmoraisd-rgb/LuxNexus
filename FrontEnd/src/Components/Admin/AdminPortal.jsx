import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  BarChart3,
  Briefcase,
  Check,
  ChevronDown,
  Clock3,
  FolderKanban,
  LayoutDashboard,
  Layers3,
  LogOut,
  Mail,
  Menu,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  UsersRound,
  X,
} from "lucide-react";
import { Link, Route, Routes, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import authApi from "../Auth/authApi";
import ProfilePage from "../NavBar/Profile/profilepage";
import {
  fetchAccessRequests,
  reviewAccessRequest,
  searchAdminWorkspace,
} from "../SideBar/SubSideBar/Projects/projectsApi";
import {
  AdminEmployeesPage,
  AdminMemberProfile,
  AdminProjectOverview,
  AdminProjectsDashboard,
  AdminReportsPage,
  AdminSprintsPage,
  AdminSprintOverview,
  AdminProjectAccessPage,
  AdminOverviewPage,
} from "./AdminProjectPages";
import TrashPage from "../Trash/TrashPage";
import "./AdminPortal.css";

const roleLabels = {
  user: "Employee",
  team_lead: "Team Lead",
  admin: "Admin",
};

const errorMessage = (error) => {
  const data = error.response?.data;
  const detail = data?.detail || data?.error;
  if (detail) return detail;

  for (const field of ["email", "role"]) {
    const message = data?.[field];
    if (Array.isArray(message) && message.length) return message[0];
    if (typeof message === "string") return message;
  }

  return "The request could not be completed. Please try again.";
};

const formatDate = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Date unavailable"
    : date.toLocaleDateString();
};

const searchTypeLabels = {
  project: "Project",
  user: "Employee",
  sprint: "Sprint",
  task: "Task",
};

function AdminGlobalSearch() {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) {
      return undefined;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError("");
      searchAdminWorkspace(term, { signal: controller.signal })
        .then((items) => {
          if (!controller.signal.aborted) {
            setResults(items);
            setActiveIndex(-1);
          }
        })
        .catch((searchError) => {
          if (!controller.signal.aborted) {
            setResults([]);
            setError(errorMessage(searchError));
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 220);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const selectResult = (result) => {
    setOpen(false);
    setQuery("");
    setResults([]);
    navigate(result.url);
  };

  const handleKeyDown = (event) => {
    if (event.key === "Escape") {
      setOpen(false);
      setActiveIndex(-1);
    } else if (event.key === "ArrowDown" && results.length) {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((index) => (index + 1) % results.length);
    } else if (event.key === "ArrowUp" && results.length) {
      event.preventDefault();
      setActiveIndex((index) => (index <= 0 ? results.length - 1 : index - 1));
    } else if (event.key === "Enter" && activeIndex >= 0) {
      event.preventDefault();
      selectResult(results[activeIndex]);
    }
  };

  return (
    <div className="admin-global-search">
      <label htmlFor="admin-workspace-search"><Search size={17} aria-hidden="true" /></label>
      <input
        id="admin-workspace-search"
        type="search"
        value={query}
        placeholder="Search projects, people, sprints, tasks"
        autoComplete="off"
        role="combobox"
        aria-expanded={open && query.trim().length >= 2}
        aria-controls="admin-workspace-search-results"
        aria-autocomplete="list"
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        onKeyDown={handleKeyDown}
      />
      {open && query.trim().length >= 2 && (
        <div className="admin-search-results" id="admin-workspace-search-results" role="listbox">
          {loading && <p className="admin-search-message">Searching workspace…</p>}
          {error && <p className="admin-search-message error" role="alert">{error}</p>}
          {!loading && !error && !results.length && <p className="admin-search-message">No matching records.</p>}
          {results.map((result, index) => (
            <button
              type="button"
              role="option"
              aria-selected={activeIndex === index}
              key={`${result.type}-${result.id}-${result.source || ""}`}
              className={activeIndex === index ? "active" : ""}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => selectResult(result)}
            >
              <span className="admin-search-result-icon">
                {result.type === "project" ? <FolderKanban size={16} /> : result.type === "sprint" ? <Layers3 size={16} /> : result.type === "task" ? <Check size={16} /> : <UsersRound size={16} />}
              </span>
              <span><strong>{result.label}</strong><small>{result.detail}</small></span>
              <i>{result.type === "user" ? roleLabels[result.role] || "Person" : searchTypeLabels[result.type]}</i>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function AdminProfileRoute({ currentUser, onLogout }) {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState("personal");
  const [profileName, setProfileName] = useState(currentUser?.name || currentUser?.username || "Administrator");
  const [profilePhoto, setProfilePhoto] = useState(currentUser?.photo || currentUser?.avatar || "");

  return (
    <ProfilePage
      onBack={() => navigate("/admin")}
      activeTab={activeTab}
      setActiveTab={setActiveTab}
      profileName={profileName}
      onProfileNameChange={setProfileName}
      profilePhoto={profilePhoto}
      onProfilePhotoChange={setProfilePhoto}
      theme="dark"
      onThemeChange={() => {}}
      onLogout={onLogout}
      currentUser={currentUser}
    />
  );
}

const AdminPortal = ({ currentUser, onLogout }) => {
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const isAccessPage = location.pathname.startsWith("/admin/access");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => localStorage.getItem("nexus_admin_sidebar_collapsed") === "true");
  const [logoutConfirmationOpen, setLogoutConfirmationOpen] = useState(false);
  const logoutButtonRef = useRef(null);
  const logoutCancelButtonRef = useRef(null);
  const [openNavGroup, setOpenNavGroup] = useState(() => {
    if (location.pathname.startsWith("/admin/employees") || location.pathname.startsWith("/admin/team-leads") || location.pathname.startsWith("/admin/reports")) return "people";
    if (location.pathname.startsWith("/admin/access")) return "access";
    if (location.pathname === "/admin" || location.pathname.startsWith("/admin/projects") || location.pathname.startsWith("/admin/sprints")) return "workspace";
    return "workspace";
  });
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const savedWidth = Number(localStorage.getItem("nexus_admin_sidebar_width"));
    return Number.isFinite(savedWidth) ? Math.min(340, Math.max(200, savedWidth)) : 238;
  });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [isResizing, setIsResizing] = useState(false);
  const resizeStart = useRef(null);
  const [invitations, setInvitations] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [formError, setFormError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [email, setEmail] = useState("");
  const role = "user";
  const [accessRequests, setAccessRequests] = useState([]);
  const [requestsLoading, setRequestsLoading] = useState(true);
  const [requestError, setRequestError] = useState("");
  const [requestFilter, setRequestFilter] = useState("pending");
  const [requestTypeFilter, setRequestTypeFilter] = useState("all");
  const [reviewingRequestId, setReviewingRequestId] = useState("");
  const [reviewMessage, setReviewMessage] = useState("");

  useEffect(() => {
    localStorage.setItem("nexus_admin_sidebar_collapsed", String(sidebarCollapsed));
  }, [sidebarCollapsed]);

  useEffect(() => {
    localStorage.setItem("nexus_admin_sidebar_width", String(sidebarWidth));
  }, [sidebarWidth]);

  useEffect(() => {
    if (!logoutConfirmationOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") setLogoutConfirmationOpen(false);
    };
    document.addEventListener("keydown", handleKeyDown);
    logoutCancelButtonRef.current?.focus();
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      logoutButtonRef.current?.focus();
    };
  }, [logoutConfirmationOpen]);

  useEffect(() => {
    if (location.pathname.startsWith("/admin/employees") || location.pathname.startsWith("/admin/team-leads") || location.pathname.startsWith("/admin/reports")) {
      setOpenNavGroup("people");
    } else if (location.pathname.startsWith("/admin/access")) {
      setOpenNavGroup("access");
    } else if (location.pathname === "/admin" || location.pathname.startsWith("/admin/projects") || location.pathname.startsWith("/admin/sprints")) {
      setOpenNavGroup("workspace");
    }
  }, [location.pathname]);

  useEffect(() => {
    if (!isResizing) return undefined;
    const handlePointerMove = (event) => {
      if (!resizeStart.current) return;
      setSidebarWidth(Math.min(340, Math.max(
        200,
        resizeStart.current.width + event.clientX - resizeStart.current.x
      )));
    };
    const handlePointerUp = () => setIsResizing(false);
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
    };
  }, [isResizing]);

  useEffect(() => {
    const requestedType = searchParams.get("type");
    const section = searchParams.get("section");
    const timer = window.setTimeout(() => {
      if (["all", "admin_access", "team_lead", "project_access"].includes(requestedType)) {
        setRequestTypeFilter(requestedType);
      }
      if (section === "invitations") {
        setRequestFilter("pending");
        document.getElementById("admin-pending-invitations")?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [searchParams]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setMobileNavOpen(false);
      setProfileMenuOpen(false);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [location.pathname]);

  const loadInvitations = useCallback(async () => {
    setIsLoading(true);
    setLoadError("");
    try {
      setInvitations(await authApi.getAdminInvitations());
    } catch (error) {
      setLoadError(errorMessage(error));
    } finally {
      setIsLoading(false);
    }
  }, []);

  const loadAccessRequests = useCallback(async () => {
    setRequestsLoading(true);
    setRequestError("");
    try {
      setAccessRequests(await fetchAccessRequests());
    } catch (error) {
      setRequestError(errorMessage(error));
    } finally {
      setRequestsLoading(false);
    }
  }, []);

  const refreshAccessManagement = async () => {
    await Promise.all([loadInvitations(), loadAccessRequests()]);
  };

  useEffect(() => {
    let isCurrent = true;
    const timer = window.setTimeout(() => {
      loadAccessRequests();
      authApi
        .getAdminInvitations()
        .then((data) => {
          if (isCurrent) setInvitations(data);
        })
        .catch((error) => {
          if (isCurrent) setLoadError(errorMessage(error));
        })
        .finally(() => {
          if (isCurrent) setIsLoading(false);
        });
    }, 0);

    return () => {
      isCurrent = false;
      window.clearTimeout(timer);
    };
  }, [loadAccessRequests]);

  const handleReviewRequest = async (item, decision) => {
    setReviewingRequestId(item.id);
    setRequestError("");
    setReviewMessage("");
    try {
      await reviewAccessRequest(item.id, decision);
      setReviewMessage(
        `${item.requester_name}'s request was ${decision}.`
      );
      await loadAccessRequests();
    } catch (error) {
      setRequestError(errorMessage(error));
    } finally {
      setReviewingRequestId("");
    }
  };

  const handleInvite = async (event) => {
    event.preventDefault();
    setFormError("");
    setSuccessMessage("");
    setIsSending(true);

    try {
      const invitation = await authApi.sendAdminInvitation({
        email: email.trim(),
        role,
      });
      setSuccessMessage(invitation.message || "Invitation sent successfully.");
      setEmail("");
      await loadInvitations();
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setIsSending(false);
    }
  };

  const displayName =
    currentUser?.name || currentUser?.username || "Administrator";
  const visibleAccessRequests = accessRequests.filter(
    (item) =>
      (requestFilter === "all" || item.status === requestFilter) &&
      (requestTypeFilter === "all" || item.request_type === requestTypeFilter)
  );
  const isProjectArea = location.pathname.startsWith("/admin/projects");
  const isSprintArea = location.pathname.startsWith("/admin/sprints");
  const isEmployeeArea = location.pathname.startsWith("/admin/employees");
  const isTeamLeadArea = location.pathname.startsWith("/admin/team-leads");
  const isReportArea = location.pathname.startsWith("/admin/reports");
  const isTrashArea = location.pathname === "/admin/trash";
  const profilePhoto = currentUser?.photo || currentUser?.avatar || "";
  const initials = displayName.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();

  return (
    <div className={`admin-portal ${sidebarCollapsed ? "sidebar-collapsed" : ""} ${isResizing ? "sidebar-resizing" : ""}`}>
      <header className="admin-topbar">
        <button
          type="button"
          className="admin-mobile-menu"
          onClick={() => setMobileNavOpen((open) => !open)}
          aria-label={mobileNavOpen ? "Close navigation" : "Open navigation"}
          aria-expanded={mobileNavOpen}
        >
          {mobileNavOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
        <Link className="admin-brand" to="/admin" aria-label="Nexus Admin home">
          <span className="admin-brand-mark">
            <ShieldCheck size={19} aria-hidden="true" />
          </span>
          <span>NEXUS</span>
          <span className="admin-brand-tag">ADMIN</span>
        </Link>

        <AdminGlobalSearch />

        <div className="admin-topbar-user">
          <div className="admin-profile-menu">
            <button
              className="admin-profile-trigger"
              type="button"
              onClick={() => setProfileMenuOpen((open) => !open)}
              aria-expanded={profileMenuOpen}
              aria-label={`Account menu for ${displayName}`}
            >
              {profilePhoto ? <img src={profilePhoto} alt="" /> : <span>{initials}</span>}
              <span className="admin-user-label">{displayName}</span>
            </button>
            {profileMenuOpen && (
              <div className="admin-profile-dropdown">
                <strong>{displayName}</strong>
                <small>{currentUser?.email || "Administrator"}</small>
                <Link to="/admin/profile" onClick={() => setProfileMenuOpen(false)}>Profile & settings</Link>
                <button type="button" onClick={onLogout}><LogOut size={15} /> Sign out</button>
              </div>
            )}
          </div>
        </div>
      </header>

      <div
        className={`admin-layout ${mobileNavOpen ? "mobile-nav-open" : ""}`}
        style={{ "--admin-sidebar-width": sidebarCollapsed ? "76px" : `${sidebarWidth}px` }}
      >
        {mobileNavOpen && <button className="admin-mobile-nav-backdrop" type="button" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)} />}
        <aside className="admin-sidebar" aria-label="Admin navigation">
          <button
            type="button"
            className="admin-sidebar-toggle"
            onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}
            aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!sidebarCollapsed}
          >
            <Menu size={19} aria-hidden="true" />
          </button>
          <div className="admin-sidebar-controls">
            <button
              type="button"
              className="admin-nav-group-title"
              onClick={() => setOpenNavGroup((group) => group === "workspace" ? "" : "workspace")}
              aria-expanded={openNavGroup === "workspace"}
              title="Workspace"
            >
              <Briefcase size={17} aria-hidden="true" />
              <span>WORKSPACE</span>
              <ChevronDown size={14} className={openNavGroup === "workspace" ? "open" : ""} />
            </button>
          </div>
          {openNavGroup === "workspace" && (
            <div className="admin-nav-group">
              <Link className={`admin-nav-link ${location.pathname === "/admin" ? "active" : ""}`} to="/admin" title="Overview" onClick={() => setMobileNavOpen(false)}>
                <LayoutDashboard size={18} aria-hidden="true" /><span>Overview</span>
              </Link>
              <Link className={`admin-nav-link ${isProjectArea ? "active" : ""}`} to="/admin/projects" title="Projects" onClick={() => setMobileNavOpen(false)}>
                <FolderKanban size={18} aria-hidden="true" /><span>Projects</span>
              </Link>
              <Link className={`admin-nav-link ${isSprintArea ? "active" : ""}`} to="/admin/sprints" title="Sprints" onClick={() => setMobileNavOpen(false)}>
                <Layers3 size={18} aria-hidden="true" /><span>Sprints</span>
              </Link>
              <Link className={`admin-nav-link ${isTrashArea ? "active" : ""}`} to="/admin/trash" title="Trash" onClick={() => setMobileNavOpen(false)}>
                <Trash2 size={18} aria-hidden="true" /><span>Trash</span>
              </Link>
            </div>
          )}

          <button
            type="button"
            className="admin-nav-group-title standalone"
            onClick={() => setOpenNavGroup((group) => group === "people" ? "" : "people")}
            aria-expanded={openNavGroup === "people"}
            title="People"
          >
            <UsersRound size={17} aria-hidden="true" />
            <span>PEOPLE</span>
            <ChevronDown size={14} className={openNavGroup === "people" ? "open" : ""} />
          </button>
          {openNavGroup === "people" && (
            <div className="admin-nav-group">
              <Link className={`admin-nav-link ${isEmployeeArea ? "active" : ""}`} to="/admin/employees" title="Employees" onClick={() => setMobileNavOpen(false)}>
                <UsersRound size={18} aria-hidden="true" /><span>Employees</span>
              </Link>
              <Link className={`admin-nav-link ${isTeamLeadArea ? "active" : ""}`} to="/admin/team-leads" title="Team Leads" onClick={() => setMobileNavOpen(false)}>
                <ShieldCheck size={18} aria-hidden="true" /><span>Team Leads</span>
              </Link>
              <Link className={`admin-nav-link ${isReportArea ? "active" : ""}`} to="/admin/reports" title="Reports" onClick={() => setMobileNavOpen(false)}>
                <BarChart3 size={18} aria-hidden="true" /><span>Reports</span>
              </Link>
            </div>
          )}

          <button
            type="button"
            className="admin-nav-group-title standalone"
            onClick={() => setOpenNavGroup((group) => group === "access" ? "" : "access")}
            aria-expanded={openNavGroup === "access"}
            title="Access"
          >
            <ShieldCheck size={17} aria-hidden="true" />
            <span>ACCESS</span>
            <ChevronDown size={14} className={openNavGroup === "access" ? "open" : ""} />
          </button>
          {openNavGroup === "access" && (
            <div className="admin-nav-group">
              <Link className={`admin-nav-link ${location.pathname === "/admin/access" ? "active" : ""}`} to="/admin/access" title="Access management" onClick={() => setMobileNavOpen(false)}>
                <UserPlus size={18} aria-hidden="true" /><span>Access Management</span>
              </Link>
              <Link className={`admin-nav-link ${location.pathname === "/admin/access/invitations" ? "active" : ""}`} to="/admin/access/invitations" title="Pending invitations" onClick={() => setMobileNavOpen(false)}>
                <Mail size={17} aria-hidden="true" /><span>Pending Invitations</span>
              </Link>
              <Link className={`admin-nav-link ${location.pathname === "/admin/access/project" ? "active" : ""}`} to="/admin/access/project" title="Project access" onClick={() => setMobileNavOpen(false)}>
                <FolderKanban size={17} aria-hidden="true" /><span>Project Access</span>
              </Link>
            </div>
          )}
          <div className="admin-sidebar-footer">
            <button
              type="button"
              className="admin-sidebar-logout"
              ref={logoutButtonRef}
              onClick={() => setLogoutConfirmationOpen(true)}
              title="Logout"
              aria-label="Logout"
              aria-haspopup="dialog"
              aria-expanded={logoutConfirmationOpen}
            >
              <LogOut size={18} aria-hidden="true" />
              <span>Logout</span>
            </button>
            <div className="admin-sidebar-note">
              <ShieldCheck size={15} aria-hidden="true" />
              <span>Admin-only workspace controls</span>
            </div>
          </div>
          {!sidebarCollapsed && (
            <div
              className="admin-sidebar-resize"
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize admin sidebar"
              tabIndex={0}
              onPointerDown={(event) => {
                resizeStart.current = { x: event.clientX, width: sidebarWidth };
                setIsResizing(true);
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowLeft") setSidebarWidth((width) => Math.max(200, width - 12));
                if (event.key === "ArrowRight") setSidebarWidth((width) => Math.min(340, width + 12));
              }}
            />
          )}
        </aside>

        {logoutConfirmationOpen && (
          <div
            className="admin-logout-backdrop"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setLogoutConfirmationOpen(false);
            }}
          >
            <section
              className="admin-logout-dialog"
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="admin-logout-title"
              aria-describedby="admin-logout-message"
            >
              <span className="admin-logout-icon"><LogOut size={20} aria-hidden="true" /></span>
              <h2 id="admin-logout-title">Confirm Logout?</h2>
              <p id="admin-logout-message">Are you sure you want to log out of your account?</p>
              <div className="admin-logout-actions">
                <button ref={logoutCancelButtonRef} type="button" className="cancel" onClick={() => setLogoutConfirmationOpen(false)}>Cancel</button>
                <button
                  type="button"
                  className="confirm"
                  onClick={() => {
                    setLogoutConfirmationOpen(false);
                    onLogout();
                  }}
                >
                  Logout
                </button>
              </div>
            </section>
          </div>
        )}

        <main className="admin-main">
          <Routes>
            <Route
              path="/admin/access"
              element={
                <section className="admin-page-section">
              <div className="admin-page-heading admin-refresh-heading">
                <div>
                  <p className="admin-eyebrow">PEOPLE & PERMISSIONS</p>
                  <h1>Access management</h1>
                  <p>Invite employees. Elevated roles require an Admin approval.</p>
                </div>
                <button
                  type="button"
                  className="admin-page-refresh"
                  onClick={refreshAccessManagement}
                  disabled={isLoading || requestsLoading}
                >
                  <RefreshCw size={15} className={isLoading || requestsLoading ? "admin-refresh-spin" : ""} aria-hidden="true" />
                  Refresh
                </button>
              </div>

              <div className="admin-content-grid">
                <section className="admin-panel">
                  <div className="admin-panel-heading">
                    <span className="admin-panel-icon">
                      <UserPlus size={19} aria-hidden="true" />
                    </span>
                    <div>
                      <h2>Grant workspace access</h2>
                      <p>An invitation link will be delivered to their email.</p>
                    </div>
                  </div>

                  {formError && (
                    <div className="admin-message error" role="alert">
                      {formError}
                    </div>
                  )}
                  {successMessage && (
                    <div className="admin-message success" role="status">
                      {successMessage}
                    </div>
                  )}

                  <form className="admin-invite-form" onSubmit={handleInvite}>
                    <label htmlFor="admin-invite-email">Work email</label>
                    <input
                      id="admin-invite-email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      placeholder="name@company.com"
                      required
                    />

                    <p className="admin-field-hint">
                      New invitations always create Employee accounts. Admin
                      and Team Lead roles are granted only through approval.
                    </p>

                    <button
                      className="admin-primary-button"
                      type="submit"
                      disabled={isSending}
                    >
                      {isSending ? "Sending invitation..." : "Send invitation"}
                      {!isSending && <ArrowRight size={17} aria-hidden="true" />}
                    </button>
                  </form>
                </section>

                <section className="admin-panel admin-invitations-panel">
                  <div className="admin-panel-heading">
                    <span className="admin-panel-icon">
                      <Mail size={19} aria-hidden="true" />
                    </span>
                    <div>
                      <h2>Sent employee invitations</h2>
                      <p>{invitations.length} awaiting acceptance</p>
                    </div>
                  </div>

                  {isLoading ? (
                    <p className="admin-empty-state">Loading invitations…</p>
                  ) : loadError ? (
                    <div className="admin-message error" role="alert">
                      {loadError}
                    </div>
                  ) : invitations.length === 0 ? (
                    <p className="admin-empty-state">
                      No pending invitations right now.
                    </p>
                  ) : (
                    <ul className="admin-invitation-list">
                      {invitations.map((invitation) => (
                        <li key={invitation.email}>
                          <span className="admin-invitation-avatar">
                            {(invitation.email?.[0] || "?").toUpperCase()}
                          </span>
                          <span className="admin-invitation-details">
                            <strong>{invitation.email}</strong>
                            <small>{roleLabels[invitation.role] || invitation.role}</small>
                          </span>
                          <span className="admin-invitation-expiry">
                            <Clock3 size={13} aria-hidden="true" />
                            {formatDate(invitation.expires_at)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
                  <section className="admin-panel admin-access-requests-panel" id="admin-pending-invitations">
                    <div className="admin-panel-heading">
                      <span className="admin-panel-icon">
                        <FolderKanban size={19} aria-hidden="true" />
                      </span>
                      <div>
                        <h2>Pending Invitations</h2>
                        <p>
                          Review Admin, Team Lead, and project access requests.
                        </p>
                      </div>
                      <button
                        type="button"
                        className="admin-request-refresh"
                        onClick={loadAccessRequests}
                        disabled={requestsLoading}
                        aria-label="Refresh access requests"
                      >
                        <RefreshCw size={15} className={requestsLoading ? "admin-refresh-spin" : ""} aria-hidden="true" />
                      </button>
                    </div>

                    {requestError && (
                      <div className="admin-message error" role="alert">
                        {requestError}
                      </div>
                    )}
                    {reviewMessage && (
                      <div className="admin-message success" role="status">
                        {reviewMessage}
                      </div>
                    )}

                    <div className="admin-request-filters">
                      <label>
                        Status
                        <select
                          value={requestFilter}
                          onChange={(event) => setRequestFilter(event.target.value)}
                        >
                          <option value="pending">Pending</option>
                          <option value="all">All Requests</option>
                          <option value="approved">Approved</option>
                          <option value="rejected">Rejected</option>
                        </select>
                      </label>
                      <label>
                        Request type
                        <select
                          value={requestTypeFilter}
                          onChange={(event) => setRequestTypeFilter(event.target.value)}
                        >
                          <option value="all">All types</option>
                          <option value="admin_access">Admin access</option>
                          <option value="team_lead">Team Lead role</option>
                          <option value="project_access">Project access</option>
                        </select>
                      </label>
                      <span>{visibleAccessRequests.length} requests</span>
                    </div>

                    {requestsLoading ? (
                      <p className="admin-empty-state">Loading access requests…</p>
                    ) : visibleAccessRequests.length === 0 ? (
                      <p className="admin-empty-state">
                        No requests match these filters.
                      </p>
                    ) : (
                      <ul className="admin-access-request-list">
                        {visibleAccessRequests.map((item) => (
                          <li key={item.id}>
                            <span className="admin-invitation-avatar">
                              {(item.requester_name?.[0] || "?").toUpperCase()}
                            </span>
                            <span className="admin-access-request-details">
                              <strong>{item.requester_name}</strong>
                              <small>
                                {item.employee_id || "Employee ID unavailable"} · {item.requester_email}
                              </small>
                            </span>
                            <span className="admin-access-request-scope">
                              {roleLabels[item.current_role] || "Employee"}
                              {" → "}
                              {item.request_type === "project_access"
                                ? "Project viewer"
                                : roleLabels[item.requested_role] || item.requested_role}
                            </span>
                            <span className="admin-access-request-scope">
                              {item.request_type === "project_access"
                                ? `View access · ${item.project_name || item.project_key}`
                                : "Role access"}
                            </span>
                            <span className={`admin-access-request-status ${item.status}`}>
                              {item.status}
                            </span>
                            <span className="admin-access-request-date">
                              {formatDate(item.requested_at)}
                            </span>
                            {item.status === "pending" && (
                              <span className="admin-access-request-actions">
                                <button
                                  type="button"
                                  className="approve"
                                  disabled={reviewingRequestId === item.id}
                                  onClick={() => handleReviewRequest(item, "approved")}
                                >
                                  <Check size={14} aria-hidden="true" />
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  className="reject"
                                  disabled={reviewingRequestId === item.id}
                                  onClick={() => handleReviewRequest(item, "rejected")}
                                >
                                  <X size={14} aria-hidden="true" />
                                  Reject
                                </button>
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                </section>
              }
            />
            <Route
              path="/admin/access/invitations"
              element={
                <section className="admin-page-section">
                  <div className="admin-page-heading admin-refresh-heading">
                    <div><p className="admin-eyebrow">ACCESS REQUESTS</p><h1>Pending Invitations</h1><p>Review incoming Admin, Team Lead, and project access requests.</p></div>
                    <button
                      type="button"
                      className="admin-page-refresh"
                      onClick={loadAccessRequests}
                      disabled={requestsLoading}
                    >
                      <RefreshCw size={15} className={requestsLoading ? "admin-refresh-spin" : ""} aria-hidden="true" />
                      Refresh
                    </button>
                  </div>
                  {requestError && <div className="admin-message error" role="alert">{requestError}</div>}
                  {reviewMessage && <div className="admin-message success" role="status">{reviewMessage}</div>}
                  <div className="admin-request-filters">
                    <label>Status<select value={requestFilter} onChange={(event) => setRequestFilter(event.target.value)}><option value="pending">Pending</option><option value="all">All Requests</option><option value="approved">Approved</option><option value="rejected">Rejected</option></select></label>
                    <label>Request type<select value={requestTypeFilter} onChange={(event) => setRequestTypeFilter(event.target.value)}><option value="all">All types</option><option value="admin_access">Admin access</option><option value="team_lead">Team Lead role</option><option value="project_access">Project access</option></select></label>
                    <span>{visibleAccessRequests.length} requests</span>
                  </div>
                  {requestsLoading ? <p className="admin-empty-state">Loading access requests…</p> : visibleAccessRequests.length ? (
                    <ul className="admin-access-request-list">
                      {visibleAccessRequests.map((item) => (
                        <li key={item.id}>
                          <span className="admin-invitation-avatar">{(item.requester_name?.[0] || "?").toUpperCase()}</span>
                          <span className="admin-access-request-details"><strong>{item.requester_name}</strong><small>{item.employee_id || "Employee ID unavailable"} · {item.requester_email}</small></span>
                          <span className="admin-access-request-scope">{item.request_type === "project_access" ? `View access · ${item.project_name || item.project_key}` : `${roleLabels[item.requested_role] || item.requested_role} role`}</span>
                          <span className={`admin-access-request-status ${item.status}`}>{item.status}</span>
                          {item.status === "pending" && <span className="admin-access-request-actions">
                            <button type="button" className="approve" disabled={reviewingRequestId === item.id} onClick={() => handleReviewRequest(item, "approved")}><Check size={14} />Approve</button>
                            <button type="button" className="reject" disabled={reviewingRequestId === item.id} onClick={() => handleReviewRequest(item, "rejected")}><X size={14} />Reject</button>
                          </span>}
                        </li>
                      ))}
                    </ul>
                  ) : <p className="admin-empty-state">No requests match these filters.</p>}
                </section>
              }
            />
            <Route path="/admin/access/project" element={<AdminProjectAccessPage />} />
            <Route path="/admin/trash" element={<TrashPage />} />
            <Route
              path="/admin/projects/:projectId/sprints/:sprintId"
              element={<AdminSprintOverview />}
            />
            <Route
              path="/admin/projects/:projectId"
              element={<AdminProjectOverview />}
            />
            <Route path="/admin/projects" element={<AdminProjectsDashboard />} />
            <Route path="/admin/sprints" element={<AdminSprintsPage />} />
            <Route path="/admin/employees/:employeeId" element={<AdminMemberProfile />} />
            <Route path="/admin/employees" element={<AdminEmployeesPage />} />
            <Route path="/admin/team-leads/:employeeId" element={<AdminMemberProfile />} />
            <Route
              path="/admin/team-leads"
              element={<AdminEmployeesPage role="team_lead" />}
            />
            <Route
              path="/admin/reports"
              element={<AdminReportsPage currentUser={currentUser} />}
            />
            <Route
              path="/admin/profile"
              element={<AdminProfileRoute currentUser={currentUser} onLogout={onLogout} />}
            />
            <Route path="/admin" element={<AdminOverviewPage />} />
            <Route path="/admin/*" element={<AdminProjectsDashboard />} />
          </Routes>
        </main>
      </div>
    </div>
  );
};

export default AdminPortal;
