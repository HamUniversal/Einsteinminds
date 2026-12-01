// Isolated R42 staging callback. This function is not used by production.
Deno.serve((req: Request) => {
  if (req.method !== "GET") return new Response("Not found", { status: 404 });
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>Einstein Minds staging sign-in</title>
<style>body{font:16px system-ui,sans-serif;max-width:600px;margin:10vh auto;padding:24px;color:#171717}main{border:1px solid #ddd;border-radius:16px;padding:28px}button{padding:12px 18px;border:0;border-radius:9px;background:#222;color:#fff;font-size:15px;cursor:pointer}button:disabled{opacity:.5;cursor:wait}#status{margin:18px 0;white-space:pre-wrap;line-height:1.5}small{color:#666}</style></head>
<body><main><h1>Einstein Minds staging sign-in</h1><p>This page is only for the isolated R42 staging project.</p><div id="status" role="status" aria-live="polite">Checking one-time sign-in…</div><button id="health" hidden>Verify authenticated staging connection</button><p><small>No session token is displayed. Do not share your sign-in link.</small></p></main>
<script>
(function () {
"use strict";
var projectUrl="https://ndbqwonnbxhrcgzhnulb.supabase.co";
var apiKey="sb_publishable_6rOgUAAlzMFPR1oMVZwWCg_noEMD5tL";
var status=document.getElementById("status"),button=document.getElementById("health"),session=null;
function message(s){status.textContent=s;}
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
async function initialize(){
 var p=new URLSearchParams(location.hash.slice(1)),at=p.get("access_token"),rt=p.get("refresh_token"),authError=p.get("error_description")||p.get("error");
 history.replaceState(null,"",location.pathname);
 try{
  if(authError)throw Error("The one-time sign-in link was rejected or expired. Request a new link.");
  if(at){
   if(await verifyAccessToken(at))saveSession({access_token:at,refresh_token:rt||""});
   else if(rt){var renewed=await refreshSession(rt);if(!saveSession(renewed))throw Error("The one-time session could not be verified. Request a fresh sign-in link.");if(!(await verifyAccessToken(session.access_token)))throw Error("The staging session could not be verified. Request a fresh sign-in link.");}
   else throw Error("The sign-in token was not accepted. Request a fresh sign-in link.");
  }else{
   try{var stored=JSON.parse(sessionStorage.getItem("r42_staging_auth")||"null");if(stored&&stored.access_token&&await verifyAccessToken(stored.access_token))session=stored;}catch(_){}
  }
  if(!session)throw Error("No authenticated staging session was found. Open a fresh Supabase sign-in link.");
  message("Staging sign-in successful. The authenticated session has been verified.");button.hidden=false;
 }catch(e){message(e&&e.message?e.message:"Staging sign-in failed. Request a fresh link.");}
}
button.addEventListener("click",async function(){
 button.disabled=true;message("Checking authenticated staging Agent…");
 try{
  if(!session){var stored=JSON.parse(sessionStorage.getItem("r42_staging_auth")||"null");if(!stored||!stored.access_token)throw Error("No authenticated staging session is available.");session=stored;}
  if(!(await verifyAccessToken(session.access_token))){if(!session.refresh_token)throw Error("Staging session expired. Request a fresh sign-in link.");var renewed=await refreshSession(session.refresh_token);if(!saveSession(renewed))throw Error("Could not renew staging session. Request a fresh sign-in link.");}
  var r=await fetch(projectUrl+"/functions/v1/agent",{method:"POST",headers:{"Content-Type":"application/json","apikey":apiKey,"Authorization":"Bearer "+session.access_token},body:JSON.stringify({action:"health"})});
  var d=await r.json();if(!r.ok||d.ready!==true)throw Error("Authenticated Agent health check failed ("+(d.code||r.status)+").");
  message("PASS — authenticated staging session accepted; Agent provider health is ready. No learner prompt was submitted.");
 }catch(e){message(e&&e.message?e.message:"Authenticated staging check failed.");}finally{button.disabled=false;}
});
initialize();
})();
</script></body></html>`;
  return new Response(html,{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store, max-age=0","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; script-src 'unsafe-inline'; connect-src https://ndbqwonnbxhrcgzhnulb.supabase.co; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"}});
});