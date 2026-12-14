# The study's analysis: descriptive tables, the primary model's coefficients and every test of the plan.
# Every output is aggregate; no row names a participant.

accuracy_table <- function(trials) {
  arms <- levels(droplevels(trials$arm))
  do.call(rbind, lapply(arms, function(a) {
    part <- trials[trials$arm == a, ]
    data.frame(arm = a, trials = nrow(part), correct = sum(part$is_correct), accuracy = mean(part$is_correct),
               mean_confidence = mean(part$confidence), stringsAsFactors = FALSE)
  }))
}

# Runs a fit and keeps every warning and the singular-fit check as text, so problems reach the report.
fit_with_notes <- function(expr, singular = lme4::isSingular) {
  notes <- character(0)
  fit <- withCallingHandlers(expr, warning = function(w) {
    notes <<- c(notes, conditionMessage(w))
    invokeRestart("muffleWarning")
  }, message = function(m) {
    notes <<- c(notes, trimws(conditionMessage(m)))
    invokeRestart("muffleMessage")
  })
  if (singular(fit)) notes <- c(notes, "singular fit: a random-effect variance is estimated as 0")
  list(fit = fit, notes = paste(unique(notes), collapse = "; "))
}

fixed_table <- function(fit, notes, transform = exp) {
  s <- summary(fit)$coefficients
  term <- rownames(s)
  z <- s[, 1] / s[, 2]
  data.frame(term = term, estimate = s[, 1], std_error = s[, 2],
             odds_ratio = transform(s[, 1]), ci_low = transform(s[, 1] - 1.96 * s[, 2]),
             ci_high = transform(s[, 1] + 1.96 * s[, 2]), p_value = 2 * stats::pnorm(-abs(z)),
             notes = notes, row.names = NULL, stringsAsFactors = FALSE)
}

# The primary model's coefficients, one model per cue (main_model in tests.R). The intercept is screen A on cases whose cue is
# wrong. A cue whose model cannot be fitted is left out here; tests.csv says why.
primary_table <- function(trials) {
  tables <- list()
  by_case_type(trials, function(part, screen, kinds) {
    result <- main_model(part, screen, kinds)
    tables[[screen]] <<- cbind(screen = screen, fixed_table(result$fit, result$notes))
    rows_of("")
  })
  do.call(rbind, unname(tables))
}

wrong_cue_table <- function(trials) {
  wrong <- trials[trials$cue != "none" & trials$cue_correct %in% 0L, ]
  do.call(rbind, lapply(unique(wrong$cue), function(cue) {
    part <- wrong[wrong$cue == cue, ]
    data.frame(cue = cue, trials = nrow(part), followed = sum(part$followed_cue), follow_rate = mean(part$followed_cue),
               stringsAsFactors = FALSE)
  }))
}

# Cases given out and never answered, by screen and by whether the person finished. They are in no other table: a blank is not a
# wrong decision and not a rejected cue.
blank_table <- function(given) {
  given <- given[given$status != "withdrawn", ]
  if (nrow(given) == 0) return(NULL)
  do.call(rbind, lapply(split(given, list(given$status, given$condition), drop = TRUE), function(part) {
    data.frame(status = part$status[1], condition = part$condition[1], participants = length(unique(part$participant)), given = nrow(part),
               answered = sum(part$row_type == "trial"), unanswered = sum(part$row_type == "unanswered"), stringsAsFactors = FALSE)
  }))
}

rt_table <- function(trials) {
  do.call(rbind, lapply(levels(droplevels(trials$arm)), function(a) {
    seconds <- trials$rt_ms[trials$arm == a] / 1000
    q <- stats::quantile(seconds, c(0.25, 0.5, 0.75), names = FALSE)
    data.frame(arm = a, trials = length(seconds), median_s = q[2], q1_s = q[1], q3_s = q[3])
  }))
}

questionnaire_table <- function(questionnaires) {
  do.call(rbind, lapply(c("sus_score", "tlx_raw"), function(item) {
    values <- questionnaires[[item]][!is.na(questionnaires[[item]])]
    data.frame(item = item, participants = length(values), mean = mean(values), sd = stats::sd(values))
  }))
}

# Secondary, descriptive: worry about the patient (0–10) and how often the first decision was not the last.
worry_table <- function(trials) {
  do.call(rbind, lapply(levels(droplevels(trials$arm)), function(a) {
    part <- trials[trials$arm == a, ]
    data.frame(arm = a, trials = nrow(part), mean_worry = mean(part$worry), sd_worry = stats::sd(part$worry),
               changed_rate = mean(part$changed), stringsAsFactors = FALSE)
  }))
}

