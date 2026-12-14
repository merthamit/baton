# Every test of the analysis plan, one function each. A function returns one row per comparison; run_tests() adds the label,
# the Holm correction and, when something cannot be computed, the reason. One failing test never stops the others.

MIN_PEOPLE <- 6         # below it no test is run: the models have too little to fit
LONG_ANSWER_MS <- 5 * 60 * 1000
TEST_COLUMNS <- c("test", "label", "part", "contrast", "effect", "estimate", "ci_low", "ci_high", "statistic", "p_raw",
                  "p_holm", "people", "answers", "sd", "status", "reason", "detail")

# ---- helpers ----------------------------------------------------------------------------------------------------------

# Stops one test with a code the report can translate.
cannot <- function(reason, detail = "") {
  stop(structure(class = c("cannot_compute", "error", "condition"), list(message = detail, call = NULL, reason = reason)))
}

need_people <- function(people) {
  if (people < MIN_PEOPLE) cannot("few_people", sprintf("%d of %d", people, MIN_PEOPLE))
}

rows_of <- function(contrast, estimate = NA, ci_low = NA, ci_high = NA, p_raw = NA, effect = "", statistic = "", part = "",
                    family = part, sd = NA, people = NA, answers = NA, detail = "") {
  data.frame(part = part, contrast = contrast, effect = effect, estimate = estimate, ci_low = ci_low, ci_high = ci_high,
             statistic = statistic, p_raw = p_raw, family = family, sd = sd, people = people, answers = answers,
             status = "ok", reason = "", detail = detail, stringsAsFactors = FALSE)
}

count <- function(rows, data) {
  rows$people <- length(unique(data$participant))
  rows$answers <- nrow(data)
  rows
}

cued_arms <- function(data) setdiff(levels(droplevels(data$arm)), "A")

# A contrast of estimated marginal means per pair ("B-correct|A" is B-correct against A), on the model's link scale, then
# through `transform`. A spread this large on a log scale means a group with no variation: no estimate exists.
pairs_of <- function(fit, factor, pairs, data, effect, transform = exp, ...) {
  means <- emmeans::emmeans(fit, stats::reformulate(factor), data = data, ...)
  present <- as.character(as.data.frame(means)[[factor]])
  weights <- lapply(strsplit(pairs, "|", fixed = TRUE), function(p) (present == p[1]) - (present == p[2]))
  names(weights) <- pairs
  found <- as.data.frame(summary(emmeans::contrast(means, weights), infer = TRUE, adjust = "none"))
  low <- found[[intersect(c("asymp.LCL", "lower.CL"), names(found))]]
  high <- found[[intersect(c("asymp.UCL", "upper.CL"), names(found))]]
  ratio <- intersect(c("z.ratio", "t.ratio"), names(found))
  bad <- !is.finite(found$SE) | found$SE > 5
  out <- rows_of(pairs, transform(found$estimate), transform(low), transform(high), found$p.value, effect,
                 ifelse(is.finite(found$df), sprintf("t(%.1f) = %.2f", found$df, found[[ratio]]), sprintf("z = %.2f", found[[ratio]])))
  out[bad, c("estimate", "ci_low", "ci_high", "p_raw")] <- NA
  out$statistic[bad] <- ""
  out$status[bad] <- "failed"
  out$reason[bad] <- "no_variation"
  out
}

with_note <- function(rows, notes) {
  rows$detail <- ifelse(nzchar(rows$detail), rows$detail, notes)
  rows
}

needs_both <- function(outcome) {
  if (length(unique(outcome)) < 2) cannot("no_variation", "every answer is the same")
}

logistic <- function(formula, data) {
  fit_with_notes(lme4::glmer(formula, data = data, family = stats::binomial, control = lme4::glmerControl(optimizer = "bobyqa")))
}

# The middle of paired differences that belongs to the signed rank test (Hodges-Lehmann): the median of the means of every
# two differences, and its 95 % interval from the same list. wilcox.test searches for it with a root finder; when many
# people differ by the same step, that search stops anywhere between two steps, at another place on another computer.
pseudo_median <- function(difference) {
  x <- difference[difference != 0]
  pairs <- outer(x, x, "+") / 2
  means <- sort(pairs[upper.tri(pairs, diag = TRUE)])
  at <- max(1, stats::qsignrank(0.025, length(x)))
  c(estimate = stats::median(means), low = means[at], high = means[length(means) + 1 - at])
}

