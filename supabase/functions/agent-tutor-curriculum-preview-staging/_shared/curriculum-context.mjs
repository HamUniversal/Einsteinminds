const SYSTEM_CODES=new Set(["US","ENG","CAN","CHN","FIN","SGP","IND","ESP","FRA","DEU","ITA","PRT","RUS","TUR","SAU","KOR","JPN","KEN"]);
const LANGUAGES=new Set(["en","es","zh","fr","de","it","pt","ru","tr","ar","ko","ja","hi","sw"]);
const clean=(v,n=160)=>typeof v==="string"?v.replace(/[\u0000-\u001f\u007f]/g," ").replace(/\s+/g," ").trim().slice(0,n):"";
const normalized=value=>clean(value,120).toLowerCase().replace(/[–—]/g,"-").replace(/\s+/g," ").trim();

function profileMatchesLevel(profile, level) {
  const requested=normalized(level);
  const scope=normalized(profile?.level_scope);
  return Boolean(requested&&scope&&scope.includes(requested));
}

function progressionMatchesLevel(item, level) {
  const requested=normalized(level);
  const label=normalized(item?.level_label);
  if(!requested)return true;
  if(!label)return false;
  if(label===requested || label.startsWith(requested+" ") || label.includes(" — "+requested))return true;

  // Match a learner-selected grade/year only when the registered source
  // observation explicitly states the same kind of multi-year band.
  const chosen=requested.match(/^(grade|year|class)\s+(\d+)$/);
  const range=label.match(/\b(grades?|years?|classes?)\s+(\d+)\s*-\s*(\d+)\b/);
  if(chosen&&range&&range[1].replace(/s$/,"")===chosen[1]){
    const n=Number(chosen[2]);
    return n>=Number(range[2])&&n<=Number(range[3]);
  }
  return false;
}

export function resolveCurriculumSelection(input,mode="teach"){
  if(input==null)return {ok:true,selection:null};
  if(mode!=="teach")return {ok:false,status:400,code:"CURRICULUM_REQUIRES_TUTOR_MODE",error:"Curriculum selection is available in Tutor mode only."};
  if(typeof input!=="object"||Array.isArray(input))return {ok:false,status:400,code:"INVALID_CURRICULUM_SELECTION",error:"The curriculum selection is invalid."};
  const systemCode=clean(input.systemCode,8).toUpperCase();
  const subjectArea=clean(input.subjectArea,40).toLowerCase();
  const gradeLevel=clean(input.gradeLevel,64);
  const profileId=clean(input.profileId,160);
  const teachingLanguage=clean(input.teachingLanguage,8).toLowerCase()||"en";
  if(!SYSTEM_CODES.has(systemCode))return {ok:false,status:400,code:"UNSUPPORTED_CURRICULUM_SYSTEM",error:"Choose one of the registered education-system profiles."};
  if(!["mathematics","science","english"].includes(subjectArea))return {ok:false,status:422,code:"CURRICULUM_SUBJECT_NOT_READY",error:"This release currently supports Mathematics, Science and English curriculum contexts only."};
  if(input.gradeLevel!==undefined&&typeof input.gradeLevel!=="string")return {ok:false,status:400,code:"INVALID_CURRICULUM_LEVEL",error:"The selected grade or level must be text."};
  if(input.profileId!==undefined&&typeof input.profileId!=="string")return {ok:false,status:400,code:"INVALID_CURRICULUM_PROFILE",error:"The selected curriculum profile must be text."};
  if(!LANGUAGES.has(teachingLanguage))return {ok:false,status:400,code:"UNSUPPORTED_CURRICULUM_LANGUAGE",error:"Choose one of the supported interface languages."};
  return {ok:true,selection:{systemCode,subjectArea,gradeLevel,profileId,teachingLanguage}};
}