# The participants' own comparison of the screens; rank 1 is best.
screen_table <- function(closing) {
  do.call(rbind, lapply(c("useful", "fastest", "preferred"), function(question) {
    do.call(rbind, lapply(c("A", "B", "C"), function(condition) {
      ranks <- as.numeric(closing[[sprintf("rank_%s_%s", question, condition)]])
      ranks <- ranks[!is.na(ranks)]
      if (length(ranks) == 0) return(NULL)
      data.frame(question = question, condition = condition, participants = length(ranks), mean_rank = mean(ranks),
                 first_places = sum(ranks == 1), stringsAsFactors = FALSE)
    }))
  }))
}

# How often a cue seemed right to the participants, next to how often it was right in the cases they saw (both in %).
perceived_table <- function(trials, closing) {
  do.call(rbind, lapply(c("concern", "ai"), function(cue) {
    said <- as.numeric(closing[[paste0(cue, "_right_pct")]])
    said <- said[!is.na(said)]
    if (length(said) == 0) return(NULL)
    data.frame(cue = cue, participants = length(said), perceived_mean = mean(said), perceived_sd = stats::sd(said),
               actual = 100 * mean(trials$cue_correct[trials$cue == cue]), stringsAsFactors = FALSE)
  }))
}

# One question at a time, never crossed: with few people a combination could point to one of them.
profile_table <- function(profile) {
  do.call(rbind, lapply(setdiff(names(profile), "participant"), function(item) {
    counts <- table(profile[[item]])
    data.frame(item = item, value = names(counts), participants = as.integer(counts), stringsAsFactors = FALSE)
  }))
}

# Summaries and the coefficient tables need enough people; with too few, the file says nothing rather than failing.
or_empty <- function(expr, columns) {
  table <- tryCatch(expr, error = function(e) NULL)
  if (is.null(table) || nrow(table) == 0) table <- stats::setNames(data.frame(matrix(nrow = 0, ncol = length(columns))), columns)
  table
}

# One line per comparison for summary.md.
test_lines <- function(tests) {
  f <- function(x, d = 2) ifelse(is.na(x), "\u2014", formatC(x, format = "f", digits = d))
  p <- function(x) ifelse(is.na(x), "\u2014", ifelse(x < 0.001, "<0.001", formatC(x, format = "f", digits = 3)))
  unlist(lapply(c("primary", "secondary", "robustness", "assumption", "exploratory", "described"), function(label) {
    rows <- tests[tests$label == label, ]
    c(paste0("## ", toupper(substr(label, 1, 1)), substring(label, 2)), "",
      "| Test | Part | Comparison | Measure | Estimate | 95% CI | Statistic | p | p (Holm) |",
      "|---|---|---|---|---|---|---|---|---|",
      ifelse(rows$status == "ok",
             sprintf("| %s | %s | %s | %s | %s | %s\u2013%s | %s | %s | %s |", rows$test, rows$part, sub("|", " vs ", rows$contrast, fixed = TRUE),
                     gsub("_", " ", rows$effect), f(rows$estimate), f(rows$ci_low), f(rows$ci_high), rows$statistic, p(rows$p_raw), p(rows$p_holm)),
             sprintf("| %s | %s | %s | not computed: %s %s | | | | | |", rows$test, rows$part, sub("|", " vs ", rows$contrast, fixed = TRUE),
                     gsub("_", " ", rows$reason), rows$detail)),
      "")
  }))
}

# How long each step takes, in seconds on one computer with 72 people. Only the ratios matter: they turn "this step is done" into
# the share of the work that is done. A step that is not listed counts as one second.
STEP_SECONDS <- c(main = 3, worry = 9, time = 1.5, cues = 1, following = 1, confidence = 3.5, ranking = 0.3, perceived = 0.1, decision = 1,
                  case_type = 1, order = 2.5, long = 0.1, people = 0.1, residuals = 2, assumptions = 12, time_people = 0.1, signs = 0.1,
                  confidence_mean = 0.2, worry_mean = 0.5, experience = 2, trust = 2.5, carryover = 1, halves = 2.5, reliance = 0.5,
                  info = 0.1, forms = 0.1, changes = 0.1, checks = 5, tables = 1.5)

# Returns a function to call when a step is done. It prints "progress 0.42" for the study app, which shows the time left.
progress_of <- function(steps, seconds = STEP_SECONDS) {
  weight <- stats::setNames(ifelse(steps %in% names(seconds), seconds[steps], 1), steps)
  finished <- character(0)
  say <- function() {
    cat(sprintf("progress %.3f\n", sum(weight[finished]) / sum(weight)))
    flush(stdout())
  }
  say()
  function(step) {
    finished <<- union(finished, step)
    say()
  }
}

