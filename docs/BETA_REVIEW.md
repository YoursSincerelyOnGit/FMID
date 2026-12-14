# Digital Register beta review

Use the hosted staging site and its own Supabase project for the DEDAT review. Invite reviewers with individual read-only DEDAT accounts. They can sign in from a browser without a local installation. Keep demo learner and staff records fictional. A call can accompany the hands-on review.

## Prepare the beta

1. Confirm the staging project and host. The repository’s [environment guide](ENVIRONMENTS.md) lists the hosting variables, invitation redirects and single-page routing rule.
2. Apply the pending migrations to staging with the configured branch and project reference, including `20261210120000_testing_feedback.sql`.
3. Build from `apps/web` with `npm ci` and `npm run build:dev`. Host `apps/web/dist` using the staging Supabase URL and publishable key.
4. Use the admin screens to create a fictional cohort and assign two learners and a facilitator. Configure an exam centre, a host employer and test leave types. Set up a finished, fully signed-off period and a second period with pending verification. Give Finance the exact cohort and date ranges when sharing the beta.
5. Check that each invited reviewer can sign in, open Reports & Export, download the example and send feedback through Beta Guide. Admins can read the latest feedback in the same guide.

## Finance walkthrough

| Check | Expected result |
|---|---|
| Sessions and daily presence | Start a session immediately or schedule one in advance. Use Daily presence for a day when a cohort must attend without a class. Check that the register identifies it as DP. |
| Announcements | Publish a message to a test cohort from Sessions. Sign in as a learner from that cohort and confirm it appears on Today. |
| Exam or WIL off site | Use the exam centre or registered WIL host for GPS. A learner at another legitimate location can submit a reason and supporting proof. The facilitator reviews the claim on the roster. |
| Facilitator and manager | Sign a finished roster in Verification after resolving exceptions. A correction requires a fresh roster signature. A different authorised person signs the period in Manager Sign-off and locks the selected dates. |
| Learner support | File a test issue, reply from the manager inbox, and verify the learner can see the reply and status. The in-app conversation provides the support record. |
| Leave | Confirm that 14–28 December 2026 counts as nine working days. Submit Monday sick leave without a certificate, add the document later, and confirm approval is then available. |
| DEDAT register | Compare the preview, Excel workbook, CSV and printed register. Check session dates, activity codes, attendance totals, exception status, facilitator names and times, and manager sign-off. Export a second unsigned range and confirm the DRAFT label. |

Use the signed Excel workbook for the detail review. It includes Register, Verification, Leave and Exceptions sheets. Historical manager locks from before named facilitator signatures display as **Legacy period lock**. They retain the original manager sign-off.

## Confirm before approval

- **Submission format.** Obtain the official Finance template or written confirmation of the required fields, signature format and reporting period. The current workbook is a review format.
- **Leave rules.** Confirm entitlement amounts, calendar-year treatment, accrual or carryover if required, supporting documents and coverage of public holidays. The beta uses configured annual entitlements and weekdays excluding configured holidays.
- **Away-site proof.** Agree which exam attendance or host employer confirmation the facilitator can accept. Assign the team responsible for keeping WIL placements current.
- **Issue ownership.** Assign a manager to monitor and respond to the inbox. Optional email notifications use the existing database webhook. An optional WhatsApp contact link uses `VITE_WHATSAPP_NUMBER` in international format. Keep the issue record in the app.
- **Access and retention.** Confirm who receives the exported personal information, which leave details Finance needs, and how long to retain evidence and review exports.