# Wilcoxon signed rank test of paired differences against 0, with the pseudo-median and its interval.
signed_rank <- function(difference) {
  difference <- difference[!is.na(difference)]
  need_people(length(difference))
  if (all(difference == 0)) cannot("no_variation", "every difference is 0")
  test <- suppressWarnings(stats::wilcox.test(difference, exact = FALSE))
  middle <- pseudo_median(difference)
  list(p = test$p.value, statistic = sprintf("V = %.1f", test$statistic), estimate = middle[["estimate"]],
       low = middle[["low"]], high = middle[["high"]], people = length(difference))
}

signed_rank_row <- function(difference, contrast, part = "", family = part, effect = "points") {
  tryCatch({
    r <- signed_rank(difference)
    rows_of(contrast, r$estimate, r$low, r$high, r$p, effect, r$statistic, part, family, people = r$people)
  }, cannot_compute = function(e) failed_row(e, contrast, part, family))
}

failed_row <- function(e, contrast = "", part = "", family = part) {
  row <- rows_of(contrast, part = part, family = family, detail = e$message)
  row$status <- "failed"
  row$reason <- if (is.null(e$reason)) "not_fitted" else e$reason
  row
}

# ---- primary ---------------------------------------------------------------------------------------------------------

# Each case's cue is always right or always wrong, so right and wrong cues sit on different cases, and one kind can be harder.
# So every cued screen is compared with screen A on cases of the same kind only, one model per cue. `run` gets the rows of one
# cue and returns one row per kind of case. The comparisons of both cues are one Holm family, whether or not a model fits.
by_case_type <- function(trials, run, parts = identity) {
  screens <- c(concern = "B", ai = "C")[intersect(c("concern", "ai"), unique(trials$cue))]
  if (length(screens) == 0) cannot("no_comparison")
  rows <- do.call(rbind, lapply(names(screens), function(cue) {
    screen <- screens[[cue]]
    contrast <- paste0(screen, "|A")
    right <- trials[[paste0(cue, "_correct")]]
    part <- droplevels(trials[trials$condition %in% c("A", screen) & !is.na(right), ])
    part$kind <- ifelse(part[[paste0(cue, "_correct")]] == 1, "right", "wrong")
    kinds <- Filter(function(k) all(c("A", screen) %in% part$condition[part$kind == k]), c("right", "wrong"))
    if (length(kinds) == 0) return(failed_row(list(message = "", reason = "no_comparison"), contrast))
    part <- part[part$kind %in% kinds, ]
    tryCatch({
      needs_both(part$is_correct)
      out <- run(part, screen, kinds)
      out$contrast[out$contrast == ""] <- contrast
      out
    }, error = function(e) do.call(rbind, lapply(parts(kinds), function(k) failed_row(e, contrast, k))))
  }))
  rows$family <- "cells"
  rows
}

# The primary model for one cue. right: the case's cue is the right kind; g: the cue was shown; g_right and g_wrong are the two
# effects. The random slope lets the cue's effect differ from case to case; without it a few cases with a large effect look
# like an effect in general. A singular fit is kept and said; the model is not changed after seeing the data.
main_model <- function(part, screen, kinds, extra = NULL) {
  part$g <- as.numeric(part$condition == screen)
  part$right <- as.numeric(part$kind == "right")
  for (k in kinds) part[[paste0("g_", k)]] <- part$g * (part$kind == k)
  terms <- c(if (length(kinds) == 2) "right", paste0("g_", kinds), extra, "(1 | participant)", "(1 | case_id)", "(0 + g | case_id)")
  logistic(stats::reformulate(terms, "is_correct"), part)
}

main_rows <- function(part, screen, kinds, extra = NULL) {
  result <- main_model(part, screen, kinds, extra)
  s <- summary(result$fit)$coefficients
  rows <- do.call(rbind, lapply(kinds, function(k) {
    at <- match(paste0("g_", k), rownames(s))
    # A spread this large on a log scale means a group with no variation: no estimate exists.
    if (is.na(at) || !is.finite(s[at, 2]) || s[at, 2] > 5) return(failed_row(list(message = "", reason = "no_variation"), part = k))
    rows_of("", exp(s[at, 1]), exp(s[at, 1] - 1.96 * s[at, 2]), exp(s[at, 1] + 1.96 * s[at, 2]), s[at, 4], "odds_ratio",
            sprintf("z = %.2f", s[at, 3]), part = k)
  }))
  with_note(count(rows, part), result$notes)
}

test_main <- function(data) by_case_type(data$trials, main_rows)

# ---- robustness: the same question without the primary model's two precautions -----------------------------------------

