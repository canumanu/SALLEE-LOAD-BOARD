# Built Loads — setup (one time, ~5 minutes)

"Build a Load" loads are saved to a SharePoint list called **Built Loads** on the
**Sallee Dispatch Board** site (the same site as the Load Orders, Drivers and Jobs
lists), so everyone signed in sees the same loads and they can be linked to
Dispatch Board job cards.

Until this list exists the board keeps working exactly as before: loads are
saved in the browser only, and Build a Load says so.

## 1. Create the list from the Excel template

1. Go to https://salleehorsevans.sharepoint.com/sites/SALLEEDISPATCHBOARD
2. **+ New → List → From Excel**.
3. Upload `setup/Built_Loads_list_template.xlsx` (from this repo).
4. Name the list exactly **Built Loads** (capital B and L, one space).
5. Keep every column. Check the types SharePoint picked:
   - **Capacity** and **Stalls** → Number
   - **Horses** and **OrderIds** → Multiple lines of text
   - everything else → Single line of text
   (If TripDate shows up as a Date column, change it to Single line of text.)
6. Create the list, then **delete the SAMPLE row**.

The board finds the columns by their names, so their order doesn't matter, but
the names must stay exactly: LoadName, Origin, Destination, Driver, DriverId,
TripDate, Capacity, Stalls, Horses, OrderIds, JobRef, Status.

## 2. Permissions

The new list starts with the site's permissions (Members = Read), so only site
Owners could save loads. To let the same people who enter Load Orders also build
loads: open the list → ⚙ → **List settings → Permissions for this list → Stop
inheriting permissions**, then give those people **Contribute** — the same way
the Load Orders list is set up.

Linking a load to a job card writes to the Dispatch Board's **Jobs** list, so
only people with edit access to the Dispatch Board can link (others get a clear
"you don't have edit access" message; the load itself still saves).

## 3. Move existing loads

Open the Load Board signed in. Any loads that were built before the list existed
show a **"saved only in this browser"** banner with a **Move to shared list**
button — click it once on each computer that has some.

## How linking works

- When a load is saved with a **driver** (picked from the Dispatch Board's
  driver list) and a **trip date**, the board offers to link it:
  - **Link to this job card** — that driver's existing card that day gets the
    reference `Load <id>: <load name>`.
  - **Create a new job card** — a card on that day, lane as the route, horses in
    the notes, already linked.
- The 🔗 button on any shared load row does the same later.
- On the Dispatch Board the card shows a 🚚 badge; clicking it shows the lane,
  date, driver, stalls and horses. The trip sheet prints the horses. The job
  window's **Browse** lists that day's built loads above the orders.
