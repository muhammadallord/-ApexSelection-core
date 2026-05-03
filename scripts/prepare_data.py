import json
import re
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET


ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "data"
WEB_DIR = ROOT / "web"

NS = {"a": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}


def column_index(cell_ref):
    letters = re.sub(r"[^A-Z]", "", cell_ref.upper())
    value = 0
    for char in letters:
        value = value * 26 + ord(char) - 64
    return value - 1


def coerce(value):
    if value == "":
        return ""
    if re.fullmatch(r"-?\d+", value):
        return int(value)
    if re.fullmatch(r"-?\d+\.\d+", value):
        return float(value)
    return value


def read_xlsx(path):
    with zipfile.ZipFile(path) as archive:
        shared_strings = []
        if "xl/sharedStrings.xml" in archive.namelist():
            root = ET.fromstring(archive.read("xl/sharedStrings.xml"))
            for item in root.findall("a:si", NS):
                text = "".join(node.text or "" for node in item.findall(".//a:t", NS))
                shared_strings.append(text)

        sheet_root = ET.fromstring(archive.read("xl/worksheets/sheet1.xml"))
        rows = []
        for row in sheet_root.findall(".//a:sheetData/a:row", NS):
            values = []
            for cell in row.findall("a:c", NS):
                idx = column_index(cell.attrib.get("r", "A1"))
                while len(values) <= idx:
                    values.append("")
                raw = cell.find("a:v", NS)
                value = "" if raw is None else raw.text or ""
                if cell.attrib.get("t") == "s" and value != "":
                    value = shared_strings[int(value)]
                values[idx] = coerce(value)
            rows.append(values)

        headers = [str(item).strip() for item in rows[0]]
        records = []
        for row in rows[1:]:
            padded = row + [""] * (len(headers) - len(row))
            records.append({headers[i]: padded[i] for i in range(len(headers))})
        return records


def main():
    WEB_DIR.mkdir(exist_ok=True)
    payload = {
        "users": read_xlsx(DATA_DIR / "users.xlsx"),
        "products": read_xlsx(DATA_DIR / "products.xlsx"),
        "ratings": read_xlsx(DATA_DIR / "ratings.xlsx"),
        "behavior": read_xlsx(DATA_DIR / "behavior_15500.xlsx"),
        "sourceFiles": [
            "data/users.xlsx",
            "data/products.xlsx",
            "data/ratings.xlsx",
            "data/behavior_15500.xlsx",
        ],
    }

    output = WEB_DIR / "data.js"
    output.write_text(
        "window.HW_DATA = "
        + json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
        + ";\n",
        encoding="utf-8",
    )
    print(f"Wrote {output.relative_to(ROOT)}")
    print(
        "Counts:",
        len(payload["users"]),
        "users,",
        len(payload["products"]),
        "products,",
        len(payload["ratings"]),
        "ratings,",
        len(payload["behavior"]),
        "behavior rows",
    )


if __name__ == "__main__":
    main()
