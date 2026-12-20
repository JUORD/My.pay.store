(() => {
  if (window.__chatgptTaskRunnerLoaded) return;
  window.__chatgptTaskRunnerLoaded = true;
  const KEY = "chatgptTaskRunnerState";
  let state = {mode:"stopped", waiting:false, lastAssistant:"", lastUser:"", timer:null, stableTimer:null};
  const save = () => chrome.storage.local.set({[KEY]:{mode:state.mode,waiting:state.waiting}});
  const status = () => state.mode === "running" ? "يعمل" : state.mode === "paused" ? "متوقف مؤقتاً" : "متوقف";
  const notify = (title,message) => chrome.runtime.sendMessage({type:"TASK_RUNNER_NOTIFY",title,message}).catch(()=>{});
  const visible = el => !!(el && el.getClientRects().length && getComputedStyle(el).visibility !== "hidden");
  function composer(){
    return document.querySelector('#prompt-textarea') ||
      document.querySelector('[contenteditable="true"][data-placeholder]') ||
      document.querySelector('div[contenteditable="true"]');
  }
  function sendText(text){
    const el=composer(); if(!el) return false;
    el.focus();
    if(el.tagName==="TEXTAREA" || el.tagName==="INPUT"){
      const setter=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),"value")?.set;
      if(setter) setter.call(el,text); else el.value=text;
      el.dispatchEvent(new Event("input",{bubbles:true}));
    } else {
      el.replaceChildren();
      const p=document.createElement("p");p.textContent=text;el.appendChild(p);
      el.dispatchEvent(new InputEvent("input",{bubbles:true,inputType:"insertText",data:text}));
    }
    const form=el.closest("form");
    const submit=form?.querySelector('button[type="submit"]') ||
      document.querySelector('button[data-testid="send-button"]') ||
      document.querySelector('button[aria-label*="Send"],button[aria-label*="إرسال"]');
    if(submit && !submit.disabled){submit.click();return true;}
    el.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",code:"Enter",bubbles:true}));
    el.dispatchEvent(new KeyboardEvent("keyup",{key:"Enter",code:"Enter",bubbles:true}));
    return true;
  }
  function messages(role){
    const selectors=role==="assistant"
      ? '[data-message-author-role="assistant"]'
      : '[data-message-author-role="user"]';
    return [...document.querySelectorAll(selectors)].filter(visible);
  }
  function textOf(el){return (el?.innerText||el?.textContent||"").trim();}
  function generating(){
    return [...document.querySelectorAll("button")].some(b=>visible(b) &&
      /stop generating|停止生成|إيقاف التوليد/i.test((b.getAttribute("aria-label")||"")+" "+textOf(b)));
  }
  function maybeClickNativeSummaryContinue(){
    const candidates=[...document.querySelectorAll('button,[role="button"],a')].filter(visible);
    const match=candidates.find(el=>/continue in new chat|start a new chat|new chat with summary|متابعة في محادثة جديدة|محادثة جديدة.*ملخص|ابدأ محادثة جديدة/i.test(textOf(el)));
    if(match){match.click();return true;}
    return false;
  }
  function handleAssistantCompletion(){
    if(state.mode!=="running" || generating()) return;
    const last=messages("assistant").at(-1); if(!last) return;
    const content=textOf(last); if(!content || content===state.lastAssistant) return;
    clearTimeout(state.stableTimer);
    state.stableTimer=setTimeout(()=>{
      if(state.mode!=="running" || generating()) return;
      const latest=messages("assistant").at(-1); const latestText=textOf(latest);
      if(!latestText || latestText!==content) return;
      state.lastAssistant=latestText;
      if(/(^|\D)2002(\D|$)/.test(latestText)){
        state.mode="paused";state.waiting=true;save();
        notify("ChatGPT يحتاجك","ظهر الرمز 2002. افتح ChatGPT وتابع المحادثة، ثم أرسل «أنا مشيت» بعد الانتهاء.");
        return;
      }
      if(maybeClickNativeSummaryContinue()){
        state.waiting=true;save();
        notify("متابعة المحادثة","تم اختيار متابعة ChatGPT في محادثة جديدة. انتظر تحميل المحادثة.");
        setTimeout(()=>{state.waiting=false;if(state.mode==="running")sendText(".");},5000);
        return;
      }
      if(!state.waiting) sendText(".");
    },1800);
  }
  function checkUserResume(){
    const last=messages("user").at(-1);const value=textOf(last);
    if(value && value!==state.lastUser){state.lastUser=value;
      if(/أنا\s*مشيت|انا\s*مشيت/.test(value) && state.mode==="paused"){
        state.mode="running";state.waiting=false;save();setTimeout(()=>sendText("."),900);
      }
    }
  }
  const observer=new MutationObserver(()=>{checkUserResume();handleAssistantCompletion();});
  observer.observe(document.documentElement,{childList:true,subtree:true,characterData:true});
  chrome.runtime.onMessage.addListener((msg,_sender,reply)=>{
    if(msg?.type!=="TASK_RUNNER") return;
    if(msg.action==="status"){reply({status:status()});return true;}
    if(msg.action==="start"){
      state.mode="running";state.waiting=false;state.lastAssistant=textOf(messages("assistant").at(-1));save();
      const ok=sendText(msg.task);
      if(!ok){state.mode="stopped";save();reply({status:"تعذر البدء",error:"لم أجد مربع كتابة ChatGPT."});return true;}
      reply({status:"بدأت المهمة"});return true;
    }
    if(msg.action==="pause"){state.mode="paused";save();reply({status:status()});return true;}
    if(msg.action==="stop"){state.mode="stopped";state.waiting=false;clearTimeout(state.stableTimer);save();reply({status:status()});return true;}
  });
  chrome.storage.local.get(KEY,data=>{if(data[KEY]?.mode==="running"){state.mode="paused";save();}});
})();