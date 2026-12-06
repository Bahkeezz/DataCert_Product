# DataCert (Working Title: FieldGuard DQA) — Master Idea Card & Product Blueprint

**Product Name:** DataCert *(Working Title: FieldGuard DQA)*  
**Type:** Internal M&E Data Quality Assurance (DQA) & Payment Clearance Platform  
**Status:** Concept, Pre-Deployment Gate & Scoring Framework Validated (Aligned with PRD v1.1)

---

## 1. Executive Summary & Target Users

**DataCert** is an internal, automated data quality control platform designed to transform how our organization manages both **field data collection** and **internal analytical datasets**.

Instead of discovering errors weeks later during data cleaning and analysis, DataCert shifts Data Quality Assurance **upstream**—auditing and certifying survey forms as **"Field-Ready"** *before* deployment (including verifying that every Kobo, Google, or Zoho form enforces a working Agent-ID gate tied to **FarmEx** or an external enumerator list), running automated **High-Frequency Checks (HFCs)** on incoming field data and internal datasets, generating concrete **FBA / Enumerator Error Reports**, and producing official **Payment Clearance Reports** for Operations and Finance. Before any dataset reaches a Data Analyst—whether from the field or from internal systems like **Athena** or **Zoho Sheet**—the platform assigns a standardized **DQA Readiness Score**, ensuring that analysis is only performed on verified, clean data.

### Who It’s For
M&E Officers, Data Analysts, and Operations Managers (ages 26–40) managing teams of **Internal Farmer Business Associates (FBAs)**—who are profiled on **FarmEx**—as well as **External Enumerators** (referred/ad-hoc survey agents onboarded via Excel lists), collecting field survey data across rural communities using **KoboToolbox**, **Google Forms**, and **Zoho Forms**, plus analysts evaluating internal datasets from **Athena** and **Zoho Sheet**.

---

## 2. Problem Statement & Current Bottlenecks

Currently, our field data collection and verification process relies on manual CSV/Excel exports, repetitive formulas, and post-collection cleaning. This creates major operational bottlenecks across every survey and reporting cycle:

1. **Delayed Error Detection:** Incomplete, inconsistent, or fabricated farmer survey data is typically discovered *after* agents have left the field and data analysis begins.
2. **Broken Longitudinal Agent Linkage (Unconstrained Agent IDs):** Because agents conduct multiple activities across different Kobo, Google, and Zoho forms, allowing an open free-text agent phone/email field lets agents type personal or alternate numbers that do not match their **FarmEx** profile (for internal FBAs) or onboarding list (for external enumerators). Once collected with a mismatched ID, that dataset cannot be linked back to **FarmEx** to track an agent’s activity history over time.
3. **Recurring Field Data Errors:**
   * **Duplicate / fabricated farmers:** Different farmer names submitted with the exact same phone number and identical details to rush through tasks.
   * **Invalid Nigerian phone numbers:** Numbers with wrong digit counts (not 10–11 digits), fake patterns (e.g., `080900000`), or invalid network prefixes.
   * **Missing compulsory fields:** Empty rows in mandatory columns that were skipped during collection.
   * **Inaccurate GPS & field mapping:** Coordinates that do not align with the actual farm location or poorly mapped field boundaries.
   * **Unusable open-ended text & improper names:** Gibberish, incomplete sentences, or poorly typed names that cannot be analyzed.
4. **Lack of Actionable Accountability:** M&E officers often have to verbally tell agents to return to the field without itemized, row-by-row proof, creating friction and delays.
5. **Flawed Form Design & Missing Pre-Deployment Certification:** Surveys sometimes go live without mandatory tracking fields (Agent Phone/Email, Respondent ID/Phone, GPS), without working agent-ID gating conditions/cascades, or without input constraints, causing preventable errors.
6. **Unscored Internal Datasets:** Analysts frequently pull internal data from **Athena** or **Zoho Sheet** without an objective baseline quality score before beginning analysis.
7. **Manual Payment Sign-Off & Verification Overhead:** Confirming which agents are qualified for stipends/commissions is done manually, and scaling live **Spot Checks** and post-collection **Back Checks** is difficult without a dedicated system.

---

## 3. Core M&E Terminology & Framework

To align the product with international Monitoring & Evaluation (M&E) best practices, DataCert is built around four distinct quality assurance pillars:

