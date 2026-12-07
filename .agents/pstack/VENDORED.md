# Vendored pstack

This directory is a faithful copy of the **pstack** plugin, vendored so agents
working in this repo can read the playbooks and skills without network access.
It is not modified. Do not edit files in this directory; update the whole copy
instead (see below).

- Source: https://github.com/cursor/plugins/tree/main/pstack
- Commit: `dc596cc050ee187d0a3d67360e764e4c8238f543` (plugin v0.15.51)
- License: MIT (see `LICENSE` in this directory)
- Vendored on: 2026-12-07

## What is where

- `skills/` — all 60 skills, one directory each (`<name>/SKILL.md`)
- `skills/poteto-mode/playbooks/` — the 22 playbooks (feature, bug-fix, ...)
- `docs/guide/` — the pstack guide (setup through recipes and pitfalls)
- `agents/`, `automations/`, `plugin.json` — plugin wiring, kept for fidelity

## How to update

```sh
git clone https://github.com/cursor/plugins /tmp/cursor-plugins
cd /tmp/cursor-plugins && git log -1 --format=%H   # record the new commit
rm -rf .agents/pstack
cp -r /tmp/cursor-plugins/pstack .agents/pstack
# update the commit and plugin version above, then commit the change
```

Update deliberately and pin the new commit here. Do not track `main` silently:
an upstream change should never alter how work happens in this repo without a
human choosing it.
