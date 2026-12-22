import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";

const baseUrl=process.env.SUPABASE_LOCAL_URL;
const anonKey=process.env.SUPABASE_LOCAL_ANON_KEY;
const serviceKey=process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;
for(const [name,value] of Object.entries({SUPABASE_LOCAL_URL:baseUrl,SUPABASE_LOCAL_ANON_KEY:anonKey,SUPABASE_LOCAL_SERVICE_ROLE_KEY:serviceKey})){
  assert.ok(value,name+" is required for the authenticated Tutor curriculum HTTP smoke test.");
}

async function request(path,options={}){
  const response=await fetch(baseUrl+path,options);
  const raw=await response.text();
  let data=null;
  try{data=raw?JSON.parse(raw):null;}catch{data={raw:raw.slice(0,500)};}
  return {response,data};
}
const slug="agent-tutor-curriculum-preview-staging";
const unauthenticated=await request("/functions/v1/"+slug,{
  method:"POST",
  headers:{apikey:anonKey,"Content-Type":"application/json"},
  body:JSON.stringify({prompt:"unauthenticated curriculum smoke",mode:"teach"})
});
assert.equal(unauthenticated.response.status,401,"Tutor curriculum endpoint must reject a missing user JWT.");
assert.equal(unauthenticated.data?.code,"AUTH_REQUIRED");

