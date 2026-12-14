from __future__ import annotations

import csv
import io
import os
import re
import subprocess
from dataclasses import asdict, dataclass, field
from decimal import Decimal
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import UUID, uuid4

import psycopg
from psycopg.types.json import Jsonb

MAX_ROWS = 100
MAX_PRICE_PAISE = 10_000_000
PRICE = re.compile(r"(?:₹\s*|Rs\.?\s*)?([0-9]+(?:\.[0-9]{1,2})?)(?:/-)?", re.I)
MENU_LINE = re.compile(
    r"^(.+?)(?:\s+|[.]{2,})((?:(?:₹|Rs\.?)\s*)?[0-9]+(?:\.[0-9]{1,2})?(?:/-)?)$", re.I
)
ITEM_ID = re.compile(r"[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}")


class ImportFileError(Exception):
    """A problem the reviewer can correct by changing the source."""


@dataclass
class Suggestion:
    row: int
    source: str
    name: str
    pricePaise: int | None = None
    externalId: str | None = None
    confidence: str = "low"
    errors: list[str] = field(default_factory=list)


def price(value: str) -> int | None:
    match = PRICE.fullmatch(value.strip())
    if not match or len(match[1]) > 10:
        return None
    paise = int(Decimal(match[1]) * 100)
    return paise if paise <= MAX_PRICE_PAISE else None


def validate(row: Suggestion) -> Suggestion:
    if not row.name.strip() or len(row.name) > 120 or re.search(r"[\r\n]", row.name):
        row.errors.append("Enter a dish name up to 120 characters.")
    row.name = row.name[:120]
    if row.pricePaise is None:
        row.errors.append("Enter a valid INR price.")
    return row


def read_csv(data: bytes) -> list[Suggestion]:
    reader = csv.reader(io.StringIO(data.decode("utf-8-sig")), strict=True)
    header = [column.strip().lower() for column in next(reader, [])]
    if not {"name", "price"}.issubset(header) or len(set(header)) != len(header):
        raise ImportFileError(
            "Use a UTF-8 CSV with name and price columns and an optional item_id."
        )
    seen: dict[str, Suggestion] = {}
    rows: list[Suggestion] = []
    for values in reader:
        if not any(value.strip() for value in values):
            continue
        if len(rows) >= MAX_ROWS:
            raise ImportFileError("Split CSV files into at most 100 dish rows.")
        record = dict(zip(header, values))
        item_id = record.get("item_id", "").strip()
        row = Suggestion(
            row=len(rows) + 1,
            source=f"CSV line {reader.line_num}",
            name=record.get("name", "").strip(),
            pricePaise=price(record.get("price", "")),
            externalId=item_id if ITEM_ID.fullmatch(item_id) else None,
            confidence="high",
        )
        if len(header) != len(values):
            row.errors.append("This line has the wrong number of columns.")
        if item_id and not row.externalId:
            row.errors.append("This line has an invalid POS item ID.")
        if row.externalId:
            first = seen.setdefault(row.externalId, row)
            if first is not row:
                row.errors.append("Duplicate POS item ID. Select only one occurrence.")
                if len(first.errors) < 4:
                    first.errors.append(
                        "Duplicate POS item ID. Select only one occurrence."
                    )
        rows.append(validate(row))
    return rows


def read_lines(
    text: str, origin: str, confidence: str, offset: int
) -> list[Suggestion]:
    rows: list[Suggestion] = []
    for number, line in enumerate(text.splitlines(), 1):
        line = re.sub(r"\s+", " ", line).strip()
        if not line or not any(char.isalpha() for char in line):
            continue
        matched = MENU_LINE.fullmatch(line)
        parsed_price = price(matched[2]) if matched else None
        name = matched[1].rstrip(". ") if matched else line
        row = Suggestion(
            row=offset + len(rows) + 1,
            source=f"{origin}, line {number}",
            name=name,
            pricePaise=parsed_price,
            confidence=confidence if parsed_price is not None else "low",
        )
        rows.append(validate(row))
        if offset + len(rows) > MAX_ROWS:
            raise ImportFileError(
                "Split menu files into sections of at most 100 lines."
            )
    return rows


