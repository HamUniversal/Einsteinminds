// Isolated R42 staging callback and QA harness. Never deploy to production.
Deno.serve((req: Request) => {
  if (req.method !== "GET") return new Response("Not found", { status: 404 });
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>Einstein Minds R42 staging verification</title>
<style>
body{font:16px system-ui,sans-serif;max-width:720px;margin:6vh auto;padding:20px;color:#171717;line-height:1.5}
main{border:1px solid #ddd;border-radius:16px;padding:26px}
section{border-top:1px solid #ddd;margin-top:24px;padding-top:20px}
button{padding:11px 16px;border:0;border-radius:9px;background:#222;color:#fff;font-size:15px;cursor:pointer;margin:10px 0}
button:disabled{opacity:.5;cursor:wait}
#status{margin:16px 0;white-space:pre-wrap}
.notice{background:#f6f6f6;border-radius:9px;padding:14px;white-space:pre-wrap}
.reply{white-space:pre-wrap;border:1px solid #ddd;border-radius:9px;padding:14px;margin:12px 0}
label{display:block;margin:12px 0}
input[type=text]{width:100%;box-sizing:border-box;padding:12px;border:1px solid #bbb;border-radius:8px;font:inherit}
small{color:#666}
[hidden]{display:none!important}
</style></head>
<body><main>
<h1>Einstein Minds R42 staging verification</h1>
<p>This page is only for the isolated R42 staging project. It does not change production.</p>
<div id="status" role="status" aria-live="polite">Checking one-time sign-in…</div>

<section id="healthSection" hidden>
<h2>1. Authenticated service check</h2>
<p>Verify that the signed-in staging account can reach the Agent function.</p>
<button id="health">Verify authenticated staging connection</button>
<div id="healthResult" role="status"></div>
</section>

<section id="consentSection" hidden>
<h2>2. Learning-record permission</h2>
<div id="consentStatus" role="status">Checking the current staging consent notice…</div>
<div id="notice" class="notice" hidden></div>
<label id="agreeLabel" hidden><input id="agree" type="checkbox"> I have read this notice and agree to enable learning-record capture for this staging QA test.</label>
<button id="grant" hidden disabled>Confirm staging consent</button>
</section>

<section id="assessmentSection" hidden>
<h2>3. R42 assessment lifecycle test</h2>
<p>This sends one test tutoring turn to the staging Agent. The answer below is entered by the test participant.</p>
<button id="startAssessment">Start one-question assessment test</button>
<div id="tutorReply" class="reply" hidden></div>
<label id="answerLabel" hidden>Answer the tutor's check question
<input id="answer" type="text" autocomplete="off" maxlength="300" placeholder="Enter your answer">
</label>
<button id="submitAnswer" hidden>Submit answer</button>
<div id="assessmentResult" role="status"></div>
</section>

<p><small>No authentication token is displayed. The test is confined to the staging Supabase project.</small></p>
</main>
<script>
(function(){
"use strict";
var projectUrl="https://ndbqwonnbxhrcgzhnulb.supabase.co";
var apiKey="sb_publishable_6rOgUAAlzMFPR1oMVZwWCg_noEMD5tL";
var session=null,threadId=null,firstReply="",tutorState=null,healthPassed=false,consentEnabled=false,consentInfo=null;
var el=function(id){return document.getElementById(id);};
function message(s){el("status").textContent=s;}
function authHeaders(){return {"apikey":apiKey,"Authorization":"Bearer "+session.access_token,"Content-Type":"application/json"};}
function saveSession(v){
 if(!v||typeof v.access_token!=="string"||!v.access_token)return false;
 session={access_token:v.access_token,refresh_token:typeof v.refresh_token==="string"?v.refresh_token:""};
 try{sessionStorage.setItem("r42_staging_auth",JSON.stringify(session));}catch(_){}
 return true;
}
async function verifyAccessToken(token){
 var r=await fetch(projectUrl+"/auth/v1/user",{headers:{"apikey":apiKey,"Authorization":"Bearer "+token}});
 if(!r.ok)return false;var u=await r.json();return !!(u&&u.id);
}
async function refreshSession(token){
 var r=await fetch(projectUrl+"/auth/v1/token?grant_type=refresh_token",{method:"POST",headers:{"Content-Type":"application/json","apikey":apiKey},body:JSON.stringify({refresh_token:token})});
 if(!r.ok)return null;return await r.json();
}
async function ensureSession(){
 if(!session){try{session=JSON.parse(sessionStorage.getItem("r42_staging_auth")||"null");}catch(_){}}
 if(!session||!session.access_token)throw Error("No authenticated staging session is available.");
 if(!(await verifyAccessToken(session.access_token))){
  if(!session.refresh_token)throw Error("Staging session expired. Request a fresh sign-in link.");
  var renewed=await refreshSession(session.refresh_token);
  if(!saveSession(renewed))throw Error("Could not renew staging session. Request a fresh sign-in link.");
 }
 return session;
}
async function apiPost(path,body,extraHeaders){
 await ensureSession();
 var headers=authHeaders();if(extraHeaders)Object.keys(extraHeaders).forEach(function(k){headers[k]=extraHeaders[k];});
 var r=await fetch(projectUrl+path,{method:"POST",headers:headers,body:JSON.stringify(body)});
 var data=await r.json().catch(function(){return {};});
 if(!r.ok)throw Error(data.error||data.message||("Request failed ("+r.status+")."));
 return data;
}
async function initialize(){
 var p=new URLSearchParams(location.hash.slice(1)),at=p.get("access_token"),rt=p.get("refresh_token"),authError=p.get("error_description")||p.get("error");
 history.replaceState(null,"",location.pathname);
 try{
  if(authError)throw Error("The one-time sign-in link was rejected or expired. Request a new link.");
  if(at){
   if(await verifyAccessToken(at))saveSession({access_token:at,refresh_token:rt||""});
   else if(rt){var renewed=await refreshSession(rt);if(!saveSession(renewed)||!(await verifyAccessToken(session.access_token)))throw Error("The one-time session could not be verified. Request a fresh link.");}
   else throw Error("The sign-in token was not accepted. Request a fresh link.");
  }else{
   try{var stored=JSON.parse(sessionStorage.getItem("r42_staging_auth")||"null");if(stored&&stored.access_token&&await verifyAccessToken(stored.access_token))session=stored;}catch(_){}
  }
  if(!session)throw Error("No authenticated staging session was found. Open the newest Supabase sign-in email.");
  message("PASS — staging sign-in verified for the authenticated account.");
  el("healthSection").hidden=false;
 }catch(e){message(e&&e.message?e.message:"Staging sign-in failed.");}
}
el("health").addEventListener("click",async function(){
 el("health").disabled=true;el("healthResult").textContent="Checking…";
 try{
  var d=await apiPost("/functions/v1/agent",{action:"health"});
  if(d.ready!==true)throw Error("Agent provider health is not ready.");
  healthPassed=true;el("healthResult").textContent="PASS — authenticated Agent accepted the staging session; provider health is ready. No learner prompt was submitted.";
  await loadConsentStatus();
 }catch(e){el("healthResult").textContent=e.message||"Authenticated Agent health check failed.";}
 finally{el("health").disabled=false;}
});
async function loadConsentStatus(){
 el("consentSection").hidden=false;el("consentStatus").textContent="Checking the approved notice…";
 try{
  consentInfo=await apiPost("/functions/v1/learning-record-consent",{action:"status"});
  if(consentInfo.enabled===true){
   consentEnabled=true;el("consentStatus").textContent="Consent is already active for this staging account.";
   el("assessmentSection").hidden=false;return;
  }
  if(consentInfo.consent_available!==true||typeof consentInfo.consent_notice_text!=="string"||!consentInfo.consent_notice_text){
   throw Error("The approved consent notice is not available or did not pass its configuration check. No consent was recorded.");
  }
  el("consentStatus").textContent="Review the exact approved notice below. Nothing is recorded until you check the box and confirm.";
  el("notice").textContent=consentInfo.consent_notice_text;
  el("notice").hidden=false;el("agreeLabel").hidden=false;el("grant").hidden=false;el("grant").disabled=true;
 }catch(e){el("consentStatus").textContent=e.message||"Consent status could not be verified.";}
}
el("agree").addEventListener("change",function(){el("grant").disabled=!el("agree").checked;});
el("grant").addEventListener("click",async function(){
 if(!el("agree").checked||!consentInfo)return;
 el("grant").disabled=true;el("consentStatus").textContent="Recording the explicit staging consent…";
 try{
  var result=await apiPost("/functions/v1/learning-record-consent",{
   action:"grant",confirmed:true,policy_version:consentInfo.consent_policy_version,notice_sha256:consentInfo.consent_notice_sha256
  },{"Idempotency-Key":crypto.randomUUID()});
  if(result.enabled!==true)throw Error("Consent was not confirmed as active. No assessment will be started.");
  consentEnabled=true;el("consentStatus").textContent="PASS — staging consent recorded and verified.";
  el("notice").hidden=true;el("agreeLabel").hidden=true;el("grant").hidden=true;el("assessmentSection").hidden=false;
 }catch(e){el("consentStatus").textContent=e.message||"Consent could not be recorded.";el("grant").disabled=false;}
});
el("startAssessment").addEventListener("click",async function(){
 el("startAssessment").disabled=true;el("assessmentResult").textContent="Sending the first staging tutor turn…";
 try{
  if(!healthPassed||!consentEnabled)throw Error("Authenticated health and explicit consent must pass first.");
  threadId=crypto.randomUUID();
  var result=await apiPost("/functions/v1/agent",{
   mode:"teach",intent:"hint",thread_id:threadId,history:[],
   prompt:"Teach me the basics of addition for whole numbers. Briefly explain that addition combines quantities, using 2 + 3 = 5 as the example. Then ask exactly one fresh independent check question as the final line: What is 4 + 3? Do not reveal the answer.",
   tutor_state:{subjectArea:"mathematics",learnerLevel:"beginner",lessonGoal:"Understand basic addition",currentConcept:"Addition",understanding:"unassessed",lastCheck:"not_assessed",independentCheck:false}
  });
  if(!result.reply||result.learning_state_updated!==true)throw Error("The tutor response did not return an accepted learning-state record. No pass can be claimed.");
  firstReply=result.reply;tutorState=result.learning_state;el("tutorReply").textContent=result.reply;el("tutorReply").hidden=false;
  el("answerLabel").hidden=false;el("submitAnswer").hidden=false;el("assessmentResult").textContent="First tutor turn received. Answer the final check question above without requesting a hint.";
 }catch(e){el("assessmentResult").textContent=e.message||"Could not start assessment test.";}
 finally{el("startAssessment").disabled=false;}
});
el("submitAnswer").addEventListener("click",async function(){
 var answer=el("answer").value.trim();if(!answer){el("assessmentResult").textContent="Enter an answer first.";return;}
 el("submitAnswer").disabled=true;el("assessmentResult").textContent="Submitting your independent answer for assessment…";
 try{
  var result=await apiPost("/functions/v1/agent",{
   mode:"teach",intent:"hint",thread_id:threadId,
   history:[{role:"assistant",content:firstReply}],
   prompt:answer,tutor_state:tutorState
  });
  el("assessmentResult").textContent=(result.reply||"Tutor response received.")+"\n\nLearning-state update accepted: "+String(result.learning_state_updated===true)+". The server-side event and assessment records will be verified separately.";
 }catch(e){el("assessmentResult").textContent=e.message||"Assessment response failed.";}
 finally{el("submitAnswer").disabled=false;}
});
initialize();
})();
</script></body></html>`;
 const response = new Response(html);
  response.headers.set("content-type", "text/html; charset=utf-8");
  response.headers.set("cache-control", "no-store, max-age=0");
  response.headers.set("referrer-policy", "no-referrer");
  response.headers.set("x-content-type-options", "nosniff");
  response.headers.set("content-security-policy", "default-src 'none'; script-src 'unsafe-inline'; connect-src https://ndbqwonnbxhrcgzhnulb.supabase.co; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
  return response;
});