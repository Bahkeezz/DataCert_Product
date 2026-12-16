export function auditDraftForm({
  parsedForm,
  formName = "",
  platform = "kobotoolbox",
  agentType = "both",
  rosterRows = null,
  options = {},
}) {
  // Advanced options; all on unless switched off.
  const checkSkipLogic = options.skipLogic !== false;
  const checkCascades = options.cascades !== false;
  const checkRequired = options.required !== false;

  if (!["kobotoolbox", "google_forms", "zoho_forms"].includes(platform)) {
    throw new Error("Unsupported form platform.");
  }
  if (!["internal_farmex", "external_excel", "both"].includes(agentType)) {
    throw new Error("Unsupported agent type.");
  }

  let questions = [];
  let choices = [];

  if (parsedForm.kind === "xlsform") {
    questions = parsedForm.surveyRows.map((row) => ({
      type: String(row.type || row.Type || row.field_type || "").trim(),
      name: String(row.name || row.Name || row.field_name || row.question_id || "").trim(),
      label: String(
        row.label ||
          row["label::English"] ||
          row["label::english"] ||
          row.Label ||
          row.question ||
          ""
      ).trim(),
      required: String(row.required || row.Required || "").trim().toLowerCase(),
      constraint: String(row.constraint || row.Constraint || row.validation || "").trim(),
      relevant: String(row.relevant || row.Relevant || row.skip_logic || "").trim(),
      calculation: String(row.calculation || row.Calculation || "").trim(),
    }));
    choices = parsedForm.choiceRows.map((row) => ({
      list_name: String(row.list_name || row["list name"] || row.list || "").trim(),
      name: String(row.name || row.value || row.id || "").trim(),
      label: String(row.label || row["label::English"] || row.label || "").trim(),
    }));
  } else if (parsedForm.kind === "json") {
    const rawItems = Array.isArray(parsedForm.data)
      ? parsedForm.data
      : Array.isArray(parsedForm.data?.fields)
        ? parsedForm.data.fields
        : Array.isArray(parsedForm.data?.questions)
          ? parsedForm.data.questions
          : Array.isArray(parsedForm.data?.items)
            ? parsedForm.data.items
            : [];
    questions = rawItems.map((item, i) => ({
      type: String(item.type || item.kind || "text").trim(),
      name: String(item.name || item.id || item.title || `q_${i + 1}`).trim(),
      label: String(item.label || item.title || item.name || "").trim(),
      required: item.required ? "yes" : "no",
      constraint: String(item.constraint || item.validation || item.pattern || "").trim(),
      relevant: String(item.relevant || item.condition || item.skip_logic || "").trim(),
      calculation: String(item.calculation || "").trim(),
      options: Array.isArray(item.options || item.choices) ? item.options || item.choices : [],
    }));
  }

  const meaningfulQuestions = questions.filter(
    (q) =>
      q.name &&
      !/^(begin_group|end_group|begin group|end group|begin_repeat|end_repeat|note)$/i.test(
        q.type
      )
  );

  const blockers = [];
  const warnings = [];

  if (meaningfulQuestions.length === 0) {
    blockers.push({
      rule: "FORM_STRUCTURE",
      severity: "blocker",
      message:
        "No valid survey questions found. Ensure your XLSForm has a 'survey' sheet with 'type' and 'name' columns, or a valid JSON schema.",
    });
  }

  // 1. Agent-ID Gate & Cascade Check (Hard Blocker)
  const agentField = meaningfulQuestions.find((q) => {
    const sig = `${q.name} ${q.label}`.toLowerCase();
    return /(agent_id|agent_phone|agent_email|fba_id|fba_phone|enumerator_id|enumerator_phone|interviewer_id|agent_code)/.test(
      sig
    );
  });

  let hasAgentIdGate = false;
  let agentGateNote = "";

  if (!agentField) {
    blockers.push({
      rule: "AGENT_ID_GATE",
      severity: "blocker",
      message:
        "Missing Agent Identifier field (e.g. agent_id, agent_phone, or enumerator_id). Add a gated Agent ID question before deployment to keep each response linked to the right agent or enumerator.",
    });
    agentGateNote = "No Agent ID field found in draft form.";
  } else {
    const tLower = agentField.type.toLowerCase();
    const isSelect =
      tLower.startsWith("select_one") ||
      tLower.includes("dropdown") ||
      tLower.includes("choice") ||
      (Array.isArray(agentField.options) && agentField.options.length > 0);
    const hasLookup =
      /pulldata\(|regex\(|in\(/i.test(agentField.constraint) ||
      /pulldata\(/i.test(agentField.calculation) ||
      Boolean(agentField.constraint);
    const hasCascade = meaningfulQuestions.some(
      (q) =>
        q !== agentField &&
        (q.relevant.toLowerCase().includes(agentField.name.toLowerCase()) ||
          q.calculation.toLowerCase().includes(agentField.name.toLowerCase()))
    );

    if (isSelect || hasLookup || hasCascade) {
      hasAgentIdGate = true;
      agentGateNote = `Field "${agentField.name}" enforces gated entry (${
        isSelect ? "constrained selection list" : "validation / cascade condition"
      }).`;
    } else {
      blockers.push({
        rule: "AGENT_ID_GATE",
        severity: "blocker",
        message: `Agent ID field "${agentField.name}" is an open free-text input with no dropdown, pulldata() lookup, or validation constraint. Agents can type mismatched phone/IDs.`,
      });
      agentGateNote = `Field "${agentField.name}" is unconstrained free text.`;
    }
  }

  // Optional Roster Typo Check
  let rosterChecked = false;
  if (rosterRows && rosterRows.length > 0 && agentField) {
    rosterChecked = true;
    const rosterIds = new Set(
      rosterRows
        .map((r) => String(r[0] || "").trim().toLowerCase())
        .filter(Boolean)
    );
    const listMatch = agentField.type.match(/select_one\s+([^\s]+)/i);
    const formChoiceIds = listMatch
      ? choices
          .filter((c) => c.list_name.toLowerCase() === listMatch[1].toLowerCase())
          .map((c) => c.name.toLowerCase())
      : Array.isArray(agentField.options)
        ? agentField.options.map((o) => String(o).trim().toLowerCase())
        : [];

    if (formChoiceIds.length > 0 && rosterIds.size > 0) {
      const unknownInForm = formChoiceIds.filter((id) => !rosterIds.has(id));
      if (unknownInForm.length > 0) {
        blockers.push({
          rule: "ROSTER_MISMATCH",
          severity: "blocker",
          message: `Optional roster check found ${unknownInForm.length} Agent ID(s) in the form not present in the uploaded roster: ${unknownInForm.slice(0, 5).join(", ")}.`,
        });
        hasAgentIdGate = false;
      }
    }
  }

  // 2. Mandatory Tracking Fields (Hard Blocker)
  const hasRespondentKey = meaningfulQuestions.some((q) => {
    const sig = `${q.name} ${q.label}`.toLowerCase();
    return /(farmer_id|farmer_phone|respondent_id|beneficiary_id|phone|email)/.test(
      sig
    );
  });
  const hasTimestamps = meaningfulQuestions.some((q) => {
    const sig = `${q.type} ${q.name}`.toLowerCase();
    return /(\b(start|end|today)\b|timestamp|submission_time|survey_date|datetime)/.test(
      sig
    );
  });
  const hasGps = meaningfulQuestions.some((q) => {
    const sig = `${q.type} ${q.name}`.toLowerCase();
    return /(geopoint|geoshape|geotrace|gps|latitude|longitude)/.test(sig);
  });

  const missingTracking = [];
  if (!hasRespondentKey) missingTracking.push("Unique Respondent Identifier (farmer_id, farmer_phone, or email)");
  if (!hasTimestamps) missingTracking.push("Start/End Timestamps or survey_date");
  if (!hasGps) missingTracking.push("GPS Coordinates (geopoint or lat/lon)");

  const hasTrackingFields = missingTracking.length === 0;
  if (!hasTrackingFields) {
    blockers.push({
      rule: "TRACKING_FIELDS",
      severity: "blocker",
      message: `Missing mandatory tracking fields: ${missingTracking.join("; ")}.`,
    });
  }

  // 3. Range & Nigerian Phone Format Constraints
  const numericFields = meaningfulQuestions.filter((q) =>
    /^(integer|decimal|number)$/i.test(q.type)
  );
  const unconstrainedNumeric = numericFields.filter(
    (q) =>
      /(age|plot|farm_size|hectare|yield|harvest)/i.test(`${q.name} ${q.label}`) &&
      !q.constraint
  );
  const phoneField = meaningfulQuestions.find((q) =>
    /(farmer_phone|phone|mobile)/i.test(`${q.name} ${q.label}`)
  );
  const phoneMissingConstraint = phoneField && !phoneField.constraint;

  let hasConstraints = true;
  if (unconstrainedNumeric.length > 0) {
    hasConstraints = false;
    warnings.push({
      rule: "RANGE_CONSTRAINTS",
      severity: "warning",
      message: `Numeric field(s) lacking min/max constraints: ${unconstrainedNumeric.map((q) => q.name).join(", ")}.`,
    });
  }
  if (phoneMissingConstraint) {
    hasConstraints = false;
    warnings.push({
      rule: "PHONE_CONSTRAINT",
      severity: "warning",
      message: `Phone field "${phoneField.name}" has no phone format validation regex or length constraint.`,
    });
  }

  // 4. Skip Logic Integrity
  const knownNames = new Set(meaningfulQuestions.map((q) => q.name));
  const brokenSkip = [];
  for (const q of checkSkipLogic ? meaningfulQuestions : []) {
    if (!q.relevant) continue;
    const refs = [...q.relevant.matchAll(/\$\{([a-zA-Z0-9_]+)\}/g)].map(
      (m) => m[1]
    );
    for (const ref of refs) {
      if (ref === q.name || !knownNames.has(ref)) {
        brokenSkip.push(`${q.name} references unknown/self field "\${${ref}}"`);
      }
    }
  }
  if (brokenSkip.length > 0) {
    blockers.push({
      rule: "SKIP_LOGIC",
      severity: "blocker",
      message: `Broken skip logic detected: ${brokenSkip.join("; ")}.`,
    });
  }

  // 4b. Cascade choices: every pick list a question uses must exist in the choices sheet
  if (checkCascades && parsedForm.kind === "xlsform" && choices.length > 0) {
    const listNames = new Set(choices.map((c) => c.list_name.toLowerCase()).filter(Boolean));
    const missingLists = [];
    for (const q of meaningfulQuestions) {
      const m = q.type.match(/^select_(?:one|multiple)\s+([^\s]+)/i);
      if (m && !listNames.has(m[1].toLowerCase())) {
        missingLists.push(`${q.name} (${m[1]})`);
      }
    }
    if (missingLists.length > 0) {
      blockers.push({
        rule: "CHOICE_LISTS",
        severity: "blocker",
        message: `These questions use a choice list that isn't in the choices sheet: ${missingLists.join(", ")}.`,
      });
    }
  }

  // 4c. Required fields: the agent ID and the farmer ID must be required
  if (checkRequired) {
    const keyQuestions = [
      agentField,
      meaningfulQuestions.find((q) =>
        /(farmer_id|farmer_phone|respondent_id|beneficiary_id)/.test(`${q.name} ${q.label}`.toLowerCase())
      ),
    ].filter(Boolean);
    const notRequired = keyQuestions.filter(
      (q) => !/^(yes|true|true\(\)|1)$/i.test(String(q.required || "").trim())
    );
    if (notRequired.length > 0) {
      warnings.push({
        rule: "REQUIRED_FIELDS",
        severity: "warning",
        message: `Make these questions required: ${notRequired.map((q) => q.name).join(", ")}.`,
      });
    }
  }

  // 5. Open-Ended Overload Warning
  const textFields = meaningfulQuestions.filter(
    (q) =>
      /^(text|string)$/i.test(q.type) &&
      !q.constraint &&
      q !== agentField &&
      q !== phoneField
  );
  if (
    meaningfulQuestions.length >= 4 &&
    textFields.length / meaningfulQuestions.length > 0.35
  ) {
    warnings.push({
      rule: "OPEN_ENDED_OVERLOAD",
      severity: "warning",
      message: `${textFields.length} of ${meaningfulQuestions.length} fields are unconstrained free-text. Convert repeated categories to select_one lists where possible.`,
    });
  }

  const status = blockers.length === 0 ? "certified" : "blocked";
  const allFindings = [...blockers, ...warnings];

  return {
    form_name: String(formName || "Draft Survey Form").trim(),
    platform,
    agent_type: agentType,
    has_agent_id_gate: hasAgentIdGate,
    has_tracking_fields: hasTrackingFields,
    has_constraints: hasConstraints,
    status,
    blockers: allFindings,
    checks_detail: {
      total_questions: meaningfulQuestions.length,
      agent_gate_note: agentGateNote,
      roster_checked: rosterChecked,
      has_respondent_key: hasRespondentKey,
      has_timestamps: hasTimestamps,
      has_gps: hasGps,
      options: { skipLogic: checkSkipLogic, cascades: checkCascades, required: checkRequired },
      blocker_count: blockers.length,
      warning_count: warnings.length,
    },
  };
}
