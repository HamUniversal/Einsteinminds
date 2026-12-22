/* Einsteinminds public, read-only WebMCP discovery tools.
 * Modern Chromium exposes the API as document.modelContext.
 * navigator.modelContext is a compatibility fallback for earlier experimental previews.
 * No learner, account, payment, assessment, message or private state is exposed.
 */
(()=>{
"use strict";
const overview=Object.freeze({name:"Einsteinminds",url:"https://www.einsteinminds.com/",description:"A multilingual learning platform with 24 knowledge domains, a searchable learning-resource directory, learning games, Ask Einstein, learner portfolio, assessment, and focus and wellbeing tools.",languages:["English","Spanish","Simplified Chinese","French","German","Italian","Portuguese","Russian","Turkish","Arabic","Japanese","Korean","Hindi","Swahili"],publicFeatures:["Knowledge domains and published learning resources","Learning games and activities","AI-assisted Ask Einstein learning workspace","Learner portfolio and assessment tools","Focus and wellbeing tools"],curriculumNotice:"The public international curriculum catalogue is an initial preview, not a complete or officially approved international K–12 curriculum."});
const publicPages=[{title:"Home",url:"https://www.einsteinminds.com/"},{title:"About Einsteinminds",url:"https://www.einsteinminds.com/about.html"},{title:"Contact support",url:"https://www.einsteinminds.com/contact.html"},{title:"Legal and privacy information",url:"https://www.einsteinminds.com/legal.html"},{title:"AI-readable product index",url:"https://www.einsteinminds.com/llms.txt"},{title:"Sitemap",url:"https://www.einsteinminds.com/sitemap.xml"}];
const contact=Object.freeze({email:"Hello@einsteinminds.com",contactPage:"https://www.einsteinminds.com/contact.html",guidance:"Do not send passwords, access tokens, payment-card numbers or unnecessary sensitive information by email."});
// Compatibility first: Hostinger's readiness probe and earlier WebMCP previews
// expose navigator.modelContext. Current Chrome uses document.modelContext.
const emptyInput={type:"object",properties:{},additionalProperties:false};
const tools=[
{name:"get_einsteinminds_overview",description:"Returns the public Einsteinminds platform overview, advertised learning features and curriculum-preview limitations.",inputSchema:emptyInput,execute(){return overview;},annotations:{readOnlyHint:true}},
{name:"get_einsteinminds_public_pages",description:"Lists public Einsteinminds information, support and product pages.",inputSchema:emptyInput,execute(){return publicPages;},annotations:{readOnlyHint:true}},
{name:"get_einsteinminds_support_contact",description:"Returns the published Einsteinminds customer-support contact details and safe-contact guidance.",inputSchema:emptyInput,execute(){return contact;},annotations:{readOnlyHint:true}}
];
const registrationFailed=()=>{/* WebMCP is experimental and may be unavailable in this browser. */};

if(typeof navigator!=="undefined"&&navigator.modelContext&&
    typeof navigator.modelContext.registerTool==="function"){
  const registration=Promise.all(tools.map((tool)=>navigator.modelContext.registerTool(tool)));
  if(typeof navigator.modelContext.waitForToolsUntil==="function")
    navigator.modelContext.waitForToolsUntil(registration);
  registration.catch(registrationFailed);
  return;
}

const modelContext=document.modelContext;
if(!modelContext||typeof modelContext.registerTool!=="function")return;
const registration=Promise.all(tools.map((tool)=>modelContext.registerTool(tool)));
if(typeof modelContext.waitForToolsUntil==="function")modelContext.waitForToolsUntil(registration);
registration.catch(registrationFailed);
})();