analyse <- function(path, out, include_incomplete = FALSE) {
  dir.create(out, recursive = TRUE, showWarnings = FALSE)
  data <- read_study(path, include_incomplete)
  trials <- data$trials
  write <- function(table, name) utils::write.csv(table, file.path(out, name), row.names = FALSE, fileEncoding = "UTF-8")
  coefficients <- c("screen", "term", "estimate", "std_error", "odds_ratio", "ci_low", "ci_high", "p_value", "notes")

  done <- progress_of(c(vapply(TESTS, `[[`, "", "id"), "checks", "tables"))
  tests <- run_tests(data, done = done)
  write(tests, "tests.csv")
  write(study_checks(data), "checks.csv")
  done("checks")
  write(or_empty(accuracy_table(trials), c("arm", "trials", "correct", "accuracy", "mean_confidence")), "accuracy.csv")
  write(or_empty(primary_table(trials), coefficients), "models.csv")
  write(or_empty(wrong_cue_table(trials), c("cue", "trials", "followed", "follow_rate")), "wrong_cue.csv")
  write(or_empty(blank_table(data$given), c("status", "condition", "participants", "given", "answered", "unanswered")), "unanswered.csv")
  write(or_empty(rt_table(trials), c("arm", "trials", "median_s", "q1_s", "q3_s")), "rt.csv")
  write(or_empty(worry_table(trials), c("arm", "trials", "mean_worry", "sd_worry", "changed_rate")), "worry.csv")
  write(or_empty(screen_table(data$closing), c("question", "condition", "participants", "mean_rank", "first_places")), "screens.csv")
  write(or_empty(perceived_table(trials, data$closing), c("cue", "participants", "perceived_mean", "perceived_sd", "actual")), "perceived.csv")
  write(or_empty(profile_table(data$profile), c("item", "value", "participants")), "profile.csv")
  write(or_empty(questionnaire_table(data$questionnaires), c("item", "participants", "mean", "sd")), "questionnaires.csv")

  installed <- Filter(function(p) requireNamespace(p, quietly = TRUE), unique(unlist(lapply(TESTS, `[[`, "packages"))))
  lines <- c(
    "# Baton study \u2014 analysis",
    "",
    if (data$made_up) c("**MADE-UP DATA. These numbers are not a finding.**", ""),
    sprintf("%d participants, %d answers. Draft plan: it is final only once it is approved and registered before the first participant.",
            nlevels(droplevels(trials$participant)), nrow(trials)),
    "",
    "A is the NEWS2 only screen, B adds a colleague's concern, C adds an AI alert. Intervals are 95% and not adjusted; p (Holm) is",
    "corrected within its own group of comparisons. A p of 0.05 or more does not show that there is no difference.",
    "",
    test_lines(tests),
    paste0("R ", getRversion(), "; ", paste(sprintf("%s %s", installed, vapply(installed, function(p) as.character(utils::packageVersion(p)), "")), collapse = ", "), ".")
  )
  writeLines(enc2utf8(lines), file.path(out, "summary.md"), useBytes = TRUE)
  done("tables")
  invisible(out)
}

# Compares two tests.csv files row by row and prints what differs by more than `tolerance`, relative to the expected number.
same_results <- function(path, expected_path, tolerance = 0.01) {
  read <- function(p) utils::read.csv(p, stringsAsFactors = FALSE, na.strings = c("NA", ""), fileEncoding = "UTF-8")
  key <- c("test", "part", "contrast")
  expected <- read(expected_path)
  both <- merge(expected, read(path), by = key, all = TRUE, suffixes = c(".expected", ".here"))
  far <- function(column) {
    a <- both[[paste0(column, ".expected")]]
    b <- both[[paste0(column, ".here")]]
    is.na(a) != is.na(b) | (!is.na(a) & !is.na(b) & abs(a - b) > tolerance * pmax(abs(a), 0.01))
  }
  differs <- far("estimate") | far("p_raw") | paste(both$status.expected) != paste(both$status.here)  # a row only one of them has: NA
  cat(sprintf("%d comparisons, %d the same.\n", nrow(both), sum(!differs)))
  if (any(differs)) print(both[differs, c(key, "estimate.expected", "estimate.here", "p_raw.expected", "p_raw.here")], row.names = FALSE)
  !any(differs) && nrow(both) == nrow(expected)
}
