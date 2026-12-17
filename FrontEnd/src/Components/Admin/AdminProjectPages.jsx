import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  CircleDot,
  Clock3,
  FolderKanban,
  Layers3,
  ListTodo,
  LayoutGrid,
  List,
  Loader2,
  MapPin,
  Pencil,
  Search,
  RefreshCw,
  Save,
  ShieldCheck,
  UserRound,
  UsersRound,
  X,
} from "lucide-react";
import {
  fetchAdminProjectOverview,
  fetchProjectOverview,
  fetchProjectSprintOverview,
  fetchProjectMembers,
  addProjectMember,
  removeProjectMember,
} from "../SideBar/SubSideBar/Projects/projectsApi";
import LoadingScreen from "../LoadingScreen";
import Reports from "../SideBar/SubSideBar/Report/Reports";
import peopleApi from "../SideBar/SubSideBar/People/peopleApi";
import "./AdminProjectPages.css";

const errorText = (error) =>
  error.response?.data?.detail || "Unable to load project information.";

const memberEditErrorText = (error) => {
  const data = error.response?.data;
  if (typeof data?.error === "string") return data.error;
  if (typeof data?.detail === "string") return data.detail;
  if (data && typeof data === "object") {
    const firstError = Object.values(data).flat().find((value) => typeof value === "string");
    if (firstError) return firstError;
  }
  return "Unable to save member details. Please try again.";
};

const memberJobTitleOptions = [
  "Software Engineer",
  "Frontend Developer",
  "Backend Developer",
  "Full Stack Developer",
  "DevOps",
  "QA Engineer",
  "Designer",
  "Product Manager",
  "Project Manager",
  "Other",
];

const normalizeIndianPhone = (value) => {
  const digits = String(value || "").replace(/\D/g, "");
  return digits.length === 12 && digits.startsWith("91")
    ? digits.slice(2)
    : digits;
};

const coordinateLocationPattern =
  /^\s*Latitude\s+(-?\d+(?:\.\d+)?)\s*,?\s*Longitude\s+(-?\d+(?:\.\d+)?)\s*$/i;

const reverseGeocodeCity = async (latitude, longitude) => {
  const query = new URLSearchParams({
    format: "jsonv2",
    lat: String(latitude),
    lon: String(longitude),
  });
  const response = await fetch(
    `https://nominatim.openstreetmap.org/reverse?${query.toString()}`,
  );
  if (!response.ok) {
    throw new Error("Location lookup failed.");
  }
  const result = await response.json();
  const address = result.address || {};
  return (
    address.city ||
    address.town ||
    address.village ||
    address.municipality ||
    ""
  );
};

const memberEditValues = (member) => ({
  name: member.name || "",
  employeeId: member.employeeId || "",
  email: (member.email || "").toLowerCase(),
  role: member.role || "user",
  jobTitle: member.jobTitle || "",
  location: member.location || "",
  phone: normalizeIndianPhone(member.phone),
  bio: member.bio || "",
});

const formatDate = (value) => {
  if (!value) return "Not set";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString();
};

const Stat = ({ label, value, icon: Icon }) => (
  <article className="admin-project-stat">
    <span className="admin-project-stat-icon">
      <Icon size={18} aria-hidden="true" />
    </span>
    <span>{label}</span>
    <strong>{value}</strong>
  </article>
);

const taskStatusColors = {
  completed: "#34d399",
  in_progress: "#8b8cf8",
  pending: "#ef4444",
};

