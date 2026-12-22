import manifest from "./data/manifest.json" with { type: "json" };
import mathematics from "./data/mathematics.json" with { type: "json" };
import science from "./data/science.json" with { type: "json" };
import english from "./data/english.json" with { type: "json" };

export const SUBJECT_AREAS = ["mathematics", "science", "english"] as const;
export type SubjectArea = typeof SUBJECT_AREAS[number];

const profiles = manifest.profiles as any[];
const sources = manifest.sources as any[];
const systems = manifest.systems as any[];
const sourcesById = new Map(sources.map((source: any) => [source.sourceId, source]));
const profilesById = new Map(profiles.map((profile: any) => [profile.profileId, profile]));
const observations = [
  ...(mathematics.observations as any[]),
  ...(science.observations as any[]),
  ...(english.observations as any[]),
];
const reviewNotice = "Curriculum mappings are proposed and unverified. Source rights and educator review are pending; do not describe these records as official approved crosswalks.";

export function getCurriculumOverview() {
  return {
    releaseId: manifest.releaseId,
    releaseVersion: manifest.releaseVersion,
    releaseStatus: manifest.releaseStatus,
    createdOn: manifest.createdOn,
    counts: {
      educationSystems: systems.length,
      profiles: profiles.length,
      sourceMetadataRecords: sources.length,
      progressionObservations: observations.length,
      approvedCrosswalks: manifest.releaseGates?.currentApprovedCrosswalks ?? 0,
    },
    supportedSubjects: [...SUBJECT_AREAS],
    sourcePolicy: manifest.sourcePolicy,
    coverageNotice: "This is a starter catalogue, not a complete international K–12 curriculum. Coverage varies by jurisdiction, subject and grade. Each profile states its boundaries.",
    reviewNotice,
  };
}

export function listCurriculumSystems(subjectArea?: SubjectArea) {
  return systems
    .filter((system: any) => !subjectArea || (system.profileIds || []).some((id: string) =>
      (profilesById.get(id)?.subjectScopes || []).includes(subjectArea)))
    .map((system: any) => ({
      systemCode: system.systemCode,
      name: system.name,
      jurisdictionModel: system.jurisdictionModel,
      scopeNote: system.scopeNote,
      notIncluded: system.notIncluded,
      profiles: (system.profileIds || []).map((id: string) => profilesById.get(id))
        .filter((profile: any) => profile && (!subjectArea || profile.subjectScopes.includes(subjectArea)))
        .map((profile: any) => ({
          profileId: profile.profileId,
          title: profile.title,
          subjectScopes: profile.subjectScopes,
          levelScope: profile.levelScope,
          coverageStatus: profile.coverageStatus,
        })),
    }));
}

export function listCurriculumProfiles(systemCode?: string, subjectArea?: SubjectArea) {
  return profiles
    .filter((profile: any) =>
      (!systemCode || profile.systemCode === systemCode) &&
      (!subjectArea || profile.subjectScopes.includes(subjectArea)))
    .map((profile: any) => ({
      profileId: profile.profileId,
      systemCode: profile.systemCode,
      systemName: systems.find((system: any) => system.systemCode === profile.systemCode)?.name ?? null,
      title: profile.title,
      jurisdiction: profile.jurisdiction,
      levelScope: profile.levelScope,
      subjectScopes: profile.subjectScopes,
      structure: profile.structure,
      coverageStatus: profile.coverageStatus,
      localizationLanguages: profile.localizationLanguages,
      notes: profile.notes,
      sources: (profile.sourceIds || []).map((id: string) => {
        const source: any = sourcesById.get(id);
        return source ? {
          sourceId: source.sourceId,
          title: source.title,
          authority: source.authority,
          sourceUrl: source.sourceUrl,
          versionLabel: source.versionLabel,
          rightsState: source.rightsState,
          extractionState: source.extractionState,
          notes: source.notes,
        } : null;
      }).filter(Boolean),
    }));
}

