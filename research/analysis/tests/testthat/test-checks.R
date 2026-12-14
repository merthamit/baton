made_up <- function(...) {
  path <- write_study_csv(simulate_study(...), tempfile(fileext = ".csv"))
  on.exit(unlink(path))
  read_study(path)
}
only <- function(...) Filter(function(t) t$id %in% c(...), TESTS)
at <- function(rows, part, contrast) rows[rows$part == part & rows$contrast == contrast, ]

test_that("every assumption of the plan has a row, and data made to fit the models raise few warnings", {
  data <- made_up(36, c("A", "B", "C"), cases = 24, seed = 5)
  rows <- run_tests(data, only("assumptions"))
  expect_setequal(unique(rows$part), c("main:B", "main:C", "time:first", "time:last", "worry", "confidence", "perceived:concern", "perceived:ai",
                                       "people:B|A", "people:C|A"))
  expect_true(all(rows$status == "ok" & is.finite(rows$p_raw)))
  expect_gt(at(rows, "confidence", "same_odds")$p_raw, 0.01)
  expect_gt(at(rows, "time:last", "residuals_normal")$p_raw, 0.01)  # simulated as log-normal, with the same spread everywhere
  expect_gt(at(rows, "time:last", "spread_even")$p_raw, 0.01)
})

test_that("the bars of the differences are centred on 0 and count everybody", {
  h <- bars(c(-2, -1, -1, 0, 0, 0, 1, 2), "useful:B|A")
  expect_equal(h$x, -2:2)
  expect_equal(h$y, c(1, 2, 3, 1, 1))
  set.seed(3)
  v <- rnorm(72, 4, 9)
  h <- bars(v, "perceived:ai")
  expect_equal(sum(h$y), 72)
  expect_true(any(abs(h$x) < 1e-9))
  expect_true(all(sapply(v, function(one) sum(one >= h$low & one < h$high) == 1)))
})

test_that("broken assumptions are seen", {
  data <- made_up(36, c("A", "B"), cases = 24, seed = 6)
  late <- data$trials$participant %in% levels(data$trials$participant)[1:4] & data$trials$trial_index < 6
  data$trials$rt_ms[late] <- data$trials$rt_ms[late] * 60
  people <- data$closing$participant
  shown <- data$trials[data$trials$cue == "concern", ]
  actual <- 100 * tapply(shown$cue_correct, as.character(shown$participant), mean)[people]
  data$closing$concern_right_pct <- as.character(actual + stats::qexp(stats::ppoints(36)) * 10)
  rows <- run_tests(data, only("assumptions"))
  expect_lt(at(rows, "time:last", "residuals_normal")$p_raw, 0.001)
  expect_lt(at(rows, "perceived:concern", "symmetric")$p_raw, 0.05)
})

test_that("the symmetry check keeps its error rate on symmetric differences", {
  set.seed(9)
  p <- replicate(300, symmetry(rnorm(40), draws = 200)$p)
  expect_lt(mean(p < 0.05), 0.09)
  expect_lt(symmetry(rexp(60), draws = 500)$p, 0.05)
})

test_that("the second analyses find the same made-up effect as the first ones", {
  data <- made_up(36, c("A", "B", "C"), cases = 24, time_ratio = 1.5, seed = 7)
  rows <- run_tests(data, only("time_people", "signs", "confidence_mean", "worry_mean"))
  slower <- rows[rows$test == "time_people" & rows$part == "last", ]
  expect_true(all(slower$ci_low > 1 & slower$ci_low < 1.5 & slower$ci_high > 1.5))
  worry <- rows[rows$test == "worry_mean", ]
  expect_setequal(unique(worry$part), unique(data$trials$expert_decision))
  expect_true(all(worry$status[worry$part != "CallDoctor"] == "ok"))
  expect_equal(worry$reason[worry$part == "CallDoctor"], "not_fitted")  # seed 7 has one such case, and one case cannot carry a model
  signs <- rows[rows$test == "signs" & rows$part == "people", ]
  share <- 100 * tapply(data$trials$is_correct, list(data$trials$participant, data$trials$condition), mean)
  v <- share[, "B"] - share[, "A"]
  expect_equal(signs$p_raw[signs$contrast == "B|A"], binom.test(sum(v > 0), sum(v != 0))$p.value)
  # Rank 1 is best, so "above" counts the people who put the first screen of the pair before the second.
  useful <- rows[rows$test == "signs" & rows$part == "useful" & rows$contrast == "B|A", ]
  expect_equal(useful$estimate, mean(as.numeric(data$closing$rank_useful_B) < as.numeric(data$closing$rank_useful_A)))
})

test_that("the charts have their dots, and too little data gives an empty table instead of an error", {
  data <- made_up(18, c("A", "B", "C"), cases = 24, seed = 8)
  dots <- study_checks(data)
  expect_setequal(unique(dots$check), c("qq_people", "qq_cases", "qq_residuals", "spread", "differences", "odds_steps"))
  expect_true(all(is.finite(dots$x) & is.finite(dots$y)))
  expect_lte(max(table(dots$check, dots$panel)), CHECK_POINTS)
  bars <- dots[dots$check == "differences" & dots$panel == "people:B|A", ]
  expect_equal(sum(bars$y), 18)
  few <- made_up(3, c("A", "B", "C"), cases = 12, seed = 8)
  expect_equal(nrow(study_checks(few)), 0)
  expect_equal(names(study_checks(few)), CHECK_COLUMNS)
})

test_that("a small, broken or one-sided study never stops the report", {
  odd <- list(
    one = made_up(1, c("A", "B", "C"), cases = 24, seed = 1),
    few = made_up(6, c("A", "B", "C"), cases = 24, seed = 2),
    same = local({ d <- made_up(8, c("A", "B", "C"), cases = 24, seed = 3); d$trials$is_correct <- 1L; d$trials$confidence <- 5L; d$trials$worry <- 10; d }),
    holes = local({ d <- made_up(9, c("A", "B", "C"), cases = 24, seed = 4); d$trials <- d$trials[-sample(nrow(d$trials), 90), ]; d$closing <- d$closing[-(1:4), ]; d$profile <- d$profile[-1, ]; d }),
    no_closing = local({ d <- made_up(9, c("A", "B", "C"), cases = 24, seed = 5); d$closing <- d$closing[0, "participant", drop = FALSE]; d })
  )
  for (name in names(odd)) {
    rows <- run_tests(odd[[name]])
    expect_setequal(unique(rows$test), vapply(TESTS, `[[`, "", "id"))
    expect_true(all(rows$status %in% c("ok", "failed")), info = name)
    expect_true(all(nzchar(rows$reason[rows$status == "failed"])), info = name)
    expect_silent(study_checks(odd[[name]]))
  }
})

test_that("an effect that differs between the steps of the confidence scale is seen", {
  data <- made_up(36, c("A", "B"), cases = 24, seed = 10)
  cued <- data$trials$condition == "B"
  data$trials$confidence[cued] <- rep(c(1, 5), length.out = sum(cued))  # only the two ends: no single odds ratio fits
  rows <- run_tests(data, only("assumptions"))
  expect_lt(at(rows, "confidence", "same_odds")$p_raw, 0.001)
})
