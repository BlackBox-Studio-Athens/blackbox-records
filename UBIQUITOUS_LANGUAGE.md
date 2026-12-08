# Staff language

Use label members' words in the workspace. Internal service names remain precise and do not become ordinary UI instructions.

| Term                         | Meaning                                                                                  |
| ---------------------------- | ---------------------------------------------------------------------------------------- |
| Artist                       | Band or performer                                                                        |
| Release                      | A BlackBox musical release; may be website-only                                          |
| Distro                       | Music distributed for another label                                                      |
| Merch                        | Clothing or other merchandise                                                            |
| Format / option              | A sellable version, named concretely, such as Black vinyl LP                             |
| On hand                      | Copies physically in the office, including paid copies not yet sent; use units for merch |
| Sold, not sent               | Copies in paid orders that still need sending                                            |
| For sale                     | Copies people can still buy, anywhere                                                    |
| For sale online              | The part of For sale that the website may sell                                           |
| In checkouts                 | Copies held by open website checkouts                                                    |
| Draft                        | Never-published editorial work                                                           |
| Saved                        | Private changes are kept; nothing changed on the website                                 |
| Unpublished changes          | Saved private changes to a previously published entry                                    |
| On the website               | This entry's verified accepted revision, including its price                             |
| Updating website…            | A publication operation is running                                                       |
| Check needed                 | The result is uncertain; Check again before retrying                                     |
| Confirmation email delivered | Email delivery only; says nothing about parcel dispatch                                  |

On hand = For sale + Sold, not sent. For sale online is never more than For sale. Do not use We have, Allocated online, Available online, Available to buy online or Online for stock quantities, and do not use Update not confirmed or Publication interrupted for an uncertain publication.

The shop is part of the website: one website state covers text, photos and price. Verbs have one meaning: **Save** keeps private changes, **Publish** puts saved changes on the website, **Discard** throws away changes and keeps the entry, **Move to trash** removes an entry. Do not use Delete.

Avoid records, collections, revisions, staging, and Checkout Sessions in routine instructions. Technical reconciliation identifiers remain available in secondary details. Saving a draft, publishing website changes, setting a price and recording stock are distinct effects. Sold out is valid catalog availability, not an error.

Use **Count stock**, **Counting progress**, and **Finish counting** in staff instructions. Use **copies** for music and **units** for merchandise. **Review website changes** discovers saved drafts and lets members publish one or several explicitly selected entries; it is not a price or stock operation.

## Physical-edition tracklists

| Term                     | Definition                                                                          | Aliases to avoid              |
| ------------------------ | ----------------------------------------------------------------------------------- | ----------------------------- |
| **Tracklist** (new)      | Ordered editorial tracks for the physical format of one catalogue entry.            | Song database, playback queue |
| **Track** (new)          | A title and optional known duration at a position within a Side or Disc.            | Recording, Store Item         |
| **Side** (new)           | A letter-labelled playable face of a vinyl record or cassette.                      | Disc, medium                  |
| **Disc** (new)           | One CD within a CD edition, ordered within its Tracklist.                           | Side                          |
| **Track position** (new) | A display label derived from side/disc and authored track order, such as A1 or 2-3. | Track ID                      |
| **Track duration** (new) | An optional known playing time written as minutes and seconds.                      | Estimated runtime             |

### Relationships

- A **Tracklist** has one physical format and ordered **Sides** or **Discs**; each contains ordered **Tracks**.
- These are embedded editorial values without independent identity or commerce authority.
- The Store Item shows only a matching **Tracklist** with at least one **Track**.

### Example dialogue

> Editor: “This vinyl has two Sides, A and B.”
> Developer: “Add Tracks under each Side; their Track positions become A1, A2, B1.”
> Editor: “The CD order differs.”
> Developer: “Its Tracklist belongs to that CD edition; we do not reuse the vinyl side assignment.”

### Flagged ambiguities

A BlackBox **Release** can list several editorial formats, but its Store Item currently sells one selected physical option. A **Tracklist** describes that option's format. A **Track** is not an independently managed Recording or playable embed. A **Side** is not a separate physical disc. Terminology informed by [Discogs](https://support.discogs.com/hc/en-us/articles/360005055373-Database-Guidelines-12-Tracklisting) and [MusicBrainz](https://musicbrainz.org/doc/Medium).

## Pre-orders

| Term                     | Definition                                                                                                                                                            | Aliases to avoid                                |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| **Pre-order** (new)      | A Store Item variant sold before its copies arrive. It is a flag on that variant's stock; the expected copies are recorded as stock, and payment is in full at order. | Backorder, reservation, deposit, presale        |
| **Ship Estimate** (new)  | The month (optionally early, mid or late) or exact date when the physical copies are expected to ship. It stays with stock and is not the release date.               | Delivery date, release date, dispatch guarantee |
| **Awaiting Stock** (new) | A derived state of a paid order that contains a line from an open pre-order. It is not an order status and replaces no paid, fulfilment or notification state.        | Backordered, on hold status                     |

### Relationships

- A variant has at most one open pre-order at a time; ending it and starting another begins a new cycle.
- A month estimate keeps the pre-order open until staff end it; an exact date ends it on that day.
- An order is awaiting stock only while the cycle recorded on one of its lines is still open.
