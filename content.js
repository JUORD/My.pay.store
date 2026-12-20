(() => {
  if (window.__chatgptTaskRunnerLoaded) return;
  window.__chatgptTaskRunnerLoaded = true;

  const KEY = "chatgptTaskRunnerState";
  const state = {
    mode: "stopped",
    waitingForReply: false,
    sending: false,
    lastProcessedAssistant: "",
    lastUser: "",
    candidateText: "",
    candidateSince: 0,
    retryAt: 0
  };

  const save = () => chrome.storage.local.set({
    [KEY]: { mode: state.mode, waitingForReply: state.waitingForReply }
  });
  const status = () => state.mode === "running" ? "يعمل" :
    state.mode === "paused" ? "متوقف مؤقتاً" : "متوقف";
  const notify = (title, message) => {
    try {
      const p = chrome.runtime.sendMessage({ type: "TASK_RUNNER_NOTIFY", title, message });
      if (p && p.catch) p.catch(() => {});
    } catch (_) {}
  };
  const visible = el => !!(el && el.getClientRects().length &&
    getComputedStyle(el).visibility !== "hidden" && getComputedStyle(el).display !== "none");

  function composer() {
    return document.querySelector("#prompt-textarea") ||
      document.querySelector('textarea[placeholder]') ||
      document.querySelector('[contenteditable="true"][data-placeholder]') ||
      document.querySelector('div[contenteditable="true"]');
  }

  function sendButton(el) {
    const form = el && el.closest("form");
    const selectors = [
      'button[data-testid="send-button"]',
      'button[aria-label*="Send message" i]',
      'button[aria-label*="Send" i]',
      'button[aria-label*="إرسال"]',
      'form button[type="submit"]'
    ];
    for (const selector of selectors) {
      const found = (form && form.querySelector(selector)) || document.querySelector(selector);
      if (visible(found) && !found.disabled && found.getAttribute("aria-disabled") !== "true") return found;
    }
    return null;
  }

  async function sendText(value) {
    if (state.sending) return false;
    const el = composer();
    if (!el) return false;
    state.sending = true;
    try {
      el.focus();
      if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
        const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
        if (setter) setter.call(el, value);
        else el.value = value;
        el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: value }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      } else {
        el.replaceChildren();
        const paragraph = document.createElement("p");
        paragraph.textContent = value;
        el.appendChild(paragraph);
        el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: value }));
      }

      // Wait for React/the composer to enable its actual Send button.
      await new Promise(resolve => setTimeout(resolve, 350));
      let button = sendButton(el);
      if (!button) {
        await new Promise(resolve => setTimeout(resolve, 700));
        button = sendButton(el);
      }
      if (!button) {
        state.retryAt = Date.now() + 1800;
        return false;
      }

      button.click();
      state.waitingForReply = true;
      state.candidateText = "";
      state.candidateSince = 0;
      state.retryAt = 0;
      save();
      return true;
    } catch (error) {
      state.retryAt = Date.now() + 1800;
      return false;
    } finally {
      state.sending = false;
    }
  }

  function messages(role) {
    const selector = role === "assistant"
      ? '[data-message-author-role="assistant"]'
      : '[data-message-author-role="user"]';
    return [...document.querySelectorAll(selector)].filter(visible);
  }
  const textOf = el => (el?.innerText || el?.textContent || "").trim();

  function generating() {
    const buttons = [...document.querySelectorAll("button")].filter(visible);
    return buttons.some(button => {
      const label = (button.getAttribute("aria-label") || "") + " " + textOf(button);
      return /stop generating|停止生成|إيقاف التوليد|إيقاف الإجابة/i.test(label);
    });
  }

  function clickSummaryContinue() {
    const candidates = [...document.querySelectorAll('button,[role="button"],a')].filter(visible);
    const target = candidates.find(el =>
      /continue in new chat|start a new chat|new chat with summary|متابعة في محادثة جديدة|محادثة جديدة.*ملخص|ابدأ محادثة جديدة/i.test(textOf(el)) ||
      /continue.*new chat|new chat.*summary/i.test(el.getAttribute("aria-label") || "")
    );
    if (!target) return false;
    target.click();
    state.waitingForReply = false;
    state.lastProcessedAssistant = "";
    state.candidateText = "";
    state.candidateSince = 0;
    save();
    return true;
  }

  async function processReply() {
    if (state.mode !== "running" || !state.waitingForReply || state.sending) return;
    if (generating()) {
      state.candidateText = "";
      state.candidateSince = 0;
      return;
    }

    const last = messages("assistant").at(-1);
    const current = textOf(last);
    if (!current || current === state.lastProcessedAssistant) return;

    if (current !== state.candidateText) {
      state.candidateText = current;
      state.candidateSince = Date.now();
      return;
    }
    // Require a stable assistant response before sending the next prompt.
    if (Date.now() - state.candidateSince < 3200) return;
    if (generating() || textOf(messages("assistant").at(-1)) !== current) return;

    state.lastProcessedAssistant = current;
    state.waitingForReply = false;

    if (/(^|\\D)2002(\\D|$)/.test(current)) {
      state.mode = "paused";
      save();
      notify("ChatGPT يحتاجك", "ظهر الرمز 2002. أكمل بنفسك، ثم أرسل «أنا مشيت» لاستئناف التكرار.");
      return;
    }

    if (clickSummaryContinue()) {
      notify("متابعة المحادثة", "تم الضغط على خيار متابعة المحادثة الجديدة إذا كان ظاهراً.");
      return;
    }

    // Send the next dot automatically. Retry if the page has not enabled Send yet.
    const sent = await sendText(".");
    if (!sent && state.mode === "running") {
      state.waitingForReply = false;
      state.retryAt = Date.now() + 1500;
    }
  }

  async function tick() {
    if (state.mode === "running" && !state.waitingForReply && !state.sending &&
        state.retryAt && Date.now() >= state.retryAt) {
      state.retryAt = 0;
      await sendText(".");
      return;
    }

    const lastUser = textOf(messages("user").at(-1));
    if (lastUser && lastUser !== state.lastUser) {
      state.lastUser = lastUser;
      if (/أنا\\s*مشيت|انا\\s*مشيت/.test(lastUser) && state.mode === "paused") {
        state.mode = "running";
        state.waitingForReply = false;
        state.retryAt = 0;
        save();
        await sendText(".");
        return;
      }
    }
    await processReply();
  }

  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (msg?.type !== "TASK_RUNNER") return;
    if (msg.action === "status") {
      reply({ status: status() });
      return true;
    }
    if (msg.action === "start") {
      state.mode = "running";
      state.waitingForReply = false;
      state.sending = false;
      state.lastProcessedAssistant = textOf(messages("assistant").at(-1));
      state.lastUser = textOf(messages("user").at(-1));
      state.candidateText = "";
      state.candidateSince = 0;
      state.retryAt = 0;
      save();
      sendText(msg.task).then(ok => {
        if (!ok) {
          state.mode = "stopped";
          state.waitingForReply = false;
          save();
          reply({ status: "تعذر الإرسال", error: "لم أتمكن من الضغط على زر الإرسال. تأكد أن مربع الكتابة ظاهر ثم أعد المحاولة." });
        } else {
          reply({ status: "بدأت المهمة، وسيتم إرسال النقاط تلقائياً." });
        }
      });
      return true;
    }
    if (msg.action === "pause") {
      state.mode = "paused";
      save();
      reply({ status: status() });
      return true;
    }
    if (msg.action === "stop") {
      state.mode = "stopped";
      state.waitingForReply = false;
      state.retryAt = 0;
      save();
      reply({ status: status() });
      return true;
    }
  });

  chrome.storage.local.get(KEY, data => {
    if (data[KEY]?.mode === "running") {
      state.mode = "paused";
      save();
    }
  });

  setInterval(() => { tick().catch(() => {}); }, 700);
})();