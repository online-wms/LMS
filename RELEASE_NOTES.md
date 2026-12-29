# Online LMS v2.2.7 release notes

## December 29, 2026 · Clock reports

### 1. Manage agencies from the dropdown

Open **Clock reports**, confirm the site and open **Agency**. The last two choices are **+ New agency** and **Delete agency**.

- To add an agency, select **+ New agency**, enter its name and choose **Save**.
- To remove an obsolete agency, select **Delete agency**, check the site and agency in the dialog, then confirm. The agency disappears from future choices at that site. Existing reports, punches and paid hours stay intact. Other sites are unaffected.
- To restore it, select **+ New agency** and enter the previous name. LMS reconnects the original reports. The audit log records removals and restorations.

With **Auto-detect agencies** enabled, an import containing both active and deleted agencies asks whether to skip the deleted agencies’ records. Cancel and restore the agency first if those hours belong in the import. If every agency in the file was deleted, LMS stops the import.

## Previous update · Planning and attendance

### 2. Updated Shift Plan template

New plans use the revised spreadsheet standard for **Putaway - DJI** of **20 pallets per hour**, up from 1.3. Previously saved plans retain their original standards.

### 3. Manage customers from the dropdown

**Add customer** and **Delete customer** appear at the bottom of the customer dropdown. Deleting a customer removes it from future choices at that site. Saved plans keep the customer details.

### 4. Add another customer row

The **+ Customer** button below the Shift Plan table still adds a row. Use it to assign work to an existing customer without creating a new customer entry.

### 5. Explain differences between planned and actual hours

In **Planning & time**, the table has more room for **Site notes** and **Admin notes** to the right of **Source**. Record the reason for the gap and any follow-up for each site, date and shift. Text wraps and the fields expand. Leave the field to save.

### 6. Reuse agency names across modules

Clock reports remembers agencies added manually or detected in imports. The same directory supplies **Shared labor pool**, **Staff turnover** and **Operational events**. Use **Refresh** to see changes saved by another user.
