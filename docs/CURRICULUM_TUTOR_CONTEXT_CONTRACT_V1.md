# Tutor Curriculum Context Contract v1

This layer attaches a selected, server-retrieved education-system profile to Tutor-mode requests. It does not replace the existing R37–R52 Tutor foundation or R38 curriculum/assessment reasoning.

The optional \`curriculum_selection\` object contains:
- \`systemCode\`: US, ENG, CAN, CHN, FIN, SGP or IND.
- \`subjectArea\`: mathematics only in this release.
- \`gradeLevel\`: optional learner-selected level used only to adjust explanation complexity; it is not official placement.
- \`teachingLanguage\`: one of the 14 current interface locale codes.

The staging Tutor route reads the catalogue RPC server-side. Client-supplied outcomes, source URLs and standards text are not accepted. It places only registered profile/source metadata and original Einstein Minds draft outcomes into the tutor context.

Sources are metadata-only and have not been ingested or rights-cleared. The five outcomes are ungraded original drafts. No grade-specific official crosswalk is approved. The tutor must not claim official alignment, invent standards identifiers or quote protected source text. Unsupported subjects fail closed.

Only a separate staging Edge Function is changed. Production Agent, live preview, UI, learner evidence, quota, auth configuration and provider routing remain unchanged.
