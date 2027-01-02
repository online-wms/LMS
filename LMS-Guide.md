# LMS v2.2.14 for Windows

Attendance works offline. Export a JSON backup from Overview before upgrading. The Windows build uses the same local data folder as Staffing Agency Evaluation. Keep backups and timesheets private.

## Desktop controls

Use Ctrl + plus or Ctrl + equals to zoom in, Ctrl + minus to zoom out and Ctrl + 0 to restore 100%. The installer creates no Start menu or desktop shortcut. Open LMS.exe in the installation folder.

## Create a shift plan

1. Open **Shift Plan**. Choose the warehouse, date and Day, Swing or Night shift. Choose **Other shift** to name a different shift. Each site, date and shift combination has its own plan. Enter a start time using the device clock. Check the device time zone before planning. Use **Saved plans** to reopen an existing plan for this site.
2. Enter volume and actual hours in white cells. Press Enter to move down or Shift+Enter to move up. You can also choose **Enter values**, select a process and use **Apply** or **Apply & next**. This updates the draft. Choose **Save plan** to keep the changes. Use **+ Customer** and **+ Special task** to add rows. Choose a customer by code and bilingual name or select a training type. Enter a unit and positive UPH for custom work. Use **+ Training** for each additional session. In **Security**, enter guard count as volume and choose **+ Guard** for each name and start time. Scroll right for site and admin notes.
3. Choose **Unlock standards** and enter the supervisor PIN to change standard process details, units or rates for this plan. Save or switch views to relock. Calculated fields stay read-only. Security details and guard assignments also use grey. Guard names and start times remain editable while the shift is open.
4. Check hours (volume ÷ UPH), gap (planned minus actual) and required headcount (planned hours ÷ 8 × 1.2, rounded to the nearest person). Assigned headcount counts each name once per shift across all tasks. Reports use assigned headcount when names are present and required headcount otherwise. Enter shift and associate starts in 24-hour time, such as 14:30 or 1430. A blank actual counts as zero. Empty rows contribute nothing.
5. In the yellow **Associates** column, choose **+ Associate** for each person on a process or sub-process. Enter a name or SoS before adding another associate. Returning to a draft clears unused blank entries. Scroll or type to search. Use End to reach the last name and Enter to select. Pick a suggested name or type one and enter an individual **SoS**. EoS fills automatically after a matching clock report is imported. Use × to remove a person. Scroll right to see both columns. Excel columns K and L show one row per person and share the task totals.

6. Choose **Save plan** before the start time. The plan is stored in a local SQLite database on Windows. It locks for everyone, including supervisors, when the shift begins. Select **Open next available date** to start a new plan for the same shift. Overview and Planning & time use saved planned hours and headcount. Their paid-time variance uses actual minus planned. Plan-level actuals are for process tracking and do not change payroll.

7. Choose **Export Excel** to download the selected saved plan with formulas and notes. The export remains available after the shift starts. Editing a downloaded copy does not update LMS.

Use **Overview → Device backup** for export or restore. The backup includes saved plans. Restoring a backup that changes or omits an existing started plan is blocked.

## Prepare a weekly timesheet

1. Open **Clock reports** and select CAL01, VAN01 or VAN02. Clock report PIN checks are temporarily disabled. Anyone with access to LMS can adjust shifts and approve exceptions. Existing PIN settings remain stored for later reactivation.
2. Choose Speedy, Maverick or DC, or use **New agency** for this site. Upload the clock machine's **Standard Report**. Choose one or more daily, multi-day or weekly files in any order. LMS combines punches by agency, clock ID and date across weeks. Blank cells preserve saved punches. If punches differ, confirm to use the last file with punches for that entry or cancel the batch. Check affected shifts again after changes. Manual corrections remain in effect.
3. Check **Clock department**. A matching agency name preselects associates. For the supplied CAL01 file choose **Company** and select only the agency's associates. The clock file cannot identify their agencies or full names. Use **Edit name / position** when necessary. The position starts as GL.
4. Select a Monday. December 1, 2026 falls in the week starting November 30. December 7–13 is the only complete week in the supplied report. Dates outside the imported range remain empty. Associate selection applies to the report across weeks.
5. Check overnight shifts marked +1. A supervisor can use **Review** to change any punch, including the first. Enter chronological pairs such as `17:03 01:40 02:08 06:41`. Two confirmed punches mean zero break. Clear the field to exclude a day. The reason is optional. Saving a correction clears the day's exception. Check the next day's punches after adjusting an overnight shift. Shifts over 16 hours need separate verification.
6. For a waiver choose **Approve exception** on the specific day. Enter the manager or supervisor's name. **Revoke** restores the rule. LMS records who approved the current exception and when in Vancouver time.
7. When any selected shifts need review, choose **Export Draft Timesheet**. The draft includes every selected associate. Unresolved days show Review in Paid Hours and their dates and punches in Other Information. Totals omit those shifts. Resolve them before payroll. Once the selection has no unresolved shifts, choose **Export Final Timesheet**. Check the workbook before payroll. The report retains the template's Monday–Sunday columns, daily and weekly formulas, offloading section and YES/NO dropdowns. Complete DOUBLE CHECK and APPROVAL separately. An individual punch waiver does not approve the entire week.

The Flow-X test account is excluded from agency lists, attendance, labor totals, events and exports. Historical backups retain the original records.

## Actual hours by process

