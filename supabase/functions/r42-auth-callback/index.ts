// Staging-only R42 magic-link callback. Do not deploy to production.
Deno.serve((req: Request) => {
  const u = new URL(req.url);
  if (req.method !== "GET" || !u.pathname.endsWith("/functions/v1/r42-auth-callback")) return new Response("Not found", {status:404});
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>Einstein Minds staging sign-in</title><style>body{font:16px system-ui;max-width:560px;margin:12vh auto;padding:24px;color:#171717}main{border:1px solid #ddd;border-radius:16px;padding:28px}button{padding:12px 18px;border:0;border-radius:9px;background:#222;color:white;font-size:15px}#status{margin-top:18px;white-space:pre-wrap}small{color:#666}</style></head><body><main><h1>Einstein Minds staging sign-in</h1><p>This page is only for the isolated R42 staging project.</p><div id="status" role="status" aria-live="polite">Checking one-time sign-in…</div><button id="health" hidden>Verify authenticated staging connection</button><p><small>No session token is displayed. Do not share your sign-in link.</small></p></main><script type="module">
import {createClient} from "https://esm.sh/@supabase/supabase-js@2.89.0";
const url="https://ndbqwonnbxhrcgzhnulb.supabase.co", key="sb_publishable_6rOgUAAlzMFPR1oMVZwWCg_noEMD5tL";
const sb=createClient(url,key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
const status=document.getElementById("status"), button=document.getElementById("health");
try {
 const h=new URLSearchParams(location.hash.slice(1)), at=h.get("access_token"), rt=h.get("refresh_token"), err=h.get("error_description")||h.get("error");
 history.replaceState(null,"",location.pathname);
 if(err) throw Error("The one-time sign-in link was rejected or expired. Request a new link.");
 if(at&&rt){const {error}=await sb.auth.setSession({access_token:at,refresh_token:rt});if(error)throw Error("Could not establish staging session. Request a new link.");}
 const {data,error}=await sb.auth.getSession();if(error||!data.session)throw Error("No authenticated staging session. Request a new link.");
 status.textContent="Staging sign-in successful.";button.hidden=false;
} catch(e){status.textContent=e instanceof Error?e.message:"Staging sign-in failed.";}
button.addEventListener("click",async()=>{button.disabled=true;status.textContent="Checking authenticated staging Agent…";try{
 const {data,error}=await sb.auth.getSession();if(error||!data.session)throw Error("Staging session expired.");
 const r=await fetch(url+"/functions/v1/agent",{method:"POST",headers:{"Content-Type":"application/json","apikey":key,"Authorization":"Bearer "+data.session.access_token},body:JSON.stringify({action:"health"})});
 const d=await r.json();if(!r.ok||d.ready!==true)throw Error("Agent check failed ("+(d.code||r.status)+").");
 status.textContent="PASS — authenticated staging session accepted; Agent provider health is ready. No learner prompt was submitted.";
 }catch(e){status.textContent=e instanceof Error?e.message:"Authenticated check failed.";}finally{button.disabled=false;}});
</script></body></html>`;
 return new Response(html,{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store, max-age=0","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; script-src 'unsafe-inline' https://esm.sh; connect-src https://ndbqwonnbxhrcgzhnulb.supabase.co https://esm.sh; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"}});
});