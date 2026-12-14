# Do the models' assumptions hold? test_assumptions() gives one row per assumption and study_checks() the dots of the charts
# a person judges them by. The second analyses for the tests whose assumptions matter (test_time_people, test_signs,
# test_confidence_mean, test_worry_mean) are fixed in advance and always run: choosing a test after seeing a check would
# change the false alarms.

CHECK_COLUMNS <- c("check", "panel", "x", "y", "low", "high")
CHECK_POINTS <- 400   # enough to see a shape; thousands of dots only slow the page

points_of <- function(check, panel, x, y, low = NA, high = NA) {
  data.frame(check = check, panel = panel, x = x, y = y, low = low, high = high, stringsAsFactors = FALSE)
}

thin <- function(rows) {
  if (nrow(rows) <= CHECK_POINTS) return(rows)
  rows <- rows[order(rows$x), ]
  rows[unique(round(seq(1, nrow(rows), length.out = CHECK_POINTS))), ]  # evenly along the line, both ends kept
}

# Sorted values against what a normal distribution would give, both in standard deviations: on the line y = x is normal.
qq <- function(values, check, panel) {
  values <- sort(values[is.finite(values)])
  if (length(values) < 3 || stats::sd(values) == 0) return(NULL)
  thin(points_of(check, panel, stats::qnorm(stats::ppoints(length(values))), (values - mean(values)) / stats::sd(values)))
}

# Bars of the paired differences a signed rank test is about; it assumes they are symmetric around their middle. One bar is
# centred on 0, and differences of whole steps (ranks, shares of a few cases) get one bar per step.
bars <- function(values, panel) {
  values <- values[is.finite(values)]
  if (length(values) < 3 || stats::sd(values) == 0) return(NULL)
  steps <- diff(sort(unique(round(c(0, values), 6))))
  width <- max(min(steps), diff(pretty(values, 10))[1])
  bar <- factor(round(values / width), seq(min(round(values / width)), max(round(values / width))))
  middle <- as.numeric(levels(bar)) * width
  points_of("differences", panel, middle, as.vector(table(bar)), middle - width / 2, middle + width / 2)
}

# How far the differences lean to one side: 0 is symmetric. The p-value is a sign flip test of the mean against the median
# (a symmetric distribution has both in the same place), so it needs no shape.
symmetry <- function(values, draws = 2000) {
  values <- values[is.finite(values)]
  need_people(length(values))
  if (stats::sd(values) == 0) cannot("no_variation", "every difference is the same")
  centred <- values - stats::median(values)
  lean <- function(v) (mean(v) - stats::median(v)) / stats::sd(v)
  seen <- lean(centred)
  set.seed(1)
  drawn <- replicate(draws, { v <- centred * sample(c(-1, 1), length(centred), replace = TRUE); if (stats::sd(v) == 0) 0 else lean(v) })
  list(lean = seen, p = (1 + sum(abs(drawn) >= abs(seen))) / (draws + 1))
}

# The paired differences behind every signed rank test of the plan, by name.
paired_differences <- function(data) {
  out <- list()
  closing <- data$closing
  for (cue in intersect(c("concern", "ai"), unique(data$trials$cue))) {
    said <- closing[[paste0(cue, "_right_pct")]]
    if (is.null(said)) next
    seen <- data$trials[data$trials$cue == cue, ]
    actual <- 100 * tapply(seen$cue_correct, as.character(seen$participant), mean)
    out[[paste0("perceived:", cue)]] <- as.numeric(said) - as.numeric(actual[closing$participant])
  }
  d <- droplevels(data$trials)
  share <- 100 * tapply(d$is_correct, list(d$participant, d$condition), mean)
  if ("A" %in% colnames(share)) for (s in setdiff(colnames(share), "A")) out[[sprintf("people:%s|A", s)]] <- share[, s] - share[, "A"]
  columns <- function(question) sprintf("rank_%s_%s", question, c("A", "B", "C"))
  for (question in c("useful", "fastest", "preferred")) if (all(columns(question) %in% names(closing))) {
    ranks <- sapply(columns(question), function(column) as.numeric(closing[[column]]))
    ranks <- matrix(ranks, ncol = 3, dimnames = list(NULL, c("A", "B", "C")))
    for (p in list(c("B", "A"), c("C", "A"), c("B", "C"))) out[[sprintf("%s:%s|%s", question, p[1], p[2])]] <- ranks[, p[1]] - ranks[, p[2]]
  }
  lapply(out, function(v) unname(v[!is.na(v)]))
}

