import pytest

from menu_import import ImportFileError, extract, read_lines


def test_csv_retains_pos_ids_and_reports_bad_rows() -> None:
    rows = extract(
        "csv",
        b"item_id,name,price\nk1,Rice,120.50\nk1,Dal,bad-price\n,Tea,15\n,Missing Price\n",
    )
    assert [row.pricePaise for row in rows] == [12050, None, 1500, None]
    assert rows[0].externalId == "k1"
    assert rows[1].externalId == "k1"
    assert rows[0].confidence == "high"
    assert rows[0].source == "CSV line 2"
    assert "Duplicate POS item ID" in rows[0].errors[0]
    assert not rows[2].errors
    assert "wrong number of columns" in rows[3].errors[0]


def test_line_extraction_preserves_uncertainty_and_provenance() -> None:
    rows = read_lines(
        "Paneer Tikka   Rs. 150\nUnreadable starter", "PDF page 2", "medium", 0
    )
    assert rows[0].name == "Paneer Tikka"
    assert rows[0].pricePaise == 15000
    assert rows[0].source == "PDF page 2, line 1"
    assert rows[1].pricePaise is None
    assert rows[1].confidence == "low"
    assert rows[1].errors == ["Enter a valid INR price."]


def test_wrong_csv_header_fails_with_instructions() -> None:
    with pytest.raises(ImportFileError, match="name and price columns"):
        extract("csv", b"amount,product\n30,tea\n")
