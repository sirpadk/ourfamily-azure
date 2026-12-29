# Sharing a family

## Private collaboration

The software checkout and family history should have separate Git histories. After reviewing every file you intend to share, you can create a private remote with the GitHub CLI. Replace YOUR_HANDLE first.

```sh
git -C family init -b main
git -C family add .
git -C family diff --cached --stat
# Inspect the staged content before continuing.
git -C family commit -m "Start our family archive"
gh repo create YOUR_HANDLE/family-archive --private --source=family --remote=origin --push
```

Anyone you invite can read the complete tracked archive, including old revisions. Documents can be tracked. The generated ignore file excludes the inbox, GEDCOM originals and import report. Check file sizes and back up excluded files separately. For a narrower audience use a reviewed edition with fresh history. Never change the private repo to public to share an edition.

Send an invited relative this prompt with the link to **your family repository**.

> Open the repository I shared, read OURFAMILY.md and AGENTS.md, and help me explore my branch. Ask what I remember. Show me the evidence for any conclusions. Put my corrections on a new branch, label my recollections as reported and show me the diff. Run validation from the OurFamily.md software checkout. Ask me before pushing or opening a pull request. Leave the final review to the family.

## Choose the records

Start locally with `npm start -- family`. That preview shows everything in the display collections. For either publishing option, set `"published": true` on each record the owner approves. A person can appear while a particular event stays private. A date written on that person's own profile will still be visible. Review names, IDs, links, prose, image metadata and originals. If a document contains private details, publish a reviewed derivative and keep the original private.

Run `npm run validate -- family` to check counts, hidden dependencies and lost citations. A relationship needs both people. Events need all participants, account owners and places. Notes and files need all listed people, and files need their linked events. We omit private citations, hidden original links and unpublished organization connections. Unlinked records still need explicit approval. Published living people generate a reminder. No life status unlocks or blocks publication.

**Upgrading** · Older archives still open locally. Missing flags, a death date, the old `shareMedia` list and the former `--media` switch grant no permission. Legacy `private: true` overrides approval until reviewed and removed. Recreate the selection on a copy and compare it with the last approved version, including wording, before switching. A new server cannot host an old edition with no explicit approvals. Keep the existing host running during review.

## Static website

```sh
npm run build -- family site
```

The default input is `family/` and the default output is `site/`. Each build requires a fresh destination. If you have no default archive, a bare build compiles only the viewer. Serve the generated folder over HTTP to preview it. Upload only its contents to a static host such as GitHub Pages. Replace the previous output completely so withdrawn pages and files disappear. Anyone who can open the site can copy its data. There is no login, submission form or chat in this output.

Links like `person/rosa/` follow stable record IDs and work under a subpath. For absolute social preview URLs, set `SITE_URL` to the final address, including any path. For an existing website, you may also supply a reviewed JSON file mapping old paths to new pages, for example `{"p/old-id/":"person/rosa/"}`. Both paths have two segments and a trailing slash. Targets must be published. Old paths are visible to visitors.

```sh
SITE_URL=https://example.org/tree/ SITE_REDIRECTS=redirects.json npm run build -- family next-site
```

## Host an edition

From the software checkout, generate a fresh folder and inspect it. This is a one-way snapshot. Keep the private master separate.

```sh
npm run edition -- family edition
npm run validate -- edition
```

Keep the edition outside dist and web/public. Store the originals separately. Check the output before giving others access.

For a local test, set FAMILY_PASSWORD to a unique passphrase of at least 16 characters in your server environment. With Bash you can enter it without leaving it in command history.

```bash
read -rs -p "Family password: " FAMILY_PASSWORD
export FAMILY_PASSWORD
npm run host -- edition
```

Go to http://127.0.0.1:8820. The password is shared. Sessions expire after 24 hours or on restart. Restart after replacing an edition or rotating the password. The website reads the hosted snapshot at startup. Anyone with the password can copy all the records it displays.

For internet access, use a server with persistent storage and a TLS reverse proxy. Set PUBLIC_ORIGIN to the full HTTPS origin, for example `https://family.example.org`. Forward the original Host header to 127.0.0.1:8820. Serve at the origin root and disable proxy caching. Keep that port private. Never expose the local preview or serve the archive directory as static files. A static GitHub Pages site cannot run this server.

