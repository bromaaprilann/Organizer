# Product Category Organizer

A complete, self-contained tool for organizing supplier product spreadsheets into
your own product categories, with automatic classification, a review workflow,
and CSV export.

Everything runs **locally on your computer**. There are no external dependencies to
install and no accounts to create — your product and supplier data never leaves your machine.

---

## 1. What software you need to install

You only need **Node.js** (version 18 or newer). Nothing else.

1. Go to https://nodejs.org
2. Download the "LTS" version for your operating system (Windows, Mac, or Linux).
3. Run the installer and accept the defaults.
4. To confirm it worked, open:
   - **Windows**: Command Prompt (search "cmd" in the Start menu)
   - **Mac**: Terminal (search "Terminal" in Spotlight)
   and type:
   ```
   node -v
   ```
   You should see a version number like `v20.11.0`. If you see an error, restart your
   computer and try again — sometimes a restart is needed after installing Node.js.

There is nothing else to install. This app has **zero npm dependencies** — no
`npm install` step, no build tools, no database server.

---

## 2. How to download or save the project

You should have received a folder called `product-organizer`. Save it anywhere
convenient, for example your Desktop or Documents folder.

---

## 3. How to open the project folder

- **Windows**: Open File Explorer, navigate to the `product-organizer` folder, click
  in the address bar, type `cmd`, and press Enter. This opens a Command Prompt already
  inside the folder.
- **Mac**: Open Terminal, type `cd ` (with a space after it), then drag the
  `product-organizer` folder from Finder into the Terminal window, and press Enter.

---

## 4. How to install the dependencies

There's nothing to install — this app has no external packages. You can skip this step.

---

## 5. How to start the backend (and frontend — they're one and the same server)

In the terminal/command prompt window that's open inside the `product-organizer`
folder, type:

```
node server.js
```

You should see:

```
Product Category Organizer is running.
Open your browser to: http://localhost:4173
```

Leave this window open — it needs to keep running while you use the app. Closing it
stops the application.

---

## 6. How to start the frontend

Nothing extra to start — the same command in step 5 serves both the backend API and
the web interface.

---

## 7. How to open the application

Open your web browser (Chrome, Edge, Firefox, or Safari) and go to:

```
http://localhost:4173
```

You'll land on the Dashboard. Since there's no project yet, click **Create New Project**,
give it a name (e.g. "My Supplier Catalog"), and you're ready to go.

---

## 8. How to upload a CSV file

1. Click **Upload Products** in the left sidebar.
2. Under "Select Categories," click the categories relevant to this batch of products
   (e.g. Dog Products, Kitchen Supplies). You can select as many as you like. Anything
   that doesn't match a selected category will be marked **Out of Scope**.
3. Click **Save Category Selection**.
4. Drag your CSV file(s) onto the upload area, or click it to browse for a file.
   You can select multiple files at once.
5. For each file, you'll see a column-mapping screen. The system tries to guess which
   column is your SKU, Product Name, Description, etc. — just confirm or correct it,
   choose how you'd like duplicate rows handled, and click **Import This File**.
6. Repeat for each file in your upload, then you'll be taken to the Review page.

A sample file is included at `sample-data/sample-products.csv` if you'd like to try
the system before uploading your own data. It includes a missing SKU, a duplicate SKU,
a product that's genuinely out of scope for some category choices, and several
correctly-matching products across multiple categories, so you can see how the
system handles each case.

---

## 9. How to review the product categories

1. Click **Review Products** in the sidebar.
2. Use the search box, status filter, and quick filters (Missing SKUs, Duplicates) to
   narrow down the list.
3. Click **View** on any row to see the full classification explanation, matched
   keywords, and product image.
4. Click **Edit** to correct the recommended category — your correction is
   automatically remembered and used to improve future classifications of similar
   products (see the **Classification Rules** page to review everything the system
   has learned).
5. Select multiple rows with the checkboxes to use bulk actions: Approve, Needs
   Review, Out of Scope, Unassigned, Reclassify, or Delete.

If you can't find the right category anywhere, go to **Categories** in the sidebar
and click **+ Create New Category** — you can add keywords, synonyms, and negative
keywords right there, and it becomes available for future uploads immediately.

---

## 10. How to download the completed spreadsheet