export function buildCurriculumTutorContext(catalogue,selection){
  if(!catalogue||typeof catalogue!=="object"||!selection)return {ok:false,status:503,code:"CURRICULUM_CATALOGUE_EMPTY",error:"The selected curriculum catalogue is unavailable."};
  const profiles=(Array.isArray(catalogue.profiles)?catalogue.profiles:[]).filter(x=>x&&x.system_code===selection.systemCode&&Array.isArray(x.subject_scopes)&&x.subject_scopes.includes(selection.subjectArea));
  if(!profiles.length)return {ok:false,status:404,code:"CURRICULUM_PROFILE_NOT_FOUND",error:"The selected education-system profile is not registered."};

  let profile=null;
  if(selection.profileId){
    profile=profiles.find(x=>x.profile_id===selection.profileId)||null;
    if(!profile)return {ok:false,status:404,code:"CURRICULUM_PROFILE_NOT_FOUND",error:"The requested curriculum profile is not registered under the selected education system."};
  }else if(profiles.length===1){
    profile=profiles[0];
  }else if(selection.gradeLevel){
    const matches=profiles.filter(x=>profileMatchesLevel(x,selection.gradeLevel));
    if(matches.length===1)profile=matches[0];
    else return {
      ok:false,status:409,code:"CURRICULUM_PROFILE_SELECTION_REQUIRED",
      error:"This education system has multiple curriculum profiles. Select the curriculum board/profile as well as the grade or level."
    };
  }else{
    return {
      ok:false,status:409,code:"CURRICULUM_PROFILE_SELECTION_REQUIRED",
      error:"This education system has multiple curriculum profiles. Select the curriculum board/profile and grade or level."
    };
  }
  if(!Array.isArray(profile.subject_scopes)||!profile.subject_scopes.includes(selection.subjectArea)){
    return {ok:false,status:422,code:"CURRICULUM_SUBJECT_NOT_IN_PROFILE",error:"The selected subject is not registered for this curriculum profile."};
  }

  const outcomes=selection.subjectArea==="mathematics"&&Array.isArray(catalogue.starter_outcomes)?catalogue.starter_outcomes.filter(x=>x&&typeof x.objective==="string").slice(0,12):[];
  if(selection.subjectArea==="mathematics"&&!outcomes.length)return {ok:false,status:503,code:"CURRICULUM_OUTCOMES_UNAVAILABLE",error:"No original starter outcomes are currently available."};
  const sources=(Array.isArray(profile.sources)?profile.sources:[]).slice(0,8).map(x=>({
    title:clean(x.title),authority:clean(x.authority),version:clean(x.version_label),
    url:typeof x.source_url==="string"&&x.source_url.startsWith("https://")?x.source_url.slice(0,500):"",
    rightsState:clean(x.rights_state,64),extractionState:clean(x.extraction_state,64)
  }));
  const objectives=outcomes.map(x=>({
    title:clean(x.title),objective:clean(x.objective,500),
    level:clean(x.level_assignment,80),review:clean(x.review_status,40)
  }));
  const allProgressions=Array.isArray(catalogue.progression_observations)
    ? catalogue.progression_observations.filter(x=>x&&x.profile_id===profile.profile_id&&x.subject_area===selection.subjectArea)
    : [];
  const selectedProgressions=(selection.gradeLevel
    ? allProgressions.filter(x=>progressionMatchesLevel(x,selection.gradeLevel))
    : allProgressions).slice(0,8);
  const safeProgressions=selectedProgressions.map(x=>({
    level:clean(x.level_label,96),strand:clean(x.strand,160),
    references:Array.isArray(x.candidate_references)?x.candidate_references.map(y=>clean(y,120)).slice(0,8):[],
    summary:clean(x.observation_summary,600),
    mappingStatus:clean(x.mapping_status,48),
    sourceLocator:clean(x.source_locator,240),
    reviewNote:clean(x.review_note,320)
  }));
  const hasCandidate=safeProgressions.some(x=>x.mappingStatus==="proposed_unverified");
  const hasOnlyGaps=safeProgressions.length>0&&safeProgressions.every(x=>x.mappingStatus==="not_assessed");
  const gradeAlignmentStatus=!safeProgressions.length
    ?"no_progression_for_selected_level"
    :hasOnlyGaps?"not_assessed"
    :hasCandidate?"candidate_only_unverified"
    :"not_yet_educator_verified";
  const progressionNote=selection.gradeLevel&&!safeProgressions.length
    ?"No source progression observation is registered for this exact selected level. Do not substitute a neighbouring grade or stage."
    :"These are short source-linked paraphrases only. Candidate mappings are unverified; not_assessed means no grade-specific mapping is available.";

  const context=[
    "CURRICULUM RETRIEVAL CONTEXT — PRODUCTION LIMITED PREVIEW; REGISTERED METADATA, ORIGINAL DRAFT OUTCOMES AND SHORT SOURCE-LINKED PARAPHRASES ONLY.",
    "Selected system: "+clean(profile.system_name,120)+" ("+selection.systemCode+"). Profile: "+clean(profile.title,180)+". Profile ID: "+clean(profile.profile_id,160)+". Jurisdiction: "+clean(profile.jurisdiction,120)+". Profile scope: "+clean(profile.level_scope,180)+".",
    "User-selected grade/level: "+(selection.gradeLevel||"not specified")+". This is a selection for presentation and retrieval, not verified curriculum placement. Subject: "+selection.subjectArea+". Teaching language: "+selection.teachingLanguage+".",
    "Profile coverage: "+clean(profile.coverage_status,48)+". Registered source metadata (not source-text evidence; rights not yet cleared): "+JSON.stringify(sources)+".",
    (selection.subjectArea==="mathematics"?"Available original Einstein Minds foundation outcomes (ungraded, not copied from official standards): "+JSON.stringify(objectives)+".":selection.subjectArea==="science"?"No Einstein Minds Science foundation outcomes are included in this tranche. Use the selected profile Science observations only; do not borrow Mathematics outcomes.":"No Einstein Minds English foundation outcomes are included in this tranche. Use the selected profile English observations only; do not borrow Mathematics or Science outcomes."),
    "Source-linked progression observations for the selected profile and level: "+JSON.stringify(safeProgressions)+". "+progressionNote,
    "ALIGNMENT LIMIT: No educator-approved grade-specific crosswalk exists. Do not claim official alignment, invent standards codes, say an observation is educator-approved, or quote protected curriculum text. Do not silently substitute another profile or grade. Use the selected level only to adjust explanation complexity; teach original draft outcomes honestly. When exact official alignment is requested, state that source extraction, rights review and educator review are pending."
  ].join("\n");
  const releaseVersion=typeof catalogue.release_version==="string"&&/^[0-9]+[.][0-9]+[.][0-9]+$/.test(catalogue.release_version)?catalogue.release_version:"1.3.0";
  return {ok:true,context,metadata:{
    systemCode:selection.systemCode,systemName:clean(profile.system_name,120),profileId:clean(profile.profile_id,160),
    profileTitle:clean(profile.title,180),jurisdiction:clean(profile.jurisdiction,120),
    selectedGradeLevel:selection.gradeLevel||null,subjectArea:selection.subjectArea,
    teachingLanguage:selection.teachingLanguage,coverageStatus:clean(profile.coverage_status,48),
    sourceCount:sources.length,outcomeCount:objectives.length,progressionCount:safeProgressions.length,
    gradeAlignmentStatus,release:"global-curriculum-initial-release@"+releaseVersion
  }};
}
