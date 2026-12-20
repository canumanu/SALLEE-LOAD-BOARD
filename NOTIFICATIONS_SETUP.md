# New-order email alerts — setup (one time, ~5 minutes)

Every 5 minutes the "Sync orders from SharePoint" job already reads every open
order (the ORDERS_LIST_2026 spreadsheet **and** "+ New Order"). It now also
publishes the **new** ones to a small feed:

    https://canumanu.github.io/SALLEE-LOAD-BOARD/data/new-orders.xml

A Power Automate flow watches that feed and emails each new order. Everything
used is free with Microsoft 365 (standard connectors only — no premium).

What counts as "new":
- An order that wasn't open on the board before (from either place).
- Editing an existing spreadsheet order (stalls, lane, destination…) is **not**
  announced again — it's recognized by date taken / taken by / requested by /
  trainer / farm.
- Blank spreadsheet rows are ignored.
- The very first run after this upload only records the orders that are already
  open, so nobody gets a flood of emails.

Privacy: the feed only carries what the board's public order file already
shows, and an announcement drops out of the feed after 14 days. The state file
`data/order_alerts.json` stores only scrambled fingerprints — no names.

## Create the flow

1. Go to https://make.powerautomate.com and sign in.
2. **+ Create → Automated cloud flow**.
3. Name it `Load Board – new order emails`.
4. Trigger: search **RSS** and pick **When a feed item is published**. Click **Create**.
5. In the trigger, **The RSS feed URL**:
   `https://canumanu.github.io/SALLEE-LOAD-BOARD/data/new-orders.xml`
   (leave "Chosen property will be used to determine which items are new" as **PublishDate**).
6. **+ New step** → search **Send an email (V2)** (Office 365 Outlook).
   - **To**: everyone who should know (separate addresses with `;`), or a group/distribution list.
   - **Subject**: pick **Feed title** from the dynamic content.
   - **Body**: click the `</>` (code view) button, then pick **Feed summary** from the dynamic content.
     (The summary is a small table: from, to, requested dates, horses, stalls, requested by, taken by, notes,
     plus an "Open the Load Board" link.)
   - Optional: **Show advanced options → Importance: High**.
7. **Save**.

To send from a shared mailbox (e.g. dispatch@) instead of your own, use
**Send an email from a shared mailbox (V2)** in step 6.

## Test it

Add a test order (e.g. **+ New Order** on the board, requested by `TEST`).
Within about 10 minutes (5-minute sync + the RSS check) the email arrives.
Then cancel the test order on the board.

## If no email comes

- In GitHub: **Actions → Sync orders from SharePoint → latest run** — the log
  says `Alerts: N new order(s) added to the feed.` (or the first-run message).
- Open the feed URL above in a browser — new orders show as `<item>` entries.
- In Power Automate: open the flow → **Run history**.
