# Contributing to Veyra

**English** · [Deutsch](CONTRIBUTING.de.md)

Bug reports, small improvements and clear suggestions help the project.
When reporting a bug, describe the version you used and the steps that make
it happen again. English, German and Spanish are all fine.

For larger changes, start a discussion in the related issue first. That way
the goal and scope can be agreed on before the work starts.

## Checking changes

Install the dependencies with npm.cmd ci. For code changes, the available
checks are npm.cmd run typecheck, npm.cmd test and npm.cmd run build.
npm.cmd run licenses checks the prepared license records.

Preview and export use the same render pipeline. Changes to it should take
both paths into account. Editing actions must support undo and redo.

New or changed interface texts need an English and a Spanish translation in
src/shared/i18n. The German text is the key. node scripts/i18n-check.cjs
shows what is missing.

New dependencies need a record of their origin and license. The exact package
versions are kept in package-lock.json. Open points for public binary
packages are listed in [Sources and evidence](docs/QUELLEN-UND-NACHWEISE.md)
(German).

## Rights to contributions

Only submit contributions you are entitled to share. Contributions to Veyra's
own code should be licensed under the GNU GPL version 3 with the additional
DirectML permission from this repository. Third-party components keep their
own licenses and copyright notices.

## Material for bug reports

Short test files you made yourself are well suited to reproduce bugs.
Remove personal details from screenshots and logs. Do not share passwords or
access keys.
