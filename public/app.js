const state = {
  health: null,
  live: null,
  matrix: null,
  reconcile: null,
  followups: null,
  renewals: null,
  ucr: null,
  packet: null,
  auditor: null,
  watch: null,
  watchSummary: null,
  eligibility: null,
  optimizer: null,
  profit: null,
  outreach: null,
};

const $ = (id) => document.getElementById(id);

document.querySelectorAll(".tab").forEach((button) => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((tab) => tab.classList.remove("active"));
    document.querySelectorAll(".panel").forEach((panel) => panel.classList.remove("active"));
    button.classList.add("active");
    $(button.dataset.tab).classList.add("active");
  });
});

async function load() {
  const [health, live, matrix, reconcile, followups, renewals, ucr, packet, auditor, watch, watchSummary, eligibility, optimizer, profit, outreach] = await Promise.all([
    get("/api/health"),
    get("/api/live/open-dental"),
    get("/api/matrix"),
    get("/api/matrix/reconcile"),
    get("/api/matrix/follow-ups"),
    get("/api/renewals"),
    get("/api/benchmarking/ucr?state=CA"),
    get("/api/renegotiation/packets/CA"),
    get("/api/pilots/ppo-auditor"),
    get("/api/pilots/credentialing-watch"),
    get("/api/pilots/credentialing-watch/summary"),
    get("/api/pilots/eligibility-precheck"),
    get("/api/pilots/ucr-optimizer"),
    get("/api/pilots/ppo-profitability"),
    get("/api/pilots/payer-outreach"),
  ]);

  $("banner").textContent = health.label;
  $("banner").className = `banner ${health.openDentalLive ? "live" : "not-live"}`;
  $("asof").innerHTML = `<div>As of ${health.asOf}</div><div>${health.origin}</div><div>${health.openDentalLive ? "Open Dental LIVE" : "Open Dental NOT LIVE"}</div>`;
  state.health = health;
  state.live = live;
  state.matrix = matrix;
  state.reconcile = reconcile;
  state.followups = followups;
  state.renewals = renewals;
  state.ucr = ucr;
  state.packet = packet;
  state.auditor = auditor;
  state.watch = watch;
  state.watchSummary = watchSummary;
  state.eligibility = eligibility;
  state.optimizer = optimizer;
  state.profit = profit;
  state.outreach = outreach;
  renderAll();
}

