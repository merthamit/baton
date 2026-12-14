# Reads Baton's study export (long CSV, one row per answer or questionnaire item).

ARMS <- c("A", "B-correct", "B-wrong", "C-correct", "C-wrong")

# One row per participant, one text column per item of the given row type.
wide_items <- function(raw, type) {
  rows <- raw[raw$row_type == type, , drop = FALSE]
  out <- data.frame(participant = unique(rows$participant), stringsAsFactors = FALSE)
  for (item in unique(rows$item)) {
    part <- rows[rows$item == item, ]
    out[[item]] <- part$value[match(out$participant, part$participant)]
  }
  out
}

# What each case's cue was, taken from the rows where it was shown, so that answers on screen A know it too.
case_cues <- function(raw, cue) {
  shown <- unique(raw[raw$row_type == "trial" & raw$cue == cue, c("case_id", "cue_correct", "cue_suggests")])
  twice <- shown$case_id[duplicated(shown$case_id)]
  if (length(twice)) stop("The export holds two versions of the same case: ", paste(unique(twice), collapse = ", "))
  shown
}

read_study <- function(path, include_incomplete = FALSE) {
  raw <- utils::read.csv(path, colClasses = "character", fileEncoding = "UTF-8-BOM", na.strings = character(0))
  raw <- raw[raw$status != "withdrawn", , drop = FALSE]  # withdrawn participants are never analysed
  given <- raw[raw$row_type %in% c("trial", "unanswered"), c("participant", "status", "row_type", "condition", "cue_correct"), drop = FALSE]
  cues <- list(concern = case_cues(raw, "concern"), ai = case_cues(raw, "ai"))
  made_up <- nrow(raw) > 0 && any(raw$study_id == "synthetic" | raw$app_version == "made-up")
  keep <- if (include_incomplete) c("completed", "in_progress") else "completed"
  raw <- raw[raw$status %in% keep, , drop = FALSE]

  trials <- raw[raw$row_type == "trial", , drop = FALSE]
  number <- function(x) suppressWarnings(as.numeric(ifelse(x == "", NA, x)))
  arm <- ifelse(trials$cue == "none", "A",
                paste0(trials$condition, ifelse(trials$cue_correct == "1", "-correct", "-wrong")))
  trials <- data.frame(
    participant = factor(trials$participant),
    case_id = factor(trials$case_id),
    trial_index = as.integer(trials$trial_index),
    condition = factor(trials$condition, levels = c("A", "B", "C")),
    cue = trials$cue,
    cue_correct = as.integer(number(trials$cue_correct)),
    arm = factor(arm, levels = ARMS),
    is_correct = as.integer(trials$is_correct),
    followed_cue = as.integer(number(trials$followed_cue)),
    confidence = as.integer(trials$confidence),
    rt_ms = number(trials$rt_ms),
    worry = number(trials$worry),
    first_rt_ms = number(trials$first_rt_ms),
    decision = trials$decision,
    expert_decision = trials$expert_decision,
    changed = trials$first_decision != trials$decision,
    info_opens = if (is.null(trials$info_opens)) rep(NA_real_, nrow(trials)) else number(trials$info_opens),
    info_ms = if (is.null(trials$info_ms)) rep(NA_real_, nrow(trials)) else number(trials$info_ms),
    stringsAsFactors = FALSE
  )

  for (cue in names(cues)) {
    at <- match(trials$case_id, cues[[cue]]$case_id)
    trials[[paste0(cue, "_correct")]] <- as.integer(number(cues[[cue]]$cue_correct[at]))
    trials[[paste0(cue, "_suggests")]] <- cues[[cue]]$cue_suggests[at]
  }

  items <- raw[raw$item %in% c("sus_score", "tlx_raw"), c("participant", "item", "value"), drop = FALSE]
  questionnaires <- data.frame(participant = unique(items$participant), stringsAsFactors = FALSE)
  for (item in c("sus_score", "tlx_raw")) {
    part <- items[items$item == item, ]
    questionnaires[[item]] <- as.numeric(part$value[match(questionnaires$participant, part$participant)])
  }
  list(trials = trials, questionnaires = questionnaires, profile = wide_items(raw, "profile"),
       closing = wide_items(raw, "closing"), given = given, made_up = made_up)
}
