import { lazy, Suspense, useEffect, useState } from "react";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";

import { authClient } from "./Components/Auth/authApi";
import LoadingScreen from "./Components/LoadingScreen";
import ChatWindowHost from "./Components/PrivateChat/ChatWindowHost";
import "./App.css";
const Navbar = lazy(() => import("./Components/NavBar/Navbar/navbar"));
const MainSidebar = lazy(() => import("./Components/SideBar/MainSideBar/Mainsidebar/mainsidebar"));
const TrackerSidebar = lazy(() => import("./Components/SideBar/MainSideBar/Tracker/trackersidebar"));
const KnowledgeSidebar = lazy(() => import("./Components/SideBar/MainSideBar/Knowledge/knowledgesidebar"));
const PeopleSidebar = lazy(() => import("./Components/SideBar/MainSideBar/People/peoplesidebar"));
const SubSidebar = lazy(() => import("./Components/SideBar/MainSideBar/Work/worksidebar"));
const Dashboard = lazy(() => import("./Components/SideBar/SubSideBar/HomePage/DashBoard/dashboard"));
const Inbox = lazy(() => import("./Components/SideBar/SubSideBar/Inbox/inbox"));
const SprintOverviewPage = lazy(() =>
  import("./Components/SideBar/SubSideBar/MyTasks/TaskHeader/SprintOverview/sprintoverview").then(
    (module) => ({ default: module.SprintOverviewPage })
  )
);
const PeoplePage = lazy(() => import("./Components/SideBar/SubSideBar/People/people"));
const Backlog = lazy(() => import("./Components/SideBar/SubSideBar/MyTasks/Backlog/Backlog"));
const TaskPermalink = lazy(() => import("./Components/SideBar/SubSideBar/MyTasks/Backlog/TaskPermalink"));
const MyTasksScreen = lazy(() => import("./Components/SideBar/SubSideBar/MyTasks/MyTasksScreen"));
const Projects = lazy(() => import("./Components/SideBar/SubSideBar/Projects/projects"));
const ProjectDetails = lazy(() => import("./Components/SideBar/SubSideBar/Projects/ProjectDetails"));
const Portfolios = lazy(() => import("./Components/SideBar/SubSideBar/Portfolios/Portfolios"));
const MeetingsPage = lazy(() => import("./Components/SideBar/SubSideBar/Meetings/MeetingsPage"));
const Reports = lazy(() => import("./Components/SideBar/SubSideBar/Report/Reports"));
const Resourcing = lazy(() => import("./Components/SideBar/SubSideBar/Resourcing/resourcing"));
const ProfilePage = lazy(() => import("./Components/NavBar/Profile/profilepage"));
const Signin = lazy(() => import("./Components/Auth/SignIn/signin"));
const Signup = lazy(() => import("./Components/Auth/SignUp/signup"));
const ForgotPassword = lazy(() => import("./Components/Auth/ForgotPass/forgotpassword"));
const AcceptInvite = lazy(() => import("./Components/Auth/AcceptInvite"));
const GoalsPage = lazy(() => import("./Components/SideBar/SubSideBar/Goals/GoalsPage"));
const AdminPortal = lazy(() => import("./Components/Admin/AdminPortal"));
const TrashPage = lazy(() => import("./Components/Trash/TrashPage"));

const isAllowedRouteForRole = (pathname, role) => {
  const path = pathname.replace(/\/+$/, "") || "/";
  const isAdminRoute = /^\/admin(?:\/|$)/.test(path);
  if (role === "admin") return isAdminRoute;
  if (isAdminRoute) return false;
  if (/^\/(profile|settings)(\/|$)/.test(path)) return true;
  return ["admin", "team_lead", "user"].includes(role);
};

const getRoleHome = (role) => {
  if (role === "admin") return "/admin";
  if (role === "team_lead") return "/work/portfolios";
  if (role === "user") return "/strategy/reports";
  return "/home";
};

const preloadMyTasks = () => {
  import("./Components/SideBar/SubSideBar/MyTasks/MyTasksScreen");
  import("./Components/SideBar/SubSideBar/MyTasks/Backlog/Backlog");
};

const clearStoredAuth = () => {
  try {
    sessionStorage.removeItem("token");
    sessionStorage.removeItem("user");
  } catch (error) {
    console.warn("Unable to clear session authentication.", error);
  }
  try {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
  } catch (error) {
    console.warn("Unable to clear remembered authentication.", error);
  }
};

const PeopleRouteWrapper = ({
  theme,
  onTabChange,
  currentUser,
  rolePermissions,
}) => {
  const { subTab } = useParams();
  const validTab =
    ["teams", "invitations", "team-chat", "team-leads-chat"].includes(subTab)
      ? subTab
      : "members";
  return (
    <PeoplePage
      theme={theme}
      activeTab={validTab}
      onTabChange={onTabChange}
      currentUser={currentUser}
      rolePermissions={rolePermissions}
    />
  );
};