async function get(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} failed`);
  return response.json();
}

function renderAll() {
  renderOverview();
  renderMatrix();
  renderReconcile();
  renderFollowups();
  renderRenewals();
  renderUcr();
  renderPacket();
  renderAuditor();
  renderWatch();
  renderEligibility();
  renderOptimizer();
  renderProfit();
  renderOutreach();
}

function kpi(label, value) {
  return `<article class="kpi"><span>${label}</span><strong>${value ?? "—"}</strong></article>`;
}

function statusBadge(payload) {
  const live = payload?.isLive === true || payload?.dataStatus === "LIVE";
  return live ? `<span class="live-badge">LIVE</span>` : `<span class="not-live-badge">NOT LIVE</span>`;
}

function renderOverview() {
  const m = state.matrix.kpis;
  const r = state.reconcile;
  const n = state.renewals.kpis;
  const u = state.ucr.kpis;
  const counts = state.health.openDentalCounts;
  const clinics = state.live.clinics ?? [];
  $("overview").innerHTML = `
    <div class="kpis">
      ${kpi("Live clinics", counts?.clinics ?? clinics.length ?? m.offices)}
      ${kpi("Live carriers", counts?.carriers ?? "—")}
      ${kpi("Live plans", counts?.plans ?? "—")}
      ${kpi("Live fee schedules", counts?.feeSchedules ?? "—")}
      ${kpi("Active doctors", counts?.activeDoctors ?? "—")}
      ${kpi("Active hygienists", counts?.activeHygienists ?? "—")}
      ${kpi("Median days to effective", state.matrix.isLive ? m.medianTimeToEffectiveDays : "NOT LIVE")}
      ${kpi("Weighted % of UCR", state.ucr.isLive ? u.weightedPctOfUcr : "NOT LIVE")}
    </div>
    <div class="card">
      <h2>Open Dental live feed ${statusBadge(state.live)}</h2>
      <p>${escapeHtml(state.health.label)}</p>
      <p>Clinic Registry: <strong>${state.health.clinicRegistryLive ? "LIVE" : "NOT LIVE"}</strong>. Last refresh: <strong>${state.health.lastRefreshedAt ?? "n/a"}</strong>.</p>
      ${
        clinics.length === 0
          ? `<p class="empty">No live clinic rows are loaded.</p>`
          : table(
              ["Clinic", "Abbr", "City", "State", "Zip"],
              clinics.map((clinic) => [clinic.name, clinic.abbr, clinic.city, clinic.state, clinic.zip]),
            )
      }
    </div>
    <div class="card">
      <h2>Wave 1 operating picture ${statusBadge(state.matrix)}</h2>
      <p>SLA matrix, CAQH dates, and payer anniversary calendars stay NOT LIVE until Insurance Grid, Compliance OS, and Google Sheets are wired.</p>
      <p>SLA target is a median time-to-effective of 75 days or less. Current median: <strong>${m.medianTimeToEffectiveDays ?? "n/a"}</strong> (${m.medianMeetsTarget ? "meets target" : "above target"}).</p>
      <p>Submitted-date completeness: <strong>${r.submittedDateCompletenessPct}%</strong>. Approved tracker rows missing from the active grid: <strong>${r.approvedMissingFromGrid}</strong>.</p>
      <p>California packet flags <strong>${state.packet.summary.upcomingAnniversaries30}</strong> anniversaries inside 30 days and <strong>${state.packet.summary.highRiskRedlines}</strong> high-risk redlines.</p>
    </div>
    <div class="card">
      <h2>Wave 2 internal pilots</h2>
      <p>${statusBadge(state.auditor)} ${escapeHtml(state.auditor.label)}</p>
      <p>PPO auditor annualized leakage: <strong>${state.auditor.isLive ? money(state.auditor.kpis.annualizedLeakage) : "NOT LIVE"}</strong> across ${state.auditor.offices.join(", ") || "no live offices"}.</p>
      <p>${statusBadge(state.watch)} Credentialing watch production-stall risks: <strong>${state.watchSummary.counts.productionStallRisks}</strong>.</p>
      <p>${statusBadge(state.eligibility)} Next-day eligibility checks: <strong>${state.eligibility.isLive ? state.eligibility.kpis.totalChecks : "NOT LIVE"}</strong>.</p>
      <p>${statusBadge(state.optimizer)} UCR optimizer estimated annual pure-margin lift: <strong>${state.optimizer.isLive ? money(state.optimizer.kpis.annualMarginLift) : "NOT LIVE"}</strong>.</p>
      <p>${statusBadge(state.profit)} PPO drop-candidate plans: <strong>${state.profit.isLive ? state.profit.kpis.dropCandidates : "NOT LIVE"}</strong>. Conservative 35% attrition net annual impact: <strong>${state.profit.isLive ? money(state.profit.kpis.conservativeNetGain) : "NOT LIVE"}</strong>.</p>
      <p>${statusBadge(state.outreach)} Payer outreach drafts pending approval: <strong>${state.outreach.kpis.drafts}</strong> across <strong>${state.outreach.kpis.triggered}</strong> triggered contracts. Nothing is auto-sent.</p>
    </div>
  `;
}

function renderMatrix() {
  const offices = unique(state.matrix.rows.map((row) => row.office));
  const payers = unique(state.matrix.rows.map((row) => row.payer));
  $("matrix").innerHTML = `
    ${statusBadge(state.matrix)}
    <div class="kpis">
      ${kpi("Green", state.matrix.sla.counts.green)}
      ${kpi("Yellow", state.matrix.sla.counts.yellow)}
      ${kpi("Red", state.matrix.sla.counts.red)}
      ${kpi("Pending", state.matrix.kpis.pendingRows)}
    </div>
    <div class="card">
      <div class="toolbar">
        <input id="filter-provider" placeholder="Filter provider" />
        <select id="filter-office"><option value="">All clinics</option>${offices.map((office) => `<option>${office}</option>`).join("")}</select>
        <select id="filter-payer"><option value="">All payers</option>${payers.map((payer) => `<option>${payer}</option>`).join("")}</select>
        <select id="filter-sla">
          <option value="">All SLA bands</option>
          <option value="green">Green &lt; 45</option>
          <option value="yellow">Yellow 45–75</option>
          <option value="red">Red &gt; 75</option>
        </select>
      </div>
      <div id="matrix-table"></div>
    </div>
  `;
  ["filter-provider", "filter-office", "filter-payer", "filter-sla"].forEach((id) => {
    $(id).addEventListener("input", drawMatrixTable);
  });
  drawMatrixTable();
}

function drawMatrixTable() {
  const provider = $("filter-provider").value.toLowerCase();
  const office = $("filter-office").value;
  const payer = $("filter-payer").value;
  const sla = $("filter-sla").value;
  const rows = state.matrix.rows.filter((row) => {
    if (provider && !row.provider.toLowerCase().includes(provider)) return false;
    if (office && row.office !== office) return false;
    if (payer && row.payer !== payer) return false;
    if (sla && row.slaBand !== sla) return false;
    return true;
  });
  if (rows.length === 0) {
    $("matrix-table").innerHTML = `<p class="empty">No matrix rows match the current filters.</p>`;
    return;
  }
  $("matrix-table").innerHTML = `<p class="scroll-hint">Swipe sideways to see status, dates, and SLA.</p>${table(
    ["Provider", "Clinic", "Payer", "Plan", "Status", "Submitted", "Effective", "Days", "SLA"],
    rows.map((row) => [
      row.provider,
      row.office,
      row.payer,
      row.planName,
      row.activeStatus,
      row.submittedDate ?? "—",
      row.effectiveDate ?? "—",
      row.daysPending ?? "—",
      row.slaBand ? `<span class="pill ${row.slaBand}">${row.slaBand}</span>` : "—",
    ]),
  )}`;
}

function renderReconcile() {
  const r = state.reconcile;
  $("reconcile").innerHTML = `
    <span class="not-live-badge">NOT LIVE</span>
    <div class="kpis">
      ${kpi("Submitted-date completeness", `${r.submittedDateCompletenessPct}%`)}
      ${kpi("Approved missing from grid", r.approvedMissingFromGrid)}
      ${kpi("Unparseable dates", r.unparseableDateCount)}
      ${kpi("Status conflicts", r.conflictingActiveStatus)}
    </div>
    <div class="card">
      <h2>Tracker vs Insurance Grid</h2>
      ${table(
        ["Kind", "Provider", "Clinic", "Payer", "Detail"],
        r.discrepancies.map((item) => [item.kind, item.provider, item.office, item.payer, item.detail]),
      )}
    </div>
  `;
}

function renderFollowups() {
  $("followups").innerHTML = `
    <span class="not-live-badge">NOT LIVE</span>
    <div class="kpis">
      ${kpi("Queue total", state.followups.total)}
      ${kpi("Overdue", state.followups.overdue)}
      ${kpi("Upcoming 14 days", state.followups.upcoming)}
    </div>
    ${state.followups.groups
      .map(
        (group) => `
        <div class="card">
          <h3>${group.payer} · ${group.office}</h3>
          <p>${group.overdueCount} overdue · ${group.upcomingCount} upcoming</p>
          ${table(
            ["Provider", "Status", "Next follow-up", "Days", "Pending", "SLA", "Ref"],
            group.items.map((item) => [
              item.provider,
              item.currentStatus,
              item.nextFollowUpDate,
              item.daysUntilFollowUp,
              item.daysPending ?? "—",
              item.slaBand ? `<span class="pill ${item.slaBand}">${item.slaBand}</span>` : "—",
              item.referenceNumber,
            ]),
          )}
        </div>`,
      )
      .join("")}
  `;
}

function renderRenewals() {
  const k = state.renewals.kpis;
  $("renewals").innerHTML = `
    ${statusBadge(state.renewals)}
    <div class="kpis">
      ${kpi("Expired", k.expired)}
      ${kpi("30-day", k.due30)}
      ${kpi("60-day", k.due60)}
      ${kpi("90-day", k.due90)}
      ${kpi("Missing CAQH ID", k.missingCaqhId)}
    </div>
    <div class="card">
      <h2>CAQH, license, DEA, malpractice, payer recredentialing</h2>
      ${table(
        ["Tier", "Provider", "Kind", "Subject", "Due", "Days", "Notes"],
        state.renewals.items.map((item) => [
          `<span class="pill ${tierClass(item.alertTier)}">${item.alertTier}</span>`,
          item.provider,
          item.kind,
          item.subject,
          item.dueDate ?? "—",
          item.daysUntilDue ?? "—",
          item.notes,
        ]),
      )}
    </div>
  `;
}

function renderUcr() {
  const rows = state.ucr.rows.filter((row) => row.pctOfUcr != null).slice(0, 12);
  $("ucr").innerHTML = `
    ${statusBadge(state.ucr)}
    <div class="kpis">
      ${kpi("Median % of UCR", state.ucr.kpis.medianPctOfUcr)}
      ${kpi("Weighted % of UCR", state.ucr.kpis.weightedPctOfUcr)}
      ${kpi("Missing fees", state.ucr.kpis.missingFees)}
      ${kpi("Incorrect fees", state.ucr.kpis.incorrectFees)}
    </div>
    <div class="card">
      <h2>Contracted fees as % of UCR</h2>
      <div class="bars">
        ${rows
          .map(
            (row) => `
          <div class="bar-row">
            <span>${row.payer} ${row.cdtCode}</span>
            <div class="bar"><i style="width:${Math.min(row.pctOfUcr, 100)}%"></i></div>
            <span>${row.pctOfUcr}%</span>
          </div>`,
          )
          .join("")}
      </div>
    </div>
    <div class="card">
      <h2>Portfolio uplift scenarios</h2>
      ${table(
        ["Scenario", "Current $", "Scenario $", "Uplift $", "Uplift %"],
        state.ucr.scenarios.map((scenario) => [
          scenario.name,
          money(scenario.currentPortfolioRevenue),
          money(scenario.scenarioPortfolioRevenue),
          money(scenario.upliftDollars),
          `${scenario.upliftPct}%`,
        ]),
      )}
    </div>
    <div class="card">
      <h2>Fee schedule detail</h2>
      ${table(
        ["Payer", "Plan", "Type", "CDT", "Contracted", "UCR", "% UCR", "Variance", "Flags"],
        state.ucr.rows.map((row) => [
          row.payer,
          row.planName,
          row.planType,
          row.cdtCode,
          row.contractedFee ?? "missing",
          row.ucrFee ?? "—",
          row.pctOfUcr ?? "—",
          row.dollarVariance ?? "—",
          row.flags.join(", ") || "—",
        ]),
      )}
    </div>
  `;
}

function renderPacket() {
  const p = state.packet;
  $("packet").innerHTML = `
    <span class="not-live-badge">NOT LIVE</span>
    <div class="kpis">
      ${kpi("30-day anniversaries", p.summary.upcomingAnniversaries30)}
      ${kpi("60-day anniversaries", p.summary.upcomingAnniversaries60)}
      ${kpi("High-risk redlines", p.summary.highRiskRedlines)}
      ${kpi("CDT targets", p.summary.prioritizedCdtTargets)}
    </div>
    <div class="card">
      <h2>California anniversary calendar</h2>
      ${table(
        ["Payer", "Plan", "Anniversary", "Days", "Window", "Status"],
        p.anniversaries.map((row) => [row.payer, row.planName, row.anniversaryDate, row.daysUntil, row.window, row.negotiationStatus]),
      )}
    </div>
    <div class="card">
      <h2>Markdown export</h2>
      <pre class="packet">${escapeHtml(p.markdown)}</pre>
    </div>
  `;
}

function renderAuditor() {
  const a = state.auditor;
  $("auditor").innerHTML = `
    ${statusBadge(a)}
    <p class="demo-label">${escapeHtml(a.label)}</p>
    <div class="kpis">
      ${kpi("Pilot offices", a.offices.join(", "))}
      ${kpi("Underpaid lines", a.kpis.underpaidLines)}
      ${kpi("Systematic groups", a.kpis.systematicGroups)}
      ${kpi("One-off groups", a.kpis.oneOffGroups)}
      ${kpi("Annualized leakage", money(a.kpis.annualizedLeakage))}
    </div>
    <div class="card">
      <h2>PPO Underpayment Auditor (4-Office Pilot)</h2>
      <p>Compares de-identified posted EOB/ERA amounts with contracted PPO fees. No patient identifiers.</p>
      ${table(
        ["Class", "Payer", "CDT", "Office", "Underpaid", "Lines", "Variance", "Reason"],
        [...a.systematic, ...a.oneOffs].map((row) => [
          row.classification,
          row.payer,
          row.cdtCode,
          row.office,
          row.underpaidCount,
          row.lineCount,
          money(row.totalVariance),
          row.reason,
        ]),
      )}
    </div>
    <div class="card">
      <h2>Top renegotiation targets</h2>
      ${table(
        ["Rank", "Payer", "CDT", "Office", "Systematic leakage", "UCR gap", "Score"],
        a.renegotiationTargets.slice(0, 12).map((row) => [
          row.rank,
          row.payer,
          row.cdtCode,
          row.office,
          money(row.systematicLeakageAnnualized),
          money(row.contractedVsUcrGap),
          money(row.combinedScore),
        ]),
      )}
    </div>
    <div class="card">
      <h2>Annualized leakage by office</h2>
      ${table(
        ["Office", "Observed", "Annualized", "Months"],
        a.leakage.byOffice.map((row) => [row.key, money(row.observedLeakage), money(row.annualizedLeakage), row.serviceMonths]),
      )}
    </div>
  `;
}

function renderWatch() {
  const w = state.watch;
  const s = state.watchSummary;
  $("watch").innerHTML = `
    ${statusBadge(w)}
    <p class="demo-label">${escapeHtml(w.label)}</p>
    <div class="kpis">
      ${kpi("Expired", s.counts.expired)}
      ${kpi("30-day", s.counts.due30)}
      ${kpi("60-day", s.counts.due60)}
      ${kpi("90-day", s.counts.due90)}
      ${kpi("Stalled red", s.counts.stalledRed)}
      ${kpi("Production-stall risks", s.counts.productionStallRisks)}
    </div>
    <div class="card">
      <h2>Credentialing & Expiration Watch</h2>
      <p>CAQH 120-day cycle, PPO enrollments, licenses, DEA, and malpractice. Stalled packets: yellow &gt; 45 days, red &gt; 75 days, plus overdue 14-day follow-up.</p>
      ${table(
        ["Tier", "Stall", "Provider", "Role", "Office", "Category", "Subject", "Days", "Action"],
        w.items.slice(0, 40).map((item) => [
          `<span class="pill ${tierClass(item.alertTier)}">${item.alertTier}</span>`,
          item.stallBand ? `<span class="pill ${item.stallBand}">${item.stallBand}</span>` : "—",
          item.provider,
          item.role,
          item.office ?? "—",
          item.category,
          item.subject,
          item.daysUntilDue ?? item.daysPending ?? "—",
          item.recommendedAction,
        ]),
      )}
    </div>
    <div class="card">
      <h2>Top production-stall risks</h2>
      ${table(
        ["Rank", "Provider", "Office", "Score", "Impact", "Owner action"],
        s.topProductionStallRisks.map((row) => [
          row.rank,
          row.provider,
          row.office ?? "—",
          row.riskScore,
          row.payerImpact,
          row.recommendedAction,
        ]),
      )}
    </div>
  `;
}

function renderEligibility() {
  const e = state.eligibility;
  $("eligibility").innerHTML = `
    ${statusBadge(e)}
    <p class="demo-label">${escapeHtml(e.label)}</p>
    <div class="kpis">
      ${kpi("Next-day checks", e.kpis.totalChecks)}
      ${kpi("Lapsed coverage", e.kpis.lapsedCoverage)}
      ${kpi("Unverified", e.kpis.unverifiedCoverage)}
      ${kpi(`$${e.minRemaining}+ unused`, e.kpis.unusedBenefits500)}
      ${kpi("Remaining benefits pool", money(e.kpis.remainingBenefitsPool))}
      ${kpi("Deductible met", e.kpis.deductibleMet)}
    </div>
    <div class="card">
      <h2>Next-Day Eligibility Pre-Check (4-Office Pilot)</h2>
      <p>Internal front-desk queue for ${e.nextDay}. Records use appointment and chart tokens only. This view never sends patient-facing messages.</p>
      ${table(
        ["Office", "Checks", "Lapsed", "Unverified", `$${e.minRemaining}+`, "Remaining pool", "Deductible met"],
        e.byOffice.map((row) => [
          row.office,
          row.totalChecks,
          row.lapsedCoverage,
          row.unverifiedCoverage,
          row.unusedBenefits500,
          money(row.remainingBenefitsPool),
          row.deductibleMet,
        ]),
      )}
    </div>
    <div class="card">
      <h2>Front-desk coverage alerts</h2>
      ${e.frontDeskQueue.length === 0 ? `<p class="empty">No lapsed or unverified coverage in the next-day queue.</p>` : e.frontDeskQueue
        .map(
          (item) => `
          <article class="queue-item">
            <h3>${item.office} · ${item.appointmentTime} · ${item.coverageStatus}</h3>
            <p>${item.apptToken} · ${item.chartToken} · ${item.payer}</p>
            <ul>${item.checklist.map((step) => `<li>${step}</li>`).join("")}</ul>
          </article>`,
        )
        .join("")}
    </div>
    <div class="card">
      <h2>High-value unused benefits ($${e.minRemaining}+)</h2>
      ${table(
        ["Rank", "Office", "Time", "Appt token", "Chart token", "Payer", "Remaining", "Pending tx", "Score"],
        e.unusedBenefits.map((row) => [
          row.rank,
          row.office,
          row.appointmentTime,
          row.apptToken,
          row.chartToken,
          row.payer,
          money(row.remainingBenefits),
          row.pendingTreatmentValue == null ? "—" : money(row.pendingTreatmentValue),
          row.conversionScore,
        ]),
      )}
    </div>
  `;
}

function renderOptimizer() {
  const o = state.optimizer;
  $("optimizer").innerHTML = `
    ${statusBadge(o)}
    <p class="demo-label">${escapeHtml(o.label)}</p>
    <div class="kpis">
      ${kpi("Offices", o.kpis.offices)}
      ${kpi("Top-25 CDT codes", o.kpis.cdtCodes)}
      ${kpi("Lift recommendations", o.kpis.liftCount)}
      ${kpi("Hold", o.kpis.holdCount)}
      ${kpi("Below PPO ceiling", o.kpis.belowPpoCeiling)}
      ${kpi("Annual margin lift", money(o.kpis.annualMarginLift))}
    </div>
    <div class="card">
      <h2>Annual UCR & Top-25 CDT Optimizer (10 Offices)</h2>
      <p>Read-only internal model. Safe ${o.targetLiftPct}% lifts are capped at the local ${o.guardrailPercentile}th zip percentile unless current UCR sits below the contracted PPO ceiling. Codes already above the target percentile are Hold.</p>
      ${table(
        ["Office", "Zip", "Codes", "Lift", "Hold", "Annual margin lift"],
        o.byOffice.map((row) => [row.key, o.rows.find((item) => item.office === row.key)?.zip ?? "—", row.codes, row.liftCount, row.holdCount, money(row.annualMarginLift)]),
      )}
    </div>
    <div class="card">
      <h2>Category rollup</h2>
      ${table(
        ["Category", "Codes", "Lift", "Hold", "Annual margin lift"],
        o.byCategory.map((row) => [row.key, row.codes, row.liftCount, row.holdCount, money(row.annualMarginLift)]),
      )}
    </div>
    <div class="card">
      <h2>Top recommended lifts</h2>
      ${table(
        ["Office", "CDT", "Category", "Current UCR", "P80", "PPO ceiling", "Action", "Lift %", "Recommended", "Annual lift", "Reason"],
        o.rows
          .filter((row) => row.action === "lift")
          .sort((a, b) => b.annualMarginLift - a.annualMarginLift)
          .slice(0, 25)
          .map((row) => [
            row.office,
            row.cdtCode,
            row.category,
            money(row.currentUcr),
            money(row.p80),
            row.ppoCeiling == null ? "—" : money(row.ppoCeiling),
            row.action,
            `${row.appliedLiftPct}%`,
            money(row.recommendedFee),
            money(row.annualMarginLift),
            row.reason,
          ]),
      )}
    </div>
  `;
}

function renderProfit() {
  const p = state.profit;
  $("profit").innerHTML = `
    ${statusBadge(p)}
    <p class="demo-label">${escapeHtml(p.label)}</p>
    <div class="kpis">
      ${kpi("Plans", p.kpis.plans)}
      ${kpi("Drop candidates", p.kpis.dropCandidates)}
      ${kpi("Renegotiate first", p.kpis.renegotiateFirst)}
      ${kpi("Retain", p.kpis.retain)}
      ${kpi("Active volume", p.kpis.activePatientVolume)}
      ${kpi("35% attrition net gain", money(p.kpis.conservativeNetGain))}
    </div>
    <div class="card">
      <h2>PPO Profitability & Drop Simulator (10 Offices)</h2>
      <p>Read-only internal ranking by write-off %, net reimbursement per chair-hour, and aggregate active volume. No patient identifiers and no patient-facing sends.</p>
      ${table(
        ["Rank", "Office", "Plan", "Write-off %", "Net $/chair-hour", "Volume", "Chair-hours", "Tier", "Reason"],
        p.plans.map((row) => [
          row.rank,
          row.office,
          `${row.payer} · ${row.planName}`,
          `${row.writeOffPct}%`,
          money(row.netPerChairHour),
          row.activePatientVolume,
          row.totalChairHours,
          row.tier,
          row.reason,
        ]),
      )}
    </div>
    <div class="card">
      <h2>Attrition scenarios</h2>
      <p>Higher attrition can show a larger modeled gain when freed chair-hours are backfilled at retained-plan net $/chair-hour. Break-even retention is the share of current volume that must stay on an OON/UCR fee to match today's net collections. A 0% break-even means chair-hour backfill alone already covers current drop-candidate collections. Break-even does not change with the scenario attrition rate.</p>
      ${table(
        ["Scenario", "Attrition %", "OON retention %", "Backfill %", "Current net", "Scenario net", "Net gain", "Hours freed", "Break-even retention %"],
        p.scenarios.map((row) => [
          row.name,
          row.attritionPct,
          row.oonRetentionPct,
          row.backfillPct,
          money(row.currentNetCollected),
          money(row.scenarioNetRevenue),
          money(row.netAnnualGain),
          row.chairHoursFreed,
          row.breakEvenRetentionPct ?? "—",
        ]),
      )}
    </div>
    <div class="card">
      <h2>Per-office breakdown</h2>
      ${table(
        ["Office", "Plans", "Drop", "Renegotiate", "Retain", "Net collected", "Volume", "35% net gain"],
        p.byOffice.map((row) => [
          row.office,
          row.plans,
          row.dropCandidates,
          row.renegotiateFirst,
          row.retain,
          money(row.netCollected),
          row.activePatientVolume,
          money(row.conservativeNetGain),
        ]),
      )}
    </div>
  `;
}

function table(headers, rows) {
  return `<table><thead><tr>${headers.map((header) => `<th>${header}</th>`).join("")}</tr></thead><tbody>${rows
    .map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join("")}</tr>`)
    .join("")}</tbody></table>`;
}