export function getCurriculumProfile(profileId: string) {
  const profile = profilesById.get(profileId);
  if (!profile) return null;
  const result = listCurriculumProfiles(profile.systemCode)
    .find((item: any) => item.profileId === profileId);
  if (!result) return null;
  const relevant = observations.filter((item: any) => item.profileId === profileId);
  return {
    ...result,
    progressionObservationCount: relevant.length,
    progressionBySubject: Object.fromEntries(SUBJECT_AREAS.map((subject: SubjectArea) => [
      subject, relevant.filter((item: any) => item.subjectArea === subject).length,
    ])),
    reviewNotice,
  };
}

export function searchCurriculumProgression(input: {
  query?: string;
  systemCode?: string;
  subjectArea?: SubjectArea;
  levelLabel?: string;
  limit?: number;
}) {
  const queryTerms = (input.query || "")
    .toLocaleLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((part) => part.length > 1)
    .slice(0, 12);

  const matches = observations.filter((item: any) => {
    if (input.systemCode && item.systemCode !== input.systemCode) return false;
    if (input.subjectArea && item.subjectArea !== input.subjectArea) return false;
    if (input.levelLabel &&
      !String(item.levelLabel).toLocaleLowerCase().includes(input.levelLabel.toLocaleLowerCase())) return false;
    if (queryTerms.length) {
      const profile: any = profilesById.get(item.profileId);
      const haystack = [
        item.levelLabel, item.strand, item.observationSummary, item.sourceLocator,
        item.candidateReferences?.join(" "), profile?.title, profile?.jurisdiction,
      ].join(" ").toLocaleLowerCase();
      if (!queryTerms.every((term) => haystack.includes(term))) return false;
    }
    return true;
  });

  const limit = Math.max(1, Math.min(20, Math.trunc(input.limit ?? 10)));
  return {
    totalMatches: matches.length,
    returned: Math.min(matches.length, limit),
    items: matches.slice(0, limit).map((item: any) => {
      const profile: any = profilesById.get(item.profileId);
      const source: any = sourcesById.get(item.sourceId);
      const system: any = systems.find((candidate: any) => candidate.systemCode === item.systemCode);
      return {
        progressionId: item.progressionId,
        systemCode: item.systemCode,
        systemName: system?.name ?? null,
        profileId: item.profileId,
        profileTitle: profile?.title ?? null,
        jurisdiction: profile?.jurisdiction ?? null,
        levelLabel: item.levelLabel,
        subjectArea: item.subjectArea,
        strand: item.strand,
        candidateReferences: item.candidateReferences,
        observationSummary: item.observationSummary,
        mappingStatus: item.mappingStatus,
        sourceLocator: item.sourceLocator,
        reviewNote: item.reviewNote,
        source: source ? {
          sourceId: source.sourceId, title: source.title, authority: source.authority,
          sourceUrl: source.sourceUrl, versionLabel: source.versionLabel,
          rightsState: source.rightsState, extractionState: source.extractionState,
        } : null,
        reviewNotice,
      };
    }),
    reviewNotice,
  };
}

export function getOriginalFoundationPathway() {
  const pathway = manifest.starterPathway as any;
  if (!pathway || !Array.isArray(pathway.competencies)) return null;
  return {
    pathwayId: pathway.pathwayId,
    version: pathway.version,
    lifecycle: pathway.lifecycle,
    subject: pathway.subject,
    levelAssignment: pathway.levelAssignment,
    title: pathway.title,
    description: pathway.description,
    sourceAlignment: pathway.sourceAlignment,
    rightsState: pathway.rightsState,
    safetyState: pathway.safetyState,
    assessmentState: pathway.assessmentState,
    competencies: pathway.competencies.map((item: any) => ({
      outcomeId: item.outcomeId, title: item.title, objective: item.objective,
      prerequisiteIds: item.prerequisiteIds,
    })),
  };
}

export function getSupportedSystemCodes() {
  return systems.map((system: any) => system.systemCode);
}
