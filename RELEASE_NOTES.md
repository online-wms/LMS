# Online LMS v2.2.8 release notes

## December 29, 2026

### Import operational events without changing shift plans

Use **Import events JSON** in **Operational events** or under **Workspace backup** on the Overview page. You can use your existing LMS JSON backup even if it contains older shift plans.

- Select the JSON file and review the number of new and updated events for each site. The preview covers all sites in the file, regardless of the current filters.
- Confirm to save the events, or cancel to leave the workspace unchanged.
- Review the results in **Operational events**. Check the site, agency and shift filters if an event is hidden.

### How the import handles existing records

An event with a matching ID updates the existing entry at that site. A new ID adds an event. For entries without IDs, LMS skips exact matches. Keep the original IDs when correcting events to avoid creating duplicates.

Events missing from the file remain in LMS. Shift plans, clock reports and daily adjustments stay in place. Invalid entries stop the import before any changes are saved.

### When to use Restore JSON backup

Use **Restore JSON backup** only to replace the full workspace. If the backup conflicts with a started shift plan, LMS offers to import the events alone. Started plans remain locked.
