# AGENTS.md

Lead qualification agent. Next.js + TypeScript, deployed on Vercel.

## pstack: how technical work is done here

All technical and building work in this repo follows **pstack**.

- Source: https://github.com/cursor/plugins/tree/main/pstack
- Pinned at commit `dc596cc` (v0.15.51). See `.agents/pstack/VENDORED.md` for provenance and how to update.
- A full vendored copy lives in `.agents/pstack/`. Read the relevant playbook or skill there **before starting**:
  - Playbooks: `.agents/pstack/skills/poteto-mode/playbooks/` (feature, bug-fix, refactoring, investigation, prototype, opening-a-pr, multi-phase-plan)
  - Skills: `.agents/pstack/skills/<name>/SKILL.md`
  - Guide: `.agents/pstack/docs/guide/`
- If `.agents/pstack/` is missing, clone https://github.com/cursor/plugins to a temp dir and read `pstack/` there at the pinned commit.

## Core rules (always on)

1. Inspect and ground first: read the actual code and data before proposing anything.
2. Root-cause with evidence; no fixes built on guesses.
3. Write less code. Prefer deleting or reusing over adding.
4. Work in small, tested steps.
5. Verify before calling it done: run the tests, run the build, look at the result.

## Verification skill

`.agents/skills/verify-lead-qual-agent/` is the project verification skill (pstack `/create-verification-skill` output): the `scripts/control-app.mjs` CLI, proof standards, and the feature map in `features/`. Run its `doctor` before driving, and put run evidence in `.verify/evidence/`.
