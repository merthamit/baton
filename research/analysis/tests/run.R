# Rscript tests/run.R  (from research/analysis)
testthat::test_dir(file.path("tests", "testthat"), stop_on_failure = TRUE)
