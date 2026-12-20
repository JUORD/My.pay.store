const $ = id => document.getElementById(id);
async function activeTab(){const [tab]=await chrome.tabs.query({active:true,currentWindow:true});return tab;}
async function send(action, extra={}){const tab=await activeTab();if(!tab?.id||!/^https:\/\/(www\.)?chatgpt\.com\//.test(tab.url||"")){ $("error").textContent="افتح chatgpt.com أولاً.";return;}try{const result=await chrome.tabs.sendMessage(tab.id,{type:"TASK_RUNNER",action,...extra});$("status").textContent="الحالة: "+(result?.status||"تم إرسال الأمر");$("error").textContent=result?.error||"";}catch(e){$("error").textContent="تعذر الاتصال بالصفحة. أعد تحميل ChatGPT ثم افتح الإضافة مجدداً."}}
$("start").addEventListener("click",()=>{const task=$("task").value.trim();if(!task){$("error").textContent="اكتب المهمة أولاً.";return;}send("start",{task});});
$("pause").addEventListener("click",()=>send("pause"));
$("stop").addEventListener("click",()=>send("stop"));
(async()=>{const tab=await activeTab();if(tab?.id){try{const s=await chrome.tabs.sendMessage(tab.id,{type:"TASK_RUNNER",action:"status"});$("status").textContent="الحالة: "+(s?.status||"متوقف");}catch{}}})();