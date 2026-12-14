# DataCert MVP Screens Plan

## MVP Screens Table

| # | Screen name | What the user must be able to do | Primary action (button text) | Which PRD Must it serves |
| :-: | :--- | :--- | :--- | :--- |
| 1 | **Pre-Deployment Form Checker** | Upload a draft Kobo, Google, or Zoho form to check tracking fields, constraints, skip logic, and the Agent-ID gate before launch. | `Check Form Readiness` | MUST 2 (Pre-Deployment Form Checker and Field-Ready Gate) |
| 2 | **Upload & Map Survey Data** | Connect a Kobo API token or upload a raw CSV/Excel export, confirm one-time column mapping, and pick the Unique Key (ID, Phone, or Email). | `Run DQA Check` | MUST 1 (Multi-Source Upload and Automated 6-Dimension DQA Percentage Engine) |
| 3 | **DQA Readiness Score Dashboard** | View the overall 0 to 100% Readiness Score (Green, Yellow, or Red gate), inspect all 6 dimension scores with Excel-verifiable math, and review flagged agents. | `Generate Agent Error Reports` | MUST 1 & MUST 3 (6-Dimension DQA Percentage Engine and Agent Error Reports) |
| 4 | **Agent Error & Payment Clearance** | Review itemized error rows per flagged agent, approve clean replacement records (Archive and Replace), and print the official Payment Clearance Report for Finance. | `Print Payment Clearance Report` | MUST 3 (Itemized Agent Error Reports, Archive and Replace, and Payment Clearance Report) |
