import pytest

from batonmodel.__main__ import main


def test_demo_writes_synthetic_data_and_results(tmp_path):
    assert main(["demo", "--root", str(tmp_path), "--stays", "2500", "--boots", "10"]) == 0
    assert (tmp_path / "data" / "synthetic" / "ed" / "edstays.csv.gz").exists()
    assert (tmp_path / "results" / "synthetic" / "summary.md").exists()


def test_run_on_a_folder_without_the_tables_fails_with_a_clear_message(tmp_path, capsys):
    assert main(["run", "--data", str(tmp_path), "--out", str(tmp_path / "out")]) == 2
    assert "edstays" in capsys.readouterr().err


def test_an_unknown_outcome_is_refused(tmp_path):
    with pytest.raises(SystemExit):
        main(["run", "--data", str(tmp_path), "--outcome", "sepsis"])