# All cases together: the kinds of case are not kept apart.
test_decision <- function(data) {
  d <- droplevels(data$trials)
  needs_both(d$is_correct)
  if (!"A" %in% d$arm || length(cued_arms(d)) == 0) cannot("no_comparison")
  full <- logistic(is_correct ~ arm + (1 | participant) + (1 | case_id), d)
  null <- logistic(is_correct ~ 1 + (1 | participant) + (1 | case_id), d)
  overall <- as.data.frame(stats::anova(null$fit, full$fit))
  arms <- pairs_of(full$fit, "arm", paste0(cued_arms(d), "|A"), d, "odds_ratio")

  # Spread between people and cases, and Nakagawa's R2 for a logistic model (residual variance pi^2 / 3).
  spread <- vapply(lme4::VarCorr(full$fit), function(v) v[1], 0)
  fixed <- stats::var(as.vector(stats::model.matrix(full$fit) %*% lme4::fixef(full$fit)))
  total <- fixed + sum(spread) + pi^2 / 3
  size <- rows_of(c("sd_people", "sd_cases", "r2_marginal", "r2_conditional"),
                  c(sqrt(spread[["participant"]]), sqrt(spread[["case_id"]]), fixed / total, (fixed + sum(spread)) / total),
                  effect = c("sd", "sd", "r2", "r2"), part = "model")
  with_note(count(rbind(
    rows_of("overall", p_raw = overall[2, "Pr(>Chisq)"], effect = "overall", part = "overall",
            statistic = sprintf("chi2(%d) = %.2f", as.integer(overall[2, "Df"]), overall[2, "Chisq"])),
    arms, size), d), full$notes)
}

# ---- secondary -------------------------------------------------------------------------------------------------------

# arm * expert_decision, written as one factor of the combinations that exist: the same model, with no empty cell in it.
worry_model <- function(data) {
  d <- droplevels(data$trials[!is.na(data$trials$worry), ])
  needs_both(d$worry)
  d$share <- d$worry / 10
  d$cell <- factor(paste(d$arm, d$expert_decision, sep = "_"))
  fit <- fit_with_notes(glmmTMB::glmmTMB(share ~ cell + (1 | participant) + (1 | case_id), data = d, family = glmmTMB::ordbeta()),
                        singular = function(f) FALSE)
  if (fit$fit$fit$convergence != 0 || !isTRUE(fit$fit$sdr$pdHess)) cannot("not_fitted", paste("no stable solution;", fit$notes))
  c(fit, list(data = d))
}

test_worry <- function(data) {
  d <- data$trials
  d$cell <- factor(paste(d$arm, d$expert_decision, sep = "_"))
  pairs <- unlist(lapply(DECISIONS, function(e) {
    arms <- cued_arms(d)
    cells <- paste(c("A", arms), e, sep = "_")
    if (!cells[1] %in% levels(d$cell)) return(NULL)
    found <- cells[-1][cells[-1] %in% levels(d$cell)]
    if (length(found)) paste(found, cells[1], sep = "|")
  }))
  if (length(pairs) == 0) cannot("no_comparison")
  fit <- worry_model(data)
  d <- fit$data
  rows <- pairs_of(fit$fit, "cell", pairs, d, "odds_ratio")
  rows$part <- sub("^.*_", "", pairs)  # the expert's decision: worry should rise when it is CallDoctor
  rows$contrast <- gsub("_[A-Za-z]+", "", pairs)
  with_note(count(rows, d), fit$notes)
}

test_time <- function(data) {
  d <- droplevels(data$trials)
  if (length(cued_arms(d)) == 0 || !"A" %in% d$arm) cannot("no_comparison")
  one <- function(part, time) {
    d$log_time <- log(pmax(time, 1))
    tryCatch({
      fit <- fit_with_notes(lmerTest::lmer(log_time ~ arm + (1 | participant) + (1 | case_id), data = d))
      f <- as.data.frame(stats::anova(fit$fit, ddf = "Satterthwaite"))
      rows <- rbind(
        rows_of("overall", p_raw = f[1, "Pr(>F)"], effect = "overall", family = paste0(part, "-overall"),
                statistic = sprintf("F(%d, %.1f) = %.2f", as.integer(f[1, "NumDF"]), f[1, "DenDF"], f[1, "F value"])),
        pairs_of(fit$fit, "arm", paste0(cued_arms(d), "|A"), d, "time_ratio", lmer.df = "satterthwaite", lmerTest.limit = 1e5))
      rows$part <- part
      rows$family[-1] <- part
      with_note(count(rows, d), fit$notes)
    }, error = function(e) failed_row(e, part = part))
  }
  rbind(one("first", d$first_rt_ms), one("last", d$rt_ms))
}

