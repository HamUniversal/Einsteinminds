# English Reading Comprehension and Academic Vocabulary — Domain Pack v0.1.0

**Pack ID:** `english-reading-vocabulary`  
**Version:** `0.1.0`  
**Lifecycle:** `draft`  
**Repository artifact:** `domain-packs/english-reading-vocabulary/0.1.0.json`  
**Owner:** Einstein Minds domain-pack programme  
**Review state:** Not approved for pilot or production

## 1. Scope decision from the source specifications

This draft follows the v2.0 MVP and Blueprint v3.0 first-proof portfolio:

- Primary proof: Grades 3–5 English reading comprehension and academic vocabulary.
- Adult ESL A2: six competency candidates retained as a thin optional slice. It is **not** part of the committed pilot unless a committed adult-cohort partner exists.
- Mathematics: remain a narrow cross-domain engineering benchmark using existing Tutor capabilities; do not expand into a full mathematics curriculum in this milestone.

The pack contains 60 competency records: 18 for Grade 3, 18 for Grade 4, 18 for Grade 5 and six optional adult ESL A2 candidates. These are original competency statements and objectives, not a reproduction of official standards prose.

## 2. Framework sources and mapping approach

The pack records versioned framework references and identifier crosswalks. Every mapping is deliberately marked `unreviewed`. That is a release hold, not a judgement that the mapping is already validated.

### Common Core ELA and Literacy — Grades 3–5

The primary school-age reference is the official Common Core State Standards ELA/Literacy K–5 source. The pack uses grade-specific identifiers across:

- Reading Literature: `RL.3.*`, `RL.4.*`, `RL.5.*`.
- Reading Informational Text: `RI.3.*`, `RI.4.*`, `RI.5.*`.
- Language and vocabulary: `L.3.4–6`, `L.4.4–6`, `L.5.4–6`.

The crosswalk is an initial design mapping to be reviewed by a qualified ELA standards/content steward. It is not a claim of state adoption, curriculum approval or standards conformance.

Official source: https://www.corestandards.org/wp-content/uploads/2023/09/ADA-Compliant-ELA-Standards.pdf

### WIDA ELD Standards Framework — Grades 4–5 references

Selected Grade 4–5 reading competencies include candidate references to WIDA language expectations for interpreting informational texts and arguments. WIDA is a multilingual-learner language-development framework; it supplements rather than replaces grade-level ELA content standards. The current draft makes no WIDA Grade 3 crosswalk claim.

Official source: https://wida.wisc.edu/sites/default/files/resource/WIDA-ELD-Standards-Framework-2020.pdf

### CEFR Companion Volume — reading descriptor families

For Grades 3–5, the pack uses CEFR reading descriptor **scale families** only as a candidate skill crosswalk. It does not translate US school grade into a CEFR proficiency level. No child's CEFR level is inferred from grade, age or a single lesson.

For the optional adult slice, six candidates are explicitly associated with A2 descriptor families: overall reading comprehension, reading for information and argument, reading instructions, reading correspondence, and identifying cues/inferring. These mappings still require adult-ESL practitioner review. They do not establish placement, certification or a CEFR result.

Official source: https://rm.coe.int/cefr-companion-volume-with-new-descriptors-2020/16809ea0d4

## 3. Instructional design baseline

The pack uses an attempt-first, adaptive reading policy. The intended lesson loop is:

1. Establish the text purpose and learner-selected task.
2. Invite an independent attempt where appropriate.
3. Ask for text evidence or a reason, not just a choice.
4. Offer a targeted cue or scaffold when needed.
5. Check understanding using a distinct item or changed context.
6. Record only a permitted, appropriately classified evidence event if the separate evidence feature is later approved and enabled.

Allowed strategy IDs are in the manifest. They are policy labels, not a claim that every strategy is proven effective for every learner. Avoid fixed learning-style labels and do not infer disability, diagnosis, intelligence, personality or other sensitive traits.

### Age and context distinction

The Grades 3–5 track is school-age, grade-anchored and must use age-appropriate texts and safeguards. The adult ESL A2 candidate track is adult-oriented and should use practical, respectful everyday/workplace contexts and adult pacing. Do not use child-themed presentation, classroom assumptions or guardian workflows for adult learners.

## 4. What this draft already contains

- 60 stable internal competency IDs.
- Original learning objectives and descriptions.
- Initial prerequisite edges across adjacent school grades and within the adult A2 slice.
- Candidate CCSS, WIDA and CEFR descriptor-family references.
- Candidate assessment-method IDs.
- Candidate instructional strategy IDs.
- An explicit draft lifecycle and publication gates.

## 5. What is still missing — do not mistake IDs for completed curriculum

This pack is not ready to pilot. The following are outstanding:

1. **Content and rights:** source inventory, licensing and attribution review; original text passages, adaptations and permitted-use decisions.
2. **Assessment design:** actual item bank, parallel forms, rubrics, scoring boundaries, accepted alternatives, answer keys, distractor rationales and human-review rules for every assessment-method ID.
3. **Pedagogical review:** subject-matter and reading-specialist review of objectives, prerequisite graph, developmental appropriateness, misconceptions and instructional strategies.
4. **Standards stewardship:** row-level review of every CCSS/WIDA/CEFR mapping, framework source/version provenance and mapping-confidence decision.
5. **Accessibility and inclusion:** reading-level, screen-reader, keyboard, contrast, multilingual learner, cultural representation and assistive-technology review.
6. **AI quality and safety:** red-team cases for answer leakage, incorrect explanations, ambiguity, bias, prompt injection in source texts, unsafe content and age/context routing.
7. **Evaluation suite:** independent labelled examples, correctness/explanation/transfer checks, scoring validation, answer-leakage tests, accessibility/bias checks and provider regression.
8. **Operational readiness:** named domain and pedagogy reviewers, content/standards steward, safety/privacy reviewer, architecture owner, evaluation owner, support owner and release notes.

No reviewer approvals are fabricated. The manifest therefore has no approvals, rights remain `pending_review`, safety remains `not_reviewed`, evaluation remains `not_run`, and lifecycle remains `draft`.

## 6. Pilot gate

The Grades 3–5 track may be proposed for a controlled pilot only after the required domain-expert, learning-science, content-rights and safety/privacy reviews, actual assessment materials, accessibility review, passing evaluation suite and bounded pilot plan are complete.

The adult ESL A2 slice has an additional prerequisite: a committed adult-cohort partner and an adult-ESL-specific instructional/assessment review. Without that partner, retain the six candidates as draft-only and do not claim they are in the pilot.

Production publication requires all pilot gates plus platform-architecture and AI-quality approval under Domain Pack v1.

## 7. Validation

Run:

```bash
node scripts/test-english-domain-pack.mjs
```

The test checks that the manifest passes the shared domain-pack validator, contains exactly 60 competencies in the intended split, uses unique stable IDs, has resolvable prerequisites, preserves the conditional adult A2 slice and remains blocked from pilot/production by its rights, safety, evaluation and approval state.

**Important:** Passing this structural test verifies only the manifest contract. It does not validate the educational content, establish assessment validity, grant rights, approve child safety, demonstrate efficacy or authorize learner-record collection.