const AppContent = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const normalizedPath = location.pathname.replace(/\/+$/, "") || "/";
  const [theme, setTheme] = useState(() => {
    return "dark";
  });

  const [currentUser, setCurrentUser] = useState(() => {
    try {
      const sessionToken = sessionStorage.getItem("token");
      const rememberedToken = localStorage.getItem("token");
      if (sessionToken && rememberedToken && sessionToken !== rememberedToken) {
        localStorage.removeItem("token");
        localStorage.removeItem("user");
      }

      const token = sessionToken || rememberedToken;
      if (!token || token === "nexus-guest-token" || token.includes("demo-token")) {
        clearStoredAuth();
        return null;
      }
      const storedUser =
        sessionStorage.getItem("user") ||
        (rememberedToken === token ? localStorage.getItem("user") : null);
      if (!storedUser) {
        clearStoredAuth();
        return null;
      }
      const parsed = JSON.parse(storedUser);
      if (parsed?.email === "guest@nexusapp.io") {
        clearStoredAuth();
        return null;
      }
      if (!sessionToken) sessionStorage.setItem("token", token);
      if (!sessionStorage.getItem("user")) {
        sessionStorage.setItem("user", storedUser);
      }
      return parsed;
    } catch (error) {
      console.warn("Unable to restore the signed-in user.", error);
      clearStoredAuth();
      return null;
    }
  });

  useEffect(() => {
    // Preload MyTasksScreen in background so navigation is instant
    if (typeof window !== "undefined" && "requestIdleCallback" in window) {
      window.requestIdleCallback(preloadMyTasks);
    } else {
      const timer = setTimeout(preloadMyTasks, 400);
      return () => clearTimeout(timer);
    }
  }, []);

  const isAuthenticated = Boolean(
    currentUser &&
    sessionStorage.getItem("token") &&
    sessionStorage.getItem("token") !== "nexus-guest-token" &&
    !sessionStorage.getItem("token").includes("demo-token")
  );

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    document.body.setAttribute("data-theme", theme);
  }, [theme]);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [workSidebarWidth, setWorkSidebarWidth] = useState(() => {
    const savedWidth = localStorage.getItem("nexus_work_sidebar_width");
    const width = Number(savedWidth);
    return savedWidth && Number.isFinite(width)
      ? Math.min(360, Math.max(190, width))
      : 240;
  });

  const [activeItem, setActiveItem] = useState("work");
  const [activeSubItem, setActiveSubItem] = useState("home");
  const [trackerView, setTrackerView] = useState("Goals");
  const [peopleTab, setPeopleTab] = useState("members");

  useEffect(() => {
    localStorage.setItem("nexus_work_sidebar_width", String(workSidebarWidth));
  }, [workSidebarWidth]);

  const currentView = (() => {
    const pathname = location.pathname.toLowerCase();
    if (pathname.startsWith("/profile")) return "profile";
    if (pathname.startsWith("/settings")) return "settings";
    if (pathname === "/" || pathname === "/home") {
      const saved = sessionStorage.getItem("current_view");
      if (saved === "profile" || saved === "settings") return saved;
    }
    return "dashboard";
  })();
  const profileTab = (() => {
    const path = location.pathname.toLowerCase();
    const profileTabs = ["personal", "notifications", "timezone", "password", "session"];
    const routeTab = path.split("/").filter(Boolean)[1];

    if (path.startsWith("/settings")) {
      return profileTabs.includes(routeTab) ? routeTab : "notifications";
    }
    if (path.startsWith("/profile")) {
      return profileTabs.includes(routeTab)
        ? routeTab
        : sessionStorage.getItem("profile_tab") || "personal";
    }
    if (path === "/" || path === "/home") {
      const savedView = sessionStorage.getItem("current_view");
      if (savedView === "profile" || savedView === "settings") {
        return sessionStorage.getItem("profile_tab") || (savedView === "settings" ? "notifications" : "personal");
      }
    }
    return sessionStorage.getItem("profile_tab") || "personal";
  })();
  const [profileName, setProfileName] = useState(() => {
    try {
      const stored = sessionStorage.getItem("user");
      if (stored) {
        const parsed = JSON.parse(stored);
        return parsed?.name || parsed?.username || "";
      }
    } catch (error) {
      console.warn("Unable to restore the profile name.", error);
    }
    return "";
  });
  const [profilePhoto, setProfilePhoto] = useState(() => {
    try {
      const stored = sessionStorage.getItem("user");
      if (!stored) return "";
      const parsed = JSON.parse(stored);
      return parsed?.photo || parsed?.avatar || "";
    } catch {
      return "";
    }
  });
  const [rolePermissions, setRolePermissions] = useState(null);
  const currentUserId = currentUser?.id;

  useEffect(() => {
    if (!isAuthenticated) return undefined;

    let isCurrent = true;
    const loadRolePermissions = () => {
      authClient.get("/permissions/")
        .then(({ data }) => {
          if (isCurrent) {
            const role = data.current_role || "user";
            setRolePermissions({ ...(data.policies?.[role] || {}), current_role: role });
            setCurrentUser((user) => {
              if (!user) return user;
              const updated = { ...user, role };
              sessionStorage.setItem("user", JSON.stringify(updated));
              return updated;
            });
          }
        })
        .catch((error) => {
          console.warn("[Permissions] Unable to load the current role policy.", error);
          setCurrentUser((user) => {
            if (!user) return user;
            const updated = { ...user, role: "user" };
            sessionStorage.setItem("user", JSON.stringify(updated));
            return updated;
          });
          setRolePermissions({ current_role: "user" });
        });
    };
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") loadRolePermissions();
    };
    loadRolePermissions();
    window.addEventListener("focus", loadRolePermissions);
    document.addEventListener("visibilitychange", refreshWhenVisible);

    return () => {
      isCurrent = false;
      window.removeEventListener("focus", loadRolePermissions);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [isAuthenticated, currentUserId]);

  const isAuthRoute =
    location.pathname === "/signin" ||
    location.pathname === "/login" ||
    location.pathname === "/signup" ||
    location.pathname === "/forgot-password" ||
    location.pathname === "/accept-invite";

  
  useEffect(() => {
    if (!isAuthenticated && !isAuthRoute) {
      navigate("/signin", { replace: true, state: { from: location.pathname } });
    } else if (isAuthenticated && (location.pathname === "/signin" || location.pathname === "/login")) {
      navigate(currentUser?.role === "admin" ? "/admin" : "/home", { replace: true });
    }
  }, [isAuthenticated, isAuthRoute, location.pathname, navigate, currentUser?.role]);

  useEffect(() => {
    if (location.pathname.startsWith("/profile")) {
      sessionStorage.setItem("current_view", "profile");
      const parts = location.pathname.split("/").filter(Boolean);
      const sub = parts[1];
      if (sub && ["personal", "notifications", "timezone", "password", "session"].includes(sub)) {
        sessionStorage.setItem("profile_tab", sub);
      }
    } else if (location.pathname.startsWith("/settings")) {
      sessionStorage.setItem("current_view", "settings");
      const parts = location.pathname.split("/").filter(Boolean);
      const sub = parts[1];
      if (sub && ["personal", "notifications", "timezone", "password", "session"].includes(sub)) {
        sessionStorage.setItem("profile_tab", sub);
      } else {
        sessionStorage.setItem("profile_tab", "notifications");
      }
    } else if (location.pathname !== "/" && location.pathname !== "/home") {
      sessionStorage.removeItem("current_view");
      sessionStorage.removeItem("profile_tab");
    }
  }, [location.pathname]);



  const isTasksRoute =
    location.pathname === "/work/tasks" ||
    location.pathname === "/tasks" ||
    location.pathname.startsWith("/work/tasks/") ||
    location.pathname.startsWith("/tasks/");
  const isBacklogRoute = location.pathname === "/work/backlog" || location.pathname === "/backlog";
  const isActiveSprintRoute = location.pathname === "/work/active-sprint" || location.pathname === "/active-sprint";
  const isAllSprintsRoute = location.pathname === "/work/all-sprints" || location.pathname === "/all-sprints";
  const isSprintOverviewRoute = location.pathname === "/sprint-overview";
  const isInboxRoute = location.pathname === "/work/inbox" || location.pathname === "/inbox";
  const isProjectsRoute = location.pathname === "/work/projects" ||
    location.pathname.startsWith("/work/projects/") ||
    location.pathname === "/projects" ||
    location.pathname.startsWith("/projects/");
  const isPortfoliosRoute = location.pathname === "/work/portfolios" || location.pathname === "/portfolios";
  const isTrashRoute = normalizedPath === "/trash";
  const isGoalsRoute = location.pathname === "/strategy/goals" || location.pathname === "/goals";
  const isStrategyMapRoute = location.pathname === "/strategy/strategy-map" || location.pathname === "/strategy-map";
  const isTeamGoalsRoute = location.pathname === "/strategy/team-goals" || location.pathname === "/team-goals";
  const isReportsRoute = location.pathname === "/strategy/reports" || location.pathname === "/reports" || location.pathname === "/strategy/reporting" || location.pathname === "/reporting";
  const isResourcingRoute = location.pathname === "/strategy/resourcing" || location.pathname === "/resourcing";
  const isPeopleRoute = location.pathname.startsWith("/people");
  const isKnowledgeRoute = normalizedPath === "/knowledge" || normalizedPath === "/meetings";

  const isWorkSubRoute = isTasksRoute || isBacklogRoute || isActiveSprintRoute || isAllSprintsRoute || isSprintOverviewRoute || isInboxRoute || isProjectsRoute || isPortfoliosRoute || isTrashRoute;
  const isStrategySubRoute = isGoalsRoute || isStrategyMapRoute || isTeamGoalsRoute || isReportsRoute || isResourcingRoute;
  const isHomeRoute = normalizedPath === "/" || normalizedPath === "/home";
  const selectedActiveItem = isWorkSubRoute ? "work" : isStrategySubRoute ? "strategy" : isPeopleRoute ? "people" : isKnowledgeRoute ? "knowledge" : isHomeRoute && currentView === "dashboard" ? "work" : activeItem;
  const selectedActiveSubItem = isInboxRoute
    ? "inbox"
    : isTrashRoute
      ? "trash"
    : isProjectsRoute
      ? "projects"
      : isPortfoliosRoute
        ? "portfolios"
        : isActiveSprintRoute
          ? "active-sprint"
          : isAllSprintsRoute
            ? "all-sprints"
            : isBacklogRoute
              ? "backlog"
              : isTasksRoute || isSprintOverviewRoute
                ? "tasks"
              : isHomeRoute && currentView === "dashboard"
                ? "home"
                : activeSubItem;

  const handleMainItemSelect = (item) => {
    setActiveItem(item);
    if (item === "work") {
      // Determine target work route based on current state or activeSubItem
      const targetSub = selectedActiveSubItem || "home";
      if (targetSub === "projects" || isProjectsRoute) {
        navigate("/work/projects");
      } else if (targetSub === "portfolios" || isPortfoliosRoute) {
        navigate("/work/portfolios");
      } else if (targetSub === "tasks" || isTasksRoute) {
        navigate("/work/tasks");
      } else if (targetSub === "backlog" || isBacklogRoute) {
        navigate("/work/backlog");
      } else if (targetSub === "active-sprint" || isActiveSprintRoute) {
        navigate("/work/active-sprint");
      } else if (targetSub === "all-sprints" || isAllSprintsRoute) {
        navigate("/work/all-sprints");
      } else if (targetSub === "inbox" || isInboxRoute) {
        navigate("/work/inbox");
      } else if (targetSub === "trash" || isTrashRoute) {
        navigate("/trash");
      } else {
        setActiveSubItem("home");
        navigate("/");
      }
    } else if (item === "strategy") {
      // Determine target strategy route based on current state or trackerView
      if (trackerView === "Resourcing" || isResourcingRoute) {
        navigate("/strategy/resourcing");
      } else if (trackerView === "Reports" || isReportsRoute) {
        navigate("/strategy/reports");
      } else {
        setTrackerView("Goals");
        navigate("/strategy/goals");
      }
    } else if (item === "people") {
      setActiveItem("people");
      if (peopleTab === "teams") {
        navigate("/people/teams");
      } else if (peopleTab === "invitations") {
        navigate("/people/invitations");
      } else if (peopleTab === "workspace") {
        navigate("/people/workspace");
      } else {
        navigate("/people");
      }
    } else if (item === "knowledge") {
      setActiveItem("knowledge");
      navigate("/knowledge");
    } else {
      navigate("/");
    }
  };

  const handleHomeClick = () => {
    sessionStorage.removeItem("current_view");
    sessionStorage.removeItem("profile_tab");
    setActiveItem("work");
    setActiveSubItem("home");
    navigate("/home");
  };

  const handleSubItemSelect = (item) => {
    setActiveSubItem(item);
    if (item === "tasks") {
      navigate("/work/tasks");
      return;
    }
    if (item === "backlog") {
      navigate("/work/backlog");
      return;
    }
    if (item === "active-sprint") {
      navigate("/work/active-sprint");
      return;
    }
    if (item === "all-sprints") {
      navigate("/work/all-sprints");
      return;
    }
    if (item === "inbox") {
      navigate("/work/inbox");
      return;
    }
    if (item === "projects") {
      navigate("/work/projects");
      return;
    }
    if (item === "portfolios") {
      navigate("/work/portfolios");
      return;
    }
    if (item === "trash") {
      navigate("/trash");
      return;
    }
    navigate("/home");
  };

  const handleLogout = () => {
    sessionStorage.removeItem("token");
    sessionStorage.removeItem("user");
    sessionStorage.removeItem("session_ip");
    sessionStorage.removeItem("session_login_time");
    sessionStorage.removeItem("current_view");
    sessionStorage.removeItem("profile_tab");
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    setCurrentUser(null);
    setRolePermissions(null);
    setProfileName("");
    setActiveItem("work");
    setActiveSubItem("home");
    navigate("/signin");
  };

  const handleSelectSuggestion = (suggestion) => {
    sessionStorage.removeItem("current_view");
    sessionStorage.removeItem("profile_tab");
    const s = (suggestion || "").toLowerCase();
    if (s.includes("task")) {
      setActiveItem("work");
      setActiveSubItem("tasks");
      navigate("/work/tasks");
    } else if (s.includes("backlog")) {
      setActiveItem("work");
      setActiveSubItem("backlog");
      navigate("/work/backlog");
    } else if (s.includes("inbox")) {
      setActiveItem("work");
      setActiveSubItem("inbox");
      navigate("/work/inbox");
    } else if (s.includes("knowledge") || s.includes("doc") || s.includes("meeting")) {
      setActiveItem("knowledge");
      navigate("/knowledge");
    } else if (s.includes("report") || s.includes("reporting")) {
      setActiveItem("strategy");
      setTrackerView("Reports");
      navigate("/strategy/reports");
    } else if (s.includes("goal")) {
      setActiveItem("strategy");
      setTrackerView("Goals");
      navigate("/strategy/goals");
    } else if (s.includes("project")) {
      setActiveItem("work");
      setActiveSubItem("projects");
      navigate("/work/projects");
    } else if (s.includes("portfolio")) {
      setActiveItem("work");
      setActiveSubItem("portfolios");
      navigate("/work/portfolios");
    } else if (s.includes("people") || s.includes("member") || s.includes("team")) {
      setActiveItem("people");
      setPeopleTab("members");
      navigate("/people");
    } else {
      setActiveItem("work");
      setActiveSubItem("home");
      navigate("/home");
    }
  };

  const handleCreateClick = () => {
    sessionStorage.removeItem("current_view");
    sessionStorage.removeItem("profile_tab");
    setActiveItem("work");
    setActiveSubItem("tasks");
    navigate("/work/tasks");
  };

  const handleLoginSuccess = (data) => {
    const user = data?.user || data?.data?.user || {
      name: data?.name || data?.email?.split("@")[0] || "User",
      email: data?.email,
    };
    const token = data?.token || data?.jwt || data?.accessToken;
    const name = user?.name || user?.username || user?.email || "User";
    sessionStorage.setItem("user", JSON.stringify(user));
    if (token) {
      sessionStorage.setItem("token", token);
    }
    if (data?.rememberMe && token) {
      localStorage.setItem("token", token);
      localStorage.setItem("user", JSON.stringify(user));
    } else {
      localStorage.removeItem("token");
      localStorage.removeItem("user");
    }
    if (data?.ip) {
      sessionStorage.setItem("session_ip", data.ip);
    }
    sessionStorage.setItem("session_login_time", new Date().toISOString());
    sessionStorage.removeItem("current_view");
    sessionStorage.removeItem("profile_tab");
    setCurrentUser(user);
    setRolePermissions(null);
    setProfileName(name);
    setActiveItem("work");
    setActiveSubItem("home");
    const invitationToken = new URLSearchParams(location.search).get("invite");
    if (invitationToken) {
      navigate(`/accept-invite?token=${encodeURIComponent(invitationToken)}`);
    } else if (user?.role === "admin") {
      navigate("/admin");
    } else {
      const requestedPath = location.state?.from;
      navigate(
        typeof requestedPath === "string" && requestedPath.startsWith("/")
          ? requestedPath
          : "/home"
      );
    }
  };


  const handleSignupSuccess = (data) => {
    if (data?.invitation_accepted && data?.token && data?.user) {
      localStorage.removeItem("token");
      localStorage.removeItem("user");
      sessionStorage.setItem("token", data.token);
      sessionStorage.setItem("user", JSON.stringify(data.user));
      setCurrentUser(data.user);
      setRolePermissions(null);
      setProfileName(data.user.name || data.user.username || data.user.email || "User");
      navigate("/");
      return;
    }
    // Clear any active session so the user must sign in explicitly
    sessionStorage.removeItem("user");
    sessionStorage.removeItem("token");
    localStorage.removeItem("user");
    localStorage.removeItem("token");
    setCurrentUser(null);
    const registeredEmail = data?.email || data?.user?.email || "";
    navigate("/signin", {
      state: {
        email: registeredEmail,
        message: "Account created successfully! Please sign in with your credentials.",
      },
    });
  };

  const handleInvitationAccepted = (user) => {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    sessionStorage.setItem("user", JSON.stringify(user));
    setCurrentUser(user);
    setRolePermissions(null);
    setProfileName(user.name || user.username || user.email || "User");
    navigate("/");
  };

  if (isAuthRoute) {
    return (
      <div className="app" data-theme={theme}>
        <Routes>
          <Route
            path="/signin"
            element={
              <Suspense fallback={<LoadingScreen />}>
                <Signin
                  onNavigateToSignup={() => {
                    const invitationToken = new URLSearchParams(location.search).get("invite");
                    navigate(invitationToken ? `/signup?invite=${encodeURIComponent(invitationToken)}` : "/signup");
                  }}
                  onNavigateToForgotPassword={() => navigate("/forgot-password")}
                  onLoginSuccess={handleLoginSuccess}
                  theme={theme}
                />
              </Suspense>
            }
          />
          <Route
            path="/login"
            element={
              <Suspense fallback={<LoadingScreen />}>
                <Signin
                  onNavigateToSignup={() => {
                    const invitationToken = new URLSearchParams(location.search).get("invite");
                    navigate(invitationToken ? `/signup?invite=${encodeURIComponent(invitationToken)}` : "/signup");
                  }}
                  onNavigateToForgotPassword={() => navigate("/forgot-password")}
                  onLoginSuccess={handleLoginSuccess}
                  theme={theme}
                />
              </Suspense>
            }
          />
          <Route
            path="/signup"
            element={
              <Suspense fallback={<LoadingScreen />}>
                <Signup
                  onNavigateToSignin={() => {
                    const invitationToken = new URLSearchParams(location.search).get("invite");
                    navigate(invitationToken ? `/signin?invite=${encodeURIComponent(invitationToken)}` : "/signin");
                  }}
                  onSignupSuccess={handleSignupSuccess}
                  theme={theme}
                />
              </Suspense>
            }
          />
          <Route
            path="/accept-invite"
            element={
              <Suspense fallback={<LoadingScreen />}>
                <AcceptInvite
                  isAuthenticated={isAuthenticated}
                  onInvitationAccepted={handleInvitationAccepted}
                  theme={theme}
                />
              </Suspense>
            }
          />
          <Route
            path="/forgot-password"
            element={
              <Suspense fallback={<LoadingScreen />}>
                <ForgotPassword
                  onNavigateToSignin={(authData) =>
                    navigate("/signin", authData ? { state: authData } : undefined)
                  }
                  theme={theme}
                />
              </Suspense>
            }
          />
        </Routes>
      </div>
    );
  }


  if (!isAuthenticated) {
    return <Navigate to="/signin" replace state={{ from: location.pathname }} />;
  }

  if (rolePermissions === null) {
    return <LoadingScreen message="Loading workspace access..." />;
  }

  const effectiveRole = rolePermissions.current_role || currentUser?.role || "user";
  if (!isAllowedRouteForRole(location.pathname, effectiveRole)) {
    return <Navigate to={getRoleHome(effectiveRole)} replace />;
  }

  if (effectiveRole === "admin") {
    return (
      <Suspense fallback={<LoadingScreen message="Loading Admin Dashboard..." />}>
        <AdminPortal currentUser={currentUser} onLogout={handleLogout} />
      </Suspense>
    );
  }

  return (
    <div className="app" data-theme={theme}>

      {/* TOP NAVBAR */}
      <Suspense fallback={<LoadingScreen />}>
        <Navbar
          profileName={profileName}
          profilePhoto={profilePhoto}
          currentUser={currentUser}
          isAuthenticated={isAuthenticated}
          canManageTeam
          canInviteElevatedRoles
          theme={theme}
          onThemeChange={setTheme}
          onHomeClick={handleHomeClick}
          onMenuClick={() => setSidebarOpen(!sidebarOpen)}
          onProfileClick={() => {
            sessionStorage.setItem("current_view", "profile");
            sessionStorage.setItem("profile_tab", "personal");
            navigate("/profile/personal");
          }}
          onSettingsClick={() => {
            sessionStorage.setItem("current_view", "settings");
            sessionStorage.setItem("profile_tab", "notifications");
            navigate("/settings/notifications");
          }}
          onSignInClick={() => navigate("/signin")}
          onSignUpClick={() => navigate("/signup")}
          onSignOutClick={handleLogout}
          onSelectSuggestion={handleSelectSuggestion}
          onCreateClick={handleCreateClick}
        />
      </Suspense>

      {currentView === "profile" || currentView === "settings" ? (
        <Suspense fallback={<LoadingScreen />}>
          <ProfilePage
            onBack={() => {
              sessionStorage.removeItem("current_view");
              sessionStorage.removeItem("profile_tab");
              setActiveItem("work");
              setActiveSubItem("home");
              navigate("/home");
            }}
            activeTab={profileTab}
            setActiveTab={(tab) => {
              sessionStorage.setItem("profile_tab", tab);
              const base = currentView === "settings" ? "/settings" : "/profile";
              navigate(`${base}/${tab}`);
            }}
            profileName={profileName}
            onProfileNameChange={setProfileName}
            profilePhoto={profilePhoto}
            onProfilePhotoChange={setProfilePhoto}
            theme={theme}
            onThemeChange={setTheme}
            onLogout={handleLogout}
            currentUser={currentUser}
          />
        </Suspense>
      ) : (
        <div className="app-body">

          {/* MAIN SIDEBAR */}
          <div
            className={`sidebar-wrapper ${
              sidebarOpen ? "open" : "closed"
            }`}
          >
            <Suspense fallback={<LoadingScreen />}>
              <MainSidebar
                activeItem={selectedActiveItem}
                setActiveItem={handleMainItemSelect}
                onLogout={handleLogout}
              />
            </Suspense>
          </div>

          {/* SUB SIDEBAR */}
          {selectedActiveItem === "work" && (
            <div
              className={`sub-wrapper work-sub-wrapper ${
                sidebarOpen ? "open" : "closed"
              }`}
              style={{ "--work-sub-sidebar-width": `${workSidebarWidth}px` }}
            >
              <Suspense fallback={<LoadingScreen />}>
                <SubSidebar
                  activeMenu={selectedActiveSubItem}
                  onMenuSelect={handleSubItemSelect}
                  currentUser={currentUser}
                  sidebarWidth={workSidebarWidth}
                  onSidebarWidthChange={setWorkSidebarWidth}
                />
              </Suspense>
            </div>
          )}

          {selectedActiveItem === "strategy" && (
            <div
              className={`sub-wrapper ${
                sidebarOpen ? "open" : "closed"
              }`}
            >
              <Suspense fallback={<LoadingScreen />}>
                <TrackerSidebar
                  selectedItem={
                    isResourcingRoute
                      ? "Resourcing"
                      : isReportsRoute
                      ? "Reports"
                      : isGoalsRoute || isStrategyMapRoute || isTeamGoalsRoute
                          ? "Goals"
                          : trackerView
                  }
                  onSelectionChange={(item) => {
                    if (item === "Goals") {
                      setTrackerView("Goals");
                      navigate("/strategy/goals");
                    } else if (item === "Strategy map") {
                      setTrackerView("Strategy map");
                      navigate("/strategy/strategy-map");
                    } else if (item === "Team goals") {
                      setTrackerView("Team goals");
                      navigate("/strategy/team-goals");
                    } else if (item === "Reports") {
                      setTrackerView("Reports");
                      navigate("/strategy/reports");
                    } else if (item === "Resourcing") {
                      setTrackerView("Resourcing");
                      navigate("/strategy/resourcing");
                    } else {
                      setTrackerView("Reports");
                      navigate("/strategy/reports");
                    }
                  }}
                />
              </Suspense>
            </div>
          )}

          {selectedActiveItem === "knowledge" && (
            <div
              className={`sub-wrapper ${
                sidebarOpen ? "open" : "closed"
              }`}
            >
              <Suspense fallback={<LoadingScreen />}>
                <KnowledgeSidebar />
              </Suspense>
            </div>
          )}

          {selectedActiveItem === "people" && (
            <div
              className={`sub-wrapper ${
                sidebarOpen ? "open" : "closed"
              }`}
            >
              <Suspense fallback={<LoadingScreen />}>
                <PeopleSidebar
                  activeItem={
                    location.pathname === "/people/team-chat"
                      ? "Team Chat"
                      : location.pathname === "/people/team-leads-chat"
                        ? "Team Leads Chat"
                        : location.pathname === "/people/teams"
                      ? "Teams"
                      : location.pathname === "/people/invitations"
                        ? "Invitations"
                        : peopleTab === "teams"
                          ? "Teams"
                          : peopleTab === "invitations"
                            ? "Invitations"
                            : "Members"
                  }
                  currentUser={currentUser}
                  rolePermissions={rolePermissions}
                  onNavigate={(item) => {
                    if (item === "Teams") {
                      setPeopleTab("teams");
                      navigate("/people/teams");
                    } else if (item === "Invitations") {
                      setPeopleTab("invitations");
                      navigate("/people/invitations");
                    } else if (item === "Team Chat") {
                      setPeopleTab("team-chat");
                      navigate("/people/team-chat");
                    } else if (item === "Team Leads Chat") {
                      setPeopleTab("team-leads-chat");
                      navigate("/people/team-leads-chat");
                    } else {
                      setPeopleTab("members");
                      navigate("/people");
                    }
                  }}
                />
              </Suspense>
            </div>
          )}

          {/* MAIN CONTENT */}
          <div className="main-content">
            <Suspense fallback={<LoadingScreen message="Loading page..." />}>
              <Routes>
              <Route path="/" element={<Dashboard profileName={profileName} currentUser={currentUser} />} />
              <Route path="/home" element={<Dashboard profileName={profileName} currentUser={currentUser} />} />
              <Route path="/work/tasks" element={<Suspense fallback={<div className="backlog-skeleton-wrapper" style={{ padding: 24 }}><div className="backlog-skeleton-card"><div className="backlog-skeleton-header" /><div className="backlog-skeleton-row" /><div className="backlog-skeleton-row" /></div></div>}><MyTasksScreen rolePermissions={rolePermissions} currentUser={currentUser} /></Suspense>} />
              <Route path="/work/tasks/:taskKey" element={<Suspense fallback={<LoadingScreen message="Loading task..." />}><TaskPermalink /></Suspense>} />
              <Route path="/tasks/:taskKey" element={<Suspense fallback={<LoadingScreen message="Loading task..." />}><TaskPermalink /></Suspense>} />
              <Route path="/tasks" element={<Suspense fallback={<div className="backlog-skeleton-wrapper" style={{ padding: 24 }}><div className="backlog-skeleton-card"><div className="backlog-skeleton-header" /><div className="backlog-skeleton-row" /><div className="backlog-skeleton-row" /></div></div>}><MyTasksScreen rolePermissions={rolePermissions} currentUser={currentUser} /></Suspense>} />
              <Route path="/work/backlog" element={<Suspense fallback={<LoadingScreen />}><Backlog defaultTab="Backlog" rolePermissions={rolePermissions} currentUser={currentUser} /></Suspense>} />
              <Route path="/backlog" element={<Suspense fallback={<LoadingScreen />}><Backlog defaultTab="Backlog" rolePermissions={rolePermissions} currentUser={currentUser} /></Suspense>} />
              <Route path="/work/active-sprint" element={<Suspense fallback={<LoadingScreen />}><Backlog defaultTab="Active Sprint" rolePermissions={rolePermissions} currentUser={currentUser} /></Suspense>} />
              <Route path="/active-sprint" element={<Suspense fallback={<LoadingScreen />}><Backlog defaultTab="Active Sprint" rolePermissions={rolePermissions} currentUser={currentUser} /></Suspense>} />
              <Route path="/work/all-sprints" element={<Suspense fallback={<LoadingScreen />}><Backlog defaultTab="All Sprints" rolePermissions={rolePermissions} currentUser={currentUser} /></Suspense>} />
              <Route path="/all-sprints" element={<Suspense fallback={<LoadingScreen />}><Backlog defaultTab="All Sprints" rolePermissions={rolePermissions} currentUser={currentUser} /></Suspense>} />
              <Route path="/sprint-overview" element={<SprintOverviewPage />} />
              <Route path="/work/inbox" element={<Inbox theme={theme} />} />
              <Route path="/inbox" element={<Inbox theme={theme} />} />
              <Route path="/work/projects" element={<Suspense fallback={<LoadingScreen message="Loading projects..." />}><Projects rolePermissions={rolePermissions} currentUser={currentUser} /></Suspense>} />
              <Route path="/work/projects/:projectId/eod" element={<Suspense fallback={<LoadingScreen message="Loading project reports..." />}><Reports currentUser={currentUser} /></Suspense>} />
              <Route path="/work/projects/:projectId" element={<Suspense fallback={<LoadingScreen message="Loading project..." />}><ProjectDetails rolePermissions={rolePermissions} currentUser={currentUser} /></Suspense>} />
              <Route path="/projects" element={<Suspense fallback={<LoadingScreen message="Loading projects..." />}><Projects rolePermissions={rolePermissions} currentUser={currentUser} /></Suspense>} />
              <Route path="/projects/:projectId/eod" element={<Suspense fallback={<LoadingScreen message="Loading project reports..." />}><Reports currentUser={currentUser} /></Suspense>} />
              <Route path="/projects/:projectId" element={<Suspense fallback={<LoadingScreen message="Loading project..." />}><ProjectDetails rolePermissions={rolePermissions} currentUser={currentUser} /></Suspense>} />
              <Route path="/work/portfolios" element={<Suspense fallback={<LoadingScreen message="Loading portfolios..." />}><Portfolios currentUser={currentUser} rolePermissions={rolePermissions} /></Suspense>} />
              <Route path="/portfolios" element={<Suspense fallback={<LoadingScreen message="Loading portfolios..." />}><Portfolios currentUser={currentUser} rolePermissions={rolePermissions} /></Suspense>} />
              <Route path="/strategy/goals" element={<Suspense fallback={<LoadingScreen message="Loading goals..." />}><GoalsPage currentUser={currentUser} rolePermissions={rolePermissions} initialTab="My goals" /></Suspense>} />
              <Route path="/goals" element={<Suspense fallback={<LoadingScreen message="Loading goals..." />}><GoalsPage currentUser={currentUser} rolePermissions={rolePermissions} initialTab="My goals" /></Suspense>} />
              <Route path="/strategy/strategy-map" element={<Suspense fallback={<LoadingScreen message="Loading strategy map..." />}><GoalsPage currentUser={currentUser} rolePermissions={rolePermissions} initialTab="Strategy map" /></Suspense>} />
              <Route path="/strategy-map" element={<Suspense fallback={<LoadingScreen message="Loading strategy map..." />}><GoalsPage currentUser={currentUser} rolePermissions={rolePermissions} initialTab="Strategy map" /></Suspense>} />
              <Route path="/strategy/team-goals" element={<Suspense fallback={<LoadingScreen message="Loading team goals..." />}><GoalsPage currentUser={currentUser} rolePermissions={rolePermissions} initialTab="Team goals" /></Suspense>} />
              <Route path="/team-goals" element={<Suspense fallback={<LoadingScreen message="Loading team goals..." />}><GoalsPage currentUser={currentUser} rolePermissions={rolePermissions} initialTab="Team goals" /></Suspense>} />
              <Route path="/strategy/reports" element={<Suspense fallback={<LoadingScreen message="Loading reports..." />}><Reports currentUser={currentUser} /></Suspense>} />
              <Route path="/strategy/resourcing" element={<Suspense fallback={<LoadingScreen message="Loading resourcing..." />}><Resourcing currentUser={currentUser} /></Suspense>} />
              <Route path="/resourcing" element={<Navigate to="/strategy/resourcing" replace />} />
              <Route path="/strategy/reporting" element={<Navigate to="/strategy/reports" replace />} />
              <Route path="/reporting" element={<Navigate to="/strategy/reports" replace />} />
              <Route
                path="/people/:subTab?"
                element={
                  <PeopleRouteWrapper
                    theme={theme}
                    currentUser={currentUser}
                    rolePermissions={rolePermissions}
                    onTabChange={(tab) => {
                      setPeopleTab(tab);
                      navigate(tab === "members" ? "/people" : `/people/${tab}`);
                    }}
                  />
                }
              />
              <Route path="/knowledge" element={<Suspense fallback={<LoadingScreen message="Loading knowledge..." />}><MeetingsPage currentUser={currentUser} rolePermissions={rolePermissions} /></Suspense>} />
              <Route path="/meetings" element={<Suspense fallback={<LoadingScreen message="Loading meetings..." />}><MeetingsPage currentUser={currentUser} rolePermissions={rolePermissions} /></Suspense>} />
              <Route path="/knowledge/reports" element={<Navigate to="/strategy/reports" replace />} />
              <Route path="/reports" element={<Suspense fallback={<LoadingScreen message="Loading reports..." />}><Reports currentUser={currentUser} /></Suspense>} />
              <Route
                path="/trash"
                element={
                  effectiveRole === "team_lead" ? (
                    <Suspense fallback={<LoadingScreen message="Loading Trash..." />}>
                      <TrashPage />
                    </Suspense>
                  ) : (
                    <Navigate to={getRoleHome(effectiveRole)} replace />
                  )
                }
              />
              <Route
                path="*"
                element={activeItem === "work" && activeSubItem === "inbox" ? (
                  <Inbox theme={theme} />
                ) : activeItem === "work" && activeSubItem === "projects" ? (
                  <Suspense fallback={<LoadingScreen />}><Projects rolePermissions={rolePermissions} currentUser={currentUser} /></Suspense>
                ) : activeItem === "work" && activeSubItem === "portfolios" ? (
                  <Suspense fallback={<LoadingScreen />}><Portfolios currentUser={currentUser} rolePermissions={rolePermissions} /></Suspense>
                ) : activeItem === "strategy" && (trackerView === "Strategy map" || isStrategyMapRoute) ? (
                  <Suspense fallback={<LoadingScreen message="Loading strategy map..." />}><GoalsPage currentUser={currentUser} rolePermissions={rolePermissions} initialTab="Strategy map" /></Suspense>
                ) : activeItem === "strategy" && (trackerView === "Team goals" || isTeamGoalsRoute) ? (
                  <Suspense fallback={<LoadingScreen message="Loading team goals..." />}><GoalsPage currentUser={currentUser} rolePermissions={rolePermissions} initialTab="Team goals" /></Suspense>
                ) : activeItem === "strategy" && trackerView === "Goals" ? (
                  <Suspense fallback={<LoadingScreen message="Loading goals..." />}><GoalsPage currentUser={currentUser} rolePermissions={rolePermissions} initialTab="My goals" /></Suspense>
                ) : activeItem === "strategy" && trackerView === "Reports" ? (
                  <Suspense fallback={<LoadingScreen message="Loading reports..." />}><Reports currentUser={currentUser} /></Suspense>
                ) : selectedActiveItem === "people" ? (
                  <PeoplePage
                    theme={theme}
                    activeTab={peopleTab}
                    currentUser={currentUser}
                    rolePermissions={rolePermissions}
                    onTabChange={(tab) => {
                      setPeopleTab(tab);
                      navigate(tab === "members" ? "/people" : `/people/${tab}`);
                    }}
                  />
                ) : selectedActiveItem === "knowledge" ? (
                  <Suspense fallback={<LoadingScreen message="Loading knowledge..." />}><MeetingsPage currentUser={currentUser} rolePermissions={rolePermissions} /></Suspense>
                ) : (
                  <Dashboard profileName={profileName} currentUser={currentUser} />
                )}
              />
              </Routes>
            </Suspense>
          </div>

        </div>
      )}

      <ChatWindowHost currentUser={currentUser} />
    </div>
  );
};


const App = () => (
  <BrowserRouter basename={import.meta.env.BASE_URL}>
    <AppContent />
  </BrowserRouter>
);

export default App;