test_cues <- function(data) {
  d <- droplevels(data$trials)
  pairs <- c("B-correct|C-correct", "B-wrong|C-wrong")
  pairs <- pairs[vapply(strsplit(pairs, "|", fixed = TRUE), function(p) all(p %in% levels(d$arm)), TRUE)]
  if (length(pairs) == 0) cannot("no_ai")
  needs_both(d$is_correct)
  fit <- logistic(is_correct ~ arm + (1 | participant) + (1 | case_id), d)
  with_note(count(pairs_of(fit$fit, "arm", pairs, d, "odds_ratio"), d), fit$notes)
}

# Three screens: Friedman, then paired Wilcoxon. Two screens: the exact sign test of which came first.
test_ranking <- function(data) {
  do.call(rbind, lapply(c("useful", "fastest", "preferred"), function(question) {
    columns <- sprintf("rank_%s_%s", question, c("A", "B", "C"))
    columns <- columns[columns %in% names(data$closing)]
    ranks <- sapply(columns, function(column) as.numeric(data$closing[[column]]))
    ranks <- matrix(ranks, ncol = length(columns), dimnames = list(NULL, sub("^.*_", "", columns)))
    ranks <- ranks[stats::complete.cases(ranks), , drop = FALSE]
    tryCatch({
      need_people(nrow(ranks))
      if (ncol(ranks) < 2) cannot("no_comparison")
      if (ncol(ranks) == 2) {
        first <- sum(ranks[, 2] < ranks[, 1])
        test <- stats::binom.test(first, nrow(ranks))
        return(rows_of(paste(colnames(ranks)[2:1], collapse = "|"), first / nrow(ranks), test$conf.int[1], test$conf.int[2],
                       test$p.value, "share_first", sprintf("%d / %d", first, nrow(ranks)), question, people = nrow(ranks)))
      }
      overall <- stats::friedman.test(ranks)
      pairs <- list(c("B", "A"), c("C", "A"), c("B", "C"))
      rbind(
        rows_of("overall", unname(overall$statistic) / (nrow(ranks) * (ncol(ranks) - 1)), p_raw = overall$p.value, effect = "kendall_w",
                statistic = sprintf("chi2(%d) = %.2f", as.integer(overall$parameter), overall$statistic), part = question,
                family = paste0(question, "-overall"), people = nrow(ranks)),
        do.call(rbind, lapply(pairs, function(p) signed_rank_row(ranks[, p[1]] - ranks[, p[2]], paste(p, collapse = "|"), question, effect = "ranks"))))
    }, error = function(e) failed_row(e, part = question))
  }))
}

# Each participant's guess against how often the cues they saw were right, in percentage points.
test_perceived <- function(data) {
  do.call(rbind, lapply(intersect(c("concern", "ai"), unique(data$trials$cue)), function(cue) {
    said <- data$closing[[paste0(cue, "_right_pct")]]
    if (is.null(said)) return(failed_row(list(message = "", reason = "no_comparison"), cue, family = "cues"))
    seen <- data$trials[data$trials$cue == cue, ]
    actual <- 100 * tapply(seen$cue_correct, as.character(seen$participant), mean)
    signed_rank_row(as.numeric(said) - actual[data$closing$participant], cue, family = "cues")
  }))
}

# Cases where the cue was wrong: is the decision it pointed to chosen more often when the cue is shown than on screen A,
# where nobody saw it? The rate of following alone would count decisions the nurse would have made anyway.
test_following <- function(data) {
  d <- data$trials
  wrong <- function(cue) !is.na(d[[paste0(cue, "_correct")]]) & d[[paste0(cue, "_correct")]] == 0
  compare <- function(rows, shown, against, suggests) {
    contrast <- paste0(shown, "|", against)
    tryCatch({
      part <- droplevels(d[rows & d$condition %in% c(shown, against), ])
      if (!all(c(shown, against) %in% part$condition)) cannot("no_comparison")
      part$chose <- as.integer(part$decision == part[[suggests]])
      needs_both(part$chose)
      part$screen <- factor(part$condition, levels = c(against, shown))
      fit <- logistic(chose ~ screen + (1 | participant) + (1 | case_id), part)
      with_note(count(pairs_of(fit$fit, "screen", contrast, part, "odds_ratio"), part), fit$notes)
    }, error = function(e) failed_row(e, contrast))
  }
  out <- list()
  if ("concern" %in% d$cue) out$b <- compare(wrong("concern"), "B", "A", "concern_suggests")
  if ("ai" %in% d$cue) out$c <- compare(wrong("ai"), "C", "A", "ai_suggests")
  if (all(c("concern", "ai") %in% d$cue)) {
    same <- wrong("concern") & wrong("ai") & d$concern_suggests == d$ai_suggests  # only where both point the same wrong way
    out$bc <- compare(same %in% TRUE, "B", "C", "concern_suggests")
  }
  if (length(out) == 0) cannot("no_comparison")
  rows <- do.call(rbind, out)
  rows$family <- "cues"
  rows
}

