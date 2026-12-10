import axios from "axios";

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000/api";

const chatClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
});

chatClient.interceptors.request.use((config) => {
  const token =
    typeof window !== "undefined" ? sessionStorage.getItem("token") : null;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

const channelUrl = (channel) => {
  if (channel.type === "direct") {
    return `/chats/direct/${encodeURIComponent(channel.memberId)}/`;
  }
  if (channel.type === "team") {
    return `/chats/teams/${encodeURIComponent(channel.teamId)}/`;
  }
  if (channel.type === "team_leads") {
    return "/chats/team-leads/";
  }
  throw new Error("Unsupported private chat type.");
};

const requestMessage = (channel, payload) => {
  const files = payload.files || [];
  const mentions = payload.mentions || [];
  if (!files.length) {
    return chatClient.post(channelUrl(channel), {
      content: payload.content,
      mentions,
    });
  }

  const formData = new FormData();
  formData.append("content", payload.content || "");
  formData.append("mentions", JSON.stringify(mentions));
  files.forEach((file) => formData.append("files", file));
  return chatClient.post(channelUrl(channel), formData);
};

export const chatApi = {
  getMessages: async (channel, params = {}) =>
    (await chatClient.get(channelUrl(channel), { params })).data,
  sendMessage: async (channel, payload) =>
    (await requestMessage(channel, payload)).data,
  markRead: async (channel) =>
    (await chatClient.post(`${channelUrl(channel)}read/`)).data,
  getDirectUnread: async () =>
    (await chatClient.get("/chats/direct/unread/")).data,
  getTeams: async () => (await chatClient.get("/chats/teams/")).data,
  getTeamLeads: async () =>
    (await chatClient.get("/chats/team-leads/")).data,
  getAttachment: async (attachmentId) =>
    (await chatClient.get(
      `/chats/attachments/${encodeURIComponent(attachmentId)}/`,
      { responseType: "blob" },
    )).data,
};

export default chatApi;
