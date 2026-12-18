# Mathematics Fractions — Technical Cross-Domain Benchmark v0.1.0

**Pack ID:** `math-fractions-technical-benchmark`  
**Version:** `0.1.0`  
**Lifecycle:** `draft`  
**Manifest:** `domain-packs/math-fractions-technical-benchmark/0.1.0.json`  
**Purpose:** Exercise the Universal Learning Kernel contract with a second subject domain.

## Decision and scope

Blueprint v3.0 calls for a small mathematics test pack to demonstrate that the same kernel can represent a second subject without redesign. This draft implements that narrow engineering step.

The manifest contains nine original competency descriptions covering equal parts, fraction components, equivalence, comparison, like- and unlike-denominator addition/subtraction, operand order and signed results, and simplification.

This is a **technical benchmark slice**, not a complete mathematics curriculum, grade-level scope and sequence, standards crosswalk, placement framework, validated assessment or evidence of mastery. The `mixed` context is a portability marker, not an age or grade assignment.

## What the manifest does and does not contain

It contains stable internal competency IDs, prerequisite relationships, and candidate assessment-method and instructional-strategy identifiers. The method identifiers are placeholders for future design work; they do not represent finished items, answer keys, scoring rules, rubrics or validated instruments.

No external framework is mapped. The manifest deliberately has an empty `frameworks` list and no competency crosswalks. This avoids presenting an unreviewed alignment as an official or institutionally approved standard.

The draft uses original descriptions and does not import third-party curriculum text. Rights are nevertheless marked `pending_review` until an accountable owner confirms content ownership and permitted uses.

## Explicit release holds

- Lifecycle remains `draft`.
- Content rights remain `pending_review`.
- Safety review remains `not_reviewed`; age appropriateness is not approved.
- Evaluation remains `not_run` with zero evaluation cases.
- No governance approvals are recorded.
- No item bank, parallel forms, rubrics, answer keys, scoring boundaries or validated assessment instruments are included.
- No standards mapping, grade placement, mastery probability, credential or learning-outcome claim is authorized.

The automated test confirms structural validity and confirms that changing the lifecycle to `pilot` without the required approvals and evidence is rejected. A green structural test is not a pedagogical, safety, rights or efficacy approval.

## Integration boundary

This milestone adds a source-only domain-pack artifact and CI validation. It does not connect the pack to Ask Einstein, the Tutor runtime, the resource catalogue, learner records, consent, the R42 storage model, Supabase tables, Edge Functions or production UI. It does not enable production R42 or alter any live setting.

Any future runtime integration must be separately designed and reviewed under the versioned domain-pack and evidence-event contracts, with explicit consent, authority, provenance, privacy, retention, export and deletion controls where learner evidence is involved.
