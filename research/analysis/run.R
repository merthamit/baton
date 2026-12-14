# Rscript run.R analyse --data <export.csv> [--out results] [--include-incomplete]
# Rscript run.R demo [--out results/demo]
# Rscript run.R replicate                 the made-up example of replication/, compared with its expected results
# Rscript run.R power [--n 16,20,30,40] [--nsim 200] [--conditions AB] [--cases 12] [--booklets 1] [--cue-sd 0] [--out results/power.csv]
# Rscript run.R alarms [--n 28] [--nsim 200] [--conditions AB] [--cases 24] [--case-gap 0] [--cue-sd 0] [--booklets 1]
args <- commandArgs(trailingOnly = TRUE)
here <- dirname(normalizePath(sub("^--file=", "", grep("^--file=", commandArgs(FALSE), value = TRUE))))
for (file in list.files(file.path(here, "R"), pattern = "[.]R$", full.names = TRUE)) source(file)

option <- function(name, default = NULL) {
  at <- match(paste0("--", name), args)
  if (is.na(at)) default else args[at + 1]
}
command <- if (length(args)) args[1] else "help"

if (command == "analyse") {
  data <- option("data")
  if (is.null(data) || !file.exists(data)) stop("Give the study export with --data <file.csv> (Researcher screen → Download CSV).")
  out <- analyse(data, option("out", "results"), "--include-incomplete" %in% args)
  cat("Written to", out, "\n")
} else if (command == "demo") {
  out <- option("out", file.path("results", "demo"))
  path <- write_study_csv(simulate_study(20, c("A", "B", "C"), seed = 1), file.path(out, "synthetic-export.csv"))
  analyse(path, out)
  cat("Synthetic export and analysis written to", out, "\n")
} else if (command == "replicate") {
  from <- file.path(here, "replication")
  out <- option("out", file.path("results", "replication"))
  analyse(file.path(from, "example-export.csv"), out)
  if (!same_results(file.path(out, "tests.csv"), file.path(from, "expected", "tests.csv"))) quit(status = 1)
} else if (command == "power") {
  n <- as.integer(strsplit(option("n", "16,20,30,40"), ",")[[1]])
  conditions <- strsplit(option("conditions", "AB"), "")[[1]]
  result <- power_sim(n, as.integer(option("nsim", "200")), conditions, cases = as.integer(option("cases", "12")),
                      cue_sd = as.numeric(option("cue-sd", "0")), booklets = as.integer(option("booklets", "1")))
  out <- option("out", file.path("results", "power.csv"))
  dir.create(dirname(out), recursive = TRUE, showWarnings = FALSE)
  utils::write.csv(result, out, row.names = FALSE)
  print(result[, c("participants", "simulations", "power_correct_cue", "power_wrong_cue", "power_correct_cue_raw", "power_wrong_cue_raw", "fits_with_notes")])
} else if (command == "alarms") {
  print(false_alarms(as.integer(option("n", "28")), as.integer(option("nsim", "200")), strsplit(option("conditions", "AB"), "")[[1]],
                     as.integer(option("cases", "24")), case_gap = as.numeric(option("case-gap", "0")), cue_sd = as.numeric(option("cue-sd", "0")),
                     booklets = as.integer(option("booklets", "1"))))
} else {
  cat("Usage: Rscript run.R analyse --data <export.csv> | demo | replicate | alarms | power [--n 16,20] [--nsim 200] [--conditions AB] [--cases 12] [--booklets 1]\n")
}
