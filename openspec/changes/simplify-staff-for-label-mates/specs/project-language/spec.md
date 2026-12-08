## MODIFIED Requirements

### Requirement: Staff language describes label work

Staff navigation and routine instructions SHALL use Artist, Release, Distro, Merch, Website, Images, Stock and Orders as defined in `UBIQUITOUS_LANGUAGE.md`. Internal CMS and payment identities SHALL remain unchanged and appear only where needed for reconciliation. Staff SHALL give each stock quantity, save state and website state exactly one name, and SHALL treat the shop as part of the website.

#### Scenario: A member edits an already published release

- **WHEN** the member changes its editorial text
- **THEN** the workspace distinguishes Saved from Unpublished changes
- **AND** On the website describes only the accepted public revision
- **AND** its actual format names the sellable option.

#### Scenario: Stock quantities are named

- **WHEN** Staff shows the stock of one format
- **THEN** On hand names the copies physically in the office, including paid copies not yet sent
- **AND** Sold, not sent names copies in paid orders still to send, For sale names copies people can still buy, For sale online names the part of For sale the website may sell, and In checkouts names copies held by open website checkouts
- **AND** no Staff screen uses We have, Allocated online, Available online, Available to buy online or Online for these quantities.

#### Scenario: A publication result is uncertain

- **WHEN** Staff cannot tell whether a publication finished
- **THEN** the entry shows Check needed with one Check again action
- **AND** it does not show Update not confirmed or Publication interrupted.

#### Scenario: A sellable item is published

- **WHEN** text, photos and price of a sellable item go live
- **THEN** Staff shows one website state for them
- **AND** it does not show a separate shop or shop checkout state.

#### Scenario: A new entry has no edits

- **WHEN** a member opens a new, empty entry
- **THEN** Staff shows no saved state and offers no publication.

Use **Count stock**, **Counting progress**, and **Finish counting** in staff instructions. Use **copies** for music and **units** for merchandise. Verbs have one meaning: Save keeps private changes, Publish puts saved changes on the website, Discard throws away changes and keeps the entry, Move to trash removes an entry. **Review website changes** discovers saved drafts and lets members publish one or several explicitly selected entries; it is not a price or stock operation.
