# Power by simulation: how often a study of n participants finds each effect (Holm-corrected p < alpha, right direction).
# The _raw columns are the same without the correction. With an AI alert the columns describe the concern; the alert has the
# same assumed effects.

power_sim <- function(n = c(16, 20, 30, 40), nsim = 200, conditions = c("A", "B"), cases = 12, accuracy_a = 0.65,
                      or_correct_cue = 2, or_wrong_cue = 0.5, participant_sd = 0.5, case_sd = 0.8, alpha = 0.05,
                      seed = 42) {
  cue <- setdiff(conditions, "A")[1]
  do.call(rbind, lapply(n, function(participants) {
    hits <- vapply(seq_len(nsim), function(s) {
      sim <- simulate_study(participants, conditions, cases, accuracy_a, or_correct_cue, or_wrong_cue,
                            participant_sd, case_sd, seed = seed + 1000 * participants + s)
      path <- write_study_csv(sim, tempfile(fileext = ".csv"))
      on.exit(unlink(path))
      table <- primary_model(read_study(path)$trials)$table
      table <- table[table$term != "A (intercept)", ]
      table$p_holm <- stats::p.adjust(table$p_value, "holm")
      row <- function(term) table[table$term == term, ]
      right <- row(paste0(cue, "-correct")); wrong <- row(paste0(cue, "-wrong"))
      found <- function(r, p, up) nrow(r) == 1 && r[[p]] < alpha && (r$odds_ratio > 1) == up
      c(correct = found(right, "p_holm", TRUE), wrong = found(wrong, "p_holm", FALSE),
        correct_raw = found(right, "p_value", TRUE), wrong_raw = found(wrong, "p_value", FALSE),
        notes = any(nzchar(table$notes)))
    }, logical(5))
    data.frame(participants = participants, simulations = nsim,
               power_correct_cue = mean(hits["correct", ]), power_wrong_cue = mean(hits["wrong", ]),
               power_correct_cue_raw = mean(hits["correct_raw", ]), power_wrong_cue_raw = mean(hits["wrong_raw", ]),
               fits_with_notes = mean(hits["notes", ]), conditions = paste(conditions, collapse = ""), cases = cases,
               accuracy_a = accuracy_a, or_correct_cue = or_correct_cue, or_wrong_cue = or_wrong_cue,
               participant_sd = participant_sd, case_sd = case_sd, alpha = alpha)
  }))
}

# False alarms: how often a test finds at least one effect (Holm-corrected p < alpha) in studies where no cue does anything.
# `...` goes to simulate_study: case_gap and cue_sd make the cases less kind to the models than the models assume.
false_alarms <- function(n = 28, nsim = 200, conditions = c("A", "B"), cases = 24, tests = c("decision", "case_type", "following"),
                         alpha = 0.05, seed = 42, ...) {
  specs <- Filter(function(t) t$id %in% tests, TESTS)
  hits <- vapply(seq_len(nsim), function(s) {
    path <- write_study_csv(simulate_study(n, conditions, cases, or_correct_cue = 1, or_wrong_cue = 1, follow_wrong = 0, seed = seed + s, ...),
                            tempfile(fileext = ".csv"))
    on.exit(unlink(path))
    rows <- run_tests(read_study(path), specs)
    vapply(specs, function(t) any(rows$p_holm[rows$test == t$id & rows$part != "overall"] < alpha, na.rm = TRUE), TRUE)
  }, logical(length(specs)))
  data.frame(test = vapply(specs, `[[`, "", "id"), participants = n, simulations = nsim, false_alarms = rowMeans(matrix(hits, length(specs))))
}
