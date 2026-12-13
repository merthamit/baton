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

test_that("the simulated export has every item of the real one", {
  sim <- simulate_study(n_participants = 3, conditions = c("A", "B"), seed = 4)
  expect_equal(names(sim), EXPORT_COLUMNS)
  one <- sim[sim$participant == "H01", ]
  expect_setequal(one$item[one$row_type == "profile"], c("role", "experience", "news2_used", "ai_at_work", "ai_trust"))
  expect_setequal(one$item[one$row_type == "closing"],
                  c("rank_useful_A", "rank_useful_B", "rank_fastest_A", "rank_fastest_B", "rank_preferred_A", "rank_preferred_B",
                    "concern_right_pct", "how_used"))
  trials <- one[one$row_type == "trial", ]
  expect_true(all(as.numeric(trials$worry) %in% 0:10))
  expect_true(all(as.numeric(trials$first_rt_ms) <= as.numeric(trials$rt_ms)))
})

test_that("with booklets a participant answers one of them, and the whole file is covered on every screen", {
  sim <- simulate_study(n_participants = 9, conditions = c("A", "B", "C"), cases = 36, booklets = 3, seed = 5)
  trials <- sim[sim$row_type == "trial", ]
  expect_true(all(table(trials$participant) == 12))
  expect_true(all(tapply(trials$case_id, trials$participant, function(x) length(unique(x))) == 12))
  expect_equal(nrow(unique(trials[, c("case_id", "condition")])), 36 * 3)
  cued <- unique(trials[trials$condition == "B", c("case_id", "cue_correct")])
  expect_equal(unname(c(table((as.integer(sub("S", "", cued$case_id)) - 1) %/% 12, cued$cue_correct))), rep(6, 6))
})
