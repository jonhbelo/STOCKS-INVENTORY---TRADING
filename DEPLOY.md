# Deploying RPI Inventory as an Apps Script web app

Apps Script serves the whole app. The page calls the server through `google.script.run`, so there's no separate hosting and no backend URL to paste.

## Files in the Apps Script project
| Editor file       | Paste from   | Type          |
|-------------------|--------------|---------------|
| `Code.gs`         | `Code.gs`    | Script        |
| `index`           | `index.html` | HTML (+ → HTML) |
| `appsscript.json` | `appsscript.json` | Manifest (shown after **Project Settings → Show "appsscript.json" manifest file in editor**) |

The HTML file must be named exactly **`index`**, because `doGet()` loads it by that name.

## First deployment
1. Open the Apps Script project that uses the sheet: Sheet → **Extensions → Apps Script**, or your existing project.
2. Replace the contents of `Code.gs` with this folder's `Code.gs`.
3. Click **+ → HTML** and name the file `index`. Delete its default content and paste all of `index.html`.
4. Click **Save**.
5. Click **Deploy → New deployment**, then click the gear icon and choose **Web app**.
   - **Execute as:** Me
   - **Who has access:** Anyone within riteproducts.com.ph
6. Click **Deploy** and approve the permissions it asks for (Spreadsheets, see your email address, and display web content).
7. Open the **Web app URL** that ends in `/exec`. The app opens straight away, already signed in as your company Google account.

## Updating later, keeping the same URL
Users keep one link forever. Every update goes into the **same** deployment. Never use **Deploy → New deployment** for an update, because that creates a second deployment with a different link.

### Deploy from this PC, no pasting (recommended)
The PRO folder is linked to the Apps Script project with Google's `clasp` tool (`.clasp.json` and `.claspignore`). Only `Code.gs`, `index.html` and `appsscript.json` are sent.

- **One click:** double-click **`deploy.cmd`**. It uploads the three files, creates a new version on the existing deployment, and the link stays the same.
- **Fully automatic:** double-click **`auto-deploy.cmd`** and leave its window open. Every time one of the three files is saved, it waits 15 seconds for saving to finish, then deploys. Close the window to stop.
- **First time on another PC:**
  1. Install Node.js.
  2. Run `npm install -g @google/clasp`.
  3. Run `clasp login` and sign in with the company account that owns the script.
  4. Copy the PRO folder, including `.clasp.json`.

`deploy.ps1` holds the web app's deployment ID. If you ever create a new deployment on purpose, update `$DeploymentId` there.

### Automatic redeploy inside Apps Script (set up once)
Use this when you edit code in the Apps Script editor itself. After this setup, you only save there, and the app redeploys itself to the same link. It compares the saved code with what the link runs, so it never repeats a deploy that `deploy.cmd` already made.

1. Turn on the **Apps Script API** for your account at https://script.google.com/home/usersettings.
2. In the editor, open **Project Settings** (gear icon) and tick **Show "appsscript.json" manifest file in editor**.
3. Open `appsscript.json` and replace its contents with this folder's `appsscript.json`. If your old file had a different `timeZone`, keep yours.
   - The `webapp` part keeps **Execute as: Me** and **Anyone within riteproducts.com.ph**.
   - The `oauthScopes` list lets the script save versions and update its own deployment.
4. Paste the new `Code.gs` and `index.html`, then click **Save**.
5. Choose **`deployLatest`** in the function dropdown and click **Run**. Approve the new permissions. The log ends with "Deployed version … to the same link".
6. Choose **`autoDeployOn`** and click **Run**. This starts a check every 5 minutes.

From then on:
- Paste the new files and click **Save**. Within about 10 minutes the new code is live on the same link. The script waits until the saved code has stopped changing for one check, so a half-finished paste is never deployed.
- To deploy straight away instead, run **`deployLatest`**.
- To stop automatic deploys, run **`autoDeployOff`**.
- These functions only run for the script owner. A web app user can't trigger them.