* **Pre-Deployment Form Readiness Gate (Form Audit & Certification):** Automated inspection and formal **"Field-Ready"** certification of draft survey forms (KoboToolbox, Google Forms, Zoho Forms) *before* fieldwork begins—verifying mandatory tracking fields, input constraints, skip logic, and that the **Agent-ID cascade/gating condition** (for internal **FarmEx** agents or external enumerators) actually blocks unlisted entries.
* **High-Frequency Checks (HFCs):** Automated daily (or real-time) scans of incoming survey submissions and internal datasets against the six core DQA dimensions and hidden paradata (metadata).
* **Spot Checks (Field Accompaniments — $20\%$ Target):** Real-time observations conducted *while* agents are actively interviewing farmers in the field, targeting $20\%$ of active fieldwork and logged by a supervisor.
* **Back Checks ($10\%$ Target):** Post-collection verification where the system randomly samples $10\%$ of each agent’s completed interviews, dispatches a separate back-checker to re-ask key benchmark questions, and automatically compares both datasets to detect fabrication or misinterpretation.

---

## 4. Product Capabilities & Feature Breakdown

### 4.1 Pre-Deployment Form Checker & "Field-Ready" Certification Gate
Before any survey is deployed to the field—whether built in **KoboToolbox**, **Google Forms**, or **Zoho Forms**—M&E officers submit the draft form (e.g., XLSForm or exported form schema and gating condition) to DataCert. DataCert runs automated checks and issues a formal **Field-Ready** or **Blocked** verdict:

* **Agent-ID Gate & Cascade Verification (Hard Blocker — Internal FarmEx & External Enumerators):**
  * Verifies that the form captures a required **Agent Unique ID** (`Phone Number` or `Email Address`) and does **not** allow open, unconstrained free-text entry—preserving longitudinal activity linkage back to **FarmEx** (for internal FBAs) or the external onboarding roster (for external enumerators).
  * Supports **any valid gating mechanism** across Kobo, Google Forms, and Zoho Forms: external CSV / `pulldata()` cascade, inline validation condition / `constraint` / `relevant` rule listing approved agent IDs, or a constrained dropdown / option list mapping approved agents to their FarmEx or external phone/email.
  * **Form-Only Condition Verification (No Roster Upload Required):** Works using the form and its gating condition alone—DataCert tests the blocking logic (valid listed ID unlocks the form; unlisted/arbitrary ID is blocked from proceeding to the next question).
  * **Optional Roster Typo/Freshness Check:** If the M&E officer optionally uploads a **FarmEx** export or external Excel roster during audit, DataCert additionally confirms that every agent phone/email inside the form's cascade or condition matches the roster with zero typos.
  * *Why no post-collection FarmEx agent comparison is needed:* Once a form passes this Pre-Deployment Gate, unlisted agents cannot bypass the entry condition during data collection, eliminating the need for a live FarmEx API connector or post-collection FarmEx agent re-checking.
* **Mandatory Tracking Fields (Hard Blocker):** Verifies the presence of a required `Agent Identifier` (Phone Number or Email), a `Unique Respondent Identifier` (Farmer ID, Farmer Phone Number, or Email Address), `Start/End Timestamps`, and `GPS Coordinates`.
* **Range & Format Constraints (Warning / Configurable Blocker):** Flags numeric fields (e.g., Age, Farm Size, Yield) lacking min/max limits and phone fields lacking Nigerian phone format validation.
* **Skip Logic Integrity (Hard Blocker on Broken Logic):** Identifies unreachable questions or contradictory mandatory rules.
* **Open-Ended Overload (Warning):** Warns when excessive free-text questions could lead to messy, unstandardized data.
* **Formal "Field-Ready" Certificate:** Forms passing all hard blockers receive a stamped, printable **Form Readiness Certificate** (form name, version, tool, agent type: Internal FarmEx / External Excel / Both, date, and M&E sign-off). Warnings can be acknowledged with a logged note; hard blockers keep the form **Blocked** until fixed.

### 4.2 Universal Multi-Source Data Adapter & Flexible Unique Identifiers
To ensure DataCert serves as a universal pre-analysis quality gate across the entire organization, it uses a **Universal Data Adapter**:

