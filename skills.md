# skills.md — end-of-job workflow

**After every job is done, run this sequence in order.** It's the standing instruction for this repo. (No permissions needed; use `gh` + `git`. No Node/npm; Bun + Rust + `graphify`.)

> Order: **graphify → archify → issue → PR → merge squash → delete branch → close issue (with PR number + relevant text) → GitHub Release (`.exe` + release note in the release itself, NOT in the codebase).**

---

## 0. Finish current work first

Complete the code changes, build everything, verify honestly. Only then run the steps below.

```sh
# webapp
cd webapp && bun install && bun run build
# desktop
cd ../desktop && cargo build --release        # → desktop/target/release/texworks.exe (Win) / texworks (Linux)
```

---

## 1. graphify

Build/refresh the knowledge graph. Loads the **`graphify`** skill. (No API key needed for code.)

```sh
graphify update .            # re-extract code → graphify-out/graph.json + GRAPH_REPORT.md + graph.html
# full pipeline incl. docs: /graphify .    (the graphify skill; semantic extraction)
```

Outputs in `graphify-out/`. `graphify-out/` is git-ignored (regenerable; keep local or commit only what your team shares).

---

## 2. archify

Produce/refresh **architecture**. (`archify` is **not** a built-in skill in this environment; this step is satisfied by maintaining **`ARCHITECTURE.md`** + the `graphify` graph. If you add an `archify` skill, invoke `skill id=archify`; nothing else changes.)

- Keep `ARCHITECTURE.md` accurate: components, `/api/*` contract, data flow, engine chain, Gemini, embedding, workflow.
- Cross-check against `graphify-out/GRAPH_REPORT.md` (hubs/communities) and update.

---

## 3. issue

Open a GitHub issue for the job. Capture its number.

```sh
gh issue create \
  --title "<job title>" \
  --body "<what/why; acceptance; relevant context>" \
  --label "<optional>"
# prints https://github.com/<owner>/<repo>/issues/<N>
```

---

## 4. PR (on a new branch)

```sh
BRANCH="feat/<short-name>"
git checkout -b "$BRANCH"
git add -A
git commit -m "<type(scope): summary>"
git push -u origin "$BRANCH"

gh pr create \
  --title "<PR title>" \
  --body "<summary + verification>\n\nCloses #<N>" \
  --base main --head "$BRANCH"
# prints PR number <PR>
```

`Closes #<N>` links the issue; squash-merge closes it on merge (we also close explicitly in step 6).

---

## 5. merge squash

```sh
gh pr merge <PR> --squash
# recommended: --body "<squash commit message>"
```

Squash-merges all commits into one on `main`. (Or `gh pr merge <PR> --squash --admin` if checks block; prefer `--auto`.)

---

## 6. delete the newly formed branch

```sh
gh pr merge <PR> --squash --delete-branch     # delete on merge, OR:
git push origin --delete "$BRANCH"            # remote
git branch -D "$BRANCH"                        # local
git checkout main && git pull
```

---

## 7. close the issue with the PR number + relevant text

```sh
gh issue close <N> --comment "Closed by #<PR>. <relevant summary of what shipped / where; links to release>"
```

If squash-merge already closed it, this adds the explicit PR-number + text comment. Use **`Closes #<N>`** in the PR body too.

---

## 8. add the newer `.exe` in Releases + release note (NOT in the codebase)

Rebuild from merged `main`, then publish. **Release notes go in the GitHub Release itself, not committed to the repo.** Do not commit a `RELEASE_NOTES.md`. Keep version in sync (`desktop/Cargo.toml`, `webapp/package.json`, app `VERSION`).

```sh
# rebuild latest native binary
cd webapp && bun run build && cd ../desktop && cargo build --release

TAG="v<X.Y.Z>"
git checkout main && git pull
git tag "$TAG" && git push origin "$TAG"

gh release create "$TAG" \
  --title "texWorks $TAG" \
  --notes "<proper release note — see template below>" \
  desktop/target/release/texworks.exe
# add Linux binary too if available:
#   desktop/target/release/texworks
```

(`--notes` / `--notes-file` = release note in the release; **not** a file in the codebase. `--generate-notes` can seed from commits, then edit.) The **newer `.exe`** is attached as a release asset.

### Release-note template (put it in the GitHub Release, not the repo)

```md
## texWorks vX.Y.Z

### Highlights
- <user-facing changes>

### Desktop (.exe / Linux)
- **texworks.exe** attached (Windows x64; no Node/npm; needs a TeX engine: tectonic/MiKTeX/TeX Live)
- Linux: **texworks** binary (if attached)
- Opens local UI in your browser; Gemini key in sidebar or `GEMINI_API_KEY`.

### Web app
- Bun + PWA; `GEMINI_API_KEY` server env (e.g. Vercel); model `gemini-3.5-flash-lite` / `gemini-3.8-flash`.

### Changes
- <features/fixes>

### Notes
- Real-time LaTeX→PDF needs a TeX engine on PATH; **tectonic** recommended.
- Requires network for Gemini. No secrets in repo.
- Full notes are in this Release, not in the codebase.
```

---

## Command cheat-sheet

```sh
gh auth status
gh issue create / gh issue close <N> -c "Closed by #<PR>. ..."
gh pr create / gh pr merge <PR> --squash --delete-branch
git push origin --delete <branch>
gh release create <tag> --notes "..." path/to/texworks.exe
graphify update .
```

## Related
- **`graphify`** skill (step 1). **`archify`** → `ARCHITECTURE.md` (step 2; no built-in skill here).
- `ARCHITECTURE.md`, `README.md`, `PLAN.md`.
