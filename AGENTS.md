# Project instructions

This repository is **public**. Clients clone it to try Humanos with agents that are ready to run. Every file, every
commit in its history, every commit message, branch name and pull request can be read by anyone.

## Only the kit goes here

The repository holds the kit and what a client needs to use it: the code, the verticals, their tests, and docs that
say how to use them. Nothing else.

Never commit, in a file, a commit message, a branch name or a pull request:

- **Plans and internal working documents:** plans, specs, roadmaps, decisions, TODO lists, design notes, reviews,
  internal runbooks, meeting notes. They belong in Humanos's private repositories.
- **Clients, partners and pilots:** their names, what was built or run for them, and data from their runs.
- **Internal references:** private repositories, their file paths, issue and PR numbers, Linear codes (`HUM-…`),
  internal hosts and environments other than the public staging and production URLs, colleagues' names.
- **Anything an organization owns:** organization ids, DIDs, API keys and secrets, agent keys
  (`.agent-key-*.json`), run logs and books (`runs/`), `.env` files. `.gitignore` keeps these out; keep it so.

Every customer, company, policy and amount in a vertical is fictional, and stays so.

## Before committing

- Read the staged diff and the commit message against the list above.
- Run `npm run check-types` and `npm test`.
- When something internal was committed but not pushed, rewrite the local commits before pushing: once pushed, it is
  public for good.

## Commits and pull requests

- Branch off `main`; pull requests go into `main`.
- Commit messages follow Conventional Commits (`feat(scope): …`, `fix`, `docs`, `test`, `refactor`, `chore`) and
  describe the change for a reader outside Humanos.
