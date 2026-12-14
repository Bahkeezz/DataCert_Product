# Product Requirements Document (PRD) — DataCert

## 1. Problem and Evidence
M&E and Project Officers managing agricultural field surveys in Nigeria struggle to clean inconsistent data, prove their datasets meet 98% quality targets, and verify agent competence before paying stipends. In real interviews:
- **Deborah Ubi** reported that her team's scope requires 98% DQA, yet they have no accurate percentage score before analysis.
- **Sunday Amos** reported that heavy data inconsistency makes manual cleaning too complicated before agent payout and analysis.
- **Abubakar Abdulaziz** confirmed that this is an organization-wide gap lacking structured Spot Checks and Back Checks.

---

## 2. Target Users (and Who It Is Not For)
- **Primary Users:** M&E Officers and Project/Field Officers (like Sunday Amos) who build forms, monitor daily field data, clean datasets, and approve agent payments, as well as Data Analysts (like Deborah Ubi) who need a verified DQA score before analysis.
- **Secondary Users:** Field Supervisors (who run Spot Checks and coordinate Back Checks), Field Agents (who receive itemized error reports), and Operations/Finance teams (who receive Payment Clearance Reports).
- **Who It Is NOT For:** Teams looking to replace KoboToolbox as a mobile collection app, or enterprises needing cloud warehouse observability tools like Monte Carlo or Soda.

---

## 3. Goals and Success Metrics (in Numbers)
- **Time Reduction:** Reduce manual DQA cleaning and report-formatting time by at least **60%** within a 5-week pilot.
- **Field Error Correction:** Achieve at least **80%** of flagged agent errors corrected while agents are still in the field.
- **Mathematical Parity:** Achieve **100% score parity** (within +/- 0.01 percentage points) between DataCert and manual Excel calculations.
- **Adoption:** Achieve **100% adoption** of the DQA Readiness Score (95% to 98% Green gate) before analysis and **100% adoption** of the Payment Clearance Report for pilot payouts.

---

## 4. Value Proposition
> For M&E and Project Officers in Nigeria who struggle with inconsistent field data and proving 98% data quality before analysis, DataCert is an automated DQA and Payment Clearance platform that certifies forms pre-deployment, calculates an exact six-dimension DQA percentage score, and generates itemized Agent Error Reports and Payment Clearance Reports. Unlike KoboToolbox, SurveyCTO, or manual Excel, it unifies field and internal data under one Excel-verifiable score and links quality directly to payout clearance.

---

## 5. Features (Prioritised, Max 3 Musts for MVP)

Every feature is directly traced to interview evidence:

| Priority | Feature | Description | Traced to Interview Evidence |
| :--- | :--- | :--- | :--- |
| **MUST 1** | **Multi-Source Upload and Automated 6-Dimension DQA Percentage Engine** | Connect KoboToolbox API or upload CSV/Excel (Kobo, Google Forms, Zoho Forms, Zoho Sheet, Athena, CSV/Excel), confirm one-time column mapping, calculate exact 0 to 100% scores across Completeness, Validity (Nigerian phone rules), Consistency, Integrity (duplicates and fabrication), Timeliness, and Accuracy, and export or print an auditable **DQA Readiness Report** (especially for Pre-Analysis datasets) plus Excel math parity. | **Deborah Ubi** (needs exact percentage score and pre-analysis report to prove 98% DQA compliance) & **Sunday Amos** (struggles to clean inconsistent data manually). |
| **MUST 2** | **Pre-Deployment Form Checker and Field-Ready Gate** | Audit draft Kobo, Google, and Zoho forms before launch to block missing tracking fields or open Agent-ID fields. | **Sunday Amos** (creates project forms and suffers downstream inconsistencies when forms go live without strict constraints). |
| **MUST 3** | **All-Agent Clearance Registry, Agent Error Reports, Archive and Replace, and Filtered Payment Clearance** | Track **every agent** in a survey wave (50 to 500+ agents) under 4 clearance categories (**Cleared for Payment**, **Cleared with Exception**, **Needs Review**, **On Hold / Paused**) with interactive status slicers/filters, printable per-agent Error Reports, Archive & Replace deduplication, and a **Cleared-Only Finance Payment Clearance Report** attached to payouts. | **Sunday Amos** (needs to filter cleared vs. paused agents across all field staff and attach an auditable Finance clearance sheet for payout approval). |
| **SHOULD** | **Field Verification Modules (Spot & Back Checks) & Overlook/Override** | 20% Spot-Check and 10% Back-Check Field Verification Modules in Phase 2, plus an Overlook/Override control with a logged reason. | **Abubakar Abdulaziz** (strongly recommended both to verify ground-truth answers and evaluate agent competence). |
| **COULD / NOT NOW** | **'Ask the Data' AI Chat & WhatsApp/SMS Alerts** | AI chat (with PII stripped) and automated WhatsApp/SMS alerts deferred to Phase 3. | Postponed to preserve lean MVP focus on core DQA trust and verification math. |

