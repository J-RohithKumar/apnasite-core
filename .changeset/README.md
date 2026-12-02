# Changesets

This folder holds the release intent for the `@apnasite-studio/*` packages.

## Adding a changeset

Every pull request that changes a published package should include one:

```bash
pnpm changeset
```

Pick the packages you changed and the bump type (`patch`, `minor`, `major`),
then commit the generated `.changeset/*.md` file with the code.

## What happens next

On every push to `master`, `.github/workflows/publish.yml` runs
`changesets/action`. It either:

1. opens (or updates) a **Version Packages** pull request that applies the
   pending changesets, bumps `package.json` versions, and writes changelogs; or
2. when there are no pending changesets (i.e. the Version Packages PR was just
   merged), publishes the new versions with `pnpm -r publish`.

Nothing is committed back to `master` by the bot. Version bumps land only when
you merge the Version Packages PR, so local branches never diverge because of an
automatic release commit.

Use `pnpm changeset status` to preview what the next release will contain.

The repository must define an Actions secret named `RELEASE_TOKEN` with
contents and pull-request write access. The workflow uses it to push the
release branch and open the Version Packages PR, because the repository's
`GITHUB_TOKEN` policy does not permit Actions to create pull requests.