function TaskStatusChart({ counts = {} }) {
  const completed = counts.completed || 0;
  const inProgress = counts.in_progress || 0;
  const pending = counts.pending || 0;
  const total = completed + inProgress + pending;
  const circumference = 2 * Math.PI * 52;
  const chartRef = useRef(null);
  const [isVisible, setIsVisible] = useState(
    () => typeof IntersectionObserver === "undefined"
  );
  const segments = [
    { key: "completed", label: "Completed", count: completed, color: taskStatusColors.completed },
    { key: "in-progress", label: "In progress", count: inProgress, color: taskStatusColors.in_progress },
    { key: "pending", label: "Pending", count: pending, color: taskStatusColors.pending },
  ];
  let segmentOffset = 0;

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return undefined;

    if (typeof IntersectionObserver === "undefined") return undefined;

    const observer = new IntersectionObserver(
      ([entry]) => setIsVisible(entry.isIntersecting),
      { threshold: 0.35 }
    );
    observer.observe(chart);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={chartRef} className="admin-analytics-donut-wrap">
      <div
        className={`admin-analytics-donut ${isVisible ? "is-visible" : ""}`}
        role="img"
        aria-label={`${total} tasks: ${completed} completed, ${inProgress} in progress, ${pending} pending`}
      >
        <svg viewBox="0 0 132 132" aria-hidden="true">
          <circle className="admin-analytics-donut-track" cx="66" cy="66" r="52" />
          {segments.filter((segment) => segment.count > 0).map((segment) => {
            const length = (segment.count / total) * circumference;
            const offset = segmentOffset;
            segmentOffset += length;
            return (
              <circle
                key={`${segment.key}-${segment.count}`}
                className="admin-analytics-donut-segment"
                cx="66"
                cy="66"
                r="52"
                stroke={segment.color}
                strokeDashoffset={-offset}
                style={{
                  "--donut-dash": `${length} ${circumference}`,
                  "--donut-circumference": circumference,
                }}
              />
            );
          })}
        </svg>
        <span className="admin-analytics-donut-center" aria-hidden="true">
          <Activity size={21} />
        </span>
      </div>
      <ul className="admin-analytics-legend">
        {segments.map(({ key, label, count, color }) => (
          <li key={key}>
            <i style={{ backgroundColor: color }} />
            <span>{label}</span>
            <strong>{count}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ProgressTrend({ projects = [] }) {
  const byDate = new Map();
  projects.forEach((project) => {
    (project.progress_history || []).forEach((point) => {
      const current = byDate.get(point.date) || { weightedProgress: 0, count: 0 };
      current.weightedProgress += point.progress_percent * point.report_count;
      current.count += point.report_count;
      byDate.set(point.date, current);
    });
  });
  const points = [...byDate.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .slice(-14)
    .map(([date, value]) => ({
      date,
      progress: value.count ? Math.round(value.weightedProgress / value.count) : 0,
      reports: value.count,
    }));

  if (!points.length) {
    return (
      <div className="admin-chart-empty">
        No dated progress reports are available yet. Once reports include a progress value, the trend will appear here.
      </div>
    );
  }

  const width = 640;
  const height = 220;
  const padding = { left: 36, right: 12, top: 16, bottom: 34 };
  const chartWidth = width - padding.left - padding.right;
  const chartHeight = height - padding.top - padding.bottom;
  const coordinates = points.map((point, index) => ({
    ...point,
    x: points.length === 1
      ? padding.left + chartWidth / 2
      : padding.left + (index * chartWidth) / (points.length - 1),
    y: padding.top + chartHeight - (point.progress / 100) * chartHeight,
  }));
  const line = coordinates.map((point) => `${point.x},${point.y}`).join(" ");

  return (
    <div className="admin-progress-chart">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Average reported project progress over time">
        {[0, 25, 50, 75, 100].map((value) => {
          const y = padding.top + chartHeight - (value / 100) * chartHeight;
          return (
            <g key={value}>
              <line x1={padding.left} x2={width - padding.right} y1={y} y2={y} />
              <text x={padding.left - 8} y={y + 4} textAnchor="end">{value}%</text>
            </g>
          );
        })}
        <polyline points={line} />
        {coordinates.map((point) => (
          <circle key={point.date} cx={point.x} cy={point.y} r="4">
            <title>{`${point.date}: ${point.progress}% · ${point.reports} report(s)`}</title>
          </circle>
        ))}
        {coordinates.filter((_, index) =>
          index === 0 || index === coordinates.length - 1 ||
          index === Math.floor((coordinates.length - 1) / 2)
        ).map((point) => (
          <text key={`date-${point.date}`} x={point.x} y={height - 8} textAnchor="middle">
            {new Date(`${point.date}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
          </text>
        ))}
      </svg>
      <p>Daily average of progress values entered in reports; not a reconstructed task-status history.</p>
    </div>
  );
}

function DashboardAnalytics({ overview }) {
  const projects = overview?.projects || [];
  const sprints = projects.flatMap((project) =>
    (project.sprints || []).map((sprint) => ({ ...sprint, project_name: project.name, project_id: project.id }))
  );
  const visibleSprints = sprints.slice(0, 8);
  const maxSprintTasks = Math.max(1, ...visibleSprints.map((sprint) => sprint.task_count || 0));
  const projectStatuses = overview?.stats?.project_status_counts || {};
  const sprintStatuses = overview?.stats?.sprint_status_counts || {};

  return (
    <div className="admin-analytics-grid">
      <section className="admin-project-detail-panel admin-analytics-wide">
        <div className="admin-project-section-heading">
          <h2><Activity size={17} /> Reported progress trend</h2>
          <span>Last 14 report dates</span>
        </div>
        <ProgressTrend projects={projects} />
      </section>
      <section className="admin-project-detail-panel">
        <div className="admin-project-section-heading">
          <h2><BarChart3 size={17} /> Task status</h2>
          <span>Workspace total</span>
        </div>
        <TaskStatusChart counts={overview?.stats?.task_status_counts} />
      </section>
      <section className="admin-project-detail-panel">
        <div className="admin-project-section-heading">
          <h2><FolderKanban size={17} /> Project status</h2>
          <span>{projects.length} projects</span>
        </div>
        <ul className="admin-project-status-bars">
          {Object.entries(projectStatuses).map(([name, count]) => (
            <li key={name}>
              <span>{name}</span>
              <i><b style={{ width: `${projects.length ? (count / projects.length) * 100 : 0}%` }} /></i>
              <strong>{count}</strong>
            </li>
          ))}
        </ul>
      </section>
      <section className="admin-project-detail-panel">
        <div className="admin-project-section-heading">
          <h2><Layers3 size={17} /> Sprint status</h2>
          <span>{overview?.stats?.total_sprints || 0} sprints</span>
        </div>
        <ul className="admin-project-status-bars">
          {Object.entries(sprintStatuses).map(([name, count]) => (
            <li key={name}>
              <span>{name.replace("_", " ")}</span>
              <i><b style={{ width: `${overview?.stats?.total_sprints ? (count / overview.stats.total_sprints) * 100 : 0}%` }} /></i>
              <strong>{count}</strong>
            </li>
          ))}
        </ul>
      </section>
      <section className="admin-project-detail-panel admin-analytics-wide">
        <div className="admin-project-section-heading">
          <h2><Layers3 size={17} /> Sprint workload</h2>
          <span>First {visibleSprints.length} of {sprints.length}</span>
        </div>
        {visibleSprints.length ? (
          <div className="admin-sprint-chart-list">
            {visibleSprints.map((sprint) => (
              <div className="admin-sprint-chart-row" key={`${sprint.source}-${sprint.id}`}>
                <span title={`${sprint.name} · ${sprint.project_name}`}>{sprint.name}<small>{sprint.project_name}</small></span>
                <i><b style={{ width: `${((sprint.task_count || 0) / maxSprintTasks) * 100}%` }} /></i>
                <strong>{sprint.task_count || 0}</strong>
              </div>
            ))}
          </div>
        ) : <p className="admin-project-empty">No sprint data is available.</p>}
      </section>
    </div>
  );
}

export function AdminOverviewPage() {
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetchAdminProjectOverview()
      .then((data) => { if (active) setOverview(data); })
      .catch((loadError) => { if (active) setError(errorText(loadError)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  if (loading) return <LoadingScreen />;
  const stats = overview?.stats || {};
  return (
    <section className="admin-page-section">
      <div className="admin-welcome-panel"><div><p className="admin-eyebrow">NEXUS WORKSPACE</p><h1>Workspace overview</h1><p>Overall project statistics and dashboard information.</p></div><div className="admin-welcome-icon"><FolderKanban size={34} /></div></div>
      {error && <div className="admin-message error" role="alert">{error}</div>}
      <div className="admin-project-stats-grid">
        <Stat label="Projects" value={stats.total_projects ?? 0} icon={FolderKanban} />
        <Stat label="Active projects" value={stats.active_projects ?? 0} icon={CircleDot} />
        <Stat label="Completed projects" value={stats.completed_projects ?? 0} icon={CheckCircle2} />
        <Stat label="Sprints" value={stats.total_sprints ?? 0} icon={Layers3} />
        <Stat label="Tasks" value={stats.total_tasks ?? 0} icon={ListTodo} />
        <Stat label="Employees" value={stats.employee_count ?? 0} icon={UsersRound} />
        <Stat label="Team Leads" value={stats.team_lead_count ?? 0} icon={CheckCircle2} />
        <Stat label="On hold" value={stats.on_hold_projects ?? 0} icon={Activity} />
        <Stat label="Completed tasks" value={stats.task_status_counts?.completed ?? 0} icon={CheckCircle2} />
        <Stat label="Overall progress" value={`${stats.overall_progress_percent ?? 0}%`} icon={BarChart3} />
      </div>
      {overview && <DashboardAnalytics overview={overview} />}
    </section>
  );
}

export function AdminProjectsDashboard() {
  const navigate = useNavigate();
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetchAdminProjectOverview()
      .then((data) => { if (active) setOverview(data); })
      .catch((loadError) => { if (active) setError(errorText(loadError)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  if (loading) return <LoadingScreen />;
  return (
    <section className="admin-page-section">
      <div className="admin-page-heading"><div><p className="admin-eyebrow">PROJECT DIRECTORY</p><h1>Projects</h1><p>Dedicated project listings and project-level information.</p></div></div>
      {error && <div className="admin-message error" role="alert">{error}</div>}
      {overview?.projects?.length ? (
        <div className="admin-project-card-grid">
          {overview.projects.map((project) => (
            <article className="admin-project-card" key={project.id}>
              <div className="admin-project-card-heading"><span className="admin-project-card-icon"><FolderKanban size={19} /></span><span className="admin-project-status">{project.status}</span></div>
              <h3>{project.name}</h3><p className="admin-project-key">{project.key || "Project"}</p>
              <p className="admin-project-description">{project.description || "No project summary has been added."}</p>
              <div className="admin-project-card-metrics">
                <span><Layers3 size={14} /> {project.total_planned_sprints ?? project.sprint_count ?? 0} planned</span>
                <span><CheckCircle2 size={14} /> {project.completed_sprints ?? 0} completed</span>
                <span><CircleDot size={14} /> {project.active_sprints ?? 0} active</span>
              </div>
              <div className="admin-project-progress"><span><span>Overall progress</span><strong>{project.progress_percent}%</strong></span><div><i style={{ width: `${project.progress_percent}%` }} /></div></div>
              <button type="button" className="admin-project-open-button" onClick={() => navigate(`/admin/projects/${project.id}`)}>Project details <ArrowRight size={15} /></button>
            </article>
          ))}
        </div>
      ) : <p className="admin-project-empty">No projects are currently stored in the workspace.</p>}
    </section>
  );
}

function LegacyAdminProjectsDashboard() {
  const navigate = useNavigate();
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetchAdminProjectOverview()
      .then((data) => {
        if (active) setOverview(data);
      })
      .catch((loadError) => {
        if (active) setError(errorText(loadError));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const stats = overview?.stats || {};
  if (loading) return <LoadingScreen />;

  return (
    <section className="admin-page-section">
      <div className="admin-welcome-panel">
        <div>
          <p className="admin-eyebrow">NEXUS WORKSPACE</p>
          <h1>Workspace overview</h1>
          <p>Review projects, delivery progress, and workspace membership.</p>
        </div>
        <div className="admin-welcome-icon">
          <FolderKanban size={34} aria-hidden="true" />
        </div>
      </div>

      {error && <div className="admin-message error" role="alert">{error}</div>}

      <div className="admin-project-stats-grid">
        <Stat label="Projects" value={stats.total_projects ?? 0} icon={FolderKanban} />
        <Stat label="Active projects" value={stats.active_projects ?? 0} icon={CircleDot} />
        <Stat label="Completed projects" value={stats.completed_projects ?? 0} icon={CheckCircle2} />
        <Stat label="Sprints" value={stats.total_sprints ?? 0} icon={Layers3} />
        <Stat label="Tasks" value={stats.total_tasks ?? 0} icon={ListTodo} />
        <Stat label="Employees" value={stats.employee_count ?? 0} icon={UsersRound} />
        <Stat label="Team Leads" value={stats.team_lead_count ?? 0} icon={CheckCircle2} />
        <Stat label="On hold" value={stats.on_hold_projects ?? 0} icon={Activity} />
        <Stat label="Completed tasks" value={stats.task_status_counts?.completed ?? 0} icon={CheckCircle2} />
        <Stat label="Overall progress" value={`${stats.overall_progress_percent ?? 0}%`} icon={BarChart3} />
      </div>

      {overview && <DashboardAnalytics overview={overview} />}

      <div className="admin-project-list-heading">
        <div>
          <h2>All projects</h2>
          <p>Projects and progress across the workspace.</p>
        </div>
        <Link className="admin-project-access-link" to="/admin/access">
          Manage access <ArrowRight size={15} aria-hidden="true" />
        </Link>
      </div>

      {overview?.projects?.length ? (
        <div className="admin-project-card-grid">
          {overview.projects.map((project) => (
            <article className="admin-project-card" key={project.id}>
              <div className="admin-project-card-heading">
                <span className="admin-project-card-icon">
                  <FolderKanban size={19} aria-hidden="true" />
                </span>
                <span className={`admin-project-status ${String(project.status).toLowerCase().replace(/\s+/g, "-")}`}>
                  {project.status}
                </span>
              </div>
              <h3>{project.name}</h3>
              <p className="admin-project-key">{project.key || "Project"}</p>
              <p className="admin-project-description">
                {project.description || "No project summary has been added."}
              </p>
              <div className="admin-project-card-metrics">
                <span><Layers3 size={14} /> {project.sprint_count} sprints</span>
                <span><ListTodo size={14} /> {project.task_count} tasks</span>
                <span><UsersRound size={14} /> {project.team_members?.length || 0} members</span>
              </div>
              <div className="admin-project-progress">
                <span><span>Delivery progress</span><strong>{project.progress_percent}%</strong></span>
                <div><i style={{ width: `${project.progress_percent}%` }} /></div>
              </div>
              <button
                type="button"
                className="admin-project-open-button"
                onClick={() => navigate(`/admin/projects/${project.id}`)}
              >
                Project details <ArrowRight size={15} aria-hidden="true" />
              </button>
            </article>
          ))}
        </div>
      ) : (
        <p className="admin-project-empty">
          No projects are currently stored in the workspace.
        </p>
      )}
    </section>
  );
}

function LegacyAdminProjectOverview() {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const [project, setProject] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState("");

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      setLoading(true);
      fetchProjectOverview(projectId)
        .then((data) => {
          if (active) setProject(data);
        })
        .catch((loadError) => {
          if (active) setError(errorText(loadError));
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [projectId]);

  if (loading) return <LoadingScreen />;
  if (error || !project) {
    return (
      <section className="admin-page-section">
        <div className="admin-message error" role="alert">{error || "Project not found."}</div>
        <Link className="admin-project-back-link" to="/admin"><ArrowLeft size={15} /> All projects</Link>
      </section>
    );
  }

  const selectedMember = project.team_members?.find(
    (member) => member.id === selectedEmployeeId
  ) || project.team_members?.[0];
  const employeePerformance = (project.employee_sprint_performance || []).filter(
    (item) => item.employee_id === selectedMember?.id
  );

  return (
    <section className="admin-page-section admin-project-detail">
      <Link className="admin-project-back-link" to="/admin"><ArrowLeft size={15} /> All projects</Link>
      <div className="admin-project-detail-heading">
        <div>
          <p className="admin-eyebrow">{project.key || "PROJECT"}</p>
          <h1>{project.name}</h1>
          <p>{project.description || "No project summary has been added."}</p>
        </div>
        <span className="admin-project-status">{project.status}</span>
      </div>

      <div className="admin-project-detail-meta">
        <span><CalendarDays size={15} /> {formatDate(project.start_date)} – {formatDate(project.end_date)}</span>
        <span><CircleDot size={15} /> Lead: {project.lead || "Unassigned"}</span>
      </div>

      <div className="admin-project-stats-grid detail">
        <Stat label="Team members" value={project.team_members?.length || 0} icon={UsersRound} />
        <Stat label="Sprints" value={project.sprint_count} icon={Layers3} />
        <Stat label="Tasks" value={project.task_count} icon={ListTodo} />
        <Stat label="Completed" value={`${project.progress_percent}%`} icon={CheckCircle2} />
      </div>

      <div className="admin-project-detail-columns">
        <section className="admin-project-detail-panel">
          <div className="admin-project-section-heading">
            <h2>Assigned team</h2>
            <span>{project.team_members?.length || 0} members</span>
          </div>
          {project.team_members?.length ? (
            <ul className="admin-project-member-list">
              {project.team_members.map((member) => (
                <li key={member.id}>
                  <span className="admin-project-avatar">
                    {(member.name || "?").split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}
                  </span>
                  <span><strong>{member.name}</strong><small>{member.email}</small></span>
                  <small>{member.role === "team_lead" ? "Team Lead" : member.role === "admin" ? "Admin" : "Employee"}</small>
                </li>
              ))}
            </ul>
          ) : (
            <p className="admin-project-empty">No assigned team members.</p>
          )}
        </section>

        <section className="admin-project-detail-panel">
          <div className="admin-project-section-heading">
            <h2>Sprints</h2>
            <span>{project.sprints?.length || 0} total</span>
          </div>
          {project.sprints?.length ? (
            <ul className="admin-project-sprint-list">
              {project.sprints.map((sprint) => (
                <li key={`${sprint.source}-${sprint.id}`}>
                  <div>
                    <strong>{sprint.name}</strong>
                    <small>{sprint.status} · {sprint.task_count} tasks · {sprint.story_points} SP</small>
                  </div>
                  <button
                    type="button"
                    aria-label={`View ${sprint.name}`}
                    onClick={() =>
                      navigate(
                        `/admin/projects/${project.id}/sprints/${sprint.id}?source=${sprint.source}`
                      )
                    }
                  >
                    <ArrowRight size={16} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="admin-project-empty">No sprints are linked to this project.</p>
          )}
        </section>
      </div>

      <section className="admin-project-detail-panel admin-project-task-panel">
        <div className="admin-project-section-heading">
          <div>
            <h2>Employee performance by sprint</h2>
            <p>Select a team member to review assigned, completed, in-progress, and pending tasks.</p>
          </div>
          <label className="admin-employee-performance-select">
            <Search size={15} aria-hidden="true" />
            <select
              value={selectedMember?.id || ""}
              onChange={(event) => setSelectedEmployeeId(event.target.value)}
              disabled={!project.team_members?.length}
              aria-label="Select employee"
            >
              {project.team_members?.map((member) => (
                <option key={member.id} value={member.id}>{member.name}</option>
              ))}
            </select>
          </label>
        </div>
        {selectedMember ? (
          <div className="admin-project-task-table-wrap">
            <table className="admin-project-task-table">
              <thead>
                <tr><th>Sprint</th><th>Assigned</th><th>Completed</th><th>In progress</th><th>Pending</th><th>Completion</th></tr>
              </thead>
              <tbody>
                {employeePerformance.map((item) => (
                  <tr key={`${item.source}-${item.sprint_id}`}>
                    <td><strong>{item.sprint_name}</strong><small>{item.source === "active_sprint" ? "Active Sprint board" : "Backlog board"}</small></td>
                    <td>{item.assigned_tasks}</td>
                    <td>{item.completed_tasks}</td>
                    <td>{item.in_progress_tasks}</td>
                    <td>{item.pending_tasks}</td>
                    <td>{item.completion_percent}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!employeePerformance.length && <p className="admin-project-empty">No sprint records are available for this employee.</p>}
          </div>
        ) : <p className="admin-project-empty">No team members are available to review.</p>}
      </section>

      <section className="admin-project-detail-panel admin-project-task-panel">
        <div className="admin-project-section-heading">
          <h2>Project tasks</h2>
          <span>{project.tasks?.length || 0} total</span>
        </div>
        {project.tasks?.length ? (
          <div className="admin-project-task-table-wrap">
            <table className="admin-project-task-table">
              <thead><tr><th>Task</th><th>Assignee</th><th>Status</th><th>Points</th></tr></thead>
              <tbody>
                {project.tasks.map((task) => (
                  <tr key={`${task.source}-${task.id}`}>
                    <td><strong>{task.key || task.title}</strong><small>{task.title}</small></td>
                    <td>{task.assignee?.name || "Unassigned"}</td>
                    <td><span className="admin-project-task-status">{task.status}</span></td>
                    <td>{task.story_points}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="admin-project-empty">No tasks are linked to this project.</p>
        )}
      </section>
    </section>
  );
}

export function AdminSprintOverview() {
  const { projectId, sprintId } = useParams();
  const [searchParams] = useSearchParams();
  const source = searchParams.get("source") || "";
  const [sprint, setSprint] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      setLoading(true);
      fetchProjectSprintOverview(projectId, sprintId, source)
        .then((data) => {
          if (active) setSprint(data);
        })
        .catch((loadError) => {
          if (active) setError(errorText(loadError));
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [projectId, sprintId, source]);

  if (loading) return <section className="admin-page-section"><p className="admin-project-empty">Loading sprint details…</p></section>;
  if (error || !sprint) {
    return (
      <section className="admin-page-section">
        <div className="admin-message error" role="alert">{error || "Sprint not found."}</div>
        <Link className="admin-project-back-link" to={`/admin/projects/${projectId}`}><ArrowLeft size={15} /> Project overview</Link>
      </section>
    );
  }

  return (
    <section className="admin-page-section admin-project-detail">
      <Link className="admin-project-back-link" to={`/admin/projects/${projectId}`}><ArrowLeft size={15} /> Project overview</Link>
      <div className="admin-project-detail-heading">
        <div>
          <p className="admin-eyebrow">SPRINT OVERVIEW</p>
          <h1>{sprint.name}</h1>
          <p>{sprint.description || "No sprint goal has been added."}</p>
        </div>
        <span className="admin-project-status">{sprint.status}</span>
      </div>
      <div className="admin-project-detail-meta">
        <span><CalendarDays size={15} /> {formatDate(sprint.start_date)} – {formatDate(sprint.end_date)}</span>
        <span><Layers3 size={15} /> {sprint.story_points} story points</span>
      </div>
      <div className="admin-project-stats-grid detail">
        <Stat label="Tasks" value={sprint.task_count} icon={ListTodo} />
        <Stat label="Completed" value={sprint.completed_task_count} icon={CheckCircle2} />
        <Stat label="Progress" value={`${sprint.progress_percent}%`} icon={CircleDot} />
        <Stat label="Contributors" value={sprint.contributions?.length || 0} icon={UsersRound} />
      </div>
      <div className="admin-project-detail-columns">
        <section className="admin-project-detail-panel">
          <div className="admin-project-section-heading"><h2>Task assignment</h2><span>{sprint.tasks?.length || 0} tasks</span></div>
          {sprint.tasks?.length ? (
            <div className="admin-project-task-table-wrap">
              <table className="admin-project-task-table">
                <thead><tr><th>Task</th><th>Assignee</th><th>Status</th><th>Points</th></tr></thead>
                <tbody>
                  {sprint.tasks.map((task) => (
                    <tr key={task.id}>
                      <td><strong>{task.key || task.title}</strong><small>{task.title}</small></td>
                      <td>{task.assignee?.name || "Unassigned"}</td>
                      <td><span className="admin-project-task-status">{task.status}</span></td>
                      <td>{task.story_points}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="admin-project-empty">No tasks are assigned to this sprint.</p>}
        </section>
        <section className="admin-project-detail-panel">
          <div className="admin-project-section-heading"><h2>Team contributions</h2><span>{sprint.contributions?.length || 0} contributors</span></div>
          {sprint.contributions?.length ? (
            <ul className="admin-project-contribution-list">
              {sprint.contributions.map((member) => (
                <li key={member.id}>
                  <span><strong>{member.name}</strong><small>{member.email}</small></span>
                  <span>{member.completed_tasks} / {member.assigned_tasks} complete</span>
                </li>
              ))}
            </ul>
          ) : <p className="admin-project-empty">No assigned contributors yet.</p>}
        </section>
      </div>
    </section>
  );
}

  const memberRoleLabels = {
    user: "Employee",
    team_lead: "Team Lead",
    admin: "Admin",
  };

export function AdminProjectOverview() {
  const { projectId } = useParams();
  const [project, setProject] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetchProjectOverview(projectId)
      .then((data) => { if (active) setProject(data); })
      .catch((loadError) => { if (active) setError(errorText(loadError)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [projectId]);

  if (loading) return <LoadingScreen />;
  if (error || !project) {
    return (
      <section className="admin-page-section">
        <div className="admin-message error" role="alert">{error || "Project not found."}</div>
        <Link className="admin-project-back-link" to="/admin/projects"><ArrowLeft size={15} /> Projects</Link>
      </section>
    );
  }

  return (
    <section className="admin-page-section admin-project-detail">
      <Link className="admin-project-back-link" to="/admin/projects"><ArrowLeft size={15} /> Projects</Link>
      <div className="admin-project-detail-heading">
        <div><p className="admin-eyebrow">{project.key || "PROJECT"}</p><h1>{project.name}</h1><p>{project.description || "No project description has been added."}</p></div>
        <span className={`admin-project-status ${String(project.status).toLowerCase().replace(/\s+/g, "-")}`}>{project.status}</span>
      </div>
      <div className="admin-project-stats-grid detail">
        <Stat label="Overall progress" value={`${project.progress_percent ?? 0}%`} icon={BarChart3} />
        <Stat label="Start date" value={formatDate(project.start_date)} icon={CalendarDays} />
        <Stat label="Deadline" value={formatDate(project.end_date)} icon={CalendarDays} />
        <Stat label="Planned sprints" value={project.total_planned_sprints ?? project.sprint_count ?? 0} icon={Layers3} />
        <Stat label="Completed sprints" value={project.completed_sprints ?? 0} icon={CheckCircle2} />
        <Stat label="Active sprints" value={project.active_sprints ?? 0} icon={CircleDot} />
        <Stat label="Upcoming sprints" value={project.upcoming_sprints ?? 0} icon={CalendarDays} />
        <Stat label="Remaining sprints" value={project.remaining_sprints ?? 0} icon={ListTodo} />
        <Stat label="Average duration" value={`${project.average_sprint_duration_days ?? 0} days`} icon={Clock3} />
      </div>
      <div className="admin-project-progress admin-project-detail-progress">
        <span><span>Overall project progress</span><strong>{project.progress_percent ?? 0}%</strong></span>
        <div><i style={{ width: `${project.progress_percent ?? 0}%` }} /></div>
      </div>
    </section>
  );
}

export function AdminProjectAccessPage() {
  const [overview, setOverview] = useState(null);
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [membership, setMembership] = useState(null);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetchAdminProjectOverview()
      .then((data) => {
        if (!active) return;
        setOverview(data);
        setSelectedProjectId((data.projects || [])[0]?.id || "");
      })
      .catch((loadError) => { if (active) setError(errorText(loadError)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!selectedProjectId) return;
    let active = true;
    setLoading(true);
    fetchProjectMembers(selectedProjectId)
      .then((data) => { if (active) setMembership(data); })
      .catch((loadError) => { if (active) setError(errorText(loadError)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [selectedProjectId]);

  const refreshProjectAccess = async () => {
    setLoading(true);
    setError("");
    try {
      const freshOverview = await fetchAdminProjectOverview();
      const freshProjects = freshOverview.projects || [];
      const nextProjectId = freshProjects.some((project) => project.id === selectedProjectId)
        ? selectedProjectId
        : freshProjects[0]?.id || "";
      const freshMembership = nextProjectId
        ? await fetchProjectMembers(nextProjectId)
        : null;
      setOverview(freshOverview);
      setSelectedProjectId(nextProjectId);
      setMembership(freshMembership);
    } catch (loadError) {
      setError(errorText(loadError));
    } finally {
      setLoading(false);
    }
  };

  const changeMembership = async (memberId, shouldAdd) => {
    setSavingId(memberId);
    setError("");
    try {
      const updated = shouldAdd
        ? await addProjectMember(selectedProjectId, memberId)
        : await removeProjectMember(selectedProjectId, memberId);
      setMembership(updated);
    } catch (changeError) {
      setError(errorText(changeError));
    } finally {
      setSavingId("");
    }
  };

  const projects = overview?.projects || [];
  const selected = projects.find((project) => project.id === selectedProjectId);
  const members = membership?.members || [];
  const available = membership?.available_members || [];
  const teamLeads = members.filter((member) => member.role === "team_lead");
  const employees = members.filter((member) => member.role !== "team_lead");

  return (
    <section className="admin-page-section">
      <div className="admin-page-heading admin-refresh-heading">
        <div><p className="admin-eyebrow">PROJECT MEMBERSHIP</p><h1>Project Access</h1><p>Review full membership separately from pending view-only requests.</p></div>
        <button type="button" className="admin-page-refresh" onClick={refreshProjectAccess} disabled={loading}>
          <RefreshCw size={15} className={loading ? "admin-refresh-spin" : ""} aria-hidden="true" />
          Refresh
        </button>
      </div>
      {error && <div className="admin-message error" role="alert">{error}</div>}
      {loading ? <LoadingScreen /> : (
        <div className="admin-project-access-layout">
          <aside className="admin-project-access-list">
            {projects.map((project) => (
              <button type="button" key={project.id} className={project.id === selectedProjectId ? "active" : ""} onClick={() => setSelectedProjectId(project.id)}>
                <strong>{project.name}</strong>
                <span>{project.status}</span>
                <small>{project.team_members?.length || 0} assigned members</small>
              </button>
            ))}
          </aside>
          {selected && (
            <div className="admin-project-access-detail">
              <div className="admin-project-detail-heading">
                <div><p className="admin-eyebrow">{selected.key || "PROJECT"}</p><h1>{selected.name}</h1></div>
                <span className="admin-project-status">{selected.status}</span>
              </div>
              <div className="admin-project-stats-grid detail">
                <Stat label="Assigned employees" value={employees.length} icon={UsersRound} />
                <Stat label="Team Leads" value={teamLeads.length} icon={ShieldCheck} />
                <Stat label="Project owner" value={selected.lead || "Unassigned"} icon={UserRound} />
              </div>
              {teamLeads.map((lead) => (
                <section className="admin-project-detail-panel" key={lead.id}>
                  <div className="admin-project-section-heading"><h2>{lead.name}</h2><span>{lead.employeeId || lead.employee_id || "Team Lead"}</span></div>
                  <p>{lead.jobTitle || lead.job_title || lead.role}</p>
                  <p className="admin-project-empty">Assigned employees are listed from project membership records.</p>
                </section>
              ))}
              {employees.length ? (
                <section className="admin-project-detail-panel">
                  <div className="admin-project-section-heading"><h2>{teamLeads.length ? "Assigned Employees" : "Unassigned Team"}</h2><span>{employees.length}</span></div>
                  <ul className="admin-project-member-list">
                    {employees.map((member) => (
                      <li key={member.id}><span><strong>{member.name}</strong><small>{member.employeeId || member.employee_id || "Employee ID unavailable"} · {member.jobTitle || member.job_title || "Employee"}</small></span><button type="button" className="admin-member-remove" disabled={savingId === member.id} onClick={() => changeMembership(member.id, false)}>Remove</button></li>
                    ))}
                  </ul>
                </section>
              ) : <p className="admin-project-empty">No full-membership employees are assigned.</p>}
              {available.length > 0 && (
                <section className="admin-project-detail-panel">
                  <div className="admin-project-section-heading"><h2>Add membership</h2><span>{available.length}</span></div>
                  <div className="admin-project-member-list">
                    {available.map((member) => (
                      <div key={member.id}><span><strong>{member.name}</strong><small>{member.role} · {member.department || "Department not set"}</small></span><button type="button" className="admin-member-add" disabled={savingId === member.id} onClick={() => changeMembership(member.id, true)}>Add</button></div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export function AdminEmployeesPage({ role = "user" }) {
    const [overview, setOverview] = useState(null);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(true);
    const [viewMode, setViewMode] = useState(() => localStorage.getItem("nexus_admin_people_view") || "grid");
    const [search, setSearch] = useState("");
    const title = role === "team_lead" ? "Team Leads" : "Employees";
    const members = (overview?.members || [])
      .filter((member) => member.role === role)
      .filter((member) => {
        const term = search.trim().toLowerCase();
        if (!term) return true;
        return [member.name, member.email, member.employee_id, member.department, member.job_title]
          .some((value) => String(value || "").toLowerCase().includes(term));
      })
      .sort((left, right) => (left.name || "").localeCompare(right.name || ""));

    useEffect(() => {
      localStorage.setItem("nexus_admin_people_view", viewMode);
    }, [viewMode]);

    useEffect(() => {
      let active = true;
      fetchAdminProjectOverview()
        .then((data) => { if (active) setOverview(data); })
        .catch((loadError) => { if (active) setError(errorText(loadError)); })
        .finally(() => { if (active) setLoading(false); });
      return () => { active = false; };
    }, []);

    return (
      <section className="admin-page-section">
        <div className="admin-page-heading">
          <div>
            <p className="admin-eyebrow">PEOPLE DIRECTORY</p>
            <h1>{title}</h1>
            <p>Current account roles and project assignments from the workspace.</p>
          </div>
          <div className="admin-directory-heading-actions">
            <span className="admin-directory-count">{loading ? "…" : members.length}</span>
            <div className="admin-directory-view-switch" aria-label={`${title} view`}>
              <button type="button" className={viewMode === "grid" ? "active" : ""} onClick={() => setViewMode("grid")} title="Grid view" aria-label="Grid view"><LayoutGrid size={16} /></button>
              <button type="button" className={viewMode === "list" ? "active" : ""} onClick={() => setViewMode("list")} title="List view" aria-label="List view"><List size={17} /></button>
            </div>
          </div>
        </div>
        <label className="admin-directory-search">
          <Search size={15} />
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={`Search ${title.toLowerCase()}`} />
        </label>
        {error && <div className="admin-message error" role="alert">{error}</div>}
        {loading ? <LoadingScreen /> : members.length ? (
          viewMode === "grid" ? (
            <div className="admin-directory-grid">
              {members.map((member) => {
                const assignedProjects = (overview?.projects || []).filter((project) =>
                  project.team_members?.some((projectMember) => projectMember.id === member.id)
                );
                return (
                  <article className="admin-directory-grid-card" key={member.id}>
                    <span className="admin-project-avatar">
                      {(member.name || "?").split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}
                    </span>
                    <strong>{member.name}</strong>
                    <small>{member.employee_id || "Employee ID unavailable"}</small>
                    <span>{member.job_title || memberRoleLabels[member.role]}</span>
                    <span>{member.department || "Department not set"}</span>
                    <span className="admin-directory-status">Active</span>
                    <Link to={member.role === "team_lead" ? `/admin/team-leads/${member.id}` : `/admin/employees/${member.id}`} className="admin-project-open-button">
                      View profile <ArrowRight size={15} />
                    </Link>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="admin-directory-list">
              {members.map((member) => {
                const assignedProjects = (overview?.projects || []).filter((project) =>
                  project.team_members?.some((projectMember) => projectMember.id === member.id)
                );
                return (
                  <article className="admin-directory-card" key={member.id}>
                    <span className="admin-project-avatar">
                      {(member.name || "?").split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}
                    </span>
                    <div className="admin-directory-details">
                      <strong>{member.name}</strong>
                      <span>{member.email || "No email listed"}</span>
                      <small>{member.employee_id || "Employee ID unavailable"} · {member.department || member.job_title || memberRoleLabels[member.role]}</small>
                    </div>
                    <span className="admin-directory-projects">{assignedProjects.length} project{assignedProjects.length === 1 ? "" : "s"}</span>
                    <Link to={member.role === "team_lead" ? `/admin/team-leads/${member.id}` : `/admin/employees/${member.id}`} className="admin-project-open-button">
                      View profile <ArrowRight size={15} />
                    </Link>
                  </article>
                );
              })}
            </div>
          )
        ) : <p className="admin-project-empty">No {title.toLowerCase()} are currently registered.</p>}
      </section>
    );
  }

  export function AdminMemberProfile() {
    const { employeeId } = useParams();
    const [overview, setOverview] = useState(null);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(true);
    const [editing, setEditing] = useState(false);
    const [editLoading, setEditLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [editError, setEditError] = useState("");
    const [editSuccess, setEditSuccess] = useState("");
    const [isLocating, setIsLocating] = useState(false);
    const [locationError, setLocationError] = useState("");
    const [editForm, setEditForm] = useState(memberEditValues({}));
    const [memberDetails, setMemberDetails] = useState(null);

    useEffect(() => {
      let active = true;
      fetchAdminProjectOverview()
        .then((data) => { if (active) setOverview(data); })
        .catch((loadError) => { if (active) setError(errorText(loadError)); })
        .finally(() => { if (active) setLoading(false); });
      return () => { active = false; };
    }, []);

    const beginEdit = async () => {
      setEditError("");
      setEditSuccess("");
      setLocationError("");
      setEditLoading(true);
      try {
        const details = await peopleApi.getMember(employeeId);
        setMemberDetails(details);
        const values = memberEditValues(details);
        const coordinateMatch = values.location.match(coordinateLocationPattern);
        if (coordinateMatch) {
          try {
            values.location = await reverseGeocodeCity(
              coordinateMatch[1],
              coordinateMatch[2],
            );
            if (!values.location) {
              setLocationError("Could not find a city for the saved coordinates. Enter a city name manually.");
            }
          } catch {
            values.location = "";
            setLocationError("Could not convert the saved coordinates to a city. Enter a city name manually.");
          }
        }
        setEditForm(values);
        setEditing(true);
      } catch (loadError) {
        setEditError(memberEditErrorText(loadError));
      } finally {
        setEditLoading(false);
      }
    };

    const saveDetails = async (event) => {
      event.preventDefault();
      if (!memberDetails) return;
      const name = editForm.name.trim();
      const employeeId = editForm.employeeId.trim().toUpperCase();
      if (!name) {
        setEditError("Full name is required.");
        return;
      }
      if (!employeeId) {
        setEditError("Employee ID is required.");
        return;
      }

      setSaving(true);
      setEditError("");
      setEditSuccess("");
      const email = editForm.email.trim().toLowerCase();
      const payload = {
        name,
        employeeId,
        role: editForm.role,
        jobTitle: editForm.jobTitle.trim(),
        department: memberDetails.department || "",
        location: editForm.location.trim(),
        phone: editForm.phone ? `+91 ${editForm.phone}` : "",
        bio: editForm.bio.trim(),
      };
      if (email) payload.email = email;

      try {
        const updated = await peopleApi.updateMember(memberDetails.id, payload);
        setMemberDetails(updated);
        setEditForm(memberEditValues(updated));
        setOverview((current) => current && ({
          ...current,
          members: current.members.map((item) => item.id === updated.id
            ? {
              ...item,
              name: updated.name,
              email: updated.email,
              role: updated.role,
              employee_id: updated.employeeId,
              department: updated.department,
              job_title: updated.jobTitle,
              location: updated.location,
              phone: updated.phone,
              bio: updated.bio,
            }
            : item),
        }));
        setEditing(false);
        setEditSuccess("Member details saved.");
      } catch (saveError) {
        setEditError(memberEditErrorText(saveError));
      } finally {
        setSaving(false);
      }
    };

    const useCurrentLocation = () => {
      setLocationError("");
      if (typeof navigator === "undefined" || !navigator.geolocation) {
        setLocationError("Current location is not available in this browser.");
        return;
      }

      setIsLocating(true);
      navigator.geolocation.getCurrentPosition(
        async ({ coords }) => {
          if (!Number.isFinite(coords.latitude) || !Number.isFinite(coords.longitude)) {
            setLocationError("The device returned an invalid location. Please try again.");
            setIsLocating(false);
            return;
          }
          try {
            const city = await reverseGeocodeCity(
              coords.latitude,
              coords.longitude,
            );
            if (!city) {
              setLocationError("Could not find a city for your current location.");
              return;
            }
            setEditForm((current) => ({ ...current, location: city }));
          } catch {
            setLocationError("Unable to find the city for your current location. Please try again.");
          } finally {
            setIsLocating(false);
          }
        },
        (geoError) => {
          const message = geoError.code === 1
            ? "Location permission was denied. Allow location access and try again."
            : geoError.code === 2
              ? "Your current location could not be determined. Try again where GPS is available."
              : geoError.code === 3
                ? "The location request timed out. Please try again."
                : "Unable to retrieve your current location. Please try again.";
          setLocationError(message);
          setIsLocating(false);
        },
        { enableHighAccuracy: false, maximumAge: 60000, timeout: 10000 },
      );
    };

    if (loading) return <LoadingScreen />;
    const member = overview?.members?.find((item) => item.id === employeeId);
    const directoryPath = member?.role === "team_lead" ? "/admin/team-leads" : "/admin/employees";
    if (error || !member) {
      return (
        <section className="admin-page-section">
          <div className="admin-message error" role="alert">{error || "Employee not found."}</div>
          <Link className="admin-project-back-link" to="/admin/employees"><ArrowLeft size={15} /> Employees</Link>
        </section>
      );
    }
    const projects = (overview.projects || []).filter((project) =>
      project.team_members?.some((item) => item.id === member.id)
    );
    const assignedTasks = projects.flatMap((project) =>
      (project.tasks || []).map((task) => ({ ...task, project_name: project.name }))
    ).filter((task) => task.assignee?.id === member.id);

    return (
      <section className="admin-page-section admin-project-detail">
        <Link className="admin-project-back-link" to={directoryPath}>
          <ArrowLeft size={15} /> {member.role === "team_lead" ? "Team Leads" : "Employees"}
        </Link>
        <div className="admin-project-detail-heading">
          <div>
            <p className="admin-eyebrow">{member.role === "team_lead" ? "TEAM LEAD PROFILE" : "EMPLOYEE PROFILE"}</p>
            <h1>{member.name}</h1>
            <p>{member.email || "No email listed"}</p>
          </div>
          <span className="admin-project-status">{memberRoleLabels[member.role] || member.role}</span>
        </div>
        <div className="admin-project-stats-grid detail">
          <Stat label="Employee ID" value={member.employee_id || "—"} icon={UserRound} />
          <Stat label="Projects" value={projects.length} icon={FolderKanban} />
          <Stat label="Assigned tasks" value={assignedTasks.length} icon={ListTodo} />
          <Stat label="Completed tasks" value={assignedTasks.filter((task) => task.status === "Done").length} icon={CheckCircle2} />
        </div>
        <div className="admin-project-detail-columns">
          <section className="admin-project-detail-panel">
            <div className="admin-project-section-heading">
              <h2>Account details <ShieldCheck size={17} /></h2>
              {["user", "team_lead"].includes(member.role) && !editing && (
                <button
                  type="button"
                  className="admin-member-edit-button"
                  onClick={beginEdit}
                  disabled={editLoading}
                >
                  <Pencil size={14} /> {editLoading ? "Loading…" : "Edit details"}
                </button>
              )}
            </div>
            {editError && <div className="admin-message error" role="alert">{editError}</div>}
            {editSuccess && <div className="admin-message success" role="status">{editSuccess}</div>}
            {editing ? (
              <form className="admin-member-edit-form" onSubmit={saveDetails}>
                <div className="admin-member-edit-grid">
                  <label>
                    Full name
                    <input
                      required
                      maxLength={150}
                      value={editForm.name}
                      onChange={(event) => setEditForm({ ...editForm, name: event.target.value })}
                    />
                  </label>
                  <label>
                    Employee ID
                    <input
                      required
                      maxLength={15}
                      pattern="LUX-SD-(CHN|BNG|HYD)-(00[1-9]|0[1-9][0-9]|[1-9][0-9]{2})"
                      value={editForm.employeeId}
                      placeholder="LUX-SD-CHN-001"
                      onChange={(event) => setEditForm({ ...editForm, employeeId: event.target.value.toUpperCase() })}
                    />
                  </label>
                  <label>
                    Email address
                    <input
                      type="email"
                      maxLength={254}
                      autoCapitalize="none"
                      autoComplete="email"
                      value={editForm.email}
                      onChange={(event) => setEditForm({ ...editForm, email: event.target.value.toLowerCase() })}
                    />
                  </label>
                  <label>
                    Role
                    <select
                      value={editForm.role}
                      onChange={(event) => setEditForm({ ...editForm, role: event.target.value })}
                    >
                      <option value="user">Employee</option>
                      <option value="team_lead">Team Lead</option>
                      <option value="admin">Admin</option>
                    </select>
                  </label>
                  <label>
                    Job title
                    <select
                      value={editForm.jobTitle}
                      onChange={(event) => setEditForm({ ...editForm, jobTitle: event.target.value })}
                    >
                      <option value="">Select a job title</option>
                      {editForm.jobTitle && !memberJobTitleOptions.includes(editForm.jobTitle) && (
                        <option value={editForm.jobTitle}>{editForm.jobTitle} (current)</option>
                      )}
                      {memberJobTitleOptions.map((jobTitle) => (
                        <option key={jobTitle} value={jobTitle}>{jobTitle}</option>
                      ))}
                    </select>
                  </label>
                  <div className="admin-member-edit-field">
                    <label htmlFor="admin-member-current-location">Current location</label>
                    <span className="admin-member-location-input">
                      <input
                        id="admin-member-current-location"
                        maxLength={100}
                        value={editForm.location}
                        onChange={(event) => {
                          setEditForm({ ...editForm, location: event.target.value });
                          setLocationError("");
                        }}
                      />
                      <button
                        type="button"
                        className="admin-member-location-button"
                        onClick={useCurrentLocation}
                        disabled={isLocating}
                        aria-label="Use current location"
                        title="Use current location"
                      >
                        {isLocating
                          ? <Loader2 size={16} className="admin-member-location-spinner" />
                          : <MapPin size={16} aria-hidden="true" />}
                      </button>
                    </span>
                    {locationError && (
                      <span className="admin-member-field-error" role="alert">
                        {locationError}
                      </span>
                    )}
                  </div>
                  <label>
                    Phone
                    <span className="admin-member-phone-input">
                      <span className="admin-member-phone-prefix">+91</span>
                      <input
                        type="tel"
                        inputMode="numeric"
                        pattern="[6-9][0-9]{9}"
                        maxLength={10}
                        aria-label="Phone number"
                        value={editForm.phone}
                        onChange={(event) => setEditForm({
                          ...editForm,
                          phone: event.target.value.replace(/\D/g, "").slice(0, 10),
                        })}
                      />
                    </span>
                  </label>
                  <label className="admin-member-edit-bio">
                    Bio
                    <textarea
                      maxLength={64}
                      rows={3}
                      value={editForm.bio}
                      onChange={(event) => setEditForm({ ...editForm, bio: event.target.value })}
                    />
                    <span className="admin-member-bio-count" aria-live="polite">
                      {editForm.bio.length}/64
                    </span>
                  </label>
                </div>
                <p className="admin-member-edit-note">
                  Email is optional; leaving it blank keeps the current sign-in address. Role changes must go through Access Management approval.
                </p>
                <div className="admin-member-edit-actions">
                  <button type="button" className="admin-member-edit-cancel" onClick={() => setEditing(false)} disabled={saving}>
                    <X size={14} /> Cancel
                  </button>
                  <button type="submit" className="admin-primary-button" disabled={saving}>
                    <Save size={14} /> {saving ? "Saving…" : "Save changes"}
                  </button>
                </div>
              </form>
            ) : (
              <dl className="admin-member-profile-details">
                <div><dt>Role</dt><dd>{memberRoleLabels[member.role] || member.role}</dd></div>
                <div><dt>Email</dt><dd>{member.email || "Not set"}</dd></div>
                <div><dt>Department</dt><dd>{member.department || "Not set"}</dd></div>
                <div><dt>Job title</dt><dd>{member.job_title || "Not set"}</dd></div>
                <div><dt>Location</dt><dd>{member.location || "Not set"}</dd></div>
                <div><dt>Phone</dt><dd>{member.phone || "Not set"}</dd></div>
                <div><dt>Bio</dt><dd>{member.bio || "Not set"}</dd></div>
              </dl>
            )}
          </section>
          <section className="admin-project-detail-panel">
            <div className="admin-project-section-heading"><h2>Assigned projects</h2><span>{projects.length}</span></div>
            {projects.length ? (
              <ul className="admin-project-sprint-list">
                {projects.map((project) => (
                  <li key={project.id}>
                    <div><strong>{project.name}</strong><small>{project.key} · {project.progress_percent}% complete</small></div>
                    <Link to={`/admin/projects/${project.id}`} aria-label={`View ${project.name}`}><ArrowRight size={16} /></Link>
                  </li>
                ))}
              </ul>
            ) : <p className="admin-project-empty">No assigned projects.</p>}
          </section>
        </div>
        <section className="admin-project-detail-panel admin-project-task-panel">
          <div className="admin-project-section-heading"><h2>Assigned task progress</h2><span>{assignedTasks.length}</span></div>
          {assignedTasks.length ? (
            <div className="admin-project-task-table-wrap">
              <table className="admin-project-task-table">
                <thead><tr><th>Task</th><th>Project</th><th>Status</th></tr></thead>
                <tbody>
                  {assignedTasks.map((task) => (
                    <tr key={`${task.source}-${task.id}`}>
                      <td><strong>{task.key || task.title}</strong><small>{task.title}</small></td>
                      <td>{task.project_name}</td>
                      <td>{task.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="admin-project-empty">No assigned tasks.</p>}
        </section>
      </section>
    );
  }

  export function AdminSprintsPage() {
    const navigate = useNavigate();
    const [overview, setOverview] = useState(null);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(true);

    useEffect(() => {
      let active = true;
      fetchAdminProjectOverview()
        .then((data) => { if (active) setOverview(data); })
        .catch((loadError) => { if (active) setError(errorText(loadError)); })
        .finally(() => { if (active) setLoading(false); });
      return () => { active = false; };
    }, []);

    const sprints = (overview?.projects || []).flatMap((project) =>
      (project.sprints || []).map((sprint) => ({ ...sprint, project }))
    );
    return (
      <section className="admin-page-section">
        <div className="admin-page-heading">
          <div><p className="admin-eyebrow">DELIVERY MANAGEMENT</p><h1>Sprints</h1><p>Review sprint health, task completion, and project assignment.</p></div>
        </div>
        {error && <div className="admin-message error" role="alert">{error}</div>}
        {loading ? <LoadingScreen /> : sprints.length ? (
          <div className="admin-sprint-directory">
            {sprints.map(({ project, ...sprint }) => (
              <button type="button" className="admin-sprint-directory-card" key={`${sprint.source}-${sprint.id}`} onClick={() => navigate(`/admin/projects/${project.id}/sprints/${sprint.id}?source=${sprint.source}`)}>
                <span className={`admin-project-status ${sprint.status_group}`}>{sprint.status}</span>
                <strong>{sprint.name}</strong>
                <small>{project.name} · Sprint {sprint.sprint_number || "—"} · {formatDate(sprint.start_date)} – {formatDate(sprint.end_date)} · {sprint.duration || "Duration unavailable"}</small>
                <span className="admin-project-progress"><span><span>Completion</span><strong>{sprint.progress_percent}%</strong></span><i><b style={{ width: `${sprint.progress_percent}%` }} /></i></span>
              </button>
            ))}
          </div>
        ) : <p className="admin-project-empty">No sprints are linked to projects.</p>}
      </section>
    );
  }

  export function AdminReportsPage({ currentUser }) {
    return <section className="admin-page-section admin-reports-page"><Reports currentUser={currentUser} /></section>;
  }
