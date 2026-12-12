made_up <- function(...) {
  path <- write_study_csv(simulate_study(...), tempfile(fileext = ".csv"))
  on.exit(unlink(path))
  read_study(path)
}
only <- function(...) Filter(function(t) t$id %in% c(...), TESTS)
pick <- function(rows, test, contrast, part = "") rows[rows$test == test & rows$contrast == contrast & rows$part == part, ]

test_that("known effects are found in the right direction", {
  data <- made_up(40, c("A", "B"), cases = 24, or_correct_cue = 4, or_wrong_cue = 0.25, follow_wrong = 0.95, time_ratio = 1.5, seed = 11)
  rows <- run_tests(data, only("main", "decision", "case_type", "order", "time", "following", "confidence"))
  expect_true(all(rows$status == "ok"))
  for (test in c("main", "decision", "case_type", "order")) {
    own <- test == "decision"  # its arms carry the kind of cue in their names
    right <- if (own) pick(rows, test, "B-correct|A") else pick(rows, test, "B|A", "right")
    wrong <- if (own) pick(rows, test, "B-wrong|A") else pick(rows, test, "B|A", "wrong")
    expect_gt(right$ci_low, 1); expect_lt(right$p_holm, 0.05)
    expect_lt(wrong$ci_high, 1); expect_lt(wrong$p_holm, 0.05)
  }
  expect_gt(pick(rows, "following", "B|A")$ci_low, 1)
  expect_lt(pick(rows, "decision", "overall", "overall")$p_raw, 0.05)
  slower <- pick(rows, "time", "B-correct|A", "last")
  expect_true(slower$ci_low < 1.5 && slower$ci_high > 1.5 && slower$ci_low > 1)
  expect_lt(pick(rows, "confidence", "B-wrong|A")$estimate, 1)  # in the made-up data, right answers are given with more confidence
})

test_that("the primary test is the model of the plan, one per cue, with Holm over both", {
  data <- made_up(16, c("A", "B", "C"), cases = 24, cue_sd = 0.5, seed = 24)
  expect_equal(vapply(Filter(function(t) t$label == "primary", TESTS), `[[`, "", "id"), "main")
  rows <- run_tests(data, only("main"))
  expect_equal(paste(rows$contrast, rows$part), c("B|A right", "B|A wrong", "C|A right", "C|A wrong"))
  expect_equal(rows$p_holm, p.adjust(rows$p_raw, "holm"))

  x <- data$trials[data$trials$condition %in% c("A", "C"), ]
  x$right <- x$ai_correct
  x$g <- as.numeric(x$condition == "C")
  x$g_right <- x$g * x$right
  x$g_wrong <- x$g * (1 - x$right)
  by_hand <- suppressMessages(lme4::glmer(is_correct ~ right + g_right + g_wrong + (1 | participant) + (1 | case_id) + (0 + g | case_id),
                                          data = x, family = binomial, control = lme4::glmerControl(optimizer = "bobyqa")))
  expect_equal(log(rows$estimate[3:4]), unname(lme4::fixef(by_hand)[c("g_right", "g_wrong")]), tolerance = 1e-4)
  expect_equal(rows$answers[3], nrow(x))
})

test_that("a cue whose model fails still counts in the Holm correction of the other", {
  data <- made_up(12, c("A", "B", "C"), cases = 24, seed = 25)
  whole <- run_tests(data, only("main"))
  data$trials$is_correct[data$trials$condition == "C"] <- 1L  # with every answer right, the AI alert has no finite effect
  rows <- run_tests(data, only("main"))
  expect_equal(rows$reason[3:4], rep("no_variation", 2))
  expect_equal(rows$p_raw[1:2], whole$p_raw[1:2])
  expect_equal(min(rows$p_holm, na.rm = TRUE), min(1, 4 * min(rows$p_raw, na.rm = TRUE)))
})

