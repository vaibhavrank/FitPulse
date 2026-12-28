"""Collects the recorded floor counts of buildings, so that the app can look them up offline.

    pip install pyarrow
    python scripts/floor-counts.py 2026-12-16.0

The argument is a release of Overture Maps, which keeps only the latest ones. The counts come
from OpenStreetMap. This downloads about 2 GB and takes about 8 minutes.
"""

import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pyarrow.compute as pc
import pyarrow.parquet as pq
from pyarrow import fs

# India and its neighbours. Keep SOUTH and WEST the same as in src/map/floorCounts.ts.
SOUTH, WEST, NORTH, EAST = 6, 68, 36, 98
TARGET = Path(__file__).parent.parent / "src/map/floorCounts.json"
DIGITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
SIDES = ("xmin", "xmax", "ymin", "ymax")

s3 = fs.S3FileSystem(anonymous=True, region="us-west-2")


def groups_to_read(path: str) -> list[tuple[str, int]]:
    """Parts of a file that reach into the area and have floor counts."""
    metadata = pq.ParquetFile(s3.open_input_file(path)).metadata
    column = {metadata.schema.column(i).path: i for i in range(metadata.num_columns)}
    found = []
    for index in range(metadata.num_row_groups):
        group = metadata.row_group(index)
        xmin, xmax, ymin, ymax = (group.column(column[f"bbox.{s}"]).statistics for s in SIDES)
        floors = group.column(column["num_floors"]).statistics
        inside = xmin.min < EAST and xmax.max > WEST and ymin.min < NORTH and ymax.max > SOUTH
        if inside and (floors is None or floors.null_count < group.num_rows):
            found.append((path, index))
    return found


def read(group: tuple[str, int]) -> list[tuple[int, int, int]]:
    """Latitude and longitude of each building's middle, in steps of 0.00001°, and its floors."""
    path, index = group
    table = pq.ParquetFile(s3.open_input_file(path)).read_row_group(
        index, columns=["num_floors", "bbox"]
    )
    table = table.filter(pc.is_valid(table["num_floors"]))
    found = []
    for row in table.to_pylist():
        box = row["bbox"]
        latitude = (box["ymin"] + box["ymax"]) / 2
        longitude = (box["xmin"] + box["xmax"]) / 2
        if SOUTH < latitude < NORTH and WEST < longitude < EAST and 0 < row["num_floors"] <= 200:
            found.append(
                (round((latitude - SOUTH) * 1e5), round((longitude - WEST) * 1e5), row["num_floors"])
            )
    return found


def encode(number: int, length: int) -> str:
    return "".join(DIGITS[number >> 6 * place & 63] for place in reversed(range(length)))


def main() -> None:
    folder = f"overturemaps-us-west-2/release/{sys.argv[1]}/theme=buildings/type=building/"
    paths = [file.path for file in s3.get_file_info(fs.FileSelector(folder))]
    with ThreadPoolExecutor(24) as pool:
        groups = [group for found in pool.map(groups_to_read, paths) for group in found]
    with ThreadPoolExecutor(8) as pool:
        buildings = sorted(building for found in pool.map(read, groups) for building in found)
    TARGET.write_text(
        json.dumps("".join(encode(y, 4) + encode(x, 4) + encode(n, 2) for y, x, n in buildings))
        + "\n"
    )
    print(f"{len(buildings)} buildings")


if __name__ == "__main__":
    main()