Upload the clock report, then reopen the saved Shift Plan. Green Actual cells use worked time from the first clock-in through the last clock-out minus breaks. Paid start overrides do not change process hours. Corrections refresh the displayed hours, gap and Excel export without rewriting the locked plan. Manual values remain available where there is no match.

For an associate with the same SoS on several distinct processes or sub-processes, LMS divides the time equally before rounding. A repeated entry on the same task counts once. Amber marks rows with missing or unverified hours. Only verified time contributes to those totals. Resolve flagged punches in Clock reports.

## Shift estimates and pay

LMS matches saved assignments by site, shift date and name, ignoring capitalization and extra spaces. Use the same name in the plan and on the clock. A confirmed scheduled start in Review takes priority over the assigned SoS. Paid SoS remains separate. The clock report lists the number of planned, confirmed, estimated and conflicting starts for selected shifts.

Check duplicate names or conflicting SoS values in Review. Verify the correct person and enter the scheduled start if needed. An unresolved identity leaves EoS marked for review. The last paired punch appears in Shift Plan and Excel column M. A +1 indicates a next-day finish. Check two-punch shifts before final export. Corrections refresh the displayed time without editing locked assignments.

Without a matching plan, LMS uses the first punch after grouping overnight records. With standard settings, day starts are estimated from 08:00, 08:30 or 09:00, swing from 16:00 or 17:00, and night from 18:00, 19:00, 19:30 or 20:00. Day runs from 04:00 to 14:29 for classification, swing from 14:30 to 17:29, and night otherwise. The closest listed start wins, with ties going to the earlier time. For example, 08:59 suggests 09:00 but could be late for an 08:30 shift. Check estimated starts against the roster before payroll.

Use **Review** to specify the shift and scheduled start for one date. To adjust paid time for this shift only, enter a **Paid SoS override**. Clear the override to restore automatic calculation. The original punches and attendance category are preserved. Record missing punches explicitly after entering verified times. Only mark **No call / no show** after confirming an absence. Blank dates alone carry no penalty.

| Category | Event | Initial calculation or suggested action |
|---|---|---|
| A | 1–14 minutes late | Warning letter |
| B | 15–29 minutes late or confirmed missing punch | Warning letter |
| C | 30–59 minutes late | Warning letter |
| D | At least 60 minutes late | First warning letter. Review three-day suspension |
| E | Confirmed no call / no show | Final warning letter. Review one-week suspension |
| F | Repeated violations | Review termination recommendation |

LMS preserves early clock-ins. Each original category has its own calendar-month count. A and B each progress to D, E, F. C progresses to E, F. D and E each progress to F. Counts reset on the first day of each calendar month. Worked time uses actual or corrected punches less breaks unless a paid SoS override is entered. Use **Download letter** in Attendance statistics for categories A–E. Verify estimated schedules and approved exceptions before printing and serving the letter. Suggested disciplinary actions require human review. No suspension or termination is executed by LMS.

## Associates and reports

Use **+ Associate** for a new hire or trainee without a clock ID. A local ID stays with the agency across imports. Enter punches now or use Review later. Check for duplicate records when a trainee gets a machine ID.

Under **Attendance statistics**, select a weekly, two-week or calendar-month period. Weeks begin Monday. **Export attendance** saves daily records and **Export statistics** saves counts and suggested actions as CSV. Check that the selected people and all scheduled days are represented. Use **Verify schedules** after resolving absences. Only verified clean periods qualify for the full-attendance label. Suggested bonuses are 2, 4 or 6 hours for one, two or at least three consecutive verified clean months. Verify each month separately. Bonuses are separate from worked hours.

## Windows updates

Choose **Updates** beside the theme switch in the top bar from any module. LMS checks GitHub at startup. A red dot indicates a newer stable release. Downloads and installation still require confirmation. It checks public stable releases in `online-wms/LMS` for an asset named `LMS-vX.Y.Z-Windows-Setup.msi`. It verifies GitHub's SHA-256 digest and prompts before opening Windows Installer. The checksum does not authenticate the publisher. Attendance records are not uploaded. A private repository or missing digest prevents installation.






## Reviewing shifts and detecting agencies in v2.2.6

**Needs review only** includes unresolved late arrivals as well as invalid punches and schedule conflicts. **Review** followed by **Save** acknowledges lateness while retaining the attendance code. **Approve exception** waives it. A change to punches or the scheduled start can return a shift to review. Valid late arrivals keep their payable hours and can be exported on a final timesheet. Use **Week starting Monday** to review older saved weeks. Re-export earlier workbooks to use the corrected 24-hour start and end formats.

**Needs review only** filters the selected associates for the displayed week. When no one is selected it shows unresolved shifts for everyone. Clear the filter to see resolved shifts. Editing a shift keeps its original associate and date, and resolving it removes it from the filtered view. Export uses the full selection.

**Auto-detect agencies** is on by default for each site. It uses local rules to register named clock departments and ignore placeholders such as Company. Disable it before importing a file whose departments represent something other than agencies. If another agency already has a saved report, LMS leaves that report intact. Select that agency and upload again to replace it.

DC is available alongside Speedy and Maverick. The shared labor pool covers all sites. Event and turnover filters follow the selected site. Completed selected clock shifts supply actual hours. Where a clock report and a historical timesheet cover the same site, agency and day, the clock entries take precedence in the displayed totals. Original historical records remain in backups. Upload weekly fixed staff from Shared labor pool or Staff turnover.










