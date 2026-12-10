# Power by simulation: how often a study of n participants finds each effect (p < alpha, right direction).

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
      row <- function(term) table[table$term == term, ]
      right <- row(paste0(cue, "-correct")); wrong <- row(paste0(cue, "-wrong"))
      c(correct = nrow(right) == 1 && right$p_value < alpha && right$odds_ratio > 1,
        wrong = nrow(wrong) == 1 && wrong$p_value < alpha && wrong$odds_ratio < 1,
        notes = any(nzchar(table$notes)))
    }, logical(3))
    data.frame(participants = participants, simulations = nsim,
               power_correct_cue = mean(hits["correct", ]), power_wrong_cue = mean(hits["wrong", ]),
               fits_with_notes = mean(hits["notes", ]), conditions = paste(conditions, collapse = ""), cases = cases,
               accuracy_a = accuracy_a, or_correct_cue = or_correct_cue, or_wrong_cue = or_wrong_cue,
               participant_sd = participant_sd, case_sd = case_sd, alpha = alpha)
  }))
}