* **Supported Data Sources (Field & Internal):**
  * **Field Collection Tools:** KoboToolbox (primary), Google Forms, and Zoho Forms.
  * **Internal & Warehouse Sources:** **Athena** (company data warehouse), **Zoho Sheet**, and standard CSV/Excel uploads.
  * *Scope boundary on FarmEx:* **FarmEx is NOT a survey ingestion source or live API dependency for DataCert.** Internal agents are profiled in FarmEx and gated at form-entry time via Pre-Deployment Form Certification. Similarly, **farmer respondent IDs are NOT enforced against FarmEx**, because unregistered walk-in farmers (for example, non-FarmEx farmers attending community trainings) are legitimate respondents and must not be flagged as errors.
* **One-Time Column Mapping:** When connecting a new project or dataset, the user maps source-specific headers (e.g., `_submission_time` vs. `Timestamp`) to standard internal fields (`Agent Key`, `Respondent Key`, `GPS`, `Date`). Once mapped, the core DQA engine runs identically across every data source.
* **Flexible Unique Identifiers:** Not every form or internal table uses a formal system ID. During column mapping, users can designate a formal ID column **or** fall back to **Farmer Phone Number**, **Agent Phone Number**, or **Email Address** as the unique key for deduplication and tracking.

### 4.3 Automated 6-Dimension DQA Engine & Exact Formulas (HFCs)
Every incoming dataset is evaluated across the six standard M&E Data Quality Assurance dimensions. Each dimension produces a normalized score between $0\%$ and $100\%$ so results can be easily verified side-by-side in Excel.

| DQA Dimension | What the System Checks | Exact Formula |
|---|---|---|
| **1. Completeness ($D_1$)** | Missing values, empty rows, or skipped compulsory questions. | $D_1 = \left(1 - \frac{\text{Missing Required Cells}}{\text{Total Records} \times \text{Required Columns}}\right) \times 100$ |
| **2. Validity ($D_2$)** | Format compliance, valid 10–11 digit Nigerian phone standards, realistic value ranges, proper names, and usable open-ended text. | $D_2 = \left(\frac{\text{Field Checks Passed}}{\text{Total Field Checks Run}}\right) \times 100$ |
| **3. Consistency ($D_3$)** | Internal logic across related questions (e.g., harvest date $\ge$ planting date, farm size vs. yield plausibility, age vs. years farming). | $D_3 = \left(\frac{\text{Internal Logic Checks Passed}}{\text{Total Consistency Checks Run}}\right) \times 100$ |
| **4. Integrity ($D_4$)** | Duplicate unique keys (ID, phone, or email), fabricated farmer records (different names sharing one phone/details), GPS clustering, or extreme speeding. | $D_4 = \left(1 - \frac{\text{Flagged Duplicate or Fraud-Suspect Records}}{\text{Total Submitted Records}}\right) \times 100$ |
| **5. Timeliness ($D_5$)** | Records collected and submitted within the approved survey window and reasonable field hours. | $D_5 = \left(\frac{\text{Records Submitted On Time}}{\text{Total Submitted Records}}\right) \times 100$ |
| **6. Accuracy ($D_6$)** | Alignment with real-world ground truth (geofence / GPS boundary checks in Phase 1; $10\%$ Back-Check match rate in Phase 2). Farmer IDs are *not* restricted to FarmEx so walk-in/training farmers are accepted. | **Phase 1:** $D_6 = \left(\frac{\text{Records Matching Geofence}}{\text{Total Checked Records}}\right) \times 100$ <br> **Phase 2:** $D_6 = \left(\frac{\text{Matching Answers in Back Check}}{\text{Total Questions Compared in } 10\% \text{ Sample}}\right) \times 100$ |

### 4.4 Overall DQA Readiness Score Formula & Overlook / Override Control
To roll the 6 dimension scores ($D_1$ through $D_6$) into a single **Overall DQA Readiness Score**, the product preserves **two configurable scoring modes** (to be finalized or offered as a project setting during implementation):

#### Option A: Simple Average (Equal Weight)
Every active dimension carries equal weight ($\frac{1}{6}$ or $16.67\%$ each):
$$\text{DQA Readiness Score} = \frac{D_1 + D_2 + D_3 + D_4 + D_5 + D_6}{6}$$
* *Best for:* Maximum simplicity when explaining scores to Operations and Finance.

#### Option B: Weighted Average (Recommended / Configurable)
Each dimension carries a weight ($w_i$) reflecting how severely its errors impact data usability, where $\sum w_i = 1.0$:
$$\text{DQA Readiness Score} = (w_1 D_1) + (w_2 D_2) + (w_3 D_3) + (w_4 D_4) + (w_5 D_5) + (w_6 D_6)$$

