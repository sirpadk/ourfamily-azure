# A private family site on Azure

Relatives ask for access, you approve each one, and what they see depends on how closely they are related. The site runs on the free plan of Azure Static Web Apps, with a small storage account beside it. [עברית](private-site.he.md)

**Before you start.** You will be keeping personal details of real people. You decide who gets in, you keep the backups, and you follow the privacy law where you live. The software comes [without any warranty](../LICENSE) and support is not promised.

**The same steps as a video (5:30, with subtitles):**

https://github.com/user-attachments/assets/960a3791-ffdd-4c12-a78d-daf16dbd377c

## Try it on your computer

You need [Node.js 24](https://nodejs.org/).

```sh
npm ci
npm run online
```

Open http://localhost:8830. The family is invented. In a second window, `npm run owner start` gives the first code of the owner, `owner@example.test`.

**No family tree yet?** [Start one with an AI and a beginner prompt](first-tree.md).

## What it costs

| Part | Plan | Cost |
| --- | --- | --- |
| Site, login and certificate | Static Web Apps, Free | Free, within the limits of the plan |
| Family data and pictures | Storage account, Standard LRS | Paid by use, usually a small amount for one family |

Azure needs a payment method. Look at the current prices and set a budget alert before you add many pictures.

## Put it online

1. **Create your owner key.** `npm run owner live key` keeps a secret key on your computer and prints only its hash. Copy the part after `OWNER_KEY_HASH=`. Never share the key itself. On Windows it is encrypted for your user. On macOS and Linux it is a file that only your user can read, so use an encrypted disk.
2. **Create the Azure resources.** Open **[the ready-made form in the Azure portal](https://portal.azure.com/#create/Microsoft.Template/uri/https%3A%2F%2Fraw.githubusercontent.com%2Fsirpadk%2Fourfamily-azure%2Fmain%2Finfra%2Fazure.json)**. It loads [`infra/azure.json`](../infra/azure.json) from this project. Use a new resource group, and fill in the site name, your email address and the hash. **Data Region** is where the family data is kept. Leave the other fields as they are. The template makes the site and a private storage account and connects them. The address appears under **Outputs**.
3. **Publish the software.** In the portal open the Static Web App and choose **Manage deployment token** (on a narrow screen it is under **⋯**). Treat the token like a password. Then either:
   - **From GitHub.** Add the token as the repository secret `AZURE_STATIC_WEB_APPS_API_TOKEN`, and set the repository variable `PUBLISH_SITE` to `true`. Then open **Actions**, allow workflows if GitHub asks, choose **Publish** and **Run workflow**. From then on every push to `main` is tested and published.
   - **From your computer.** Put the token in the environment variable `SWA_CLI_DEPLOYMENT_TOKEN`, then run `npm run build:online` and `npm run online:publish`.
4. **Connect your computer to the site.** `npm run owner live site https://YOUR-ADDRESS`
5. **Sign in.** `npm run owner live start` shows a one-time code. Open the site, choose **I have a code** and set your password.
6. **Read the privacy page.** It speaks in your name. Change `online/pages/privacy/index.html` where it is not true for your family.
7. **Send your family archive.** `npm run online:pack -- <archive folder> --live`. Run it again after every change in the archive.

**Your own domain.** Add it under **Custom domains** in the Static Web App. Then change the app setting `SITE_ORIGIN` to the new address and repeat step 4.

Deploying the template again replaces all app settings. One-time codes are signed with the second key of the storage account, so renewing that key cancels open codes.

## Keep the archive safe

The folder on your computer is the original. Keep it outside this repository and back it up. Relatives can add pictures and corrections on the site, so bring those home before you upload:

```sh
npm run online:changes -- <archive folder> --live
npm run online:changes -- <archive folder> --live --write
npm run online:pictures -- <archive folder> --live
npm run online:pack -- <archive folder> --live
```

The first command only lists what is new.

Pictures in your archive are uploaded as they are, so a relative who may open one can also read the place and the camera details that a phone may have saved in it.

## Approving relatives

`npm run owner live list` shows who is waiting, and `npm run owner live approve 1 is <id>` approves one person and links them to their place in the tree. The site sends no mail: you get a text to send yourself. The same can be done on the **Manage access** page. `npm run owner` lists all commands.

The app setting `SITE_LANGUAGE` (`en` or `he`) chooses the language of that text. Visitors choose Hebrew or English on the site.

## Somebody who does not want to be in the tree

A relative can ask on the page `/hide/`, which the privacy page links to. They are hidden at once: the tree shows only "Private person", without a name, dates, pictures or story. The tie to parents, partners and children stays. You approve, decline with an explanation, or decide later. Until the deletion itself they can change their mind. Children under 18 are hidden too, but only when every living parent asked. A child whose age is not known stays.

You can also do it yourself: `npm run owner live hide <person>` shows what it means, and changes nothing.

**After you approve, delete the details for good.** There is no way back after the first command:

```sh
npm run online:private -- <archive folder> --live --write
npm run online:pack -- <archive folder> --live
npm run online:private -- <archive folder> --live --finish
```

Bring home changes from relatives first. Without `--write` the first command only shows who waits. It also lists text files and older copies beside the archive that still have the name. It does not touch those, and it cannot read scans or PDF files. Backups are yours to clean.

People who know the family can still work out who the private person is.

## How it works

- `online/pages` holds the login, owner, picture and suggestion pages. `web` is the family viewer, served under `/family/`.
- `online/api` is one Azure Function behind `/api`. It checks the login on every call.
- `npm run build:online` creates `dist-online/site` and `dist-online/api`, the only folders that are published.
- People, sessions and counters are in Azure Tables. The archive is in the private container `archive`.
- The free plan cannot use a managed identity for storage, so the site holds a connection string as an app setting.

**Who sees what** (`online/api/levels.ts`). The owner sees everything. A member sees the whole tree with names and years, and full details of relatives whose nearest shared ancestor is at most two generations above both, with spouses. It works both ways. Without a link to the tree a member sees names and years only.

**Pictures from relatives** (`online/pictures`, `online/pages/pictures`). A new picture is seen by its uploader and the owner only. After approval it opens to everyone with full access to somebody named on it, and a new name opens it to that family at once. Faces are framed in the browser, nobody is recognized. The API creates the table and the private container `pictures` on first use.

**Changes from relatives** (`online/changes`, `online/pages/changes`, `web/edit.tsx`). A linked member changes their own card and their parents' at once. Documented details, a parent with an own account, other relatives, new people, a second differing version and requests to hide something wait for the owner on `/changes/`. The table `changes` keeps every version, and the site puts the accepted ones over the archive before the access rules run.