1. Click **Export** in the sidebar.
2. Choose which set of products you want (All Results, Approved only, Needs Review
   only, etc.).
3. Choose "Simple export" for just SKU / Product Name / Category Path, or leave it
   unchecked to include all your original columns plus the classification details.
4. Click **Download CSV** — it will download through your browser like any other file.

---

## Folder structure

```
product-organizer/
  server.js                 Main server (start this)
  lib/
    classifier.js            Core classification engine
    defaultCategories.js     The 17 built-in categories + subcategories + keywords
    categoryUtils.js          Category CRUD, duplicate detection, CSV import/export
    columnDetector.js         Guesses spreadsheet column mapping
    csv.js                    CSV parsing/writing
    similarity.js             Text similarity helpers (duplicate names, fuzzy learning)
    store.js                  Local JSON-file storage (acts as the database)
  routes/
    api.js                    All API endpoints
  public/
    index.html, styles.css, app.js     The web interface
  data/                        Created automatically on first run — this is where
                                your projects, categories, and learned rules are saved.
                                Safe to back up; delete it to start completely fresh.
  sample-data/
    sample-products.csv        A ready-to-use test file
```

Your data lives entirely in the `data/` folder as plain JSON files. To move the app to
another computer with all your work intact, copy the whole `product-organizer` folder,
`data/` included.

---

## Sharing this via GitHub

If you push this to GitHub so a colleague can use it too:

- A `.gitignore` is already included that excludes the `data/` folder — this keeps
  your own uploaded products, categories, and learned corrections private, and gives
  your colleague a clean slate when they run it. Each person who runs the app builds
  up their own local `data/` folder automatically the first time they start the server.
- If you *want* to share your category structure or learned rules with your
  colleague (but not your uploaded products), use **Categories → Export Categories**
  and **Classification Rules → Export Rules** to download those separately, and send
  those files along — your colleague can import them from the same pages.

Basic commands to publish it (run from inside the `product-organizer` folder):

```
git init
git add .
git commit -m "Initial commit"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/YOUR-REPO-NAME.git
git push -u origin main
```

Your colleague then just needs to:

```
git clone https://github.com/YOUR-USERNAME/YOUR-REPO-NAME.git
cd YOUR-REPO-NAME
node server.js
```

and open `http://localhost:4173` — no `npm install` needed, same as for you.

---

## Troubleshooting

**"node: command not found" / "'node' is not recognized"**
Node.js isn't installed, or your terminal needs to be restarted after installing it.
Reinstall from https://nodejs.org and restart your computer.

**"Error: listen EADDRINUSE: address already in use :::4173"**
Another copy of the server is already running (maybe from a previous session you
forgot to close). Close that terminal window, or run
`node server.js` again after a few seconds — it will pick up where it left off since
all data is saved to disk.

**The page loads but looks broken / styles are missing**
Make sure you're visiting `http://localhost:4173` (not opening `index.html` directly
as a file) — the app needs the server running to load data.

**My upload seems slow with a very large file**
The classifier processes rows in a single pass; very large files (tens of thousands
of rows) may take a little longer, but the browser will remain responsive during the
column-mapping step. If a file consistently fails to import, try splitting it into
smaller batches.

**I want to start over completely**
Go to **Settings → Data Privacy** in the app, or simply stop the server and delete
the `data` folder — the app will recreate a fresh, empty one next time it starts.

**A category recommendation seems wrong**
Click **Edit** on that product in the Review page and choose the correct category —
this both fixes that product and teaches the system for next time. For a systematic
fix (e.g. an entire keyword is misleading), go to **Categories**, edit the category,
and adjust its positive/negative keyword lists directly.

---

## A note on how classification works

This system uses a transparent, rule-based classifier — not a black-box AI model. It
scores every product against your selected categories using weighted keyword,
synonym, and negative-keyword matching across the product name, description,
supplier category, tags, and other fields, then explains exactly which words
mattered. Product images are checked only for whether the URL is reachable (shown
as "Image unavailable" if not); they are not visually analyzed, since doing so would
mean sending your product images to an external AI service, which conflicts with
keeping everything processed locally. If you'd like to extend the system with an
external AI or image-recognition service later, `lib/classifier.js` is the single
place that decision is made, and it's built to be extended without touching the rest
of the app.
