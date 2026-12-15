import { createClient } from "npm:@supabase/supabase-js@2";

const ALLOWED = new Set(["https://einsteinminds.com","https://www.einsteinminds.com","http://localhost:8888"]);
const isAllowed = (origin: string | null) => {
  if (!origin || ALLOWED.has(origin)) return true;
  try {
    const u = new URL(origin);
    return u.protocol === "https:" && !u.port && u.hostname.endsWith(".hostingersite.com");
  } catch { return false; }
};
const cors = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && isAllowed(origin) ? origin : "https://einsteinminds.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Content-Type": "application/json; charset=utf-8",
});
const reply = (body: unknown, status = 200, origin: string | null = null) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(origin), "Cache-Control": "no-store" } });
const clean = (v: unknown, max = 500) => typeof v === "string" ? v.replace(/\u0000/g,"").trim().slice(0,max) : "";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const validStages = new Set(["pre_k","kindergarten","primary","middle","secondary","vocational","undergraduate","graduate","doctoral","professional","entrepreneur","lifelong"]);
const domains = new Set(["agri","arts","biz","food","design","early","emerg","eng","film","sport","games","health","human","lang","law","lead","ling","math","music","sci","social","space","uni","voc"]);
const categoryMap: Record<string,string> = {
  agri:"agriculture",arts:"arts",biz:"business",food:"culinary",design:"making",early:"early",
  emerg:"emerging",eng:"tech",film:"film",sport:"fitness",games:"esports",health:"health",
  human:"humanities",lang:"language",law:"law",lead:"leadership",ling:"linguistics",
  math:"math",music:"audio",sci:"science",social:"social",space:"space",uni:"university",voc:"vocational"
};

