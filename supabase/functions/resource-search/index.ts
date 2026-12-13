import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigins = new Set(["https://einsteinminds.com","https://www.einsteinminds.com","https://darkturquoise-magpie-142020.hostingersite.com","https://honeydew-giraffe-234540.hostingersite.com","http://localhost:8888"]);
const isAllowedOrigin = (origin:string|null) => {
  if (!origin || allowedOrigins.has(origin)) return true;
  try {
    const url = new URL(origin);
    return url.protocol === "https:" && !url.port && url.hostname.endsWith(".hostingersite.com");
  } catch { return false; }
};
const cors = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && isAllowedOrigin(origin) ? origin : "https://einsteinminds.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin"
});
const reply = (body: unknown, status=200, origin: string | null=null, cacheControl="public, max-age=30, stale-while-revalidate=120") =>
  new Response(JSON.stringify(body), {status,headers:{...cors(origin),"Content-Type":"application/json","Cache-Control":cacheControl}});
const STAGES = new Set(["pre_k","kindergarten","primary","middle","secondary","vocational","undergraduate","graduate","doctoral","professional","entrepreneur","lifelong"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function safeStoredHttps(value: unknown) {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && (!url.port || url.port === "443") &&
      !/^(localhost|.*\.local|.*\.internal)$/i.test(url.hostname) &&
      !/^\d{1,3}(\.\d{1,3}){3}$/.test(url.hostname);
  } catch { return false; }
}
const orderRows = (rows:any[], sort:string) => rows.sort((a,b) => {
  if (sort === "name_desc") return String(b.name).localeCompare(String(a.name));
  if (sort === "recently_checked") {
    const ta = a.last_checked_at ? Date.parse(a.last_checked_at) : 0;
    const tb = b.last_checked_at ? Date.parse(b.last_checked_at) : 0;
    return tb - ta || String(a.name).localeCompare(String(b.name));
  }
  return String(a.name).localeCompare(String(b.name));
});
const SUBJECT_FALLBACKS = [
  { slug:"science", pattern:/photosynth|biology|biolog|cell|genetic|plant|animal|ecology|ecosystem|physics|chemistry|astronomy|scientific|experiment|laboratory|life science/i, terms:["biology","bio","science","life","plant","lab"], note:"Related general-science directory listings. These are not confirmed matches for the exact topic; check each provider's current lessons before relying on it." },
  { slug:"agriculture", pattern:/agriculture|farming|soil|crop|food system|botany/i, terms:["agriculture","food","soil","plant","environment"], note:"Related agriculture and environment directory listings; check the provider's current materials for exact topic coverage." },
  { slug:"tech", pattern:/programming|coding|software|computer science|robotics|engineering/i, terms:["technology","engineering","computer","coding","robotics"], note:"Related technology directory listings; check the provider's current materials for exact topic coverage." },
  { slug:"math", pattern:/algebra|geometry|calculus|statistics|mathematics|maths/i, terms:["mathematics","math","quantitative"], note:"Related mathematics directory listings; check the provider's current materials for exact topic coverage." },
  { slug:"humanities", pattern:/history|geography|philosophy|civilization|literature/i, terms:["history","humanities","geography","literature"], note:"Related humanities directory listings; check the provider's current materials for exact topic coverage." },
  { slug:"language", pattern:/language|grammar|writing|reading|linguistic|translation/i, terms:["language","writing","reading","communication"], note:"Related language directory listings; check the provider's current materials for exact topic coverage." },
  { slug:"arts", pattern:/music|painting|drawing|design|art history|theatre|theater/i, terms:["arts","music","design","creative"], note:"Related arts directory listings; check the provider's current materials for exact topic coverage." }
];
const STOP_WORDS = new Set("a an and are about all any can course courses find for from give i in is it learn learning me of on or please recommend reliable resource resources search show source sources the three to where website websites provider providers with".split(" "));
function keywordQuery(value:string) {
  const tokens=(value.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu)||[]).filter((token:string)=>!STOP_WORDS.has(token));
  return [...new Set(tokens)].slice(0,12).join(" OR ");
}
function subjectFallback(value:string) { return SUBJECT_FALLBACKS.find((item)=>item.pattern.test(value)) || null; }
const mapRows = (rows:any[]) => rows.map((row:any) => ({
  ...row,
  categories: (row.resource_category_links || []).map((link:any) => ({
    slug:link.resource_categories?.slug, name:link.resource_categories?.name
  })).filter((item:any) => item.slug)
}));

