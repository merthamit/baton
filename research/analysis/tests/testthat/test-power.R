test_that("power is a share of simulated studies, per sample size", {
  result <- power_sim(n = c(8, 12), nsim = 3, conditions = c("A", "B"), seed = 1)
  expect_equal(result$participants, c(8, 12))
  expect_true(all(result$power_correct_cue >= 0 & result$power_correct_cue <= 1))
  expect_true(all(result$power_wrong_cue >= 0 & result$power_wrong_cue <= 1))
  expect_equal(result$simulations, c(3, 3))
})

test_that("a large effect with many participants is found almost every time", {
  result <- power_sim(n = 60, nsim = 5, conditions = c("A", "B"), or_correct_cue = 1, or_wrong_cue = 0.15, seed = 2)
  expect_gte(result$power_wrong_cue, 0.8)
})

test_that("the assumptions travel with the result", {
  result <- power_sim(n = 8, nsim = 2, conditions = c("A", "B"), accuracy_a = 0.7, seed = 3)
  expect_equal(result$accuracy_a, 0.7)
  expect_true(all(c("or_correct_cue", "or_wrong_cue", "participant_sd", "case_sd", "cases") %in% names(result)))
})