*Suggested Starting Weights (Configurable per Project):*
* **Integrity ($w_4$):** $25\%$ (Duplicates & fabrication)
* **Completeness ($w_1$):** $20\%$ (Compulsory fields)
* **Validity ($w_2$):** $20\%$ (Nigerian phone format, ranges, open-ended text)
* **Consistency ($w_3$):** $15\%$ (Internal cross-field logic)
* **Accuracy ($w_6$):** $15\%$ (Geofence / $10\%$ Back-Check match)
* **Timeliness ($w_5$):** $5\%$ (Submission window)

*Handling Non-Applicable Dimensions (e.g., Athena / Zoho Sheet):* When an analyst evaluates an internal dataset where *Timeliness* or *Field Accuracy* does not apply, those dimensions are marked **N/A** and the platform automatically rescales the remaining active weights (or divisor in Option A) to total $100\%$.

#### Quality Gate Thresholds & Overlook Control
* **Green ($\ge 95\% - 98\%$):** Dataset is verified and cleared for Data Analysis.
* **Yellow ($80\% - 94\%$):** Minor gaps detected; M&E officer reviews flagged rows and decides whether to send back or override.
* **Red ($< 80\%$, e.g., $50\% - 70\%$):** Major accuracy or consistency flaws; hold analysis and initiate field re-collection.
* **Overlook / Override Button:** Keeps M&E officers in control. If a dataset has minor, easily fixable gaps (e.g., minor typos around $80\%$) that do not justify sending an agent back to the field, the M&E officer can explicitly mark them as **Overlooked** (counted as an *Approved Exception* with a logged audit reason) so fieldwork and analysis are not needlessly stalled.

* **DQA Readiness / Pre-Analysis Report Printout:** For every evaluated dataset (especially Pre-Analysis internal pulls from Athena, Zoho Sheet, or CSV/Excel where no field agents exist), users can print or save an official **DQA Readiness Report** showing the dataset metadata, check mode, overall Readiness Score, Gate badge, 6-dimension breakdown, and flagged summary.

### 4.5 All-Agent Clearance Registry, Archive & Replace, and Filtered Payment Clearance
* **All-Agent Clearance Registry & Slicers (50 to 500+ Agents):** Every participating agent appears on the Clearance screen with a clear payout category so M&E can slice, search, and audit the entire field team rather than only agents with errors:
  * **Cleared for Payment (Green):** Score `>= 98%` (or configurable `95%` threshold) and `0` open unresolved flags.
  * **Cleared with Exception (Approved):** All flagged rows resolved via Archive & Replace or logged Overlook / Exception notes (`0` open flags).
  * **Needs Review (Yellow):** Score `80%` to threshold (`97.9%` or `94.9%`) with minor gaps awaiting M&E review or exception sign-off.
  * **On Hold / Paused (Red):** Score `< 80%` or contains Integrity flags (duplicate keys, speeding, GPS anomalies). Stipend is paused until resolved.
* **FBA / Enumerator Error Reports:** When errors cannot be overlooked, the system generates a printable/shareable report grouped by agent showing the exact farmer rows that failed and why. The tracking M&E officer sends this directly to the agent in the field. **Stipends/commissions are paused** until errors are resolved.
* **Archive & Replace (No Duplicates):** When an agent returns to the field and submits corrected data, the system **archives/quarantines** the old rejected submission (linked by Unique ID, Farmer Phone, or Email) rather than permanently erasing audit history, replacing it with the clean submission so every respondent remains unique and is never double-counted.
* **Filtered Payment Clearance Report (M&E -> Operations -> Finance):** M&E can filter the registry (e.g., slice to **Cleared Only** across 30 of 50 agents) and print a clean, official **Payment Clearance Report** ready to attach directly to Finance payment vouchers.

### 4.6 Field Verification Suite (Spot Checks & Back Checks)
* **Spot-Check Module ($20\%$ Target):** Provides a lightweight digital checklist for supervisors observing $20\%$ of active field interviews live (grading consent protocol, question neutrality, and device handling).
* **Back-Check Module ($10\%$ Target):** Automatically selects a random $10\%$ sample of each agent’s completed interviews, generates a shortened benchmark form, and compares incoming back-check answers against the original submissions to calculate the **Accuracy ($D_6$) Match Rate** per agent.

