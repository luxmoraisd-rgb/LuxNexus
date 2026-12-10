import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Circle,
  FolderKanban,
  Layers3,
  UserPlus,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import {
  addProjectMember,
  deleteProject,
  fetchProject,
  fetchProjectMembers,
  removeProjectMember,
} from "./projectsApi";
import { backlogClient, sprintApi, taskApi } from "../MyTasks/Backlog/backlogApi";
import { openPrivateChat } from "../../../PrivateChat/chatEvents";
import "./ProjectDetails.css";

const STORY_POINTS = [1, 2, 3, 5, 7, 9, 10, 12, 13];

const projectIsLedBy = (project, user) => {
  if (!project || !user) return false;
  const identities = new Set(
    [
      user.id,
      user.employee_id,
      user.employeeId,
      user.email,
      user.username,
      user.name,
    ]
      .filter(Boolean)
      .map((value) => String(value).trim().toLowerCase())
  );
  const leadFields = [
    project.lead,
    project.project_lead,
    project.lead_id,
    project.owner,
    project.owner_id,
  ];
  const leadValues = leadFields.flatMap((lead) =>
    lead && typeof lead === "object"
      ? [lead.id, lead._id, lead.email, lead.username, lead.name]
      : [lead]
  );
  return leadValues.some((value) =>
    identities.has(String(value || "").trim().toLowerCase())
  );
};

