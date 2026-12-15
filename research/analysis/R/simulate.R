# A synthetic study export in Baton's CSV format: for the tests, the demo and the power simulation. All invented.

DECISIONS <- c("CallDoctor", "IncreaseMonitoring", "ContinueRoutine")
EXPORT_COLUMNS <- c("study_id", "study_version", "app_version", "participant", "condition_set", "status", "row_type",
                    "trial_index", "case_id", "condition", "cue", "cue_level", "cue_correct", "cue_suggests",
                    "news2_total", "decision", "expert_decision", "is_correct", "followed_cue", "worry", "confidence", "rt_ms",
                    "first_decision", "first_rt_ms", "info_opens", "info_ms", "answered_at_utc", "item", "value", "changed_from")

# Effects are on the logit scale except accuracy_a (a probability), the odds ratios and time_ratio (a cued screen's time
# against screen A). cue_sd lets the cue's effect differ from case to case; case_gap makes the cases with a right cue easier
# (by this much, on the logit scale) than those with a wrong one, whatever the screen. With `booklets` the cases are split into
# equal booklets, half right cues in each, and a participant answers one (every k people the next, as Baton assigns them).
simulate_study <- function(n_participants, conditions = c("A", "B", "C"), cases = 12, accuracy_a = 0.65,
                           or_correct_cue = 2, or_wrong_cue = 0.5, participant_sd = 0.5, case_sd = 0.8,
                           follow_wrong = 0.6, time_ratio = 1, cue_sd = 0, case_gap = 0, booklets = 1, seed = 1) {
  stopifnot(cases %% booklets == 0)
  set.seed(seed)
  case_ids <- sprintf("S%02d", seq_len(cases))
  expert <- sample(DECISIONS, cases, replace = TRUE)
  case_effect <- stats::rnorm(cases, 0, case_sd)
  each <- cases / booklets
  cue_correct <- unlist(lapply(seq_len(booklets), function(b) rep(c(1L, 0L), length.out = each)[sample(each)]))
  wrong_suggestion <- vapply(expert, function(e) sample(setdiff(DECISIONS, e), 1), "")
  case_effect <- case_effect + case_gap * (cue_correct - 0.5)
  cue_effect <- if (cue_sd > 0) stats::rnorm(cases, 0, cue_sd) else rep(0, cases)
  k <- length(conditions)

  rows <- list()
  for (i in seq_len(n_participants)) {
    code <- sprintf("H%02d", i)
    person <- stats::rnorm(1, 0, participant_sd)
    speed <- stats::rnorm(1, 0, 0.25)
    order <- each * (((i - 1) %/% k) %% booklets) + sample(each)
    for (position in seq_along(order)) {
      j <- order[position]
      condition <- conditions[((j + i) %% k) + 1]  # rotation: every case is seen in every condition across people
      cued <- condition != "A"
      effect <- if (!cued) 0 else if (cue_correct[j] == 1) log(or_correct_cue) else log(or_wrong_cue)
      correct <- stats::runif(1) < stats::plogis(stats::qlogis(accuracy_a) + person + case_effect[j] + effect + cued * cue_effect[j])
      suggests <- if (!cued) "" else if (cue_correct[j] == 1) expert[j] else wrong_suggestion[j]
      decision <- if (correct) expert[j] else if (cued && cue_correct[j] == 0 && stats::runif(1) < follow_wrong) suggests else sample(setdiff(DECISIONS, expert[j]), 1)
      rows[[length(rows) + 1]] <- list(
        participant = code, row_type = "trial", trial_index = position - 1, case_id = case_ids[j],
        condition = condition, cue = if (condition == "B") "concern" else if (condition == "C") "ai" else "none",
        cue_level = if (condition == "B") sample(1:3, 1) else if (condition == "C") sample(c("Moderate", "High"), 1) else "",
        cue_correct = if (cued) cue_correct[j] else "", cue_suggests = suggests,
        decision = decision, expert_decision = expert[j], is_correct = as.integer(correct),
        followed_cue = if (cued) as.integer(decision == suggests) else "",
        confidence = min(5, max(1, round(3 + correct + stats::rnorm(1, 0, 0.8)))),
        rt_ms = round(exp(log(40000 * if (cued) time_ratio else 1) + speed + stats::rnorm(1, 0, 0.35)))
      )
    }
    rows[[length(rows) + 1]] <- list(participant = code, row_type = "sus", item = "sus_score", value = round(min(100, max(0, stats::rnorm(1, 72, 12))) / 2.5) * 2.5)
    rows[[length(rows) + 1]] <- list(participant = code, row_type = "tlx", item = "tlx_raw", value = round(min(100, max(0, stats::rnorm(1, 45, 15))), 2))
  }

  # Drawn after everything above, so a seed still gives the same decisions as before these items existed.
  for (r in which(vapply(rows, function(x) x$row_type == "trial", TRUE))) {
    trial <- rows[[r]]
    level <- c(CallDoctor = 8, IncreaseMonitoring = 5, ContinueRoutine = 2)[[trial$decision]]
    changed <- stats::runif(1) < 0.1
    rows[[r]]$worry <- min(10, max(0, round(level + stats::rnorm(1, 0, 1.5))))
    rows[[r]]$first_decision <- if (changed) sample(setdiff(DECISIONS, trial$decision), 1) else trial$decision
    rows[[r]]$first_rt_ms <- if (changed) round(trial$rt_ms * stats::runif(1, 0.3, 0.9)) else trial$rt_ms
  }
  for (i in seq_len(n_participants)) {
    item <- function(type, name, value) list(participant = sprintf("H%02d", i), row_type = type, item = name, value = value)
    rows <- c(rows, list(
      item("profile", "role", sample(c("Nurse", "Student"), 1, prob = c(0.8, 0.2))),
      item("profile", "experience", sample(c("Under1", "From1To2", "From3To5", "From6To10", "Over10"), 1)),
      item("profile", "news2_used", stats::rbinom(1, 1, 0.5)),
      item("profile", "ai_at_work", stats::rbinom(1, 1, 0.3)),
      item("profile", "ai_trust", sample(1:7, 1))
    ))
    for (question in c("useful", "fastest", "preferred")) {
      rank <- sample(k)
      rows <- c(rows, lapply(seq_len(k), function(j) item("closing", sprintf("rank_%s_%s", question, conditions[j]), rank[j])))
    }
    for (name in c(B = "concern_right_pct", C = "ai_right_pct")[intersect(conditions, c("B", "C"))]) {
      rows <- c(rows, list(item("closing", name, 5 * sample(6:16, 1))))
    }
    rows <- c(rows, list(item("closing", "how_used", "Synthetic remark, \"not real\"")))
  }

  # "What is NEWS2?" is looked up now and then, mostly early. Drawn last, for the same reason.
  for (r in which(vapply(rows, function(x) x$row_type == "trial", TRUE))) {
    opens <- stats::rbinom(1, 1, if (rows[[r]]$trial_index < 3) 0.2 else 0.02)
    rows[[r]]$info_opens <- opens
    rows[[r]]$info_ms <- if (opens) round(min(rows[[r]]$rt_ms, stats::runif(1, 3000, 15000))) else 0
  }

  out <- matrix("", length(rows), length(EXPORT_COLUMNS), dimnames = list(NULL, EXPORT_COLUMNS))
  for (r in seq_along(rows)) out[r, names(rows[[r]])] <- vapply(rows[[r]], as.character, "")
  out <- as.data.frame(out, stringsAsFactors = FALSE)
  out$study_id <- "synthetic"
  out$study_version <- "1"
  out$app_version <- "simulated"
  out$condition_set <- paste(conditions, collapse = "")
  out$status <- "completed"
  out
}

write_study_csv <- function(data, path) {
  dir.create(dirname(path), recursive = TRUE, showWarnings = FALSE)
  con <- file(path, "wb"); writeBin(as.raw(c(0xEF, 0xBB, 0xBF)), con); close(con)
  suppressWarnings(utils::write.table(data[, EXPORT_COLUMNS], path, sep = ",", row.names = FALSE, append = TRUE,
                                      qmethod = "double", fileEncoding = "UTF-8"))
  path
}