test_that("a study with one kind of cue only is compared on that kind", {
  data <- made_up(12, c("A", "B"), cases = 24, seed = 26)
  data$trials <- data$trials[data$trials$concern_correct == 0, ]
  rows <- run_tests(data, only("main"))
  expect_equal(paste(rows$part, rows$status), "wrong ok")
})

test_that("with three screens the two cues are compared with each other", {
  rows <- run_tests(made_up(24, c("A", "B", "C"), cases = 24, seed = 12), only("cues", "following", "ranking", "perceived"))
  expect_true(all(rows$status == "ok"))
  expect_equal(rows$contrast[rows$test == "cues"], c("B-correct|C-correct", "B-wrong|C-wrong"))
  expect_equal(rows$contrast[rows$test == "following"], c("B|A", "C|A", "B|C"))
  expect_match(pick(rows, "ranking", "overall", "useful")$statistic, "chi2\\(2\\)")
  expect_equal(rows$contrast[rows$test == "perceived"], c("concern", "ai"))
})

test_that("with two screens there is no cue to compare, and the ranking is the exact sign test", {
  data <- made_up(10, c("A", "B"), cases = 12, seed = 13)
  data$closing$rank_useful_A <- c(rep("2", 9), "1")
  data$closing$rank_useful_B <- c(rep("1", 9), "2")
  rows <- run_tests(data, only("cues", "ranking"))
  expect_equal(rows$reason[rows$test == "cues"], "no_ai")
  useful <- pick(rows, "ranking", "B|A", "useful")
  expect_equal(useful$estimate, 0.9)
  expect_equal(useful$p_raw, binom.test(9, 10)$p.value)
})

test_that("worry is tested apart for each expert decision", {
  data <- made_up(20, c("A", "B"), cases = 24, seed = 14)
  urgent <- data$trials$arm == "B-correct" & data$trials$expert_decision == "CallDoctor"
  data$trials$worry[urgent] <- pmin(10, data$trials$worry[urgent] + 3)
  rows <- run_tests(data, only("worry"))
  expect_gt(pick(rows, "worry", "B-correct|A", "CallDoctor")$ci_low, 1)
  expect_setequal(rows$part, DECISIONS)
})

test_that("an answer on screen A knows the cue its case carries elsewhere", {
  sim <- simulate_study(8, c("A", "B", "C"), cases = 12, seed = 15)
  path <- write_study_csv(sim, tempfile(fileext = ".csv"))
  trials <- read_study(path)$trials
  truth <- unique(sim[sim$cue == "concern", c("case_id", "cue_correct", "cue_suggests")])
  on_a <- trials[trials$condition == "A", ]
  expect_gt(nrow(on_a), 0)
  at <- match(on_a$case_id, truth$case_id)
  expect_equal(on_a$concern_correct, as.integer(truth$cue_correct[at]))
  expect_equal(on_a$concern_suggests, truth$cue_suggests[at])
  expect_true(all(is.na(on_a$cue_correct)))  # what was shown stays as it was: nothing
})

test_that("a wrong cue is compared on the same cases, and only for the decision it pointed to", {
  data <- made_up(12, c("A", "B"), cases = 12, seed = 16)
  rows <- run_tests(data, only("following"))
  wrong <- data$trials[data$trials$concern_correct == 0, ]
  expect_equal(rows$answers, nrow(wrong))
})

test_that("an export with two versions of a case is refused", {
  sim <- simulate_study(6, c("A", "B"), cases = 12, seed = 17)
  first <- which(sim$cue == "concern")[1]
  sim$cue_correct[first] <- 1 - as.integer(sim$cue_correct[first])
  expect_error(read_study(write_study_csv(sim, tempfile(fileext = ".csv"))), "two versions")
})

