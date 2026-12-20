chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "TASK_RUNNER_NOTIFY") {
    chrome.notifications.create({
      type: "basic",
      iconUrl: "icon.png",
      title: message.title || "ChatGPT Task Runner",
      message: message.message || "The task needs your attention."
    });
  }
});