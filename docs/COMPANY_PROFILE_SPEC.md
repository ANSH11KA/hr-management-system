# Company Profile – UI & Data Spec

Module path: Organization Setup → Company Profile (HR Admin only).
Company Profile is the central company record. Do not mix its data into BusinessUnit or Employee.

## 1. Page layout
- Header bar (white, bottom border): logo tile (initials fallback), display name (H1), badges for entity type + status, CIN in monospace, profile-completeness progress bar (%), "Updated <date> by <user>", Audit log button, company switcher.
- Body: two columns, max-width 1360px, 24px gap, stacks on mobile (flex-wrap).
  - Left nav (240–300px): card with 9 section buttons. Each shows number, label and a status icon: complete (green check), needs attention (amber "!"), not started (grey dashed circle). Active item: light accent background + aria-current="page". Below it a small "Restricted section" info card.
  - Main column: section header ("Section 03 of 09", H2 title, one-line description, Cancel + Save section buttons), section content (cards), footer with "← Previous" and "Next: <section> →".
- Each section saves and validates on its own. URL per section: /organization/company/:companyId/:section.
- Status icon rules: complete = all required fields of the section filled and valid; needs attention = something expiring within 30 days, pending approval, or a validation/verification issue; not started = no data saved.
- Completeness % = filled required fields across all sections / total required fields.

## 2. Design tokens (use existing indigo accent and card/btn-* classes; add only what is missing)
- Font: existing UI font; monospace for IDs and numbers.
- Page background #F5F6F8; card white, border #E2E5EA, radius 12px, padding 24px.
- Text #161A23, muted text #5A6273.
- Input: height 42px, border #D5D9E0, radius 8px, read-only background #F3F4F6.
- Button: height 40px, radius 8px.
- Badge (pill, 22px high): ok #E6F4EC/#13693A, warn #FFF3DC/#8A4B00, info = light/dark indigo, neutral #EEF0F4/#3D4555.
- Required marker: red "*" #B42318. OCR marker: small "OCR" tag (info colours) right of the label.
- Field grid: repeat(auto-fill, minmax(240px, 1fr)), gap 20px 24px; wide fields span 1 / -1.

## 3. Reusable components
- FormField: config driven { name, label, kind, required, ocr, readOnly, options, hint, hintTone, fullWidth }. Kinds: text | email | tel | url | date | secret | select | textarea | file | chips | checkbox. Renders label (htmlFor), input, hint or error line. hintTone: ok | warn | error.
- FileDrop: dashed box, file icon, file name + meta line, Browse/Replace button. Uses server upload limits (5 MB; JPG, PNG, WEBP, PDF).
- StatusBadge: status → tone (extend existing component, keep current mappings).
- DataTable: inside overflow-x:auto wrapper, light header row, monospace ID columns.
- ChipFilter: row of pill toggle buttons with aria-pressed.
- InfoBanner: icon + text, variants info and warning.
- OcrReviewTable: rows of Apply checkbox | Field | Extracted value | Current value | Result (New / Matches / Differs). Nothing saves until Apply.

## 4. Sections and fields
01 Basic info
- Logo upload (PNG/JPG/SVG, at least 256x256).
- Display name (text, required).
- Type of entity (select, required): Private Limited Company, Public Limited Company, One Person Company (OPC), Limited Liability Partnership (LLP), Partnership Firm, Sole Proprietorship, Section 8 Company, Producer Company, Foreign Company / Branch Office, Trust, Society, Cooperative Society, Other.
- Registration number (text, required, OCR). Label follows entity type: Company → CIN, LLP → LLPIN, Firm → Firm Reg. No., Trust/Society → Reg. No.
- Company status (select): Active, Inactive, Under closure, Struck off.
- Registration proof (file, required, OCR) → opens OcrReviewTable.

02 Legal & addresses
- Legal name (text, required, OCR, full width), Trade / brand name, Date of incorporation (date, required, OCR).
- Addresses: repeatable list + "Add address". Fields: address type (Registered – required, exactly one; Corporate; Head office; Branch; Other), line 1 (required), line 2, country, state, district, city, PIN (required, 6 digits).
- Corporate office has checkbox "Same as registered office address" that copies it.

03 Tax & registrations
- Company-level: PAN (required, OCR), CIN (read-only, from Basic info), LIN (Shram Suvidha), Udyam (optional).
- TAN: repeatable table (TAN | deduction point / location | status | certificate) + "Add TAN".
- Statutory registrations: one generic table + "Add registration" + ChipFilter (All / GST / PF / ESIC / PT / S&E / LWF). Columns: Registration type | Number | State | Location | Valid till | Status | Certificate.
  - Types: GSTIN, PF establishment, PF sub-code, ESIC employer code, ESIC sub-code, PT – PTRC, PT – PTEC, Shops & Establishment, Labour Welfare Fund, Factory licence, CLRA licence, Other.
  - Status: Applied, Active, Suspended, Cancelled, Not applicable.
  - GST type (GSTIN only): Regular, Composition, SEZ Unit, SEZ Developer, Casual Taxable Person, Input Service Distributor, Non-Resident Taxable Person, TDS/TCS.
  - Location links to the existing Location model (optional).