time_model <- function(d, time) {
  d$log_time <- log(pmax(time, 1))
  fit_with_notes(lmerTest::lmer(log_time ~ arm + (1 | participant) + (1 | case_id), data = d))$fit
}

confidence_cells <- function(data) {
  d <- droplevels(data$trials)
  if (length(unique(d$confidence)) < 3) cannot("no_variation", "fewer than three levels were used")
  if (length(cued_arms(d)) == 0 || !"A" %in% d$arm) cannot("no_comparison")
  d
}

# Proportional odds: one odds ratio has to fit every step of the 1-5 scale. Here each step gets its own model.
confidence_steps <- function(data) {
  d <- confidence_cells(data)
  steps <- utils::head(sort(unique(d$confidence)), -1)
  do.call(rbind, lapply(steps, function(step) {
    d$above <- as.integer(d$confidence > step)
    if (min(table(factor(d$above, 0:1))) < 10) return(NULL)  # too few answers on one side for an estimate
    fit <- tryCatch(logistic(above ~ arm + (1 | participant) + (1 | case_id), d)$fit, error = function(e) NULL)
    if (is.null(fit)) return(NULL)
    s <- summary(fit)$coefficients
    do.call(rbind, lapply(cued_arms(d), function(a) {
      at <- match(paste0("arm", a), rownames(s))
      if (is.na(at) || !is.finite(s[at, 2]) || s[at, 2] > 5) return(NULL)
      points_of("odds_steps", a, step, exp(s[at, 1]), exp(s[at, 1] - 1.96 * s[at, 2]), exp(s[at, 1] + 1.96 * s[at, 2]))
    }))
  }))
}

# Every chart on its own: a model that cannot be fitted leaves its chart out and nothing else.
study_checks <- function(data) {
  empty <- stats::setNames(data.frame(matrix(nrow = 0, ncol = length(CHECK_COLUMNS))), CHECK_COLUMNS)
  if (nrow(data$trials) == 0 || length(unique(data$trials$participant)) < MIN_PEOPLE) return(empty)
  try_one <- function(expr) tryCatch(suppressWarnings(expr), error = function(e) NULL)
  d <- droplevels(data$trials)
  parts <- list()
  add <- function(rows) if (!is.null(rows)) parts[[length(parts) + 1]] <<- rows

  try_one(by_case_type(data$trials, function(part, screen, kinds) {
    random <- lme4::ranef(main_model(part, screen, kinds)$fit)
    add(qq(random$participant[["(Intercept)"]], "qq_people", paste0("main:", screen)))
    add(qq(random$case_id[["(Intercept)"]], "qq_cases", paste0("main:", screen)))
    rows_of("")
  }))
  for (which in c("first", "last")) try_one({
    fit <- time_model(d, if (which == "first") d$first_rt_ms else d$rt_ms)
    add(qq(stats::residuals(fit), "qq_residuals", paste0("time:", which)))
    add(thin(points_of("spread", paste0("time:", which), as.vector(stats::fitted(fit)), as.vector(stats::residuals(fit)) / stats::sigma(fit))))
    random <- lme4::ranef(fit)
    add(qq(random$participant[["(Intercept)"]], "qq_people", paste0("time:", which)))
    add(qq(random$case_id[["(Intercept)"]], "qq_cases", paste0("time:", which)))
  })
  differences <- paired_differences(data)
  for (name in names(differences)) add(try_one(bars(differences[[name]], name)))
  add(try_one(confidence_steps(data)))
  if (length(parts) == 0) empty else do.call(rbind, parts)
}