---

## 6. MVP and User Journey

### MVP Statement
> The MVP lets an M&E Officer upload a Kobo or Excel survey dataset and automatically generate an exact 6-dimension DQA percentage score with itemized per-agent Error Reports so that we learn whether M&E teams trust automated scores enough to replace manual Excel cleaning.

### Riskiest Assumption & Validation
- **Riskiest Assumption:** M&E Officers will trust an automated 6-dimension DQA percentage score and use its itemized Agent Error Reports instead of reverting to manual Excel checks.
- **How It Will Be Tested:** Run DataCert side-by-side with Excel on 1 to 2 live survey waves with Deborah Ubi, Sunday Amos, and 1 to 2 other M&E officers. Measure whether score parity hits 100%, manual cleaning time drops at least 60%, and they send the generated Agent Error Reports to the field.

### First-Time User Journey (Using Only the Musts)

| Step | User does | System does | Success looks like |
| :---: | :--- | :--- | :--- |
| **1** | Uploads draft Kobo, Google, or Zoho form before fieldwork | Checks tracking fields, constraints, skip logic, and Agent-ID gate | Form receives 'Certified Field-Ready' PDF or exact blockers to fix |
| **2** | Connects Kobo API token or uploads raw CSV/Excel export | Ingests records, validates row counts, and suggests column mappings | All rows staged cleanly in under 2 minutes with 0 lost leading zeros |
| **3** | Confirms one-time column mapping and selects Unique Key (ID/Phone/Email) | Saves reusable template and runs automated 6-dimension DQA checks | Dataset and per-agent scores (0 to 100%) display with Green/Yellow/Red gate |
| **4** | Clicks DQA Score or filters an agent to verify results | Views overall & 6-dimension scores, downloads Excel math parity sheet, or prints the **DQA Readiness / Pre-Analysis Report** | M&E Officer and Data Analyst confirm 100% math parity and have a printable Pre-Analysis Readiness Report |
| **5** | Filters all agents by clearance category (`Cleared`, `Needs Review`, `On Hold`) and sends Error Reports | Displays every agent (50 to 500+), flags minor vs. major issues, and creates lightweight printable Error PDFs for flagged agents | Cleared agents are isolated in one click; flagged agents receive exact rows to fix within 1 working day |
| **6** | Approves replacements / logged exceptions and prints Cleared Finance Payment Roster | Archives old rejected rows (no double counting), updates agent status to Cleared / Cleared with Exception, and prints the **Cleared Agents Payment Clearance Report** | Clean dataset released to Analyst; Finance attaches the Cleared Roster directly to agent stipend/commission payments |

---

## 7. Out of Scope (Not Now)
- Replacing KoboToolbox or Google Forms as a collection app.
- Live FarmEx API survey pulls.
- Executing payroll or direct financial disbursements.
- AI chat and WhatsApp bots (deferred to Phase 3).
- Non-Nigerian phone formats (initial scope constrained to Nigerian telecom rules).

---

## 8. Risks and Assumptions
- **Risk 1 (Trust):** M&E staff may revert to Excel if they doubt the percentage math.  
  *Mitigation:* Include an Excel 'show the math' export with 100% parity.
- **Risk 2 (Privacy):** Farmer PII (names, phones, GPS) could be exposed.  
  *Mitigation:* Use company-owned hosting, role-based access, and minimum PII on printed reports.
- **Assumption:** M&E teams can export CSVs or supply a Kobo API token, and supervisors can share or print PDF error reports for field agents.