const id=randomUUID();
const password="Curriculum-CI-"+randomBytes(18).toString("hex")+"aA1!";
let createdId=null;
let deleted=false;
try{
  const created=await request("/auth/v1/admin/users",{
    method:"POST",
    headers:{apikey:serviceKey,Authorization:"Bearer "+serviceKey,"Content-Type":"application/json"},
    body:JSON.stringify({
      email:"curriculum-smoke-"+id+"@example.test",
      password,
      email_confirm:true,
      app_metadata:{is_admin:true},
      user_metadata:{test_fixture:"curriculum_tutor_preview_only"}
    })
  });
  assert.equal(created.response.status,200,"Create isolated synthetic Auth identity: "+JSON.stringify(created.data));
  createdId=created.data?.id;
  assert.ok(createdId,"Supabase Auth did not return the synthetic user ID.");

  const signIn=await request("/auth/v1/token?grant_type=password",{
    method:"POST",
    headers:{apikey:anonKey,"Content-Type":"application/json"},
    body:JSON.stringify({email:created.data.email,password})
  });
  assert.equal(signIn.response.status,200,"Sign in synthetic staging identity: "+JSON.stringify(signIn.data));
  assert.ok(signIn.data?.access_token,"Supabase Auth did not issue a JWT.");
  const token=signIn.data.access_token;

  async function tutorTurn(prompt,curriculumSelection){
    return request("/functions/v1/"+slug,{
      method:"POST",
      headers:{apikey:anonKey,Authorization:"Bearer "+token,"Content-Type":"application/json"},
      body:JSON.stringify({prompt,mode:"teach",intent:"hint",time_zone:"UTC",curriculum_selection:curriculumSelection})
    });
  }

  const singapore=await tutorTurn(
    "CURRICULUM-STAGING-SMOKE-SGP-P4: Teach me one small fraction idea.",
    {systemCode:"SGP",subjectArea:"mathematics",gradeLevel:"Primary 4",teachingLanguage:"en"}
  );
  assert.equal(singapore.response.status,200,"Authenticated Singapore Primary 4 Tutor call: "+JSON.stringify(singapore.data));
  assert.equal(singapore.data?.curriculum_context?.systemCode,"SGP");
  assert.equal(singapore.data?.curriculum_context?.profileId,"singapore-primary-mathematics-p1-p6");
  assert.equal(singapore.data?.curriculum_context?.selectedGradeLevel,"Primary 4");
  assert.equal(singapore.data?.curriculum_context?.progressionCount,1);
  assert.equal(singapore.data?.curriculum_context?.gradeAlignmentStatus,"candidate_only_unverified");
  assert.match(singapore.data?.reply||"",/Singapore Primary 4 context received/);

  const spainYear4=await tutorTurn(
    "CURRICULUM-STAGING-SMOKE-ESP-YEAR4: Practise fractions for my selected year.",
    {systemCode:"ESP",subjectArea:"mathematics",gradeLevel:"Year 4",teachingLanguage:"es"}
  );
  assert.equal(spainYear4.response.status,200,"Authenticated Spain Year 4 Tutor call: "+JSON.stringify(spainYear4.data));
  assert.equal(spainYear4.data?.curriculum_context?.systemCode,"ESP");
  assert.equal(spainYear4.data?.curriculum_context?.profileId,"spain-national-minimum-maths-primary");
  assert.equal(spainYear4.data?.curriculum_context?.progressionCount,2);
  assert.equal(spainYear4.data?.curriculum_context?.gradeAlignmentStatus,"candidate_only_unverified");
  assert.match(spainYear4.data?.reply||"",/Spain Cycle 2 source context received/);

  const spainYear5=await tutorTurn(
    "CURRICULUM-STAGING-SMOKE-ESP-YEAR5: Practise fractions for my selected year.",
    {systemCode:"ESP",subjectArea:"mathematics",gradeLevel:"Year 5",teachingLanguage:"es"}
  );
  assert.equal(spainYear5.response.status,200,"Authenticated Spain Year 5 Cycle 3 Tutor call: "+JSON.stringify(spainYear5.data));
  assert.equal(spainYear5.data?.curriculum_context?.progressionCount,1);
  assert.equal(spainYear5.data?.curriculum_context?.gradeAlignmentStatus,"candidate_only_unverified");
  assert.match(spainYear5.data?.reply||"",/Spain Cycle 3 source context received/);

  const kenyaGrade8=await tutorTurn(
    "CURRICULUM-STAGING-SMOKE-KEN-G8: Practise ratios and percentages for my selected Kenyan grade.",
    {systemCode:"KEN",subjectArea:"mathematics",gradeLevel:"Grade 8",teachingLanguage:"en"}
  );
  assert.equal(kenyaGrade8.response.status,200,"Authenticated Kenya Grade 8 Tutor call: "+JSON.stringify(kenyaGrade8.data));
  assert.equal(kenyaGrade8.data?.curriculum_context?.profileId,"kenya-kicd-basic-education-framework");
  assert.equal(kenyaGrade8.data?.curriculum_context?.progressionCount,3);
  assert.equal(kenyaGrade8.data?.curriculum_context?.gradeAlignmentStatus,"candidate_only_unverified");
  assert.match(kenyaGrade8.data?.reply||"",/Kenya Grade 8 source context received/);

  const russiaGrade9=await tutorTurn(
    "CURRICULUM-STAGING-SMOKE-RUS-G9: Practise a Grade 9 algebra and probability concept.",
    {systemCode:"RUS",subjectArea:"mathematics",gradeLevel:"Grade 9",teachingLanguage:"en"}
  );
  assert.equal(russiaGrade9.response.status,200,"Authenticated Russia Grade 9 Tutor call: "+JSON.stringify(russiaGrade9.data));
  assert.equal(russiaGrade9.data?.curriculum_context?.profileId,"russia-federal-basic-general-education");
  assert.equal(russiaGrade9.data?.curriculum_context?.progressionCount,3);
  assert.equal(russiaGrade9.data?.curriculum_context?.gradeAlignmentStatus,"candidate_only_unverified");
  assert.match(russiaGrade9.data?.reply||"",/Russia Grade 9 source context received/);

  const franceCM1=await tutorTurn(
    "CURRICULUM-STAGING-SMOKE-FRA-CM1: Practise fractions for my French level.",
    {systemCode:"FRA",subjectArea:"mathematics",gradeLevel:"CM1",teachingLanguage:"fr"}
  );
  assert.equal(franceCM1.response.status,200,"Authenticated France CM1 Tutor call: "+JSON.stringify(franceCM1.data));
  assert.equal(franceCM1.data?.curriculum_context?.systemCode,"FRA");
  assert.equal(franceCM1.data?.curriculum_context?.profileId,"france-national-mathematics-cycle3");
  assert.equal(franceCM1.data?.curriculum_context?.progressionCount,1);
  assert.equal(franceCM1.data?.curriculum_context?.gradeAlignmentStatus,"candidate_only_unverified");
  assert.match(franceCM1.data?.reply||"",/France CM1 context received/);

  const franceCM2=await tutorTurn(
    "CURRICULUM-STAGING-SMOKE-FRA-CM2: Practise fractions for my French level.",
    {systemCode:"FRA",subjectArea:"mathematics",gradeLevel:"CM2",teachingLanguage:"fr"}
  );
  assert.equal(franceCM2.response.status,200,"Authenticated France CM2 Tutor call: "+JSON.stringify(franceCM2.data));
  assert.equal(franceCM2.data?.curriculum_context?.progressionCount,1);
  assert.equal(franceCM2.data?.curriculum_context?.gradeAlignmentStatus,"candidate_only_unverified");
  assert.match(franceCM2.data?.reply||"",/France CM2 context received/);

  const franceSixieme=await tutorTurn(
    "CURRICULUM-STAGING-SMOKE-FRA-SIXIEME: Practise fractions for my French level.",
    {systemCode:"FRA",subjectArea:"mathematics",gradeLevel:"Sixième",teachingLanguage:"fr"}
  );
  assert.equal(franceSixieme.response.status,200,"Authenticated France Sixième Tutor call: "+JSON.stringify(franceSixieme.data));
  assert.equal(franceSixieme.data?.curriculum_context?.progressionCount,1);
  assert.equal(franceSixieme.data?.curriculum_context?.gradeAlignmentStatus,"candidate_only_unverified");
  assert.match(franceSixieme.data?.reply||"",/France Sixième context received/);

  const france5e=await tutorTurn(
    "CURRICULUM-STAGING-SMOKE-FRA-5E: Practise fractions for my French level.",
    {systemCode:"FRA",subjectArea:"mathematics",gradeLevel:"5e",teachingLanguage:"fr"}
  );
  assert.equal(france5e.response.status,200,"Authenticated France 5e no-fallback Tutor call: "+JSON.stringify(france5e.data));
  assert.equal(france5e.data?.curriculum_context?.progressionCount,0);
  assert.equal(france5e.data?.curriculum_context?.gradeAlignmentStatus,"no_progression_for_selected_level");
  assert.match(france5e.data?.reply||"",/no registered source progression/);

  const germanyGrade4=await tutorTurn(
    "CURRICULUM-STAGING-SMOKE-DEU-JG4: Practise simple fractions in measurement contexts.",
    {systemCode:"DEU",subjectArea:"mathematics",gradeLevel:"Jahrgangsstufe 4",teachingLanguage:"de"}
  );
  assert.equal(germanyGrade4.response.status,200,"Authenticated Germany Jahrgangsstufe 4 Tutor call: "+JSON.stringify(germanyGrade4.data));
  assert.equal(germanyGrade4.data?.curriculum_context?.systemCode,"DEU");
  assert.equal(germanyGrade4.data?.curriculum_context?.profileId,"germany-kmk-mathematics-primary-standards");
  assert.equal(germanyGrade4.data?.curriculum_context?.selectedGradeLevel,"Jahrgangsstufe 4");
  assert.equal(germanyGrade4.data?.curriculum_context?.progressionCount,1);
  assert.equal(germanyGrade4.data?.curriculum_context?.gradeAlignmentStatus,"candidate_only_unverified");
  assert.match(germanyGrade4.data?.reply||"",/Germany Jahrgangsstufe 4 context received/);

  const germanyGrade5=await tutorTurn(
    "CURRICULUM-STAGING-SMOKE-DEU-JG5: Practise simple fractions for my selected German level.",
    {systemCode:"DEU",subjectArea:"mathematics",gradeLevel:"Jahrgangsstufe 5",teachingLanguage:"de"}
  );
  assert.equal(germanyGrade5.response.status,200,"Authenticated Germany Jahrgangsstufe 5 no-fallback Tutor call: "+JSON.stringify(germanyGrade5.data));
  assert.equal(germanyGrade5.data?.curriculum_context?.progressionCount,0);
  assert.equal(germanyGrade5.data?.curriculum_context?.gradeAlignmentStatus,"no_progression_for_selected_level");
  assert.match(germanyGrade5.data?.reply||"",/no registered source progression/);

  const japanG2=await tutorTurn(
    "CURRICULUM-STAGING-SMOKE-JPN-G2: Practise elementary fractions for my Japanese level.",
    {systemCode:"JPN",subjectArea:"mathematics",gradeLevel:"第2学年",teachingLanguage:"ja"}
  );
  assert.equal(japanG2.response.status,200,"Authenticated Japan 第2学年 Tutor call: "+JSON.stringify(japanG2.data));
  assert.equal(japanG2.data?.curriculum_context?.profileId,"japan-mext-mathematics-elementary-lower-secondary");
  assert.equal(japanG2.data?.curriculum_context?.selectedGradeLevel,"第2学年");
  assert.equal(japanG2.data?.curriculum_context?.progressionCount,1);
  assert.equal(japanG2.data?.curriculum_context?.gradeAlignmentStatus,"candidate_only_unverified");
  assert.match(japanG2.data?.reply||"",/Japan 第2学年 context received/);

  const japanG3=await tutorTurn(
    "CURRICULUM-STAGING-SMOKE-JPN-G3: Practise elementary fractions for my Japanese level.",
    {systemCode:"JPN",subjectArea:"mathematics",gradeLevel:"第3学年",teachingLanguage:"ja"}
  );
  assert.equal(japanG3.response.status,200,"Authenticated Japan 第3学年 Tutor call: "+JSON.stringify(japanG3.data));
  assert.equal(japanG3.data?.curriculum_context?.progressionCount,1);
  assert.equal(japanG3.data?.curriculum_context?.gradeAlignmentStatus,"candidate_only_unverified");
  assert.match(japanG3.data?.reply||"",/Japan 第3学年 context received/);

  const japanG4=await tutorTurn(
    "CURRICULUM-STAGING-SMOKE-JPN-G4: Practise elementary fractions for my Japanese level.",
    {systemCode:"JPN",subjectArea:"mathematics",gradeLevel:"第4学年",teachingLanguage:"ja"}
  );
  assert.equal(japanG4.response.status,200,"Authenticated Japan 第4学年 Tutor call: "+JSON.stringify(japanG4.data));
  assert.equal(japanG4.data?.curriculum_context?.progressionCount,1);
  assert.equal(japanG4.data?.curriculum_context?.gradeAlignmentStatus,"candidate_only_unverified");
  assert.match(japanG4.data?.reply||"",/Japan 第4学年 context received/);

  const japanG5=await tutorTurn(
    "CURRICULUM-STAGING-SMOKE-JPN-G5: Practise elementary fractions for my Japanese level.",
    {systemCode:"JPN",subjectArea:"mathematics",gradeLevel:"第5学年",teachingLanguage:"ja"}
  );
  assert.equal(japanG5.response.status,200,"Authenticated Japan 第5学年 Tutor call: "+JSON.stringify(japanG5.data));
  assert.equal(japanG5.data?.curriculum_context?.progressionCount,1);
  assert.equal(japanG5.data?.curriculum_context?.gradeAlignmentStatus,"candidate_only_unverified");
  assert.match(japanG5.data?.reply||"",/Japan 第5学年 context received/);

  const japanG6=await tutorTurn(
    "CURRICULUM-STAGING-SMOKE-JPN-G6: Practise elementary fractions for my Japanese level.",
    {systemCode:"JPN",subjectArea:"mathematics",gradeLevel:"第6学年",teachingLanguage:"ja"}
  );
  assert.equal(japanG6.response.status,200,"Authenticated Japan 第6学年 Tutor call: "+JSON.stringify(japanG6.data));
  assert.equal(japanG6.data?.curriculum_context?.progressionCount,1);
  assert.equal(japanG6.data?.curriculum_context?.gradeAlignmentStatus,"candidate_only_unverified");
  assert.match(japanG6.data?.reply||"",/Japan 第6学年 context received/);

  const japanSecondary=await tutorTurn(
    "CURRICULUM-STAGING-SMOKE-JPN-JH1: Practise fractions for my selected Japanese school level.",
    {systemCode:"JPN",subjectArea:"mathematics",gradeLevel:"中学1年",teachingLanguage:"ja"}
  );
  assert.equal(japanSecondary.response.status,200,"Authenticated Japan lower-secondary no-fallback Tutor call: "+JSON.stringify(japanSecondary.data));
  assert.equal(japanSecondary.data?.curriculum_context?.progressionCount,0);
  assert.equal(japanSecondary.data?.curriculum_context?.gradeAlignmentStatus,"no_progression_for_selected_level");
  assert.match(japanSecondary.data?.reply||"",/no registered source progression/);

  const ambiguousIndia=await tutorTurn(
    "CURRICULUM-STAGING-SMOKE-INDIA-AMBIGUOUS: Please choose my curriculum.",
    {systemCode:"IND",subjectArea:"mathematics",teachingLanguage:"en"}
  );
  assert.equal(ambiguousIndia.response.status,409,"Ambiguous India profile selection must fail closed.");
  assert.equal(ambiguousIndia.data?.code,"CURRICULUM_PROFILE_SELECTION_REQUIRED");

  const ncert=await tutorTurn(
    "CURRICULUM-STAGING-SMOKE-INDIA-NCERT-CLASS3: Help me understand equal parts.",
    {systemCode:"IND",subjectArea:"mathematics",gradeLevel:"Class 3",teachingLanguage:"en"}
  );
  assert.equal(ncert.response.status,200,"Authenticated NCERT Class 3 Tutor call: "+JSON.stringify(ncert.data));
  assert.equal(ncert.data?.curriculum_context?.systemCode,"IND");
  assert.equal(ncert.data?.curriculum_context?.profileId,"india-ncert-foundational-math-class3");
  assert.equal(ncert.data?.curriculum_context?.selectedGradeLevel,"Class 3");
  assert.equal(ncert.data?.curriculum_context?.progressionCount,1);
  assert.equal(ncert.data?.curriculum_context?.gradeAlignmentStatus,"not_assessed");
  assert.match(ncert.data?.reply||"",/NCERT Class 3 topic metadata received/);

  const science=await tutorTurn(
    "CURRICULUM-STAGING-SMOKE-SCIENCE-US-G4: Explain energy and moving objects.",
    {systemCode:"US",subjectArea:"science",gradeLevel:"Grade 4",profileId:"us-ngss-science-reference",teachingLanguage:"en"}
  );
  assert.equal(science.response.status,200,"Authenticated US Grade 4 Science Tutor call: "+JSON.stringify(science.data));
  assert.equal(science.data?.curriculum_context?.systemCode,"US");
  assert.equal(science.data?.curriculum_context?.profileId,"us-ngss-science-reference");
  assert.equal(science.data?.curriculum_context?.subjectArea,"science");
  assert.equal(science.data?.curriculum_context?.selectedGradeLevel,"Grade 4");
  assert.equal(science.data?.curriculum_context?.progressionCount,1);
  assert.equal(science.data?.curriculum_context?.outcomeCount,0);
  assert.equal(science.data?.curriculum_context?.gradeAlignmentStatus,"candidate_only_unverified");
  assert.match(science.data?.reply||"",/United States Grade 4 Science source context received/);
  const english=await tutorTurn(
    "CURRICULUM-STAGING-SMOKE-ENGLISH-US-G2: Help me understand an unfamiliar word.",
    {systemCode:"US",subjectArea:"english",gradeLevel:"Grade 2",profileId:"us-common-core-ela-reference",teachingLanguage:"en"}
  );
  assert.equal(english.response.status,200,"Authenticated US Grade 2 English Tutor call: "+JSON.stringify(english.data));
  assert.equal(english.data?.curriculum_context?.systemCode,"US");
  assert.equal(english.data?.curriculum_context?.profileId,"us-common-core-ela-reference");
  assert.equal(english.data?.curriculum_context?.subjectArea,"english");
  assert.equal(english.data?.curriculum_context?.selectedGradeLevel,"Grade 2");
  assert.equal(english.data?.curriculum_context?.progressionCount,1);
  assert.equal(english.data?.curriculum_context?.outcomeCount,0);
  assert.equal(english.data?.curriculum_context?.gradeAlignmentStatus,"candidate_only_unverified");
  assert.match(english.data?.reply||"",/United States Grade 2 English source context received/);
    const unsupported=await tutorTurn(
    "CURRICULUM-STAGING-SMOKE-UNSUPPORTED-SUBJECT: Teach biology.",
    {systemCode:"US",subjectArea:"biology",gradeLevel:"Grade 4",teachingLanguage:"en"}
  );
  assert.equal(unsupported.response.status,422,"Unsupported subjects must fail closed.");
  assert.equal(unsupported.data?.code,"CURRICULUM_SUBJECT_NOT_READY");

  const notTutorMode=await request("/functions/v1/"+slug,{
    method:"POST",
    headers:{apikey:anonKey,Authorization:"Bearer "+token,"Content-Type":"application/json"},
    body:JSON.stringify({
      prompt:"Curriculum cannot be requested in general Ask mode.",
      mode:"general",
      curriculum_selection:{systemCode:"SGP",subjectArea:"mathematics",gradeLevel:"Primary 4",teachingLanguage:"en"}
    })
  });
  assert.equal(notTutorMode.response.status,400);
  assert.equal(notTutorMode.data?.code,"CURRICULUM_REQUIRES_TUTOR_MODE");
}finally{
  if(createdId){
    const removed=await request("/auth/v1/admin/users/"+encodeURIComponent(createdId),{
      method:"DELETE",
      headers:{apikey:serviceKey,Authorization:"Bearer "+serviceKey}
    });
    assert.ok(removed.response.status===200||removed.response.status===204,"Delete synthetic test identity: "+JSON.stringify(removed.data));
    const lookup=await request("/auth/v1/admin/users/"+encodeURIComponent(createdId),{
      headers:{apikey:serviceKey,Authorization:"Bearer "+serviceKey}
    });
    assert.equal(lookup.response.status,404,"Synthetic test identity must be absent after cleanup.");
    deleted=true;
  }
}
assert.equal(deleted,true,"Synthetic staging Auth fixture was not cleaned up.");
console.log("Authenticated Tutor curriculum HTTP smoke passed: JWT-required access, Singapore Primary 4, Spain Cycles 2–3, France CM1/CM2/Sixième and Germany Jahrgangsstufe 4 and Japan 第2学年–第6学年 exact-level retrieval, lower-secondary no-fallback, India multi-profile disambiguation and NCERT Class 3 retrieval, US Science Grade 4 and US English Grade 2 retrieval without cross-subject foundation leakage, unsupported-subject rejection, Tutor-mode guard, and synthetic Auth cleanup.");