# ---- one row per assumption. A small p is a reason to look at the chart and at the second analysis, not a finding. -------

test_assumptions <- function(data) {
  d <- droplevels(data$trials)
  rows <- list()
  add <- function(part, contrast, run) rows[[length(rows) + 1]] <<- tryCatch({
    r <- run()
    rows_of(contrast, if (is.null(r$estimate)) NA else r$estimate, p_raw = r$p, effect = "check", statistic = r$statistic,
            part = part, family = paste(part, contrast), people = if (is.null(r$people)) length(unique(d$participant)) else r$people)
  }, error = function(e) failed_row(e, contrast, part, paste(part, contrast)))
  normal <- function(values) {
    if (length(values) < 3 || stats::sd(values) == 0) cannot("no_variation", "a spread is estimated as 0")
    if (length(values) > 5000) values <- sample(values, 5000)
    test <- stats::shapiro.test(values)
    list(p = test$p.value, statistic = sprintf("W = %.3f", test$statistic))
  }

  by <- c(concern = "B", ai = "C")[intersect(c("concern", "ai"), unique(d$cue))]
  for (screen in by) {
    random <- NULL
    problem <- NULL
    tryCatch(by_case_type(data$trials, function(part, s, kinds) {
      if (s == screen) random <<- lme4::ranef(main_model(part, s, kinds)$fit)
      rows_of("")
    }), error = function(e) problem <<- e)
    get <- function(name) {
      if (is.null(random)) cannot("not_fitted", if (is.null(problem)) "" else conditionMessage(problem))
      random[[name]][["(Intercept)"]]
    }
    add(paste0("main:", screen), "people_normal", function() normal(get("participant")))
    add(paste0("main:", screen), "cases_normal", function() normal(get("case_id")))
  }

  for (which in c("first", "last")) {
    fit <- tryCatch(time_model(d, if (which == "first") d$first_rt_ms else d$rt_ms), error = function(e) e)
    use <- function(f) function() if (inherits(fit, "error")) cannot("not_fitted", conditionMessage(fit)) else f()
    add(paste0("time:", which), "residuals_normal", use(function() {
      set.seed(1)
      normal(as.vector(stats::residuals(fit)))
    }))
    add(paste0("time:", which), "spread_even", use(function() {
      test <- stats::cor.test(abs(stats::residuals(fit)), stats::fitted(fit), method = "spearman", exact = FALSE)
      list(p = test$p.value, estimate = NULL, statistic = sprintf("rho = %.2f", test$estimate))
    }))
    add(paste0("time:", which), "people_normal", use(function() normal(lme4::ranef(fit)$participant[["(Intercept)"]])))
  }

  add("worry", "uniformity", function() {
    fit <- worry_model(data)
    set.seed(1)  # DHARMa draws other numbers when the session has no random state yet, whatever its own seed says
    residuals <- DHARMa::simulateResiduals(fit$fit, n = 500, seed = 1)
    test <- suppressWarnings(DHARMa::testUniformity(residuals, plot = FALSE))
    list(p = test$p.value, statistic = sprintf("D = %.3f", test$statistic))
  })

  # Without people and cases in it, so its p is too small rather than too large: it errs towards a warning.
  add("confidence", "same_odds", function() {
    c5 <- confidence_cells(data)
    c5$level <- factor(c5$confidence, ordered = TRUE)
    # ordinal::nominal_test() gives NA when the data live inside a function, so the two models are compared here.
    one <- suppressWarnings(ordinal::clm(level ~ arm, data = c5))
    own <- suppressWarnings(ordinal::clm(level ~ 1, nominal = ~arm, data = c5))
    lr <- 2 * (as.numeric(stats::logLik(own)) - as.numeric(stats::logLik(one)))
    df <- length(stats::coef(own)) - length(stats::coef(one))
    if (!is.finite(lr) || lr < -1e-6 || df < 1) cannot("not_fitted", "a step of the scale is used too rarely on one screen")
    list(p = stats::pchisq(max(lr, 0), df, lower.tail = FALSE), statistic = sprintf("LR(%d) = %.2f", df, lr))
  })

  # Differences of ranks take five values and lean to one side whenever a screen is liked more: a check would warn about the
  # finding itself. They have the chart and the sign test.
  differences <- paired_differences(data)
  for (name in grep("^(people|perceived):", names(differences), value = TRUE)) add(name, "symmetric", function() {
    s <- symmetry(differences[[name]])
    list(p = s$p, statistic = sprintf("(mean - median) / sd = %.2f", s$lean), people = length(differences[[name]]))
  })
  do.call(rbind, rows)
}