test_confidence <- function(data) {
  d <- droplevels(data$trials)
  if (length(unique(d$confidence)) < 3) cannot("no_variation", "fewer than three levels were used")
  if (length(cued_arms(d)) == 0 || !"A" %in% d$arm) cannot("no_comparison")
  d$level <- factor(d$confidence, ordered = TRUE)
  fit <- fit_with_notes(ordinal::clmm(level ~ arm + (1 | participant) + (1 | case_id), data = d, Hess = TRUE), singular = function(f) FALSE)
  with_note(count(pairs_of(fit$fit, "arm", paste0(cued_arms(d), "|A"), d, "odds_ratio"), d), fit$notes)
}

# ---- robustness: beside the primary result, never instead of it ---------------------------------------------------------

# The primary model without the random slope: the cue's effect is taken to be the same in every case of a kind.
test_case_type <- function(data) {
  by_case_type(data$trials, function(part, screen, kinds) {
    part$cell <- factor(paste(part$condition, part$kind, sep = "_"))
    fit <- logistic(is_correct ~ cell + (1 | participant) + (1 | case_id), part)
    out <- pairs_of(fit$fit, "cell", sprintf("%s_%s|A_%s", screen, kinds, kinds), part, "odds_ratio")
    out$part <- kinds
    out$contrast <- ""
    with_note(count(out, part), fit$notes)
  })
}

test_order <- function(data) {
  d <- data$trials[order(data$trials$participant, data$trials$trial_index), ]
  d$previous <- unlist(lapply(split(as.character(d$condition), d$participant, drop = TRUE), function(x) c("none", x[-length(x)])), use.names = FALSE)
  d$previous <- factor(d$previous)
  d$position <- (d$trial_index - mean(d$trial_index)) / 10
  by_case_type(d, function(part, screen, kinds) main_rows(part, screen, kinds, c("position", "previous")))
}

test_long <- function(data) {
  d <- droplevels(data$trials[data$trials$rt_ms <= LONG_ANSWER_MS, ])
  removed <- nrow(data$trials) - nrow(d)
  if (removed == 0) cannot("none_removed")
  rows <- by_case_type(d, main_rows)
  rows$detail <- trimws(paste(sprintf("%d answers removed.", removed), rows$detail))
  rows
}

test_people <- function(data) {
  d <- droplevels(data$trials)
  share <- 100 * tapply(d$is_correct, list(d$participant, d$condition), mean)
  screens <- setdiff(colnames(share), "A")
  if (length(screens) == 0 || !"A" %in% colnames(share)) cannot("no_comparison")
  do.call(rbind, lapply(screens, function(s) signed_rank_row(share[, s] - share[, "A"], paste0(s, "|A"), family = "screens")))
}

# Simulated residuals of the primary model, one per cue. Here a small p is a warning about the model, not a finding.
test_residuals <- function(data) {
  rows <- by_case_type(data$trials, function(part, screen, kinds) {
    fit <- main_model(part, screen, kinds)
    set.seed(1)  # DHARMa draws other numbers when the session has no random state yet, whatever its own seed says
    residuals <- DHARMa::simulateResiduals(fit$fit, n = 500, seed = 1)
    uniform <- suppressWarnings(DHARMa::testUniformity(residuals, plot = FALSE))
    spread <- DHARMa::testDispersion(residuals, plot = FALSE)
    out <- rows_of(c("uniformity", "dispersion"), c(NA, unname(spread$statistic)), p_raw = c(uniform$p.value, spread$p.value),
                   effect = "check", statistic = c(sprintf("D = %.3f", uniform$statistic), ""), part = screen)
    with_note(count(out, part), fit$notes)
  })
  rows$family <- paste(rows$part, rows$contrast)  # two checks of two models: none makes another milder
  rows
}

# ---- exploratory -------------------------------------------------------------------------------------------------------

