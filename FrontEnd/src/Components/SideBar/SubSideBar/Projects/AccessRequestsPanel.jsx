import { useCallback, useEffect, useState } from "react";
import { ArrowRight, Clock3, ShieldCheck } from "lucide-react";
import {
  createAccessRequest,
  fetchAccessRequests,
  fetchProjectAccessOptions,
} from "./projectsApi";
import "./accessRequests.css";

const requestError = (error) =>
  error.response?.data?.detail ||
  error.response?.data?.project_id ||
  error.response?.data?.request_type ||
  "The request could not be completed. Please try again.";

const formatDate = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : date.toLocaleDateString();
};

export default function AccessRequestsPanel({ role }) {
  const [requests, setRequests] = useState([]);
  const [projectOptions, setProjectOptions] = useState([]);
  const [selectedProject, setSelectedProject] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const loadRequests = useCallback(async () => {
    setIsLoading(true);
    setError("");
    try {
      const requestResults = await fetchAccessRequests();
      setRequests(requestResults);
      if (role === "team_lead") {
        setProjectOptions(await fetchProjectAccessOptions());
      }
    } catch (loadError) {
      setError(requestError(loadError));
    } finally {
      setIsLoading(false);
    }
  }, [role]);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  const submitRequest = async (requestType) => {
    setError("");
    setMessage("");
    setIsSubmitting(true);
    try {
      const payload =
        requestType === "project_access"
          ? { request_type: requestType, project_id: selectedProject }
          : { request_type: requestType };
      await createAccessRequest(payload);
      setMessage("Your request has been sent to an Admin for review.");
      setSelectedProject("");
      await loadRequests();
    } catch (submitError) {
      setError(requestError(submitError));
    } finally {
      setIsSubmitting(false);
    }
  };

  const pendingAdminRequest = requests.some(
    (item) => item.request_type === "admin_access" && item.status === "pending"
  );
  const pendingTeamLeadRequest = requests.some(
    (item) => item.request_type === "team_lead" && item.status === "pending"
  );
  const pendingProjectIds = new Set(
    requests
      .filter(
        (item) =>
          item.request_type === "project_access" && item.status === "pending"
      )
      .map((item) => item.project_id)
  );
  const requestableProjects = projectOptions.filter(
    (project) => !pendingProjectIds.has(project.id)
  );

  if (!["user", "team_lead"].includes(role)) return null;

  return (
    <section className="access-requests-panel">
      <div className="access-requests-heading">
        <span className="access-requests-icon">
          <ShieldCheck size={19} aria-hidden="true" />
        </span>
        <div>
          <h2>Access requests</h2>
          <p>
            {role === "user"
              ? "Request Admin or Team Lead access from an Admin."
              : "Request view-only access to another project."}
          </p>
        </div>
      </div>

      {error && (
        <div className="access-request-message error" role="alert">
          {error}
        </div>
      )}
      {message && (
        <div className="access-request-message success" role="status">
          {message}
        </div>
      )}

      {role === "user" ? (
        <div className="access-request-form">
          <div className="access-request-role-actions">
            <button
              type="button"
              className="access-request-submit"
              disabled={isSubmitting || pendingAdminRequest}
              onClick={() => submitRequest("admin_access")}
            >
              {pendingAdminRequest ? "Admin request pending" : "Request Admin access"}
              {!pendingAdminRequest && <ArrowRight size={16} aria-hidden="true" />}
            </button>
            <button
              type="button"
              className="access-request-submit"
              disabled={isSubmitting || pendingTeamLeadRequest}
              onClick={() => submitRequest("team_lead")}
            >
              {pendingTeamLeadRequest ? "Team Lead request pending" : "Request Team Lead access"}
              {!pendingTeamLeadRequest && <ArrowRight size={16} aria-hidden="true" />}
            </button>
          </div>
        </div>
      ) : (
        <div className="access-request-form">
          <label htmlFor="project-access-request">Project</label>
          <div className="access-request-select-row">
            <select
              id="project-access-request"
              value={selectedProject}
              onChange={(event) => setSelectedProject(event.target.value)}
              disabled={isLoading || requestableProjects.length === 0}
            >
              <option value="">
                {requestableProjects.length
                  ? "Choose a project"
                  : "No additional projects available"}
              </option>
              {requestableProjects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}{project.key ? ` (${project.key})` : ""}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="access-request-submit"
              disabled={isSubmitting || !selectedProject}
              onClick={() => submitRequest("project_access")}
            >
              Request access
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      <div className="access-request-history">
        <h3>Request history</h3>
        {isLoading ? (
          <p className="access-request-empty">Loading requests…</p>
        ) : requests.length === 0 ? (
          <p className="access-request-empty">No access requests yet.</p>
        ) : (
          <ul>
            {requests.map((item) => (
              <li key={item.id}>
                <span>
                  <strong>
                    {item.request_type === "admin_access"
                      ? "Admin access"
                      : item.request_type === "team_lead"
                        ? "Team Lead access"
                        : `${item.project_name || "Project"} view access`}
                  </strong>
                  <small>
                    <Clock3 size={12} aria-hidden="true" />
                    {formatDate(item.requested_at)}
                  </small>
                </span>
                <span className={`access-request-status ${item.status}`}>
                  {item.status}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