# ---- the second analyses -------------------------------------------------------------------------------------------------

# Time without a normal distribution: each person's median time with a cue over their median time without, then signed rank.
test_time_people <- function(data) {
  d <- droplevels(data$trials)
  if (length(cued_arms(d)) == 0 || !"A" %in% d$arm) cannot("no_comparison")
  do.call(rbind, lapply(c("first", "last"), function(which) {
    time <- log(pmax(if (which == "first") d$first_rt_ms else d$rt_ms, 1))
    middle <- tapply(time, list(d$participant, d$arm), stats::median)
    do.call(rbind, lapply(cued_arms(d), function(a) {
      row <- signed_rank_row(middle[, a] - middle[, "A"], paste0(a, "|A"), which, effect = "time_ratio")
      row[, c("estimate", "ci_low", "ci_high")] <- exp(row[, c("estimate", "ci_low", "ci_high")])
      row
    }))
  }))
}

# The sign test needs no symmetry: of the people with a difference, how many were above 0?
test_signs <- function(data) {
  differences <- paired_differences(data)
  if (length(differences) == 0) cannot("no_comparison")
  do.call(rbind, lapply(names(differences), function(name) {
    family <- sub(":.*$", "", name)
    side <- sub("^[^:]*:", "", name)
    tryCatch({
      v <- differences[[name]]
      need_people(length(v))
      v <- v[v != 0]
      if (length(v) == 0) cannot("no_variation", "every difference is 0")
      # A lower rank number is better, so there the share counts the differences below 0.
      up <- if (family %in% c("useful", "fastest", "preferred")) sum(v < 0) else sum(v > 0)
      test <- stats::binom.test(up, length(v))
      rows_of(side, up / length(v), test$conf.int[1], test$conf.int[2], test$p.value, "share_above", sprintf("%d / %d", up, length(v)),
              part = family, people = length(v))
    }, error = function(e) failed_row(e, side, family))
  }))
}

# The 1-5 and 0-10 answers as plain numbers, with an effect in points.
mean_model <- function(d, value) {
  if (length(cued_arms(d)) == 0 || !"A" %in% d$arm) cannot("no_comparison")
  needs_both(d[[value]])
  fit <- fit_with_notes(lmerTest::lmer(stats::reformulate(c("arm", "(1 | participant)", "(1 | case_id)"), value), data = d))
  with_note(count(pairs_of(fit$fit, "arm", paste0(cued_arms(d), "|A"), d, "points", transform = identity, lmer.df = "satterthwaite", lmerTest.limit = 1e5), d), fit$notes)
}

test_confidence_mean <- function(data) mean_model(confidence_cells(data), "confidence")

# Worry can rise or fall with the same cue, depending on what the case needs, so each expert decision has its own model.
test_worry_mean <- function(data) {
  d <- droplevels(data$trials[!is.na(data$trials$worry), ])
  do.call(rbind, lapply(intersect(DECISIONS, unique(d$expert_decision)), function(e) tryCatch({
    rows <- mean_model(droplevels(d[d$expert_decision == e, ]), "worry")
    rows$part <- e
    rows$family <- "all"
    rows
  }, error = function(problem) failed_row(problem, part = e, family = "all"))))
}