# Does a trait of the person change what the cue does? The ratio of two odds ratios; 1 is no change.
moderation <- function(data, value) {
  d <- data$trials
  d$trait <- value[match(d$participant, data$profile$participant)]
  d <- droplevels(d[!is.na(d$trait), ])
  if (nrow(d) == 0) cannot("no_comparison")
  needs_both(d$is_correct)
  if (length(cued_arms(d)) == 0 || !"A" %in% d$arm) cannot("no_comparison")
  fit <- logistic(is_correct ~ arm * trait + (1 | participant) + (1 | case_id), d)
  s <- summary(fit$fit)$coefficients
  arms <- cued_arms(d)
  rows <- do.call(rbind, lapply(arms, function(a) {
    at <- match(sprintf("arm%s:trait", a), rownames(s))
    if (is.na(at) || s[at, 2] > 5) return(failed_row(list(message = "", reason = "no_variation"), a))
    rows_of(a, exp(s[at, 1]), exp(s[at, 1] - 1.96 * s[at, 2]), exp(s[at, 1] + 1.96 * s[at, 2]), s[at, 4], "ratio_of_odds_ratios",
            sprintf("z = %.2f", s[at, 3]))
  }))
  with_note(count(rows, d), fit$notes)
}

test_experience <- function(data) {
  experience <- data$profile$experience
  if (is.null(experience)) cannot("no_comparison")
  long <- ifelse(nzchar(experience), as.numeric(experience == "Over10"), NA)
  if (min(sum(long == 1, na.rm = TRUE), sum(long == 0, na.rm = TRUE)) < 3) cannot("one_group", "fewer than 3 people in a group")
  moderation(data, long)
}

test_trust <- function(data) {
  trust <- suppressWarnings(as.numeric(data$profile$ai_trust))
  if (length(trust) == 0 || length(unique(trust[!is.na(trust)])) < 3) cannot("one_group", "fewer than 3 different answers")
  moderation(data, trust - mean(trust, na.rm = TRUE))
}

# Does having seen a wrong cue spoil, or sharpen, the next decision? "Previous" is the last cue the person saw before this case,
# however many cases ago; cases before their first cue are left out. Nobody is ever told whether a cue was right, so this can only
# work through what the nurse noticed by themselves.
last_cue <- function(trials) {
  trials <- trials[order(trials$participant, trials$trial_index), ]
  trials$last_cue <- unlist(lapply(split(trials$cue_correct, trials$participant, drop = TRUE), function(right) {
    seen <- cummax(ifelse(is.na(right), 0L, seq_along(right)))  # the position of the last cue up to and including each case
    before <- c(0L, seen[-length(seen)])
    ifelse(before == 0, NA, right[pmax(before, 1)])
  }), use.names = FALSE)
  trials
}

test_carryover <- function(data) {
  d <- last_cue(data$trials)
  d <- droplevels(d[!is.na(d$last_cue), ])
  if (nrow(d) == 0) cannot("no_comparison")
  needs_both(d$is_correct)
  if (length(unique(d$last_cue)) < 2) cannot("no_comparison")
  d$before <- factor(ifelse(d$last_cue == 1, "right", "wrong"), levels = c("right", "wrong"))
  fit <- logistic(is_correct ~ arm + before + (1 | participant) + (1 | case_id), d)
  with_note(count(pairs_of(fit$fit, "before", "wrong|right", d, "odds_ratio"), d), fit$notes)
}

# The primary model with each cue's effect allowed to differ between the first and the second half of a person's cases. "first"
# and "second" are the effect in each half; "change" is their ratio and the only row that says whether the halves differ.
test_halves <- function(data) {
  d <- data$trials
  half <- (max(d$trial_index) + 1) / 2
  rows <- by_case_type(d, function(part, screen, kinds) {
    part$late <- as.numeric(part$trial_index >= half)
    part$g <- as.numeric(part$condition == screen)
    part$right <- as.numeric(part$kind == "right")
    for (k in kinds) {
      part[[paste0("g_", k)]] <- part$g * (part$kind == k)
      part[[paste0("late_", k)]] <- part[[paste0("g_", k)]] * part$late
    }
    terms <- c(if (length(kinds) == 2) c("right", "right:late"), "late", paste0("g_", kinds), paste0("late_", kinds),
               "(1 | participant)", "(1 | case_id)", "(0 + g | case_id)")
    result <- logistic(stats::reformulate(terms, "is_correct"), part)
    b <- lme4::fixef(result$fit)
    v <- as.matrix(stats::vcov(result$fit))
    out <- do.call(rbind, lapply(kinds, function(k) {
      names <- paste0(c("g_", "late_"), k)
      if (!all(names %in% names(b))) return(do.call(rbind, lapply(paste0(k, c("-first", "-second", "-change")), function(p) failed_row(list(message = "", reason = "no_variation"), part = p))))
      do.call(rbind, Map(function(when, w) {
        value <- sum(w * b[names])
        error <- sqrt(drop(t(w) %*% v[names, names] %*% w))
        if (!is.finite(error) || error > 5) return(failed_row(list(message = "", reason = "no_variation"), part = paste0(k, "-", when)))
        rows_of("", exp(value), exp(value - 1.96 * error), exp(value + 1.96 * error), 2 * stats::pnorm(-abs(value / error)),
                if (when == "change") "ratio_of_odds_ratios" else "odds_ratio", sprintf("z = %.2f", value / error), part = paste0(k, "-", when))
      }, c("first", "second", "change"), list(c(1, 0), c(1, 1), c(0, 1))))
    }))
    with_note(count(out, part), result$notes)
  }, parts = function(kinds) paste0(rep(kinds, each = 3), c("-first", "-second", "-change")))
  rows$family <- ifelse(grepl("change", rows$part), "change", "halves")
  rows
}