export default function ProjectDetails({ rolePermissions, currentUser }) {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const [project, setProject] = useState(null);
  const [sprints, setSprints] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [assignees, setAssignees] = useState([]);
  const [teamMembership, setTeamMembership] = useState({ members: [], available_members: [] });
  const [selectedMemberId, setSelectedMemberId] = useState("");
  const [memberAction, setMemberAction] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("overview");
  const [modal, setModal] = useState(null);
  const [toast, setToast] = useState("");
  const [editingSprint, setEditingSprint] = useState(null);
  const [showDeleteProjectConfirmation, setShowDeleteProjectConfirmation] = useState(false);
  const [isDeletingProject, setIsDeletingProject] = useState(false);
  const [deletingTaskId, setDeletingTaskId] = useState("");

  const [sprintName, setSprintName] = useState("");
  const [sprintGoal, setSprintGoal] = useState("");
  const [sprintStart, setSprintStart] = useState("");
  const [sprintEnd, setSprintEnd] = useState("");

  const [taskTitle, setTaskTitle] = useState("");
  const [taskSprint, setTaskSprint] = useState("");
  const [taskAssignee, setTaskAssignee] = useState("");
  const [taskStatus, setTaskStatus] = useState("Ready to start");
  const [taskType, setTaskType] = useState("Task");
  const [taskSP, setTaskSP] = useState(3);

  const effectiveRole = rolePermissions?.current_role || currentUser?.role || "user";
  const isProjectManager =
    effectiveRole === "admin" ||
    (effectiveRole === "team_lead" && projectIsLedBy(project, currentUser));
  const canManageSprints =
    isProjectManager && rolePermissions?.manage_sprints !== false;
  const canDeleteSprints = canManageSprints;
  const canEditSprints = canManageSprints;
  const canManageTasks =
    isProjectManager && rolePermissions?.manage_tasks !== false;
  const canDeleteTasks = effectiveRole === "team_lead" && canManageTasks;
  const canManageProject =
    isProjectManager && rolePermissions?.manage_portfolios !== false;
  const canDeleteProject = effectiveRole === "admin" && canManageProject;

  const showToast = (message) => {
    setToast(message);
    window.setTimeout(() => setToast(""), 3000);
  };

  const manageMember = async (action, memberId) => {
    setMemberAction(memberId || action);
    try {
      if (action === "add") {
        await addProjectMember(projectId, memberId);
      } else {
        await removeProjectMember(projectId, memberId);
      }
      setTeamMembership(await fetchProjectMembers(projectId));
      setSelectedMemberId("");
      showToast(action === "add" ? "Employee added to this project." : "Employee removed from this project.");
    } catch (memberError) {
      showToast(memberError.response?.data?.detail || "Unable to update project membership.");
    } finally {
      setMemberAction("");
    }
  };

  const confirmRemoveMember = (member) => {
    if (!window.confirm(`Remove ${member.name} from this project? Their account and existing work will remain unchanged.`)) return;
    manageMember("remove", member.id);
  };

  const load = useCallback(async (isActive = () => true) => {
    setLoading(true);
    setError("");
    try {
      const [projectData, sprintResponse, taskData] = await Promise.all([
        fetchProject(projectId),
        backlogClient.get("/backlog/sprints/", { params: { project_id: projectId } }),
        taskApi.getAll({ project_id: projectId }),
      ]);
      const canManageTeam =
        rolePermissions?.manage_portfolios !== false &&
        (effectiveRole === "admin" ||
          (effectiveRole === "team_lead" && projectIsLedBy(projectData, currentUser)));
      const membershipData = canManageTeam
        ? await fetchProjectMembers(projectId)
        : { members: [], available_members: [] };
      const assigneeResponse =
        effectiveRole === "admin" || projectIsLedBy(projectData, currentUser)
          ? await backlogClient.get("/backlog/users/")
          : { data: [] };
      const projectSprints = (Array.isArray(sprintResponse.data) ? sprintResponse.data : [])
        .filter((sprint) =>
          String(sprint.project_id || sprint.projectId || "") === String(projectId)
        );
      const projectSprintIds = new Set(projectSprints.map((sprint) => String(sprint.id)));
      const projectTasks = (Array.isArray(taskData) ? taskData : []).filter((task) => {
        const taskProjectId = task.project_id || task.projectId;
        if (taskProjectId) return String(taskProjectId) === String(projectId);
        const sprintId = task.sprintId || task.sprint_id || task.sprint?.id;
        return sprintId && projectSprintIds.has(String(sprintId));
      });
      if (!isActive()) return;
      setProject(projectData);
      setSprints(projectSprints);
      setTasks(projectTasks);
      setTeamMembership(membershipData);
      setSelectedMemberId(membershipData.available_members?.[0]?.id || "");
      setAssignees(Array.isArray(assigneeResponse.data) ? assigneeResponse.data : []);
    } catch (loadError) {
      if (isActive()) {
        setError(loadError.response?.data?.detail || "Unable to load project details.");
      }
    } finally {
      if (isActive()) setLoading(false);
    }
  }, [currentUser, effectiveRole, projectId, rolePermissions]);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => load(() => active), 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [load]);

  const activeSprint = sprints.find((sprint) => sprint.status === "active");
  const isActiveProject = String(project?.status || "").trim().toLowerCase() === "active";
  const selectedTaskSprint = sprints.find(
    (sprint) => String(sprint.id) === String(taskSprint)
  );
  const taskDueDate = String(
    selectedTaskSprint?.end_date || selectedTaskSprint?.endDate || ""
  ).slice(0, 10);
  const closeSprintModal = () => {
    setModal(null);
    setEditingSprint(null);
    setSprintName("");
    setSprintGoal("");
    setSprintStart("");
    setSprintEnd("");
  };
  const openSprintCreator = () => {
    closeSprintModal();
    setModal("sprint");
  };
  const createSprint = async (event) => {
    event.preventDefault();
    if (!sprintName.trim()) return;
    try {
      const created = await sprintApi.create({
        name: sprintName.trim(),
        goal: sprintGoal.trim(),
        dates: sprintStart && sprintEnd ? `${sprintStart} - ${sprintEnd}` : "",
        startDate: sprintStart,
        endDate: sprintEnd,
        project_id: projectId,
      });
      setSprints((current) => [...current, created]);
      closeSprintModal();
      showToast("Sprint created successfully.");
    } catch (createError) {
      showToast(createError.response?.data?.detail || "Unable to create sprint.");
    }
  };

  const openSprintEditor = (sprint) => {
    setEditingSprint(sprint);
    setSprintName(sprint.name || "");
    setSprintGoal(sprint.goals || sprint.goal || "");
    setSprintStart(String(sprint.start_date || sprint.startDate || "").slice(0, 10));
    setSprintEnd(String(sprint.end_date || sprint.endDate || "").slice(0, 10));
    setModal("sprint");
  };

  const updateSprint = async (event) => {
    event.preventDefault();
    if (!editingSprint || !canEditSprints || !sprintName.trim()) return;
    const updates = {
      name: sprintName.trim(),
      goals: sprintGoal.trim(),
      start_date: sprintStart || null,
      end_date: sprintEnd || null,
      duration_text: sprintStart && sprintEnd ? `${sprintStart} - ${sprintEnd}` : "",
    };
    try {
      await sprintApi.update(editingSprint.id, updates);
      setSprints((current) => current.map((sprint) =>
        String(sprint.id) === String(editingSprint.id)
          ? { ...sprint, ...updates, goal: updates.goals, dates: updates.duration_text }
          : sprint
      ));
      closeSprintModal();
      showToast("Sprint updated successfully.");
    } catch (updateError) {
      showToast(updateError.response?.data?.detail || "Unable to update sprint.");
    }
  };

  const deleteSprint = async (sprint) => {
    if (!canDeleteSprints) {
      showToast("Only admins can delete sprints.");
      return;
    }
    if (!window.confirm(`Delete "${sprint.name}"?`)) return;
    try {
      await sprintApi.delete(sprint.id);
      setSprints((current) => current.filter((item) => String(item.id) !== String(sprint.id)));
      showToast("Sprint deleted.");
    } catch (deleteError) {
      showToast(deleteError.response?.data?.detail || "Unable to delete sprint.");
    }
  };

  const deleteProjectTask = async (task) => {
    if (!canDeleteTasks || deletingTaskId) return;
    const taskLabel = task.taskId || task.task_key || task.id;
    if (!window.confirm(`Delete task "${taskLabel}"? This cannot be undone.`)) return;

    setDeletingTaskId(String(task.id));
    try {
      await taskApi.delete(task.id);
      setTasks((current) =>
        current.filter((item) => String(item.id) !== String(task.id))
      );
      showToast(`Task "${taskLabel}" deleted.`);
    } catch (deleteError) {
      showToast(
        deleteError.response?.data?.detail ||
          deleteError.response?.data?.error ||
          "Unable to delete task."
      );
    } finally {
      setDeletingTaskId("");
    }
  };

  const createTask = async (event) => {
    event.preventDefault();
    if (!taskTitle.trim() || !taskSprint) return;
    try {
      await taskApi.create({
        title: taskTitle.trim(),
        sprintId: taskSprint,
        sprint_id: taskSprint,
        project_id: projectId,
        projectId,
        owner: taskAssignee || null,
        status: taskStatus,
        type: taskType,
        sp: taskSP,
        dueDate: taskDueDate,
      });
      await load();
      setModal(null);
      setTaskTitle("");
      setTaskAssignee("");
      showToast("Task created successfully.");
    } catch (createError) {
      showToast(createError.response?.data?.detail || "Unable to create task.");
    }
  };

  const deleteProjectRecord = async () => {
    if (!canDeleteProject || !project || isDeletingProject) return;
    setIsDeletingProject(true);
    try {
      await deleteProject(project.id);
      navigate("/work/projects");
    } catch (deleteError) {
      showToast(deleteError.response?.data?.detail || "Unable to delete project.");
    } finally {
      setIsDeletingProject(false);
    }
  };

  if (loading) {
    return <div className="project-details-page project-details-loading"><RefreshCw className="spin" size={22} /> Loading project...</div>;
  }

  if (error || !project) {
    return (
      <div className="project-details-page project-details-error">
        <button type="button" onClick={() => navigate("/work/projects")}><ArrowLeft size={16} /> Projects</button>
        <h2>{error || "Project not found"}</h2>
      </div>
    );
  }

  return (
    <div className="project-details-page">
      <header className="project-details-header">
        <button type="button" className="project-details-back" onClick={() => navigate("/work/projects")}>
          <ArrowLeft size={16} /> Projects
        </button>
        <div className="project-details-heading">
          <div className="project-details-icon" style={{ color: project.color || "#6366f1" }}>
            <FolderKanban size={24} />
          </div>
          <div>
            <div className="project-details-title-row">
              <h1>{project.name}</h1>
              <button
                type="button"
                className="project-details-chat"
                onClick={() => openPrivateChat({ type: "team", teamId: projectId })}
                title={`Open ${project.name} team chat`}
                aria-label={`Open ${project.name} team chat`}
              >
                <Send size={16} aria-hidden="true" />
              </button>
              {isActiveProject && (
                <span className="project-active-pulse" title="Active project" aria-label="Active project" />
              )}
              {canDeleteProject && (
                <button
                  type="button"
                  className="project-details-delete"
                  onClick={() => setShowDeleteProjectConfirmation(true)}
                  title="Delete project"
                  aria-label={`Delete project ${project.name}`}
                >
                  <Trash2 size={16} />
                </button>
              )}
              <span className="project-details-key">{project.key}</span>
              <span className="project-details-status">{project.status || "Active"}</span>
            </div>
            <p>{project.description || "No project description."}</p>
          </div>
        </div>
        <button
          type="button"
          className="project-details-back"
          onClick={() => navigate(`/work/projects/${projectId}/eod`)}
        >
          <Calendar size={16} /> EOD reports
        </button>
      </header>

      <nav className="project-details-tabs" aria-label="Project sections">
        {["overview", "sprints", "tasks", ...(canManageProject ? ["members"] : [])].map((item) => (
          <button key={item} type="button" className={tab === item ? "active" : ""} onClick={() => setTab(item)}>
            {item === "overview" ? "Overview" : item === "sprints" ? "Sprints" : item === "members" ? "Members" : "Tasks"}
          </button>
        ))}
      </nav>

      {tab === "overview" && (
        <div className="project-details-content">
          <section className="project-overview-grid">
            <article className="project-overview-card"><span>Sprints</span><strong>{sprints.length}</strong><small>{activeSprint ? `Active: ${activeSprint.name}` : "No active sprint"}</small></article>
          </section>
          <section className="project-info-grid">
            <div><UserRound size={15} /><span>Project Lead</span><strong>{project.lead || project.project_lead || "Unassigned"}</strong></div>
            <div><Calendar size={15} /><span>Start Date</span><strong>{project.start_date || project.startDate || "Not set"}</strong></div>
            <div><Calendar size={15} /><span>End Date</span><strong>{project.end_date || project.endDate || "Not set"}</strong></div>
            <div><Layers3 size={15} /><span>Category</span><strong>{project.category || "General"}</strong></div>
          </section>
        </div>
      )}

      {tab === "sprints" && (
        <div className="project-details-content">
          <div className="project-section-toolbar">
            <h2>Sprints</h2>
            {canManageSprints && <button type="button" onClick={openSprintCreator}><Plus size={15} /> Create Sprint</button>}
          </div>
          {sprints.length ? (
            <div className="project-sprint-list">
              {sprints.map((sprint) => (
                <article key={sprint.id} className="project-sprint-card">
                  <div>
                    <strong>{sprint.name}</strong>
                    <span>{sprint.goals || sprint.goal || "No sprint goal"}</span>
                  </div>
                  <div className="project-sprint-meta">
                    <span>{sprint.status || "future"}</span>
                    <span>{sprint.duration_text || sprint.dates || "Dates not set"}</span>
                    {canEditSprints && <button type="button" className="project-sprint-edit" onClick={() => openSprintEditor(sprint)} title="Edit sprint" aria-label={`Edit ${sprint.name}`}><Pencil size={14} /></button>}
                    {canDeleteSprints && <button type="button" onClick={() => deleteSprint(sprint)} title="Delete sprint" aria-label={`Delete ${sprint.name}`}><Trash2 size={14} /></button>}
                  </div>
                </article>
              ))}
            </div>
          ) : <div className="project-empty-state"><Layers3 size={30} /><h3>No sprints in this project</h3></div>}
        </div>
      )}

      {tab === "tasks" && (
        <div className="project-details-content">
          <div className="project-section-toolbar">
            <h2>Tasks</h2>
            {canManageTasks && sprints.length > 0 && <button type="button" onClick={() => { setTaskSprint(String(sprints[0].id)); setModal("task"); }}><Plus size={15} /> Create Task</button>}
          </div>
          {tasks.length ? (
            <div className="project-task-list">
              {tasks.map((task) => (
                <article
                  key={task.id}
                  className={`project-task-row${canDeleteTasks ? " project-task-row--deletable" : ""}`}
                >
                  {task.status === "Done" ? <CheckCircle2 size={17} /> : <Circle size={17} />}
                  <strong>{task.taskId || task.task_key || task.id}</strong>
                  <span>{task.title}</span>
                  <b>{task.sp || task.estimated_sp || 0} SP</b>
                  {canDeleteTasks && (
                    <button
                      type="button"
                      className="project-task-delete"
                      onClick={() => deleteProjectTask(task)}
                      disabled={Boolean(deletingTaskId)}
                      title="Delete task"
                      aria-label={`Delete task ${task.taskId || task.task_key || task.id}`}
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </article>
              ))}
            </div>
          ) : <div className="project-empty-state"><Circle size={30} /><h3>No tasks in this project</h3></div>}
        </div>
      )}

      {tab === "members" && canManageProject && (
        <div className="project-details-content project-members-content">
          <div className="project-section-toolbar">
            <div><h2>Project members</h2><p>Manage project access without changing accounts, tasks, or reports.</p></div>
            <form
              className="project-member-add-form"
              onSubmit={(event) => {
                event.preventDefault();
                if (selectedMemberId) manageMember("add", selectedMemberId);
              }}
            >
              <select
                value={selectedMemberId}
                onChange={(event) => setSelectedMemberId(event.target.value)}
                aria-label="Select an employee to add"
              >
                <option value="">Select an employee</option>
                {teamMembership.available_members?.map((member) => (
                  <option key={member.id} value={member.id}>{member.name} · {member.employee_id || member.email}</option>
                ))}
              </select>
              <button type="submit" disabled={!selectedMemberId || Boolean(memberAction)}>
                <UserPlus size={15} /> Add member
              </button>
            </form>
          </div>
          {teamMembership.members?.length ? (
            <ul className="project-member-list">
              {teamMembership.members.map((member) => (
                <li key={member.id}>
                  <span className="project-member-avatar">
                    {(member.name || "?").split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}
                  </span>
                  <span className="project-member-identity">
                    <strong>{member.name}</strong>
                    <small>{member.employee_id || "Employee ID unavailable"} · {member.email}</small>
                  </span>
                  <span className="project-member-role">
                    {member.role === "team_lead" ? "Team Lead" : member.role === "admin" ? "Admin" : "Employee"}
                    {projectIsLedBy(project, member) && " · Project lead"}
                  </span>
                  {!projectIsLedBy(project, member) && (
                    <button
                      type="button"
                      className="project-member-remove"
                      onClick={() => confirmRemoveMember(member)}
                      disabled={Boolean(memberAction)}
                    >
                      {memberAction === member.id ? "Removing…" : "Remove"}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : <div className="project-empty-state"><UserPlus size={30} /><h3>No project members assigned</h3></div>}
          {!teamMembership.available_members?.length && <p className="project-member-hint">There are no unassigned employees available to add.</p>}
        </div>
      )}

      {modal === "sprint" && (
        <div className="project-details-modal-backdrop" onClick={closeSprintModal}>
          <form className="project-details-modal" onSubmit={editingSprint ? updateSprint : createSprint} onClick={(event) => event.stopPropagation()}>
            <div className="project-details-modal-header"><h2>{editingSprint ? "Edit Sprint" : "Create Sprint"}</h2><button type="button" onClick={closeSprintModal}><X size={16} /></button></div>
            <label>Sprint Name<input required value={sprintName} onChange={(event) => setSprintName(event.target.value)} /></label>
            <label>Sprint Goal<textarea value={sprintGoal} onChange={(event) => setSprintGoal(event.target.value)} /></label>
            <div className="project-details-modal-row">
              <label>Start Date<input type="date" value={sprintStart} onChange={(event) => setSprintStart(event.target.value)} /></label>
              <label>End Date<input type="date" min={sprintStart || undefined} value={sprintEnd} onChange={(event) => setSprintEnd(event.target.value)} /></label>
            </div>
            <div className="project-details-modal-actions"><button type="button" onClick={closeSprintModal}>Cancel</button><button type="submit">{editingSprint ? "Save Changes" : "Create Sprint"}</button></div>
          </form>
        </div>
      )}

      {modal === "task" && (
        <div className="project-details-modal-backdrop" onClick={() => setModal(null)}>
          <form className="project-details-modal" onSubmit={createTask} onClick={(event) => event.stopPropagation()}>
            <div className="project-details-modal-header"><h2>Create Task</h2><button type="button" onClick={() => setModal(null)}><X size={16} /></button></div>
            <label>Task Title<input required value={taskTitle} onChange={(event) => setTaskTitle(event.target.value)} /></label>
            <label>Sprint<select value={taskSprint} onChange={(event) => setTaskSprint(event.target.value)}>{sprints.map((sprint) => <option key={sprint.id} value={sprint.id}>{sprint.name}</option>)}</select></label>
            <label>Assignee<select value={taskAssignee} onChange={(event) => setTaskAssignee(event.target.value)}><option value="">Unassigned</option>{assignees.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select></label>
            <div className="project-details-modal-row">
              <label>Status<select value={taskStatus} onChange={(event) => setTaskStatus(event.target.value)}><option>Ready to start</option><option>In Progress</option><option>In Review</option><option>Done</option></select></label>
              <label>Type<select value={taskType} onChange={(event) => setTaskType(event.target.value)}><option>Task</option><option>Feature</option><option>Bug</option><option>Quality</option><option>Frontend Developer</option><option>Backend Developer</option><option>QA</option></select></label>
            </div>
            <div className="project-details-modal-row">
              <label>Story Points<select value={taskSP} onChange={(event) => setTaskSP(Number(event.target.value))}>{STORY_POINTS.map((value) => <option key={value} value={value}>{value} SP</option>)}</select></label>
              <div className="project-details-sprint-due-date">
                <span>Due Date (Sprint End Date)</span>
                <strong>{taskDueDate || "Sprint end date not set"}</strong>
              </div>
            </div>
            <div className="project-details-modal-actions"><button type="button" onClick={() => setModal(null)}>Cancel</button><button type="submit">Create Task</button></div>
          </form>
        </div>
      )}

      {showDeleteProjectConfirmation && (
        <div
          className="project-details-modal-backdrop"
          onClick={() => !isDeletingProject && setShowDeleteProjectConfirmation(false)}
        >
          <section
            className="project-details-delete-confirmation"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="project-details-delete-title"
            aria-describedby="project-details-delete-description"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="project-details-delete-confirmation-icon"><Trash2 size={20} /></div>
            <h2 id="project-details-delete-title">Delete {project.name}?</h2>
            <p id="project-details-delete-description">
              This permanently deletes the project and its sprints, tasks, comments, and attachments.
              This action cannot be undone.
            </p>
            <div className="project-details-modal-actions">
              <button type="button" onClick={() => setShowDeleteProjectConfirmation(false)} disabled={isDeletingProject}>Cancel</button>
              <button type="button" className="project-details-delete-confirm-button" onClick={deleteProjectRecord} disabled={isDeletingProject}>
                {isDeletingProject ? "Deleting..." : "Delete Project"}
              </button>
            </div>
          </section>
        </div>
      )}

      {toast && <div className="project-details-toast">{toast}</div>}
    </div>
  );
}