### Manual redeploy (without the setup above)
1. Paste the new `Code.gs` and `index.html`, then click **Save**.
2. Go to **Deploy → Manage deployments**. Click the pencil on your existing deployment, set **Version → New version**, then click **Deploy**.

### Pages already open
Every open page checks the server's version once a minute. When it differs, a yellow bar appears at the top: "A new version of RPI Inventory is ready", with a **Reload now** button that reopens the same link. When you release a new version, raise both version numbers: `APP_VER` near the top of `Code.gs` and `VER` in `index.html`.

(**Test deployments** gives a `/dev` URL that always runs the latest saved code. Only editors can use it.)

## Company-only access (@riteproducts.com.ph)
Two layers keep the app company-only:
1. **Deployment setting:** set **Who has access** to **Anyone within riteproducts.com.ph**. Google then blocks anyone who isn't signed in with a company Google Workspace account.
2. **Code check (`Code.gs`):** `companyOk()` reads the visitor's Google email. If it doesn't end in `@riteproducts.com.ph`, the visitor sees an "Access restricted" page, and every server call is refused.

Don't choose **Anyone** or **Anyone with Google account**. With those settings Google doesn't share the visitor's email with the script, so the code check would block everyone.

## Sign-in: company Google account, no app passwords
The app has no username/password login, sign-up, or password reset. Google identifies each user, and the server reads their email from `Session.getActiveUser()`. A web page can't fake that email.

- **Existing users:** they're matched to their row in the `accounts` tab by email, so they keep their role (admin / editor / viewer), username and history.
- **New users:** the first time someone opens the app, they're added to `accounts` as a **viewer**. An admin can promote them in **Users**.
- **Blocking someone:** set their **active** column in `accounts` to `FALSE`. They'll see "Your account is disabled." The change takes up to 2 minutes to apply.
- **Sign out / switch account:** this happens in Google, not in the app. Users switch accounts in Google, then reload the page.

### One-time cleanup of old passwords
The `accounts` tab still holds the old password salts and hashes (columns **G** and **H**). The app no longer uses them, so delete them:
1. In the Apps Script editor, choose **`wipePasswordHashes`** in the function dropdown at the top.
2. Click **Run**. The log shows how many accounts it cleared.

Run it only after the new version is deployed.

## Branches / warehouses
Each branch has its own Google Sheet with the same tabs (PRODUCTS, RR, DR, RESERVATIONS, CONSUMABLES, ASSEMBLY, TRANSFERS, PENDING APROVAL, STOCKS, OTHERS and RETURNS, which the app creates by itself):

| Branch | Google Sheet | Key in `Code.gs` |
|---|---|---|
| Manila Branch | INVENTORY SYSTEM - TRADING - MANILA BRANCH (`1l2tvgEs…`) | `manila` (HOME) |
| Cebu Branch | INVENTORY SYSTEM - TRADING - CEBU BRANCH (`1E-cTYqi…`) | `cebu` |

