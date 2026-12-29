# OurFamily for Azure

**A private family site with a login, built on [OurFamily.md](https://github.com/idogoldd/ourfamily.md) by Ido.** This is an independent version, not an official part of that project. Thank you, Ido!

Everything in OurFamily.md is still here: plain files, the tree, the timeline, the globe, and a static site if that is all you need. This version adds:

- **Personal access.** Relatives ask to join and you approve each one. No shared password.
- **Access by kinship.** Everyone sees the tree with names and years. Full details open to close family only, and always both ways.
- **Pictures from relatives.** They upload and name the people on the picture, and you approve. iPhone HEIC pictures work too.
- **Corrections from relatives,** kept with who said what. Nothing is overwritten.
- **Marriages and divorces** on the tree.
- **Azure hosting** on the free Static Web Apps plan, with storage paid by use.

**[Set up your private site](docs/private-site.md)** · [מדריך בעברית](docs/private-site.he.md) · or try it now with an invented family: `npm ci`, then `npm run online`.

**No family tree yet?** [Start one with an AI and this beginner prompt](docs/first-tree.md) · [בעברית](docs/first-tree.he.md)

**Watch the whole setup, step by step (5:30, with subtitles).** The family in the video is invented.

https://github.com/user-attachments/assets/960a3791-ffdd-4c12-a78d-daf16dbd377c

You are responsible for the personal details you put online. The software comes without warranty, and support is not promised.

---

The rest of this page is the OurFamily.md guide to the archive and the viewer.

**Turn your genealogy research into a family website you own.**

Keep your family tree and original documents in a folder of plain files. Publish a static website or invite relatives to a password-protected site where they can send corrections. The research log tells you, a cousin or your AI agent which records you checked and where to continue.

[Try the demo](#try-the-demo) · [Bring your research](#start-your-own) · [Invite relatives](#invite-your-family) · [File format](FORMAT.md)

![The fictional Marin family’s ancestor fan. Hatching marks an uncertain connection.](docs/tree.png)

## Try the demo

You need [Node.js 24](https://nodejs.org/). Download this repository and open a terminal in its folder. The demo runs locally without an account, database or API key.

```sh
npm ci
npm run demo
```

Open [127.0.0.1:8820](http://127.0.0.1:8820) and select **Rosa Marin**. Follow her 1948 crossing from Trieste to New York on the timeline, then open the letter from her mother about the three music books she packed. The family and documents are fictional. Stop the demo with Ctrl+C.

<p align="center">
  <img src="docs/phone.png" width="32%" alt="Rosa’s parents and grandparents on the mobile fan">
  <img src="docs/profile.png" width="32%" alt="Rosa’s profile with her birth date, wedding invitation and family telegram">
  <img src="docs/timeline.png" width="32%" alt="The timeline filtered to Rosa’s life between 1944 and 1958, with a citation for her crossing">
</p>

The tree opens as an ancestor fan. On a phone, it starts with up to three generations. Pinch to reveal older generations or tap an outer ring to zoom to a branch. Pan across to explore another branch.

Switch to the [classic tree](docs/classic.png) to explore everyone on one canvas. All branches are expanded. Hover over a name or press and hold it on a touchscreen to see how the highlighted relatives are connected. Use **Go to person** to jump to a relative or **Fit tree** to see the whole family. Your browser remembers the layout you choose for this site. Shared links still open the layout specified in the link.

**One event connects the views.** Record Rosa’s crossing once. It appears in her life story, on the family timeline and on the globe. A relative can follow the citation back to the letter and see which details are still uncertain.

![The globe and journey list trace the Marin family’s moves across the Atlantic.](docs/globe.png)

In **Sources**, search for `three music books` to find [Ada’s letter and its translation](docs/letter.png). Filter by person, zoom in on a scan or page through a PDF. Files and citations have separate tabs so you can also record a source you haven’t obtained yet.

![The Sources gallery shows six fictional records, including a telegram, an invitation and a letter.](docs/sources.png)

## Resume an unfinished search

Which ship brought Rosa to New York? The example researcher found an “R. Marin” on scan 17. The passenger’s occupation is on the next page. Try asking the archive where to continue.

```sh
npm run init -- practice --example
npm run resume -- practice people:rosa
```

The command returns the open question, the arrival register searched and the next step, **scan 18**. The research log lives in the files and stays out of the family website. A new researcher can pick up the thread without the original chat.

## Start your own

Run `npm start`. It creates an empty `family/` folder on first use and opens a local server. Refresh the page after edits. Your private archive lives outside the software's tracked files. Back up the entire folder, including original documents.

Open the checkout in Codex, Claude Code or another agent with file access. Attach or select the material you want it to use, then paste this.

> Read family/AGENTS.md, family/OURFAMILY.md and family/guides/research.md. Migrate the family history I shared with you into family/. First tell me what you can actually access. Preserve originals, spelling variants, sources, conflicting accounts and failed searches. Run npm run validate -- family --seal, reconcile the records in MIGRATION.md and update OURFAMILY.md. Leave publication off. Finish with the most useful unanswered question and the exact record to check next. Keep this migration local.

If your agent cannot read an earlier chat, export it or paste the relevant parts. Check its data sharing settings before giving it private material. You can also edit the JSON files by hand. The website reads those files and collects suggestions for review.

**Already have a GEDCOM?** Import into a fresh directory. The importer handles a subset of 5.5, 5.5.1 and 7.0. It saves the original and reports unmapped tags. Review relationship types, sources and media before relying on the import.

```sh
npm run import -- ../tree.ged imported
npm run validate -- imported
npm start -- imported
```

### Continue with your agent

Open the software checkout and use `$ourfamily` in Codex or `/ourfamily` in Claude Code. Try this with the [practice archive](#resume-an-unfinished-search).

> In practice/, pick up Rosa Marin’s ship search. What was already checked? Which part of the next page would help distinguish her from another R. Marin? Use only the files we have. Don't change anything.

The [research guide](starter/research.md) covers nine situations, from verifying a parent to reading an unindexed register. It pairs local methods with optional community skills and guides. No third-party skills are installed. Browsing and image inspection depend on your agent.

New archives include the guide at `guides/research.md`. If you already have an archive, point your agent at `starter/research.md` in this checkout. No reimport is needed.

### Find archives to try next

An optional lookup uses [Dan Munz’s genealogy directory](https://gist.github.com/danmunz/85b7725536aed8730d5b7f25018d78c2). For example, compare passenger collections with the ship searches already logged in the practice archive.

```sh
npm run archives -- download
npm run archives -- list
npm run archives -- practice '{"question":"crossing","sections":["Italy","United States","Passenger"],"query":"passenger"}'
```

Only `download` contacts GitHub. It fetches a fixed revision, verifies its checksum and saves it under `~/.cache/ourfamily.md/`. Lookups run locally. No family files or search terms go to GitHub. The [research guide](starter/research.md#find-archives-to-try-next) explains how to check coverage and credit the contributors.

## What's in the folder?

| File or directory | What it holds |
| --- | --- |
| OURFAMILY.md | A hand-written introduction and a handoff for the next researcher |
| family.json | Title, starting person, view, interface language, color, contribution settings and media permissions |
| people, relationships | One JSON file per person or direct connection |
| events, places | Shared events, conflicting dates, local names and migration routes |
| sources, media, documents, notes | Citations, file descriptions, original bytes and family accounts |
| research | Questions, searches, readings, claims, tasks, organizations and external IDs |
| AGENTS.md, CLAUDE.md, guides, schema | Agent instructions, research methods, field definitions and a fictional example |

For an event with two participants, both profiles and the timeline use the same record. A place with coordinates also works on the globe. A claim can cite the exact page and crop of a document that supports or contradicts it. Review the [format](FORMAT.md), [JSON schemas](web/public/records.json) and [example research](test/study.json).

### Website language

Set `site.language` in the archive’s `family.json` to `"he"` for Hebrew (right to left), `"en"` for English (left to right), or `"auto"` for the default. Automatic mode follows the archive title. Before the title is available, it follows the browser language. Visitors can switch in the header, including on the password screen. Their choice takes priority and is saved in that browser for this site. Family names, accounts and documents stay in their original languages.

### Useful commands

Run from the software directory. Replace `family` with another archive path as needed.

```sh
npm run find -- practice "Rosa"
npm run schema -- claims
npm run validate -- family
npm run export -- family private-snapshot.json
```

A snapshot contains the private graph and research log. It omits document bytes and site settings. Use a full directory backup to restore everything. Validation checks structure and links. People still need to judge the evidence.

## Invite your family

**Choose what to share.** Add `"published": true` to each reviewed record, including relationships, places, sources, files and organizations. Everything starts private. Life status makes no publication decision. Check the whole record, including any dates or names in the text. Run `npm run validate` to compare private and publishable counts.

**Public website.** Run `npm run build` to generate a read-only `site/` from `family/`. Upload only the generated site. It runs under any subdirectory, with permanent links to profiles, events, organizations, places and documents. [Static hosting and redirects](docs/sharing.md#static-website)

Try it with the fictional family first. Its display records are already approved.

```sh
npm run init -- example-family --example
npm run build -- example-family example-site
```

**Password-protected website.** Run `npm run edition -- family edition` and follow the [hosting guide](docs/sharing.md#host-an-edition). It uses the same publication choices. Only this server version supports an inbox and optional Q&A.

**Upgrading an older archive?** Previous editions and media lists need explicit review. Read [how publication changed](docs/sharing.md#choose-the-records) before replacing your existing site.

**Collect a memory or correction.** A relative opens a profile, chooses [Add a memory](docs/contribute.png) and sends a text suggestion. You review it from the terminal. Accepting saves a private note marked `reported`. You decide whether to change a fact or share an updated edition. The read-only demo has no inbox. [Try the full review workflow](docs/sharing.md#review-contributions).

**Work together on the files.** If relatives want to research their own branches with an agent, give trusted collaborators access to a separate private family repository. They can propose changes through pull requests. Everyone with access can read its history. Keep personal records out of this public software repository. [Collaboration guide](docs/sharing.md#private-collaboration)

**Optional family Q&A.** Enable [the assistant](docs/sharing.md#optional-assistant) with your own OpenAI API key. Visitors can ask about the archive and submit suggestions for review. The owner pays for API usage. The assistant has no write access.

## Project

Early release. The archive loads into memory. See [limits and interoperability](FORMAT.md#file-map-and-retrieval) and [contributing](CONTRIBUTING.md). After updating the software run `npm ci` and `npm run build:viewer`.

[MIT](LICENSE) covers the software. You retain control of your family records. Check permission to redistribute material from archives. Third-party notices are [included](web/public/notices.txt).
