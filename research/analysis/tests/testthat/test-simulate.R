test_that("the simulated export reads back like a real one", {
  path <- write_study_csv(simulate_study(n_participants = 8, conditions = c("A", "B"), seed = 1), tempfile(fileext = ".csv"))
  data <- read_study(path)
  expect_equal(nlevels(droplevels(data$trials$participant)), 8)
  expect_equal(nrow(data$trials), 8 * 12)
  expect_equal(nrow(data$questionnaires), 8)
})

test_that("each participant sees every case once and the conditions are balanced", {
  sim <- simulate_study(n_participants = 6, conditions = c("A", "B", "C"), seed = 2)
  trials <- sim[sim$row_type == "trial", ]
  per <- table(trials$participant, trials$case_id)
  expect_true(all(per == 1))
  counts <- table(trials$participant, trials$condition)
  expect_true(all(counts == 4))
})

test_that("half of the cases carry a wrong cue", {
  sim <- simulate_study(n_participants = 4, seed = 3)
  cases <- unique(sim[sim$row_type == "trial" & sim$cue != "none", c("case_id", "cue_correct")])
  expect_equal(nrow(cases), 12)
  expect_equal(sum(cases$cue_correct == "0"), 6)
})

test_that("the same seed gives the same data", {
  expect_identical(simulate_study(4, seed = 9), simulate_study(4, seed = 9))
})
