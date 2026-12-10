# The study's analysis: descriptive tables, the preregistered mixed-effects model and the secondary outcomes.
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
fit_with_notes <- function(expr) {
  notes <- character(0)
  fit <- withCallingHandlers(expr, warning = function(w) {
    notes <<- c(notes, conditionMessage(w))
    invokeRestart("muffleWarning")
  }, message = function(m) {
    notes <<- c(notes, trimws(conditionMessage(m)))
    invokeRestart("muffleMessage")
  })
  if (lme4::isSingular(fit)) notes <- c(notes, "singular fit: a random-effect variance is estimated as 0")
  list(fit = fit, notes = paste(unique(notes), collapse = "; "))
}

fixed_table <- function(fit, notes, transform = exp) {
  s <- summary(fit)$coefficients
  term <- sub("^arm", "", rownames(s))
  term[term == "(Intercept)"] <- "A (intercept)"
  z <- s[, 1] / s[, 2]
  data.frame(term = term, estimate = s[, 1], std_error = s[, 2],
             odds_ratio = transform(s[, 1]), ci_low = transform(s[, 1] - 1.96 * s[, 2]),
             ci_high = transform(s[, 1] + 1.96 * s[, 2]), p_value = 2 * stats::pnorm(-abs(z)),
             notes = notes, row.names = NULL, stringsAsFactors = FALSE)
}

# Preregistered: is_correct ~ arm + (1 | participant) + (1 | case), A as the reference arm.
primary_model <- function(trials) {
  trials$arm <- droplevels(trials$arm)
  result <- fit_with_notes(lme4::glmer(is_correct ~ arm + (1 | participant) + (1 | case_id), data = trials,
                                       family = stats::binomial, control = lme4::glmerControl(optimizer = "bobyqa")))
  list(fit = result$fit, table = fixed_table(result$fit, result$notes))
}

# Secondary: time to decide, log scale; the ratio says how many times longer than in arm A.
rt_model <- function(trials) {
  trials$arm <- droplevels(trials$arm)
  result <- fit_with_notes(lme4::lmer(log(rt_ms) ~ arm + (1 | participant) + (1 | case_id), data = trials))
  table <- fixed_table(result$fit, result$notes)
  names(table)[names(table) == "odds_ratio"] <- "time_ratio"
  table$p_value <- NA  # lmer gives no p-value; read the interval
  table
}

wrong_cue_table <- function(trials) {
  wrong <- trials[trials$cue != "none" & trials$cue_correct %in% 0L, ]
  do.call(rbind, lapply(unique(wrong$cue), function(cue) {
    part <- wrong[wrong$cue == cue, ]
    data.frame(cue = cue, trials = nrow(part), followed = sum(part$followed_cue), follow_rate = mean(part$followed_cue),
               stringsAsFactors = FALSE)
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

analyse <- function(path, out, include_incomplete = FALSE) {
  dir.create(out, recursive = TRUE, showWarnings = FALSE)
  data <- read_study(path, include_incomplete)
  trials <- data$trials
  write <- function(table, name) utils::write.csv(table, file.path(out, name), row.names = FALSE)

  accuracy <- accuracy_table(trials)
  primary <- primary_model(trials)$table
  wrong <- wrong_cue_table(trials)
  rt <- merge(rt_table(trials), rt_model(trials)[, c("term", "time_ratio", "ci_low", "ci_high", "notes")],
              by.x = "arm", by.y = "term", all.x = TRUE)
  questionnaires <- questionnaire_table(data$questionnaires)
  worry <- worry_table(trials)
  screens <- screen_table(data$closing)
  perceived <- perceived_table(trials, data$closing)
  write(worry, "worry.csv"); write(screens, "screens.csv"); write(perceived, "perceived.csv")
  write(profile_table(data$profile), "profile.csv")
  write(accuracy, "accuracy.csv"); write(primary, "models.csv"); write(wrong, "wrong_cue.csv")
  write(rt, "rt.csv"); write(questionnaires, "questionnaires.csv")

  f <- function(x, d = 2) ifelse(is.na(x), "—", formatC(x, format = "f", digits = d))
  lines <- c(
    "# Baton study — analysis",
    "",
    sprintf("%d participants, %d answers. Arms: %s.", nlevels(droplevels(trials$participant)), nrow(trials),
            paste(accuracy$arm, collapse = ", ")),
    "",
    "## Accuracy by arm",
    "",
    "| Arm | Answers | Correct | Accuracy | Mean confidence |",
    "|---|---|---|---|---|",
    sprintf("| %s | %d | %d | %s | %s |", accuracy$arm, accuracy$trials, accuracy$correct, f(accuracy$accuracy),
            f(accuracy$mean_confidence, 1)),
    "",
    "## Primary model (odds ratio of a correct decision vs arm A)",
    "",
    "Mixed-effects logistic regression: is_correct ~ arm + (1 | participant) + (1 | case). Wald 95% intervals.",
    "",
    "| Term | Odds ratio | 95% CI | p |",
    "|---|---|---|---|",
    sprintf("| %s | %s | %s–%s | %s |", primary$term, f(primary$odds_ratio), f(primary$ci_low), f(primary$ci_high),
            f(primary$p_value, 3)),
    "",
    if (any(nzchar(primary$notes))) paste("Fit notes:", primary$notes[1]) else "Fit notes: none.",
    "",
    "## Following a wrong cue",
    "",
    "| Cue | Wrong-cue answers | Followed | Rate |",
    "|---|---|---|---|",
    if (is.null(wrong)) "| — | 0 | 0 | — |" else sprintf("| %s | %d | %d | %s |", wrong$cue, wrong$trials, wrong$followed, f(wrong$follow_rate)),
    "",
    "## Worry about the patient (0–10, secondary) and changes of mind",
    "",
    "| Arm | Answers | Mean worry | SD | First decision changed |",
    "|---|---|---|---|---|",
    sprintf("| %s | %d | %s | %s | %s |", worry$arm, worry$trials, f(worry$mean_worry, 1), f(worry$sd_worry, 1), f(worry$changed_rate)),
    "",
    "## The participants' comparison of the screens (rank 1 is best)",
    "",
    "| Question | Screen | Mean rank | First places |",
    "|---|---|---|---|",
    sprintf("| %s | %s | %s | %d of %d |", screens$question, screens$condition, f(screens$mean_rank), screens$first_places, screens$participants),
    "",
    sprintf("The %s seemed right in %s%% of cases (mean answer); it was right in %s%%.", perceived$cue, f(perceived$perceived_mean, 0), f(perceived$actual, 0)),
    "",
    sprintf("Questionnaires: SUS %s (SD %s), raw NASA-TLX %s (SD %s).",
            f(questionnaires$mean[1], 1), f(questionnaires$sd[1], 1), f(questionnaires$mean[2], 1), f(questionnaires$sd[2], 1)),
    "",
    "A pilot with a small sample: read the intervals, not only the p-values."
  )
  writeLines(lines, file.path(out, "summary.md"), useBytes = TRUE)
  invisible(out)
}
