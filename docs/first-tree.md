# Start your family tree with an AI

You have no tree yet, only what you and your relatives remember? An AI agent can build the files with you. It asks, you answer. [עברית](first-tree.he.md)

**You need** [Node.js 24](https://nodejs.org/) and an AI agent that can work with files on your computer, such as Claude Code or Codex. A normal chat window cannot save the files.

**Before you start.** What you type goes to the company behind the AI. Check its privacy settings, and leave out anything that a living relative would not want to share.

1. Download this repository, open a terminal in its folder and run `npm ci`.
2. Open the same folder in your AI agent.
3. Paste this prompt:

```text
I want to build a family tree and I have never done it before. Build it with me in the folder family/.

1. If family/ does not exist, create it with: npm run init -- family
   Then read family/AGENTS.md, family/OURFAMILY.md and family/guides/research.md, and follow them.
2. Interview me in my own language, one short question at a time. Start with me, then my parents,
   grandparents, brothers and sisters, partner and children. For each person ask for the full name, the
   name before marriage, other spellings, the year and place of birth, and the year of death if they died.
   "I don't know" is a good answer. Skip it and go on.
3. Write down only what I tell you. Never guess a name, a date or a family connection. Mark it as told by
   me, and mark what I am not sure about. If relatives tell it differently, keep both versions.
4. Save after every few answers. When my grandparents are in, make me the starting person, run
   npm run validate -- family and fix what is wrong. Then tell me to run npm start and look at the tree.
5. After that, ask which old photos, documents, letters or family tree files I have at home, and help me
   add one of them.
6. At the end of every session, update family/OURFAMILY.md. Tell me what we added, what is missing, and
   one good question for my oldest relative.

Keep everything on this computer, in family/. Do not publish, upload, send or commit anything, and do not
search the internet for living people.
```

To go on another day, open the folder again and write: *Read family/OURFAMILY.md and go on where we stopped.*

**Check the result yourself.** An AI makes mistakes. Compare names, years and connections with what you know, and back up the `family/` folder.

**Next:** [bring notes or a tree you already have](../README.md#start-your-own), or [put the tree on a private site for your family](private-site.md).
