// Runs on the JobHunt website only, and passes its messages to the extension.
window.addEventListener("message", (e) => {
  if (e.source !== window || e.origin !== location.origin || e.data?.to !== "jobhunt-extension") return;
  const answer = (reply) => window.postMessage({ from: "jobhunt-extension", id: e.data.id, reply }, location.origin);
  try {
    chrome.runtime.sendMessage(e.data.body, (reply) => {
      const failed = chrome.runtime.lastError;
      if (!failed) answer(reply);
    });
  } catch {
    // The extension was updated or removed; a new copy of this file answers instead.
  }
});
