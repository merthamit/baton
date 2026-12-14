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
  table <- primary_table(data$trials)
  expect_true(all(c("screen", "term", "odds_ratio", "ci_low", "ci_high", "p_value", "notes") %in% names(table)))
  expect_equal(unique(table$screen), "B")
  expect_gt(table$odds_ratio[table$term == "g_right"], 1)
  expect_lt(table$odds_ratio[table$term == "g_wrong"], 1)
  expect_lt(table$p_value[table$term == "g_wrong"], 0.05)
})

test_that("a cue whose model cannot be fitted does not hide the other cue's coefficients", {
  trials <- sim_data(n_participants = 12, conditions = c("A", "B", "C"), seed = 8)$trials
  trials$is_correct[trials$condition != "B"] <- 1L  # screen C and screen A: every answer right
  expect_equal(unique(primary_table(trials)$screen), "B")
})

test_that("a fit problem is reported, not hidden", {
  data <- sim_data(n_participants = 6, conditions = c("A", "B"), participant_sd = 0, case_sd = 0, seed = 5)
  expect_true(any(nzchar(primary_table(data$trials)$notes)))
})

test_that("following a wrong cue is summarised by cue type", {
  data <- sim_data(n_participants = 12, conditions = c("A", "B", "C"), seed = 6)
  table <- wrong_cue_table(data$trials)
  expect_setequal(table$cue, c("concern", "ai"))
  expect_true(all(table$followed <= table$trials))
})

test_that("one call writes every table and none holds a participant code", {
  path <- write_study_csv(simulate_study(n_participants = 16, conditions = c("A", "B"), seed = 7), tempfile(fileext = ".csv"))
  printed <- utils::capture.output(out <- analyse(path, file.path(tempdir(), "analysis-out")))
  shares <- as.numeric(sub("progress ", "", grep("^progress ", printed, value = TRUE)))
  expect_length(shares, length(TESTS) + 3)  # the start, every test, the charts and the tables
  expect_equal(range(shares), c(0, 1))
  expect_false(is.unsorted(shares))
  for (name in c("summary.md", "accuracy.csv", "models.csv", "wrong_cue.csv", "rt.csv", "questionnaires.csv", "worry.csv", "screens.csv", "perceived.csv", "profile.csv")) {
    expect_true(file.exists(file.path(out, name)), info = name)
    expect_false(any(grepl("H0[0-9]", readLines(file.path(out, name), warn = FALSE))), info = name)
  }
  everything <- unlist(lapply(list.files(out, full.names = TRUE), readLines, warn = FALSE))
  expect_false(any(grepl("Synthetic remark", everything)))  # free text never reaches the output
  expect_true(any(grepl("odds ratio", readLines(file.path(out, "summary.md")), ignore.case = TRUE)))
})

test_that("every test has its share of the time, and a step without one still counts", {
  expect_setequal(names(STEP_SECONDS), c(vapply(TESTS, `[[`, "", "id"), "checks", "tables"))
  printed <- utils::capture.output(progress_of(c("main", "new"), c(main = 3))("main"))
  expect_equal(printed, c("progress 0.000", "progress 0.750"))
})

test_that("worry and changes of mind are summarised per arm", {
  trials <- data.frame(
    arm = factor(c("A", "A", "B-wrong"), levels = ARMS), worry = c(2, 6, 9), changed = c(FALSE, TRUE, FALSE)
  )
  table <- worry_table(trials)
  expect_equal(table$mean_worry[table$arm == "A"], 4)
  expect_equal(table$changed_rate[table$arm == "A"], 0.5)
  expect_equal(table$trials[table$arm == "B-wrong"], 1)
})

test_that("rankings give the mean rank and the first places of each screen", {
  closing <- data.frame(participant = c("x", "y"), rank_useful_A = c("2", "1"), rank_useful_B = c("1", "2"),
                        rank_fastest_A = c("1", "1"), rank_fastest_B = c("2", "2"),
                        rank_preferred_A = c("2", "2"), rank_preferred_B = c("1", "1"))
  table <- screen_table(closing)
  useful_a <- table[table$question == "useful" & table$condition == "A", ]
  expect_equal(useful_a$mean_rank, 1.5)
  expect_equal(useful_a$first_places, 1)
  expect_false("C" %in% table$condition)
})

test_that("how often a cue seemed right stands next to how often it was", {
  trials <- data.frame(cue = c("none", "concern", "concern", "concern", "concern"), cue_correct = c(NA, 1, 1, 0, 1))
  table <- perceived_table(trials, data.frame(participant = c("x", "y"), concern_right_pct = c("40", "60")))
  expect_equal(table$perceived_mean, 50)
  expect_equal(table$actual, 75)
})
