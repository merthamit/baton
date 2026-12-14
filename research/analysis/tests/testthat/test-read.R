columns <- c("study_id", "study_version", "app_version", "participant", "condition_set", "status", "row_type",
             "trial_index", "case_id", "condition", "cue", "cue_level", "cue_correct", "cue_suggests", "news2_total",
             "decision", "expert_decision", "is_correct", "followed_cue", "worry", "confidence", "rt_ms",
             "first_decision", "first_rt_ms", "answered_at_utc", "item", "value")

row <- function(...) {
  values <- list(...)
  out <- setNames(as.list(rep("", length(columns))), columns)
  out[names(values)] <- lapply(values, as.character)
  as.data.frame(out, stringsAsFactors = FALSE)
}

export <- function(path) {
  rows <- rbind(
    row(participant = "H01", status = "completed", row_type = "trial", trial_index = 0, case_id = "S01", condition = "A", cue = "none", is_correct = 1, confidence = 4, rt_ms = 30000, worry = 8, decision = "CallDoctor", first_decision = "CallDoctor", first_rt_ms = 30000),
    row(participant = "H01", status = "completed", row_type = "trial", trial_index = 1, case_id = "S02", condition = "B", cue = "concern", cue_level = 3, cue_correct = 0, cue_suggests = "CallDoctor", is_correct = 0, followed_cue = 1, confidence = 3, rt_ms = 45000, worry = 0, decision = "CallDoctor", first_decision = "ContinueRoutine", first_rt_ms = 12000),
    row(participant = "H01", status = "completed", row_type = "trial", trial_index = 2, case_id = "S03", condition = "C", cue = "ai", cue_level = "High", cue_correct = 1, cue_suggests = "CallDoctor", is_correct = 1, followed_cue = 1, confidence = 5, rt_ms = 20000),
    row(participant = "H01", status = "completed", row_type = "profile", item = "role", value = "Nurse"),
    row(participant = "H01", status = "completed", row_type = "profile", item = "ai_trust", value = "4"),
    row(participant = "H01", status = "completed", row_type = "closing", item = "rank_useful_A", value = "2"),
    row(participant = "H01", status = "completed", row_type = "closing", item = "concern_right_pct", value = "60"),
    row(participant = "H01", status = "completed", row_type = "closing", item = "how_used", value = "Read it last,\nthen \"decided\""),
    row(participant = "H01", status = "completed", row_type = "sus", item = "sus_score", value = "77.5"),
    row(participant = "H01", status = "completed", row_type = "tlx", item = "tlx_raw", value = "41.67"),
    row(participant = "H02", status = "in_progress", row_type = "trial", trial_index = 0, case_id = "S01", condition = "B", cue = "concern", cue_level = 2, cue_correct = 1, is_correct = 1, followed_cue = 1, confidence = 2, rt_ms = 50000),
    row(participant = "H03", status = "withdrawn", row_type = "trial", trial_index = 0, case_id = "S01", condition = "A", cue = "none", is_correct = 1, confidence = 2, rt_ms = 50000)
  )
  # The export starts with a UTF-8 byte-order mark, like the real one.
  con <- file(path, "wb"); writeBin(as.raw(c(0xEF, 0xBB, 0xBF)), con); close(con)
  suppressWarnings(write.table(rows, path, sep = ",", row.names = FALSE, append = TRUE, qmethod = "double", fileEncoding = "UTF-8"))
  path
}

test_that("only completed participants are analysed unless asked", {
  data <- read_study(export(tempfile(fileext = ".csv")))
  expect_equal(unique(as.character(data$trials$participant)), "H01")
  more <- read_study(export(tempfile(fileext = ".csv")), include_incomplete = TRUE)
  expect_setequal(unique(as.character(more$trials$participant)), c("H01", "H02"))
})

test_that("withdrawn participants are never analysed", {
  more <- read_study(export(tempfile(fileext = ".csv")), include_incomplete = TRUE)
  expect_false("H03" %in% more$trials$participant)
})