- **Switching branches:** use the **Branch / Warehouse** selector at the top of the sidebar. Stock, transactions, approvals and downloads all apply to the selected branch only.
- **Users are shared:** the user list is the ACCOUNTS tab in the **Manila** sheet. The Cebu sheet has no ACCOUNTS tab.
- **Branch access (two settings per user):** admins set both on the **Users** page.
  - **Can see stock in:** Manila Branch, Cebu Branch or Both branches. Stored in ACCOUNTS column **I** (`branches`), for example `manila`, `cebu` or `manila,cebu`. If it is empty, the user gets Manila only.
  - **Can edit / encode in** (editors only): No editing, Manila Branch, Cebu Branch or Both branches. Stored in ACCOUNTS column **J** (`edit_branches`), which the app adds by itself. Editing is always limited to the branches the user can see.
    - If column J is empty (accounts made before v2.3), the editor can edit wherever they can see, exactly as before.
    - In a branch where an editor cannot edit, they are read-only there (no forms, no Import or Approvals) and a note explains why. The server refuses their writes too.
    - A transfer needs edit access to **both** branches.
  - Admins always see and edit every branch. New users start as viewers with Manila access.
  - Changing someone's access takes effect straight away; the user may need to switch branch or reload to see it.
  - **A user says they have both branches but see no Branch / Warehouse dropdown:** the app only shows the dropdown when the server gives that person more than one branch, and the server decides from the ACCOUNTS row that matches the **email they sign in to Google with**. Check, in this order:
    1. Ask them to open **Settings → Your access** and read the email and branches shown. The sidebar also names the email when only one branch is assigned.
    2. On the **Users** page, find the row with exactly that email. A person who appears twice is marked **same person twice?**. Set their access on the row whose email is theirs; **Last active** shows which row is really in use.
    3. A user marked **Not set (Manila only)** has never been given a branch. Choose Manila, Cebu or Both for them.
    - Emails typed into the sheet with extra spaces or capital letters are matched anyway (v2.4). Before v2.4 such an email did not match, and the app created a second, Manila-only account for that person.
  - **Last active** comes from ACCOUNTS column **K** (`last_seen`), which the app adds by itself and updates at most every 10 minutes per user.
- **Separate catalogs:** each branch has its own products and opening stock. Cebu started with the same 711 products and an opening stock of 0. Adding a product in one branch doesn't add it to the other.
- **Transfers (v1.4):** on the **Transfers** page, pick the receiving branch, add items and press **Transfer stock**.
  - The app writes the same transfer to both sheets' **TRANSFERS** tab: an `OUT` row in the sending branch and an `IN` row with the same id in the receiving branch.
  - The sending branch's stock goes down and the receiving branch's goes up straight away. There is no separate "receive" step.
  - If the receiving branch doesn't carry a product yet, it is added to that branch's PRODUCTS with 0 opening stock.
  - Everyone can see the page. Viewers can't create transfers. Only admins can delete one, and a delete removes it from both sheets.
  - In each STOCKS tab, columns K and L hold **Transfer in** and **Transfer out**, and **Ending** (column M) includes them.
- **Voiding a DR:** open a DR on the Deliveries page and press **Void**, giving a reason.
  - Admins void it at once. An editor's void goes to **Approvals** first. Viewers can't void.
  - The DR keeps its number and shows a red **VOID** label, so it is not reported as a skipped number.
  - Its quantities go back into stock. In the DR tab, column I (`status`) says `VOID` and column J (`void_note`) records who voided it, when and why.
  - The STOCKS **DR out** column skips rows marked `VOID`.
- **Other items (v2.0):** on the **Received (RR)** page, setting **Type** to **Other** lets you receive an item that is not in the trading list.
  - The item name is free text. A name the branch has not used before is added to that branch's **OTHERS** tab (columns `code`, `by`, `ts`). It is never added to PRODUCTS, so it does not show in Stock or in the STOCKS tab.
  - The RR rows themselves are saved in the RR tab as usual, with `Other` in the `type` column.
  - Names are matched ignoring upper/lower case and extra spaces, so `floor  wax` and `Floor Wax` are one item.
  - If the name matches a trading product, the app refuses it and asks for Type Trading, so trading stock can't be counted twice.
  - The OTHERS tab is created automatically the first time an Other item is received. To create it in every branch now, choose **`setupOthers`** in the function dropdown and click **Run**.
  - CSV import works the same way: rows with Type `Other` use the Product Code column as the item name.
- **Adding another branch later:**
  1. Copy a branch sheet in Drive and empty its transaction tabs, including TRANSFERS and OTHERS.
  2. Add a line to `BRANCHES` in `Code.gs`, for example `davao: {name: 'Davao Branch', id: '<sheet id>'}`.
  3. Redeploy.

## Notes
- The old `doPost` JSON endpoint has been removed. Everything goes through `google.script.run`.
