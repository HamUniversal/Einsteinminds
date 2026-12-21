const SYSTEM_CODES=new Set(["US","ENG","CAN","CHN","FIN","SGP","IND"]);
const LANGUAGES=new Set(["en","es","zh","fr","de","it","pt","ru","tr","ar","ko","ja","hi","sw"]);
const clean=(v,n=160)=>typeof v==="string"?v.replace(/[\u0000-\u001f\u007f]/g," ").replace(/\s+/g," ").trim().slice(0,n):"";

export function resolveCurriculumSelection(input,mode="teach"){
  if(input==null)return {ok:true,selection:null};
  if(mode!=="teach")return {ok:false,status:400,code:"CURRICULUM_REQUIRES_TUTOR_MODE",error:"Curriculum selection is available in Tutor mode only."};
  if(typeof input!=="object"||Array.isArray(input))return {ok:false,status:400,code:"INVALID_CURRICULUM_SELECTION",error:"The curriculum selection is invalid."};
  const systemCode=clean(input.systemCode,8).toUpperCase();
  const subjectArea=clean(input.subjectArea,40).toLowerCase();
  const gradeLevel=clean(input.gradeLevel,64);
  const teachingLanguage=clean(input.teachingLanguage,8).toLowerCase()||"en";
  if(!SYSTEM_CODES.has(systemCode))return {ok:false,status:400,code:"UNSUPPORTED_CURRICULUM_SYSTEM",error:"Choose one of the registered education-system profiles."};
  if(subjectArea!=="mathematics")return {ok:false,status:422,code:"CURRICULUM_SUBJECT_NOT_READY",error:"This staging release currently contains original mathematics outcomes only."};
  if(input.gradeLevel!==undefined&&typeof input.gradeLevel!=="string")return {ok:false,status:400,code:"INVALID_CURRICULUM_LEVEL",error:"The selected grade or level must be text."};
  if(!LANGUAGES.has(teachingLanguage))return {ok:false,status:400,code:"UNSUPPORTED_CURRICULUM_LANGUAGE",error:"Choose one of the supported interface languages."};
  return {ok:true,selection:{systemCode,subjectArea,gradeLevel,teachingLanguage}};
}

export function buildCurriculumTutorContext(catalogue,selection){
  if(!catalogue||typeof catalogue!=="object"||!selection)return {ok:false,status:503,code:"CURRICULUM_CATALOGUE_EMPTY",error:"The selected curriculum catalogue is unavailable."};
  const profiles=Array.isArray(catalogue.profiles)?catalogue.profiles:[];
  const p=profiles.find(x=>x&&x.system_code===selection.systemCode);
  if(!p)return {ok:false,status:404,code:"CURRICULUM_PROFILE_NOT_FOUND",error:"The selected education-system profile is not registered."};
  const outcomes=Array.isArray(catalogue.starter_outcomes)?catalogue.starter_outcomes.filter(x=>x&&typeof x.objective==="string").slice(0,12):[];
  if(!outcomes.length)return {ok:false,status:503,code:"CURRICULUM_OUTCOMES_UNAVAILABLE",error:"No curriculum starter outcomes are currently available."};
  const sources=(Array.isArray(p.sources)?p.sources:[]).slice(0,8).map(x=>({
    title:clean(x.title),authority:clean(x.authority),version:clean(x.version_label),
    url:typeof x.source_url==="string"&&x.source_url.startsWith("https://")?x.source_url.slice(0,500):"",
    rightsState:clean(x.rights_state,64),extractionState:clean(x.extraction_state,64)
  }));
  const objectives=outcomes.map(x=>({title:clean(x.title),objective:clean(x.objective,500),level:clean(x.level_assignment,80),review:clean(x.review_status,40)}));
  const context=[
    "CURRICULUM RETRIEVAL CONTEXT — STAGING PREVIEW; METADATA AND ORIGINAL DRAFT OUTCOMES ONLY.",
    "Selected system: "+clean(p.system_name,120)+" ("+selection.systemCode+"). Profile: "+clean(p.title,180)+". Jurisdiction: "+clean(p.jurisdiction,120)+". Profile scope: "+clean(p.level_scope,180)+".",
    "User-selected grade/level: "+(selection.gradeLevel||"not specified")+". This is a presentation preference, not verified curriculum placement. Subject: mathematics. Teaching language: "+selection.teachingLanguage+".",
    "Profile coverage: "+clean(p.coverage_status,48)+". Registered source metadata (not source-text evidence; rights not yet cleared): "+JSON.stringify(sources)+".",
    "Available original Einstein Minds foundation outcomes (ungraded and not copied from official standards): "+JSON.stringify(objectives)+".",
    "ALIGNMENT LIMIT: No educator-approved grade-specific crosswalk exists for this profile. Do not claim official alignment, invent standards codes or quote protected curriculum text. Use the selected level only to adapt explanation complexity. When exact official alignment is requested, say source extraction and educator review are pending."
  ].join("\n");
  return {ok:true,context,metadata:{
    systemCode:selection.systemCode,systemName:clean(p.system_name,120),profileId:clean(p.profile_id,160),
    jurisdiction:clean(p.jurisdiction,120),selectedGradeLevel:selection.gradeLevel||null,subjectArea:selection.subjectArea,
    teachingLanguage:selection.teachingLanguage,coverageStatus:clean(p.coverage_status,48),
    sourceCount:sources.length,outcomeCount:objectives.length,gradeAlignmentStatus:"not_yet_educator_verified",
    release:"global-curriculum-initial-release@0.1.0"
  }};
}
