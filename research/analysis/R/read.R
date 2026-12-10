# Reads Baton's study export (long CSV, one row per answer or questionnaire item).

ARMS <- c("A", "B-correct", "B-wrong", "C-correct", "C-wrong")

read_study <- function(path, include_incomplete = FALSE) {
  raw <- utils::read.csv(path, colClasses = "character", fileEncoding = "UTF-8-BOM", na.strings = character(0))
  keep <- if (include_incomplete) c("completed", "in_progress") else "completed"
  raw <- raw[raw$status %in% keep, , drop = FALSE]  # withdrawn participants are never analysed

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
    stringsAsFactors = FALSE
  )

  items <- raw[raw$item %in% c("sus_score", "tlx_raw"), c("participant", "item", "value"), drop = FALSE]
  questionnaires <- data.frame(participant = unique(items$participant), stringsAsFactors = FALSE)
  for (item in c("sus_score", "tlx_raw")) {
    part <- items[items$item == item, ]
    questionnaires[[item]] <- as.numeric(part$value[match(questionnaires$participant, part$participant)])
  }
  list(trials = trials, questionnaires = questionnaires)
}
