# Online LMS v2.2.9 release notes

## December 29, 2026

### Back up operational events

Open **Operational events** and select **Export events JSON** next to **Import events JSON**. The dated file contains saved events from all three sites, even when filters are active. Save any edits before exporting.

The file includes event IDs and creation times. It excludes shift plans, clock reports and other workspace data. Store it securely because event details may include employee names.

### Restore operational events

- Choose **Import events JSON** and select the saved file.
- Review the number of new and updated events for each site.
- Confirm to apply the changes, or cancel to keep the current records.

Matching IDs update existing events. Missing events are added. Events already in LMS that are absent from the backup stay in place. Restoring events leaves shift plans and clock reports unchanged.

### Choose the right download

Use **Download filtered events** for an Excel report of the selected view. Use **Overview** for full workspace backups. Both event JSON controls are now under **Operational events**.