Deno.serve(async (req:Request)=>{
 const origin=req.headers.get("Origin");
 if(!isAllowedOrigin(origin)) return reply({error:"Origin not allowed"},403,origin);
 if(req.method==="OPTIONS") return new Response("ok",{headers:cors(origin)});
 if(req.method!=="POST") return reply({error:"Method not allowed"},405,origin);
 try{
  const body=await req.json();
  const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_ANON_KEY");
  if(!url||!key)return reply({error:"Catalogue service is not configured"},503,origin);
  const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});

  if(body?.action==="stats"){
   const [{data:categories,error:catError},{count:total,error:countError}]=await Promise.all([
    db.rpc("resource_category_counts"),
    db.from("resources").select("id",{count:"exact",head:true}).eq("is_published",true)
   ]);
   if(catError||countError)return reply({error:"Catalogue statistics unavailable"},503,origin);
   return reply({categories:categories||[],total:total||0},200,origin);
  }

  const q=typeof body?.query==="string"?body.query.trim().slice(0,180):"";
  const category=typeof body?.category==="string"?body.category.trim().slice(0,64):"";
  const level=typeof body?.learning_level==="string"?body.learning_level:"all";
  const page=Math.max(1,Math.min(100000,Number.isInteger(body?.page)?body.page:1));
  const pageSize=Math.max(1,Math.min(48,Number.isInteger(body?.page_size)?body.page_size:12));
  const sort=["name_desc","recently_checked"].includes(body?.sort)?body.sort:"name_asc";
  const requestedId=typeof body?.resource_id==="string"?body.resource_id:"";
  const resourceIds=Array.isArray(body?.resource_ids)?body.resource_ids.slice(0,500).map(String):null;
  const resourceUrls=Array.isArray(body?.resource_urls)?body.resource_urls.slice(0,500).map(String):null;
  if(category&&!/^[a-z0-9-]{2,64}$/.test(category))return reply({error:"Invalid category"},400,origin);
  if(level!=="all"&&level!=="unspecified"&&!STAGES.has(level))return reply({error:"Unsupported learning level"},400,origin);
  if(requestedId&&!UUID.test(requestedId))return reply({error:"Invalid resource identifier"},400,origin);
  if(resourceIds&&resourceIds.some((id:string)=>!UUID.test(id)))return reply({error:"Invalid saved resource identifier"},400,origin);
  if(resourceUrls&&resourceUrls.some((value:string)=>!safeStoredHttps(value)))return reply({error:"Invalid saved resource URL"},400,origin);
  if((resourceIds||resourceUrls)&&resourceIds?.length===0&&resourceUrls?.length===0)return reply({items:[],total:0,page,page_size:pageSize},200,origin);

  const selectFields="id,canonical_url,official_domain,name,resource_type,directory_description,provider_introduction,intro_status,intro_source_url,intro_language,original_language,supported_languages,country_or_region,cost_model,pricing_url,accessibility_metadata,licensing_metadata,privacy_url,evidence_status,source_status,editorial_status,learning_stages,learning_stage_evidence_url,learning_stage_reviewed_at,last_checked_at,last_successful_link_check,resource_category_links!inner(category_id,resource_categories!inner(slug,name))";

  if(body?.action==="snapshot"){
    const snapshotPage=Math.max(1,Math.min(100000,Number.isInteger(body?.page)?body.page:1));
    const snapshotSize=Math.max(1,Math.min(1000,Number.isInteger(body?.page_size)?body.page_size:1000));
    const {data,count,error}=await db.from("resources").select(selectFields,{count:"exact"}).eq("is_published",true)
      .order("name",{ascending:true}).range((snapshotPage-1)*snapshotSize,snapshotPage*snapshotSize-1);
    if(error){console.error("catalogue snapshot error",error.message);return reply({error:"Catalogue snapshot unavailable"},503,origin,"private, no-store");}
    return reply({items:mapRows(data||[]),total:count||0,page:snapshotPage,page_size:snapshotSize},200,origin,"private, no-store");
  }

  if(body?.action==="recommendations"){
   const rawCategory=typeof body.category==="string"?body.category.trim().toLowerCase():"";
   const requestedCategory=/^[a-z0-9-]{2,64}$/.test(rawCategory)?rawCategory:"";
   const excludedIds=Array.isArray(body.exclude_ids)
    ?[...new Set(body.exclude_ids.filter((id:any)=>typeof id==="string"&&UUID.test(id)))].slice(0,100)
    :[];
   let query=db.from("resources").select(selectFields).eq("is_published",true);
   let strategy="fresh_directory_sample";
   let categoryApplied=false;
   if(requestedCategory){
    const {data:cat,error:catError}=await db.from("resource_categories").select("id").eq("slug",requestedCategory).eq("is_active",true).maybeSingle();
    if(catError){console.error("recommendation category error",catError.message);return reply({error:"Fresh recommendations are temporarily unavailable"},503,origin,"private, no-store");}
    if(cat){query=query.eq("resource_category_links.category_id",cat.id);categoryApplied=true;strategy="learning_goal_category";}
   }
   const {data,error}=await query.limit(500);
   if(error){console.error("recommendations query error",error.message);return reply({error:"Fresh recommendations are temporarily unavailable"},503,origin,"private, no-store");}
   const allItems=mapRows(data||[]);
   const unsavedItems=allItems.filter((item:any)=>!excludedIds.includes(item.id));
   let items=unsavedItems.length?unsavedItems:allItems;
   if(!items.length&&categoryApplied){
    const {data:fallbackData,error:fallbackError}=await db.from("resources").select(selectFields).eq("is_published",true).limit(500);
    if(fallbackError){console.error("recommendation fallback error",fallbackError.message);return reply({error:"Fresh recommendations are temporarily unavailable"},503,origin,"private, no-store");}
    const fallbackItems=mapRows(fallbackData||[]);
    const unsavedFallback=fallbackItems.filter((item:any)=>!excludedIds.includes(item.id));
    items=unsavedFallback.length?unsavedFallback:fallbackItems;
    strategy="catalogue_fallback";
   }
   for(let i=items.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[items[i],items[j]]=[items[j],items[i]];}
   return reply({items:items.slice(0,6),total:items.length,strategy,category:categoryApplied?requestedCategory:null},200,origin,"private, no-store");
  }
  async function baseQuery(searchText=q, categorySlug=category){
   let query=db.from("resources").select(selectFields,{count:"exact"}).eq("is_published",true);
   if(categorySlug){
    const {data:cat,error:catError}=await db.from("resource_categories").select("id").eq("slug",categorySlug).eq("is_active",true).maybeSingle();
    if(catError)throw catError;
    if(!cat)return null;
    query=query.eq("resource_category_links.category_id",cat.id);
   }
   if(level==="unspecified")query=query.eq("learning_stages","{}");
   else if(level!=="all")query=query.contains("learning_stages",[level]);
   if(searchText)query=query.textSearch("search_document",searchText,{type:"websearch",config:"simple"});
   return { query };
  }

  if(resourceIds||resourceUrls){
   const jobs=[];
   if(resourceIds?.length){const base=await baseQuery();if(!base)return reply({error:"Invalid catalogue search request"},400,origin);jobs.push(base.query.in("id",resourceIds).limit(500));}
   if(resourceUrls?.length){const base=await baseQuery();if(!base)return reply({error:"Invalid catalogue search request"},400,origin);jobs.push(base.query.in("canonical_url",resourceUrls).limit(500));}
   const results=await Promise.all(jobs);
   if(results.some(result=>result.error)){console.error("saved-resource query error",results.find(result=>result.error)?.error?.message);return reply({error:"Saved resource search failed"},503,origin);}
   const unique=new Map();
   results.forEach(result=>(result.data||[]).forEach((row:any)=>unique.set(row.id,row)));
   const all=orderRows([...unique.values()],sort);
   const from=(page-1)*pageSize;
   return reply({items:mapRows(all.slice(from,from+pageSize)),total:all.length,page,page_size:pageSize},200,origin);
  }

  // Topic-specific physics retrieval avoids generic keyword collisions such as "force field".
  if (/\b(force|motion|mechanics|inertia|acceleration|newton(?:s)? laws?|gravity|friction|momentum)\b/i.test(q)) {
    const {data:scienceCategory,error:scienceCategoryError}=await db.from("resource_categories").select("id").eq("slug","science").eq("is_active",true).maybeSingle();
    if(scienceCategoryError)return reply({error:"Topic search is temporarily unavailable"},503,origin);
    if(scienceCategory){
      const {data:scienceRows,error:scienceError}=await db.from("resources").select(selectFields).eq("is_published",true).eq("resource_category_links.category_id",scienceCategory.id).limit(1000);
      if(scienceError)return reply({error:"Topic search is temporarily unavailable"},503,origin);
      const candidates=mapRows(scienceRows||[]);
      const guides=[
        {
          domain:"phet.colorado.edu",
          name:"PhET Simulations",
          priority:100,
          topic_url:"https://phet.colorado.edu/en/simulations/forces-and-motion-basics",
          topic_note:"The official PhET Forces and Motion: Basics simulation lets learners experiment with pushing and pulling objects, friction, speed, and balanced versus unbalanced forces. Its visual, hands-on format makes it a strong first activity for exploring the topic."
        },
        {
          domain:"physicsclassroom.com",
          name:"Physics Classroom",
          priority:95,
          topic_url:"https://www.physicsclassroom.com/class/newtlaws",
          topic_note:"The official Newton's Laws tutorial starts with inertia, balanced and unbalanced forces, and what a force means, then builds toward acceleration and Newton's other laws. The directory describes this provider as high-school physics tutorials, simulations, and worksheets."
        },
        {
          domain:"www.khanacademy.org",
          name:"Khan Academy — Science",
          priority:90,
          topic_url:"https://www.khanacademy.org/science/physics/newtons-laws-of-motion",
          topic_note:"The official physics unit introduces Newton's laws, balanced and unbalanced forces, contact forces, tension, and friction. Learners can start with the introductory lessons and build understanding step by step."
        }
      ];
      const ranked=guides.flatMap((guide:any)=>{
        const matches=candidates.filter((item:any)=>
          String(item.official_domain||"").toLowerCase()===guide.domain &&
          String(item.name||"").trim()===guide.name
        );
        if(!matches.length)return [];
        const chosen=matches.sort((a:any,b:any)=>
          String(b.directory_description||"").length-String(a.directory_description||"").length
        )[0];
        return [{...chosen,_priority:guide.priority,topic_url:guide.topic_url,topic_note:guide.topic_note}];
      }).sort((a:any,b:any)=>b._priority-a._priority);
      const items=ranked.slice((page-1)*pageSize,page*pageSize).map(({_priority,...item}:any)=>({
        ...item,
        search_match:"topic_match",
        search_note:"Official provider page checked for this topic. Learner age and suitability beyond the supplied description are not independently assessed."
      }));
      return reply({
        items,
        total:ranked.length,
        page,
        page_size:pageSize,
        match_type:items.length?"topic_match":"none",
        match_note:"These directory entries have official provider pages specifically covering force and motion or Newton's laws. Check the stated learner level before choosing."
      },200,origin);
    }
  }
  const searchText=keywordQuery(q);
  if(q&&!searchText)return reply({items:[],total:0,page,page_size:pageSize,match_type:"none"},200,origin);
  const baseSearch=await baseQuery(searchText);
  if(!baseSearch)return reply({error:"Invalid catalogue search request"},400,origin);
  let query=baseSearch.query;
  if(requestedId)query=query.eq("id",requestedId);
  if(sort==="name_desc")query=query.order("name",{ascending:false});
  else if(sort==="recently_checked")query=query.order("last_checked_at",{ascending:false,nullsFirst:false}).order("name",{ascending:true});
  else query=query.order("name",{ascending:true});
  if(requestedId)query=query.limit(1);
  else query=query.range((page-1)*pageSize,(page*pageSize)-1);
  const {data,count,error}=await query;
  if(error){console.error("resource-search database error",error.message);return reply({error:"Catalogue query failed"},503,origin);}
  if(!(data||[]).length && q && !requestedId && !category){
    const fallback=subjectFallback(q);
    if(fallback){
      const relatedBase=await baseQuery("",fallback.slug);
      if(!relatedBase)return reply({error:"Invalid catalogue search request"},400,origin);
      const relatedQuery=relatedBase.query;
      if(relatedQuery){
        const {data:related,error:relatedError}=await relatedQuery.order("name",{ascending:true}).limit(48);
        if(relatedError){console.error("resource-search related-category query error",relatedError.message);return reply({error:"Related catalogue search failed"},503,origin);}
        const ranked=mapRows(related||[]).map((item:any)=>{
          const haystack=[item.name,item.directory_description,item.provider_introduction,...(item.categories||[]).map((c:any)=>c.name)].join(" ").toLowerCase();
          const score=fallback.terms.reduce((sum:number,term:string)=>sum+(haystack.includes(term)?1:0),0);
          return {...item,search_match:"related_subject",search_note:fallback.note,_relevance:score};
        }).sort((a:any,b:any)=>b._relevance-a._relevance||String(a.name).localeCompare(String(b.name)));
        const items=ranked.slice(0,pageSize).map(({_relevance,...item}:any)=>item);
        return reply({items,total:ranked.length,page,page_size:pageSize,match_type:"related_subject",match_note:fallback.note},200,origin);
      }
    }
  }
  return reply({items:mapRows(data||[]),total:count??(data||[]).length,page,page_size:pageSize,match_type:(data||[]).length?"keyword":"none"},200,origin);
 }catch(error){console.error("resource-search error",error);return reply({error:"Invalid catalogue search request"},400,origin);}
});