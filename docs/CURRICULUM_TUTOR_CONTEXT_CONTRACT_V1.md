# Tutor Curriculum Context Contract v1

This layer attaches a selected, server-retrieved education-system profile and source-linked progression to Tutor-mode requests. It does not replace the existing R37–R52 Tutor foundation or R38 curriculum/assessment reasoning.

The optional \`curriculum_selection\` object contains:
- \`systemCode\`: US, ENG, CAN, CHN, FIN, SGP or IND.
- \`profileId\`: optional registered board/provincial/textbook profile; required when the system has multiple profiles and the grade does not uniquely identify one.
- \`subjectArea\`: mathematics only in this release.
- \`gradeLevel\`: optional jurisdiction-specific label such as Grade 4, Year 4, Primary 4, Stage 2 or Class 3. It is not cross-country grade equivalence or official placement.
- \`teachingLanguage\`: one of the 14 current interface locale codes.

Education system is explicit and is never inferred from language, nationality or location. When multiple profiles exist, the route resolves an unambiguous profile from the selected profile ID or exact level scope; otherwise it fails closed with a selection-required response.

The staging Tutor route reads the catalogue RPC server-side. Client-supplied outcomes, source URLs and standards text are not accepted. It places registered profile/source metadata, original Einstein Minds draft outcomes and matching source-linked paraphrased progression observations into the bounded tutor context. Progression observations are filtered to the selected profile and exact level/range; unrelated neighbouring levels are not substituted.

Sources remain metadata-only and have not been rights-cleared. Five initial outcomes are ungraded original drafts. Every progression record is proposed_unverified or not_assessed; no grade-specific official crosswalk is approved. The Tutor must not claim official alignment, invent standards identifiers, treat a profile as an entire country's curriculum, or quote protected source text. Unsupported subjects fail closed.

Only the separate staging Edge Function is changed. Production Agent, live preview, UI, learner evidence, quotas, auth configuration and provider routing remain unchanged.