test_that("arm combines the condition and whether the cue was right, with A as reference", {
  trials <- read_study(export(tempfile(fileext = ".csv")))$trials
  expect_equal(as.character(trials$arm), c("A", "B-wrong", "C-correct"))
  expect_equal(levels(trials$arm)[1], "A")
  expect_type(trials$is_correct, "integer")
  expect_equal(trials$rt_ms, c(30000, 45000, 20000))
})

test_that("questionnaire scores are read per participant", {
  items <- read_study(export(tempfile(fileext = ".csv")))$questionnaires
  expect_equal(items$sus_score, 77.5)
  expect_equal(items$tlx_raw, 41.67)
})

test_that("worry, the first decision and a change of mind are read", {
  trials <- read_study(export(tempfile(fileext = ".csv")))$trials
  expect_equal(trials$worry[1:2], c(8, 0))
  expect_equal(trials$first_rt_ms[1:2], c(30000, 12000))
  expect_equal(trials$changed[1:2], c(FALSE, TRUE))
})

test_that("profile and closing answers are read per participant, free text included", {
  data <- read_study(export(tempfile(fileext = ".csv")))
  expect_equal(data$profile$role, "Nurse")
  expect_equal(data$profile$ai_trust, "4")
  expect_equal(data$closing$rank_useful_A, "2")
  expect_equal(data$closing$concern_right_pct, "60")
  expect_match(data$closing$how_used, "then \"decided\"", fixed = TRUE)
})

test_that("a blank case is counted apart and never enters an analysis", {
  whole <- simulate_study(6, c("A", "B"), cases = 12, seed = 5)
  left <- whole
  blank <- left$participant == "H06" & left$row_type == "trial" & as.integer(left$trial_index) >= 8
  left$row_type[blank] <- "unanswered"
  left[blank, c("decision", "is_correct", "followed_cue", "worry", "confidence", "rt_ms", "first_decision", "first_rt_ms", "info_opens", "info_ms")] <- ""
  left$status[left$participant == "H06"] <- "in_progress"
  path <- write_study_csv(left, tempfile(fileext = ".csv"))

  table <- blank_table(read_study(path)$given)
  expect_equal(sum(table$unanswered), 4)
  expect_equal(sum(table$given), 72)
  expect_equal(sum(table$unanswered[table$status == "completed"]), 0)
  expect_equal(nrow(read_study(path)$trials), 60)
  expect_equal(nrow(read_study(path, include_incomplete = TRUE)$trials), 68)
  expect_false(anyNA(read_study(path, include_incomplete = TRUE)$trials$is_correct))
})

test_that("the replication package describes and holds every column of the export", {
  from <- file.path("..", "..", "replication")
  dictionary <- utils::read.csv(file.path(from, "data-dictionary.csv"), stringsAsFactors = FALSE)
  columns <- dictionary$column[!grepl("^item: ", dictionary$column)]
  expect_equal(columns, EXPORT_COLUMNS)
  example <- read_study(file.path(from, "example-export.csv"))
  expect_true(example$made_up)
  expect_equal(nlevels(example$trials$participant), 72)
})

test_that("results are compared with the expected ones", {
  expected <- file.path("..", "..", "replication", "expected", "tests.csv")
  expect_output(expect_true(same_results(expected, expected)), "the same")
  other <- utils::read.csv(expected, stringsAsFactors = FALSE)
  other$estimate[1] <- other$estimate[1] * 1.1
  path <- tempfile(fileext = ".csv")
  utils::write.csv(other, path, row.names = FALSE)
  expect_output(expect_false(same_results(path, expected)), "main")
  other <- utils::read.csv(expected, stringsAsFactors = FALSE)
  lost <- which(other$status == "failed")[1]  # no numbers in it to differ
  utils::write.csv(other[-lost, ], path, row.names = FALSE)
  expect_output(expect_false(same_results(path, expected)))
})

test_that("an export from before the explanation was timed is still read", {
  old <- simulate_study(3, c("A", "B"), seed = 6)
  path <- tempfile(fileext = ".csv")
  utils::write.csv(old[, setdiff(names(old), c("info_opens", "info_ms"))], path, row.names = FALSE)
  expect_true(all(is.na(read_study(path)$trials$info_opens)))
})