# ---- described, not tested --------------------------------------------------------------------------------------------

describe_forms <- function(data) {
  do.call(rbind, lapply(c(sus = "sus_score", tlx = "tlx_raw"), function(item) {
    values <- data$questionnaires[[item]]
    values <- values[!is.na(values)]
    if (length(values) == 0) return(failed_row(list(message = "", reason = "few_people"), item))
    half <- if (length(values) > 1) stats::qt(0.975, length(values) - 1) * stats::sd(values) / sqrt(length(values)) else NA
    rows_of(item, mean(values), mean(values) - half, mean(values) + half, effect = "mean", sd = if (length(values) > 1) stats::sd(values) else NA,
            people = length(values))
  }))
}

# The share of a person's answers for which `hit` is true, over everybody, with an interval from drawing people again (answers of
# one person are alike, so an interval that took them as independent would be too narrow).
share_by_people <- function(hit, participant, draws = 2000) {
  people <- split(hit, droplevels(factor(participant)))
  got <- vapply(people, sum, 0)
  given <- lengths(people)
  kept <- .Random.seed_or_null()
  on.exit(.restore_seed(kept))
  set.seed(1)
  again <- replicate(draws, { i <- sample(length(people), replace = TRUE); sum(got[i]) / sum(given[i]) })
  range <- if (length(people) > 1) stats::quantile(again, c(0.025, 0.975), names = FALSE) else c(NA, NA)
  list(share = sum(got) / sum(given), low = range[1], high = range[2], text = sprintf("%d / %d", sum(got), sum(given)), people = length(people))
}

.Random.seed_or_null <- function() if (exists(".Random.seed", globalenv())) get(".Random.seed", globalenv()) else NULL
.restore_seed <- function(seed) if (!is.null(seed)) assign(".Random.seed", seed, globalenv())

# Reliance on a cue, counted as studies of advice count it: how often a wrong cue was followed (the decision it points to was
# chosen) and a right one rejected (any other decision). "|A" is the same decision on the same cases where nobody saw the cue;
# without it, following and agreeing by chance cannot be told apart. "errors" is every wrong decision beside a wrong cue.
describe_reliance <- function(data) {
  d <- data$trials
  screens <- c(concern = "B", ai = "C")[intersect(c("concern", "ai"), unique(d$cue))]
  if (length(screens) == 0) cannot("no_comparison")
  do.call(rbind, lapply(names(screens), function(cue) {
    right <- d[[paste0(cue, "_correct")]]
    chose <- d$decision == d[[paste0(cue, "_suggests")]]
    one <- function(part, kind, hit) do.call(rbind, lapply(c(screens[[cue]], "A"), function(screen) {
      at <- !is.na(right) & right == kind & d$condition == screen
      if (!any(at)) return(failed_row(list(message = "", reason = "no_comparison"), screen, paste0(cue, "-", part)))
      s <- share_by_people(hit[at], d$participant[at])
      rows_of(screen, s$share, s$low, s$high, effect = "share", statistic = s$text, part = paste0(cue, "-", part), people = s$people, answers = sum(at))
    }))
    rbind(one("followed", 0, chose), one("errors", 0, d$is_correct == 0), one("rejected", 1, !chose))
  }))
}

# How often and how long "What is NEWS2?" was open during the cases, on each screen.
describe_info <- function(data) {
  d <- droplevels(data$trials[!is.na(data$trials$info_opens), ])
  if (nrow(d) == 0) cannot("not_recorded")
  do.call(rbind, lapply(levels(d$condition), function(screen) {
    part <- d[d$condition == screen, ]
    opened <- part$info_opens > 0
    rows_of(screen, mean(opened), effect = "share", statistic = sprintf("%d / %d", sum(opened), nrow(part)), people = length(unique(part$participant)),
            answers = nrow(part), detail = if (any(opened)) sprintf("median %.1f s open", stats::median(part$info_ms[opened]) / 1000) else "")
  }))
}