function unique(values) {
  return [...new Set(values)].sort();
}

function renderOutreach() {
  const o = state.outreach;
  $("outreach").innerHTML = `
    ${statusBadge(o)}
    <p class="demo-label">${escapeHtml(o.label)}</p>
    <div class="kpis">
      ${kpi("Triggered", o.kpis.triggered)}
      ${kpi("90-day", o.kpis.window90)}
      ${kpi("60-day", o.kpis.window60)}
      ${kpi("30-day", o.kpis.window30)}
      ${kpi("14-day", o.kpis.window14)}
      ${kpi("Stalled", o.kpis.stalled)}
      ${kpi("Drafts", o.kpis.drafts)}
    </div>
    <div class="card">
      <h2>Payer Renewal Outreach Queue</h2>
      <p>Internal draft queue only. Sequences are ready for approval and are never auto-sent from this application.</p>
      ${table(
        ["Rank", "State", "Payer", "Plan", "Anniversary", "Days", "Window", "Stage", "Stalled", "POC"],
        o.items.map((item) => [
          item.rank,
          item.state,
          item.payer,
          item.planName,
          item.anniversaryDate,
          item.daysUntilRenewal,
          item.windowDays ?? "—",
          item.stage,
          item.stalled ? "yes" : "no",
          `${item.pocRole} · ${item.pocContact}`,
        ]),
      )}
    </div>
    ${o.items
      .map(
        (item) => `
        <div class="card">
          <h2>${item.payer} · ${item.planName} · ${item.stage}</h2>
          <p>${item.packetSummary} Packet: <a href="${item.packetPath}">${item.packetPath}</a></p>
          <p>UCR gap ${item.contractedVsUcrGapPct == null ? "pending packet stats" : `${item.contractedVsUcrGapPct}%`} · target lift ${item.targetLiftPct}% · top CDT ${item.topUnderpaidCdt.join(", ") || "see packet"}</p>
          <div class="draft-actions">
            <button type="button" class="copy-btn" data-export="${item.rank}">Export drafts</button>
          </div>
          ${item.drafts
            .map(
              (draft, index) => `
              <article class="draft-card">
                <h3>${draft.kind} · ${draft.status}</h3>
                <p><strong>${escapeHtml(draft.subject)}</strong></p>
                <textarea readonly id="draft-${item.rank}-${index}">${escapeHtml(draft.body)}</textarea>
                <div class="draft-actions">
                  <button type="button" class="copy-btn" data-copy="draft-${item.rank}-${index}">Copy draft</button>
                </div>
              </article>`,
            )
            .join("")}
        </div>`,
      )
      .join("")}
  `;
  document.querySelectorAll("[data-export]").forEach((button) => {
    button.addEventListener("click", () => {
      const item = o.items.find((row) => String(row.rank) === button.dataset.export);
      if (!item) return;
      const text = item.drafts.map((draft) => `${draft.subject}\n\n${draft.body}`).join("\n\n-----\n\n");
      const blob = new Blob([text], { type: "text/plain" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${item.payer.replace(/\s+/g, "-").toLowerCase()}-outreach-drafts.txt`;
      link.click();
      URL.revokeObjectURL(url);
      button.textContent = "Exported";
    });
  });
  document.querySelectorAll("[data-copy]").forEach((button) => {
    button.addEventListener("click", async () => {
      const field = $(button.dataset.copy);
      if (!field) return;
      try {
        await navigator.clipboard.writeText(field.value);
        button.textContent = "Copied";
      } catch {
        field.select();
        button.textContent = "Select and copy";
      }
    });
  });
}

function money(value) {
  return `$${Number(value).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function tierClass(tier) {
  if (tier === "EXPIRED") return "EXPIRED";
  if (tier === "30-day") return "t30";
  if (tier === "60-day") return "t60";
  if (tier === "90-day") return "t90";
  return "green";
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
}

load().catch((error) => {
  $("banner").textContent = `Dashboard failed to load: ${error.message}`;
});