function envPublicKey() {
  if (Deno.env.get("SUPABASE_ANON_KEY")) return Deno.env.get("SUPABASE_ANON_KEY")!;
  try { return String(JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}").default || ""); }
  catch { return ""; }
}
function isTrustedAdmin(user: any) {
  const app = user?.app_metadata || {};
  const role = clean(app.role,40).toLowerCase();
  const roles = Array.isArray(app.roles) ? app.roles.map((x:unknown)=>clean(x,40).toLowerCase()) : [];
  if (role === "admin" || roles.includes("admin") || app.is_admin === true) return true;
  const allow = (Deno.env.get("ADMIN_EMAILS") || "").split(",").map(x=>x.trim().toLowerCase()).filter(Boolean);
  const email = clean(user?.email,254).toLowerCase();
  return !!user?.email_confirmed_at && !!email && allow.includes(email);
}
function localDate(timeZone: string) {
  let zone = timeZone || "UTC";
  try { new Intl.DateTimeFormat("en-US",{timeZone:zone}).format(new Date()); }
  catch { zone = "UTC"; }
  const parts = new Intl.DateTimeFormat("en-US",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
  const get = (name:string) => parts.find(p=>p.type===name)?.value || "00";
  return { date: get("year")+"-"+get("month")+"-"+get("day"), timeZone: zone };
}
function safeHttps(value: unknown) {
  try {
    const u = new URL(clean(value,1200));
    if (!["https:"].includes(u.protocol) || u.username || u.password || !u.hostname.includes(".")) return null;
    u.hash = "";
    u.hostname = u.hostname.toLowerCase();
    if (u.pathname !== "/") u.pathname = u.pathname.replace(/\/+$/,"");
    return u.toString();
  } catch { return null; }
}
function accessKey(value: unknown) {
  const v=clean(value,24).toLowerCase();
  return ["open","free"].includes(v)?"free":v==="freemium"?"freemium":v==="paid"?"paid":"unknown";
}
async function authenticate(req: Request) {
  const url=Deno.env.get("SUPABASE_URL") || "";
  const service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const key=envPublicKey();
  const token=(req.headers.get("Authorization") || "").replace(/^Bearer\s+/i,"").trim();
  if (!url || !service || !key || !token) throw new Error("auth_required");
  const auth=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data,error}=await auth.auth.getUser(token);
  if (error || !data.user) throw new Error("auth_required");
  const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  return { user:data.user, admin, url };
}
async function entitlement(admin:any,user:any) {
  if (isTrustedAdmin(user)) return {plan:"free",billing:"monthly",admin:true,unlimited:true,contribution:"instant"};
  const now=Date.now();
  const {data:grant}=await admin.from("user_entitlements")
    .select("plan_key,billing_cycle,status,starts_at,expires_at")
    .eq("user_id",user.id).eq("status","active").order("updated_at",{ascending:false}).limit(1).maybeSingle();
  if (grant && Date.parse(grant.starts_at||0)<=now && (!grant.expires_at || Date.parse(grant.expires_at)>now)) {
    if (grant.plan_key==="enterprise") return {plan:"enterprise",billing:grant.billing_cycle||"custom",admin:false,unlimited:true,contribution:"priority"};
    if (grant.plan_key==="pro") return {plan:"pro",billing:grant.billing_cycle||"monthly",admin:false,unlimited:true,contribution:grant.billing_cycle==="yearly"?"review":"none"};
  }
  const {data:sub}=await admin.from("paypal_subscriptions").select("plan_key,status")
    .eq("user_id",user.id).eq("status","ACTIVE").order("updated_at",{ascending:false}).limit(1).maybeSingle();
  if (sub && (sub.plan_key==="monthly" || sub.plan_key==="yearly"))
    return {plan:"pro",billing:sub.plan_key==="yearly"?"yearly":"monthly",admin:false,unlimited:true,contribution:sub.plan_key==="yearly"?"review":"none"};
  return {plan:"free",billing:"monthly",admin:false,unlimited:false,contribution:"none"};
}
async function mergeAccepted(admin:any, submissionId:string, actorId:string) {
  const {data,error}=await admin.rpc("merge_resource_contribution",{p_submission_id:submissionId,p_actor_id:actorId});
  if(error) throw new Error("contribution_merge_failed");
  return data || {added:0,duplicates:0,processed:0};
}
async function onlyAdmin(user:any) { if (!isTrustedAdmin(user)) throw new Error("admin_required"); }

Deno.serve(async(req:Request)=>{
  const origin=req.headers.get("Origin");
  if(!isAllowed(origin)) return reply({error:"Origin not allowed."},403,origin);
  if(req.method==="OPTIONS") return new Response("ok",{headers:cors(origin)});
  if(req.method!=="POST") return reply({error:"Method not allowed."},405,origin);
  try {
    const raw=await req.text();
    if(raw.length>2_000_000) return reply({error:"The request is too large."},413,origin);
    let body:any;try{body=JSON.parse(raw)}catch{return reply({error:"Invalid request."},400,origin)}
    const action=clean(body?.action,40).toLowerCase();
    if(action==="provider_directory") {
      const url=Deno.env.get("SUPABASE_URL")||"";
      const service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
      if(!url||!service) return reply({error:"The provider directory is unavailable."},503,origin);
      const db=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
      const {data,error}=await db.from("provider_directory_submissions")
        .select("id,display_name,provider_type,website,biography,languages,subjects,learning_stages")
        .eq("status","approved").order("display_name",{ascending:true}).limit(200);
      if(error) return reply({error:"The provider directory is unavailable."},503,origin);
      return reply({items:data||[]},200,origin);
    }
    const {user,admin}=await authenticate(req);
    const ent=await entitlement(admin,user);
    const local=localDate(clean(body?.time_zone,80));
    const email=clean(user.email,254);

    if(action==="summary") {
      const [{data:profile},{data:workspace},{data:used}] = await Promise.all([
        admin.from("profiles").select("display_name").eq("id",user.id).maybeSingle(),
        admin.from("user_workspaces").select("state,updated_at").eq("user_id",user.id).maybeSingle(),
        admin.rpc("read_ask_quota",{p_user_id:user.id,p_usage_date:local.date})
      ]);
      return reply({
        user:{id:user.id,email,email_verified:!!user.email_confirmed_at,name:profile?.display_name || clean(user.user_metadata?.display_name,80)},
        entitlement:ent,
        quota:{used:Number(used||0),limit:ent.unlimited?null:20,remaining:ent.unlimited?null:Math.max(0,20-Number(used||0)),date:local.date,time_zone:local.timeZone},
        workspace:workspace?.state || null
      },200,origin);
    }

    if(action==="workspace_save") {
      const state=body?.state;
      if(!state || typeof state!=="object" || Array.isArray(state) || JSON.stringify(state).length>450000)
        return reply({error:"Workspace data is invalid or too large."},400,origin);
      const {error}=await admin.from("user_workspaces").upsert({user_id:user.id,state,updated_at:new Date().toISOString()},{onConflict:"user_id"});
      if(error) throw new Error("workspace_save_failed");
      return reply({saved:true},200,origin);
    }

    if(action==="profile_save") {
      const display_name=clean(body?.display_name,80);
      if(display_name.length<1) return reply({error:"A display name is required."},400,origin);
      const {error}=await admin.from("profiles").upsert({id:user.id,display_name},{onConflict:"id"});
      if(error) throw new Error("profile_save_failed");
      return reply({saved:true},200,origin);
    }

    if(action==="contribution_submit") {
      const records=Array.isArray(body?.records)?body.records:[];
      const defaultDomain=clean(body?.domain,16);
      const defaultCategory=categoryMap[defaultDomain] || clean(body?.category_slug,64);
      const title=clean(body?.name,180) || "Community resource index";
      if(!ent.admin && ent.contribution==="none") return reply({error:"Resource contributions require annual Pro or Enterprise access.",code:"CONTRIBUTION_NOT_ELIGIBLE"},403,origin);
      if(records.length<1 || records.length>1500)
        return reply({error:"The contribution must contain 1–1,500 records."},400,origin);
      const cleanRecords:any[]=[];
      for(const rec of records) {
        const name=clean(rec?.name,180);
        const url=safeHttps(rec?.url);
        const recDomain=clean(rec?.domain,16);
        const category_slug=categoryMap[recDomain] || clean(rec?.category_slug,64) || defaultCategory;
        if(!name || !url || !/^[a-z0-9-]{2,64}$/.test(category_slug))
          return reply({error:"Every record needs a name, HTTPS website address and valid domain."},400,origin);
        cleanRecords.push({
          name,url,description:clean(rec?.description,4000),access:accessKey(rec?.access),
          level:clean(rec?.level,80),categories:clean(rec?.categories,300),category_slug,resource_type:clean(rec?.resource_type,40)||"website"
        });
      }
      const {data:submission,error}=await admin.from("resource_contribution_submissions").insert({
        contributor_id:user.id,name:title,status:"pending",records:cleanRecords,record_count:cleanRecords.length
      }).select("id,status,record_count,created_at").single();
      if(error || !submission) throw new Error("contribution_submission_failed");
      if(ent.admin) {
        const result=await mergeAccepted(admin,submission.id,user.id);
        return reply({submission:{...submission,status:"accepted"},merged:true,result,message:"Administrator contribution merged into the live catalogue."},200,origin);
      }
      const {error:auditError}=await admin.from("resource_contribution_audit").insert({
        submission_id:submission.id,actor_id:user.id,action:"submitted",affected_count:cleanRecords.length,
        note:"Annual Pro/Enterprise contribution submitted for review. Not yet published."
      });
      if(auditError) throw new Error("contribution_audit_failed");
      return reply({submission,message:"Your contribution is pending review and is not yet in the public index."},200,origin);
    }

    if(action==="contribution_mine") {
      const {data,error}=await admin.from("resource_contribution_submissions")
        .select("id,name,status,record_count,note,created_at,updated_at,reviewed_at")
        .eq("contributor_id",user.id).order("created_at",{ascending:false}).limit(100);
      if(error) throw new Error("contribution_lookup_failed");
      return reply({items:data||[]},200,origin);
    }

    if(action==="contribution_queue") {
      await onlyAdmin(user);
      const {data,error}=await admin.from("resource_contribution_submissions")
        .select("id,contributor_id,name,status,record_count,note,created_at,records")
        .in("status",["pending","in_review","needs_changes"]).order("created_at",{ascending:true}).limit(200);
      if(error) throw new Error("contribution_queue_failed");
      return reply({items:data||[]},200,origin);
    }

    if(action==="contribution_audit") {
      await onlyAdmin(user);
      const {data,error}=await admin.from("resource_contribution_audit")
        .select("id,submission_id,actor_id,action,note,affected_count,created_at")
        .order("created_at",{ascending:false}).limit(200);
      if(error) throw new Error("contribution_audit_lookup_failed");
      return reply({items:data||[]},200,origin);
    }

    if(action==="contribution_review") {
      await onlyAdmin(user);
      const id=clean(body?.submission_id,64),decision=clean(body?.decision,24),note=clean(body?.note,1500);
      if(!uuid.test(id) || !["in_review","needs_changes","rejected","accepted"].includes(decision))
        return reply({error:"Invalid review action."},400,origin);
      if(decision==="accepted") {
        const result=await mergeAccepted(admin,id,user.id);
        return reply({status:"accepted",result},200,origin);
      }
      const {error}=await admin.from("resource_contribution_submissions").update({
        status:decision,note,reviewed_by:user.id,reviewed_at:new Date().toISOString(),updated_at:new Date().toISOString()
      }).eq("id",id);
      if(error) throw new Error("contribution_review_failed");
      const {error:auditError}=await admin.from("resource_contribution_audit").insert({
        submission_id:id,actor_id:user.id,action:decision==="in_review"?"review_started":decision==="needs_changes"?"needs_changes":"rejected",note
      });
      if(auditError) throw new Error("contribution_audit_failed");
      return reply({status:decision},200,origin);
    }

    if(action==="contribution_undo") {
      await onlyAdmin(user);
      const id=clean(body?.submission_id,64);
      if(!uuid.test(id)) return reply({error:"Invalid contribution reference."},400,origin);
      const {data,error}=await admin.rpc("undo_resource_contribution",{p_submission_id:id,p_actor_id:user.id});
      if(error) {
        const msg=String(error.message||"");
        if(msg.includes("submission_not_accepted")) return reply({error:"Only an accepted submission can be undone."},409,origin);
        if(msg.includes("contribution_ledger_missing")) return reply({error:"This older contribution predates the safe-undo ledger and cannot be undone automatically. Please review it manually."},409,origin);
        throw new Error("contribution_undo_failed");
      }
      return reply({status:"undone",result:data||{}},200,origin);
    }

    if(action==="provider_submit") {
      const display_name=clean(body?.display_name,160), provider_type=clean(body?.provider_type,40);
      const website=body?.website ? safeHttps(body.website) : null;
      const biography=clean(body?.biography,4000);
      const allowedTypes=new Set(["mentor","educator","organization","service_provider"]);
      if(display_name.length<2 || !allowedTypes.has(provider_type) || (body?.website && !website))
        return reply({error:"Complete the name, provider type and a valid HTTPS website."},400,origin);
      const asList=(v:any)=>Array.isArray(v)?v.slice(0,30).map((x:any)=>clean(x,60)).filter(Boolean):[];
      const {data,error}=await admin.from("provider_directory_submissions").insert({
        owner_id:user.id,display_name,provider_type,website,biography,
        languages:asList(body?.languages),subjects:asList(body?.subjects),learning_stages:asList(body?.learning_stages)
      }).select("id,status,created_at").single();
      if(error) throw new Error("provider_submission_failed");
      return reply({submission:data,message:"Application submitted. The profile will not appear publicly until approved."},200,origin);
    }

    if(action==="provider_mine") {
      const {data,error}=await admin.from("provider_directory_submissions")
        .select("id,display_name,provider_type,website,status,note,created_at,updated_at")
        .eq("owner_id",user.id).order("created_at",{ascending:false}).limit(50);
      if(error) throw new Error("provider_lookup_failed");
      return reply({items:data||[]},200,origin);
    }

    if(action==="provider_directory") {
      const {data,error}=await admin.from("provider_directory_submissions")
        .select("id,display_name,provider_type,website,biography,languages,subjects,learning_stages")
        .eq("status","approved").order("display_name",{ascending:true}).limit(200);
      if(error) throw new Error("provider_directory_failed");
      return reply({items:data||[]},200,origin);
    }

    if(action==="provider_queue") {
      await onlyAdmin(user);
      const {data,error}=await admin.from("provider_directory_submissions")
        .select("id,owner_id,display_name,provider_type,website,biography,languages,subjects,learning_stages,status,note,created_at")
        .in("status",["pending","in_review","needs_changes"]).order("created_at",{ascending:true}).limit(200);
      if(error) throw new Error("provider_queue_failed");
      return reply({items:data||[]},200,origin);
    }

    if(action==="provider_review") {
      await onlyAdmin(user);
      const id=clean(body?.submission_id,64),decision=clean(body?.decision,24),note=clean(body?.note,1500);
      if(!uuid.test(id) || !["approved","needs_changes","rejected","in_review"].includes(decision))
        return reply({error:"Invalid provider review action."},400,origin);
      const {error}=await admin.from("provider_directory_submissions").update({
        status:decision,note,reviewed_by:user.id,reviewed_at:new Date().toISOString(),updated_at:new Date().toISOString()
      }).eq("id",id);
      if(error) throw new Error("provider_review_failed");
      return reply({status:decision},200,origin);
    }

    return reply({error:"Unsupported platform action."},400,origin);
  } catch(error) {
    const msg=String((error as Error)?.message||error);
    const status=msg==="auth_required"?401:msg==="admin_required"?403:500;
    console.error("platform-api request failed",msg);
    return reply({error:status===401?"Sign in again.":status===403?"Administrator access is required.":"The request could not be completed. Please try again."},status,origin);
  }
});