### 4.7 "Ask the Data" AI Chat Page
A built-in conversational page where M&E officers, analysts, and Operations managers can ask plain-English questions about any uploaded or connected dataset (e.g., *"Which FBAs had the most phone number errors this week?"* or *"Summarize the key themes in the open-ended farmer feedback"*) and receive instant answers without writing Excel formulas.

---

## 5. User Roles & End-to-End Workflow

| Role | Primary Responsibilities in DataCert |
|---|---|
| **M&E Officer (Admin)** | Audits and certifies draft forms as **Field-Ready** pre-deployment (verifying the Agent-ID gate/cascade for Kobo, Google, or Zoho forms), connects Kobo/form/upload data, configures DQA rules and scoring mode (Option A or B), reviews Readiness Scores, uses the Overlook option when appropriate, sends Agent Error Reports, approves Archive/Replace submissions, and prints Payment Clearance Reports. |
| **Data Analyst** | Runs pre-analysis DQA checks on both field surveys and internal datasets (**Athena**, **Zoho Sheet**), verifies Readiness Scores before starting analysis, and downloads clean, deduplicated datasets with quarantined errors stripped out. |
| **Field Supervisor** | Views error reports for their assigned region/team, conducts and logs live **$20\%$ Spot Checks**, and coordinates **$10\%$ Back Checks**. |
| **Field Agent — Internal FBA (FarmEx-profiled) & External Enumerator (Excel-rostered)** | Enters their gated unique ID (phone number or email) on certified forms, receives itemized error reports for their own flagged submissions, returns to the field to verify/re-collect accurate data, and submits clean replacements to unlock stipend/commission clearance. |
| **Operations & Finance** | Receives the official printable **Payment Clearance Report** from M&E as verified proof to process stipends and commissions. |

---

## 6. Internal Data Privacy & Governance

Because survey and warehouse datasets contain sensitive farmer information (names, phone numbers, email addresses, GPS locations, household/farm records), DataCert enforces strict internal governance:

* **Company-Owned Hosting:** Deployed strictly on the organization’s internal servers or company-owned cloud infrastructure so respondent data never resides on third-party vendor servers.
* **Role-Based Access Control (RBAC):** M&E admins and analysts view authorized project dashboards, supervisors see only their assigned teams, and agents only see their own flagged records.
* **Zero-Retention / In-Memory Processing (Optional):** Option to fetch data via API/query, run DQA checks in memory, and save only the error reports and clearance summaries without duplicating raw databases.
* **PII Stripping for AI Features:** Before any data is processed by the **"Ask the Data"** AI chat page or AI open-ended text checks, all Personally Identifiable Information (farmer names, phone numbers, emails, exact GPS) is stripped or anonymized.

---

## 7. Phased Implementation Roadmap

To avoid scope creep and deliver measurable value quickly, development is structured into three clear phases:

### Phase 1: The Foundation (MVP — Prevent, Detect & Clear)
*Goal: Deliver a dead-simple internal tool that certifies forms as Field-Ready before deployment, eliminates manual Excel error hunting, scores field and internal datasets before analysis, and formalizes agent payment clearance.*
* Pre-Deployment Form Checker & **"Field-Ready" Certification Gate** (XLSForm / Google Forms / Zoho Forms audit, including **Agent-ID cascade/condition verification** without requiring a FarmEx database upload, plus optional roster typo check).
* KoboToolbox API connector + CSV/Excel upload (supporting exports from Google Forms, Zoho Forms, Zoho Sheet, and Athena).
* One-time Column Mapping interface with **Flexible Unique Identifiers** (ID, Farmer Phone, Agent Phone, Email).
* Automated 6-Dimension DQA Engine with exact formulas ($D_1$–$D_6$) and configurable Overall Score (Option A / Option B + N/A auto-scaling).
* Flexible DQA Readiness Score dashboard + **Overlook / Override** button.
* Archive & Replace logic to eliminate double-counting.
* Printable **FBA / Enumerator Error Reports** and official **Payment Clearance Reports** ($\text{M\&E} \rightarrow \text{Operations} \rightarrow \text{Finance}$).

### Phase 2: Field Verification
*Goal: Close the loop between digital data checks and physical field reality.*
* Supervisor **$20\%$ Spot-Check** logging module.
* Automated **$10\%$ Back-Check** random sampling engine per agent.
* Automated Original vs. Back-Check comparison dashboard feeding directly into the **Accuracy ($D_6$)** score.

