# Slice 3 brief: lists

Applies the approved direction C (design.md, "Overhaul direction") to the lists of Releases, Distro & merch, Artists, News, Shows, Navigation, Social links and the Images library. The slice 1 shell and the slice 2 record page are fixed and reused: a list row opens the record page. Dark only.

## Jobs this slice serves

From [jobs.md](jobs.md): finding an entry for jobs 5, 8, 17 and 18; the list entry points of jobs 1 to 4 (Add); 15 (Navigation and Social links order); 16 (Manage images). Target: a member finds an entry and sees what needs them without opening it, and no count on a list lies.

## Screens and information

Every row of these `ledger.csv` screens maps to a control or display: `releases-list`, `distro-list`, `artists-list`, `news-list`, `shows-list`, `navigation-list`, `socials-list`, `images-library`. "Return to draft (phone)" maps to the record page's Back behaviour if the list and editor no longer share a screen; say so in the preview notes.

## Layout (one list pattern for seven collections)

- **Title row:** list name, then one quiet line with the true total ("135 releases") when known; never the page size. Primary action on the right: Add release / Add distro and Add merch / Add artist / Add news / Add show / Add social link (Navigation has no Add today; keep it that way).
- **Toolbar:** search (filters after 300 ms), a **Status** filter with one count per Step 0 website state (All, Unpublished changes, Draft, Check needed, Updating website…, On the website; hide states with zero), Sort (Title A–Z, Recently edited), and per collection: Distro & merch area (All, Distro, Merch) and Format. Reset filters appears only when a filter is set.
- **Table (data-table, shadcn `table`):** whole row is a link to the record page. Columns:
  - Releases: thumbnail + title, artist, selling summary (item type · price · For sale online N, or "Not for sale"), Status.
  - Distro & merch: thumbnail + title, artist or label, format, selling summary, Status.
  - Artists, News, Shows: thumbnail + title, one useful secondary column (Artists: genre or "Active"; News: date; Shows: date and city, whatever today's read provides), Status.
  - Status shows one Step 0 word; Check needed is the only coloured word.
- **Paging:** honest position ("1–25 of 135", or "1–25" with Next when the total is unknown); Previous / Next / First page keep their behaviour. Empty, no-results and read-failed states each say one sentence with one action (Add, Reset filters, Retry).
- **Navigation and Social links:** the same table, ordered by position, with a drag handle and keyboard Move up / Move down per row. One order change saves the new order once and shows one line: "Order saved. Publish from Review changes." Social links keeps Add social link.
- **Images:** a grid (default) or table of thumbnail, filename and dimensions; search by filename; an Upload drop zone that accepts JPG, PNG and WebP up to 20 MB with per-file progress and Retry failed uploads; a tile opens the image details sheet unchanged.
- **Phone (390 px):** table rows collapse into two-line rows (title + Status, then secondary text); the toolbar folds into search plus one Filters sheet.

## Closed states

- `ListRead`: loading | ready(page) | empty | no-results | failed (Retry). No separate loading and error flags.
- `StatusFilter`: one Step 0 state or All, from the URL.
- `OrderEdit` for Navigation and Social links: idle | saving | saved | failed (Retry). No two moves at once.
- `UploadItem` per file: queued | uploading(progress) | done | failed (Retry).

## States to render (stamp `S3 · r1 · C · <state> · <width> · fixture`)

1. `releases` 1440: 25 rows, mixed states, one Check needed, Status counts.
2. `releases-filtered` 1440: Status = Unpublished changes, with Reset filters.
3. `distro` 1440: area and format filters, selling summaries, one "Not for sale".
4. `artists` 1440; 5. `news` 1440; 6. `shows` 1440.
5. `navigation` 1440: order handles, one row mid-move with "Order saved" line.
6. `socials` 1440.
7. `images` 1440: grid with one upload in progress and one failed upload.
8. `empty` and `no-results` 1440 (News); `failed` 1440 (Releases, Retry).
9. `releases` at 1280 and 390; `images` at 390.

## Constraints and data

- Same fields and jobs as today. The current read gives 25 items per page with a cursor and no total and no per-state counts. The preview shows the target (total and Status counts) and lists exactly which datum no current read provides; the owner decides at design approval whether Codex adds a bounded counts read (non-UI contract) before the build.
- Navigation and Social links order today writes one PUT per moved link. Saving the order once may need a backend batch write; the preview notes it as a contract question, not a UI promise.
- Reuse the real Staff tokens, `components/ui` primitives, the slice 1 shell and the slice 2 Step 0 words. Website route budgets have almost no HTML headroom (about 65 bytes): the build keeps server-rendered list text out of the HTML and loads filters and the upload panel on demand.
- Pragmatic tests only for non-trivial logic (Status counts mapping, order moves, paging text).