04 Bank accounts
- Warning InfoBanner: maker-checker. New or changed accounts stay "Pending approval" until a second user approves and penny-drop passes.
- Account cards grid: bank initial, bank name, account type, masked number (•••• •••• 4521), IFSC · branch, purpose pills, Primary badge, status badge, Edit.
- Add form: holder name (required), IFSC (required; auto-fill bank + branch shown as ok hint), account number (secret, required), confirm account number (required, must match), account type (Current / Savings / Cash credit / Overdraft / Other), primary (checkbox), purpose (chips multi: Salary disbursement, Business operations, Tax payments, Vendor payments, Other), cancelled cheque or bank letter (file, required). Button: Submit for approval.
- Verification status: Pending verification, Verified, Rejected.

05 Portal credentials
- Info banner: passwords are NOT stored; OTPs go to the registered mobile; every view is logged.
- Table: Portal (name + URL) | Login ID | Registered email | Mobile (masked) | Last verified | Status | Edit.
- Portals: GST, EPFO, ESIC, Income Tax, MCA V3, Professional Tax (state), Udyam, Shram Suvidha, Other.
- Status: Active, Pending verification, Needs update, Inactive.

06 Signatories & DSC
- Cards grid: initials avatar, name, designation (Director, Managing Director, Company Secretary, Partner, Proprietor, Authorized Representative, Other), expiry badge (warn when ≤30 days: "Expires in N days"), facts grid (PAN masked, official email, mobile, DSC type – Class 3 Signing / Encryption / Combo, certificate no., issue date, valid till), "DSC registered on" pills (MCA, Income Tax, GST, EPFO), authorisation document link, button Renew DSC or Edit.
- Dashed "Add signatory" card.
- Footnote: private keys stay on the USB token; never stored here.

07 Contact info
- Mailboxes: official email (required), HR email (required), finance/accounts email, payroll email.
- Phone & web: official phone (required), alternate phone, website, fax (optional).
- Primary contact: name (required), designation (required).

08 Documents (single source of truth)
- Large drop zone (multiple files, OCR).
- Table with search + status filter: Document (icon + name + file meta) | Category | Number | Issued | Expires | Status | Uploaded by.
- Document types: Certificate of Incorporation, PAN card, TAN certificate, GST certificate, MOA, AOA, LLP Agreement, Partnership Deed, Udyam certificate, PF certificate, ESIC certificate, PT certificate, Shops & Establishment, Cancelled cheque, Board resolution, DSC, Other.
- Status: Pending, Verified, Rejected, Expired, Expiring.
- Every other section stores documentId references only, never its own file.

09 Settings
- Country, Currency (INR default), Time zone (Asia/Kolkata default), Financial year start (locked to April for Indian entities), Financial year end (read-only, calculated), Date format (DD/MM/YYYY default; MM/DD/YYYY; YYYY-MM-DD), Language.
- Working days (chips Mon–Sun); unselected = default weekly off. Alternate-Saturday rules belong to Attendance › Shift policy.
- Company description (textarea).

## 5. Validation (client + server, shared rules)
- PAN: ^[A-Z]{5}[0-9]{4}[A-Z]$ ; 4th char must fit entity type (C company, F firm/LLP, T trust, A AOP/society, P individual/proprietor).
- TAN: ^[A-Z]{4}[0-9]{5}[A-Z]$
- GSTIN: ^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$ + checksum; chars 3–12 must equal company PAN; state derived from first 2 digits.
- CIN: ^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$
- LLPIN: ^[A-Z]{3}-[0-9]{4}$
- IFSC: ^[A-Z]{4}0[A-Z0-9]{6}$
- Udyam: ^UDYAM-[A-Z]{2}-[0-9]{2}-[0-9]{7}$
- ESIC: 17 digits. PIN: ^[1-9][0-9]{5}$

## 6. Data model
- Company (extended): identity, legal, settings fields.
- CompanyAddress, CompanyRegistration (type, number, state, location?, gstType?, validFrom, validTill, status, document), CompanyTan, CompanyBankAccount (approvalStatus, pendingChange, approvedBy), CompanyPortal (no password field), CompanySignatory, CompanyDocument (only collection storing file references), plus audit log (entity, field, old, new, user, time).
- All with company ref, createdBy/updatedBy.

## 7. Security & behaviour
- Edit: organization.company.manage. Approve bank/portal changes: organization.company.approve; approver must differ from maker.
- Mask account numbers and PAN in list views.
- OCR: pdfjs text layer first, Tesseract for images/scans; validate OCR values with section 5 regexes; always show review table. The Tesseract worker, engine and English data are served from our own site (client/public/ocr, copied from node_modules by `npm run build` / `npm run dev`, folders named by version); no CDN. Images are enlarged (towards a 2500 px long side, at most 3x) and made greyscale first. Separate messages for "the reader could not load", "no text could be read" and the 60-second limit, each with Try again / Type the values by hand. IDs: O/0, I/L/1, S/5, B/8, Z/2/7 look-alikes are repaired only where the format needs it; a repaired value or one with a warning is not ticked. PAN: never from the TAN's line, no fallback to another ID, 4th letter C preferred for a company.
- Daily expiry job: reminders 30, 15 and 7 days before DSC, licence or document expiry.
- Warn about unsaved changes when switching sections.
