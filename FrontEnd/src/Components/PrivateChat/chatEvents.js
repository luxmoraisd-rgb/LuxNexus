export const OPEN_PRIVATE_CHAT_EVENT = "nexus:open-private-chat";

export const openPrivateChat = (channel) => {
  window.dispatchEvent(
    new CustomEvent(OPEN_PRIVATE_CHAT_EVENT, { detail: channel }),
  );
};