def tool_text(command: list[str], path: Path) -> str:
    output = path.with_suffix(".txt")
    try:
        with output.open("wb") as result:
            subprocess.run(
                command,
                stdout=result,
                stderr=subprocess.DEVNULL,
                check=True,
                timeout=30,
                env={**os.environ, "LC_ALL": "C", "OMP_THREAD_LIMIT": "2"},
            )
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired) as error:
        raise ImportFileError(
            "Text could not be read. Try a clearer photo or a CSV."
        ) from error
    if output.stat().st_size > 200_000:
        raise ImportFileError("Split this menu into smaller files.")
    return output.read_text(encoding="utf-8")


def extract(format_name: str, data: bytes) -> list[Suggestion]:
    if format_name == "csv":
        try:
            return read_csv(data)
        except (UnicodeError, csv.Error) as error:
            raise ImportFileError(
                "The CSV could not be read. Check its encoding and quoting."
            ) from error

    with TemporaryDirectory(prefix="tastemate-import-") as directory:
        path = Path(directory) / ("menu.pdf" if format_name == "pdf" else "menu.image")
        path.write_bytes(data)
        if format_name == "pdf":
            info = tool_text(["pdfinfo", str(path)], path)
            count = re.search(r"^Pages:\s+(\d+)$", info, re.MULTILINE)
            if not count or int(count[1]) > 10:
                raise ImportFileError("Use a digital PDF with at most 10 pages.")
            pages = tool_text(["pdftotext", "-layout", str(path), "-"], path).split(
                "\f"
            )
            rows: list[Suggestion] = []
            for page_number, page in enumerate(pages, 1):
                rows.extend(
                    read_lines(page, f"PDF page {page_number}", "medium", len(rows))
                )
            return rows
        image_format = (
            "png_pipe" if data.startswith(b"\x89PNG\r\n\x1a\n") else "jpeg_pipe"
        )
        dimensions = tool_text(
            [
                "ffprobe",
                "-v",
                "error",
                "-protocol_whitelist",
                "file",
                "-f",
                image_format,
                "-select_streams",
                "v:0",
                "-show_entries",
                "stream=width,height",
                "-of",
                "csv=p=0",
                str(path),
            ],
            path,
        ).strip()
        size = re.fullmatch(r"([0-9]+),([0-9]+)", dimensions)
        if (
            not size
            or not 0 < int(size[1]) * int(size[2]) <= 24_000_000
            or max(int(size[1]), int(size[2])) > 6000
        ):
            raise ImportFileError(
                "Use a photo up to 6,000 pixels per side and 24 megapixels."
            )
        text = tool_text(
            [
                "tesseract",
                str(path),
                "stdout",
                "-l",
                os.environ.get("MENU_OCR_LANGUAGES", "eng"),
                "--psm",
                "6",
            ],
            path,
        )
        return read_lines(text, "Photo OCR", "low", 0)


def process_import(connection: str, job_id: UUID, tenant: UUID) -> None:
    claim = uuid4()
    with psycopg.connect(connection, connect_timeout=2) as db:
        row = db.execute(
            "SELECT format, source FROM identity.claim_menu_import(%s, %s, %s)",
            (job_id, tenant, claim),
        ).fetchone()
    if row is None:
        return
    format_name, source = row
    result: dict[str, object]
    try:
        suggestions = extract(format_name, source)
        if not suggestions:
            raise ImportFileError(
                "No menu lines could be read. Try a clearer photo or a CSV."
            )
        result = {"rows": [asdict(item) for item in suggestions]}
        failed = False
    except ImportFileError as error:
        result = {"rows": [], "message": str(error)}
        failed = True
    with psycopg.connect(connection, connect_timeout=2) as db:
        db.execute(
            "SELECT identity.finish_menu_import(%s, %s, %s, %s, %s)",
            (job_id, tenant, claim, Jsonb(result), failed),
        )
