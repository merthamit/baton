sim_data <- function(...) {
  path <- write_study_csv(simulate_study(...), tempfile(fileext = ".csv"))
  read_study(path)
}

test_that("accuracy is counted per arm", {
  trials <- data.frame(
    arm = factor(c("A", "A", "B-correct", "B-wrong", "B-wrong"), levels = ARMS),
    is_correct = c(1L, 0L, 1L, 0L, 1L), confidence = c(3L, 4L, 5L, 2L, 3L), rt_ms = c(1, 2, 3, 4, 5)
  )
  table <- accuracy_table(trials)
  expect_equal(table$trials[table$arm == "A"], 2)
  expect_equal(table$correct[table$arm == "B-wrong"], 1)
  expect_equal(table$accuracy[table$arm == "B-correct"], 1)
  expect_false("C-correct" %in% table$arm)  # arms that did not run are left out
})

test_that("the primary model recovers a helpful right cue and a harmful wrong cue", {
  data <- sim_data(n_participants = 60, conditions = c("A", "B"), or_correct_cue = 4, or_wrong_cue = 0.25, seed = 4)
  fit <- primary_model(data$trials)
  table <- fit$table
  expect_true(all(c("term", "odds_ratio", "ci_low", "ci_high", "p_value", "notes") %in% names(table)))
  expect_gt(table$odds_ratio[table$term == "B-correct"], 1)
  expect_lt(table$odds_ratio[table$term == "B-wrong"], 1)
  expect_lt(table$p_value[table$term == "B-wrong"], 0.05)
})

test_that("a fit problem is reported, not hidden", {
  data <- sim_data(n_participants = 6, conditions = c("A", "B"), participant_sd = 0, case_sd = 0, seed = 5)
  fit <- primary_model(data$trials)
  expect_true(any(nzchar(fit$table$notes)))
})

test_that("following a wrong cue is summarised by cue type", {
  data <- sim_data(n_participants = 12, conditions = c("A", "B", "C"), seed = 6)
  table <- wrong_cue_table(data$trials)
  expect_setequal(table$cue, c("concern", "ai"))
  expect_true(all(table$followed <= table$trials))
})

test_that("one call writes every table and none holds a participant code", {
  path <- write_study_csv(simulate_study(n_participants = 16, conditions = c("A", "B"), seed = 7), tempfile(fileext = ".csv"))
  out <- analyse(path, file.path(tempdir(), "analysis-out"))
  for (name in c("summary.md", "accuracy.csv", "models.csv", "wrong_cue.csv", "rt.csv", "questionnaires.csv")) {
    expect_true(file.exists(file.path(out, name)), info = name)
    expect_false(any(grepl("H0[0-9]", readLines(file.path(out, name), warn = FALSE))), info = name)
  }
  expect_true(any(grepl("odds ratio", readLines(file.path(out, "summary.md")), ignore.case = TRUE)))
})
