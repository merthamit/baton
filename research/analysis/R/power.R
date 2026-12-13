# Power by simulation: how often the primary test finds each effect with n participants (Holm-corrected p < alpha, right direction).
# The _raw columns are the same without the correction. With an AI alert the columns describe the concern; the alert has the
# same assumed effects.

power_sim <- function(n = c(16, 20, 30, 40), nsim = 200, conditions = c("A", "B"), cases = 12, accuracy_a = 0.65,
                      or_correct_cue = 2, or_wrong_cue = 0.5, participant_sd = 0.5, case_sd = 0.8, alpha = 0.05,
                      cue_sd = 0, booklets = 1, seed = 42) {
  cue <- setdiff(conditions, "A")[1]
  do.call(rbind, lapply(n, function(participants) {
    hits <- vapply(seq_len(nsim), function(s) {
      sim <- simulate_study(participants, conditions, cases, accuracy_a, or_correct_cue, or_wrong_cue,
                            participant_sd, case_sd, cue_sd = cue_sd, booklets = booklets, seed = seed + 1000 * participants + s)
      path <- write_study_csv(sim, tempfile(fileext = ".csv"))
      on.exit(unlink(path))
      rows <- run_tests(read_study(path), Filter(function(t) t$label == "primary", TESTS))
      row <- function(kind) rows[rows$contrast == paste0(cue, "|A") & rows$part == kind, ]
      right <- row("right"); wrong <- row("wrong")
      found <- function(r, p, up) nrow(r) == 1 && isTRUE(r[[p]] < alpha && (r$estimate > 1) == up)
      c(correct = found(right, "p_holm", TRUE), wrong = found(wrong, "p_holm", FALSE),
        correct_raw = found(right, "p_raw", TRUE), wrong_raw = found(wrong, "p_raw", FALSE),
        notes = any(nzchar(rows$detail)))
    }, logical(5))
    data.frame(participants = participants, simulations = nsim,
               power_correct_cue = mean(hits["correct", ]), power_wrong_cue = mean(hits["wrong", ]),
               power_correct_cue_raw = mean(hits["correct_raw", ]), power_wrong_cue_raw = mean(hits["wrong_raw", ]),
               fits_with_notes = mean(hits["notes", ]), conditions = paste(conditions, collapse = ""), cases = cases,
               accuracy_a = accuracy_a, or_correct_cue = or_correct_cue, or_wrong_cue = or_wrong_cue,
               participant_sd = participant_sd, case_sd = case_sd, alpha = alpha,
               cue_sd = cue_sd, booklets = booklets)
  }))
}

# False alarms: how often a test finds at least one effect (Holm-corrected p < alpha) in studies where no cue does anything.
# `...` goes to simulate_study (booklets too): case_gap and cue_sd make the cases less kind to the models than the models assume.
false_alarms <- function(n = 28, nsim = 200, conditions = c("A", "B"), cases = 24, tests = c("main", "decision", "case_type", "following"),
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
