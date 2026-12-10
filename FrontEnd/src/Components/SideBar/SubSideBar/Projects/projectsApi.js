import axios from "axios";
import { API_BASE_URL } from "../MyTasks/Backlog/backlogApi";

export const projectsClient = axios.create({
  baseURL: API_BASE_URL,
  headers: { "Content-Type": "application/json" },
  timeout: 8000,
});

projectsClient.interceptors.request.use((config) => {
  const token =
    typeof window !== "undefined"
      ? sessionStorage.getItem("token") || localStorage.getItem("token")
      : null;
  if (token && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export const fetchProjects = async (params = {}) => {
  const response = await projectsClient.get("/projects/", { params });
  if (!Array.isArray(response.data)) {
    throw new Error("The project response did not contain a list.");
  }
  return response.data;
};

export const fetchProject = async (projectId) => {
  const response = await projectsClient.get(`/projects/${projectId}/`);
  return response.data;
};

export const fetchProjectStats = async () => {
  const response = await projectsClient.get("/projects/stats/");
  return response.data;
};

export const fetchAdminProjectOverview = async () => {
  const response = await projectsClient.get("/projects/admin-overview/");
  return response.data;
};

export const searchAdminWorkspace = async (query, config = {}) => {
  const response = await projectsClient.get("/admin/search/", {
    params: { q: query },
    ...config,
  });
  return response.data.results;
};

export const fetchProjectMembers = async (projectId) => {
  const response = await projectsClient.get(`/projects/${projectId}/members/`);
  return response.data;
};

export const addProjectMember = async (projectId, memberId) => {
  const response = await projectsClient.post(`/projects/${projectId}/members/`, {
    member_id: memberId,
  });
  return response.data;
};

export const removeProjectMember = async (projectId, memberId) => {
  const response = await projectsClient.delete(`/projects/${projectId}/members/`, {
    data: { member_id: memberId },
  });
  return response.data;
};

export const fetchProjectOverview = async (projectId) => {
  const response = await projectsClient.get(`/projects/${projectId}/overview/`);
  return response.data;
};

export const fetchProjectSprintOverview = async (projectId, sprintId, source) => {
  const response = await projectsClient.get(
    `/projects/${projectId}/sprints/${sprintId}/overview/`,
    { params: source ? { source } : undefined }
  );
  return response.data;
};

export const fetchAccessRequests = async (params = {}) => {
  const response = await projectsClient.get("/access-requests/", { params });
  return response.data;
};

export const createAccessRequest = async (data) => {
  const response = await projectsClient.post("/access-requests/", data);
  return response.data;
};

export const fetchProjectAccessOptions = async () => {
  const response = await projectsClient.get("/projects/access-options/");
  return response.data;
};

export const reviewAccessRequest = async (requestId, decision) => {
  const response = await projectsClient.post(
    `/access-requests/${requestId}/decision/`,
    { decision }
  );
  return response.data;
};

export const createProject = async (projectData) => {
  const response = await projectsClient.post("/projects/", projectData);
  return response.data;
};

export const updateProject = async (projectId, updates) => {
  const response = await projectsClient.patch(`/projects/${projectId}/`, updates);
  return response.data;
};

export const deleteProject = async (projectId) => {
  await projectsClient.delete(`/projects/${projectId}/`);
  return true;
};

export const fetchTrashItems = async () => {
  const response = await projectsClient.get("/trash/");
  return response.data.items;
};

export const restoreTrashItem = async (item) => {
  const path =
    item.kind === "project"
      ? `/trash/projects/${encodeURIComponent(item.id)}/restore/`
      : `/trash/tasks/${encodeURIComponent(item.source)}/${encodeURIComponent(item.id)}/restore/`;
  const response = await projectsClient.post(path);
  return response.data;
};

export const setActiveWorkspaceProject = async (projectId) => {
  const response = await projectsClient.post(`/projects/${projectId}/set_active/`);
  return response.data;
};