describe_changes <- function(data) {
  d <- droplevels(data$trials)
  do.call(rbind, lapply(levels(d$arm), function(a) {
    part <- d[d$arm == a, ]
    rows_of(a, mean(part$changed), effect = "share", statistic = sprintf("%d / %d", sum(part$changed), nrow(part)),
            people = length(unique(part$participant)), answers = nrow(part))
  }))
}

# ---- the plan ----------------------------------------------------------------------------------------------------------

TESTS <- list(
  list(id = "main", label = "primary", run = test_main, packages = "lme4"),
  list(id = "worry", label = "secondary", run = test_worry, packages = c("glmmTMB", "emmeans")),
  list(id = "time", label = "secondary", run = test_time, packages = c("lmerTest", "emmeans")),
  list(id = "cues", label = "secondary", run = test_cues, packages = c("lme4", "emmeans")),
  list(id = "following", label = "secondary", run = test_following, packages = c("lme4", "emmeans")),
  list(id = "confidence", label = "secondary", run = test_confidence, packages = c("ordinal", "emmeans")),
  list(id = "ranking", label = "secondary", run = test_ranking, packages = character(0)),
  list(id = "perceived", label = "secondary", run = test_perceived, packages = character(0)),
  list(id = "decision", label = "robustness", run = test_decision, packages = c("lme4", "emmeans")),
  list(id = "case_type", label = "robustness", run = test_case_type, packages = c("lme4", "emmeans")),
  list(id = "order", label = "robustness", run = test_order, packages = "lme4"),
  list(id = "long", label = "robustness", run = test_long, packages = "lme4"),
  list(id = "people", label = "robustness", run = test_people, packages = character(0)),
  list(id = "residuals", label = "assumption", run = test_residuals, packages = c("lme4", "DHARMa")),
  list(id = "assumptions", label = "assumption", run = test_assumptions, packages = c("lme4", "lmerTest", "glmmTMB", "DHARMa", "ordinal")),
  list(id = "time_people", label = "assumption", run = test_time_people, packages = character(0)),
  list(id = "signs", label = "assumption", run = test_signs, packages = character(0)),
  list(id = "confidence_mean", label = "assumption", run = test_confidence_mean, packages = c("lmerTest", "emmeans")),
  list(id = "worry_mean", label = "assumption", run = test_worry_mean, packages = c("lmerTest", "emmeans")),
  list(id = "experience", label = "exploratory", run = test_experience, packages = "lme4"),
  list(id = "trust", label = "exploratory", run = test_trust, packages = "lme4"),
  list(id = "carryover", label = "exploratory", run = test_carryover, packages = c("lme4", "emmeans")),
  list(id = "halves", label = "exploratory", run = test_halves, packages = "lme4"),
  list(id = "reliance", label = "described", run = describe_reliance, packages = character(0)),
  list(id = "info", label = "described", run = describe_info, packages = character(0)),
  list(id = "forms", label = "described", run = describe_forms, packages = character(0)),
  list(id = "changes", label = "described", run = describe_changes, packages = character(0))
)

# Holm within each family. A comparison that could not be computed still counts, so a failure never makes the rest easier.
holm <- function(p, family) {
  out <- rep(NA_real_, length(p))
  for (f in unique(family)) {
    at <- which(family == f)
    known <- at[!is.na(p[at])]
    out[known] <- stats::p.adjust(p[known], "holm", n = length(at))
  }
  out
}

run_test <- function(spec, data, has_package = function(p) requireNamespace(p, quietly = TRUE)) {
  rows <- tryCatch({
    missing <- Filter(Negate(has_package), spec$packages)
    if (length(missing)) cannot("no_package", paste(missing, collapse = ", "))
    if (nrow(data$trials) == 0) cannot("few_people", sprintf("0 of %d", MIN_PEOPLE))
    if (spec$label != "described") need_people(length(unique(data$trials$participant)))
    spec$run(data)
  }, error = function(e) failed_row(e))
  rows$p_holm <- ifelse(rows$status == "ok", holm(rows$p_raw, rows$family), NA)
  rows$test <- spec$id
  rows$label <- spec$label
  rows$detail <- gsub("[\r\n]+", " ", rows$detail)
  rownames(rows) <- NULL
  rows[, TEST_COLUMNS]
}

run_tests <- function(data, tests = TESTS, ..., done = function(id) NULL) {
  do.call(rbind, lapply(tests, function(test) {
    rows <- run_test(test, data = data, ...)
    done(test$id)
    rows
  }))
}
