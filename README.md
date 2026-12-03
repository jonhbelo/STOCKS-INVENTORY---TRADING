# RPI Inventory System — Trading

A web-based stock inventory system for **Rite Products, Inc.** trading warehouses. It runs as a **Google Apps Script web app** and uses **Google Sheets** as its database, with one sheet per branch.

**Version:** 2.4 · **Branches:** Manila, Cebu

## Features

- **Stock overview:** live ending balance per product, calculated as opening stock + received − delivered − reserved − consumed ± assembled/disassembled + transferred in − transferred out. It also shows low-stock, out-of-stock and negative-stock alerts, brand filter and search, and a CSV download.
- **Transactions:**
  - Received (RR), with **Type: Trading** (products from the trading list) or **Type: Other** (any item, see below)
  - Deliveries (DR)
  - Reservations and borrowings, switched with the **Mode** buttons: a reservation has a date and a client name; a borrowing also has a Borrowing Slip and a **Borrowed By** name
  - Consumables (by project / JO)
  - Assembled / Disassembled items
- **Color code (Belimo):** when an RR line's item is a Belimo brand product, an optional **Color code** box appears on that line. It is saved with the RR and shown in its details.
- **Items not in the list:** pressing Save on an RR with an item that is not listed opens a pop-up for **Brand, Item code, Unit and Quantity**. With Type Trading the item is added to the trading list (opening stock 0) and saved with the RR; with Type Other it is saved in the OTHERS sheet only.
- **Borrowing:** in Borrowing mode the form also asks for **Purpose of Borrowing**. **↩ Return** (below Delete in the record's details) opens a pop-up for **Date of Return** and **Return Slip**; the returned quantities go back into stock, and each return is logged in the **RETURNS** sheet and in a *Returned items* table. Editors' returns need admin approval.
- **Other items (RR Type = Other):** items that are not in the trading list can be received without adding them to it. Type the item name freely; new names are saved in the branch's **OTHERS** sheet and offered in the item search next time. They never appear in Stock or in the `STOCKS` tab. An Other item whose name matches a trading product is refused, so use Type Trading for those.
- **Transfers between branches:** send stock from Manila to Cebu or back. The **Transfers** tab shows what each branch sent out and what it received. Every role can see it; editors and admins can create transfers, and only admins can delete them.
- **Multi-branch:** a **Branch / Warehouse** switcher. Each branch keeps its own catalog, stock and transactions in its own Google Sheet.
- **Roles:**
  - **Admin:** full access and user management.
  - **Editor:** can encode transactions in the branches they were given **edit access** to; edits, deletions and returns need admin approval. In a branch they can see but not edit, an editor is read-only.
  - **Viewer:** read-only.
- **Approvals:** a queue where admins review edits and deletions made by editors.
- **Per-user branch access (two separate settings):** on the **Users** page an admin sets **Can see stock in** (Manila, Cebu or both) and **Can edit / encode in** (no editing, Manila, Cebu or both) for each editor. Editing is always limited to the branches the user can see.
- **CSV import:** templates for bulk-loading products and transactions.
- **Light and dark theme, phone-friendly layout,** and an auto-refresh every 30 seconds.

## Sign-in and security

- **No passwords:** users are identified by their **company Google account**, read on the server from `Session.getActiveUser()`.
- **Company accounts only:**
  - The deployment is limited to **Anyone within riteproducts.com.ph**.
  - The server also refuses any account outside the company domain.
- **New users** are added automatically as **viewers** on their first visit, with Manila access only until an admin sets their branches.
- **Your access:** every user can see the exact email they are signed in with, their role and their branches under **Settings → Your access**. The sidebar also says so for anyone who has only one branch.
- **Blocking a user:** set their `active` cell to `FALSE` in the ACCOUNTS tab.

## Files

| File | Purpose |
|---|---|
| `Code.gs` | Apps Script server: serves the page, checks access, and reads/writes the branch sheets |
| `index.html` | The whole web app (HTML, CSS and JavaScript in one file), loaded by `doGet()` |
| `appsscript.json` | Apps Script manifest: web app settings and the permissions used for automatic redeploy |
| `DEPLOY.md` | Step-by-step deployment and maintenance guide |

## Google Sheets layout

Each branch spreadsheet has these tabs:

| Tab | Contents |
|---|---|
| `PRODUCTS` | brand, code, unit, opening stock, low-stock alert |
| `RR` / `DR` / `RESERVATIONS` / `CONSUMABLES` | transaction lines (one row per item) |
| `ASSEMBLY` | assembled / disassembled ledger (item and component rows) |
| `RETURNS` | log of returned borrowings: borrowing id and slip, borrowed by, purpose, item, quantity, date of return, return slip. Created automatically on the first return |
| `OTHERS` | items received under RR Type **Other**: code (item name), by, ts. Created automatically on first use, one list per branch |
| `TRANSFERS` | branch-to-branch transfers: an `OUT` row in the sending branch and a matching `IN` row in the receiving branch |
| `PENDING APROVAL` | editor change requests awaiting admin approval |
| `STOCKS` | formula view of the stock balance (read-only) |
| `ACCOUNTS` | user list: **Manila sheet only**, shared by all branches |

Branch sheet IDs are set in the `BRANCHES` object at the top of `Code.gs`.

## Quick deploy

1. In Google Apps Script, paste `Code.gs` into the project's `Code.gs` file.
2. Create an HTML file named **`index`** and paste `index.html` into it.
3. Click **Deploy → New deployment → Web app**.
   - **Execute as:** Me
   - **Who has access:** Anyone within riteproducts.com.ph
4. Open the `/exec` URL.

To update later, use **Manage deployments → Edit → New version**, so the URL stays the same.

See [DEPLOY.md](DEPLOY.md) for full details, including adding a new branch.
