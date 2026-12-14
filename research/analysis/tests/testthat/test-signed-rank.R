test_that("the middle of paired differences is the one of the exact signed rank test", {
  set.seed(4)
  for (n in c(8, 20, 45)) {
    x <- rnorm(n, 0.4)
    ours <- pseudo_median(x)
    exact <- stats::wilcox.test(x, conf.int = TRUE, exact = TRUE)
    expect_equal(ours[["estimate"]], unname(exact$estimate))
    expect_equal(unname(ours[c("low", "high")]), as.numeric(exact$conf.int))
  }
})

test_that("differences in equal steps give a step, not a number between two steps", {
  x <- rep(c(-12.5, -6.25, 0, 6.25, 12.5), c(6, 12, 20, 15, 8))
  expect_true(all(pseudo_median(x) %% 3.125 == 0))
})