test_that("Holm is applied within a family, and a failed comparison still counts", {
  expect_equal(holm(c(0.01, 0.04, 0.03), c("x", "x", "x")), c(0.03, 0.06, 0.06))
  expect_equal(holm(c(0.01, 0.04, 0.03), c("x", "x", "y")), c(0.02, 0.04, 0.03))
  expect_equal(holm(c(0.01, NA, 0.04), c("x", "x", "x")), c(0.03, NA, 0.08))
  rows <- run_tests(made_up(16, c("A", "B", "C"), cases = 24, seed = 18), only("decision"))
  arms <- rows[rows$part == "", ]
  expect_equal(nrow(arms), 4)
  expect_equal(arms$p_holm, p.adjust(arms$p_raw, "holm"))
})

test_that("a missing package or a broken model stops one test only", {
  data <- made_up(8, c("A", "B"), cases = 12, seed = 19)
  rows <- run_tests(data, only("worry", "ranking"), has_package = function(p) p != "glmmTMB")
  expect_equal(rows$reason[rows$test == "worry"], "no_package")
  expect_equal(rows$detail[rows$test == "worry"], "glmmTMB")
  expect_true(all(rows$status[rows$test == "ranking"] == "ok"))
  broken <- list(id = "main", label = "primary", packages = character(0), run = function(data) stop("no\nluck"))
  row <- run_test(broken, data)
  expect_equal(c(row$status, row$reason, row$detail), c("failed", "not_fitted", "no luck"))
})

test_that("every answer right leaves the model uncomputed, not wrong", {
  data <- made_up(8, c("A", "B"), cases = 12, seed = 20)
  data$trials$is_correct <- 1L
  expect_equal(run_tests(data, only("decision"))$reason, "no_variation")
  expect_equal(run_tests(data, only("main"))$reason, rep("no_variation", 2))
  data$trials$is_correct <- as.integer(data$trials$arm == "B-correct" | seq_len(nrow(data$trials)) %% 2 == 0)
  rows <- run_tests(data, only("decision"))  # one arm is right every time: its odds ratio has no finite estimate
  expect_equal(pick(rows, "decision", "B-correct|A")$reason, "no_variation")
  expect_true(is.na(pick(rows, "decision", "B-correct|A")$p_raw))
})

test_that("one to three people give a full table of reasons and no crash", {
  for (people in 1:3) for (screens in list(c("A", "B"), c("A", "B", "C"))) {
    out <- analyse(write_study_csv(simulate_study(people, screens, cases = 24, seed = 21), tempfile(fileext = ".csv")), tempfile())
    rows <- read.csv(file.path(out, "tests.csv"))
    expect_setequal(rows$test, vapply(TESTS, `[[`, "", "id"))
    expect_true(all(rows$reason[rows$label != "described"] == "few_people"))
    expect_true(any(rows$test == "forms" & rows$status == "ok"))
  }
})

test_that("long answers are left out and counted", {
  data <- made_up(16, c("A", "B"), cases = 24, seed = 22)
  expect_equal(run_tests(data, only("long"))$reason, "none_removed")
  data$trials$rt_ms[1:3] <- LONG_ANSWER_MS + 1
  rows <- run_tests(data, only("long"))
  expect_equal(unique(rows$answers), nrow(data$trials) - 3)
  expect_match(rows$detail[1], "3 answers removed")
})

test_that("made-up data is marked", {
  path <- write_study_csv(simulate_study(2, c("A", "B"), seed = 23), tempfile(fileext = ".csv"))
  expect_true(read_study(path)$made_up)
  expect_true(any(grepl("MADE-UP DATA", readLines(file.path(analyse(path, tempfile()), "summary.md"), encoding = "UTF-8"))))
})

# A light check of the false-alarm rate on every run of the suite; the README has the larger one.
test_that("without an effect the tests seldom find one", {
  result <- false_alarms(n = 16, nsim = 30, tests = c("main", "following"), seed = 400)
  expect_equal(result$test, c("main", "following"))
  expect_lte(max(result$false_alarms), 6 / 30)  # a true 5 % rate breaks this bound less than once in 1000 runs
})