### Phase 3: AI, Automation & Live Integrations
*Goal: Scale across all company tools and add conversational intelligence.*
* **"Ask the Data"** AI chat page (with PII stripping/anonymization).
* AI-assisted open-ended text quality checker (detecting gibberish and low-effort entries).
* Automated WhatsApp / SMS error alerts pushed directly to agents and supervisors.
* Live API / direct connectors for Google Forms, Zoho Forms, Zoho Sheet, and **Athena**.

---

## 8. Adoption Risks, Guardrails & 5-Week Pilot Metrics

### Biggest Risk & Day-1 Guardrail
* **Risk:** M&E or Operations will abandon the tool and return to Excel if the workflow feels complicated or if they doubt the accuracy of the calculations.
* **Guardrail:** Keep the interface self-explanatory and straightforward, and validate every DQA dimension formula ($D_1$–$D_6$) side-by-side against manual Excel checks until the team trusts the numbers $100\%$.

### How We’ll Know It Worked (5-Week Pilot)
1. **Efficiency:** M&E and analysts spend **at least $60\%$ less time** manually checking raw exports in Excel.
2. **Resolution Rate:** $80\%+$ of flagged agent errors are corrected while agents are still in the field, before datasets reach analysis.
3. **Adoption:** Operations and Finance adopt the **Payment Clearance Report** as the official sign-off gate for payouts, M&E certifies forms as **Field-Ready** prior to deployment, and analysts use the DQA Readiness Score as a standard pre-analysis check.

---

## 9. Expected Organizational Impact

* **Faster Turnaround:** Cuts data cleaning time dramatically by catching errors while agents are still in the field.
* **Preserved FarmEx Activity Linkage:** Enforcing constrained Agent IDs before deployment guarantees every Kobo, Google, and Zoho survey can be reliably linked back to **FarmEx** to track agent performance across activities.
* **Higher Data Credibility:** Establishes a transparent, verifiable DQA Readiness Score before any dataset—field or internal—is analyzed or shared with leadership.
* **Fairer, Auditable Field Management:** Replaces subjective verbal warnings with objective, evidence-based agent error scorecards and clear financial payout proof.
* **Institutional Memory:** Builds a standardized, repeatable M&E quality framework that scales across projects and data platforms.

---

## 10. Appendix: Product Discovery Q&A Summary

| # | Coaching Question | Key Product Decision |
|---|---|---|
| **1** | What are the top recurring data errors forcing agents back to the field? | Duplicate farmer records (different names, same phone/details), invalid Nigerian phone numbers, missing compulsory fields, bad GPS/field mapping, poor open-ended text, and unconstrained agent phone/email fields breaking **FarmEx** longitudinal linkage. |
| **2** | How does **FarmEx** relate to DataCert, and are farmers checked against FarmEx? | **FarmEx** profiles internal FBAs (unique ID = phone or email); external enumerators use an Excel onboarding list. DataCert does **not** pull survey data from FarmEx or re-check agents/farmers against FarmEx post-collection (walk-in/training farmers may not be on FarmEx). Instead, DataCert's **Pre-Deployment Form Readiness Gate** verifies that every Kobo, Google, or Zoho form enforces a working Agent-ID cascade/condition/dropdown before deployment—using the form + condition alone, with optional roster upload for typo checking. |
| **3** | Who receives error reports first, and what makes agents act on them? | Reports go to the tracking **M&E Officer**, who notifies the agent in the field. If the agent does not correct the errors, their **stipend/commission is paused** until resolved. |
| **4** | What is the exact pass/fail line for the DQA Readiness Score? | $95\% - 98\%+$ is the target pass line; $< 80\%$ (e.g., $50\% - 70\%$) signals major issues. The tool must include an **Overlook / Override** option so M&E officers can pass minor, easily fixable gaps (e.g., around $80\%$) when appropriate. |
| **5** | How are corrected submissions handled without double-counting, and how does payout sign-off work? | Rejected records are **archived/replaced** when clean data arrives so every respondent remains unique (matched via ID, phone, or email). Qualified agents are exported into a printable **Payment Clearance Report** sent from $\text{M\&E} \rightarrow \text{Operations} \rightarrow \text{Finance}$. |
| **6** | What is the biggest risk of adoption failure, and what extra value should be added? | **Complexity** and **mistrust of math** are the biggest adoption risks—the UI must be effortless and tested against Excel. Added an **"Ask the Data" AI Chat Page** so M&E and Operations can query any dataset in plain English. |