For Docker Compose, place the reviewed folder at ./edition, set FAMILY_PASSWORD and PUBLIC_ORIGIN as above, then run the following as the user who owns the edition.

```sh
mkdir -p edition/.inbox
export FAMILY_UID=$(id -u) FAMILY_GID=$(id -g)
docker compose up --build -d
```

The archive is mounted read-only except for the inbox. Keep the inbox backed up and move it separately when replacing an edition. Never commit passwords or API keys.

## Review contributions

Relatives can submit **text** from the website without Git, an AI account or a command line. The owner reviews submissions in a terminal. The website currently has no file upload, direct tree editing or browser approval screen.

<p align="center">
  <img src="contribute.png" width="320" alt="Marta uses Add a memory to suggest a detail about Rosa’s music books">
</p>

### What a relative sees

1. Open a profile and select **Add a memory**. The person is already selected. The header’s **+** button also lets you send a general family note.
2. Enter your name and a memory or correction, up to 6,000 characters. Include a reference if you have one.
3. Select **Send for review**. The site confirms receipt. Other visitors cannot see the submission.

The name is supplied by the visitor. Everyone uses the same family password, so confirm authorship yourself when it matters.

### What the owner sees

Run these commands from the software checkout. Here `edition` is the reviewed copy that received the message and `family` is your private master archive.

```sh
npm run inbox -- edition
```

The inbox lists pending messages with their ID, author, text, optional person ID and submission time. Read the message and replace `PROPOSAL_ID` below with its ID.

```sh
npm run accept -- edition PROPOSAL_ID family
npm run validate -- family
```

The last argument sets the destination. Keep it explicit so the note goes into your private archive. Both folders must use the same IDs for the people involved.

Acceptance creates `family/notes/memory-PROPOSAL_ID.json` with the author, submission date, text and linked person, if any. It sets `kind` to `memory`, `status` to `reported` and `published` to `false`. The proposal in `edition/.inbox/` gets a `.reviewed` suffix. The hosted tree stays unchanged.

In the example above, Marta remembers that Eva gave Rosa the music books. Accepting preserves Marta’s account. You can now ask for a photo of the inscription, cite it and update the relevant records. To share a change, review its privacy settings, generate a fresh edition and replace the hosted snapshot. Private notes stay out of new editions.

**If the site runs elsewhere**, securely copy its inbox back to the corresponding local edition first. Acceptance marks only the local copy reviewed. Reconcile reviewed IDs on the host and back up the inbox separately before replacing the edition. Pending messages are limited to 500. To disable the form, set `site.contributions` to `false` in the hosted edition’s `family.json` and restart the server.

### Try it locally with fictional records

The built-in demo disables submissions. To try the form, create a separate practice folder and start the local preview.

```sh
npm run init -- inbox-practice --example
npm start -- inbox-practice
```

Open [Rosa’s profile](http://127.0.0.1:8820/#Fan/rosa/person/rosa) and submit a sample. In a second terminal, run `npm run inbox -- inbox-practice`. Accept it with `npm run accept -- inbox-practice PROPOSAL_ID inbox-practice` and refresh Rosa’s profile. This exercise uses a single disposable folder for both roles. Keep this local preview off the public internet.

## Optional assistant

The server only enables chat when FAMILY_CHAT=1, OPENAI_API_KEY and OPENAI_MODEL are all set. Choose a [Responses API model](https://developers.openai.com/api/docs/quickstart) on your account. In Compose use FAMILY_OPENAI_KEY for the key. Use a dedicated project with spending alerts. Everyone with access shares your API bill. FAMILY_CHAT_LIMIT defaults to 30 requests per server process per hour. It resets on restart and does not cap dollars.

With consent, family Q&A sends the question, up to six recent messages and an excerpt of eligible records to OpenAI. It has limited context, cannot see document bytes, and may make mistakes. Review free text before enabling it. For optional [web search](https://developers.openai.com/api/docs/guides/tools-web-search), also set FAMILY_WEB=1 and choose a compatible model. Public search sends only the current question as user content. Keep private details out of queries. The assistant has no write access. Treat every suggested change as unverified.
